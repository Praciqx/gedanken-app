// Offline-Cache für die App. Modelle verwaltet transformers.js selbst im Cache "transformers-cache".
// Zusätzlich setzt der Service Worker Isolations-Header, damit die Spracherkennung mehrere Prozessorkerne nutzen kann.
const V = 'gedanken-v2';
const SHELL = ['./', 'index.html', 'app.js', 'analyze.js', 'worker.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'lib/transformers.min.js', 'lib/ort-wasm-simd-threaded.asyncify.mjs', 'lib/ort-wasm-simd-threaded.asyncify.wasm'];

self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gedanken-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy', 'credentialless');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // Eigene Dateien: erst Netz (für Updates), sonst Cache. Große Bibliotheken: Cache zuerst.
    const big = url.pathname.includes('/lib/');
    e.respondWith((async () => {
      const c = await caches.open(V);
      const key = req.mode === 'navigate' ? 'index.html' : req;
      if (big) { const hit = await c.match(req); if (hit) return isolate(hit); }
      try {
        const res = await fetch(req);
        if (res.ok && !url.search) c.put(key, res.clone());
        return isolate(res);
      } catch {
        const hit = await c.match(key, { ignoreSearch: true });
        return isolate(hit || new Response('Offline', { status: 503 }));
      }
    })());
  } else if (url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com') {
    e.respondWith(caches.open(V).then(async c => { const hit = await c.match(req); if (hit) return hit; const res = await fetch(req); if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }).catch(() => fetch(req)));
  }
  // Alles andere (z. B. Modelle von huggingface.co) geht direkt durch.
});
