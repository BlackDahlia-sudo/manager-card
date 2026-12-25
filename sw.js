// Дає застосунку працювати без інтернету.
// Файли беруться з пам'яті телефона, а свіжі версії тихо довантажуються на наступний запуск.
const CACHE = 'manager-card-3';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'sync.js', 'rules.js', 'app.js', 'manifest.webmanifest'];
// Без іконок застосунок теж має працювати.
const ICONS = ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
// Та сама адреса, що й у index.html.
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Fira+Sans:wght@400;500;700&family=Fira+Sans+Condensed:wght@600;700&display=swap';

// Шрифти необов'язкові: якщо не завантажились, буде системний шрифт.
async function saveFonts(cache) {
  const r = await fetch(FONT_CSS);
  if (!r.ok) return;
  await cache.put(FONT_CSS, r.clone());
  const css = await r.text();
  const urls = [...css.matchAll(/\/\* (cyrillic|latin) \*\/[^}]*?url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[2]);
  await cache.addAll([...new Set(urls)]);
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))).then(() => Promise.all([
      saveFonts(c).catch(() => {}), c.addAll(ICONS).catch(() => {})
    ])))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('manager-card-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const own = url.origin === location.origin;
  if (e.request.method !== 'GET' || (!own && !FONTS.includes(url.origin))) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const saved = await cache.match(e.request, { ignoreSearch: own, ignoreVary: true });
    const fresh = fetch(e.request, own ? { cache: 'no-cache' } : {}).then((r) => {
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    });
    if (!saved) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return saved;
  }));
});
