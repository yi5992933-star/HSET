'use strict';
const VERSION = 'hset-offline-20261203-grammar';
const CORE = `${VERSION}-core`;
const MATERIALS = 'hset-offline-materials-v1';
const READER_AUDIO = 'hset-offline-20261202-study2-audio';
const COURSE_AUDIO = 'hset-offline-course-audio-v1';
const CORE_ASSETS = ['./', './index.html', './styles.css', './app.js', './source-data.js', './study-data.js', './reader-data.js', './grammar-data.js', './audio/reader/index.js', './audio/reader/words.js', './audio/reader/course.js', './audio/reader/files.json', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './offline-materials.json', './offline-core.json'];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CORE);
  const refresh = path => new Request(new URL(path, self.registration.scope), { cache: 'reload' });
  await cache.addAll(CORE_ASSETS.map(refresh));
  self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('hset-offline-') && ![CORE, MATERIALS, READER_AUDIO, COURSE_AUDIO].includes(key)) await caches.delete(key);
  await self.clients.claim();
  const clients = await self.clients.matchAll();
  clients.forEach(client => client.postMessage({type:'CORE_READY'}));
})()));
async function readCachedRange(cached, range) {
  const content = await cached.arrayBuffer();
  const size = content.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  const validNumber = number => Number.isSafeInteger(number) && number >= 0;
  if (match && (match[1] || match[2])) {
    const suffix = !match[1];
    const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
    const end = suffix || !match[2] ? size - 1 : Math.min(Number(match[2]), size - 1);
    if (validNumber(start) && validNumber(end) && start <= end && end < size) {
      return new Response(content.slice(start, end + 1), { status: 206, headers: {
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
        'Content-Length': String(end - start + 1),
      } });
    }
  }
  return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
}
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const range = event.request.headers.get('Range');
    url.hash = '';
    const readerTrack = /\/audio\/reader\/.+\.m4a$/.test(url.pathname);
    const courseTrack = /\/audio\/natural\/.+\.m4a$/.test(url.pathname);
    const audioCache = readerTrack ? READER_AUDIO : courseTrack ? COURSE_AUDIO : '';
    if (event.request.mode === 'navigate') {
      try {
        const live = await fetch(event.request, {cache:'no-cache'});
        if (live.ok) return live;
      } catch (_) { /* Fall through to the offline page. */ }
    }
    const cached = await caches.match(url.href, {ignoreSearch: true});
    if (cached) return range ? readCachedRange(cached, range) : cached;
    try {
      const response = await fetch(audioCache ? url.href : event.request);
      if (audioCache && response.ok) {
        try { await (await caches.open(audioCache)).put(url.href, response.clone()); }
        catch (_) { /* Audio can still play if device storage is full. */ }
        return range ? readCachedRange(response, range) : response;
      }
      if (response.status === 200 && /\/sources\//.test(url.pathname)) {
        try { await (await caches.open(MATERIALS)).put(event.request, response.clone()); }
        catch (_) { /* The file can still open if the browser restricts offline storage. */ }
      }
      return response;
    } catch (error) {
      if (event.request.mode === 'navigate') return (await caches.open(CORE)).match('./index.html');
      return new Response('This file has not been saved for offline use yet.', {status:503, headers:{'Content-Type':'text/plain;charset=utf-8'}});
    }
  })());
});
self.addEventListener('message', event => {
  const source = event.source;
  if (event.data?.type === 'STATUS') {
    source?.postMessage({type:'CORE_READY'});
    event.waitUntil(saveCourseAudio());
  }
  const reader = event.data?.type === 'CACHE_READER';
  if (!reader && event.data?.type !== 'CACHE_MATERIALS') return;
  event.waitUntil((async () => {
    const cache = await caches.open(reader ? READER_AUDIO : MATERIALS);
    const manifestUrl = reader ? './audio/reader/files.json' : './offline-materials.json';
    const manifestResponse = await caches.match(manifestUrl) || await fetch(manifestUrl);
    const manifest = await manifestResponse.json();
    if (reader) {
      const course = await (await caches.match('./offline-core.json')).json();
      manifest.files.push(...course.files);
      manifest.bytes += course.files.reduce((sum, item) => sum + (item.bytes || 0), 0);
    }
    const prefix = reader ? 'READER' : 'MATERIAL';
    let done = 0; let bytes = 0; let failed = 0;
    for (const item of manifest.files) {
      try {
        const destination = item.url.startsWith('audio/natural/') ? await caches.open(COURSE_AUDIO) : cache;
        if (!await destination.match(item.url)) {
          const response = await fetch(item.url);
          if (!response.ok) throw new Error(String(response.status));
          await destination.put(item.url, response);
        }
        done++; bytes += item.bytes;
      } catch (_) { failed++; }
      source?.postMessage({type:`${prefix}_PROGRESS`,done,total:manifest.files.length,bytes,totalBytes:manifest.bytes,failed});
    }
    source?.postMessage({type:`${prefix}_DONE`,done,total:manifest.files.length,bytes,totalBytes:manifest.bytes,failed});
  })());
});
let courseAudioDownload;
function saveCourseAudio() {
  if (!courseAudioDownload) courseAudioDownload = (async () => {
    const cache = await caches.open(COURSE_AUDIO);
    const manifest = await (await caches.match('./offline-core.json')).json();
    const queue = [...manifest.files];
    await Promise.all(Array.from({length: 4}, async () => {
      while (queue.length) {
        const item = queue.shift();
        try {
          if (await cache.match(item.url)) continue;
          const response = await fetch(item.url);
          if (response.ok) await cache.put(item.url, response);
        } catch (_) { /* Available tracks remain usable and missing ones can be retried. */ }
      }
    }));
  })().catch(() => {}).finally(() => { courseAudioDownload = null; });
  return courseAudioDownload;
}
