import { Game } from './game.js';
import { UI } from './ui.js';
import { Voices } from './voices.js';
import { Sound, Speech } from './audio.js';
import { TwitchChat, isBot } from './logic/twitch.js';
import { ITEMS } from './hands.js';

const DEFAULTS = { channel: '', voiceVol: 110, sfxVol: 70, musicVol: 60, sens: 100, scopeSens: 100, invert: false, tts: true, maxLen: 180, banned: '', ignore: '', cmdPause: 5, farVoice: true, everyone: false, skins: true, loot: true, maxKids: 24, huntTime: 90, freeze: 5, gagTime: 60, quality: 'high', fps60: /Mac/.test(navigator.platform), rvcHost: '', rvcCode: '', streamer: '' };
const store = {
  defaults: DEFAULTS,
  data: { settings: { ...DEFAULTS }, channels: {} }, tests: {},
  // У каждого канала свои дети и своя доска почёта. Тестовые зрители живут только в памяти.
  get viewers() { return this.data.channels['#' + (this.data.settings.channel || '')] ||= {}; },
  async load() { const d = await (await fetch('/api/state')).json(); this.data = { settings: { ...DEFAULTS, ...d.settings }, channels: d.channels || {}, drops: d.drops || {} };
    // Старый общий список отдаём каналу, который был выбран; тестовых не переносим.
    if (d.viewers && !d.channels) Object.assign(this.viewers, Object.fromEntries(Object.entries(d.viewers).filter(([l]) => !/^test_\d+$/.test(l)))); },
  save() { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 600); },
  flush() { return fetch('/api/state', { method: 'PUT', keepalive: JSON.stringify(this.data).length < 60000, body: JSON.stringify(this.data) }).catch(() => {}); },
};
await Promise.all([store.load(), document.fonts.load('700 20px "Balsamiq Sans"', 'Кк'), document.fonts.load('400 20px "Balsamiq Sans"', 'Кк')]);

const canvas = document.querySelector('#view'), sound = new Sound(), speech = new Speech(sound), voices = new Voices(), ui = new UI(store);
const game = ui.game = new Game(canvas, store, voices, sound, speech, ui);
sound.volumes(store.data.settings); game.music.refresh(); voices.refresh(); setInterval(() => voices.refresh(), 15000);
const chat = new TwitchChat(m => { if (!m.bot && !isBot(m.login, {}, store.data.settings.ignore)) game.chat(m); }, (k, t) => ui.chatStatus(k, t), WebSocket, l => game.removed(l));
voices.onReady = () => game.upgradeVoices();
ui.onChannel = c => { if (game.channel !== undefined && game.channel !== c) for (const k of [...game.kids.values()]) if (!k.test) game.leave(k.login); game.channel = c; store.data.settings.streamer = ''; if (c) chat.connect(c); else { chat.close(); ui.chatStatus('', 'Чат не подключён'); } };

const hud = document.querySelector('#hud'), menu = document.querySelector('#menu');
let free = false;
const lock = () => { sound.ctx.resume(); try { const p = canvas.requestPointerLock({ unadjustedMovement: false }); p?.catch?.(() => { free = true; }); } catch { free = true; } };
const play = () => { game.playing = true; hud.hidden = false; menu.hidden = true; lock(); };
const pause = () => { game.ball.charge = 0; game.setScope(0); game.keys.clear(); ui.menu(play); };
ui.onClose = () => { if (game.playing && menu.hidden) lock(); };

// Тестовые зрители: живут и болтают без подключения к чату.
const NAMES = ['Борщ_Молодой', 'КотВТапках', 'xX_Danya_Xx', 'МамкинМодер', 'Пельмень228', 'LizaChill', 'ДедИнсайд', 'Zloy_Kaktus', 'булочка', 'NeAdmin', 'ТётяМотя', 'Шпрот'], PHRASES = ['Можно выйти?', 'А когда полдник?', 'Он первый начал!', 'Я не сплю, я моргаю медленно', 'Стример, ты лучший', 'Это не я', 'Кто съел мой пластилин?', 'Хочу домой', 'Ахахаха', '!пук', '!рука', '!танец', '!пить', '!помидор', '!пощёчина', '!обнять', '!прятаться'];
const bots = []; let botTimer, testRun = 0;
ui.onTest = () => { const run = testRun; for (let i = 0; i < 4; i++) { const n = NAMES[bots.length % NAMES.length] + (bots.length >= NAMES.length ? bots.length : ''); bots.push({ login: '~test' + bots.length, name: n, role: bots.length % 2 ? 'vip' : 'mod' }); } bots.slice(-4).forEach((b, i) => setTimeout(() => run === testRun && say(b, PHRASES[(bots.length + i * 2) % 9]), i * 700)); clearInterval(botTimer); botTimer = setInterval(() => say(bots[Math.floor(Math.random() * bots.length)], PHRASES[Math.floor(Math.random() * PHRASES.length)]), 3500); };
ui.offTest = () => { clearInterval(botTimer); testRun++; bots.length = 0; for (const k of [...game.kids.values()]) if (k.test) game.leave(k.login); store.tests = {}; };
const say = (b, text) => game.chat({ ...b, text, spoken: text });

