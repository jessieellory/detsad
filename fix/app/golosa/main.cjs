// Нейроголоса RVC: установка движка, его запуск и окно с моделями. Работает внутри игры.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { download, move } = require('./download.cjs'), { unpack } = require('./pack.cjs');

const WIN = process.platform === 'win32', PORT = 47900, VERSION = '1';
// Движок не открывает файлы по пути с кириллицей, поэтому на Windows при таком имени пользователя берём ProgramData.
const home = os.homedir(), ascii = /^[\x20-\x7e]*$/.test(home);
const DATA = process.env.GOLOSA_DATA || (WIN ? (ascii ? path.join(process.env.LOCALAPPDATA || home, 'GolosaData') : path.join(process.env.ProgramData || 'C:\\ProgramData', 'Golosa')) : path.join(app.getPath('appData'), 'GolosaData'));
const D = n => path.join(DATA, n), MODELS = D('models'), BASE = D('base'), VENV = D('venv'), PY = path.join(VENV, ...(WIN ? ['Scripts', 'python.exe'] : ['bin', 'python']));
const RES = app.isPackaged ? process.resourcesPath : __dirname, ENGINE = path.join(RES, 'engine'), UV = path.join(RES, 'bin', WIN ? 'uv.exe' : 'uv');
const HF = 'https://huggingface.co/r3gm/hubert_base/resolve/10ca3ff6e99b8cc6932753989bda20bd4674644e/', RV = 'https://huggingface.co/r3gm/sonitranslate_voice_models/resolve/cbe63a1ea0a4eab00a983c54c4784c1bd9d084c8/';
const FILES = [
  ['config.json', HF, 1420, 'e62ad49f03ab922680f0395669d368fe1b67f8316898b29c5fd2b9c59ca5a3d5'],
  ['model.safetensors', HF, 378298264, 'b6acc85cc132c913188652d408ba1995f192e08a3090767a082ed3ff56897ab3'],
  ['rmvpe.pt', RV, 181189687, 'a5ed4719f59085d1affc5d81354c70828c740584f2d24e782523345a6a278962'],
];

// Голоса докачиваются отдельно от игры, чтобы установщик и обновления были небольшими.
const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, 'voices.json'), 'utf8'));
let win, engine, installer, quitting = false, crashes = [];
const st = { installed: false, installing: false, progress: '', percent: null, error: '', ready: false, device: '', message: '', lan: false, code: '', ips: [], ms: 0, loading: '', pack: '', packBad: false };
const push = (p = {}) => { Object.assign(st, p); if (win && !win.isDestroyed()) win.webContents.send('state', st); };
fs.mkdirSync(MODELS, { recursive: true }); fs.mkdirSync(BASE, { recursive: true });
const cfgFile = D('config.json'); let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch {}
const saveCfg = () => fs.writeFileSync(cfgFile, JSON.stringify(cfg));
if (!cfg.code) { cfg.code = String(crypto.randomInt(100000, 999999)) + crypto.randomBytes(2).toString('hex'); saveCfg(); }
const log = s => { try { fs.appendFileSync(D('log.txt'), s); } catch {} };
try { if (fs.statSync(D('log.txt')).size > 5e6) fs.rmSync(D('log.txt')); } catch {}
const installed = () => { try { return fs.readFileSync(D('installed'), 'utf8') === VERSION && fs.existsSync(PY); } catch { return false; } };

