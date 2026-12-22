// Локальный сервер игры: файлы, сохранения и озвучка. Слушает только 127.0.0.1.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const { pipeline } = require('stream/promises');
const { piperExtras } = require('./piper.cjs');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg' };
const BUILTIN = { irina: 'Ирина', denis: 'Денис', dmitri: 'Дмитрий' };
const PORT = 47800;

function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Движок голосов на Windows не открывает файлы по пути с кириллицей.
function asciiDir(dir, name) {
  if (process.platform !== 'win32' || /^[\x20-\x7e]*$/.test(dir)) return dir;
  return path.join(process.env.ProgramData || 'C:\\ProgramData', 'Detsad', name);
}

class Speaker {
  constructor(espeak) { this.espeak = espeak; this.jobs = new Map(); this.seq = 0; }
  start() {
    const w = this.worker = fork(path.join(__dirname, 'tts-worker.cjs'), { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    w.on('message', m => { const j = this.take(m.id); if (j) m.error ? j.reject(new Error(m.error)) : j.resolve({ rate: m.rate, pcm: Buffer.from(m.pcm, 'base64') }); });
    w.on('exit', () => { if (this.worker === w) this.worker = null; for (const id of [...this.jobs.keys()]) this.take(id).reject(new Error('Озвучка перезапущена')); });
    w.on('error', () => {});
  }
  take(id) { const j = this.jobs.get(id); if (j) { clearTimeout(j.timer); this.jobs.delete(id); } return j; }
  say(dir, text, speed) {
    if (!this.worker) this.start();
    return new Promise((resolve, reject) => {
      const id = ++this.seq, w = this.worker;
      const timer = setTimeout(() => w.kill('SIGKILL'), 45000);
      this.jobs.set(id, { resolve, reject, timer });
      w.send({ id, dir, espeak: this.espeak, text, speed });
    });
  }
  stop() { this.worker?.kill(); }
}

function createGameServer({ webDir, voicesDir, dataDir, neuro, updater, screen, models: known = () => [] }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const builtin = asciiDir(voicesDir, 'voices');
  if (builtin !== voicesDir && !fs.existsSync(path.join(builtin, 'ready'))) {
    fs.cpSync(voicesDir, builtin, { recursive: true });
    fs.writeFileSync(path.join(builtin, 'ready'), '');
  }
  const musicDir = path.join(dataDir, 'music');
  const customDir = asciiDir(path.join(dataDir, 'piper'), 'piper');
  fs.mkdirSync(customDir, { recursive: true });
  const stateFile = path.join(dataDir, 'state.json');
  const speaker = new Speaker(path.join(builtin, 'espeak-ng-data'));
  let state = {};
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') { try { fs.copyFileSync(stateFile, stateFile + '.broken'); } catch {} }
  }

  const customList = () => fs.readdirSync(customDir).filter(d => fs.existsSync(path.join(customDir, d, 'tokens.txt'))).map(d => {
    let name = d; try { name = fs.readFileSync(path.join(customDir, d, 'name.txt'), 'utf8'); } catch {}
    return { id: 'piper:' + d, name };
  });
  const modelDir = id => {
    if (Object.hasOwn(BUILTIN, id)) return path.join(builtin, id);
    const m = /^piper:([a-z0-9]+)$/.exec(id);
    return m && fs.existsSync(path.join(customDir, m[1])) ? path.join(customDir, m[1]) : null;
  };
  const rvcAddr = () => {
    const s = state.settings || {};
    const host = /^[\w.-]+$/.test(s.rvcHost || '') ? s.rvcHost : '127.0.0.1';
    return { url: `http://${host}:47900`, headers: s.rvcCode ? { 'X-Code': encodeURIComponent(s.rvcCode) } : {} };
  };
  async function rvc(pathname, opts = {}, timeout = 2000) {
    const { url, headers } = rvcAddr();
    const r = await fetch(url + pathname, { ...opts, headers, signal: AbortSignal.timeout(timeout) });
    if (!r.ok) throw Object.assign(new Error((await r.text()).slice(0, 200) || 'RVC: ошибка ' + r.status), { bad: r.status === 400 });
    return r;
  }

  // Быстрая проверка перед озвучкой: если «Голоса» молчат, 10 секунд их не трогаем.
  let rvcOk = 0, rvcDown = 0;
  async function convert(q, body) {
    const now = Date.now();
    if (now < rvcDown) throw new Error('недоступен');
    try {
      if (now - rvcOk > 10000 && !(await (await rvc('/status', {}, 1200)).json()).ready) throw new Error('движок не готов');
      const p = new URLSearchParams({ model: String(q.rvc), semitones: String(Math.round(+q.semitones || 0)) });
      const out = Buffer.from(await (await rvc('/convert?' + p, { method: 'POST', body }, 20000)).arrayBuffer());
      rvcOk = Date.now(); return out;
    } catch (e) { if (!e.bad) { rvcOk = 0; rvcDown = Date.now() + 10000; } throw e; } // один битый голос не должен глушить остальные
  }

  const readBody = async (req, max) => {
    const parts = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('Слишком большой запрос'), { status: 413 }); parts.push(c); }
    return Buffer.concat(parts);
  };
  const json = (res, body, status = 200) => { res.writeHead(status, { 'Content-Type': MIME['.html'].replace('text/html', 'application/json'), 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };

  async function api(req, res, url) {
    const key = req.method + ' ' + url.pathname;
    if (key === 'GET /api/state') return json(res, state);
    if (key === 'PUT /api/state') {
      const next = JSON.parse(await readBody(req, 8e6));
      if (!next || typeof next !== 'object' || Array.isArray(next)) throw new Error('Неверные данные');
      state = next;
      fs.writeFileSync(stateFile + '.tmp', JSON.stringify(state)); fs.renameSync(stateFile + '.tmp', stateFile);
      return json(res, { ok: true });
    }
    if (url.pathname === '/api/neuro') {
      if (!neuro) return json(res, { absent: true });
      if (req.method === 'POST') { const act = url.searchParams.get('do'); if (act === 'install') neuro.install(); else if (act === 'open') neuro.open(); else if (act === 'pack') neuro.addPack?.(); }
      return json(res, neuro.state());
    }
    if (url.pathname === '/api/screen') {
      if (!screen) return json(res, { absent: true });
      if (req.method === 'POST') screen.toggle();
      return json(res, screen.state());
    }
    if (url.pathname === '/api/update') {
      if (!updater) return json(res, { absent: true });
      if (req.method === 'POST') { const act = url.searchParams.get('do'); if (act === 'check') await updater.check(); else if (act === 'install') updater.install(); else if (act === 'page') updater.page(); }
      return json(res, updater.state());
    }
    if (key === 'GET /api/voices') {
      let status = { ready: false, message: 'Нейроголоса не запущены' }, models = [];
      try { status = await (await rvc('/status')).json(); models = await (await rvc('/models')).json(); }
      catch (e) { if (!/fetch failed|timeout/i.test(e.message)) status.message = e.message; }
      if (!models.length && !state.settings?.rvcHost) models = known(); // видно в списке, пока движок не запущен
      return json(res, { builtin: Object.entries(BUILTIN).map(([id, name]) => ({ id, name })), custom: customList(), rvc: { status, models } });
    }
    if (key === 'POST /api/tts') {
      const q = JSON.parse(await readBody(req, 2e4));
      const text = String(q.text || '').slice(0, 600), speed = Math.min(2, Math.max(0.5, +q.speed || 1));
      if (!text.trim()) throw new Error('Пустой текст');
      const dir = modelDir(String(q.base)) || modelDir('irina');
      const { rate, pcm } = await speaker.say(dir, text, speed);
      let out = wav(pcm, rate), used = 'piper';
      if (q.rvc) {
        try {
          out = await convert(q, out); used = 'rvc';
        } catch (e) { console.error('RVC:', e.message); }
      }
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'X-Engine': used }); return res.end(out);
    }
    if (key === 'POST /api/piper') {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), dir = path.join(customDir, id);
      try {
        const len = +req.headers['x-json-length'];
        if (!(len > 0 && len < 2e6)) throw new Error('Нужны оба файла: .onnx и .json');
        fs.mkdirSync(dir);
        // Тело запроса: сначала json, сразу за ним onnx.
        let head = Buffer.alloc(0), extras = null;
        await pipeline(req, async function* (src) {
          for await (const c of src) {
            if (extras) { yield c; continue; }
            head = Buffer.concat([head, c]);
            if (head.length >= len) { extras = piperExtras(JSON.parse(head.subarray(0, len))); yield head.subarray(len); }
          }
          if (!extras) throw new Error('Файл загружен не полностью');
          yield extras.tail;
        }, fs.createWriteStream(path.join(dir, 'model.onnx')));
        fs.writeFileSync(path.join(dir, 'tokens.txt'), extras.tokens);
        fs.writeFileSync(path.join(dir, 'name.txt'), decodeURIComponent(url.searchParams.get('name') || 'Мой голос').slice(0, 40));
        await speaker.say(dir, 'проверка', 1);
        return json(res, { id: 'piper:' + id });
      } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    }
    if (key === 'DELETE /api/piper') {
      const dir = modelDir(url.searchParams.get('id') || '');
      if (!dir || !dir.startsWith(customDir)) throw new Error('Голос не найден');
      fs.rmSync(dir, { recursive: true, force: true });
      return json(res, { ok: true });
    }
    // Треки для магнитофона лежат рядом с настройками и переживают обновления.
    const track = () => { const id = url.searchParams.get('id') || ''; if (!/^[a-z0-9]+$/.test(id) || !fs.existsSync(path.join(musicDir, id, 'track'))) throw Object.assign(new Error('Трек не найден'), { status: 404 }); return path.join(musicDir, id); };
    if (key === 'GET /api/music') return json(res, !fs.existsSync(musicDir) ? [] : fs.readdirSync(musicDir).filter(id => fs.existsSync(path.join(musicDir, id, 'name.txt'))).sort().map(id => ({ id, name: fs.readFileSync(path.join(musicDir, id, 'name.txt'), 'utf8') })));
    if (key === 'GET /api/music/file') { const f = path.join(track(), 'track'); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' }); return void await pipeline(fs.createReadStream(f), res); }
    if (key === 'POST /api/music') {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), dir = path.join(musicDir, id); fs.mkdirSync(dir, { recursive: true });
      try {
        let n = 0; await pipeline(req, async function* (src) { for await (const c of src) { n += c.length; if (n > 150e6) throw Object.assign(new Error('Файл больше 150 МБ'), { status: 413 }); yield c; } }, fs.createWriteStream(path.join(dir, 'track')));
        if (!n) throw new Error('Файл пустой'); fs.writeFileSync(path.join(dir, 'name.txt'), (url.searchParams.get('name') || 'Трек').slice(0, 80)); return json(res, { id });
      } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    }
    if (key === 'DELETE /api/music') { fs.rmSync(track(), { recursive: true, force: true }); return json(res, { ok: true }); }
    json(res, { error: 'Не найдено' }, 404);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = (req.headers.host || '').replace(/:\d+$/, ''), origin = req.headers.origin;
      // Чужие сайты в браузере не должны достучаться до игры.
      if (!['127.0.0.1', 'localhost'].includes(host) || (origin && origin !== 'http://' + req.headers.host)) { res.writeHead(403); return res.end(); }
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const file = path.normalize(path.join(webDir, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
      if (!file.startsWith(webDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { if (!res.headersSent) json(res, { error: e.message }, e.status || 400); else res.end(); }
  });
  server.requestTimeout = 0;
  server.on('close', () => speaker.stop());
  return server;
}

const listen = (server, port = PORT) => new Promise((resolve, reject) => {
  server.once('error', e => { if (e.code === 'EADDRINUSE' && port) server.listen(0, '127.0.0.1'); else reject(e); });
  server.once('listening', () => resolve(server.address().port));
  server.listen(port, '127.0.0.1');
});
module.exports = { createGameServer, listen };
