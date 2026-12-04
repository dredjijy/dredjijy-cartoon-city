// Cartoon City: keeps every model / texture / pack on the device after the first launch (cache first), the page itself always from the network
const V = 'cc-sw-v5';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^cc-sw-/.test(k) && k !== V) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.search) return; /* versioned packs are cached by the game itself */
  if (!/\.(glb|gltf|bin|gz|fbx|obj|mtl|png|jpg|jpeg|webp|json)$/i.test(u.pathname)) return;
  e.respondWith((async () => { const c = await caches.open(V); const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok && r.status === 200) c.put(e.request, r.clone()).catch(() => {}); return r; })());
});
