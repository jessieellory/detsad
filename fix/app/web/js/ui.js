import * as THREE from 'three';
import { ICONS } from './icons.js';
import { ITEMS } from './hands.js';
import { EMOTIONS, SAD } from './kid.js';
import { isBot } from './logic/twitch.js';
import { HAIR, HATS, HAIR_COLORS, EYE_COLORS, CLOTH_COLORS, SKIN_COLORS, TOPS, BAGS, defaultLook, rollSkins, seeded } from './logic/profile.js';
import { cleanChannel } from './logic/twitch.js';

const $ = s => document.querySelector(s);
// Всё, что приходит из чата, вставляется только как текст.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'html' ? e.innerHTML = v : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false)); return e;
}
const seg = (opts, cur, set, label) => { const w = h('div', { className: 'seg', role: 'group', 'aria-label': label }); for (const [k, n] of Object.entries(opts)) w.append(h('button', { type: 'button', textContent: n, className: k === cur ? 'on' : '', onclick: e => { w.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); set(k); } })); return w; };
const swatch = (cols, cur, set, label) => { const w = h('div', { className: 'sw', role: 'group', 'aria-label': label }); cols.forEach((c, i) => w.append(h('button', { type: 'button', style: `background:${c}`, className: c === cur ? 'on' : '', 'aria-label': `${label} ${i + 1}`, onclick: e => { w.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); set(c); } }))); return w; };
const range = (label, min, max, step, val, fmt, set) => { const o = h('em', { textContent: fmt(val) }); return h('label', { className: 'f' }, h('span', {}, label, o), h('input', { type: 'range', min, max, step, value: val, oninput: e => { o.textContent = fmt(+e.target.value); set(+e.target.value); } })); };
const check = (label, val, set) => h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: val, onchange: e => set(e.target.checked) }), label);
const pc = v => Math.round(v * 100) + '%';

const COMMANDS = [
  ['!пук', 'Персонаж пукает. Соседи в шоке.'], ['!голос', 'Следующий голос. Можно сразу номером: !голос 5'], ['!помидор', 'Бросок в воспитателя. Шанс попасть 5%, зато на весь экран.'],
  ['!рука', 'Поднять руку.'], ['!пить', 'Выпить свою воду. Если пусто, попытка отобрать чужую с шансом 5%.'], ['!танец', 'Танец на 5 секунд.'],
  ['!пощёчина', 'Подойти и дать пощёчину воспитателю.'], ['!обнять', 'Подойти и обнять.'], ['!прятаться', 'Накрыться коробкой на 10 секунд. Спасает и от ножа, если не подойдут вплотную.'],
];

export class UI {
  constructor(store) {
    this.store = store; this.labels = new Map(); this.open = null; this.v = new THREE.Vector3();
    ITEMS.forEach((it, i) => $('#slots').append(h('div', { id: 'slot-' + it.id, title: it.name, html: `<b>${i + 1}</b>${ICONS[it.id]}` }))); this.slot('hands');
    // Клякса: рваный край из кругов разного размера и подтёки под ней.
    const R = seeded(77), rr = (a, b) => a + R() * (b - a), red = ['#d3281a', '#e03a26', '#c42015'];
    const blob = (x, y, r, i) => {
      let o = '', c = red[i % 3]; for (let j = 0; j < 3; j++) { const w = rr(.1, .2) * r, dx = rr(-.55, .55) * r, l = rr(1.3, 2.5) * r; o += `<rect class="drip" x="${x + dx - w / 2}" y="${y}" width="${w}" height="${l}" rx="${w / 2}" fill="${c}"/><circle class="drip" cx="${x + dx}" cy="${y + l - w * .3}" r="${w * .8}" fill="${c}"/>`; }
      o += `<circle cx="${x}" cy="${y}" r="${r * .76}" fill="${c}"/>`; const n = 26; for (let j = 0; j < n; j++) { const t = j / n * 6.283, d = r * rr(.6, 1.12), q = r * rr(.06, .2); o += `<circle cx="${x + Math.cos(t) * d}" cy="${y + Math.sin(t) * d}" r="${q}" fill="${c}"/>`; if (R() < .55) o += `<circle cx="${x + Math.cos(t) * r * rr(1.2, 1.7)}" cy="${y + Math.sin(t) * r * rr(1.2, 1.7)}" r="${r * rr(.03, .1)}" fill="${c}"/>`; }
      o += `<path d="M${x - r * .5} ${y - r * .35}q${r * .3} ${-r * .4} ${r * .75} ${-r * .2}" stroke="#ff8a70" stroke-width="${r * .08}" stroke-linecap="round" fill="none" opacity=".7"/>`;
      for (let j = 0; j < 5; j++) { const t = rr(0, 6.28), d = r * rr(.1, .6); o += `<ellipse cx="${x + Math.cos(t) * d}" cy="${y + Math.sin(t) * d}" rx="${r * .055}" ry="${r * .035}" fill="#ffd98a" transform="rotate(${rr(0, 180)} ${x + Math.cos(t) * d} ${y + Math.sin(t) * d})"/>`; } return o;
    };
    $('#splat').innerHTML = `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice">${[[74, 38, 25], [97, 50, 17], [60, 56, 14], [22, 20, 19], [138, 22, 21], [26, 68, 17], [136, 68, 19], [60, 82, 13], [104, 84, 14], [52, 8, 12], [108, 6, 13], [4, 44, 11], [157, 46, 12]].map((q, i) => blob(...q, i)).join('')}</svg>`; $('#hit').innerHTML = ICONS.palm;
  }

