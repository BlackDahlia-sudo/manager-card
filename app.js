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
  let oldRoom = false, oldMoney = false;
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1 && s.shares && Array.isArray(s.log) && PIECES[s.color]) {
        if (s.net && !CODE.test(s.net.room)) { delete s.net; oldRoom = true; }
        // Картка з часів паперових грошей: рахунка в ній ще не було.
        if (typeof s.cash !== 'number') { s.cash = R.START_CASH; s.log.forEach((e) => { e.lock = true; }); oldMoney = true; }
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
    stamp();
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { ok = false; }
    push(); pushLog();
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
      cash: int(raw.cash), image: int(raw.image), product: Math.max(0, int(raw.product)), debt: Math.max(0, int(raw.debt)), shares,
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
  const openOffers = () => (inRoom() ? offers().filter((o) => !o.status && !S.net.done.includes(o.id) && o.kind !== 'pay') : []);

  const publicCard = (s) => ({
    id: s.net.id, name: s.name, num: s.num, color: s.color, ring: s.ring, cash: s.cash, image: s.image, product: s.product, debt: s.debt,
    shares: s.shares, tenders: s.tenders, directors: s.directors, won: s.won, done: s.net.done
  });

  // ---------- Черга ходів ----------
  // turn = { n: номер ходу, p: номер гравця }. База приймає лише наступний n, тож хід не передасться двічі.
  let busy = false, notice = null;
  function turn() {
    const t = inRoom() && ROOM && ROOM.turn, n = t ? int(t.n) : 0, p = t ? int(t.p) : 0;
    return n > 0 && p >= 1 && p <= 6 ? { n, p } : null;
  }
  const turnN = () => { const t = turn(); return t ? t.n : 0; };
  const myTurn = () => { const t = turn(); return !!(t && t.p === S.num); };
  const acted = () => (inRoom() && S.act && S.act.n === turnN() ? S.act.k : '');
  const gotIncome = (id) => !!(inRoom() && S.got && S.got.n === turnN() && S.got.ids.includes(id));
  const withIncome = (s, id) => { s.got = { n: turnN(), ids: (S.got && S.got.n === turnN() ? S.got.ids : []).concat(id) }; return s; };

  // Чому зараз не можна діяти у свій хід. Порожній рядок означає, що можна. Без кімнати обмежень немає.
  function turnLock() {
    if (!inRoom()) return '';
    if (S.won || others().some((p) => p.won)) return 'Гру закінчено.';
    if (!turn()) return 'Гру ще не почато.';
    return myTurn() ? '' : `Зараз ходить ${playerName(turn().p)}.`;
  }
  // За один хід грають одну клітинку. Виняток із правил: після залучення директора можна провести вибори.
  function cellLock(kind) {
    if (!inRoom()) return '';
    const why = turnLock(), was = acted();
    if (why) return why;
    if (S.cash < 0) return 'Спершу покрий нестачу грошей.';
    return was && !(kind === 'election' && was === 'attract') ? 'Цього ходу клітинку вже зіграно.' : '';
  }
  // Країни є лише на зовнішньому колі.
  const incomeLock = () => turnLock() || (S.ring === 'inner' ? 'Ти на внутрішньому колі, країн тут немає.' : '');
  const canUndo = () => S.log.length > 0 && !S.log[0].lock && (!inRoom() || (S.log[0].turn || 0) === turnN());

  function passTurn(t) {
    const nums = readPlayers(ROOM).map((p) => p.num), next = { n: t.n + 1, p: nums.find((n) => n > t.p) || nums[0] };
    return Sync.put(S.net.room, 'turn', next).then((ok) => {
      if (ok && turnN() < next.n) ROOM = Object.assign({}, ROOM, { turn: next });
      return ok;
    });
  }

  // ---------- Голосування ----------
  // Пропуск чужого ходу й ручні виправлення діють лише за згодою інших. Запис у votes:
  // { kind: 'skip'|'edit', by: хто пропонує, p: кого стосується, n: номер ходу, l: опис, ans: { p2: true }, end }.
  const MINUTE = 60000, SERVER_TIME = { '.sv': 'timestamp' };
  const seen = {}, tried = {};   // коли цей телефон уперше побачив голосування і коли пробував його завершити
  let voteTimer = 0;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const texts = (list) => Object.values(list || {}).map((x) => String(x).slice(0, 120));

  function votes() {
    const all = (inRoom() && ROOM && ROOM.votes) || {};
    return Object.keys(all).sort().filter((id) => /^[a-z0-9]+$/.test(id) && all[id] && ['skip', 'edit'].includes(all[id].kind)).map((id) => {
      const v = all[id], ans = {};
      [1, 2, 3, 4, 5, 6].forEach((n) => { if (v.ans && typeof v.ans['p' + n] === 'boolean') ans[n] = v.ans['p' + n]; });
      return { id, kind: v.kind, by: int(v.by), p: int(v.p), n: int(v.n), at: int(v.at), lines: texts(v.l), ans, end: v.end || '' };
    });
  }
  // Голосують усі, крім автора й того, чий хід пропускають.
  const voters = (v) => readPlayers(ROOM).map((p) => p.num).filter((n) => n !== v.by && !(v.kind === 'skip' && n === v.p));

  // 'yes' – погоджено, 'no' – відхилено, 'old' – хід уже перейшов, '' – ще чекаємо.
  // Досить одного «ні». Хто мовчить дві хвилини, того не чекаємо, якщо «за» вже більшість.
  function verdict(v) {
    if (v.end) return v.end;
    if (v.kind === 'skip' && turnN() !== v.n) return 'old';
    if (Object.values(v.ans).includes(false)) return 'no';
    const list = voters(v), yes = list.filter((n) => v.ans[n]).length, waited = Date.now() - (seen[v.id] || Date.now()), author = v.kind === 'skip' ? 1 : 0;
    if (!list.length) return v.kind === 'edit' || waited >= MINUTE ? 'yes' : '';
    if (yes === list.length) return 'yes';
    return waited >= 2 * MINUTE && (yes + author) * 2 > list.length + author ? 'yes' : '';
  }
  const openVotes = () => votes().filter((v) => !verdict(v));

  function putVote(id, path, value) {
    return Sync.put(S.net.room, `votes/${id}${path ? '/' + path : ''}`, value).then((ok) => {
      if (!ok) Sync.reopen();
      return ok;
    });
  }

  // Перевіряє, чи якесь голосування завершилося, і виконує рішення.
  function tally() {
    clearTimeout(voteTimer);
    if (!inRoom() || !ROOM || !linked) return;
    votes().forEach((v) => {
      if (v.end) return;
      seen[v.id] = seen[v.id] || Date.now();
      const res = verdict(v), mine = v.by === S.num, fix = S.net.fix;
      if (v.kind === 'edit' && mine && !res && !(fix && fix.id === v.id)) { finish(v, 'cancel'); return; }
      if (!res || res === 'old' || Date.now() - (tried[v.id] || 0) < 5000) return;
      if (v.kind === 'skip') {
        tried[v.id] = Date.now();
        if (res === 'no') finish(v, 'no');
        else passTurn(turn()).then((ok) => { if (ok) finish(v, 'yes'); soft(); }).catch(() => {});
      } else if (mine) {
        tried[v.id] = Date.now();
        applyFix(v, res);
      }
    });
    if (votes().some((v) => !v.end && verdict(v) !== 'old')) voteTimer = setTimeout(() => { tally(); renderModal(); }, 5000);
  }
  // Закрити голосування можуть кілька телефонів одночасно. База приймає перший запис, решта не потрібні.
  const finish = (v, end) => Sync.put(S.net.room, `votes/${v.id}/end`, end).catch(() => {});

  // Виправлення погоджено або відхилено. Якщо картка тим часом змінилася, старі числа вже не підходять.
  const fixBase = (s) => { const c = publicCard(s); delete c.done; return JSON.stringify(c); };
  function applyFix(v, res) {
    const fix = S.net.fix && S.net.fix.id === v.id ? S.net.fix : null, net = Object.assign({}, S.net);
    delete net.fix;
    let end = res, note = res === 'no' ? 'Виправлення відхилено.' : '';
    if (fix && res === 'yes') {
      if (fixBase(S) === fix.base) { S = R.edit(S, fix.patch, true); note = 'Виправлення погоджено й записано.'; }
      else { end = 'cancel'; note = 'Картка змінилася, тому виправлення не записано. Запропонуй його ще раз.'; }
    }
    S = Object.assign({}, S, { net });
    save(); finish(v, end);
    if (note) toast(note);
  }

  // ---------- Спільна історія ----------
  // Кожен телефон додає в log свої записи. Стерти їх не можна, скасування лише ставить позначку x.
  let logging = false, logTimer = 0, sent = new Set();
  function stamp() {
    if (!inRoom()) return;
    for (const e of S.log) {
      if (e.id) break;
      e.id = newId();
      if (e.turn === undefined) e.turn = turnN();
    }
  }
  function pushLog() {
    clearTimeout(logTimer);
    if (!inRoom() || !ROOM || logging) return;
    const log = ROOM.log || {}, path = 'log/';
    const e = S.log.slice().reverse().find((x) => x.id && !log[x.id] && !sent.has(x.id));
    const gone = !e && (S.net.undone || []).find((id) => log[id] && !log[id].x && !sent.has('x' + id));
    if (!e && !gone) return;
    logging = true;
    (e ? Sync.put(S.net.room, path + e.id, { p: S.num, w: S.name, c: S.color, n: e.turn || 0, t: e.title, l: e.lines, at: SERVER_TIME })
      : Sync.put(S.net.room, path + gone + '/x', true))
      .then(() => { sent.add(e ? e.id : 'x' + gone); logging = false; pushLog(); },
        () => { logging = false; logTimer = setTimeout(pushLog, 4000); });
  }

  const KINDS = {
    deal: 'Угоди', ent: 'Акції та продукт', tender: 'Тендери', trade: 'Торгівля й клієнти', image: 'Імідж',
    council: 'Рада директорів', money: 'Гроші та борг', edit: 'Виправлення й голосування'
  };
  // Вид події видно з її назви. Порядок важливий: назви карток «Випадок» містять слова з інших видів.
  function kindOf(title) {
    if (/^(Випадок|Казино|Премія)/.test(title)) return 'money';
    if (/^Виправлено/.test(title)) return 'edit';
    if (/клієнт|гравцеві |в гравця /i.test(title)) return 'trade';
    if (/^Картка «Імідж»|^\+1|^Чорний PR|^Старт/.test(title)) return 'image';
    if (Object.values(T).some((c) => title.startsWith(c.name))) return 'tender';
    if (Object.values(E).some((e) => title.startsWith(e.name))) return 'ent';
    if (/угод/i.test(title)) return 'deal';
    return /директор|Вибори/.test(title) ? 'council' : 'money';
  }
  // Усі події гри, нові зверху.
  function feed() {
    const log = (ROOM && ROOM.log) || {}, out = [];
    Object.keys(log).forEach((id) => {
      const e = log[id];
      if (!e || !e.t) return;
      const title = String(e.t).slice(0, 120);
      out.push({ id, p: int(e.p), who: String(e.w || '').slice(0, 30), color: has(PIECES, e.c) ? e.c : 'white', n: int(e.n), at: int(e.at), title, lines: texts(e.l), kind: kindOf(title), off: e.x === true });
    });
    votes().forEach((v) => {
      if (!(v.end === 'no' || (v.end === 'yes' && v.kind === 'skip'))) return;
      // Хто вже вийшов із гри, того ім'я беремо з його ж записів.
      const find = (n) => { const p = readPlayers(ROOM).find((x) => x.num === n), e = out.find((x) => x.p === n); return p || { name: e ? e.who : 'Гравець ' + n, color: e ? e.color : 'white' }; };
      const about = find(v.p);
      out.push({ id: v.id, p: v.p, who: about.name, color: about.color, n: v.n, at: v.at, kind: 'edit', off: false,
        title: v.kind === 'edit' ? 'Виправлення відхилено' : v.end === 'yes' ? 'Хід передано голосуванням' : 'Хід не передано: не всі погодилися',
        lines: v.kind === 'edit' ? v.lines : ['Запропонував гравець: ' + find(v.by).name] });
    });
    return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }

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
    ROOM = null; linked = false; lastPush = ''; sent = new Set();
    if (!inRoom()) { Sync.close(); return; }
    Sync.open(S.net.room, onRoom, (on) => { if (on !== linked) { linked = on; tally(); soft(); } });
    push();
  }

  function onRoom(room) {
    if (!inRoom()) return;
    const before = turn(), wasOpen = openVotes().map((v) => v.id);
    ROOM = room;
    const mine = room && room.players && room.players['p' + S.num];
    if (mine && mine.id !== S.net.id) {
      Sync.close(); ROOM = null;
      S = Object.assign({}, S); delete S.net; save(); render(true);
      toast('Цю картку відкрито на іншому телефоні. Тут зв’язок вимкнено.');
      return;
    }
    if (!mine) { lastPush = ''; push(); }
    settle(); tally(); pushLog();
    const now = turn();
    if (now && mine && !room.players['p' + now.p]) passTurn(now).catch(() => {});
    if (now && now.p === S.num && before && before.n !== now.n) { toast('Твій хід!'); if (navigator.vibrate) navigator.vibrate(200); }
    votes().filter((v) => wasOpen.includes(v.id) && (v.kind === 'skip' || v.by !== S.num)).forEach((v) => {
      if (v.end === 'no') toast(v.kind === 'edit' ? playerName(v.by) + ': виправлення відхилено' : v.ans[v.p] === false ? 'Хід не передано: ' + playerName(v.p) + ' ще грає' : 'Хід не передано: не всі погодилися');
      if (v.end === 'yes') toast(v.kind === 'edit' ? playerName(v.by) + ': виправлення записано' : v.p === S.num ? 'Твій хід передано голосуванням' : 'Хід передано голосуванням');
    });
    soft();
  }

  // Застосовує відповіді на пропозиції. Кожну рівно один раз: її номер потрапляє в done.
  function settle() {
    let note = '', traded = false;
    offers().forEach((o) => {
      if ((!o.status && o.kind !== 'pay') || S.net.done.includes(o.id)) return;
      const mine = o.from === S.num, who = playerName(mine ? o.to : o.from);
      if (o.kind === 'pay') {
        S = R.applyPay(S, o, who);
        if (mine) { S.act = { n: turnN(), k: 'client' }; note = 'Записано: ' + S.log[0].lines[0]; }
        else notice = { who, sum: o.sum };
      } else if (o.status === 'yes') { S = R.applyOffer(S, o, who); note = 'Записано: ' + S.log[0].lines[0]; traded = true; }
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
    if (f && ['INPUT', 'SELECT'].includes(f.tagName)) renderModal(); else render();
  }

  function sendOffer(o, fixedId) {
    const id = fixedId || newId(), code = S.net.room;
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
    ['ring', 'cash', 'image', 'product', 'debt', 'shares', 'tenders', 'directors', 'won'].forEach((k) => { s[k] = p[k]; });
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
  const I_SHARE = svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>');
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
  // Частки гравців: спершу своя, далі інші, решта вільна в банку.
  const holders = (id) => [{ name: 'Ти', color: S.color, n: S.shares[id] }].concat(others().map((p) => ({ name: p.name, color: p.color, n: p.shares[id] }))).filter((h) => h.n > 0);
  const free = (id) => R.maxBuy(S, id, taken(id));
  const shareBar = (id) => `<span class="bar" aria-hidden="true">${holders(id).map((h) => `<i style="width:${h.n}%;background:${PIECES[h.color].bg}"></i>`).join('')}</span>`;
  const shareText = (id) => holders(id).map((h) => h.name + ' ' + h.n).concat('у банку ' + free(id)).join(', ');
  const dot = (color) => `<i class="dot" style="background:${color}"></i>`;
  const shareRow = (id, a, v) => `<button class="row share" ${act(a, v)} aria-label="${E[id].name}: ${esc(shareText(id))}"><span class="line"><span class="n">${E[id].name}</span><span class="c">${S.shares[id]}</span></span>${shareBar(id)}</button>`;
  const legend = () => (others().length ? `<div class="legend">${[{ name: 'Ти', color: S.color }].concat(others()).map((p) => `<span>${dot(PIECES[p.color].bg)}${esc(p.name)}</span>`).join('')}<span>${dot('#C9D0D8')}банк</span></div>` : '');

  // Смуга зверху: чий хід і що можна зробити просто зараз.
  function turnBar(onMove) {
    if (!inRoom() || S.won || others().some((p) => p.won)) return '';
    const bar = (title, text, btn, p) => `<div class="cell turn" ${p ? `style="background:${PIECES[p.color].bg};color:${PIECES[p.color].fg}"` : ''}><div><b>${title}</b><span>${text}</span></div>${btn || ''}</div>`;
    const t = turn();
    if (!linked) return bar(ROOM ? 'Немає зв’язку' : 'З’єднуюся з грою…', 'Ходити можна, щойно він з’явиться.');
    if (!t) return bar('Гру ще не почато', 'Зберіть усіх гравців і оберіть, хто ходить перший.', main('До гравців', 'swap', 'players'));
    if (t.p !== S.num) {
      const p = others().find((x) => x.num === t.p);
      return bar(`Ходить ${esc(playerName(t.p))}`, `Поки що можна торгувати${S.debt ? ' або погасити борг' : ''}.`, '', p);
    }
    return acted() ? bar('Клітинку зіграно', 'Якщо все зроблено, передай хід далі.', main('Завершити хід', 'endTurn'))
      : bar('Твій хід', 'Кинь кубик, постав фішку й обери клітинку.', onMove ? '' : main('Обрати клітинку', 'swap', 'move'));
  }
  const shortage = () => (S.cash < 0 ? `<div class="cell result bad"><strong>Не вистачає ${M(-S.cash)}</strong><div>Продай щось гравцям або візьми борг.</div>${main('Покрити нестачу', 'go', 'debt')}</div>` : '');
  const why = (text) => `<p class="muted">${esc(text)}</p>`;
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
      <p style="border-top:2px solid var(--ink);padding-top:14px;font-size:17px;line-height:25px">На рахунку буде ${M(R.START_CASH)}, паперові гроші не потрібні. Імідж, акції, продукт і борг починаються з нуля.</p>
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
        <button class="sq" ${act('undo')} aria-label="Скасувати останню дію" ${canUndo() ? '' : 'disabled'}>${I_UNDO}</button>
      </div><main>
      ${S.won ? '<div class="cell result good"><strong>Ти генеральний директор!</strong><div>Гру закінчено, перемога твоя.</div></div>' : ''}
      ${others().filter((x) => x.won).map((x) => `<div class="cell result bad"><strong>Гру закінчено</strong><div>Генеральним директором стає ${esc(x.name)}.</div></div>`).join('')}
      ${turnBar()}${shortage()}
      <button class="cell money" ${act('go', 'debt')}>${band('Гроші', C.cash, S.debt ? 'борг ' + M(S.debt) : 'боргу немає')}<b>${M(S.cash)}</b></button>
      <div class="two">
        <div class="cell">${band('Імідж', C.image)}<div class="imgbox">${inRoom() ? `<output>${R.signed(S.image)}</output>` : `<button class="step" ${act('img', -1)} aria-label="Зменшити імідж">−</button><output>${R.signed(S.image)}</output><button class="step" ${act('img', 1)} aria-label="Збільшити імідж">+</button>`}</div></div>
        <button class="cell" ${act('go', 'client')}>${band('Продукт', C.client)}<span class="prod"><b>${M(S.product)}</b><span>${S.product ? 'Чекає на клітинку «Клієнт»' : 'Поки нічого продавати'}</span></span></button>
      </div>
      <div class="cell">${band('Акції', C.ent, 'риска = 51 акція')}
        ${legend()}${Object.keys(E).map((id) => shareRow(id, 'go', 'ent/' + id)).join('')}</div>
      <div class="two">
        <button class="cell" ${act('go', 'income')}>${band('Тендери', C.tender)}<span class="mini">${list(S.tenders, (id) => `<div><span>${T[id].name}</span><b>${M(T[id].income)}</b></div>`)}</span></button>
        <button class="cell" ${act('go', 'council')}>${band('Директори', C.council)}<span class="mini">${list(S.directors, (id) => `<div><span>${E[id].name}</span><b>× ${E[id].power}</b></div>`)}</span></button>
      </div>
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
    const room = inRoom(), locked = room && (cellLock() || !linked), mine = !turnLock();
    const lines = (S.tenders.length && !incomeLock() ? line('Отримати дохід із тендера', 'income') : '') + line('Торгувати з гравцем', 'trade')
      + (S.debt ? line('Погасити борг', 'debt') : '') + (room ? '' : line('Отримати або заплатити гроші', 'cash'));
    const list = `<div class="list"><h2 style="margin:4px 0 6px">${room && mine ? 'Ще можна' : 'У будь-який момент'}</h2>${lines}</div>`;
    if (locked) {
      const over = S.won || others().some((p) => p.won), elect = acted() === 'attract' && !cellLock('election') && R.maxVotes(S) >= R.VOTES;
      return `<main><h1>${over ? 'Гру закінчено' : myTurn() ? 'Мій хід' : turn() ? 'Зараз не твій хід' : 'Дії'}</h1>${turnBar(true)}${shortage()}${elect ? plain('Провести вибори', 'go', 'election') : ''}${list}</main>`;
    }
    return `<main><h1>На яку клітинку ти став?</h1>
      <p class="muted">${S.ring === 'outer' ? 'Зовнішнє коло' : 'Внутрішнє коло'}. На рахунку ${M(S.cash)}.</p>${shortage()}
      <div class="tiles">${(S.ring === 'outer' ? outer : inner).join('')}</div>${list}
      ${room ? plain('Завершити хід без дії', 'endTurn') : ''}</main>`;
  };

  V.ent = (id) => {
    if (!E[id]) return `<main>${top('Яке підприємство?')}<div class="cell">${legend()}${Object.keys(E).map((k) => shareRow(k, 'swap', 'ent/' + k)).join('')}</div></main>`;
    const e = E[id], own = S.shares[id], left = free(id), can = R.affordable(S, id), max = Math.min(left, can), out = R.output(S, id), stop = cellLock();
    ui.n = Math.min(ui.n || 10, max);
    const after = own + ui.n, need = R.CONTROL - after;
    const head = `${top(e.name)}
      <div class="cell facts" style="background:${C.ent}"><div><span>У тебе акцій</span><b>${own}</b></div><div><span>Ціна акції</span><b>${M(e.share)}</b></div><div><span>Ціна продукту</span><b>${M(e.product)}</b></div></div>
      <div class="cell pad" style="gap:8px">${shareBar(id)}<div class="legend" style="padding:0">${holders(id).map((h) => `<span>${dot(PIECES[h.color].bg)}${esc(h.name)} <b>${h.n}</b></span>`).join('')}<span>${dot('#C9D0D8')}банк <b>${left}</b></span></div></div>`;
    if (stop) return `<main>${head}${why(stop + ' Купувати акції та виробляти продукт можна у свій хід, на цій клітинці.')}</main>`;
    return `<main>${head}
      <p>За один хід можна зробити щось одне. На рахунку ${M(S.cash)}.</p>
      <section class="cell pad"><h2>Купити акції</h2>${max ? `${stepper('n', ui.n, 1, max, [10, 1])}
        <p>Стане ${after} ${shareWord(after)}. ${need > 0 ? `До директора бракує ще ${need}.` : 'Цього досить, щоб залучити директора.'}</p>
        ${main(`Купити за ${M(ui.n * e.share)}`, 'buy', id)}` : `<p>${left ? 'На акцію не вистачає грошей.' : 'У банку більше немає акцій цього підприємства.'}</p>`}</section>
      <section class="cell pad"><h2>Виробити продукт</h2>${own ? `<div class="sum">${own} × ${R.num(e.product)} = ${M(out)}</div>
        <p>Вартість продукту зросте з ${M(S.product)} до ${M(S.product + out)}.</p>${plain(`Виробити на ${M(out)}`, 'produce', id)}` : '<p>Спершу потрібно мати акції цього підприємства.</p>'}</section>
      ${plain('Нічого не робити', 'pass', e.name)}</main>`;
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
        lines = [`На рахунок прийде ${M(d.income)}.`];
        btn = main(`Отримати ${M(d.income)}`, 'winDeal', ui.deal);
      } else {
        const go = `Перейди на зовнішнє коло, на «Імідж» ${d.to}. Імідж обнулиться.`, stay = plain(`Лишитися і взяти ${M(d.income)}`, 'stay', ui.deal);
        if (!S.debt) { lines = [`На рахунок прийде ${M(d.income)}.`, go]; btn = main('Перейти на зовнішнє коло', 'outer', ui.deal); }
        else if (R.canGoOuter(S, d.income)) {
          lines = [`Дохід ${M(d.income)}, борг ${M(S.debt)}. Щоб вийти, борг треба погасити. На рахунку лишиться ${M(S.cash + d.income - S.debt)}.`, go];
          btn = main('Погасити борг і перейти', 'outer', ui.deal) + stay;
        } else {
          lines = [`Дохід ${M(d.income)}, але борг ${M(S.debt)} погасити ще нема чим. Доведеться лишитися на внутрішньому колі.`];
          btn = main(`Отримати ${M(d.income)}`, 'stay', ui.deal);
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
      const got = gotIncome(id);
      body = `<div class="cell result good"><strong>Це твоя фабрика</strong><div>${got ? 'Дохід за цей хід уже отримано.' : `На рахунок прийде ${M(T[id].income)}.`}</div></div>`;
      btn = got ? main('Готово', 'pass', T[id].name) : main(`Отримати ${M(T[id].income)}`, 'landIncome', id);
    } else if (owner) {
      body = `<div class="cell result bad"><strong>Тут уже є фабрика</strong><div>Її власник: ${esc(owner.name)}. Платити нічого не треба, але хід пропускаєш.</div></div>`;
      btn = main('Пропустити хід', 'skipCell', T[id].name + ': чужа фабрика');
    } else if (id) {
      body = twoDice();
      if (sum) {
        const win = R.tenderWin(id, sum), price = R.tenderPrice(id), can = S.cash >= price;
        body += win
          ? `<div class="cell result good" aria-live="polite"><strong>Тендер виграно: ${sum} більше за ${T[id].tender}</strong><div>Можеш збудувати фабрику за ${M(price)}. Вона приноситиме ${M(T[id].income)} щокола, починаючи з наступного.</div>${can ? '' : `<div>На рахунку лише ${M(S.cash)}. Спершу продай щось гравцям або відмовся.</div>`}</div>`
          : `<div class="cell result bad" aria-live="polite"><strong>Тендер програно: випало ${sum}</strong><div>Треба було більше за ${T[id].tender}. Нічого не платиш, хід закінчено.</div></div>`;
        btn = win ? (can ? main(`Збудувати за ${M(price)}`, 'build', id) : '') + plain('Не будувати', 'pass', T[id].name + ': без фабрики') : main('Готово', 'pass', T[id].name + ': тендер програно');
      } else body += `<p>Має випасти більше за ${T[id].tender}. Імідж тут не додається.</p>`;
    }
    return `<main>${top('Тендер')}
      <div class="stack"><h2>Країна</h2><div class="three">${Object.keys(T).map((k) => { const o = tenderOwner(k); return `<button class="choice" ${act('country', k)} aria-pressed="${id === k}"><b>${T[k].name}</b><span>${S.tenders.includes(k) ? 'твоя' : o ? dot(PIECES[o.color].bg) + 'зайнято' : 'тендер ' + T[k].tender}</span></button>`; }).join('')}</div></div>
      ${inRoom() ? '' : '<p class="muted">Якщо тут уже фабрика іншого гравця, просто пропусти хід.</p>'}${body}<div class="push stack">${btn}</div></main>`;
  };

  V.income = () => {
    const stop = incomeLock();
    return `<main>${top('Дохід із тендерів')}${S.tenders.length
      ? `<p>Проходиш через свою країну або стаєш на неї – бери дохід. У тому ході, коли фабрику збудовано, доходу немає.</p>${stop ? why(stop + ' Дохід беруть у свій хід, коли проходять через країну.') : ''}
         <div class="cell">${S.tenders.map((id) => `<div class="row" style="min-height:68px"><span class="n" style="font-size:18px">${T[id].name}</span>${stop ? `<b class="sum">${M(T[id].income)}</b>` : gotIncome(id) ? '<span class="muted">уже враховано</span>' : `<button class="step" style="padding:0 12px" ${act('income', id)}>+${M(T[id].income)}</button>`}</div>`).join('')}</div>`
      : '<p>У тебе ще немає тендерів. Виграй його на клітинці з прапором країни.</p>'}</main>`;
  };

  V.client = () => {
    const stop = cellLock(), list = others();
    if (stop) return `<main>${top('Продукт')}<div class="cell pad"><h2>Вироблено на суму</h2><div class="sum">${M(S.product)}</div></div>${why(stop + ' Продати продукт можна у свій хід, на клітинці «Клієнт».')}</main>`;
    if (!S.product) return `<main>${top('Клієнт')}<p>Продукту зараз немає, тож продавати нічого. Виробити його можна на клітинці підприємства, якщо маєш його акції.</p><div class="push">${main('Готово', 'pass', 'Клієнт: немає продукту')}</div></main>`;
    return `<main>${top('Клієнт')}
      <p>Візьми верхню картку з колоди «Клієнт». Якщо на ній твій номер ${S.num}, бери ще одну.</p>
      <div class="cell pad"><h2>Гравець із цим номером платить тобі</h2><div style="font-size:44px;line-height:50px;font-weight:700">${M(S.product)}</div><p>Продається весь продукт з усіх підприємств. Потім перетасуй колоду «Клієнт».</p></div>
      ${list.length ? `<div class="stack"><h2>Хто на картці</h2><div class="two">${list.map((p) => `<button class="choice" ${act('payer', p.num)} aria-pressed="${ui.payer === p.num}"><b>${p.num}</b><span>${esc(p.name)}</span></button>`).join('')}</div><p class="muted">Якщо номер на картці не грає, бери наступну.</p></div>` : ''}${err()}
      <div class="push stack">${main(list.length ? 'Продати цьому клієнту' : 'Продати', 'sell')}</div></main>`;
  };

  V.image = (arg) => {
    const c = R.IMAGE_CARDS[arg], no = plain('Відмовитися', 'pass', 'Картка «Імідж»: відмова');
    if (!c) {
      return `<main>${top('Картка «Імідж»')}<p>Візьми верхню картку й обери її тут. Від картки можна відмовитися.</p>
        <div class="cell">${R.IMAGE_CARDS.map((x, i) => `<button class="row" ${act('swap', 'image/' + i)}><span class="n">${x.name}</span><span class="muted" style="white-space:nowrap">${M(x.price)}</span><span class="c">+${x.image}</span></button>`).join('')}</div>
        <div class="push">${no}</div></main>`;
    }
    const debt = R.imageDebt(S, arg), inner = S.ring === 'inner';
    return `<main>${top('Картка «Імідж»')}
      <div class="cell pad"><h2 style="font-size:22px;line-height:28px">${c.name}</h2><div class="sum">Ціна ${M(c.price)}</div><p>Імідж: ${R.signed(S.image)} → ${R.signed(S.image + c.image)}</p></div>
      <p>На рахунку ${M(S.cash)}. ${!debt ? '' : inner ? `Решту, ${M(debt)}, буде взято в борг. На внутрішньому колі імідж через цей борг не згорає.` : 'Цього не вистачає, а в борг картку беруть лише на внутрішньому колі.'}</p>
      <div class="push stack">${debt && !inner ? '' : main(debt ? 'Заплатити з боргом' : `Заплатити ${M(c.price)}`, 'imageCard', arg)}${no}</div></main>`;
  };

  V.chance = (arg) => {
    const c = R.CHANCE_CARDS[arg], signed = (n) => (n > 0 ? '+' : '') + M(n);
    if (!c) {
      return `<main>${top('Випадок')}<p>Візьми верхню картку й обери її тут.</p>
        <div class="cell">${R.CHANCE_CARDS.map((x, i) => `<button class="row" ${act('swap', 'chance/' + i)}><span class="n">${x.name}</span><b style="white-space:nowrap">${signed(x.sum)}</b></button>`).join('')}</div></main>`;
    }
    const after = S.cash + c.sum;
    return `<main>${top('Випадок')}
      <div class="cell pad"><h2 style="font-size:22px;line-height:28px">${c.name}</h2><div class="sum">${signed(c.sum)}</div><p>Гроші: ${M(S.cash)} → ${M(after)}</p></div>
      ${after < 0 ? `<p>Не вистачить ${M(-after)}. Після запису можна буде продати щось гравцям або взяти борг.</p>` : ''}
      <div class="push">${main('Записати', 'chanceCard', arg)}</div></main>`;
  };

  V.casino = () => {
    if (S.debt || S.cash <= 0) return simple('Казино', S.debt ? 'У тебе є борг, тому грати в казино не можна.' : 'На рахунку немає грошей на ставку.', main('Готово', 'pass', 'Казино'));
    const seg = (v, text) => `<button ${act('set', 'bet:' + v)} aria-pressed="${ui.bet === v}">${text}</button>`;
    const win = ui.bet && ui.d ? (ui.d % 2 ? 'odd' : 'even') === ui.bet : null;
    return `<main>${top('Казино')}<p>На рахунку ${M(S.cash)}. Спершу назви ставку, а тоді банкір кидає один кубик.</p>
      <div class="stack"><label for="sum">Ставка, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum || '')}"></div>
      <div class="seg">${seg('even', 'Парне')}${seg('odd', 'Непарне')}</div>
      <div class="stack"><h2>Що випало</h2>${dice('d', 'Кубик')}</div>
      ${win === null ? '' : `<div class="cell result ${win ? 'good' : 'bad'}" aria-live="polite"><strong>${win ? 'Виграш' : 'Програш'}</strong><div>${win ? 'Ставка лишається в тебе, і ще стільки ж додається.' : 'Ставка йде в банк.'}</div></div>`}${err()}
      <div class="push stack">${win === null ? '' : main('Записати результат', 'casino')}${plain('Не грати', 'pass', 'Казино: без гри')}</div></main>`;
  };

  // Лише для гри без зв'язку: наприклад, ти клієнт іншого гравця.
  V.cash = () => {
    ui.dir = ui.dir || 'out';
    const seg = (v, text) => `<button ${act('set', 'dir:' + v)} aria-pressed="${ui.dir === v}">${text}</button>`;
    return `<main>${top('Гроші')}<div class="cell facts"><div><span>На рахунку</span><b>${M(S.cash)}</b></div></div>
      <div class="seg">${seg('out', 'Заплатити')}${seg('in', 'Отримати')}</div>
      <div class="stack"><label for="sum">Сума, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum || '')}"></div>${err()}
      <div class="push">${main('Записати', 'cashSave')}</div></main>`;
  };

  const simple = (title, text, btn) => `<main>${top(title)}<div class="cell result"><div style="font-size:20px;line-height:28px">${text}</div></div><div class="push">${btn}</div></main>`;
  const delta = (title, d, name) => simple(title, `Імідж: ${R.signed(S.image)} → ${R.signed(S.image + d)}`, main('Записати', 'delta', d + ':' + name));
  V.bonus = () => { const sum = R.bonus(S); return simple('Премія', sum ? `На рахунок прийде <b>${M(sum)}</b>: ${S.image} × ${M(500)}.` : 'Імідж 0 або нижчий, тому премії немає.', sum ? main(`Отримати ${M(sum)}`, 'bonus') : main('Готово', 'pass', 'Премія')); };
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
    const max = R.maxVotes(S), stop = cellLock(), noVote = cellLock('election');
    return `<main>${top('Рада директорів')}${stop ? why(stop + ' Залучати директорів і проводити вибори можна у свій хід, на цій клітинці.') : ''}
      <section class="cell">${band('Залучити директора', C.council, 'одного за хід')}
        ${free.map((id) => { const ok = R.canAttract(S, id).ok && !directorOwner(id) && !stop; return `<div class="row" style="min-height:64px"><span class="n">${E[id].name}<br><span class="muted">${reason(id)}</span></span>${ok ? `<button class="step" style="padding:0 12px" ${act('attract', id)}>Залучити</button>` : `<b>× ${E[id].power}</b>`}</div>`; }).join('') || '<div class="row">Усі директори вже твої</div>'}</section>
      ${inRoom() ? '' : '<p class="muted">Залучити можна лише директора, картка якого ще в колоді.</p>'}
      <section class="cell pad"><h2>Вибори генерального директора</h2>
        <p>${!S.directors.length ? 'Спершу потрібен хоча б один директор.' : `Твоїх директорів: ${S.directors.length}. Найбільше можна набрати ${max} ${voteWord(max)}, а треба ${R.VOTES}.${max < R.VOTES ? ' Перемогти з такими директорами неможливо.' : ''}`}</p>
        ${max >= R.VOTES && !noVote ? main('Провести вибори', 'go', 'election') : ''}</section>${stop ? '' : plain('Нічого не робити', 'pass', 'Рада директорів')}</main>`;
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
    const head = `${top('Гроші та борг')}<div class="cell facts"><div><span>На рахунку</span><b>${M(S.cash)}</b></div><div><span>Борг банку</span><b>${M(S.debt)}</b></div></div>`;
    if (S.cash < 0) {
      return `<main>${head}<div class="cell result bad"><strong>Не вистачає ${M(-S.cash)}</strong><div>Спершу запропонуй свої акції чи тендери іншим гравцям. Якщо ніхто не купує, бери в борг.</div></div>
        <p>Через борг фішка повертається на «Старт» внутрішнього кола, а імідж стає 0. Акції та продукт залишаються.</p>
        <div class="push stack">${plain('Продати щось гравцеві', 'go', 'trade')}${main(`Узяти в борг ${M(-S.cash)}`, 'take')}</div></main>`;
    }
    const max = Math.min(S.debt, S.cash);
    if (!S.debt) return `<main>${head}<p>Боргу немає. Узяти його можна, лише коли треба платити, а грошей на рахунку не вистачає. Тоді застосунок сам це запропонує.</p><div class="push">${main('Готово', 'home')}</div></main>`;
    if (!max) return `<main>${head}<p>Щоб погасити борг, потрібні гроші на рахунку.</p><div class="push">${main('Готово', 'home')}</div></main>`;
    return `<main>${head}<p>Погасити борг можна будь-коли. Поки він є, не можна вийти на зовнішнє коло й грати в казино.</p>
      <div class="stack"><label for="sum">Скільки повертаєш, €</label><input id="sum" data-f="sum" inputmode="numeric" autocomplete="off" value="${esc(ui.sum || '')}"></div>${err()}
      <div class="push stack">${main('Погасити цю суму', 'repay')}${plain(`Погасити ${max === S.debt ? 'все' : 'скільки можна'}: ${M(max)}`, 'repayAll', max)}</div></main>`;
  };

  V.trade = () => {
    ui.side = ui.side || 'sell'; ui.kind = ui.kind || 'shares';
    const sell = ui.side === 'sell', shares = ui.kind === 'shares';
    const seg = (a, cur, v, t) => `<button ${act(a, v)} aria-pressed="${cur === v}">${t}</button>`;
    const list = others(), partner = list.find((p) => p.num === ui.with) || (list.length === 1 ? list[0] : null), seller = sell ? S : partner;
    if (inRoom() && !list.length) return `<main>${top('Торгівля з гравцем')}<p>До гри ще ніхто не приєднався.</p><div class="push">${main('Показати код гри', 'swap', 'players')}</div></main>`;
    ui.with = partner ? partner.num : 0;
    const pool = inRoom() ? (!partner ? [] : shares ? Object.keys(E).filter((id) => seller.shares[id] > 0) : seller.tenders)
      : shares ? Object.keys(E).filter((id) => (sell ? S.shares[id] : Math.min(R.maxBuy(S, id), R.affordable(S, id))) > 0)
      : sell ? S.tenders : Object.keys(T).filter((id) => !S.tenders.includes(id));
    if (!pool.includes(ui.item)) ui.item = '';
    let deal = '', btn = '';
    if (ui.item) {
      let price;
      if (shares) {
        const max = sell ? S.shares[ui.item] : Math.min(inRoom() ? partner.shares[ui.item] : R.maxBuy(S, ui.item), R.affordable(S, ui.item));
        ui.n = Math.min(ui.n || 1, max);
        price = ui.n * E[ui.item].share;
        deal = !max ? '' : `<section class="cell pad"><h2>Кількість акцій</h2>${stepper('n', ui.n, 1, max, [10, 1])}<p>Ціна однієї: ${M(E[ui.item].share)}</p></section>`;
      } else price = R.tenderPrice(ui.item);
      if (!price || (!sell && price > S.cash)) deal = '<p class="err">На рахунку не вистачає грошей на цю покупку.</p>';
      else btn = main((inRoom() ? 'Запропонувати за ' : sell ? 'Продати за ' : 'Купити за ') + M(price), 'trade');
    }
    return `<main>${top('Торгівля з гравцем')}
      <div class="seg">${seg('side', ui.side, 'sell', 'Продаю')}${seg('side', ui.side, 'buy', 'Купую')}</div>
      <div class="seg">${seg('kind', ui.kind, 'shares', 'Акції')}${seg('kind', ui.kind, 'tender', 'Тендер')}</div>
      ${list.length ? `<div class="stack"><h2>З ким</h2><div class="two">${list.map((p) => `<button class="choice" ${act('with', p.num)} aria-pressed="${ui.with === p.num}"><b style="font-size:16px">${esc(p.name)}</b><span>на рахунку ${M(p.cash)}</span></button>`).join('')}</div></div>` : ''}
      ${pool.length ? `<div class="two">${pool.map((id) => `<button class="choice" ${act('item', id)} aria-pressed="${ui.item === id}"><b style="font-size:16px">${shares ? E[id].name : T[id].name}</b><span>${shares ? (inRoom() && !sell ? `має ${partner.shares[id]}` : `у тебе ${S.shares[id]}`) : M(R.tenderPrice(id))}</span></button>`).join('')}</div>`
        : `<p>${inRoom() && !partner ? 'Обери гравця.' : inRoom() && !sell ? `Гравець ${esc(partner.name)} не має що продати.` : shares ? 'У тебе немає акцій на продаж.' : sell ? 'У тебе немає тендерів на продаж.' : 'Усі тендери вже твої.'}</p>`}
      ${deal}<p class="muted">Ціна завжди та, за яку придбано. ${inRoom() ? 'Інший гравець побачить пропозицію у своєму телефоні.' : 'Інший гравець має записати те саме у своєму телефоні.'}</p>${err()}<div class="push">${btn}</div></main>`;
  };

  V.edit = () => {
    if (!ui.draft) ui.draft = { cash: S.cash, image: S.image, product: S.product, debt: S.debt, shares: Object.assign({}, S.shares), tenders: S.tenders.slice(), directors: S.directors.slice(), ring: S.ring };
    const d = ui.draft;
    ui.image = ui.image === undefined ? d.image : ui.image;
    const field = (key, name, value) => `<div class="inrow"><label for="f_${key}">${name}</label><input id="f_${key}" data-d="${key}" inputmode="numeric" autocomplete="off" value="${esc(value)}"></div>`;
    const toggles = (kind, dict) => `<div class="two">${Object.keys(dict).map((id) => `<button class="choice" style="min-height:48px" ${act('toggle', kind + ':' + id)} aria-pressed="${d[kind].includes(id)}"><span style="font-size:16px">${dict[id].name}</span></button>`).join('')}</div>`;
    return `<main>${top('Виправити вручну')}${inRoom() ? '<p>Лише для помилок. Інші гравці побачать, що саме змінюється, і мають погодитися.</p>' : ''}
      <section class="cell pad"><h2>Імідж</h2>${stepper('image', ui.image, -99, 99, [1])}</section>
      <section class="cell pad">${field('cash', 'Гроші, €', d.cash)}${field('product', 'Продукт, €', d.product)}${field('debt', 'Борг, €', d.debt)}</section>
      <section class="cell pad"><h2>Акції</h2>${Object.keys(E).map((id) => field('s_' + id, E[id].name, d.shares[id])).join('')}</section>
      <section class="stack"><h2>Тендери</h2>${toggles('tenders', T)}</section>
      <section class="stack"><h2>Директори</h2>${toggles('directors', E)}</section>
      <section class="stack"><h2>Коло</h2><div class="seg"><button ${act('ring', 'inner')} aria-pressed="${d.ring === 'inner'}">Внутрішнє</button><button ${act('ring', 'outer')} aria-pressed="${d.ring === 'outer'}">Зовнішнє</button></div></section>
      ${err()}${main(others().length ? 'Запропонувати виправлення' : 'Зберегти', 'saveEdit')}</main>`;
  };

  const FEED_PAGE = 60;
  let filter = { p: 0, kind: '' };
  const entry = (color, title, lines, small, off) => `<div class="entry ${off ? 'off' : ''}"><i style="background:${color}"></i><div>${small ? `<small>${small}</small>` : ''}<b>${esc(title)}</b>${lines.filter((l) => l !== 'Без змін').map((l) => `<span>${esc(l)}</span>`).join('')}</div></div>`;
  V.history = () => {
    const room = inRoom(), tools = `<div class="two"><button class="btn small" ${act('go', 'edit')}>Виправити</button><button class="btn small" ${act('go', 'new')}>Нова гра</button></div>
      <button class="btn small" ${act('undo')} ${canUndo() ? '' : 'disabled'}>${I_UNDO}Скасувати останню дію</button>`;
    if (!room || !ROOM) {
      return `<main><h1>Історія</h1>${tools}
        ${S.log.length ? `<div class="cell">${S.log.map((e) => entry(e.color, e.title, e.lines)).join('')}</div>` : '<p class="muted">Тут з’являтимуться всі зміни у твоїй картці.</p>'}</main>`;
    }
    const all = feed(), people = {};
    all.forEach((e) => { people[e.p] = e.who; });
    readPlayers(ROOM).forEach((p) => { people[p.num] = p.name; });
    if (!people[filter.p]) filter.p = 0;
    const list = all.filter((e) => (!filter.p || e.p === filter.p) && (!filter.kind || e.kind === filter.kind)), shown = list.slice(0, FEED_PAGE * (ui.pages || 1));
    const pick = (id, label, first, options, cur) => `<select data-flt="${id}" id="flt_${id}" aria-label="${label}"><option value="">${first}</option>${options.map(([v, name]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`;
    const time = (at) => new Date(at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' });
    let last = -1;
    const rows = shown.map((e) => {
      const head = e.n !== last ? `<div class="turnhead">${e.n ? 'Хід ' + e.n : 'До початку гри'}</div>` : '';
      last = e.n;
      return head + entry(PIECES[e.color].bg, e.title, e.lines, `${esc(e.who)} · ${time(e.at)}${e.off ? ' · скасовано' : ''}`, e.off);
    }).join('');
    return `<main><h1>Історія гри</h1>
      <div class="two">${pick('p', 'Гравець', 'Усі гравці', Object.entries(people), filter.p)}${pick('kind', 'Подія', 'Усі події', Object.entries(KINDS), filter.kind)}</div>
      ${rows ? `<div class="cell">${rows}</div>` : `<p class="muted">${all.length ? 'Таких подій ще не було.' : 'Тут з’являтимуться дії всіх гравців.'}</p>`}
      ${list.length > shown.length ? plain('Показати ще', 'more') : ''}
      <section class="stack push"><h2>Моя картка</h2>${tools}<p class="muted">Скасувати можна, доки хід не передано далі. В історії лишиться позначка «скасовано».</p></section></main>`;
  };

  V.players = () => {
    if (!inRoom()) return V.card();
    const list = others(), line = (a, b) => `<div style="display:flex;justify-content:space-between;gap:10px"><span>${a}</span><b style="text-align:right">${b}</b></div>`;
    const t = turn(), over = S.won || list.some((p) => p.won), code = showCode(S.net.room), link = linked ? 'Зв’язок є' : 'Немає зв’язку';
    const lamp = `<i class="lamp ${linked ? 'on' : ''}"></i>`;
    // До початку гри код має бути великий, а потім вкладка потрібна лише для статистики.
    const head = t && list.length
      ? `<div class="status">${lamp}<span>${link}</span><b>${code}</b><button class="sq" ${act('invite')} aria-label="Запросити гравця">${I_SHARE}</button></div>`
      : `<div class="cell pad" style="gap:4px;text-align:center"><h2>Код гри</h2><div style="font-size:38px;line-height:48px;font-weight:700;letter-spacing:1px;white-space:nowrap">${code}</div><p>${lamp} ${link}</p></div>
        ${list.length < 5 ? (list.length ? plain : main)('Запросити', 'invite') : ''}${startControl()}
        ${list.length ? '' : '<p>Надішли посилання або скажи код. З кодом на іншому телефоні обирають «За кодом».</p>'}`;
    const goes = (p) => t && !over && t.p === p.num;
    return `<main>${head}
      ${list.map((p) => `<div class="cell"><div class="band" style="background:${PIECES[p.color].bg};color:${PIECES[p.color].fg};text-transform:none;font-size:18px"><span>${p.num}. ${esc(p.name)}</span><small>${goes(p) ? 'ходить, ' : ''}${p.ring === 'outer' ? 'зовнішнє коло' : 'внутрішнє коло'}</small></div>
        <div style="padding:10px;display:flex;flex-direction:column;gap:4px">${line('Гроші', M(p.cash))}${line('Імідж', R.signed(p.image))}${line('Продукт', M(p.product))}${p.debt ? line('Борг', M(p.debt)) : ''}
        ${Object.keys(E).filter((id) => p.shares[id]).map((id) => line(E[id].name, p.shares[id] + ' ' + shareWord(p.shares[id]))).join('')}
        ${p.tenders.length ? line('Тендери', p.tenders.map((id) => T[id].name).join(', ')) : ''}${p.directors.length ? line('Директори', p.directors.map((id) => E[id].name).join(', ')) : ''}${goes(p) ? `<button class="link" ${act('skip')}>Не відповідає? Передати хід</button>` : ''}</div></div>`).join('')}
      <div class="push">${plain('Торгувати', 'go', 'trade')}</div></main>`;
  };

  function startControl() {
    const list = readPlayers(ROOM);
    if (turn() || list.length < 2) return '';
    ui.first = list.some((p) => p.num === ui.first) ? ui.first : list[0].num;
    return `<section class="cell pad"><h2>Хто ходить перший?</h2><p>За правилами це той, у кого на кубику випало найбільше. Далі ходять за номерами.</p>
      <div class="two">${list.map((p) => `<button class="choice" ${act('first', p.num)} aria-pressed="${ui.first === p.num}"><b style="font-size:16px">${p.num}. ${esc(p.name)}</b></button>`).join('')}</div>${main('Почати гру', 'startGame')}</section>`;
  }

  // Вікно з пропозицією, на яку треба відповісти, поверх будь-якого екрана.
  function modalHtml() {
    const list = openOffers(), inbox = list.find((o) => o.to === S.num), o = inbox || list.find((x) => x.from === S.num), open = openVotes();
    const ask = !inbox && open.find((v) => v.by !== S.num && v.ans[S.num] === undefined && others().some((p) => p.num === v.by)), wait = !o && open.find((v) => v.by === S.num);
    if (!o && !notice && !ask && !wait) return '';
    const box = (title, body) => `<div class="cell pad" role="dialog" aria-modal="true" aria-label="${title}"><h2 style="font-size:22px;line-height:28px">${title}</h2>${body}</div>`;
    const diff = (v) => `<div class="cell diff">${v.lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`;
    if (ask) {
      const by = esc(playerName(ask.by));
      if (ask.kind === 'edit') return box(`${by} просить виправити свою картку`, diff(ask) + '<p>Зміни запишуться, лише якщо ніхто не проти.</p>' + main('Погоджуюся', 'vote', ask.id + ':yes') + plain('Ні, так не було', 'vote', ask.id + ':no'));
      if (ask.p === S.num) return box('Ти ще граєш?', '<p>Зараз твій хід, але інші гравці думають, що тебе немає, і хочуть передати його далі.</p>' + main('Я тут', 'vote', ask.id + ':no'));
      const who = esc(playerName(ask.p));
      return box(`Передати хід далі?`, `<p>${by} пропонує пропустити хід, бо ${who} не відповідає.</p>` + main('Так, передати', 'vote', ask.id + ':yes') + plain(`Ні, ${who} ще грає`, 'vote', ask.id + ':no'));
    }
    if (wait) {
      const need = voters(wait), rows = need.map((n) => `<div>${dot(PIECES[others().find((p) => p.num === n).color].bg)}${esc(playerName(n))}: <b>${wait.ans[n] ? 'за' : 'чекаємо'}</b></div>`).join('');
      return box('Чекаємо на згоду', (wait.kind === 'edit' ? diff(wait) : `<p>Передати хід далі без гравця ${esc(playerName(wait.p))}.</p>`) + (rows ? `<div>${rows}</div>` : '')
        + `<p class="muted">${need.length ? 'Якщо хтось мовчить дві хвилини, вистачить згоди більшості.' : 'Якщо за хвилину гравець не відгукнеться, хід перейде далі.'}</p>` + plain('Скасувати', 'cancelVote', wait.id));
    }
    if (!o) {
      return box('Ти клієнт', `<p>Продукт продає ${esc(notice.who)}. З твого рахунку списано:</p><div class="sum" style="font-size:40px;line-height:46px">${M(notice.sum)}</div>
        <p>${S.cash < 0 ? `Не вистачає ${M(-S.cash)}. Продай щось гравцям або візьми борг.` : `На рахунку лишилося ${M(S.cash)}.`}</p>${main(S.cash < 0 ? 'Покрити нестачу' : 'Зрозуміло', 'noticed')}`);
    }
    const who = esc(playerName(inbox ? o.from : o.to));
    const what = `<div class="sum">${o.kind === 'shares' ? `${E[o.item].name}: ${o.n} ${shareWord(o.n)}` : `Тендер: ${T[o.item].name}`}</div><p>Ціна ${M(R.offerPrice(o))}</p>`;
    if (!inbox) return box(`Чекаємо на відповідь: ${who}`, what + plain('Скасувати пропозицію', 'answer', o.id + ':cancel'));
    const sells = R.offerSells(o, S.num), can = sells ? R.canGive(S, o) : S.cash >= R.offerPrice(o);
    return box(sells ? `${who} хоче купити в тебе` : `${who} продає тобі`, what + (can ? main(sells ? 'Продати' : 'Купити', 'answer', o.id + ':yes') : `<p class="err">${sells ? 'У тебе вже стільки немає.' : `На рахунку лише ${M(S.cash)}.`}</p>`) + plain('Відмовитися', 'answer', o.id + ':no'));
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
    undo: () => { if (!canUndo()) return; const { title: t, id } = S.log[0]; S = R.undo(S); if (inRoom() && id) S.net = Object.assign({}, S.net, { undone: (S.net.undone || []).concat(id).slice(-50) }); save(); ui = {}; render(); toast('Скасовано: ' + t); },
    color: (v) => { ui.color = v; render(); },
    how: (v) => { ui.how = v; ui.err = ''; ui.resume = false; render(); },
    payer: (v) => { ui.payer = Number(v); ui.err = ''; render(); },
    with: (v) => { ui.with = Number(v); ui.item = ''; render(); },
    set: (v) => { const i = v.indexOf(':'); ui[v.slice(0, i)] = v.slice(i + 1); ui.err = ''; render(); },
    first: (v) => { ui.first = Number(v); render(); },
    startGame: () => {
      const first = { n: 1, p: ui.first };
      wait(Sync.put(S.net.room, 'turn', first).then((ok) => {
        if (!ok) return Sync.reopen();
        ROOM = Object.assign({}, ROOM, { turn: first });
        swap('card');
      }));
    },
    endTurn: () => {
      const t = turn();
      if (!t || !myTurn()) return render();
      if (S.cash < 0) { toast('Спершу покрий нестачу грошей.'); return swap('debt'); }
      if (!acted()) play(R.pass(S, 'Хід без дії'), 'pass');
      // Спершу свіжа картка, тоді хід: наступний гравець має бачити все, що щойно змінилося.
      wait(Sync.put(S.net.room, 'players/p' + S.num, publicCard(S)).then((ok) => ok && passTurn(t)).then((ok) => {
        if (!ok) return Sync.reopen();
        swap('card'); toast('Хід передано. ' + (myTurn() ? 'Знову ходиш ти.' : 'Ходить ' + playerName(turn().p) + '.'));
      }));
    },
    more: () => { ui.pages = (ui.pages || 1) + 1; render(); },
    skip: () => {
      const t = turn(), same = t ? votes().filter((v) => v.kind === 'skip' && v.n === t.n) : [];
      if (!t || t.p === S.num) return render();
      if (same.some((v) => !verdict(v))) return renderModal();
      if (same.some((v) => v.end === 'no' && Date.now() - (seen[v.id] || 0) < 2 * MINUTE)) return toast('Щойно вже голосували. Спробуй за дві хвилини.');
      // Номер спроби в назві, тому двоє гравців не почнуть те саме голосування двічі.
      propose('skip' + t.n + 'x' + same.length, { kind: 'skip', by: S.num, p: t.p, n: t.n });
    },
    vote: (v) => {
      const [id, reply] = v.split(':');
      wait(putVote(id, 'ans/p' + S.num, reply === 'yes').then((ok) => { if (ok) { setVote(id, (x) => ({ ans: Object.assign({}, x.ans, { ['p' + S.num]: reply === 'yes' }) })); tally(); soft(); } }));
    },
    cancelVote: (id) => wait(putVote(id, 'end', 'cancel').then((ok) => {
      if (!ok) return;
      setVote(id, () => ({ end: 'cancel' }));
      if (S.net.fix && S.net.fix.id === id) { const net = Object.assign({}, S.net); delete net.fix; S = Object.assign({}, S, { net }); save(); }
      render();
    })),
    noticed: () => { notice = null; renderModal(); if (S.cash < 0) swap('debt'); },
    pass: (v) => play(R.pass(S, v), 'pass'),
    // Чужа фабрика: робити тут нічого, тож у спільній грі хід одразу переходить далі.
    skipCell: (v) => { play(R.pass(S, v), 'pass'); if (inRoom()) A.endTurn(); },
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
      wait(Sync.put(S.net.room, `offers/${id}/status`, reply).then((ok) => {
        if (!ok) { toast('На цю пропозицію вже є відповідь.'); return Sync.reopen(); }
        ROOM = Object.assign({}, ROOM, { offers: Object.assign({}, ROOM.offers, { [id]: Object.assign({}, ROOM.offers[id], { status: reply }) }) });
        settle(); render();
      })).then(() => { modalNow = ''; renderModal(); });
    },
    img: (v) => { S = R.addImage(S, Number(v), 'Імідж змінено вручну', C.image, 'img'); save(); render(); },
    delta: (v) => { const i = v.indexOf(':'); play(R.addImage(S, Number(v.slice(0, i)), v.slice(i + 1), v[0] === '-' ? C.pr : C.image), 'image'); },
    buy: (id) => play(R.buyShares(S, id, ui.n, taken(id)), 'ent'),
    produce: (id) => play(R.produce(S, id), 'ent'),
    sell: () => {
      if (!others().length) return play(R.sellProduct(S), 'client');
      if (!ui.payer) return fail('Обери, чий номер на картці.');
      // Номер пропозиції залежить від ходу, тому двічі за хід продукт не продасться.
      const id = 'pay' + String(turnN()).padStart(5, '0') + 'x' + S.num;
      wait(sendOffer({ from: S.num, to: ui.payer, kind: 'pay', sum: S.product }, id).then(() => { settle(); swap('move'); }));
    },
    winDeal: (i) => play(R.winDeal(S, R.DEALS[i].income), 'deal'),
    stay: (i) => play(R.winDeal(S, R.DECISIVE[i].income, true), 'deal'),
    dealFail: () => play(R.failDeal(S), 'deal'),
    decisiveFail: () => play(R.failDecisive(S), 'deal'),
    outer: (i) => play(R.goOuter(S, R.DECISIVE[i].income), 'deal'),
    build: (id) => { const next = R.build(S, id); play(next === S ? S : withIncome(next, id), 'tender'); },
    landIncome: (id) => play(withIncome(R.income(S, id), id), 'tender'),
    income: (id) => { if (!gotIncome(id)) done(withIncome(R.income(S, id), id), 'income'); },
    attract: (id) => play(R.attract(S, id), 'attract'),
    elect: () => { const r = {}; S.directors.forEach((id) => { r[id] = ui['r_' + id]; }); play(R.election(S, r), 'election', 'card'); },
    imageCard: (v) => play(R.imageCard(S, Number(v)), 'image'),
    chanceCard: (v) => play(R.chanceCard(S, Number(v)), 'chance'),
    bonus: () => play(R.addCash(S, R.bonus(S), 'Премія', '#F07F4F'), 'bonus'),
    casino: () => {
      const n = readSum(ui.sum);
      if (!(n > 0)) return fail('Впиши ставку цифрами.');
      if (n > S.cash) return fail(`На рахунку лише ${M(S.cash)}.`);
      play(R.casino(S, n, (ui.d % 2 ? 'odd' : 'even') === ui.bet), 'casino');
    },
    cashSave: () => { const n = readSum(ui.sum); if (!(n > 0)) return fail('Впиши суму цифрами.'); done(R.addCash(S, ui.dir === 'in' ? n : -n, ui.dir === 'in' ? 'Отримано гроші' : 'Заплачено')); },
    take: () => done(R.takeDebt(S)),
    repay: () => {
      const n = readSum(ui.sum);
      if (!(n > 0)) return fail('Впиши суму цифрами.');
      if (n > S.debt) return fail(`Це більше за твій борг: ${M(S.debt)}.`);
      if (n > S.cash) return fail(`На рахунку лише ${M(S.cash)}.`);
      done(R.repay(S, n));
    },
    repayAll: (v) => done(R.repay(S, Number(v))),
    trade: () => (inRoom() ? wait(sendOffer({ from: S.num, to: ui.with, side: ui.side, kind: ui.kind, item: ui.item, n: ui.kind === 'shares' ? ui.n : 1 })
      ) : done(ui.kind === 'shares' ? R.tradeShares(S, ui.item, ui.n, ui.side === 'sell') : R.tradeTender(S, ui.item, ui.side === 'sell'))),
    saveEdit: () => {
      const d = ui.draft, cash = /^-/.test(d.cash) ? -readSum(String(d.cash).slice(1)) : readSum(d.cash), product = readSum(d.product), debt = readSum(d.debt), shares = {};
      if (Number.isNaN(cash) || Number.isNaN(product) || Number.isNaN(debt)) return fail('Гроші, продукт і борг треба вписати цифрами.');
      for (const id in E) { shares[id] = readSum(d.shares[id]); if (!(shares[id] <= 100)) return fail(`${E[id].name}: акцій може бути від 0 до 100.`); }
      const patch = { cash, image: ui.image, product, debt, shares, tenders: d.tenders, directors: d.directors, ring: d.ring }, next = R.edit(S, patch);
      if (next === S || !others().length) return done(next);
      const id = 'edit' + newId();
      S = Object.assign({}, S, { net: Object.assign({}, S.net, { fix: { id, patch: JSON.parse(JSON.stringify(patch)), base: fixBase(S) } }) });
      save();
      propose(id, { kind: 'edit', by: S.num, p: S.num, n: turnN(), l: next.log[0].lines }).then(() => { if (votes().some((v) => v.id === id)) swap('history'); });
    }
  };
  function setVote(id, change) {
    const all = (ROOM && ROOM.votes) || {};
    ROOM = Object.assign({}, ROOM, { votes: Object.assign({}, all, { [id]: Object.assign({}, all[id], change(all[id] || {})) }) });
  }
  const propose = (id, v) => wait(putVote(id, '', Object.assign({ at: SERVER_TIME }, v)).then((ok) => {
    if (!ok) return toast('Не вдалося почати голосування. Спробуй ще раз.');
    setVote(id, (x) => Object.assign({}, v, { at: Date.now() }, x));
    tally(); render();
  }));

  function fail(text) { ui.err = text; render(); const e = document.querySelector('.err[role]'); if (e) e.scrollIntoView({ block: 'center' }); }
  // Записує зміну й показує екран to.
  function done(next, to) {
    const changed = next !== S;
    if (changed && next.log.length) next.log[0].turn = turnN();
    S = next; save();
    swap(to || 'card');
    if (changed && S.log.length) toast('Записано: ' + (S.log[0].lines[0] === 'Без змін' ? S.log[0].title : S.log[0].lines[0]), true);
  }
  // Дія на клітинці: у спільній грі одна за хід.
  function play(next, kind, to) {
    if (next === S) return render();
    if (inRoom()) next.act = { n: turnN(), k: kind };
    done(next, to || (inRoom() ? 'move' : 'card'));
  }
  // Поки чекаємо на базу, повторні натискання не рахуються.
  function wait(promise) {
    busy = true;
    return promise.catch(() => toast('Немає зв’язку. Спробуй ще раз.')).then(() => { busy = false; });
  }

  // Які дії коли дозволені. Без кімнати обмежень немає.
  const NEED = { income: incomeLock, saveEdit: () => '', elect: () => cellLock('election') };
  ['pass', 'skipCell', 'delta', 'buy', 'produce', 'sell', 'winDeal', 'stay', 'dealFail', 'decisiveFail', 'outer', 'build', 'landIncome', 'attract', 'imageCard', 'chanceCard', 'bonus', 'casino']
    .forEach((a) => { NEED[a] = () => cellLock(); });
  const VIEW_LOCK = { election: NEED.elect, cash: () => (inRoom() ? 'no' : '') };
  ['deal', 'decisive', 'tender', 'image', 'chance', 'bonus', 'casino', 'pr', 'plus', 'startcell'].forEach((v) => { VIEW_LOCK[v] = () => cellLock(); });
  function run(a, v) {
    if (busy) return;
    const stop = NEED[a] ? NEED[a]() || (inRoom() && !linked ? 'Немає зв’язку. Дочекайся, поки він з’явиться.' : '') : '';
    if (stop) { render(); return toast(stop); }
    A[a](v);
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
    box.innerHTML = `<div><span>${esc(text)}</span>${undo && canUndo() ? `<button ${act('undo')}>Скасувати</button>` : ''}</div>`;
    toastTimer = setTimeout(() => { box.innerHTML = ''; }, 5000);
  }

  function render(fresh) {
    let [name, arg] = location.hash.slice(1).split('/');
    if (!S) name = 'new'; else if (!Object.prototype.hasOwnProperty.call(V, name)) name = 'card';
    // Запрошення в гру, де цей телефон уже є: просто показуємо гравців.
    if (name === 'new' && inRoom() && readCode(arg) === S.net.room) { name = 'players'; window.history.replaceState(null, '', '#players'); }
    if (S && VIEW_LOCK[name] && VIEW_LOCK[name]()) { name = 'move'; window.history.replaceState(null, '', '#' + name); }
    const app = document.getElementById('app'), f = document.activeElement;
    const key = !fresh && f && f.dataset ? (f.id ? '#' + f.id : f.dataset.a ? `[data-a="${f.dataset.a}"]${f.dataset.v ? `[data-v="${f.dataset.v}"]` : ''}` : '') : '';
    const tab = (to, text, cls) => `<button ${act('swap', to)} ${cls ? `class="${cls}"` : ''} ${name === to ? 'aria-current="page"' : ''}>${text}</button>`;
    app.innerHTML = V[name](arg) + (['card', 'move', 'history', 'players'].includes(name) ? `<nav>${tab('card', 'Картка')}${inRoom() && !myTurn() ? tab('move', 'Дії') : tab('move', 'Мій хід', 'go')}${inRoom() ? tab('players', 'Гравці') : ''}${tab('history', 'Історія')}</nav>` : '');
    renderModal();
    if (fresh) window.scrollTo(0, 0);
    else if (key) { const el = app.querySelector(key); if (el) el.focus({ preventScroll: true }); }
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (el && !el.disabled) { if (el.dataset.a !== 'undo') document.getElementById('toast').innerHTML = ''; run(el.dataset.a, el.dataset.v); }
  });
  // Поля вводу лише запам'ятовують текст, екран не перемальовується і клавіатура не ховається.
  document.addEventListener('input', (ev) => {
    const d = ev.target.dataset;
    if (d.f) ui[d.f] = ev.target.value;
    else if (d.d && d.d.startsWith('s_')) ui.draft.shares[d.d.slice(2)] = ev.target.value;
    else if (d.d) ui.draft[d.d] = ev.target.value;
  });
  document.addEventListener('change', (ev) => {
    const key = ev.target.dataset.flt;
    if (!key) return;
    filter[key] = key === 'p' ? Number(ev.target.value) : ev.target.value;
    ui.pages = 1; ev.target.blur(); render();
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
  if (oldMoney) { save(); toast('З’явився рахунок гравця: ' + M(R.START_CASH) + '. Якщо в тебе інша сума, впиши її через «Історія» → «Виправити».'); }
  if (oldRoom) { save(); toast('Коди гри стали довшими. Картка збереглася, а спільну гру треба створити заново.'); }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // Нова версія застосунку вмикається сама. Гра при цьому не губиться.
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
