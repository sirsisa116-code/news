// 画面を構成するファイルだけを端末に保存する。記事と一覧の保存は app.js が行う。
// VERSION はビルド時に、ファイル内容から計算した値に置き換わる。
const VERSION = '__VERSION__';
const PREFIX = 'market-news-shell-';
const CACHE = PREFIX + VERSION;
const SHELL = [
  './', 'style.css', 'app.js', 'parse.js', 'topics.js', 'schedule.js', 'theme.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 配信側に残った古いファイルを掴まないよう、版ごとに別のURLで取りに行く
    await Promise.all(SHELL.map(async (u) => {
      const res = await fetch(`${u}?v=${VERSION}`, { cache: 'reload' });
      if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`);
      await cache.put(u, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path = request.url.slice(self.registration.scope.length).split(/[?#]/)[0];
  const isPage = request.mode === 'navigate' && (path === '' || path === 'index.html');
  if (!isPage && !SHELL.includes(path)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(isPage ? './' : path)) ?? fetch(request);
  })());
});
