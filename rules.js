// Правила гри та всі розрахунки. Тут немає нічого про вигляд екранів.
// Кожна дія бере стан гри й повертає новий, старий не змінюється.
window.Rules = (function () {
  'use strict';

  // Значення з ігрового поля. power – сила голосу директора, status – потрібний імідж.
  const ENTERPRISES = {
    tour:  { name: 'Туристична компанія', share: 300, product: 50,  power: 3, status: 5 },
    build: { name: 'Будівельна фірма',    share: 100, product: 100, power: 1, status: 2 },
    pub:   { name: 'Видавництво',         share: 400, product: 150, power: 5, status: 6 },
    air:   { name: 'Авіакомпанія',        share: 300, product: 100, power: 2, status: 4 },
    auto:  { name: 'Автозавод',           share: 400, product: 200, power: 5, status: 6 },
    tv:    { name: 'ТВ-канал',            share: 400, product: 150, power: 2, status: 4 }
  };

  const COUNTRIES = {
    japan:   { name: 'Японія',  tender: 7, income: 3000 },
    china:   { name: 'Китай',   tender: 8, income: 3000 },
    ukraine: { name: 'Україна', tender: 6, income: 2000 },
    usa:     { name: 'США',     tender: 7, income: 2000 },
    france:  { name: 'Франція', tender: 7, income: 2000 },
    canada:  { name: 'Канада',  tender: 6, income: 1000 }
  };

  const DEALS = [
    { income: 2000, need: 6 },
    { income: 3000, need: 7 },
    { income: 2000, need: 8 }
  ];
  const DECISIVE = [
    { income: 2000,  need: 2,  to: 'праворуч, біля Франції' },
    { income: 6000,  need: 6,  to: 'внизу, біля США' },
    { income: 10000, need: 10, to: 'вгорі, біля Канади' }
  ];

  // Картки «Імідж» з комплекту: назва, ціна, зміна іміджу.
  const IMAGE_CARDS = [
    ['Відвідайте бізнес-тренінг', 500, 3], ['Відвідайте корпоративну вечірку', 1000, 2],
    ['Відкрийте свій магазин', 3000, 3], ['Вирушайте у відрядження', 200, 1],
    ['Зробіть нову зачіску', 300, 1], ['Купіть автомобіль', 2000, 1], ['Купіть ноутбук', 500, 1],
    ['Найміть особистого водія', 100, 1], ['Найміть помічника', 200, 2], ['Найміть секретарку', 1000, 1],
    ['Оновіть свій гардероб', 2000, 2], ['Орендуйте офіс', 3000, 3], ['Організуйте виставку', 2000, 3],
    ['Побудуйте собі дім', 5000, 5], ['Створіть свої рекламні банери', 2000, 3]
  ].map(([name, price, image]) => ({ name, price, image }));

  // Картки «Випадок» з комплекту: назва, зміна грошей.
  const CHANCE_CARDS = [
    ['Позичте гроші товаришу', -5000], ['У вас весілля', -6000], ['Ремонт автомобіля', -4000],
    ['Купіть подарунок другу на день народження', -1000], ['Вас відправили на підвищення кваліфікації', -1000],
    ['Вам повернули борги', 5000], ['Вас затопили сусіди', -2000], ['Повечеряли в ресторані', -500],
    ['Послуги стоматолога', -400], ['Ви купили нові меблі', -2000], ['Сплатити за навчання', -5000],
    ['На ювілей батьків купили подарунок', -3000], ['Ви отримали спадок', 6000], ['Ви купили яхту', -5000],
    ['Ви потрапили до лікарні', -2000], ['Ви купили продукти', -1000], ['Друзі запросили вас у казино', -1000],
    ['Ви продали свій телефон', 1000], ['Терміново треба їхати до родичів', -2000], ['Вас обдурили шахраї', -1000],
    ['У вас з’явився хрещеник', -300], ['Ремонт квартири', -3000], ['Сплатити кредит за авто', -4000],
    ['За гарну роботу отримайте премію', 1000], ['У вас народився малюк', -3000]
  ].map(([name, sum]) => ({ name, sum })).sort((a, b) => a.name.localeCompare(b.name, 'uk'));

  const START_CASH = 10000;
  const ALL_SHARES = 100;
  const CONTROL = 51;       // акцій, щоб залучити директора
  const VOTES = 51;         // голосів, щоб виграти вибори
  const LOG_LIMIT = 300;

  const COLORS = {
    ent: '#45B9CF', tender: '#7ED072', client: '#7FA9E8', image: '#DE8BCB', chance: '#7ED072',
    council: '#F7B24A', pr: '#AEB3B9', deal: '#FBE364', cash: '#8FD6B4', debt: '#F07F4F', edit: '#FFFFFF'
  };

  const num = (n) => String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, '\u00A0');
  const signed = (n) => (n < 0 ? '−' : '') + num(n);
  const money = (n) => signed(n) + '\u00A0€';

  function newGame(player) {
    return {
      v: 1, started: true, won: false,
      name: player.name, num: player.num, color: player.color,
      ring: 'inner', cash: START_CASH, image: 0, product: 0, debt: 0,
      shares: { tour: 0, build: 0, pub: 0, air: 0, auto: 0, tv: 0 },
      tenders: [], directors: [], log: []
    };
  }

  const strip = (s) => { const c = Object.assign({}, s); delete c.log; delete c.net; return JSON.parse(JSON.stringify(c)); };

  // Опис різниці між двома станами, наприклад «Імідж: 4 → 2».
  function describe(a, b) {
    const out = [];
    if (a.cash !== b.cash) out.push('Гроші: ' + money(a.cash) + ' → ' + money(b.cash));
    if (a.image !== b.image) out.push('Імідж: ' + signed(a.image) + ' → ' + signed(b.image));
    if (a.product !== b.product) out.push('Продукт: ' + money(a.product) + ' → ' + money(b.product));
    for (const id in ENTERPRISES) {
      if (a.shares[id] !== b.shares[id]) out.push(ENTERPRISES[id].name + ', акції: ' + a.shares[id] + ' → ' + b.shares[id]);
    }
    if (a.debt !== b.debt) out.push('Борг: ' + money(a.debt) + ' → ' + money(b.debt));
    const list = (from, to, dict, plus, minus) => {
      to.filter((x) => !from.includes(x)).forEach((x) => out.push(plus + dict[x].name));
      from.filter((x) => !to.includes(x)).forEach((x) => out.push(minus + dict[x].name));
    };
    list(a.tenders, b.tenders, COUNTRIES, 'Новий тендер: ', 'Більше немає тендера: ');
    list(a.directors, b.directors, ENTERPRISES, 'Новий директор: ', 'Пішов директор: ');
    if (a.ring !== b.ring) out.push(b.ring === 'outer' ? 'Вихід на зовнішнє коло' : 'Повернення на внутрішнє коло');
    if (!a.won && b.won) out.push('Перемога!');
    return out;
  }

  // Записує зміну в історію. merge – однакові ручні зміни підряд стають одним записом.
  // lock – зміну не можна скасувати, бо вона вже змінила картку іншого гравця.
  function commit(prev, patch, title, color, merge, lock) {
    const next = Object.assign(strip(prev), patch);
    if (prev.net) next.net = prev.net;
    if (!describe(prev, next).length) return prev;
    let base = strip(prev), rest = prev.log;
    if (merge && rest.length && rest[0].merge === merge) { base = rest[0].prev; rest = rest.slice(1); }
    const lines = describe(base, next);
    next.log = lines.length
      ? [{ title, color, lines, prev: base, merge: merge || '', lock: !!lock }].concat(rest).slice(0, LOG_LIMIT)
      : rest;
    return next;
  }

  function undo(s) {
    if (!s.log.length || s.log[0].lock) return s;
    const back = Object.assign({}, s.log[0].prev, { log: s.log.slice(1) });
    if (s.net) back.net = s.net;
    return back;
  }

  const withShares = (s, id, count) => Object.assign({}, s.shares, { [id]: count });
  const isCount = (n) => Number.isInteger(n) && n > 0;

  // Клітинка, яка нічого не змінила. Запис потрібен, щоб хід можна було скасувати.
  const pass = (s, title) => Object.assign(strip(s), s.net ? { net: s.net } : {},
    { log: [{ title, color: COLORS.edit, lines: ['Без змін'], prev: strip(s), merge: '', lock: false }].concat(s.log).slice(0, LOG_LIMIT) });

  // --- Гроші ---
  // Обов'язкова оплата може завести рахунок у мінус. Мінус покривають продажем акцій або боргом.
  const addCash = (s, sum, title, color, lock) => commit(s, { cash: s.cash + sum }, title, color || COLORS.cash, '', lock);
  const casino = (s, stake, win) => (!isCount(stake) || stake > s.cash || s.debt ? s
    : addCash(s, win ? stake : -stake, win ? 'Казино: виграш' : 'Казино: програш', COLORS.client));
  function chanceCard(s, index) {
    const c = CHANCE_CARDS[index];
    return c ? addCash(s, c.sum, 'Випадок: ' + c.name, COLORS.chance) : s;
  }

  // --- Прості зміни ---
  const addImage = (s, d, title, color, merge) => commit(s, { image: s.image + d }, title, color || COLORS.image, merge);
  const bonus = (s) => (s.image > 0 ? s.image * 500 : 0);

  // --- Підприємства ---
  // taken – скільки акцій уже в інших гравців (відомо лише у спільній грі).
  const maxBuy = (s, id, taken) => Math.max(0, ALL_SHARES - s.shares[id] - (taken || 0));
  const affordable = (s, id) => Math.max(0, Math.floor(s.cash / ENTERPRISES[id].share));
  function buyShares(s, id, n, taken) {
    const cost = n * ENTERPRISES[id].share;
    if (!isCount(n) || n > maxBuy(s, id, taken) || cost > s.cash) return s;
    return commit(s, { cash: s.cash - cost, shares: withShares(s, id, s.shares[id] + n) }, ENTERPRISES[id].name + ': куплено акції', COLORS.ent);
  }
  const output = (s, id) => s.shares[id] * ENTERPRISES[id].product;
  const produce = (s, id) => commit(s, { product: s.product + output(s, id) }, ENTERPRISES[id].name + ': вироблено продукт', COLORS.ent);
  const sellProduct = (s) => commit(s, { product: 0, cash: s.cash + s.product }, 'Продукт продано клієнту', COLORS.client);

  // --- Угоди: імідж додається до кубиків, досить дорівнювати важливості ---
  function dealCheck(s, deal, dice) {
    const total = dice + s.image;
    return { total, win: total >= deal.need };
  }
  const winDeal = (s, income, decisive) => addCash(s, income, decisive ? 'Вирішальна угода: дохід' : 'Угода відбулася', COLORS.deal);
  const failDeal = (s) => commit(s, { image: s.image - 1 }, 'Угоду провалено', COLORS.deal);
  const failDecisive = (s) => commit(s, { image: s.image - 3 }, 'Вирішальну угоду провалено', COLORS.deal);
  // Вихід можливий лише без боргу, тому борг гаситься одразу.
  const canGoOuter = (s, income) => s.cash + income >= s.debt;
  const goOuter = (s, income) => (!canGoOuter(s, income) ? s
    : commit(s, { ring: 'outer', image: 0, debt: 0, cash: s.cash + income - s.debt }, 'Вирішальна угода відбулася', COLORS.deal));

  // --- Тендери: лише кубики, має випасти більше за значення тендера ---
  const tenderWin = (id, dice) => dice > COUNTRIES[id].tender;
  const tenderPrice = (id) => COUNTRIES[id].tender * 1000;
  function build(s, id) {
    if (s.tenders.includes(id) || tenderPrice(id) > s.cash) return s;
    return commit(s, { cash: s.cash - tenderPrice(id), tenders: s.tenders.concat(id) }, COUNTRIES[id].name + ': збудовано фабрику', COLORS.tender);
  }
  const income = (s, id) => (s.tenders.includes(id) ? addCash(s, COUNTRIES[id].income, COUNTRIES[id].name + ': дохід із тендера', COLORS.tender) : s);

  // --- Рада директорів ---
  function canAttract(s, id) {
    const e = ENTERPRISES[id];
    return {
      own: s.directors.includes(id),
      needShares: Math.max(0, CONTROL - s.shares[id]),
      needImage: Math.max(0, e.status - s.image),
      ok: !s.directors.includes(id) && s.shares[id] >= CONTROL && s.image >= e.status
    };
  }
  function attract(s, id) {
    if (!canAttract(s, id).ok) return s;
    return commit(s, { directors: s.directors.concat(id) }, 'Залучено директора', COLORS.council);
  }
  const maxVotes = (s) => s.directors.reduce((t, id) => t + 6 * ENTERPRISES[id].power, 0);
  const votes = (s, rolls) => s.directors.reduce((t, id) => t + (rolls[id] || 0) * ENTERPRISES[id].power, 0);
  function election(s, rolls) {
    if (!s.directors.length || s.directors.some((id) => !(rolls[id] >= 1 && rolls[id] <= 6))) return s;
    if (votes(s, rolls) >= VOTES) return commit(s, { won: true }, 'Вибори виграно', COLORS.council);
    const shares = Object.assign({}, s.shares);
    s.directors.forEach((id) => { shares[id] = Math.max(0, shares[id] - 25); });
    return commit(s, { shares, directors: [], image: s.image - 3 }, 'Вибори провалено', COLORS.council);
  }

  // --- Борг ---
  // Борг беруть, лише коли треба платити, а грошей нема, і рівно на нестачу. Фішка йде на «Старт», імідж 0.
  function takeDebt(s) {
    if (s.cash >= 0) return s;
    return commit(s, { debt: s.debt - s.cash, cash: 0, ring: 'inner', image: 0 }, 'Узято борг', COLORS.debt);
  }
  function repay(s, sum) {
    if (!isCount(sum) || sum > s.debt || sum > s.cash) return s;
    return commit(s, { debt: s.debt - sum, cash: s.cash - sum }, 'Погашено борг', COLORS.debt);
  }

  // Картка «Імідж»: на внутрішньому колі те, чого не вистачає, іде в борг, і імідж від цього не згорає.
  const imageDebt = (s, index) => Math.max(0, IMAGE_CARDS[index].price - Math.max(0, s.cash));
  function imageCard(s, index) {
    const c = IMAGE_CARDS[index];
    if (!c || (imageDebt(s, index) && s.ring !== 'inner')) return s;
    const debt = imageDebt(s, index);
    return commit(s, { image: s.image + c.image, debt: s.debt + debt, cash: s.cash - (c.price - debt) }, 'Картка «Імідж»: ' + c.name, COLORS.image);
  }

  // --- Торгівля з гравцями за ціною придбання ---
  function tradeShares(s, id, n, selling) {
    const price = n * ENTERPRISES[id].share;
    if (!isCount(n) || n > (selling ? s.shares[id] : maxBuy(s, id)) || (!selling && price > s.cash)) return s;
    return commit(s, { cash: s.cash + (selling ? price : -price), shares: withShares(s, id, s.shares[id] + (selling ? -n : n)) },
      selling ? 'Акції продано гравцеві' : 'Акції куплено в гравця', COLORS.ent);
  }
  function tradeTender(s, id, selling) {
    const price = tenderPrice(id);
    if (s.tenders.includes(id) !== selling || (!selling && price > s.cash)) return s;
    return commit(s, { cash: s.cash + (selling ? price : -price), tenders: selling ? s.tenders.filter((x) => x !== id) : s.tenders.concat(id) },
      selling ? 'Тендер продано гравцеві' : 'Тендер куплено в гравця', COLORS.tender);
  }

  // --- Спільна гра ---
  // Пропозиція: { from, to, side: 'sell'|'buy' (з боку того, хто пропонує), kind: 'shares'|'tender', item, n }
  const offerSells = (o, me) => (o.from === me) === (o.side === 'sell');
  const offerPrice = (o) => (o.kind === 'shares' ? o.n * ENTERPRISES[o.item].share : tenderPrice(o.item));
  const canGive = (card, o) => (o.kind === 'shares' ? card.shares[o.item] >= o.n : card.tenders.includes(o.item));
  function applyOffer(s, o, partner) {
    const sells = offerSells(o, s.num), word = sells ? 'Продано гравцеві ' : 'Куплено в гравця ';
    const cash = s.cash + (sells ? offerPrice(o) : -offerPrice(o));
    if (o.kind === 'shares') {
      const count = Math.max(0, Math.min(ALL_SHARES, s.shares[o.item] + (sells ? -o.n : o.n)));
      return commit(s, { cash, shares: withShares(s, o.item, count) }, word + partner, COLORS.ent, '', true);
    }
    const rest = s.tenders.filter((x) => x !== o.item);
    return commit(s, { cash, tenders: sells ? rest : rest.concat(o.item) }, word + partner, COLORS.tender, '', true);
  }
  // Продаж продукту: { from: продавець, to: клієнт, kind: 'pay', sum }. Клієнт не може відмовитися.
  function applyPay(s, o, partner) {
    return o.from === s.num
      ? commit(s, { product: 0, cash: s.cash + o.sum }, 'Продукт продано. Клієнт: ' + partner, COLORS.client, '', true)
      : addCash(s, -o.sum, 'Оплата клієнта. Продавець: ' + partner, COLORS.client, true);
  }

  const edit = (s, patch, lock) => commit(s, patch, 'Виправлено вручну', COLORS.edit, '', lock);

  return {
    ENTERPRISES, COUNTRIES, DEALS, DECISIVE, IMAGE_CARDS, CHANCE_CARDS, START_CASH, ALL_SHARES, CONTROL, VOTES, COLORS,
    num, signed, money, newGame, undo, pass, addCash, casino, chanceCard, addImage, bonus,
    maxBuy, affordable, buyShares, output, produce, sellProduct,
    dealCheck, winDeal, failDeal, failDecisive, canGoOuter, goOuter, tenderWin, tenderPrice, build, income,
    canAttract, attract, maxVotes, votes, election, takeDebt, repay, imageDebt, imageCard, tradeShares, tradeTender, edit,
    offerSells, offerPrice, canGive, applyOffer, applyPay
  };
})();