  // ---------- эффекты ----------
  mood(m) { $('#banner').hidden = true; document.body.classList.toggle('hunt', m === 'hunt'); document.body.classList.toggle('night', m === 'night'); }
  slot(id) { ITEMS.forEach(i => $('#slot-' + i.id).classList.toggle('on', i.id === id)); this.item = ITEMS.find(i => i.id === id); }
  slap(side) { const e = $('#hit'); e.className = side > 0 ? 'l' : 'r'; void e.offsetWidth; e.classList.add('on'); }
  splat() { const e = $('#splat'); e.classList.remove('on'); e.innerHTML += ''; void e.offsetWidth; e.classList.add('on'); clearTimeout(this.st); this.st = setTimeout(() => e.classList.remove('on'), 3000); }
  hearts() { for (let i = 0; i < 12; i++) { const e = h('i', { html: ICONS.heart, style: `left:${5 + Math.random() * 90}%;animation-delay:${Math.random() * .7}s` }); $('#hearts').append(e); setTimeout(() => e.remove(), 3300); } }
  toast(text, kind = '') { const e = h('div', { textContent: text, className: kind }); const box = $('#toasts'); box.append(e); while (box.children.length > 5) box.firstChild.remove(); setTimeout(() => { e.style.opacity = 0; setTimeout(() => e.remove(), 400); }, 4500); }
  // Лента попаданий, как в КС: кто, чем, как и кого.
  feed(weapon, victim, { head, noscope } = {}) {
    const icon = (n, t) => h('i', { html: ICONS[n], title: t }), e = h('div', {}, h('b', { textContent: this.store.data.settings.streamer || this.store.data.settings.channel || 'Воспитатель' }), icon(weapon + 'Feed', ''), noscope && icon('noscope', 'Без прицела'), head && icon('headshot', 'В голову'), h('b', { textContent: victim }));
    e.children[1].className = 'gun'; const box = $('#feed'); box.append(e); while (box.children.length > 5) box.firstChild.remove(); setTimeout(() => { e.style.opacity = 0; setTimeout(() => e.remove(), 400); }, 7000);
  }
  scope(level) { document.body.classList.toggle('scoped', level > 0); }
  banner(a, b) { const e = $('#banner'); e.hidden = true; e.children[0].textContent = a; e.children[1].textContent = b; void e.offsetWidth; e.hidden = false; clearTimeout(this.bt); this.bt = setTimeout(() => { e.hidden = true; }, 4500); }
  chatStatus(kind, text) { const e = $('#chat'); e.className = kind; e.lastElementChild.textContent = text; }

