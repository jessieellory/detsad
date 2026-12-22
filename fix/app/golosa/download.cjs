// Быстрая докачка: файл кусками в несколько соединений, после обрыва продолжает с того же места.
const fs = require('fs'), crypto = require('crypto');
const CHUNK = 6 * 1024 * 1024, TRIES = 8;

const sha = f => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
// Антивирус на Windows держит свежий файл ещё пару секунд, и переименование падает: пробуем снова.
async function move(from, to, rename = fs.renameSync) { for (let t = 0; ; t++) try { return rename(from, to); } catch (e) { if (t >= 24 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 400)); } }
// Общий предел соединений на все файлы сразу.
function limiter(max) { let n = 0; const q = []; return async f => { if (n >= max) await new Promise(r => q.push(r)); else n++; try { return await f(); } finally { const next = q.shift(); if (next) next(); else n--; } }; }
const shared = limiter(12);

// urls: одинаковые копии файла, при сбое берётся следующая. onBytes получает прирост, при битом файле отрицательный.
async function download({ urls, size, hash, file, onBytes = () => {}, unwanted = () => false, streams = 8, chunk = CHUNK, limit = shared, stall = 20000, pause = 1000, fetch = globalThis.fetch }) {
  if (fs.existsSync(file) && fs.statSync(file).size === size && await sha(file) === hash) { onBytes(size); return; }
  const part = file + '.part', map = file + '.map', count = Math.ceil(size / chunk), len = i => Math.min(chunk, size - i * chunk); let done = new Set();
  try { const m = JSON.parse(fs.readFileSync(map, 'utf8')); if (m.hash === hash && m.chunk === chunk && fs.statSync(part).size === size) done = new Set(m.done.filter(i => Number.isInteger(i) && i >= 0 && i < count)); } catch {}
  const fd = await fs.promises.open(part, done.size ? 'r+' : 'w'); let credited = 0; const add = n => { credited += n; onBytes(n); };
  const save = () => fs.writeFileSync(map, JSON.stringify({ hash, chunk, done: [...done] }));
  try {
    if (!done.size) await fd.truncate(size); for (const i of done) add(len(i));
    const todo = []; for (let i = 0; i < count; i++) if (!done.has(i)) todo.push(i); let failed = null;
    const one = async i => {
      for (let t = 0; ; t++) {
        if (unwanted()) throw failed ||= Object.assign(new Error('больше не нужен'), { unwanted: true });
        let got = 0; const stop = new AbortController(); let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('нет связи')), stall); };
        try {
          alive(); const from = i * chunk, r = await fetch(urls[t % urls.length], { headers: { Range: `bytes=${from}-${from + len(i) - 1}` }, signal: stop.signal });
          if (r.status !== 206 && !(r.status === 200 && count === 1)) { r.body?.cancel().catch(() => {}); throw new Error(`Не скачался файл (${r.status})`); }
          for await (const c of r.body) { alive(); if (unwanted()) throw new Error('больше не нужен'); if (got + c.length > len(i)) throw new Error('Сервер прислал лишнее'); await fd.write(c, 0, c.length, from + got); got += c.length; add(c.length); }
          if (got !== len(i)) throw new Error('нет связи'); done.add(i); save(); return;
        } catch (e) { stop.abort(); add(-got); if (failed) throw failed; if (unwanted()) continue; if (t + 1 >= TRIES) throw e; await new Promise(r => setTimeout(r, Math.min(15000, pause * 2 ** t))); }
        finally { clearTimeout(timer); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(streams, todo.length) }, async () => { while (todo.length && !failed) { const i = todo.shift(); try { await limit(() => one(i)); } catch (e) { failed ||= e; } } }));
    if (failed) throw failed;
  } catch (e) { onBytes(-credited); throw e; } finally { await fd.close(); }
  if (await sha(part) !== hash) { fs.rmSync(part, { force: true }); fs.rmSync(map, { force: true }); onBytes(-credited); throw new Error('Файл скачался с ошибкой, попробуй ещё раз'); }
  await move(part, file); fs.rmSync(map, { force: true });
}
module.exports = { download, limiter, move };
