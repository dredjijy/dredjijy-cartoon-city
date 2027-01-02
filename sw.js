// CARTOON CITY - CACHE SYSTEM
// Cache-first pour les ressources lourdes.
// La page principale reste toujours chargée depuis le réseau.

const V = 'cc-sw-v5';

const ASSET_EXTENSIONS =
  /\.(glb|gltf|bin|gz|fbx|obj|mtl|png|jpg|jpeg|webp|json)$/i;

// INSTALLATION
self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

// ACTIVATION
self.addEventListener('activate', event => {
  event.waitUntil((async () => {

    const keys = await caches.keys();

    for (const key of keys) {
      if (/^cc-sw-/.test(key) && key !== V) {
        await caches.delete(key);
      }
    }

    await self.clients.claim();

  })());
});

// GESTION DES RESSOURCES
self.addEventListener('fetch', event => {

  const request = event.request;

  // GET uniquement
  if (request.method !== 'GET') return;

  // Ignorer les téléchargements partiels
  if (request.headers.has('range')) return;

  const url = new URL(request.url);

  // Ressources du même domaine uniquement
  if (url.origin !== self.location.origin) return;

  // Les packs versionnés sont gérés par le jeu
  if (url.search) return;

  // Ne pas intercepter les pages HTML
  if (!ASSET_EXTENSIONS.test(url.pathname)) return;

  event.respondWith((async () => {

    let cache;

    try {
      cache = await caches.open(V);

      // 1. Recherche dans le cache local
      const cachedResponse = await cache.match(request);

      if (cachedResponse) {
        return cachedResponse;
      }

    } catch (error) {
      console.warn('[Cartoon City] Erreur cache local:', error);
    }

    // 2. Ressource absente : récupération réseau
    const response = await fetch(request);

    // 3. Enregistrement dans le cache
    if (response.ok && response.status === 200) {

      try {

        const cacheCopy = response.clone();

        // Prolonge la durée de vie du Service Worker
        // jusqu'à la fin de l'enregistrement.
        event.waitUntil(
          (async () => {

            try {
              if (!cache) {
                cache = await caches.open(V);
              }

              await cache.put(request, cacheCopy);

            } catch (error) {
              console.warn(
                '[Cartoon City] Impossible de sauvegarder:',
                request.url,
                error
              );
            }

          })()
        );

      } catch (error) {
        console.warn('[Cartoon City] Erreur sauvegarde:', error);
      }

    }

    // 4. Retourner la ressource au jeu
    return response;

  })());

});