// ---------- установка движка ----------
function run(cmd, args, cwd = DATA) {
  return new Promise((res, rej) => {
    const env = { ...process.env, UV_CACHE_DIR: D('cache'), UV_PYTHON_INSTALL_DIR: D('python'), UV_NO_CONFIG: '1', UV_NO_PROGRESS: '1' }; delete env.VIRTUAL_ENV; delete env.PYTHONHOME; delete env.PYTHONPATH;
    const p = installer = spawn(cmd, args, { env, windowsHide: true, cwd }); let tail = '';
    const on = b => { const s = b.toString(); log(s); tail = (tail + s).slice(-1500); };
    p.stdout.on('data', on); p.stderr.on('data', on); p.on('error', rej); p.on('exit', c => { installer = null; c === 0 ? res() : rej(new Error(tail.trim().split('\n').slice(-4).join(' ') || 'код ' + c)); });
  });
}
const gpu = () => new Promise(r => execFile('nvidia-smi', ['--query-gpu=name,driver_version', '--format=csv,noheader'], { windowsHide: true, timeout: 8000 }, (e, out) => { const [name, driver] = e ? [] : out.trim().split('\n')[0].split(',').map(s => s.trim()); r(name ? { name, driver: parseFloat(driver) } : null); }));
// Базовые модели лежат и на GitHub рядом с голосами, и на прежнем сайте.
async function baseFiles() {
  const all = FILES.reduce((s, f) => s + f[2], 0); let got = 0;
  await Promise.all(FILES.map(([name, base, size, hash]) => download({ urls: size > 1e6 ? [PACK.from + 'base-' + name, base + name] : [base + name], size, hash, file: path.join(BASE, name), onBytes: n => { got += n; basePart = Math.min(100, Math.round(got / all * 100)); if (waitBase) push({ percent: basePart }); } })));
}
let basePart = 0, waitBase = false;
// Голос появляется в папке моделей только целиком. Удалённый пользователем голос больше не качается.
let syncing = false;
const has = id => (cfg.seeded || []).includes(id);
async function place(v, dir) {
  if (has(v.id)) return fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ name: v.name, semitones: v.semitones, base: v.base, index_rate: v.index_rate }));
  fs.rmSync(path.join(MODELS, v.id), { recursive: true, force: true }); await move(dir, path.join(MODELS, v.id)); (cfg.seeded ||= []).push(v.id); saveCfg();
}
// Архив с голосами, скачанный отдельно. Идущая докачка сама пропустит то, что уже взято отсюда.
let packing = false;
async function addPack() {
  if (packing) return; packing = true; const parent = BrowserWindow.getFocusedWindow();
  try {
    const r = await dialog.showOpenDialog(...(parent ? [parent] : []), { title: 'Выбери архив с голосами', properties: ['openFile'], filters: [{ name: 'Архив с голосами', extensions: ['zip'] }] }); if (r.canceled) return;
    await usePack(r.filePaths[0]);
  } finally { packing = false; }
}
async function usePack(file) {
  push({ pack: 'Открываю архив', packBad: false });
  try {
    const list = PACK.list.filter(v => !has(v.id)), free = fs.statfsSync(DATA); if (!list.length) return push({ pack: 'Все голоса уже на месте' });
    if (free.bavail * free.bsize < list.reduce((s, v) => s + v.pth.size + v.index.size, 0) + 1e9) throw new Error('Не хватает места на диске, освободи 3 ГБ');
    const n = await unpack({ file, list, tmp: DATA, ready: place, onPercent: p => push({ pack: `Беру голоса из архива: ${p}%` }) });
    if (!n) throw new Error('В этом архиве нет голосов для игры'); push({ pack: `Взял из архива голосов: ${n}` });
  } catch (e) { log('pack: ' + e.stack + '\n'); push({ pack: String(e.message || e), packBad: true }); }
}
async function syncVoices() {
  if (syncing || quitting) return; syncing = true; cfg.seeded ||= [];
  try {
    const todo = PACK.list.filter(v => !cfg.seeded.includes(v.id)); let n = PACK.list.length - todo.length;
    const need = todo.reduce((s, v) => s + v.pth.size + v.index.size, 0), free = fs.statfsSync(DATA); if (todo.length && free.bavail * free.bsize < need + 1e9) throw new Error(`для голосов нужно ${(need / 1e9 + 1).toFixed(1)} ГБ свободного места`);
    // Два голоса сразу, каждый в несколько соединений. Процент общий на весь набор.
    let got = 0, last = 0, bad = null; const queue = [...todo], say = () => push({ loading: `Докачиваю голоса: ${n} из ${PACK.list.length} готово, ${Math.min(100, Math.floor(got / need * 100))}%` }), onBytes = b => { got += b; if (Date.now() - last > 300) { last = Date.now(); say(); } };
    if (todo.length) say();
    await Promise.all([0, 1].map(async () => { while (queue.length && !bad && !quitting) {
      const v = queue.shift(), tmp = D('seed-' + v.id); if (has(v.id)) { n++; continue; }
      try {
        fs.mkdirSync(tmp, { recursive: true });
        const parts = await Promise.allSettled([['pth', 'model.pth'], ['index', 'model.index']].map(([k, f]) => download({ urls: [`${PACK.from}${v.id}.${k}`], size: v[k].size, hash: v[k].sha, file: path.join(tmp, f), onBytes, unwanted: () => has(v.id) })));
        const fail = parts.find(p => p.status === 'rejected'); if (fail) throw fail.reason;
        await place(v, tmp); n++; say();
      } catch (e) { if (has(v.id)) { fs.rmSync(tmp, { recursive: true, force: true }); n++; } else bad ||= e; }
    } }));
    if (bad) throw bad;
    push({ loading: '' });
  } catch (e) { log('voices: ' + e.stack + '\n'); push({ loading: `Докачка прервалась, скоро продолжу: ${/fetch failed|terminated|нет связи|aborted/i.test(e.message) ? 'нет связи' : e.message}` }); setTimeout(syncVoices, 10000).unref?.(); }
  syncing = false;
}
// Установщик движка сам прогресс не сообщает, поэтому показываем, сколько уже легло на диск.
async function dirSize(d) { let n = 0; for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) { const f = path.join(d, e.name); if (e.isDirectory()) n += await dirSize(f); else if (e.isFile()) n += (await fs.promises.stat(f).catch(() => ({ size: 0 }))).size; } return n; }
async function counted(text, job) {
  let live = true; (async () => { while (live) { const mb = Math.round(await dirSize(D('cache')) / 1e6); if (live && mb > 0) push({ progress: `${text}: уже ${mb < 1000 ? mb + ' МБ' : (mb / 1000).toFixed(1) + ' ГБ'}` }); await new Promise(r => setTimeout(r, 1500)); } })().catch(() => {});
  try { return await job; } finally { live = false; }
}
async function install() {
  if (st.installing) return; push({ installing: true, error: '', percent: null, progress: 'Проверяю компьютер' });
  try {
    const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    if (WIN && ['msvcp140.dll', 'vcruntime140_1.dll'].some(f => !fs.existsSync(path.join(sys32, f)))) throw new Error('Сначала установи Microsoft Visual C++ с сайта Microsoft: https://aka.ms/vs/17/release/vc_redist.x64.exe');
    const card = process.platform === 'darwin' ? null : await gpu(); let backend = 'cpu';
    if (card) { if (card.driver < 528.33) throw new Error(`Драйвер NVIDIA ${card.driver} слишком старый. Обнови драйвер и попробуй снова`); backend = /RTX (PRO )?50\d\d|Blackwell/i.test(card.name) ? 'cu128' : 'cu126'; }
    const free = fs.statfsSync(DATA), gb = free.bavail * free.bsize / 1e9, need = card ? 16 : 7; if (gb < need) throw new Error(`Нужно ${need} ГБ свободного места, сейчас ${gb.toFixed(1)}`);
    // Модели и голоса качаются, пока ставится движок.
    let modelsBad = null; waitBase = false; basePart = 0; const models = baseFiles().catch(e => { modelsBad = e; }); syncVoices();
    push({ progress: 'Ставлю Python' }); await run(UV, ['venv', '--managed-python', '--python', '3.11', '--clear', VENV]);
    const text = card ? `Скачиваю движок для ${card.name}` : 'Скачиваю движок'; push({ progress: text });
    // Имена файлов без пути: uv делит путь с пробелами на части.
    await counted(text, run(UV, ['pip', 'install', '--python', PY, '--only-binary', ':all:', ...(process.platform === 'darwin' ? [] : ['--torch-backend', backend]), '-r', 'requirements.txt', '--overrides', 'overrides.txt'], ENGINE));
    waitBase = true; push({ progress: 'Скачиваю базовые модели', percent: basePart }); await models; if (modelsBad) throw modelsBad;
    fs.rmSync(D('cache'), { recursive: true, force: true }); fs.writeFileSync(D('installed'), VERSION);
    push({ installing: false, installed: true, progress: '', percent: null }); startEngine(); syncVoices();
  } catch (e) { log('\n' + e.stack + '\n'); push({ installing: false, error: String(e.message || e), progress: '', percent: null }); }
}

