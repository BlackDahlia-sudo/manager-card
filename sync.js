// Зв'язок між телефонами через Firebase Realtime Database (звичайні HTTP-запити, без бібліотек).
// Тут лише доставка даних. Що вони означають, вирішує app.js.
window.Sync = (function () {
  'use strict';
  const base = String(window.SYNC_URL || '').trim().replace(/\/+$/, '');
  const url = (code, path) => `${base}/rooms/${code}${path ? '/' + path : ''}.json`;

  // Повертає { ok, data }. ok = false, якщо правила бази відхилили запис. Без зв'язку кидає помилку.
  async function send(method, code, path, value) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(url(code, path), {
        method, cache: 'no-store', signal: stop.signal,
        body: value === undefined ? undefined : JSON.stringify(value)
      });
      if (r.status === 401 || r.status === 403) return { ok: false, data: null };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { ok: true, data: await r.json() };
    } finally { clearTimeout(timer); }
  }

  function setAt(root, path, data, merge) {
    const keys = path.split('/').filter(Boolean);
    if (!keys.length) return merge ? Object.assign({}, root, data) : data;
    const top = Object.assign({}, root);
    let node = top;
    keys.slice(0, -1).forEach((k) => { node[k] = Object.assign({}, node[k]); node = node[k]; });
    const last = keys[keys.length - 1];
    if (merge) node[last] = Object.assign({}, node[last], data);
    else if (data === null) delete node[last];
    else node[last] = data;
    return top;
  }

  let stream = null, retry = 0, current = null;

  function close() {
    clearTimeout(retry);
    if (stream) stream.close();
    stream = null; current = null;
  }

  // onRoom(room) – після кожної зміни; onLink(true|false) – чи є зв'язок.
  function open(code, onRoom, onLink) {
    close();
    current = [code, onRoom, onLink];
    let room = null;
    const es = stream = new EventSource(url(code));
    const take = (merge) => (ev) => {
      if (es !== stream) return;
      const m = JSON.parse(ev.data);
      room = setAt(room, m.path, m.data, merge);
      onLink(true); onRoom(room);
    };
    es.addEventListener('put', take(false));
    es.addEventListener('patch', take(true));
    es.addEventListener('error', () => {
      if (es !== stream) return;
      onLink(false);
      if (es.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(reopen, 4000); }
    });
  }
  function reopen() { if (current) open(...current); }

  return {
    on: /^https?:\/\//.test(base),
    get: (code) => send('GET', code, '').then((r) => r.data),
    put: (code, path, value) => send('PUT', code, path, value).then((r) => r.ok),
    remove: (code, path) => send('DELETE', code, path).then((r) => r.ok),
    open, close, reopen
  };
})();
