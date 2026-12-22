const { app, BrowserWindow, shell, Menu, session } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const { createGameServer, listen } = require('./server/server.cjs');
const { createUpdater } = require('./updater.cjs');

let win, server, neuro;
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

app.whenReady().then(async () => {
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  // Если нейроголоса не завелись, игра всё равно работает на обычных.
  try { neuro = require(app.isPackaged ? './golosa/main.cjs' : '../voices/main.cjs'); neuro.start(); } catch (e) { console.error('Голоса:', e); neuro = null; }
  // Обновляется только установленная игра. Проверяем при запуске и потом раз в шесть часов.
  const updater = app.isPackaged ? createUpdater({ version: app.getVersion(), quit: () => app.quit(), openPage: u => shell.openExternal(u) }) : null;
  if (updater) {
    // Скачанный прошлым обновлением установщик больше не нужен.
    for (const d of fs.readdirSync(os.tmpdir())) if (d.startsWith('detsad-update-')) try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); } catch {}
    updater.check(); setInterval(updater.check, 6 * 3600e3); }
  // Полный экран запоминается между запусками.
  const screenFile = path.join(app.getPath('userData'), 'screen.json'); let full = false; try { full = JSON.parse(fs.readFileSync(screenFile, 'utf8')).full === true; } catch {}
  const screen = { state: () => ({ full: !!win?.isFullScreen() }), toggle: () => { full = !win.isFullScreen(); win.setFullScreen(full); try { fs.writeFileSync(screenFile, JSON.stringify({ full })); } catch {} } };
  server = createGameServer({ neuro, screen, models: neuro?.models, updater, webDir: path.join(__dirname, 'web'), voicesDir: path.join(__dirname, 'voices'), dataDir: app.getPath('userData') });
  const port = await listen(server), url = `http://127.0.0.1:${port}/`;
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['pointerLock', 'fullscreen'].includes(perm)));
  win = new BrowserWindow({ width: 1600, height: 900, minWidth: 960, minHeight: 600, ...(full ? { fullscreen: true } : {}), backgroundColor: '#fff3dc', title: 'Детсад', webPreferences: { backgroundThrottling: false, sandbox: true } });
  win.on('page-title-updated', e => e.preventDefault());
  win.webContents.on('will-navigate', (e, to) => { if (!to.startsWith(url)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:/.test(u)) shell.openExternal(u); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && !i.isAutoRepeat && (i.key === 'F11' || (i.alt && i.key === 'Enter'))) { e.preventDefault(); screen.toggle(); } });
  win.loadURL(url);
  win.on('closed', () => app.quit());
}).catch(e => { require('electron').dialog.showErrorBox('Детсад не запустился', String(e.message || e)); app.quit(); });
app.on('window-all-closed', () => app.quit());
app.on('quit', () => server?.close());