// ---------- движок ----------
// На Windows python.exe из venv запускает настоящий Python отдельным процессом, поэтому гасим оба.
const kill = p => { if (!p) return; if (WIN) execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); else p.kill(); };
let slow;
function startEngine() {
  if (engine || !installed() || quitting) return; push({ ready: false, message: 'Движок загружается' });
  log(`\n--- ${new Date().toISOString()} игра ${app.getVersion?.()}, запускаю движок\n`);
  clearTimeout(slow); slow = setTimeout(() => { if (engine && !st.ready) push({ message: 'Движок запускается слишком долго. Нажми «Модели», потом «Открыть журнал» и пришли этот файл' }); }, 300000); slow.unref?.();
  const p = engine = spawn(PY, [path.join(ENGINE, 'server.py'), '--port', PORT, '--models', MODELS, '--base', BASE, '--parent', process.pid, ...(cfg.lan ? ['--lan'] : [])], { windowsHide: true, cwd: DATA, stdio: [WIN ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: { ...process.env, GOLOSA_CODE: cfg.lan ? cfg.code : '', PYTORCH_ENABLE_MPS_FALLBACK: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', NUMBA_CACHE_DIR: D('numba') } });
  let buf = ''; p.stdout.on('data', b => { log(b); buf += b; const l = buf.split('\n'); buf = l.pop(); for (const x of l) try { const e = JSON.parse(x); if (e.event === 'state') push({ ready: e.ready, device: e.device || '', message: e.message }); } catch {} });
  p.stderr.on('data', b => log(b)); p.stdin?.on('error', () => {}); p.on('error', e => log(String(e)));
  p.on('exit', (code, sig) => {
    log(`\nдвижок завершился: ${code} ${sig || ''}\n`);
    if (engine === p) engine = null; if (quitting || p.stopped) return; if (code === 3) return push({ ready: false });
    crashes = crashes.filter(t => Date.now() - t < 120000); crashes.push(Date.now());
    if (crashes.length < 4) { push({ ready: false, message: 'Движок упал, перезапускаю' }); setTimeout(startEngine, 2000); } else push({ ready: false, message: 'Движок падает раз за разом. Нажми «Запустить снова» или открой журнал' });
  });
}
const stopEngine = () => new Promise(r => { const p = engine; if (!p) return r(); p.stopped = true; engine = null; p.once('exit', r); kill(p); });
async function call(p, body) { const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(90000) }); if (!r.ok) throw new Error(await r.text()); return r; }

// ---------- модели ----------
const metaFile = id => path.join(MODELS, id, 'meta.json'), okId = id => { if (!/^[a-z0-9]+$/.test(id)) throw new Error('Модель не найдена'); return id; };
const list = () => fs.readdirSync(MODELS).filter(id => /^[a-z0-9]+$/.test(id) && fs.existsSync(metaFile(id))).map(id => ({ id, index: fs.existsSync(path.join(MODELS, id, 'model.index')), ...JSON.parse(fs.readFileSync(metaFile(id), 'utf8')) }));
const api = {
  state: () => st, list, install, 
  restart: async () => { crashes = []; await stopEngine(); startEngine(); },
  log: () => shell.openPath(D('log.txt')),
  add: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Выбери .pth и, если есть, .index', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Модель RVC', extensions: ['pth', 'index'] }] }); if (r.canceled) return null;
    const pths = r.filePaths.filter(f => /\.pth$/i.test(f)), idx = r.filePaths.filter(f => /\.index$/i.test(f)); if (pths.length !== 1 || idx.length > 1) throw new Error('Выбери один файл .pth и при желании один .index');
    const id = Date.now().toString(36), dir = path.join(MODELS, id); fs.mkdirSync(dir);
    try {
      await fs.promises.copyFile(pths[0], path.join(dir, 'model.pth')); if (idx[0]) await fs.promises.copyFile(idx[0], path.join(dir, 'model.index'));
      fs.writeFileSync(metaFile(id), JSON.stringify({ name: path.basename(pths[0]).replace(/\.pth$/i, '').slice(0, 40), semitones: 0, base: 'denis', index_rate: .5 })); if (st.ready) await (await call('/check?model=' + id, ' ')).json(); return id;
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  },
  save: (id, m) => { const old = JSON.parse(fs.readFileSync(metaFile(okId(id)), 'utf8')); fs.writeFileSync(metaFile(id), JSON.stringify({ ...old, name: String(m.name || old.name).slice(0, 40), semitones: Math.max(-24, Math.min(24, Math.round(+m.semitones || 0))), base: ['irina', 'denis', 'dmitri'].includes(m.base) ? m.base : 'denis', index_rate: Math.max(0, Math.min(1, +m.index_rate || 0)) })); },
  remove: async id => { const m = list().find(x => x.id === okId(id)); if (!m) return false; const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Удалить', 'Отмена'], defaultId: 1, cancelId: 1, message: `Удалить модель «${m.name}»?`, detail: 'Удалится только копия внутри программы. Твой исходный файл останется.' }); if (r.response) return false; fs.rmSync(path.join(MODELS, id), { recursive: true, force: true }); return true; },
  listen: async (id, semitones) => { const f = base => path.join(ENGINE, base === 'irina' ? 'sample.wav' : 'sample-m.wav'), m = list().find(x => x.id === okId(id)); const r = await call(`/convert?model=${id}&semitones=${Math.round(semitones)}`, fs.readFileSync(f(m.base))); const s = await (await call('/status')).json(); push({ ms: s.last_ms }); return new Uint8Array(await r.arrayBuffer()); },
  lan: async on => { cfg.lan = !!on; saveCfg(); push({ lan: cfg.lan }); await stopEngine(); startEngine(); },
};
for (const k in api) ipcMain.handle(k, async (e, ...a) => { try { return { ok: await api[k](...a) }; } catch (x) { return { error: String(x.message || x) }; } });

