/* ════════════════════════════════════════════════════════════
   Feed The Bear — Service Worker
   Offline-first cache strategy
   ════════════════════════════════════════════════════════════ */

const CACHE = 'ftb-v345';
const ASSETS = [
  './',
  './index.html',
  './app.html',
  './auth.html',
  './app.js',
  './media-drop.js',
  './tonight.js',
  './just-ate.js',
  './here-prompt.js',
  './decision.js',
  './discovery.js',
  './map.js',
  './stats.js',
  './chat-cub.js',
  './features.js',
  './grizzly.js',
  './cave3d.js',
  './qrcode.min.js',
  './friends.js',
  './makes.js',
  './insights.js',
  './play.js',
  './games.js',
  './bear-swipe.js',
  './bear-swipe.css',
  './cub.js',
  './cub.css',
  './story-card.js',
  './imports2.js',
  './year.js',
  './assets/cub-avatar.jpg',
  './ai.js',
  './firebase.js',
  './analytics.js',
  './errors.js',
  './trust-layer.js',
  './micro-interactions.js',
  './photo-gallery.js',
  './style.css',
  './micro-interactions.css',
  './photo-gallery.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];
// Best-effort third-party precache: never block PWA install/updates if a CDN blips.
const OPTIONAL_ASSETS = [
  'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap',
  'https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700;800;900&display=swap',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(async c => {
      await c.addAll(ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map(u => c.add(u).catch(() => {})));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  // Hands off: our API (payments, place info, votes), live weather, and
  // anything that isn't a GET. The cache-first fallback below would
  // otherwise replay a stale answer for the same URL forever.
  const reqUrl = new URL(e.request.url);
  if (e.request.method !== 'GET' ||
      (reqUrl.origin === self.location.origin && reqUrl.pathname.startsWith('/api/')) ||
      reqUrl.hostname === 'api.open-meteo.com') return;

  // Network-first for Nominatim geocoding — results must always be fresh
  if (new URL(e.request.url).hostname === 'nominatim.openstreetmap.org') {
    const req = new Request(e.request, {
      headers: new Headers({ ...Object.fromEntries(e.request.headers), 'User-Agent': 'FeedTheBear/1.0 (github.com/cmc-creator/Feed-The-Bear)' }),
    });
    e.respondWith(fetch(req).catch(() => new Response('[]', { headers: { 'Content-Type': 'application/json' } })));
    return;
  }
  // Network-first for Overpass API — restaurant results must always be live, never cached
  if (new URL(e.request.url).hostname === 'overpass-api.de') {
    e.respondWith(fetch(e.request).catch(() => new Response('{"elements":[]}', { headers: { 'Content-Type': 'application/json' } })));
    return;
  }

  const url = e.request.url;

  // Stale-while-revalidate for our own images (assets/, icons): serve the
  // cached copy instantly but ALWAYS refetch in the background so replaced
  // images (same filename) show up on the next load instead of never.
  const isOwnImage = url.includes(self.location.origin) &&
    /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url);
  if (isOwnImage && e.request.method === 'GET') {
    e.respondWith(
      caches.open(CACHE).then(async c => {
        const cached = await c.match(e.request);
        // no-store on the refetch: the images carry an hour of HTTP
        // caching, so a plain fetch could hand back the very copy we
        // are trying to replace and the new photo would never land.
        const refetch = fetch(e.request, { cache: 'no-store' }).then(resp => {
          if (resp.ok) c.put(e.request, resp.clone());
          return resp;
        }).catch(() => null);
        return cached || refetch.then(r => r || new Response('', { status: 503 }));
      })
    );
    return;
  }

  // Network-first for our own app files (JS, HTML, CSS) so updates always land
  // By path, so app.html?text=… (a share) and ?ref=… (an invite) are fresh too.
  const path = reqUrl.pathname;
  const isAppFile = reqUrl.origin === self.location.origin &&
    (e.request.mode === 'navigate' || /\.(js|html|css|json|svg)$/.test(path) || path === '/');

  if (isAppFile) {
    // ftb-v253: fallbacks read ONLY this build's cache. A bare caches.match
    // searches every cache on the device, so after several quick builds a
    // slow connection could be served a mix of two builds (new app.js with
    // an old friends.js), and one missing function in the mix broke the
    // share/save form - the top save button never appeared. One build, one
    // cache: a client runs a single consistent set of files or the network.
    const matchOpts = { ignoreSearch: e.request.mode === 'navigate' };
    const fromCache = () => caches.open(CACHE).then(c => c.match(e.request, matchOpts).then(cached => {
      if (cached) return cached;
      // Only fall back to a page for page navigations — serving HTML
      // where JS/CSS is expected just causes confusing parse errors.
      if (e.request.mode === 'navigate') return c.match(url.includes('/app.html') ? './app.html' : './index.html');
      return new Response('', { status: 503 });
    }));
    const network = fetch(e.request).then(resp => {
      if (resp.ok) {
        const clone = resp.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return resp;
    });
    // On a weak signal the network can hang instead of failing. After 3s use
    // the saved copy (if there is one); the download still finishes and is
    // saved for next time.
    network.catch(() => {}); // a late failure after the saved copy was used is fine
    const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(() => caches.open(CACHE).then(c => c.match(e.request, matchOpts)).then(c => c || network));
    e.respondWith(Promise.race([network, slow]).catch(fromCache));
    return;
  }

  // Cache-first for third-party assets (fonts, Leaflet, etc.)
  e.respondWith(
    caches.open(CACHE).then(c => c.match(e.request)).then(cached => cached || fetch(e.request).then(resp => {
      if (resp.ok && e.request.method === 'GET') {
        const clone = resp.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return resp;
    }).catch(() => new Response('', { status: 503 })))
  );
});

/* ── Push notification scheduling ── */
// A "near a spot" notification carries the spot: show it in an open app
// window if there is one, otherwise open the app on that spot.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const { url, spot } = e.notification.data || {};
  e.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(w => w.url.startsWith(self.registration.scope));
    if (win) {
      await win.focus();
      if (spot) win.postMessage({ type: 'OPEN_SPOT', id: spot });
      return;
    }
    await clients.openWindow(url || self.registration.scope);
  })());
});

// Best-effort short-delay reminder inside an active SW (long delays are also
// persisted in state.settings and checked on app open/resume because browsers
// terminate idle service workers after ~30s).
const MAX_SW_TIMER_MS = 60 * 60 * 1000;
self.addEventListener('message', e => {
  if (e.data?.type === 'SCHEDULE_REMINDER') {
    const { title, body, delay, spot, url } = e.data;
    const ms = Number(delay);
    if (!Number.isFinite(ms) || ms < 0 || ms > MAX_SW_TIMER_MS) return;
    setTimeout(() => {
      self.registration.showNotification(title, {
        body,
        icon: './icon-192.png',
        badge: './icon-192.png',
        tag: spot ? `ftb-reminder-${spot}` : 'ftb-reminder',
        data: { spot: spot || '', url: url || './app.html' },
        requireInteraction: true,
      });
    }, ms);
  }
});
