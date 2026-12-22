import { spawn, execFileSync, execSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const L = process.env.LOCALAPPDATA, APP = path.join(L, 'Programs', 'detsad'), EXE = path.join(APP, 'Detsad.exe'), DATA = path.join(L, 'GolosaData'), U = 'http://127.0.0.1:47800', t0 = Date.now();
const say = (...a) => console.log(`[${((Date.now() - t0) / 1e3).toFixed(0)}s]`, ...a), sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync('out', { recursive: true });
const get = async (p, o) => (await fetch(U + p, { ...o, signal: AbortSignal.timeout(20000) })).json(), post = p => get(p, { method: 'POST' });
const procs = n => execSync(`tasklist /FI "IMAGENAME eq ${n}" /NH /FO CSV`).toString().split('\n').filter(l => l.toLowerCase().includes(n.toLowerCase())).length;
const launch = async () => { const p = spawn(EXE, [], { detached: true, stdio: 'ignore' }); p.unref(); for (let i = 0; i < 60; i++) { try { await get('/api/neuro'); return p; } catch { await sleep(1000); } } throw new Error('игра не открылась'); };
const quit = async force => { try { execSync(force ? 'taskkill /F /IM Detsad.exe' : 'taskkill /IM Detsad.exe', { stdio: 'pipe' }); } catch (e) { say('taskkill:', String(e.stderr).trim().slice(0, 150)); } for (let i = 0; i < 20 && (procs('Detsad.exe') || procs('python.exe')); i++) await sleep(500); say(`после закрытия (${force ? 'силой' : 'обычно'}): игра ${procs('Detsad.exe')}, python ${procs('python.exe')}`); };
const shot = n => { try { execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);$i.Save('${path.resolve('out', n)}')`]); } catch (e) { say('снимок не вышел'); } };
const watch = async (sec, stop) => { let last = '', s; for (const end = Date.now() + sec * 1e3; Date.now() < end; await sleep(1500)) { s = await get('/api/neuro').catch(() => s); if (!s) continue; const m = JSON.stringify([s.ready, s.device, s.progress.replace(/: уже.*/, ''), s.message, s.error]); if (m !== last) say(last = m); if (stop(s)) break; } return s; };

fs.writeFileSync('setup.exe', Buffer.from(await (await fetch('https://github.com/jessieellory/detsad/releases/download/v1.1.3/Detsad-Setup.exe')).arrayBuffer()));
execFileSync(path.resolve('setup.exe'), ['/S']); for (let i = 0; i < 60 && !fs.existsSync(EXE); i++) await sleep(1000); await sleep(5000); say('1.1.3 поставлена');
await quit(true); await launch(); await post('/api/neuro?do=install');
let s = await watch(900, s => s.installed || s.error); if (s.error) { fs.copyFileSync(path.join(DATA, 'log.txt'), 'out/log.txt'); throw new Error(s.error); }
say('СТАРАЯ версия: движок стоит, жду запуска до 180 с'); s = await watch(180, s => s.ready); say('СТАРАЯ итог: ready =', s.ready);
await quit(false);
fs.appendFileSync(path.join(DATA, 'log.txt'), '\n===== ИСПРАВЛЕНО =====\n'); fs.cpSync('fix/app', path.join(APP, 'resources', 'app'), { recursive: true }); fs.cpSync('fix/engine', path.join(APP, 'resources', 'engine'), { recursive: true });
let p = await launch(); say('НОВАЯ версия запущена'); s = await watch(300, s => s.ready); say('НОВАЯ итог: ready =', s.ready);
try {
  const r = await fetch(U + '/api/tts', { method: 'POST', body: JSON.stringify({ text: 'Привет, это проверка.', base: 'denis', rvc: 'dk', semitones: 0 }), signal: AbortSignal.timeout(120000) }), b = await r.arrayBuffer(); say('фраза:', r.status, r.headers.get('x-engine'), b.byteLength); fs.writeFileSync('out/dk.wav', Buffer.from(b));
} catch (e) { say('фраза не вышла:', e.message); }
shot('window.png'); say('экран до:', JSON.stringify(await get('/api/screen'))); await post('/api/screen'); await sleep(2500); say('после кнопки:', JSON.stringify(await get('/api/screen'))); shot('full.png');
await quit(false); await launch(); await sleep(2000); say('после перезапуска:', JSON.stringify(await get('/api/screen'))); s = await watch(200, s => s.ready); say('второй запуск: ready =', s.ready);
await quit(true); fs.copyFileSync(path.join(DATA, 'log.txt'), 'out/log.txt'); process.exit(0);