// Окно с моделями открывается из игры; крестик его только прячет.
function open() {
  if (win && !win.isDestroyed()) { win.show(); return win.focus(); }
  win = new BrowserWindow({ width: 720, height: 760, minWidth: 560, minHeight: 480, title: 'Голоса', backgroundColor: '#fffaf0', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true } });
  win.on('page-title-updated', e => e.preventDefault()); win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}
function start() {
  // Голос, убранный из набора: удаляем копию, которую положила сама игра.
  if (cfg.seeded?.includes('zolo')) { fs.rmSync(path.join(MODELS, 'zolo'), { recursive: true, force: true }); cfg.seeded = cfg.seeded.filter(x => x !== 'zolo'); saveCfg(); }
  Object.assign(st, { installed: installed(), lan: !!cfg.lan, code: cfg.code, ips: Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address) });
  startEngine(); if (st.installed) syncVoices();
}
app.on('before-quit', () => { quitting = true; kill(engine); installer?.kill(); });
// Игре отдаём только то, что показывает меню; код для второго компьютера остаётся здесь.
const state = () => { const { installed, installing, progress, percent, error, ready, device, message, loading, pack, packBad } = st; return { installed, installing, progress, percent, error, ready, device, message, loading, pack, packBad, missing: PACK.list.some(v => !has(v.id)) }; };
// Всё, что есть или скоро докачается: игра показывает эти голоса, пока движок не запущен.
const models = () => [...PACK.list.filter(v => !(cfg.seeded || []).includes(v.id)), ...list()].map(({ id, name, base, semitones }) => ({ id, name, base, semitones }));
module.exports = { start, open, install, addPack, usePack, state, models };
