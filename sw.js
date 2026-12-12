const CACHE = 'jufel-v18';
const APP_FILES = ['./', 'index.html', 'styles.css', 'app.js', 'pricing.js', 'market.js',
  'market-config.js', 'flowers.js', 'manifest.webmanifest'];
const ASSETS = [...APP_FILES, 'fonts/Vazirmatn.woff2', 'icons/apple-touch-icon.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png'];
const paths = new Map(ASSETS.map((file) => [new URL(file, self.registration.scope).pathname, file]));
let shellRefresh = null;

function fetchRelease(file, cacheMode) {
  const url = new URL(file, self.registration.scope);
  url.searchParams.set('jufel-release', CACHE);
  return fetch(url, { cache: cacheMode });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(APP_FILES.map(async (file) => {
      const response = await fetchRelease(file, 'reload');
      if (!response.ok) throw new Error('Shell install failed');
      await cache.put(file, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('jufel-v') && key !== CACHE).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});

async function refreshShell() {
  const cache = await caches.open(CACHE);
  const versions = await Promise.all(APP_FILES.map(async (file) => {
    const [saved, response] = await Promise.all([
      cache.match(file), fetchRelease(file, 'no-cache'),
    ]);
    if (!response.ok) throw new Error('Shell refresh failed');
    const changed = !saved || await saved.text() !== await response.clone().text();
    return { file, response, changed };
  }));
  const changed = versions.filter((version) => version.changed);
  if (!changed.length) return;
  await Promise.all(changed.map(({ file, response }) => cache.put(file, response)));
  const windows = await self.clients.matchAll({ type: 'window' });
  windows.forEach((client) => client.postMessage({ type: 'JUFEL_UPDATE_READY' }));
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'JUFEL_CHECK_UPDATE') return;
  if (!shellRefresh) shellRefresh = refreshShell().catch(() => {}).finally(() => { shellRefresh = null; });
  event.waitUntil(shellRefresh);
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const file = paths.get(url.pathname);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !file) return;
  event.respondWith((async () => {
    if (APP_FILES.includes(file)) await shellRefresh;
    const cache = await caches.open(CACHE);
    const saved = await cache.match(file);
    if (saved) return saved;
    const response = await fetch(event.request);
    if (response.ok && !APP_FILES.includes(file)) {
      try { await cache.put(file, response.clone()); } catch { /* Continue without the cached asset. */ }
    }
    return response;
  })());
});
