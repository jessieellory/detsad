import { spawn, spawnSync, execFileSync, execSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const L = process.env.LOCALAPPDATA, RES = path.join(L, 'Programs', 'detsad', 'resources'), OLD = path.resolve('old'), DATA = path.resolve('data'), env = { ...process.env, GOLOSA_DATA: DATA }, t0 = Date.now();
const say = (...a) => console.log(`[${((Date.now() - t0) / 1e3).toFixed(0)}s]`, ...a), sleep = ms => new Promise(r => setTimeout(r, ms)); fs.mkdirSync('out', { recursive: true }); fs.mkdirSync(DATA);
const py = () => execSync('tasklist /FI "IMAGENAME eq python.exe" /NH /FO CSV').toString().split('\n').filter(l => /python/i.test(l)).map(l => l.split('","')[1]);
fs.writeFileSync('setup.exe', Buffer.from(await (await fetch('https://github.com/jessieellory/detsad/releases/download/v1.1.3/Detsad-Setup.exe')).arrayBuffer()));
execFileSync(path.resolve('setup.exe'), ['/S']); await sleep(5000); try { execSync('taskkill /F /IM Detsad.exe', { stdio: 'pipe' }); } catch {} fs.cpSync(RES, OLD, { recursive: true });
fs.cpSync('fix/app', path.join(RES, 'app'), { recursive: true }); fs.cpSync('fix/engine', path.join(RES, 'engine'), { recursive: true }); say('файлы готовы');
const list = JSON.parse(fs.readFileSync(path.join(RES, 'app', 'golosa', 'voices.json'))).list; fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ code: '000000test', seeded: list.map(v => v.id).filter(i => !['dk', 'macan', 'krug'].includes(i)) }));
const host = (res, act, sec) => spawn(process.execPath, ['host.cjs', res, act, String(sec)], { env, stdio: ['ignore', 'inherit', 'inherit'] }), end = p => new Promise(r => p.exitCode !== null ? r(p.exitCode) : p.on('exit', r));
say('УСТАНОВКА'); const c = await end(host(RES, 'install', 1200)); if (c) { fs.cpSync(path.join(DATA, 'log.txt'), 'out/log.txt'); process.exit(c); }
await sleep(3000); for (const p of py()) try { execSync(`taskkill /F /T /PID ${p}`, { stdio: 'pipe' }); } catch {}
const dump = n => { for (const p of py()) { const r = spawnSync(path.join(RES, 'bin', 'uv.exe'), ['tool', 'run', 'py-spy', 'dump', '--pid', p], { encoding: 'utf8', timeout: 60000 }); if (/Thread/.test(r.stdout)) { fs.appendFileSync('out/stack-' + n + '.txt', r.stdout); console.log(r.stdout.slice(0, 2500)); } } };
const log = s => fs.appendFileSync(path.join(DATA, 'log.txt'), `\n===== ${s} =====\n`);
// Первый прогон новой версии прогревает диск, чтобы старая не проиграла из-за холодного старта.
for (const [name, res, sec] of [['НОВАЯ 1', RES, 300], ['СТАРАЯ', OLD, 150], ['НОВАЯ 2', RES, 300]]) {
  log(name); say(name); for (const f of ['ready', 'done']) fs.rmSync(f, { force: true }); const p = host(res, 'start', sec); const stop = Date.now() + sec * 1e3 - 25000;
  while (!fs.existsSync('done') && p.exitCode === null && Date.now() < stop) await sleep(500);
  say(name, 'готова:', fs.existsSync('ready'), 'фразы:', fs.existsSync('done')); if (!fs.existsSync('ready')) dump(name.startsWith('СТ') ? 'old' : 'new');
  if (p.exitCode === null) p.kill(); await end(p); const k = Date.now(); while (py().length && Date.now() - k < 10000) await sleep(300); say('игра закрыта силой, python остался:', py().length); for (const x of py()) try { execSync(`taskkill /F /T /PID ${x}`, { stdio: 'pipe' }); } catch {} await sleep(1500);
}
fs.cpSync(path.join(DATA, 'log.txt'), 'out/log.txt');
