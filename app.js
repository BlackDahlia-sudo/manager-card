// Екрани та кнопки. Розрахунки живуть у rules.js.
(function () {
  'use strict';
  const Sync = window.Sync, R = window.Rules, E = R.ENTERPRISES, T = R.COUNTRIES, C = R.COLORS;
  const KEY = 'manager-card-v1';

  const PIECES = {
    purple: { name: 'фіолетова',   bg: '#9056BE', fg: '#FFFFFF' },
    blue:   { name: 'синя',        bg: '#1A2A9C', fg: '#FFFFFF' },
    orange: { name: 'помаранчева', bg: '#F47A20', fg: '#14161A' },
    black:  { name: 'чорна',       bg: '#1B1B1D', fg: '#FFFFFF' },
    white:  { name: 'біла',        bg: '#F6F7EE', fg: '#14161A' },
    red:    { name: 'червона',     bg: '#D4123A', fg: '#FFFFFF' }
  };

  // ---------- Код гри ----------
  // 8 знаків без схожих між собою (0 і O, 1, I та L). Той самий вигляд перевіряють правила бази.
  const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', CODE = /^[2-9A-HJKMNP-Z]{8}$/;
  const newCode = () => [...crypto.getRandomValues(new Uint32Array(8))].map((n) => ABC[n % ABC.length]).join('');
  const showCode = (c) => c.slice(0, 4) + '-' + c.slice(4);
  // Приймає код із рисками й пробілами, набраний українськими літерами або ціле посилання-запрошення.
  function readCode(text) {
    const cyr = 'АВЕКМНРСТХУ', lat = 'ABEKMHPCTXY';
    const c = String(text || '').split('#new/').pop().toUpperCase().replace(/[А-Я]/g, (x) => lat[cyr.indexOf(x)] || x).replace(/[\s\-–—]/g, '');
    return CODE.test(c) ? c : '';
  }

  // ---------- Збереження ----------
  let oldRoom = false;
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1 && s.shares && Array.isArray(s.log) && PIECES[s.color]) {
        if (s.net && !CODE.test(s.net.room)) { delete s.net; oldRoom = true; }
        return s;
      }
    } catch (e) { /* пошкоджений запис: починаємо нову гру */ }
    return null;
  }
  let S = load();
  let ui = {};
  let toastTimer = 0;

  function save() {
    let ok = true;
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { ok = false; }
    push();
    return ok;
  }

  // ---------- Спільна гра ----------
  // Кожен телефон записує в кімнату лише свою картку. Торгівля йде через пропозиції:
  // щойно в пропозиції з'являється відповідь «yes», обидва телефони міняють кожен свою картку.
  let ROOM = null, linked = false, pushing = false, pushTimer = 0, lastPush = '';
  const inRoom = () => !!(Sync.on && S && S.net);
  const has = (dict, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(dict, key);
  const int = (n) => (Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : 0);
  const known = (list, dict) => [...new Set(Object.values(list || {}))].filter((x) => has(dict, x));

  function deviceId() {
    const k = 'manager-card-device';
    let id = localStorage.getItem(k);
    if (!id) {
      id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(k, id);
    }
    return id;
  }

  // Дані з мережі можуть бути неповні чи зіпсовані, тому беремо лише те, що розуміємо.
  function readPlayer(raw, num) {
    const shares = {};
    for (const id in E) shares[id] = Math.max(0, Math.min(100, int(raw.shares && raw.shares[id])));
    return {
      num, id: String(raw.id || ''), name: String(raw.name || 'Гравець ' + num).slice(0, 30),
      color: has(PIECES, raw.color) ? raw.color : 'white', ring: raw.ring === 'outer' ? 'outer' : 'inner',
      image: int(raw.image), product: Math.max(0, int(raw.product)), debt: Math.max(0, int(raw.debt)), shares,
      tenders: known(raw.tenders, T), directors: known(raw.directors, E), won: raw.won === true,
      done: Object.values(raw.done || {}).map(String)
    };
  }
  const readPlayers = (room) => [1, 2, 3, 4, 5, 6].filter((n) => room && room.players && room.players['p' + n]).map((n) => readPlayer(room.players['p' + n], n));
  const others = () => (inRoom() ? readPlayers(ROOM).filter((p) => p.num !== S.num) : []);
  const playerName = (num) => { const p = others().find((x) => x.num === num); return p ? p.name : 'Гравець ' + num; };
  const taken = (id) => others().reduce((t, p) => t + p.shares[id], 0);
  const tenderOwner = (id) => others().find((p) => p.tenders.includes(id));
  const directorOwner = (id) => others().find((p) => p.directors.includes(id));

  function offers() {
    const all = (ROOM && ROOM.offers) || {};
    return Object.keys(all).sort().filter((id) => /^[a-z0-9]+$/.test(id) && all[id]).map((id) => {
      const o = all[id];
      return { id, from: int(o.from), to: int(o.to), side: o.side, kind: o.kind, item: o.item, n: int(o.n), sum: int(o.sum), status: o.status || '' };
    }).filter((o) => (o.from === S.num) !== (o.to === S.num) && (o.kind === 'pay' ? o.sum > 0
      : ['sell', 'buy'].includes(o.side) && (o.kind === 'shares' ? has(E, o.item) && o.n > 0 && o.n <= 100 : o.kind === 'tender' && has(T, o.item))));
  }
  const openOffers = () => (inRoom() ? offers().filter((o) => !o.status && !S.net.done.includes(o.id)) : []);

  const publicCard = (s) => ({
    id: s.net.id, name: s.name, num: s.num, color: s.color, ring: s.ring, image: s.image, product: s.product, debt: s.debt,
    shares: s.shares, tenders: s.tenders, directors: s.directors, won: s.won, done: s.net.done
  });

  function push() {
    clearTimeout(pushTimer);
    if (!inRoom() || pushing) return;
    const body = JSON.stringify(publicCard(S));
    if (body === lastPush) return;
    pushing = true;
    Sync.put(S.net.room, 'players/p' + S.num, JSON.parse(body)).then(() => { lastPush = body; pushing = false; push(); },
      () => { pushing = false; pushTimer = setTimeout(push, 4000); });
  }

  function connect() {
    ROOM = null; linked = false; lastPush = '';
    if (!inRoom()) { Sync.close(); return; }
    Sync.open(S.net.room, onRoom, (on) => { if (on !== linked) { linked = on; soft(); } });
    push();
  }

  function onRoom(room) {
    if (!inRoom()) return;
    ROOM = room;
    const mine = room && room.players && room.players['p' + S.num];
    if (mine && mine.id !== S.net.id) {
      Sync.close(); ROOM = null;
      S = Object.assign({}, S); delete S.net; save(); render(true);
      toast('Цю картку відкрито на іншому телефоні. Тут зв’язок вимкнено.');
      return;
    }
    if (!mine) { lastPush = ''; push(); }
    settle();
    soft();
  }

  // Застосовує відповіді на пропозиції. Кожну рівно один раз: її номер потрапляє в done.
  function settle() {
    let note = '', traded = false;
    offers().forEach((o) => {
      if (!o.status || S.net.done.includes(o.id)) return;
      const mine = o.from === S.num, who = playerName(mine ? o.to : o.from);
      if (o.kind === 'pay') { if (mine) note = who + ': оплату підтверджено'; }
      else if (o.status === 'yes') { S = R.applyOffer(S, o, who); note = 'Записано: ' + S.log[0].lines[0]; traded = true; }
      else if (mine && o.status === 'no') note = who + ': пропозицію відхилено';
      S = Object.assign({}, S, { net: Object.assign({}, S.net, { done: S.net.done.concat(o.id) }) });
      note = note || ' ';
    });
    if (!note) return;
    save();
    if (traded && location.hash === '#trade') swap('card');
    if (note.trim()) toast(note);
  }

  // Оновлює екран, не заважаючи людині друкувати.
  function soft() {
    const f = document.activeElement;
    if (f && f.tagName === 'INPUT') renderModal(); else render();
  }

  function sendOffer(o) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5), code = S.net.room;
    return Sync.put(code, 'offers/' + id, o).then((ok) => {
      if (!ok) throw new Error('denied');
      ROOM = Object.assign({}, ROOM, { offers: Object.assign({}, ROOM && ROOM.offers, { [id]: Object.assign({}, o, ROOM && ROOM.offers && ROOM.offers[id]) }) });
      renderModal();
    });
  }

  async function createRoom(me) {
    const net = { room: newCode(), id: deviceId(), done: [] };
    if (await Sync.put(net.room, 'created', Date.now()) &&
        await Sync.put(net.room, 'players/p' + me.num, publicCard(Object.assign(R.newGame(me), { net })))) return net;
    return { error: 'База відхилила нову гру. Перевір, чи опубліковано нові правила у Firebase.' };
  }

  async function joinRoom(me, code) {
    const room = await Sync.get(code);
    if (!room || !room.players) return { error: 'Гри з таким кодом немає. Перевір код.' };
    const id = deviceId(), list = readPlayers(room).filter((p) => p.id !== id);
    const same = list.find((p) => p.num === me.num);
    if (same) return { error: `Номер ${me.num} уже має гравець ${esc(same.name)}.`, resume: true };
    if (list.some((p) => p.color === me.color)) return { error: 'Фішку цього кольору вже взяли. Обери іншу.' };
    const net = { room: code, id, done: Object.keys(room.offers || {}) };
    if (!(await Sync.put(code, 'players/p' + me.num, publicCard(Object.assign(R.newGame(me), { net }))))) return { error: `Номер ${me.num} щойно зайняли. Обери інший.` };
    return net;
  }

  // Повернення в гру з іншого телефона: картка береться з кімнати.
  async function resumeRoom(num, code) {
    const room = await Sync.get(code), raw = room && room.players && room.players['p' + num];
    if (!raw) return null;
    const p = readPlayer(raw, num), s = R.newGame(p);
    ['ring', 'image', 'product', 'debt', 'shares', 'tenders', 'directors', 'won'].forEach((k) => { s[k] = p[k]; });
    s.net = { room: code, id: deviceId(), done: p.done };
    // prev доводить базі, що ми знаємо попередній запис, тож номер можна забрати одним кроком.
    if (!(await Sync.put(code, 'players/p' + num, Object.assign(publicCard(s), { prev: p.id })))) throw new Error('denied');
    return s;
  }

  function begin(next) {
    const old = S;
    if (old && old.net && Sync.on && !(next.net && next.net.room === old.net.room && next.num === old.num)) {
      Sync.remove(old.net.room, 'players/p' + old.num).catch(() => {});
    }
    S = next;
    const kept = save();
    connect();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    swap(S.net ? 'players' : 'card');
    if (!kept) toast('Браузер не дає зберігати дані. Після закриття гра зникне.');
  }

  // ---------- Допоміжне ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const M = R.money;
  const svg = (d, w) => `<svg aria-hidden="true" width="${w || 22}" height="${w || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I_BACK = svg('<path d="M15 4l-8 8 8 8"/>');
  const I_NEXT = svg('<path d="M9 5l7 7-7 7"/>', 20);
  const I_UNDO = svg('<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11H9"/>');
  const act = (a, v) => `data-a="${a}"${v === undefined ? '' : ` data-v="${v}"`}`;
  const plural = (n, one, few, many) => {
    const d = n % 10, h = n % 100;
    return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
  };
  const shareWord = (n) => plural(n, 'акція', 'акції', 'акцій');
  const buyWord = (n) => plural(n, 'акцію', 'акції', 'акцій');
  const voteWord = (n) => plural(n, 'голос', 'голоси', 'голосів');
  const top = (title) => `<div class="top"><button class="sq" ${act('back')} aria-label="Назад">${I_BACK}</button><h1>${title}</h1></div>`;
  const band = (text, color, extra) => `<div class="band" style="background:${color}"><span>${text}</span>${extra ? `<small>${extra}</small>` : ''}</div>`;
  const main = (text, a, v) => `<button class="btn main" ${act(a, v)}>${text}</button>`;
  const plain = (text, a, v) => `<button class="btn" ${act(a, v)}>${text}</button>`;
  const dice = (key, name, cls) => `<div class="dice ${cls || ''}">${[1, 2, 3, 4, 5, 6].map((n) =>
    `<button class="die" ${act('die', key + ':' + n)} aria-label="${name}: ${n}" aria-pressed="${ui[key] === n}">${n}</button>`).join('')}</div>`;
  const twoDice = () => `<div class="stack"><h2>Що випало на кубиках</h2>${dice('a', 'Перший кубик')}${dice('b', 'Другий кубик')}</div>`;
  const rolled = () => (ui.a && ui.b ? ui.a + ui.b : 0);
  const stepper = (key, value, min, max, steps) => {
    const b = (d) => `<button class="step" ${act('step', [key, d, min, max].join(':'))} ${(d < 0 ? value <= min : value >= max) ? 'disabled' : ''} aria-label="${d < 0 ? 'Менше на' : 'Більше на'} ${Math.abs(d)}">${d < 0 ? '−' : '+'}${Math.abs(d)}</button>`;
    return `<div class="stepper">${steps.map((d) => b(-d)).join('')}<output>${R.signed(value)}</output>${steps.slice().reverse().map(b).join('')}</div>`;
  };
  const readSum = (v) => { const t = String(v === undefined ? '' : v).replace(/\s/g, ''); return /^\d{1,7}$/.test(t) ? Number(t) : NaN; };
  const err = () => (ui.err ? `<p class="err" role="alert">${ui.err}</p>` : '');
  const pieceSvg = (c) => `<svg aria-hidden="true" viewBox="0 0 40 72"><path d="M20 2c5 0 8 4 8 9 0 13 5 33 10 53 0 7-36 7-36 0C7 44 12 24 12 11c0-5 3-9 8-9z" fill="${PIECES[c].bg}" stroke="#14161A" stroke-width="2.5"/></svg>`;

  // ---------- Екрани ----------
  const V = {};

  V.new = (arg) => {
    if (!ui.how && readCode(arg)) { ui.how = 'join'; ui.code = showCode(readCode(arg)); }
    ui.name = ui.name === undefined ? (S ? S.name : '') : ui.name;
    ui.num = ui.num || (S ? S.num : 0);
    ui.color = ui.color || (S ? S.color : '');
    ui.how = Sync.on ? ui.how || 'create' : 'solo';
    const how = (v, name, hint) => `<button class="choice" ${act('how', v)} aria-pressed="${ui.how === v}"><b style="font-size:16px">${name}</b><span>${hint}</span></button>`;
    return `<main style="gap:24px">
      ${S ? top('Нова гра') : '<h1 style="font-size:36px;line-height:42px;margin-top:12px">Картка менеджера</h1>'}
      ${Sync.on ? `<div class="stack"><h2>Як граємо</h2><div class="three">${how('create', 'Створити', 'дам код іншим')}${how('join', 'За кодом', 'гра вже є')}${how('solo', 'Сам', 'без зв’язку')}</div></div>` : ''}
      ${ui.how === 'join' ? `<div class="stack"><label for="code">Код гри</label><input id="code" data-f="code" maxlength="200" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="8 літер і цифр" value="${esc(ui.code || '')}"></div>` : ''}
      <div class="stack"><h2>Твоя фішка</h2>
        <div class="pieces">${Object.keys(PIECES).map((c) => `<button class="piece" ${act('color', c)} aria-label="${PIECES[c].name} фішка" aria-pressed="${ui.color === c}">${pieceSvg(c)}</button>`).join('')}</div></div>
      <div class="stack"><label for="name">Твоє ім’я</label><input id="name" data-f="name" maxlength="30" autocomplete="off" value="${esc(ui.name)}"></div>
      <div class="stack"><h2>Номер із картки «Клієнт»</h2>${dice('num', 'Номер', 'round')}</div>
      <p style="border-top:2px solid var(--ink);padding-top:14px;font-size:17px;line-height:25px">Візьми з банку ${M(10000)} купюрами. Імідж, акції, продукт і борг починаються з нуля.</p>
      ${S && !S.won ? '<p class="err">Поточну гру буде стерто.</p>' : ''}
      ${err()}${ui.resume ? plain('Це я, повернутися в гру', 'resume') : ''}
      <div class="push"><button class="btn main" ${act('start')} ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'З’єднуюся…' : { create: 'Створити гру', join: 'Приєднатися', solo: 'Почати гру' }[ui.how]}</button></div></main>`;
  };

  V.card = () => {
    const p = PIECES[S.color];
    const list = (ids, line) => (ids.length ? ids.map(line).join('') : '<div class="muted">Ще немає</div>');
    return `<div class="who top" style="--piece:${p.bg};--on-piece:${p.fg}">
        <div class="badge" role="img" aria-label="Номер клієнта ${S.num}">${S.num}</div>
        <div class="txt"><h1>${esc(S.name)}</h1><div>${S.ring === 'outer' ? 'Зовнішнє коло' : 'Внутрішнє коло'}</div></div>
        <button class="sq" ${act('undo')} aria-label="Скасувати останню дію" ${S.log.length ? '' : 'disabled'}>${I_UNDO}</button>
      </div><main>
      ${S.won ? '<div class="cell result good"><strong>Ти генеральний директор!</strong><div>Гру закінчено, перемога твоя.</div></div>' : ''}
      ${others().filter((x) => x.won).map((x) => `<div class="cell result bad"><strong>Гру закінчено</strong><div>Генеральним директором стає ${esc(x.name)}.</div></div>`).join('')}
      <div class="two">
        <div class="cell">${band('Імідж', C.image)}<div class="imgbox"><button class="step" ${act('img', -1)} aria-label="Зменшити імідж">−</button><output>${R.signed(S.image)}</output><button class="step" ${act('img', 1)} aria-label="Збільшити імідж">+</button></div></div>
        <button class="cell" ${act('go', 'client')}>${band('Продукт', C.client)}<span class="prod"><b>${M(S.product)}</b><span>${S.product ? 'Чекає на клітинку «Клієнт»' : 'Поки нічого продавати'}</span></span></button>
      </div>
      <div class="cell">${band('Акції', C.ent, 'риска = 51 акція')}
        ${Object.keys(E).map((id) => `<button class="row" ${act('go', 'ent/' + id)}><span class="n">${E[id].name}</span><span class="bar" aria-hidden="true"><i style="width:${S.shares[id]}%"></i></span><span class="c">${S.shares[id]}</span></button>`).join('')}</div>
      <div class="two">
        <button class="cell" ${act('go', 'income')}>${band('Тендери', C.tender)}<span class="mini">${list(S.tenders, (id) => `<div><span>${T[id].name}</span><b>${M(T[id].income)}</b></div>`)}</span></button>
        <button class="cell" ${act('go', 'council')}>${band('Директори', C.council)}<span class="mini">${list(S.directors, (id) => `<div><span>${E[id].name}</span><b>× ${E[id].power}</b></div>`)}</span></button>
      </div>
      <button class="cell row" style="border:2px solid var(--ink);background:${S.debt ? 'var(--bad)' : '#fff'}" ${act('go', 'debt')}><span class="n">Борг</span><b style="font-size:20px">${M(S.debt)}</b></button>
      </main>`;
  };

  V.move = () => {
    const t = (name, hint, color, to) => `<button class="cell tile" ${act('go', to)}>${band(name, color)}<span class="hint">${hint}</span></button>`;
    const image = t('Імідж', 'взяти картку', C.image, 'image');
    const bonus = t('Премія', R.bonus(S) ? '+' + M(R.bonus(S)) : 'імідж замалий', '#F07F4F', 'bonus');
    const chance = t('Випадок', 'взяти картку', C.chance, 'chance');
    const casino = t('Казино', S.debt ? 'не можна з боргом' : 'парне чи непарне', C.client, 'casino');
    const outer = [
      t('Підприємство', 'акції або продукт', C.ent, 'ent'), t('Тендер', 'два кубики', '#FFFFFF', 'tender'),
      t('Клієнт', S.product ? 'продати за ' + M(S.product) : 'продукту немає', C.client, 'client'),
      t('Рада директорів', 'залучити або вибори', C.council, 'council'), image, bonus, chance, casino,
      t('Чорний PR', '−2 іміджу', C.pr, 'pr')
    ];
    const inner = [
      t('Угода', 'два кубики', C.deal, 'deal'), t('Вирішальна угода', 'вихід назовні', C.deal, 'decisive'), image,
      t('+1 Імідж', '+1 іміджу', C.image, 'plus'), bonus, chance, casino, t('Старт', '+1 іміджу', '#F07F4F', 'startcell')
    ];
    const line = (name, to) => `<button class="row" ${act('go', to)}><span class="n">${name}</span>${I_NEXT}</button>`;
    return `<main><h1>На яку клітинку ти став?</h1>
      <p class="muted">${S.ring === 'outer' ? 'Зовнішнє коло' : 'Внутрішнє коло'}</p>
      <div class="tiles">${(S.ring === 'outer' ? outer : inner).join('')}</div>
      <div class="list"><h2 style="margin:4px 0 6px">У будь-який момент</h2>
        ${line('Отримати дохід із тендера', 'income')}${line('Торгувати з гравцем', 'trade')}${line('Узяти або погасити борг', 'debt')}</div></main>`;
  };

  V.ent = (id) => {
    if (!E[id]) {
      return `<main>${top('Яке підприємство?')}<div class="cell">${Object.keys(E).map((k) => `<button class="row" style="min-height:60px" ${act('swap', 'ent/' + k)}><span class="n">${E[k].name}<br><span class="muted">акція ${M(E[k].share)}, продукт ${M(E[k].product)}</span></span><span class="c">${S.shares[k]}</span></button>`).join('')}</div></main>`;
    }
    const e = E[id], own = S.shares[id], gone = taken(id), max = R.maxBuy(S, id, gone);
    ui.n = Math.min(ui.n || 10, max);
    const after = own + ui.n, left = R.CONTROL - after, out = R.output(S, id);
    return `<main>${top(e.name)}
      <div class="cell facts" style="background:${C.ent}"><div><span>У тебе акцій</span><b>${own}</b></div><div><span>Ціна акції</span><b>${M(e.share)}</b></div><div><span>Ціна продукту</span><b>${M(e.product)}</b></div></div>
      <p>За один хід можна зробити щось одне.</p>
      <section class="cell pad"><h2>Купити акції</h2>${max ? `${stepper('n', ui.n, 1, max, [10, 1])}
        <p>Стане ${after} ${shareWord(after)}. ${left > 0 ? `До директора бракує ще ${left}.` : 'Цього досить, щоб залучити директора.'} ${inRoom() ? `У банку лишилося ${max}.` : 'На всіх гравців їх лише 100.'}</p>
        ${main(`Купити за ${M(ui.n * e.share)}`, 'buy', id)}` : '<p>У банку більше немає акцій цього підприємства.</p>'}</section>
      <section class="cell pad"><h2>Виробити продукт</h2>${own ? `<div class="sum">${own} × ${R.num(e.product)} = ${M(out)}</div>
        <p>Вартість продукту зросте з ${M(S.product)} до ${M(S.product + out)}.</p>${plain(`Виробити на ${M(out)}`, 'produce', id)}` : '<p>Спершу потрібно мати акції цього підприємства.</p>'}</section></main>`;
  };

  const dealScreen = (decisive) => {
    const list = decisive ? R.DECISIVE : R.DEALS, sum = rolled(), d = list[ui.deal];
    let res = '', btn = '';
    if (d && sum) {
      const r = R.dealCheck(S, d, sum);
      let lines, title = r.win ? 'Угода відбулася' : 'Угоду провалено';
      if (!r.win) {
        const loss = decisive ? 3 : 1;
        lines = [`Імідж зменшиться на ${loss}: було ${R.signed(S.image)}, стане ${R.signed(S.image - loss)}.`];
        btn = main('Записати результат', decisive ? 'decisiveFail' : 'dealFail');
      } else if (!decisive) {
        lines = [`Візьми з банку ${M(d.income)}.`, 'У картці нічого не змінюється.'];
        btn = main('Готово', 'home');
      } else {
        const go = `Перейди на зовнішнє коло, на «Імідж» ${d.to}. Імідж обнулиться.`;
        if (!S.debt) { lines = [`Візьми з банку ${M(d.income)}.`, go]; btn = main('Перейти на зовнішнє коло', 'outer'); }
        else {
          const rest = d.income - S.debt;
          lines = [`Дохід ${M(d.income)}, а борг ${M(S.debt)}. Щоб вийти, борг треба погасити.`,
            rest > 0 ? `Після цього візьми з банку решту: ${M(rest)}.` : rest < 0 ? `Доходу не вистачає, доплати банку ${M(-rest)}.` : 'Дохід якраз покриває борг.', go];
          btn = main('Погасити борг і перейти', 'outer') + plain(`Лишитися і взяти ${M(d.income)}`, 'home');
        }
      }
      res = `<div class="cell facts"><div><span>Кубики</span><b>${sum}</b></div><div><span>Імідж</span><b>${R.signed(S.image)}</b></div><div><span>Разом</span><b>${R.signed(r.total)}</b></div><div><span>Потрібно</span><b>${d.need}</b></div></div>
        <div class="cell result ${r.win ? 'good' : 'bad'}" aria-live="polite"><strong>${title}</strong>${lines.map((l) => `<div>${l}</div>`).join('')}</div>`;
    }
    return `<main>${top(decisive ? 'Вирішальна угода' : 'Угода')}
      <div class="stack"><h2>Що написано на клітинці</h2><div class="three">${list.map((x, i) => `<button class="choice" ${act('deal', i)} aria-pressed="${ui.deal === i}"><b>${M(x.income)}</b><span>важливість ${x.need}</span></button>`).join('')}</div></div>
      ${twoDice()}${res || '<p class="muted">Обери клітинку та обидва кубики, і тут з’явиться результат.</p>'}<div class="push stack">${btn}</div></main>`;
  };
  V.deal = () => dealScreen(false);
  V.decisive = () => dealScreen(true);

  V.tender = () => {
    const id = ui.country, sum = rolled(), owner = id && tenderOwner(id);
    let body = '', btn = '';
    if (id && S.tenders.includes(id)) {
      body = `<div class="cell result good"><strong>Це твоя фабрика</strong><div>Візьми з банку ${M(T[id].income)}.</div></div>`;
      btn = main('Готово', 'home');
    } else if (owner) {
      body = `<div class="cell result bad"><strong>Тут уже є фабрика</strong><div>Її власник – ${esc(owner.name)}. Пропусти хід.</div></div>`;
      btn = main('Готово', 'home');
    } else if (id) {
      body = twoDice();
      if (sum) {
        const win = R.tenderWin(id, sum), price = R.tenderPrice(id);
        body += win
          ? `<div class="cell result good" aria-live="polite"><strong>Тендер виграно: ${sum} більше за ${T[id].tender}</strong><div>Можеш збудувати фабрику за ${M(price)}. Вона приноситиме ${M(T[id].income)} щокола, починаючи з наступного.</div></div>`
          : `<div class="cell result bad" aria-live="polite"><strong>Тендер програно: випало ${sum}</strong><div>Треба було більше за ${T[id].tender}. Нічого не платиш, хід закінчено.</div></div>`;
        btn = win ? main(`Збудувати за ${M(price)}`, 'build', id) + plain('Не будувати', 'home') : main('Готово', 'home');
      } else body += `<p>Має випасти більше за ${T[id].tender}. Імідж тут не додається.</p>`;
    }
    return `<main>${top('Тендер')}
      <div class="stack"><h2>Країна</h2><div class="three">${Object.keys(T).map((k) => `<button class="choice" ${act('country', k)} aria-pressed="${id === k}"><b>${T[k].name}</b><span>${S.tenders.includes(k) ? 'твоя' : tenderOwner(k) ? 'зайнято' : 'тендер ' + T[k].tender}</span></button>`).join('')}</div></div>
      ${inRoom() ? '' : '<p class="muted">Якщо тут уже фабрика іншого гравця, просто пропусти хід.</p>'}${body}<div class="push stack">${btn}</div></main>`;
  };

  V.income = () => `<main>${top('Дохід із тендерів')}${S.tenders.length
    ? `<p>Проходиш через свою країну або стаєш на неї – бери дохід із банку. У тому ході, коли тендер виграно, доходу немає.</p>
       <div class="cell">${S.tenders.map((id) => `<div class="row" style="min-height:60px"><span class="n" style="font-size:18px">${T[id].name}</span><b class="sum">${M(T[id].income)}</b></div>`).join('')}</div>`
    : '<p>У тебе ще немає тендерів. Виграй його на клітинці з прапором країни.</p>'}<div class="push">${main('Готово', 'home')}</div></main>`;

  V.client = () => `<main>${top('Клієнт')}${S.product ? `
      <p>Візьми верхню картку з колоди «Клієнт». Якщо на ній твій номер ${S.num}, бери ще одну.</p>
      <div class="cell pad"><h2>Гравець із цим номером платить тобі</h2><div style="font-size:44px;line-height:50px;font-weight:700">${M(S.product)}</div><p>Продається весь продукт з усіх підприємств. Потім перетасуй колоду «Клієнт».</p></div>
      ${others().length ? `<div class="stack"><h2>Хто на картці</h2><div class="two">${others().map((p) => `<button class="choice" ${act('payer', p.num)} aria-pressed="${ui.payer === p.num}"><b>${p.num}</b><span>${esc(p.name)}</span></button>`).join('')}</div><p class="muted">Якщо номер на картці не грає, бери наступну.</p></div>` : ''}${err()}
      <div class="push stack">${main(others().length ? 'Продати цьому клієнту' : 'Продано, гроші отримано', 'sell')}${plain('Не зараз', 'home')}</div>`
    : `<p>Продукту зараз немає, тож продавати нічого. Виробити його можна на клітинці підприємства, якщо маєш його акції.</p><div class="push">${main('Готово', 'home')}</div>`}</main>`;

  V.image = (arg) => {
    const c = R.IMAGE_CARDS[arg];
    if (!c) {
      return `<main>${top('Картка «Імідж»')}<p>Візьми верхню картку й обери її тут. Від картки можна відмовитися.</p>
        <div class="cell">${R.IMAGE_CARDS.map((x, i) => `<button class="row" ${act('swap', 'image/' + i)}><span class="n">${x.name}</span><span class="muted" style="white-space:nowrap">${M(x.price)}</span><span class="c">+${x.image}</span></button>`).join('')}</div>
        <div class="push">${plain('Відмовитися', 'home')}</div></main>`;
    }
    const inner = S.ring === 'inner';
    return `<main>${top('Картка «Імідж»')}
      <div class="cell pad"><h2 style="font-size:22px;line-height:28px">${c.name}</h2><div class="sum">Заплати банку ${M(c.price)}</div><p>Імідж: ${R.signed(S.image)} → ${R.signed(S.image + c.image)}</p></div>
      ${ui.short ? `<div class="stack"><label for="sum">Скільки з цієї суми взяти в борг, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum)}"><p class="muted">На внутрішньому колі імідж через цей борг не згорає.</p></div>` : ''}${err()}
      <div class="push stack">${main(ui.short ? 'Записати з боргом' : 'Заплачено, записати', 'imageCard', arg)}${inner && !ui.short ? plain('Не вистачає грошей', 'short', c.price) : ''}${plain('Відмовитися', 'home')}</div></main>`;
  };

  V.chance = () => `<main>${top('Випадок')}<p style="font-size:18px;line-height:26px">Візьми верхню картку. Якщо на ній сума з мінусом, заплати її банку. Якщо з плюсом, візьми стільки з банку.</p>
    <p>Картки «Випадок» змінюють лише гроші, тож записувати нічого не треба.</p>
    <div class="push stack">${main('Готово', 'home')}${plain('Не вистачає грошей', 'swap', 'debt')}</div></main>`;

  const simple = (title, text, btn) => `<main>${top(title)}<div class="cell result"><div style="font-size:20px;line-height:28px">${text}</div></div><div class="push">${btn}</div></main>`;
  const delta = (title, d, name) => simple(title, `Імідж: ${R.signed(S.image)} → ${R.signed(S.image + d)}`, main('Записати', 'delta', d + ':' + name));
  V.bonus = () => simple('Премія', R.bonus(S) ? `Візьми з банку <b>${M(R.bonus(S))}</b>: ${S.image} × ${M(500)}.` : 'Імідж 0 або нижчий, тому премії немає.', main('Готово', 'home'));
  V.casino = () => simple('Казино', S.debt ? 'У тебе є борг, тому грати в казино не можна.' : 'Постав гроші на парне або непарне. Банкір кидає один кубик. Вгадав – забери ставку і ще стільки ж. Ні – ставка йде в банк. Можна й не грати.', main('Готово', 'home'));
  V.pr = () => delta('Чорний PR', -2, 'Чорний PR');
  V.plus = () => delta('+1 Імідж', 1, 'Клітинка «+1 Імідж»');
  V.startcell = () => delta('Старт', 1, 'Клітинка «Старт»');

  V.council = () => {
    const free = Object.keys(E).filter((id) => !S.directors.includes(id));
    const reason = (id) => {
      const owner = directorOwner(id);
      if (owner) return 'Уже підтримує гравця ' + esc(owner.name);
      const c = R.canAttract(S, id), out = [];
      if (c.needShares) out.push(`ще ${c.needShares} ${buyWord(c.needShares)}`);
      if (c.needImage) out.push(`ще ${c.needImage} іміджу`);
      return out.length ? 'Потрібно ' + out.join(' і ') : 'Можна залучити';
    };
    const max = R.maxVotes(S);
    return `<main>${top('Рада директорів')}
      <section class="cell">${band('Залучити директора', C.council, 'одного за хід')}
        ${free.map((id) => { const ok = R.canAttract(S, id).ok && !directorOwner(id); return `<div class="row" style="min-height:64px"><span class="n">${E[id].name}<br><span class="muted">${reason(id)}</span></span>${ok ? `<button class="step" style="padding:0 12px" ${act('attract', id)}>Залучити</button>` : `<b>× ${E[id].power}</b>`}</div>`; }).join('') || '<div class="row">Усі директори вже твої</div>'}</section>
      ${inRoom() ? '' : '<p class="muted">Залучити можна лише директора, картка якого ще в колоді.</p>'}
      <section class="cell pad"><h2>Вибори генерального директора</h2>
        <p>${!S.directors.length ? 'Спершу потрібен хоча б один директор.' : `Твоїх директорів: ${S.directors.length}. Найбільше можна набрати ${max} ${voteWord(max)}, а треба ${R.VOTES}.${max < R.VOTES ? ' Перемогти з такими директорами неможливо.' : ''}`}</p>
        ${max >= R.VOTES ? main('Провести вибори', 'go', 'election') : ''}</section></main>`;
  };

  V.election = () => {
    if (!S.directors.length) return V.council();
    const rolls = {}; S.directors.forEach((id) => { rolls[id] = ui['r_' + id]; });
    const done = S.directors.every((id) => rolls[id]), total = R.votes(S, rolls), win = total >= R.VOTES;
    return `<main>${top('Вибори')}<p>Кинь кубик за кожного свого директора та познач, що випало.</p>
      ${S.directors.map((id) => `<div class="cell">${band(E[id].name, C.council, rolls[id] ? `${rolls[id]} × ${E[id].power} = ${rolls[id] * E[id].power}` : `голос × ${E[id].power}`)}<div style="padding:10px">${dice('r_' + id, E[id].name)}</div></div>`).join('')}
      <div class="cell result ${done ? (win ? 'good' : 'bad') : ''}" aria-live="polite"><strong>${total} ${voteWord(total)} з ${R.VOTES}</strong>
        ${done ? (win ? '<div>Ти стаєш генеральним директором!</div>' : '<div>Вибори провалено. Мінус 25 акцій кожного з цих підприємств, мінус 3 іміджу, а директори йдуть від тебе.</div>') : ''}</div>
      <div class="push">${done ? main('Записати результат', 'elect') : ''}</div></main>`;
  };

  V.debt = () => {
    ui.mode = ui.mode || (S.debt ? 'repay' : 'take');
    const take = ui.mode === 'take', seg = (m, t) => `<button ${act('mode', m)} aria-pressed="${ui.mode === m}">${t}</button>`;
    return `<main>${top('Борг')}<div class="cell facts"><div><span>Зараз винен банку</span><b>${M(S.debt)}</b></div></div>
      <div class="seg">${seg('take', 'Узяти')}${seg('repay', 'Погасити')}</div>
      ${take ? `<p>Спершу запропонуй свої акції іншим гравцям. Якщо ніхто не купує, бери в борг.</p>
        <div class="stack"><label for="sum">Сума боргу, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum || '')}"></div>
        <p>Фішка повернеться на «Старт» внутрішнього кола, імідж стане 0. Акції та продукт залишаться.</p>${err()}
        <div class="push stack">${main('Узяти в борг', 'take')}${plain('Продати акції гравцеві', 'swap', 'trade')}</div>`
      : S.debt ? `<div class="stack"><label for="sum">Скільки повертаєш, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum || '')}"></div>${err()}
        <div class="push stack">${main('Погасити цю суму', 'repay')}${plain(`Погасити все: ${M(S.debt)}`, 'repayAll')}</div>`
      : `<p>Боргу немає.</p><div class="push">${main('Готово', 'home')}</div>`}</main>`;
  };

  V.trade = () => {
    ui.side = ui.side || 'sell'; ui.kind = ui.kind || 'shares';
    const sell = ui.side === 'sell', shares = ui.kind === 'shares';
    const seg = (a, cur, v, t) => `<button ${act(a, v)} aria-pressed="${cur === v}">${t}</button>`;
    const list = others(), partner = list.find((p) => p.num === ui.with) || (list.length === 1 ? list[0] : null), seller = sell ? S : partner;
    if (inRoom() && !list.length) return `<main>${top('Торгівля з гравцем')}<p>До гри ще ніхто не приєднався.</p><div class="push">${main('Показати код гри', 'swap', 'players')}</div></main>`;
    ui.with = partner ? partner.num : 0;
    const pool = inRoom() ? (!partner ? [] : shares ? Object.keys(E).filter((id) => seller.shares[id] > 0) : seller.tenders)
      : shares ? Object.keys(E).filter((id) => (sell ? S.shares[id] : R.maxBuy(S, id)) > 0)
      : sell ? S.tenders : Object.keys(T).filter((id) => !S.tenders.includes(id));
    if (!pool.includes(ui.item)) ui.item = '';
    let deal = '', btn = '';
    if (ui.item) {
      let price;
      if (shares) {
        const max = sell ? S.shares[ui.item] : inRoom() ? partner.shares[ui.item] : R.maxBuy(S, ui.item);
        ui.n = Math.min(ui.n || 1, max);
        price = ui.n * E[ui.item].share;
        deal = `<section class="cell pad"><h2>Кількість акцій</h2>${stepper('n', ui.n, 1, max, [10, 1])}<p>Ціна однієї: ${M(E[ui.item].share)}</p></section>`;
      } else price = R.tenderPrice(ui.item);
      btn = main((inRoom() ? 'Запропонувати за ' : sell ? 'Продати за ' : 'Купити за ') + M(price), 'trade');
    }
    return `<main>${top('Торгівля з гравцем')}
      <div class="seg">${seg('side', ui.side, 'sell', 'Продаю')}${seg('side', ui.side, 'buy', 'Купую')}</div>
      <div class="seg">${seg('kind', ui.kind, 'shares', 'Акції')}${seg('kind', ui.kind, 'tender', 'Тендер')}</div>
      ${list.length ? `<div class="stack"><h2>З ким</h2><div class="two">${list.map((p) => `<button class="choice" ${act('with', p.num)} aria-pressed="${ui.with === p.num}"><b style="font-size:16px">${esc(p.name)}</b></button>`).join('')}</div></div>` : ''}
      ${pool.length ? `<div class="two">${pool.map((id) => `<button class="choice" ${act('item', id)} aria-pressed="${ui.item === id}"><b style="font-size:16px">${shares ? E[id].name : T[id].name}</b><span>${shares ? (inRoom() && !sell ? `має ${partner.shares[id]}` : `у тебе ${S.shares[id]}`) : M(R.tenderPrice(id))}</span></button>`).join('')}</div>`
        : `<p>${inRoom() && !partner ? 'Обери гравця.' : inRoom() && !sell ? `Гравець ${esc(partner.name)} не має що продати.` : shares ? 'У тебе немає акцій на продаж.' : sell ? 'У тебе немає тендерів на продаж.' : 'Усі тендери вже твої.'}</p>`}
      ${deal}<p class="muted">Ціна завжди та, за яку придбано. ${inRoom() ? 'Інший гравець побачить пропозицію у своєму телефоні.' : 'Інший гравець має записати те саме у своєму телефоні.'}</p>${err()}<div class="push">${btn}</div></main>`;
  };

  V.edit = () => {
    if (!ui.draft) ui.draft = { image: S.image, product: S.product, debt: S.debt, shares: Object.assign({}, S.shares), tenders: S.tenders.slice(), directors: S.directors.slice(), ring: S.ring };
    const d = ui.draft;
    ui.image = ui.image === undefined ? d.image : ui.image;
    const field = (key, name, value) => `<div class="inrow"><label for="f_${key}">${name}</label><input id="f_${key}" data-d="${key}" inputmode="numeric" autocomplete="off" value="${esc(value)}"></div>`;
    const toggles = (kind, dict) => `<div class="two">${Object.keys(dict).map((id) => `<button class="choice" style="min-height:48px" ${act('toggle', kind + ':' + id)} aria-pressed="${d[kind].includes(id)}"><span style="font-size:16px">${dict[id].name}</span></button>`).join('')}</div>`;
    return `<main>${top('Виправити вручну')}
      <section class="cell pad"><h2>Імідж</h2>${stepper('image', ui.image, -99, 99, [1])}</section>
      <section class="cell pad">${field('product', 'Продукт, €', d.product)}${field('debt', 'Борг, €', d.debt)}</section>
      <section class="cell pad"><h2>Акції</h2>${Object.keys(E).map((id) => field('s_' + id, E[id].name, d.shares[id])).join('')}</section>
      <section class="stack"><h2>Тендери</h2>${toggles('tenders', T)}</section>
      <section class="stack"><h2>Директори</h2>${toggles('directors', E)}</section>
      <section class="stack"><h2>Коло</h2><div class="seg"><button ${act('ring', 'inner')} aria-pressed="${d.ring === 'inner'}">Внутрішнє</button><button ${act('ring', 'outer')} aria-pressed="${d.ring === 'outer'}">Зовнішнє</button></div></section>
      ${err()}${main('Зберегти', 'saveEdit')}</main>`;
  };

  V.history = () => `<main><h1>Історія</h1>
    <button class="btn small" ${act('undo')} ${S.log.length ? '' : 'disabled'}>${I_UNDO}Скасувати останню дію</button>
    <div class="two"><button class="btn small" ${act('go', 'edit')}>Виправити</button><button class="btn small" ${act('go', 'new')}>Нова гра</button></div>
    ${S.log.length ? `<div class="cell">${S.log.map((e) => `<div class="entry"><i style="background:${e.color}"></i><div><b>${esc(e.title)}</b>${e.lines.map((l) => `<span>${esc(l)}</span>`).join('')}</div></div>`).join('')}</div>` : '<p class="muted">Тут з’являтимуться всі зміни у твоїй картці.</p>'}
