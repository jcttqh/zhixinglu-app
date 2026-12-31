'use strict';
// Sibling GitHub Pages projects share an origin and a CacheStorage namespace.
const base = new URL('./', self.registration.scope).href;
const local = file => new URL(file, base).href;
const index = local('./index.html');
const prefix = 'zhixinglu-shell:' + encodeURIComponent(base) + ':';
const version = prefix + 'ee921ccc28e604';
const marker = '<meta name="app-id" content="zhixinglu">';
const manifest = local('./manifest.webmanifest');
const launchers = [local('./icon-180.png'), local('./icon-192.png'), local('./icon-512.png')];
const assets = [manifest, ...launchers];
// Only build-generated icon URLs can share the query-free cache keys.
const iconKeys = new Map(launchers.map(url => [url + '?v=2c2d09aefee1', url]));

// Only the generic, self-contained client is eligible. Never substitute an
// offline page for a server response, including a sign-in redirect or error.
function recognized(path, response) {
  return response.status === 200 && !response.redirected &&
    response.type === 'basic' && response.url === path;
}
async function verify(path, response) {
  if (!recognized(path, response)) return false;
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (path === base || path === index) {
    if (mime !== 'text/html') return false;
    const html = await response.text();
    const end = html.toLowerCase().indexOf('</head>');
    return end > 0 && html.slice(0, end).includes(marker) && /<\/html>\s*$/i.test(html);
  }
  if (path === manifest) {
    if (mime !== 'application/manifest+json' && mime !== 'application/json') return false;
    const data = await response.json();
    return data.name === '知行录' && data.start_url === './' && data.scope === './';
  }
  if (mime !== 'image/png' || !launchers.includes(iconKeys.get(path) || path)) return false;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
}

async function preload(cache, path) {
  const response = await fetch(path, {credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store', redirect:'error'});
  if (!await verify(path, response.clone())) throw new Error('未识别安装资源');
  await cache.put(path === index ? base : path, response);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    // Some static hosts canonicalize one of the two routes. Never store a redirect.
    try { await preload(cache, base); }
    catch { await preload(cache, index); }
    await Promise.allSettled(assets.map(path => preload(cache, path)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(name => name.startsWith(prefix) && name !== version);
    await Promise.all(old.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function refresh(path, key, response) {
  const cache = await caches.open(version);
  if (key === base && (response.status === 401 || response.status === 403 ||
      response.type === 'opaqueredirect' || response.redirected)) {
    await cache.delete(base);
    return;
  }
  if (await verify(path, response.clone())) await cache.put(key, response);
  else if (key === base && response.status === 200) await cache.delete(base);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || ['range','authorization','proxy-authorization','apikey','x-api-key'].some(h => req.headers.has(h))) return;
  // Strict absolute equality excludes arbitrary queries, embedded credentials, API
  // endpoints, other projects on this host and every cross-origin request.
  const path = req.url;
  const asset = iconKeys.get(path) || path;
  const shell = path === base || path === index;
  if (shell ? req.mode !== 'navigate' : !assets.includes(asset)) return;
  const key = shell ? base : asset;
  const network = fetch(req);
  // Keep the network response intact even if the local cache is full.
  event.waitUntil(network.then(res => refresh(path, key, res.clone())).catch(() => {}));
  event.respondWith(network.catch(async error => {
    const fallback = await (await caches.open(version)).match(key);
    if (fallback) return fallback;
    throw error;
  }));
});

self.addEventListener('message', event => {
  if (event.data !== 'zhixinglu:offline-status' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const response = await (await caches.open(version)).match(base);
    event.ports[0].postMessage(Boolean(response));
  })());
});
