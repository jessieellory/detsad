const $ = s => document.querySelector(s), G = window.golosa; let st = {}, audio, wasReady = false;
const h = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const say = (t, err) => { $('#msg').textContent = t; $('#msg').className = err ? 'err' : 'note'; };
function draw(s) {
  st = s; const kind = s.ready ? 'ok' : s.installing || (s.installed && /загруж|прогрев|перезап/i.test(s.message)) ? 'wait' : 'bad';
  $('#status').className = kind; $('#status b').textContent = s.ready ? 'Работает' : s.installing ? 'Устанавливается' : s.installed ? 'Не готов' : 'Движок не установлен';
  $('#status span').textContent = s.ready ? s.device + (s.ms ? `, последняя фраза за ${(s.ms / 1000).toFixed(1)} с` : '') : s.installed ? s.message : '';
  $('#setup').hidden = s.installed; $('#prog').hidden = !s.installing; $('#prog').textContent = s.progress; $('#bar').hidden = !s.installing; if (s.percent === null) $('#bar').removeAttribute('value'); else $('#bar').value = s.percent;
  $('#err').hidden = !s.error; $('#err').textContent = s.error; $('#install').disabled = s.installing; $('#install').textContent = s.installing ? 'Подожди, идёт установка' : s.error ? 'Попробовать снова' : 'Установить';
  $('#lan').checked = s.lan; $('#addr').hidden = !s.lan; $('#addr').textContent = `В настройках игры впиши адрес ${s.ips.join(' или ') || 'этого компьютера'} и код ${s.code}. Если Windows спросит про доступ к сети, разреши частные сети.`;
  document.querySelectorAll('.listen').forEach(b => { b.disabled = !s.ready; });
}
async function models() {
  const all = await G.list();
  $('#models').replaceChildren(...(all.length ? all.map(card) : [h('p', { className: 'empty', textContent: 'Пока ни одной модели.' })]));
}
function card(m) {
  const save = () => G.save(m.id, m).catch(e => say(e.message, true)), out = h('em', { textContent: '' }), show = () => { out.textContent = (m.semitones > 0 ? '+' : '') + m.semitones; }; show();
  const name = h('input', { type: 'text', value: m.name, maxLength: 40, onchange: e => { m.name = e.target.value.trim() || m.name; e.target.value = m.name; save(); } }); name.setAttribute('aria-label', 'Название');
  const base = h('select', { onchange: e => { m.base = e.target.value; save(); } }, ...[['denis', 'Денис, мужской'], ['dmitri', 'Дмитрий, мужской'], ['irina', 'Ирина, женский']].map(([v, t]) => h('option', { value: v, textContent: t }))); base.value = m.base;
  const listen = h('button', { className: 'listen', textContent: 'Прослушать', disabled: !st.ready, onclick: async () => { listen.disabled = true; listen.textContent = 'Готовлю…'; try { const b = await G.listen(m.id, m.semitones); audio?.pause(); audio = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); await audio.play(); } catch (e) { say(e.message, true); } listen.textContent = 'Прослушать'; listen.disabled = !st.ready; } });
  return h('article', {}, h('div', { className: 'top' }, name, listen, h('button', { className: 'x', textContent: 'Удалить', onclick: async () => { if (await G.remove(m.id)) models(); } })),
    h('div', { className: 'two' }, h('label', {}, h('span', {}, 'Высота, полутоны', out), h('input', { type: 'range', min: -12, max: 12, value: m.semitones, oninput: e => { m.semitones = +e.target.value; show(); }, onchange: save })), h('label', {}, h('span', { textContent: 'Кто читает текст' }), base)),
    h('p', { className: 'note', textContent: (m.index ? 'Файл .index подключён. ' : '') + 'Женской модели обычно подходит Ирина, мужской — Денис или Дмитрий.' }));
}
$('#install').onclick = () => G.install(); $('#restart').onclick = () => G.restart(); $('#log').onclick = () => G.log(); $('#lan').onchange = e => G.lan(e.target.checked);
$('#add').onclick = async () => { $('#add').disabled = true; say('Проверяю модель…'); try { const id = await G.add(); say(id ? 'Модель добавлена. Она уже есть в игре, в настройках персонажа.' : 'Нужен файл .pth. Файл .index делает голос точнее.'); models(); } catch (e) { say(e.message, true); } $('#add').disabled = false; };
G.onState(draw); G.state().then(draw); models();
