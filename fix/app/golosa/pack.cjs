// Голоса из скачанного вручную архива .zip: берём только знакомые файлы и только с верной контрольной суммой.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto'), { pipeline } = require('stream/promises');

// Оглавление архива лежит в конце файла.
async function entries(file) {
  const fd = await fs.promises.open(file, 'r');
  try {
    const { size } = await fd.stat(), read = async (pos, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fd.read(b, 0, n, pos); if (bytesRead !== n) throw new Error('Архив скачался не целиком'); return b; };
    const n = Math.min(size, 65557), tail = await read(size - n, n), at = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')); if (at < 0 || at + 22 > n) throw new Error('Это не архив или он скачался не целиком');
    const dir = await read(tail.readUInt32LE(at + 16), tail.readUInt32LE(at + 12)), out = [];
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
      const a = dir.readUInt16LE(p + 28), b = dir.readUInt16LE(p + 30), c = dir.readUInt16LE(p + 32), head = dir.readUInt32LE(p + 42), h = await read(head, 30);
      out.push({ name: path.posix.basename(dir.toString('utf8', p + 46, p + 46 + a)), method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), start: head + 30 + h.readUInt16LE(26) + h.readUInt16LE(28) }); p += 46 + a + b + c;
    }
    return out;
  } finally { await fd.close(); }
}
async function extract(file, e, dest, hash, onBytes = () => {}) {
  const h = crypto.createHash('sha256'); if (e.method !== 0 && e.method !== 8) throw new Error('Такой архив не читается');
  await pipeline(fs.createReadStream(file, { start: e.start, end: e.start + e.packed - 1, highWaterMark: 1 << 20 }), ...(e.method ? [zlib.createInflateRaw()] : []), async function* (src) { for await (const c of src) { h.update(c); onBytes(c.length); yield c; } }, fs.createWriteStream(dest));
  if (h.digest('hex') !== hash) throw new Error(`Файл ${e.name} в архиве повреждён, скачай архив заново`);
}
// list: голоса, которых ещё нет. ready(v, папка) забирает готовый голос. Возвращает, сколько добавлено.
async function unpack({ file, list, tmp, ready, onPercent = () => {} }) {
  const all = new Map((await entries(file)).map(e => [e.name, e])), take = list.filter(v => ['pth', 'index'].every(k => all.get(`${v.id}.${k}`)?.size === v[k].size)); let got = 0;
  const total = take.reduce((s, v) => s + v.pth.size + v.index.size, 0);
  for (const v of take) {
    const dir = path.join(tmp, 'pack-' + v.id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    try { for (const k of ['pth', 'index']) await extract(file, all.get(`${v.id}.${k}`), path.join(dir, 'model.' + k), v[k].sha, n => { got += n; onPercent(Math.floor(got / total * 100)); }); await ready(v, dir); }
    catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  }
  return take.length;
}
module.exports = { entries, unpack };