  // ---------- подписи и облачка ----------
  dropLabel(k) { const l = this.labels.get(k); if (l) { l.tag.remove(); l.bub.remove(); this.labels.delete(k); } }
  frame(g) {
    const W = innerWidth, H = innerHeight, cam = g.camera, hunt = g.mode === 'hunt', placed = [];
    const list = [...g.kids.values()].map(k => ({ k, d: k.pos.distanceTo(cam.position) })).sort((a, b) => a.d - b.d);
    for (const { k, d } of list) {
      let l = this.labels.get(k); if (!l) { l = { tag: h('div', { className: 'tag' }), bub: h('div', { className: 'bubw' }, h('div', { className: 'bub' })) }; this.labels.set(k, l); $('#labels').append(l.tag, l.bub); }
      const sig = k.p.role + (k.p.wins ? 1 : 0) + k.name; if (l.sig !== sig) { l.sig = sig; l.tag.replaceChildren(); if (ICONS[k.p.role]) l.tag.append(h('span', { html: ICONS[k.p.role] })); if (k.p.wins) l.tag.append(h('span', { html: ICONS.crown })); l.tag.append(k.name); }
      k.model.head.getWorldPosition(this.v); const low = k.model.pose === 'sleep' || k.model.box.visible; if (k.model.box.visible) this.v.y = k.pos.y + .55; this.v.y += low ? .4 : .55; this.v.project(cam);
      const front = !(k.goneUntil > g.time) && !(k.locker && k.locker.open < .3) && this.v.z < 1 && Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.3, seen = front && !(g.pos.z < -6.8 || k.pos.z < -6.8 ? g.world.blocked(cam.position, k.pos) : false);
      const x = (this.v.x + 1) / 2 * W, y = (1 - this.v.y) / 2 * H, s = Math.max(.62, Math.min(1.15, 4.4 / d)), tag = seen && !hunt && !g.scope && g.inspect !== k && d < 16, bub = seen && k.bubble;
      const vis = (e, on) => { if (e.on !== on) { e.on = on; e.style.display = on ? '' : 'none'; } }; vis(l.tag, tag); vis(l.bub, !!bub);
      if (tag) { l.tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%) scale(${s})`; l.tag.style.zIndex = 1000 - Math.round(d * 20); if (l.foc !== (g.focus === k)) l.tag.classList.toggle('focus', l.foc = g.focus === k); }
      if (bub) {
        const b = l.bub.firstChild; if (l.text !== k.bubble.text) { l.text = b.textContent = k.bubble.text; l.w = 0; } if (!l.w) { l.w = b.offsetWidth; l.h = b.offsetHeight; }
        // Облачка не накрывают друг друга: дальнее поднимается выше ближнего.
        const w = l.w * s, hh = l.h * s; let by = y - (tag ? 32 * s : 4), bx = Math.max(w / 2 + 8, Math.min(W - w / 2 - 8, x)); by = Math.max(hh + 12, by);
        for (const p of placed) if (Math.abs(p.x - bx) < (p.w + w) / 2 && by > p.y - p.h && by - hh < p.y) by = p.y - p.h - 12;
        if (by < hh + 8) { l.bub.on = false; l.bub.style.display = 'none'; continue; } // места сверху больше нет
        placed.push({ x: bx, y: by, w, h: hh }); l.bub.style.transform = `translate(${bx}px,${by}px) translate(-50%,-100%) scale(${s})`; l.bub.style.transformOrigin = '50% 100%'; l.bub.style.zIndex = 2000 - Math.round(d * 20);
      }
    }
    for (const id of ['knife', 'awp']) { const e = $('#slot-' + id), lost = !g.loot.has(id), n = id === 'awp' && g.loot.on && !lost ? String(Math.max(0, g.loot.ammo)) : ''; if (e.lost !== lost) e.classList.toggle('lost', e.lost = lost); if (e.dataset.n !== n) e.dataset.n = n; }
    const D = $('#disco'), glow = g.world.disco.on > .02 ? g.world.disco.on * (.16 + .12 * g.music.level + .14 * g.music.pulse) : 0; if (this.glow !== glow) { this.glow = glow; D.style.opacity = glow.toFixed(3); D.style.setProperty('--a', (g.time * 22 % 360).toFixed(0)); }
    const ch = g.ball.charge; if (this.ch !== ch) { this.ch = ch; $('#cross').classList.toggle('charge', ch > .12); $('#cross').style.setProperty('--p', ch); }
    const T = $('#timer'), rem = hunt ? g.huntEnd - g.time : g.mode === 'quiet' ? g.quietEnd - g.time : 0; T.hidden = !rem;
    if (rem) { const head = hunt && g.frozen, left = [...g.kids.values()].filter(k => k.hiding).length, a = head ? String(Math.ceil(g.huntGo - g.time)) : `${Math.floor(rem / 60)}:${String(Math.floor(rem % 60)).padStart(2, '0')}`, b = head ? 'Ты замер, дети убегают' : hunt ? `Прячутся: ${left}` : 'Тихий час'; if (T.children[0].textContent !== a) T.children[0].textContent = a; if (T.children[1].textContent !== b) T.children[1].textContent = b; }
    const f = g.focus && !this.open ? g.focus : null, sad = f && this.item.id === 'hands' && !hunt && g.music.disco && SAD.includes(f.model.emotion), hint = this.open ? '' : g.carry ? `${g.toiletNear() ? 'ЛКМ — смыть в унитаз' : 'ЛКМ — бросить'}   ПКМ — поставить` : g.loot.near ? (g.loot.near.id === 'awp' ? 'E — взять АВП' : 'E — взять нож и начать охоту') : g.boom ? 'E — магнитофон' : g.locker ? (g.locker.want && g.locker.kid ? (hunt && g.item === 'knife' ? 'ЛКМ — поймать' : g.locker.kid.name) : `E — ${g.locker.want ? g.locker.shut : g.locker.act}`) : g.item === 'ball' && g.ball.state !== 'hand' ? (g.ball.state === 'fly' ? 'ЛКМ — вернуть мяч' : '') : sad ? `${f.name} плачет и не танцует\nЛКМ — погладить, ПКМ — взять` : f ? `${f.name}\n${this.item.hint}   E — настроить${this.item.id === 'awp' ? '' : '   ПКМ — взять'}` : hunt && !this.open && !g.frozen ? 'ЛКМ — поймать' : ''; const wait = hunt && (g.frozen || (g.item === 'knife' && g.time < g.knifeAt)); if (this.waiting !== wait) $('#cross').classList.toggle('wait', this.waiting = wait); if (this.hintText !== hint) { this.hintText = hint; $('#hint').textContent = hint; $('#hint').classList.toggle('low', !!(g.carry || g.locker || g.boom || g.loot.near || (g.item === 'ball' && g.ball.state === 'fly'))); $('#cross').classList.toggle('on', !!(f || g.locker || g.boom || g.carry || g.loot.near)); }
  }

  // ---------- окна ----------
  show(name, title, body, { side = false, tabs, nav, footer } = {}) {
    const kid = this.game.inspect; if (this.open) this.close(true); if (name === 'kid') this.game.inspect = kid; this.open = name; const w = $('#win'); w.className = 'sheet' + (side ? ' side' : ''); w.dataset.win = name; w.hidden = false; $('#veil').hidden = side; $('#cross').hidden = true;
    w.replaceChildren(h('header', {}, h('h2', { textContent: title }), tabs, h('button', { className: 'x', textContent: 'Закрыть', onclick: () => this.close() })), ...[nav, h('div', { className: 'body' }, body), footer].filter(Boolean)); document.exitPointerLock?.();
  }
  close(silent) { if (!this.open) return; this.open = null; $('#win').hidden = $('#veil').hidden = true; $('#cross').hidden = false; this.game.inspect = null; clearInterval(this.poll); this.roster = this.music = null; if (!silent) this.onClose?.(); }

  menu(start) {
    const m = $('#menu'), s = this.store.data.settings, paused = this.game.playing, inp = h('input', { type: 'text', value: s.channel, placeholder: 'название канала', autocomplete: 'off', spellcheck: false, 'aria-label': 'Канал Twitch' });
    const go = () => { const c = cleanChannel(inp.value); if (c !== s.channel || !paused) { s.channel = c; this.store.save(); this.onChannel(c); } m.hidden = true; start(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const off = h('button', { textContent: 'Убрать тестовых зрителей', hidden: ![...this.game.kids.values()].some(k => k.test), onclick: () => { this.offTest(); off.hidden = true; off.previousSibling.textContent = 'Добавить тестовых зрителей'; } });
    const full = h('div', { hidden: true }); this.fullscreen(full);
    m.replaceChildren(h('h1', { textContent: 'Детсад' }), h('p', { textContent: paused ? 'Пауза только у меню: дети продолжают шалить.' : 'Твои модераторы и VIP сидят на ковре. Ты воспитатель.' }), h('div', { className: 'col' },
      h('label', { className: 'f', style: 'margin:0' }, h('span', { textContent: 'Канал Twitch' }), inp),
      h('button', { className: 'go', textContent: paused ? 'Продолжить' : 'Начать', onclick: go }),
      h('div', { className: 'row' }, h('button', { textContent: 'Инструкция', onclick: () => this.help() }), h('button', { textContent: 'Настройки', onclick: () => this.settings() })),
      h('button', { textContent: 'Добавить тестовых зрителей', onclick: e => { this.onTest(); e.currentTarget.textContent = 'Добавлены. Ещё?'; off.hidden = false; } }), off, full), h('div', { id: 'neuro', hidden: true }), h('div', { id: 'update', hidden: true }));
    m.hidden = false; this.neuro(); this.update(); clearInterval(this.neuroTimer); this.neuroTimer = setInterval(() => m.hidden ? clearInterval(this.neuroTimer) : (this.neuro(), this.update()), 1000);
  }
  // Обновление: игра сама узнаёт о новой версии, а ставит её только по кнопке.
  async update(act) {
    let s; try { s = await (await fetch('/api/update' + (act ? '?do=' + act : ''), { method: act ? 'POST' : 'GET' })).json(); } catch { return; }
    const box = $('#update'), sig = JSON.stringify(s); if (!box || s.absent || box.dataset.sig === sig) return s; box.dataset.sig = sig; box.hidden = false;
    const btn = (t, a) => h('button', { className: 'x', textContent: t, onclick: () => this.update(a) }), note = t => h('p', { className: 'note', textContent: t }), line = (t, b) => h('div', { className: 'line' }, h('b', { textContent: t }), b || '');
    if (s.installing) { const bar = h('progress', { max: 100 }); bar.value = s.percent || 0; box.replaceChildren(line(`Качаю версию ${s.latest}`), bar, note('Потом игра сама закроется и откроется заново. Дети и настройки сохранятся.')); }
    else if (s.available) box.replaceChildren(line(`Вышла версия ${s.latest}`, btn(s.error ? 'Попробовать снова' : 'Обновить', 'install')), ...(s.error ? [h('p', { className: 'note err', textContent: s.error }), btn('Скачать вручную', 'page')] : []));
    else box.replaceChildren(line(`Версия ${s.version}`, btn(s.checking ? 'Проверяю…' : 'Проверить обновления', 'check')), ...(s.error ? [h('p', { className: 'note err', textContent: s.error })] : s.checked ? [note('Это последняя версия.')] : []));
    return s;
  }
  // Нейроголоса в меню: установка одной кнопкой, прогресс, ошибка или «работают».
  async neuro(act) {
    let s; try { s = await (await fetch('/api/neuro' + (act ? '?do=' + act : ''), { method: act ? 'POST' : 'GET' })).json(); } catch { return; }
    const box = $('#neuro'), sig = JSON.stringify(s); if (!box || box.dataset.sig === sig) return; box.dataset.sig = sig; box.hidden = false;
    if (s.absent) return box.replaceChildren(h('p', { className: 'note', textContent: this.game.voices.ready ? 'Нейроголоса подключены.' : 'Это превью в браузере. Нейроголоса ставятся и работают только в приложении.' }));
    const btn = (t, a) => h('button', { className: 'x', textContent: t, onclick: () => this.neuro(a) }), note = t => h('p', { className: 'note', textContent: t }), line = (t, b) => h('div', { className: 'line' }, h('b', { textContent: t }), b || '');
    if (s.ready) { this.game.voices.refresh(); box.replaceChildren(line('Нейроголоса работают', btn('Модели', 'open')), s.loading ? note(s.loading) : ''); }
    else if (s.installing) { const bar = h('progress', { max: 100 }); if (s.percent !== null) bar.value = s.percent; box.replaceChildren(line('Ставлю нейроголоса'), bar, note(s.progress + '. Можно уже играть, голоса появятся сами.'), s.loading ? note(s.loading) : ''); }
    else if (s.installed) box.replaceChildren(line(/не запустился|падает|занят|слишком долго/.test(s.message) ? 'Нейроголоса не запустились' : 'Нейроголоса запускаются', btn('Модели', 'open')), note(s.message), s.loading ? note(s.loading) : '');
    else {
      const e = h('p', { className: 'note err' }); for (const t of s.error.split(/(https:\/\/\S+)/)) e.append(/^https:/.test(t) ? h('a', { href: t, target: '_blank', textContent: 'Скачать' }) : t);
      box.replaceChildren(line('Нейроголоса', btn(s.error ? 'Попробовать снова' : 'Установить', 'install')), s.error ? e : note(`${this.game.voices.all.filter(v => v.engine === 'rvc').map(v => v.name).join(', ')}. Докачает 3,5 ГБ, с видеокартой NVIDIA около 6 ГБ. Без этого читают обычные голоса.`));
    }
    // Голоса можно взять и из архива, если интернет тянет плохо.
    if (s.pack) box.append(h('p', { className: 'note' + (s.packBad ? ' err' : ''), textContent: s.pack })); if (s.missing) box.append(h('button', { className: 'x', style: 'margin-top:8px', textContent: 'Голоса из архива', onclick: () => this.neuro('pack') }));
  }

  help(tab = 'streamer') {
    const row = (a, b) => h('tr', {}, h('td', {}, a.startsWith('!') ? h('code', { textContent: a }) : h('kbd', { textContent: a })), h('td', { textContent: b }));
    const S = [h('h3', { textContent: 'Как начать' }), h('p', { textContent: 'Впиши канал и нажми «Начать». Входить в аккаунт не нужно. Персонаж появляется, когда VIP или модератор впервые пишет в чат. В OBS добавь «Захват окна» и выбери «Детсад».' }),
      h('h3', { textContent: 'Управление' }), h('table', {}, row('WASD', 'Ходить, Shift — быстрее'), row('1–7', 'Предметы, можно колесом мыши'), row('Пробел', 'Прыжок'), row('ЛКМ', 'Использовать предмет'), row('E', 'Настроить персонажа под прицелом. У шкафчика — открыть его'), row('ПКМ', 'Взять ребёнка на руки или поставить. То же самое на F'), row('ЛКМ', 'С ребёнком на руках: бросить, а у унитаза смыть'), row('Q', 'Тихий час на минуту'), row('F11', 'На весь экран и обратно'), row('M', 'Магнитофон: добавить свои треки и включить дискотеку. Возьмёшь нож, и заиграет дроп. Кто плачет, тот не танцует: погладь его или кинь мяч'), row('ПКМ', 'С АВП: прицел, два приближения'), row('Tab', 'Доска почёта и список детей'), row('F1', 'Эта инструкция'), row('F11', 'Полный экран')),
      h('h3', { textContent: 'Предметы' }), h('table', {}, ...[['Руки', 'Погладить и дать звёздочку.'], ['Вода', 'Наполнить пустую бутылочку.'], ['Помидор', 'Бросить в кого угодно.'], ['Нож', 'Спрятан в комнате, каждый раз в новом месте: ищи по блеску, загляни в шкафчики. Взял на E — свет гаснет, ты замираешь на 5 секунд, а дети убегают в коридор-лабиринт. Время меняется в настройках, раздел «Игра». После удара нож недолго перезаряжается. Прячутся в шкафчиках, пианино, сундуке, за шторой, под ковром и в унитазе: всё открывается на E и само выдаёт того, кто внутри. На бегу могут залепить помидором: 3 секунды ничего не видно и ноги вязнут, но от броска можно увернуться. Пойманный стоит в углу. Убери нож, и все вернутся.'], ['Соска', 'Зритель молчит минуту. Повторный клик снимает соску.'], ['АВП', 'Лежит в глубине коридора, в ней 5 патронов, потом она прячется снова. На охоте подстреленный сразу пойман. В обычное время подстреленный падает со звёздами из глаз и через пару секунд снова входит в дверь. Без прицела пуля летит неточно.'], ['Мяч', 'Подержи ЛКМ, чтобы бросить сильнее. Ребёнок поймает и кинет обратно, но может промазать. Не поймал — отлетит, а мяч полетит в следующего. Укатился — ЛКМ вернёт его в руки. Попробуй закинуть в унитаз.']].map(([a, b]) => h('tr', {}, h('td', { textContent: a, style: 'font-weight:600' }), h('td', { textContent: b })))),
      h('h3', { textContent: 'Туалет' }), h('p', { textContent: 'Возьми ребёнка на руки, отнеси в угол к унитазу и нажми ЛКМ. Его смоет, а потом он вылетит обратно фонтаном. Можно и забросить издалека. Смывает только воспитатель, у зрителей такой команды нет.' }), h('h3', { textContent: 'Подсказка для охоты' }), h('p', { textContent: 'Голоса слышно оттуда, где стоит персонаж. Кто пишет в чат во время охоты, выдаёт себя. Удобнее в наушниках.' })];
    const V = [h('p', { textContent: 'В садик попадают VIP и модераторы. Напиши в чат, и твой персонаж войдёт в комнату. Команды принимаются раз в несколько секунд. Сообщения появятся в облачке и прозвучат твоим голосом.' }), h('table', {}, ...COMMANDS.map(c => row(...c))),
      h('h3', { textContent: 'Нож' }), h('p', { textContent: 'Персонаж сам убегает и прячется, иногда в шкафчик, пианино, сундук, под ковёр или в унитаз. На бегу может сам кинуть помидор в воспитателя. Работают !пук, !прятаться и обычные сообщения, но воспитатель тебя услышит. Кто дожил до конца, получает 2 звёздочки, последний выживший — 3 и корону у ника.' }), h('h3', { textContent: 'Тихий час' }), h('p', { textContent: 'Минуту не пиши в чат, и получишь звёздочку. Напишешь — потеряешь одну.' })];
    const tabs = h('div', { className: 'tabs' }, ...[['streamer', 'Стримеру'], ['viewer', 'Зрителю']].map(([k, n]) => h('button', { className: 'x' + (k === tab ? ' on' : ''), textContent: n, onclick: () => this.help(k) })));
    this.show('help', 'Инструкция', tab === 'streamer' ? S : V, { tabs });
  }

  customize(k, tab = this.kidTab || 'voice') {
    this.kidTab = tab;
    const p = k.p, L = p.look, save = () => this.store.save(), apply = () => { this.game.onlySuit(k); k.model.build(L); save(); }, set = key => v => { L[key] = v; apply(); }, voices = this.game.voices;
    // Каким персонаж был при открытии окна: к этому возвращает «Вернуть как было».
    if (this.game.inspect !== k) this.before = JSON.stringify({ merch: 'none', bag: 'none', fixed: false, ...L });
    // Одежда, выбранная вручную, больше не меняется при входе.
    const wear = key => v => { L.fixed = true; set(key)(v); this.customize(k); };
    const group = (title, ...c) => h('div', { className: 'group' }, h('h3', { textContent: title }), ...c);
    const pages = {
      voice: ['Голос', () => {
        const sel = h('select', { 'aria-label': 'Голос', onchange: e => { p.voice = e.target.value; p.hand = true; save(); hint(); } }, ...[['Нейроголоса', true], ['Обычные голоса', false]].map(([label, neural]) => { const g = h('optgroup', { label }); g.append(...voices.all.filter(v => (v.engine === 'rvc') === neural).map(v => { const n = voices.list.indexOf(v) + 1; return h('option', { value: v.id, textContent: n ? `${n}. ${v.name}` : v.name }); })); return g; }));
        if (!voices.all.some(v => v.id === p.voice)) sel.prepend(h('option', { value: p.voice, textContent: 'Недоступен сейчас' })); sel.value = p.voice;
        const why = h('p', { className: 'note', textContent: 'Нейроголос выбран, но движок не запущен, поэтому пока читает обычный голос. Поставь нейроголоса в главном меню приложения.' }), hint = () => { why.hidden = !p.voice.startsWith('rvc:') || !!voices.ready; }; hint();
        const listen = h('button', { textContent: 'Послушать', onclick: () => { this.game.speech.drop(k.login); this.game.speech.say({ login: k.login, text: 'Привет, воспитатель! Можно я сегодня не буду спать?', voice: voices.resolve(p, k.login), pos: () => k.pos, onStart: () => { k.model.talk = 1; }, onEnd: () => { k.model.talk = 0; } }); } });
        return [group('Кто говорит', sel, why, h('div', { style: 'height:10px' }), listen), group('Как говорит', range('Высота', .7, 1.4, .05, p.pitch, pc, v => { p.pitch = v; save(); }), range('Скорость', .6, 1.6, .05, p.speed, pc, v => { p.speed = v; save(); })), group('Тишина', check('Замутить: облачко есть, голоса нет', p.muted, v => { p.muted = v; if (v) this.game.speech.drop(k.login); save(); }))];
      }],
      face: ['Лицо', () => [group('Пол', seg({ boy: 'Мальчик', girl: 'Девочка' }, L.gender, set('gender'), 'Пол')), group('Причёска', seg(HAIR, L.hair, set('hair'), 'Причёска'), L.hair === 'bald' ? null : swatch(HAIR_COLORS, L.hairColor, set('hairColor'), 'Цвет волос')), group('Глаза', swatch(EYE_COLORS, L.eyeColor, set('eyeColor'), 'Цвет глаз')), group('Кожа', swatch(SKIN_COLORS, L.skin, set('skin'), 'Кожа'))]],
      clothes: ['Одежда', () => [group('Мерч', seg(TOPS, L.merch || 'none', wear('merch'), 'Мерч')), L.merch === 'suit' && h('p', { className: 'note', textContent: 'Костюм в садике один: если его носил кто-то другой, он снимется. Надевается целиком: с причёской, очками и брюками. Своя внешность вернётся, когда его снимешь.' }), (L.merch || 'none') === 'none' && group('Цвет верха', swatch(CLOTH_COLORS, L.top, set('top'), 'Верх')), L.merch !== 'suit' && group(L.gender === 'girl' ? 'Юбка' : 'Штаны', swatch(CLOTH_COLORS, L.bottom, set('bottom'), 'Низ')), L.merch !== 'suit' && group('На голове', seg(HATS, L.hat, wear('hat'), 'На голове')), L.merch !== 'suit' && group('Сумка', seg(BAGS, L.bag || 'none', wear('bag'), 'Сумка')), group('При входе в садик', check('Каждый раз новый случайный наряд', !L.fixed, v => { L.fixed = !v; save(); }))].filter(Boolean)],
      mood: ['Поведение', () => [group('Настроение', seg(Object.fromEntries(Object.entries(EMOTIONS).filter(([, v]) => !v.hidden).map(([e, v]) => [e, v.n])), k.model.emotion, e => { k.model.setEmotion(e); k.moodAt = this.game.time + 120; }, 'Настроение'), h('p', { className: 'note', textContent: 'Через пару минут сменится само.' })), group('Убрать из садика', h('p', { className: 'note', textContent: 'Персонаж вернётся, когда зритель снова напишет. Внешность и звёздочки сохранятся.' }), h('button', { textContent: 'Отправить домой', onclick: () => { this.close(); this.game.leave(k.login); } }), !k.test && h('button', { textContent: 'Это бот, больше не пускать', style: 'margin-top:8px', onclick: () => { const s = this.store.data.settings; s.ignore = [s.ignore.trim(), k.login].filter(Boolean).join(', '); delete this.store.viewers[k.login]; save(); this.close(); this.game.leave(k.login); this.toast(`${k.name} больше не придёт. Вернуть можно в настройках`); } }))]],
    };
    const nav = h('div', { className: 'nav', role: 'tablist' }, ...Object.entries(pages).map(([id, [n]]) => h('button', { role: 'tab', 'aria-selected': id === tab, className: id === tab ? 'on' : '', textContent: n, onclick: () => this.customize(k, id) })));
    const look = tab === 'face' || tab === 'clothes', footer = look && h('footer', {}, h('button', { textContent: 'Случайный образ', onclick: () => { Object.assign(L, defaultLook(String(Math.random())), { hat0: undefined }); rollSkins(L, Math.random, this.game.suitFree(k)); L.fixed = true; apply(); this.customize(k); } }), h('button', { textContent: 'Вернуть как было', onclick: () => { Object.assign(L, JSON.parse(this.before)); apply(); this.customize(k); } }));
    this.show('kid', k.name, pages[tab][1](), { side: true, nav, footer }); this.game.inspect = k; this.game.closeUp = tab === 'face';
  }

  list() {
    const body = h('div'); const draw = () => { const all = this.game.leaders(50), here = this.game.kids;
      body.replaceChildren(all.length ? h('table', {}, h('tr', {}, ...['', 'Кто', 'Звёздочки', 'Выживал', 'Подстрелен', 'Смыт', ''].map(t => h('th', { textContent: t }))), ...all.map(([login, p], i) => h('tr', {}, h('td', { html: p.stars && i < 3 ? ICONS.medal([ '#f2b01e', '#aab4bd', '#c9803f' ][i], i + 1) : `<span class="note">${i + 1}</span>`, className: 'rank' }), h('td', { className: 'nick', textContent: p.name }), h('td', { textContent: p.stars }), h('td', { textContent: p.wins || 0 }), h('td', { textContent: p.shot || 0 }), h('td', { textContent: p.flushed || 0 }), h('td', { style: 'text-align:right' }, here.has(login) ? h('button', { className: 'x', textContent: 'Настроить', onclick: () => this.customize(here.get(login)) }) : h('span', { className: 'note', textContent: 'дома' }))))) : h('p', { textContent: 'Пока никого. Персонаж появится, когда VIP или модератор напишет в чат.' })); };
    const redress = h('button', { textContent: 'Переодеть всех в случайные скины', onclick: () => { const n = this.game.dress(), left = this.game.kids.size - n; this.toast(`Переодеты: ${n}` + (left ? `. С нарядом, выбранным вручную: ${left}` : ''), 'good'); } });
    draw(); this.show('list', 'Доска почёта', h('div', {}, h('div', { style: 'margin-bottom:12px' }, redress), body)); this.roster = draw;
  }

  // ---------- магнитофон ----------
  musicBox() {
    const M = this.game.music, s = this.store.data.settings, body = h('div'), time = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; let busy = '', bad = '';
    const pick = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.ogg,.flac,.m4a', multiple: true, hidden: true, onchange: async () => {
      const files = [...pick.files]; pick.value = ''; bad = ''; for (const f of files) { busy = `Добавляю «${f.name}»…`; draw(); try { await M.add(f); } catch (e) { bad = `«${f.name}»: ${e.message}`; } } busy = ''; draw();
    } });
    const ICON = { play: '<svg viewBox="0 0 16 16"><path d="M4 2.5v11l9.5-5.5z"/></svg>', stop: '<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1.5"/></svg>', bin: '<svg viewBox="0 0 16 16"><path d="M6 1h4l.6 1.5H14V4H2V2.5h3.4zM3 5h10l-.8 10H3.8z"/></svg>' };
    const icon = (name, label, onclick, cls = '') => h('button', { className: 'ic ' + cls, innerHTML: ICON[name], title: label, ariaLabel: label, onclick });
    let clock, wave;
    // Громкость трека столбиками: светлое до дропа, яркое после, тонкая черта — где играет сейчас.
    const paint = () => {
      if (!M.playing || !clock) return; const len = M.buffer.duration; clock.textContent = `${time(M.pos % len)} / ${time(len)}`; if (!wave) return;
      const W = wave.width, H = wave.height, x = wave.getContext('2d'), L = M.info.level, step = 60 / M.info.bpm, n = 110, top = Math.max(.01, ...L); x.clearRect(0, 0, W, H);
      for (let i = 0; i < n; i++) { const t = i / n * len, v = (L[Math.max(0, Math.min(L.length - 1, Math.floor((t - M.info.first) / step)))] || 0) / top, hh = Math.max(4, v * (H - 8)); x.fillStyle = t < M.drop ? '#cdbfa6' : '#2f8f85'; x.fillRect(i * W / n, (H - hh) / 2, W / n - 3, hh); }
      x.fillStyle = '#3a2a22'; x.fillRect(M.pos / len * W - 1, 0, 3, H);
    };
    const draw = () => {
      const on = M.playing && M.track, len = M.buffer?.duration || 0, name = t => h('span', { textContent: t.name, title: t.name }); clock = wave = null;
      const vol = range('Громкость музыки', 0, 150, 5, s.musicVol, v => v + '%', v => { s.musicVol = v; this.game.sound.volumes(s); this.store.save(); });
      const wait = M.list.find(t => t.id === M.loading?.id), now = h('div', { className: 'now' }, h('div', { className: 'line' }, ...(on || wait ? [icon('stop', 'Выключить музыку', () => M.stop(), 'big')] : []), h('b', { textContent: wait ? `Загружаю «${wait.name}»…` : on ? on.name : 'Музыка не играет' }), clock = h('em', {})), vol);
      const rows = M.list.map(t => {
        if (M.gone.has(t.id)) return h('div', { className: 'track gone' }, name(t), h('em', { textContent: 'удалён' }), h('button', { className: 'x', textContent: 'Вернуть', onclick: () => M.restore(t.id) }));
        const here = on && t.id === M.id; return h('div', { className: 'track' + (here ? ' on' : '') }, here ? h('i', { textContent: '♪', title: 'Сейчас играет' }) : icon('play', `Включить ${t.name}`, () => M.play(t.id)), name(t), icon('bin', `Удалить ${t.name}`, () => M.trash(t.id), 'quiet'));
      });
      const drop = !on ? [] : [h('h3', { textContent: 'Дроп на охоте' }), h('p', { className: 'note', textContent: M.drop === 0 ? 'Возьмёшь нож, и этот трек начнётся с начала.' : 'Возьмёшь нож, и этот трек перемотается к дропу. Игра нашла его сама. Если мимо, потяни метку.' }),
        ...(M.drop === 0 ? [] : [h('div', { className: 'wave' }, wave = h('canvas', { width: 1320, height: 112 }), h('input', { type: 'range', min: 0, max: Math.floor(len), step: .1, value: M.drop, ariaLabel: 'Где дроп', oninput: e => { M.drops[M.id] = Math.max(.1, +e.target.value); at.textContent = time(M.drop); this.store.save(); paint(); } })), h('div', { className: 'line' }, h('button', { className: 'x', textContent: 'Послушать дроп', onclick: () => M.seek(M.drop - 4) }), at)]),
        h('div', { style: 'height:12px' }), check('Играть с самого начала, без перемотки', M.drop === 0, v => { if (v) M.drops[M.id] = 0; else delete M.drops[M.id]; this.store.save(); draw(); })];
      at.textContent = time(M.drop);
      body.replaceChildren(now, ...(rows.length ? rows : [h('p', { textContent: 'Пока пусто. Добавь свой трек, и дети пойдут танцевать.' })]),
        h('div', { style: 'height:12px' }), h('button', { className: 'x', textContent: busy || 'Добавить трек', disabled: !!busy, onclick: () => pick.click() }), pick, ...(bad ? [h('p', { className: 'note err', textContent: 'Не добавилось. ' + bad })] : []), ...drop); paint();
    };
    const at = h('em', {});
    draw(); this.show('music', 'Магнитофон', body); this.music = draw; clearInterval(this.poll); this.poll = setInterval(paint, 100); M.refresh().then(() => this.music === draw && draw());
  }

  // Кнопка полного экрана есть только в приложении; в браузере хватает его собственной.
  async fullscreen(box, act) {
    let s; try { s = await (await fetch('/api/screen', { method: act ? 'POST' : 'GET' })).json(); } catch { return; } if (s.absent) return;
    box.hidden = false; box.replaceChildren(h('button', { style: 'width:100%', textContent: (s.full ? 'Выйти из полного экрана' : 'На весь экран') + ' (F11)', onclick: () => this.fullscreen(box, true) }));
    if (!act) { const again = () => box.isConnected ? this.fullscreen(box, false) : 0; clearTimeout(box.t); addEventListener('resize', () => { box.t = setTimeout(again, 300); }, { once: true }); }
  }
  settings(tab = this.setTab || 'sound') {
    const s = this.store.data.settings, g = this.game, set = (k, f) => v => { s[k] = v; this.store.save(); f?.(); }, vol = () => g.sound.volumes(s), voicesBox = h('div');
    const num = (label, k, min, max) => h('label', { className: 'f' }, h('span', { textContent: label }), h('input', { type: 'number', min, max, value: s[k], onchange: e => { const v = Math.max(min, Math.min(max, Math.round(+e.target.value) || min)); e.target.value = v; set(k)(v); } }));
    const text = (label, k, ph) => h('label', { className: 'f' }, h('span', { textContent: label }), h('input', { type: 'text', value: s[k], placeholder: ph, onchange: e => { set(k)(e.target.value.trim()); refresh(); } }));
    const refresh = async () => { await g.voices.refresh(); const { custom, rvc } = g.voices.info;
      voicesBox.replaceChildren(h('div', { className: 'item' }, h('span', {}, h('b', { textContent: rvc.status.ready ? `RVC работает (${rvc.status.device || ''})` : 'RVC не подключён' }), h('br'), h('span', { className: 'note', textContent: rvc.status.ready ? `Моделей: ${rvc.models.length}` : (rvc.status.message || '') + '. Сообщения читают обычные голоса.' })), h('button', { className: 'x', textContent: 'Проверить', onclick: refresh })), ...rvc.models.map(m => h('div', { className: 'item' }, h('span', { textContent: m.name }), h('span', { className: 'note', textContent: rvc.status.ready ? 'RVC' : 'ждёт движок' }))), ...custom.map(c => h('div', { className: 'item' }, h('span', { textContent: c.name }), h('button', { className: 'x', textContent: 'Удалить', onclick: async () => { if (!confirm(`Удалить голос «${c.name}»?`)) return; await fetch('/api/piper?id=' + encodeURIComponent(c.id), { method: 'DELETE' }); refresh(); } })))); };
    const file = h('input', { type: 'file', multiple: true, accept: '.onnx,.json', hidden: true, onchange: async e => {
      const fs = [...e.target.files], onnx = fs.find(f => /\.onnx$/i.test(f.name)), js = fs.find(f => /\.json$/i.test(f.name)); e.target.value = '';
      if (!onnx || !js) { msg.textContent = 'Выбери сразу два файла: .onnx и .onnx.json'; msg.className = 'note err'; return; }
      msg.className = 'note'; msg.textContent = 'Загружаю и проверяю…';
      try { const r = await fetch('/api/piper?name=' + encodeURIComponent(onnx.name.replace(/\.onnx$/i, '')), { method: 'POST', headers: { 'X-Json-Length': js.size }, body: new Blob([js, onnx]) }), j = await r.json(); if (!r.ok) throw new Error(j.error); msg.textContent = 'Голос добавлен. Выбери его в настройках персонажа.'; refresh(); } catch (x) { msg.className = 'note err'; msg.textContent = 'Не получилось: ' + x.message; }
    } }), msg = h('p', { className: 'note', textContent: 'Модели RVC (.pth) добавляются по кнопке «Модели RVC».' });
    const screenBox = h('div', { hidden: true, style: 'margin-bottom:16px' }); this.fullscreen(screenBox);
    const T = {
      sound: ['Звук', () => [...[['voiceVol', 'Голоса'], ['sfxVol', 'Эффекты'], ['musicVol', 'Музыка']].map(([k, n]) => range(n, 0, 150, 5, s[k], v => v + '%', set(k, vol)))]],
      speech: ['Озвучка', () => [check('Озвучивать сообщения', s.tts, set('tts', () => { if (!s.tts) g.speech.clear(); })), check('Издалека и из-за стены слышно тише и глуше', s.farVoice, set('farVoice')), num('Сколько символов читать', 'maxLen', 20, 500), h('label', { className: 'f' }, h('span', { textContent: 'Запрещённые слова через запятую' }), h('textarea', { value: s.banned, onchange: e => set('banned')(e.target.value) })),
        h('h3', { textContent: 'Свои голоса' }), voicesBox, h('div', { className: 'row', style: 'margin:12px 0' }, h('button', { textContent: 'Загрузить голос Piper', onclick: () => file.click() }), h('button', { textContent: 'Модели RVC', onclick: () => fetch('/api/neuro?do=open', { method: 'POST' }) }), file), msg, h('details', { style: 'margin-bottom:12px' }, h('summary', { textContent: 'Нейроголоса на другом компьютере' }), h('div', { style: 'margin-top:12px' }, text('Адрес компьютера', 'rvcHost', '192.168.0.10'), text('Код из окна «Голоса»', 'rvcCode', '')))]],
      mouse: ['Мышь', () => [range('Чувствительность', 10, 300, 5, s.sens, v => v + '%', set('sens')), range('Чувствительность в прицеле АВП', 10, 300, 5, s.scopeSens, v => v + '%', set('scopeSens')), check('Инвертировать мышь по вертикали', s.invert, set('invert'))]],
      screen: ['Экран', () => [screenBox, check('Упрощённая графика для слабого ПК', s.quality === 'low', v => { s.quality = v ? 'low' : 'high'; this.store.save(); g.resize(); }), check('Не больше 60 кадров в секунду: компьютер меньше греется', s.fps60, set('fps60'))]],
      viewers: ['Зрители', () => [check('Пускать всех зрителей, а не только VIP и модераторов', s.everyone, set('everyone')), h('label', { className: 'f' }, h('span', { textContent: 'Кого не пускать: ники ботов через запятую' }), h('textarea', { value: s.ignore, placeholder: 'Nightbot, StreamElements и другие известные боты уже отсеяны', onchange: e => { set('ignore')(e.target.value); for (const k of [...g.kids.values()]) if (isBot(k.login, {}, s.ignore)) g.leave(k.login); } })), num('Сколько детей максимум', 'maxKids', 1, 38), num('Пауза между командами зрителя, секунд', 'cmdPause', 0, 120), check('Случайный скин при каждом входе', s.skins, set('skins'))]],
      game: ['Игра', () => [check('Прятать нож в комнате, а АВП в коридоре', s.loot, set('loot')), num('Длина охоты, секунд', 'huntTime', 20, 600), num('Фриз-тайм: сколько секунд стоишь в начале охоты', 'freeze', 0, 30), num('Соска, секунд', 'gagTime', 10, 1800)]],
    }; if (!T[tab]) tab = 'sound'; this.setTab = tab;
    const nav = h('div', { className: 'nav' }, ...Object.entries(T).map(([k, [n]]) => h('button', { textContent: n, className: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => this.settings(k) })));
    this.show('settings', 'Настройки', [...T[tab][1](), h('div', { className: 'reset' },
      h('button', { textContent: 'Вернуть настройки по умолчанию', onclick: () => {
        if (!confirm('Вернуть звук, мышь, озвучку и игру к исходным настройкам? Канал, запрещённые слова, список ботов и подключение голосов останутся.')) return;
        const { channel, banned, ignore, streamer, rvcHost, rvcCode, ...rest } = this.store.defaults; Object.assign(s, rest); this.store.save(); vol(); g.resize(); clearInterval(this.poll); this.settings(); this.toast('Настройки по умолчанию', 'good');
      } }))], { nav }); if (tab === 'speech') { refresh(); this.poll = setInterval(refresh, 5000); }
  }
}
