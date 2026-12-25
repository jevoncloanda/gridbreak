const PREFIX = 'gridbreak-shell-';
const CACHE = PREFIX + 'v2';
const INDEX = './index.html';
const SHELL = ['./', INDEX, './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })));
    // Seed Vite's current entry points so the shell can boot offline after the first visit.
    const html = await (await cache.match(INDEX)).text();
    const entries = Array.from(html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css))"/g), match => match[1]);
    await cache.addAll(entries);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

function inScope(url) {
  return url.origin === self.location.origin && url.href.startsWith(self.registration.scope);
}

self.addEventListener('message', event => {
  // The first page may finish loading sprites before it is controlled. Seed any
  // missing pack assets once the production client becomes ready.
  if (event.data?.type !== 'cache-sprites' || !Array.isArray(event.data.paths)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const pack = new URL('./assets/pack/', self.registration.scope).href;
    const paths = event.data.paths.filter(path => typeof path === 'string' && path.startsWith('./assets/pack/'));
    await Promise.all(paths.map(async path => {
      const url = new URL(path, self.registration.scope);
      if (inScope(url) && url.href.startsWith(pack) && !url.search && !await cache.match(url.href)) {
        await cache.add(url.href);
      }
    }));
  })().catch(() => undefined));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !inScope(url)) return;
  for (const key of url.searchParams.keys()) if (key.startsWith('test')) return;
  const cache = caches.open(CACHE);
  const scopePath = new URL('./', self.registration.scope).pathname;
  const indexPath = new URL(INDEX, self.registration.scope).pathname;
  const navigation = request.mode === 'navigate' || url.pathname === scopePath || url.pathname === indexPath;
  const update = fetch(navigation ? new Request(request.url, { cache: 'no-cache' }) : request).then(async response => {
    if (response.ok) {
      try { await (await cache).put(navigation ? INDEX : request, response.clone()); } catch { /* Cache may be full. */ }
    }
    return response;
  }).catch(() => undefined);

  if (navigation) {
    event.respondWith((async () => await update ?? await (await cache).match(INDEX) ?? Response.error())());
  } else {
    // These same-origin static files have the same bytes for preload and browser requests.
    event.waitUntil(update);
    event.respondWith((async () => await (await cache).match(request, { ignoreVary: true }) ?? await update ?? Response.error())());
  }
});
