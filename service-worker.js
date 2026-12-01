'use strict';
const VERSION = 'hset-offline-b480ccdb672c';
const CORE = `${VERSION}-core`;
const MATERIALS = `${VERSION}-materials`;
const CORE_ASSETS = ['./', './index.html', './styles.css', './app.js', './source-data.js', './study-data.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './offline-materials.json', './offline-core.json'];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CORE);
  await cache.addAll(CORE_ASSETS);
  const manifest = await (await fetch('./offline-core.json', {cache:'no-store'})).json();
  const additional = Array.isArray(manifest.files) ? manifest.files.map(item => typeof item === 'string' ? item : item.url) : [];
  await cache.addAll(additional);
  self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('hset-offline-') && ![CORE, MATERIALS].includes(key)) await caches.delete(key);
  await self.clients.claim();
  const clients = await self.clients.matchAll();
  clients.forEach(client => client.postMessage({type:'CORE_READY'}));
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request, {ignoreSearch:true});
    if (cached) return cached;
    try {
      const response = await fetch(event.request);
      if (response.ok && /\/(?:sources|audio)\//.test(url.pathname)) (await caches.open(MATERIALS)).put(event.request, response.clone());
      return response;
    } catch (error) {
      if (event.request.mode === 'navigate') return (await caches.open(CORE)).match('./index.html');
      return new Response('This file has not been saved for offline use yet.', {status:503, headers:{'Content-Type':'text/plain;charset=utf-8'}});
    }
  })());
});
self.addEventListener('message', event => {
  const source = event.source;
  if (event.data?.type === 'STATUS') source?.postMessage({type:'CORE_READY'});
  if (event.data?.type !== 'CACHE_MATERIALS') return;
  event.waitUntil((async () => {
    const cache = await caches.open(MATERIALS);
    const manifest = await (await fetch('./offline-materials.json')).json();
    let done = 0; let bytes = 0; let failed = 0;
    for (const item of manifest.files) {
      try {
        if (!await cache.match(item.url)) {
          const response = await fetch(item.url);
          if (!response.ok) throw new Error(String(response.status));
          await cache.put(item.url, response);
        }
        done++; bytes += item.bytes;
      } catch (_) { failed++; }
      source?.postMessage({type:'MATERIAL_PROGRESS',done,total:manifest.files.length,bytes,totalBytes:manifest.bytes,failed});
    }
    source?.postMessage({type:'MATERIAL_DONE',done,total:manifest.files.length,bytes,totalBytes:manifest.bytes,failed});
  })());
});