addEventListener('mousemove', e => {
  if (!game.playing || ui.open || !menu.hidden || !(document.pointerLockElement === canvas || (free && e.buttons & 2))) return;
  // Некоторые мыши изредка присылают огромный скачок; его отбрасываем.
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  const o = store.data.settings, sens = .0021 * (game.scope ? game.camera.fov / 72 * o.scopeSens : o.sens) / 100; game.yaw -= e.movementX * sens; game.pitch = Math.max(-1.45, Math.min(1.35, game.pitch - e.movementY * sens * (o.invert ? -1 : 1)));
});
canvas.addEventListener('mousedown', e => { if (!game.playing || ui.open || !menu.hidden) return; if (e.button === 2 && document.pointerLockElement === canvas) return game.item === 'awp' ? game.toggleScope() : game.grab(); if (e.button) return; if (document.pointerLockElement !== canvas && !free) return lock(); game.use(); });
addEventListener('mouseup', e => { if (!e.button) game.ball.release(); });
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === canvas) free = false; else if (game.playing && !ui.open && menu.hidden) pause(); });
addEventListener('wheel', e => { if (!game.playing || ui.open || !menu.hidden) return; const now = performance.now(); if (now - (game.wheelAt || 0) < 180) return; game.wheelAt = now; let i = ITEMS.findIndex(x => x.id === game.item), step = Math.sign(e.deltaY); do i = (i + step + ITEMS.length) % ITEMS.length; while (ITEMS[i].id === 'knife' || !game.loot.has(ITEMS[i].id)); game.equip(ITEMS[i].id); });
addEventListener('keydown', e => {
  if (e.code === 'F1') { e.preventDefault(); return ui.open === 'help' ? ui.close() : ui.help(); }
  if (e.code === 'Escape') { if (ui.open) ui.close(); else if (game.playing && menu.hidden && free) pause(); return; }
  if (!game.playing || !menu.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) ui.open === 'list' ? ui.close() : ui.list(); return; }
  if (e.code === 'KeyE' && !e.repeat && ui.open === 'kid') return ui.close();
  if (ui.open) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  game.keys.add(e.code); if (e.repeat) return; if (e.code === 'Space') game.jump();
  const n = /^Digit([1-7])$/.exec(e.code); if (n) game.equip(ITEMS[n[1] - 1].id);
  if (e.code === 'KeyF') game.grab();
  if (e.code === 'KeyM' || (e.code === 'KeyE' && game.boom)) { game.keys.clear(); return ui.musicBox(); }
  if (e.code === 'KeyE' && game.loot.near) return game.loot.take(game.loot.near.id);
  if (e.code === 'KeyE' && !game.useLocker() && game.focus) { game.setScope(0); game.keys.clear(); ui.customize(game.focus); }
  if (e.code === 'KeyQ') game.toggleQuiet();
});
addEventListener('keyup', e => game.keys.delete(e.code)); addEventListener('blur', () => game.keys.clear()); addEventListener('pagehide', () => store.flush());

// Экран на 120 Гц заставляет рисовать вдвое больше кадров, и ноутбук греется: ограничение включается в настройках.
let last = performance.now(), due = 0;
renderLoop(last);
function renderLoop(now) { requestAnimationFrame(renderLoop); if (store.data.settings.fps60) { if (now < due - 1) return; due = Math.max(due + 1000 / 62, now); } let dt = Math.min(.25, (now - last) / 1000); last = now; while (dt > .001) { const step = Math.min(.05, dt); game.update(step); dt -= step; } game.render(); }
ui.menu(play);
Object.assign(window, { game, ui, say }); // для проверки и отладки