</main>`;

  V.players = () => {
    if (!inRoom()) return V.card();
    const list = others(), line = (a, b) => `<div style="display:flex;justify-content:space-between;gap:10px"><span>${a}</span><b style="text-align:right">${b}</b></div>`;
    return `<main><div class="cell pad" style="gap:4px;text-align:center"><h2>Код гри</h2><div style="font-size:38px;line-height:48px;font-weight:700;letter-spacing:1px;white-space:nowrap">${showCode(S.net.room)}</div>
        <p class="${linked ? 'muted' : 'err'}">${linked ? 'Зв’язок є' : 'Немає зв’язку, пробую з’єднатися…'}</p></div>
      ${list.length < 5 ? (list.length ? plain : main)('Запросити', 'invite') : ''}
      ${list.length ? '' : '<p>Надішли посилання або скажи код. З кодом на іншому телефоні обирають «За кодом».</p>'}
      ${list.map((p) => `<div class="cell"><div class="band" style="background:${PIECES[p.color].bg};color:${PIECES[p.color].fg};text-transform:none;font-size:18px"><span>${p.num}. ${esc(p.name)}</span><small>${p.ring === 'outer' ? 'зовнішнє коло' : 'внутрішнє коло'}</small></div>
        <div style="padding:10px;display:flex;flex-direction:column;gap:4px">${line('Імідж', R.signed(p.image))}${line('Продукт', M(p.product))}${p.debt ? line('Борг', M(p.debt)) : ''}
        ${Object.keys(E).filter((id) => p.shares[id]).map((id) => line(E[id].name, p.shares[id] + ' ' + shareWord(p.shares[id]))).join('')}
        ${p.tenders.length ? line('Тендери', p.tenders.map((id) => T[id].name).join(', ')) : ''}${p.directors.length ? line('Директори', p.directors.map((id) => E[id].name).join(', ')) : ''}</div></div>`).join('')}
      <div class="push">${plain('Торгувати', 'go', 'trade')}</div></main>`;
  };

  // Вікно з пропозицією, на яку треба відповісти, поверх будь-якого екрана.
  function modalHtml() {
    const list = openOffers(), inbox = list.find((o) => o.to === S.num), o = inbox || list.find((x) => x.from === S.num && x.kind !== 'pay');
    if (!o) return '';
    const who = esc(playerName(inbox ? o.from : o.to)), box = (title, body) => `<div class="cell pad" role="dialog" aria-modal="true" aria-label="${title}"><h2 style="font-size:22px;line-height:28px">${title}</h2>${body}</div>`;
    if (o.kind === 'pay') {
      return box(`Ти клієнт. Заплати гравцеві ${who}`, `<div class="sum" style="font-size:40px;line-height:46px">${M(o.sum)}</div>${main('Заплачено', 'answer', o.id + ':yes')}${plain('Не вистачає грошей', 'answer', o.id + ':debt')}`);
    }
    const what = `<div class="sum">${o.kind === 'shares' ? `${E[o.item].name}: ${o.n} ${shareWord(o.n)}` : `Тендер: ${T[o.item].name}`}</div><p>Ціна ${M(R.offerPrice(o))}</p>`;
    if (!inbox) return box(`Чекаємо на відповідь: ${who}`, what + plain('Скасувати пропозицію', 'answer', o.id + ':cancel'));
    const sells = R.offerSells(o, S.num), can = !sells || R.canGive(S, o);
    return box(sells ? `${who} хоче купити в тебе` : `${who} продає тобі`, what + (can ? main(sells ? 'Продати' : 'Купити', 'answer', o.id + ':yes') : '<p class="err">У тебе вже стільки немає.</p>') + plain('Відмовитися', 'answer', o.id + ':no'));
  }
  let modalNow = '';
  function renderModal() {
    const html = S ? modalHtml() : '';
    if (html === modalNow) return;
    modalNow = html;
    const box = document.getElementById('modal');
    box.innerHTML = html;
    box.hidden = !html;
    document.getElementById('app').inert = !!html;
    if (html) { const b = box.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
  }

  // ---------- Дії ----------
  const A = {
    go: (v) => { location.hash = v; },
    swap: (v) => swap(v),
    home: () => swap('card'),
    back: () => { if (window.history.length > 1) window.history.back(); else swap('card'); },
    undo: () => { if (!S.log.length) return; if (S.log[0].lock) return toast('Торгівлю з гравцем не можна скасувати. Проведіть зворотну.'); const t = S.log[0].title; S = R.undo(S); save(); ui = {}; render(); toast('Скасовано: ' + t); },
    color: (v) => { ui.color = v; render(); },
    how: (v) => { ui.how = v; ui.err = ''; ui.resume = false; render(); },
    payer: (v) => { ui.payer = Number(v); ui.err = ''; render(); },
    with: (v) => { ui.with = Number(v); ui.item = ''; render(); },
    short: (v) => { ui.short = true; ui.sum = v; render(); },
    die: (v) => { const p = v.split(':'); ui[p[0]] = Number(p[1]); render(); },
    step: (v) => { const p = v.split(':'), n = p.slice(1).map(Number); ui[p[0]] = Math.max(n[1], Math.min(n[2], ui[p[0]] + n[0])); render(); },
    deal: (v) => { ui.deal = Number(v); render(); },
    country: (v) => { ui.country = v; ui.a = ui.b = 0; render(); },
    mode: (v) => { ui = { mode: v }; render(); },
    side: (v) => { ui.side = v; ui.n = 0; render(); },
    kind: (v) => { ui.kind = v; ui.item = ''; render(); },
    item: (v) => { ui.item = v; ui.n = 0; render(); },
    ring: (v) => { ui.draft.ring = v; render(); },
    toggle: (v) => { const p = v.split(':'), l = ui.draft[p[0]], i = l.indexOf(p[1]); if (i < 0) l.push(p[1]); else l.splice(i, 1); render(); },
    start: () => {
      const name = ui.name.trim();
      if (!ui.color) return fail('Обери колір своєї фішки.');
      if (!name) return fail('Напиши своє ім’я.');
      if (!ui.num) return fail('Обери номер із картки «Клієнт».');
      const me = { name, num: ui.num, color: ui.color };
      if (ui.how === 'solo') return begin(R.newGame(me));
      const code = readCode(ui.code);
      if (ui.how === 'join' && !code) return fail('Код гри має 8 літер і цифр, наприклад K7MP-3XQT.');
      const form = ui;
      ui.busy = true; ui.err = ''; ui.resume = false; render();
      (ui.how === 'join' ? joinRoom(me, code) : createRoom(me)).then((net) => {
        if (ui !== form) return;
        ui.busy = false;
        if (net.error) { ui.resume = !!net.resume; fail(net.error); } else begin(Object.assign(R.newGame(me), { net }));
      }).catch(() => { if (ui === form) { ui.busy = false; fail('Не вдалося з’єднатися. Перевір інтернет і спробуй ще раз.'); } });
    },
    resume: () => {
      const form = ui;
      resumeRoom(ui.num, readCode(ui.code)).then((s) => { if (ui === form && s) begin(s); })
        .catch(() => { if (ui === form) fail('Не вдалося з’єднатися. Перевір інтернет і спробуй ще раз.'); });
    },
    invite: () => {
      const url = location.origin + location.pathname + '#new/' + S.net.room, text = 'Заходь у гру «Монополія». Код: ' + showCode(S.net.room);
      if (navigator.share) return navigator.share({ title: 'Картка менеджера', text, url }).catch(() => {});
      Promise.resolve().then(() => navigator.clipboard.writeText(text + '\n' + url))
        .then(() => toast('Запрошення скопійовано'), () => toast('Не вдалося скопіювати. Скажи код уголос.'));
    },
    answer: (v) => {
      const [id, reply] = v.split(':'), o = openOffers().find((x) => x.id === id);
      if (!o) return renderModal();
      document.querySelectorAll('#modal button').forEach((b) => { b.disabled = true; });
      Sync.put(S.net.room, `offers/${id}/status`, reply === 'debt' ? 'yes' : reply).then((ok) => {
        if (!ok) { toast('На цю пропозицію вже є відповідь.'); return Sync.reopen(); }
        ROOM = Object.assign({}, ROOM, { offers: Object.assign({}, ROOM.offers, { [id]: Object.assign({}, ROOM.offers[id], { status: reply === 'debt' ? 'yes' : reply }) }) });
        settle(); render();
        if (reply === 'debt') { swap('debt'); ui.mode = 'take'; ui.sum = String(o.sum); render(); }
      }).catch(() => { modalNow = ''; renderModal(); toast('Немає зв’язку. Спробуй ще раз.'); });
    },
    img: (v) => { S = R.addImage(S, Number(v), 'Імідж змінено вручну', C.image, 'img'); save(); render(); },
    delta: (v) => { const i = v.indexOf(':'); done(R.addImage(S, Number(v.slice(0, i)), v.slice(i + 1), v[0] === '-' ? C.pr : C.image)); },
    buy: (id) => done(R.buyShares(S, id, ui.n, taken(id))),
    produce: (id) => done(R.produce(S, id)),
    sell: () => {
      const sum = S.product;
      if (others().length) {
        if (!ui.payer) return fail('Обери, чий номер на картці.');
        sendOffer({ from: S.num, to: ui.payer, kind: 'pay', sum }).catch(() => toast('Клієнт не отримав повідомлення. Скажи йому суму: ' + M(sum)));
      }
      done(R.sellProduct(S));
    },
    dealFail: () => done(R.failDeal(S)),
    decisiveFail: () => done(R.failDecisive(S)),
    outer: () => done(R.goOuter(S)),
    build: (id) => done(R.addTender(S, id)),
    attract: (id) => done(R.attract(S, id)),
    elect: () => { const r = {}; S.directors.forEach((id) => { r[id] = ui['r_' + id]; }); done(R.election(S, r)); },
    imageCard: (v) => {
      const price = R.IMAGE_CARDS[v].price, sum = ui.short ? readSum(ui.sum) : 0;
      if (!(sum >= 0 && sum <= price)) return fail(`Борг може бути від 0 до ${M(price)}.`);
      done(R.imageCard(S, Number(v), sum));
    },
    take: () => { const n = readSum(ui.sum); if (!(n > 0)) return fail('Впиши суму боргу цифрами.'); done(R.takeDebt(S, n)); },
    repay: () => {
      const n = readSum(ui.sum);
      if (!(n > 0)) return fail('Впиши суму цифрами.');
      if (n > S.debt) return fail(`Це більше за твій борг: ${M(S.debt)}.`);
      done(R.repay(S, n));
    },
    repayAll: () => done(R.repay(S, S.debt)),
    trade: () => (inRoom() ? sendOffer({ from: S.num, to: ui.with, side: ui.side, kind: ui.kind, item: ui.item, n: ui.kind === 'shares' ? ui.n : 1 })
      .catch(() => fail('Немає зв’язку. Спробуй ще раз.')) : done(ui.kind === 'shares' ? R.tradeShares(S, ui.item, ui.n, ui.side === 'sell') : R.tradeTender(S, ui.item, ui.side === 'sell'))),
    saveEdit: () => {
      const d = ui.draft, product = readSum(d.product), debt = readSum(d.debt), shares = {};
      if (Number.isNaN(product) || Number.isNaN(debt)) return fail('Продукт і борг треба вписати цифрами.');
      for (const id in E) { shares[id] = readSum(d.shares[id]); if (!(shares[id] <= 100)) return fail(`${E[id].name}: акцій може бути від 0 до 100.`); }
      done(R.edit(S, { image: ui.image, product, debt, shares, tenders: d.tenders, directors: d.directors, ring: d.ring }));
    }
  };

  function fail(text) { ui.err = text; render(); const e = document.querySelector('.err[role]'); if (e) e.scrollIntoView({ block: 'center' }); }
  function done(next) {
    const changed = next !== S;
    S = next; save();
    swap('card');
    if (changed) toast('Записано: ' + S.log[0].lines[0], true);
  }

  // ---------- Перехід між екранами ----------
  function swap(name) {
    if (location.hash === '#' + name) { ui = {}; render(true); return; }
    window.history.replaceState(null, '', '#' + name);
    ui = {}; render(true);
  }

  function toast(text, undo) {
    const box = document.getElementById('toast');
    clearTimeout(toastTimer);
    box.innerHTML = `<div><span>${esc(text)}</span>${undo ? `<button ${act('undo')}>Скасувати</button>` : ''}</div>`;
    toastTimer = setTimeout(() => { box.innerHTML = ''; }, 5000);
  }

  function render(fresh) {
    let [name, arg] = location.hash.slice(1).split('/');
    if (!S) name = 'new'; else if (!Object.prototype.hasOwnProperty.call(V, name)) name = 'card';
    // Запрошення в гру, де цей телефон уже є: просто показуємо гравців.
    if (name === 'new' && inRoom() && readCode(arg) === S.net.room) { name = 'players'; window.history.replaceState(null, '', '#players'); }
    const app = document.getElementById('app'), f = document.activeElement;
    const key = !fresh && f && f.dataset ? (f.id ? '#' + f.id : f.dataset.a ? `[data-a="${f.dataset.a}"]${f.dataset.v ? `[data-v="${f.dataset.v}"]` : ''}` : '') : '';
    const tab = (to, text, cls) => `<button ${act('swap', to)} ${cls ? `class="${cls}"` : ''} ${name === to ? 'aria-current="page"' : ''}>${text}</button>`;
    app.innerHTML = V[name](arg) + (['card', 'move', 'history', 'players'].includes(name) ? `<nav>${tab('card', 'Картка')}${tab('move', 'Мій хід', 'go')}${inRoom() ? tab('players', 'Гравці') : ''}${tab('history', 'Історія')}</nav>` : '');
    renderModal();
    if (fresh) window.scrollTo(0, 0);
    else if (key) { const el = app.querySelector(key); if (el) el.focus({ preventScroll: true }); }
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (el && !el.disabled) { if (el.dataset.a !== 'undo') document.getElementById('toast').innerHTML = ''; A[el.dataset.a](el.dataset.v); }
  });
  // Поля вводу лише запам'ятовують текст, екран не перемальовується і клавіатура не ховається.
  document.addEventListener('input', (ev) => {
    const d = ev.target.dataset;
    if (d.f) ui[d.f] = ev.target.value;
    else if (d.d && d.d.startsWith('s_')) ui.draft.shares[d.d.slice(2)] = ev.target.value;
    else if (d.d) ui.draft[d.d] = ev.target.value;
  });
  window.addEventListener('hashchange', () => { ui = {}; render(true); });
  // Якщо картка відкрита у двох вкладках, обидві показують однакове.
  window.addEventListener('storage', (ev) => { if (ev.key === KEY) { S = load(); ui = {}; render(true); connect(); } });

  // Телефон прокинувся або знову є інтернет: одразу беремо свіжий стан гри.
  const wake = () => { if (inRoom() && document.visibilityState === 'visible') { Sync.reopen(); push(); } };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  render(true);
  connect();
  if (oldRoom) { save(); toast('Коди гри стали довшими. Картка збереглася, а спільну гру треба створити заново.'); }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // Нова версія застосунку вмикається сама. Гра при цьому не губиться.
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
