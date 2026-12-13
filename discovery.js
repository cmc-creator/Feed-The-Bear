/* ════════════════════════════════════════════════════════════
   Feed The Bear - Home Discovery, Nearby Places & Photo Pipeline
   Extracted cleanly from app.js. Loads via <script defer> right after app.js
   so all shared globals stay seamlessly linked.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ------------------------------------------------------------
   HOME DISCOVERY - Near You Now strip + AI Rec banner
   ------------------------------------------------------------ */
let _homeDiscCache = null;
let _homeDiscCacheTime = 0;
const HOME_DISC_TTL = 15 * 60 * 1000; // 15 min
let _forYouSeed = Date.now();
let _nearbyFilterMode = 'all';
let _nearbyCards = [];
let _nearbyBannerMsg = '';
let _pendingAddPrefill = null;
const _placePhotoCache = new Map();
const _placePhotoPending = new Map();
const _parkedWebsiteKeys = new Set();
const _placePhotoMeta = new Map();

function getPlacePhotoLookupKey (card = {}) {
  const name = normalizeName(card.name || '');
  const lat = Number.isFinite(card.lat) ? Number(card.lat).toFixed(4) : '';
  const lon = Number.isFinite(card.lon) ? Number(card.lon).toFixed(4) : '';
  return `${name}|${lat}|${lon}`;
}

async function fetchPlacePhotoFromApi (card = {}) {
  const name = String(card.name || '').trim();
  if (!name) return '';

  const params = new URLSearchParams();
  params.set('name', name);
  if (Number.isFinite(card.lat)) params.set('lat', String(card.lat));
  if (Number.isFinite(card.lon)) params.set('lon', String(card.lon));
  if (card.address) {
  const cityGuess = String(card.address).split(',').slice(-1)[0].trim();
  if (cityGuess) params.set('city', cityGuess);
  }

  const website = cleanVenueWebsite(card.website || '');
  if (website) params.set('website', website);

  let websiteParked = false;
  let websiteChecked = false;
  let resp = await apiGet(`/api/restaurant-image?${params.toString()}`);
  const restaurantImageIsJson = String(resp.headers.get('content-type') || '').includes('application/json');
  if (restaurantImageIsJson) {
  try {
    const data = await resp.json();
    websiteChecked = true;
    websiteParked = !!data?.websiteParked;
    const photoUrl = safeUrl(data?.photoUrl || '');
    if (resp.ok && isLikelyRealPlacePhotoUrl(photoUrl)) {
      return { photoUrl, websiteParked, websiteChecked };
    }
  } catch {
    websiteChecked = false;
  }
  }

  resp = await apiGet(`/api/place-photo?${params.toString()}`);
  if (resp.ok) {
  const data = await resp.json();
  const photoUrl = safeUrl(data?.photoUrl || '');
  if (isLikelyRealPlacePhotoUrl(photoUrl)) return { photoUrl, websiteParked, websiteChecked };
  }
  return { photoUrl: '', websiteParked, websiteChecked };
}

function isLikelyRealPlacePhotoUrl (url = '') {
  const safe = safeUrl(url || '');
  if (!safe) return false;
  const raw = safe.toLowerCase();

  // Avoid known non-photo assets that frequently come from meta tags.
  if (/(logo|icon|favicon|avatar|gravatar|sprite|placeholder|default[_-]?image|og-default|map[_-]?pin|marker)/i.test(raw)) {
  return false;
  }
  if (PARKED_DOMAIN_RE.test(raw)) return false;
  return true;
}

function hasReliableNearbyCardPhoto (card = {}) {
  const raw = String(card?.photoUrl || '').trim();
  const safe = safeUrl(raw);
  if (!safe) return false;

  // Local food assets are acceptable placeholders, but not "proper place" photos.
  if (/^(\.\/)?assets\/food\//i.test(raw)) return false;
  if (/unsplash\.com|loremflickr\.com|picsum\.photos/i.test(safe)) return false;

  if (/^https?:\/\//i.test(safe)) return isLikelyRealPlacePhotoUrl(safe);
  return true;
}

async function fetchPlacePhotoFromWikiClient (card = {}) {
  const name = String(card.name || '').trim();
  if (!name) return '';

  const lat = Number(card.lat);
  const lon = Number(card.lon);

  const nameTokens = name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
  .filter(t => t.length > 2 && !['the', 'and', 'restaurant', 'cafe', 'bar', 'grill'].includes(t));
  const titleMatchesVenue = (title = '') => {
  if (!nameTokens.length) return false;
  const t = String(title || '').toLowerCase();
  const hits = nameTokens.filter(tok => t.includes(tok)).length;
  return hits / nameTokens.length >= 0.6;
  };

  // 1) Nearby geosearch with thumbnail - only accept pages titled like the venue.
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
  const geoUrl = new URL('https://en.wikipedia.org/w/api.php');
  geoUrl.searchParams.set('action', 'query');
  geoUrl.searchParams.set('format', 'json');
  geoUrl.searchParams.set('formatversion', '2');
  geoUrl.searchParams.set('generator', 'geosearch');
  geoUrl.searchParams.set('ggscoord', `${lat}|${lon}`);
  geoUrl.searchParams.set('ggsradius', '400');
  geoUrl.searchParams.set('ggslimit', '10');
  geoUrl.searchParams.set('prop', 'pageimages');
  geoUrl.searchParams.set('piprop', 'thumbnail');
  geoUrl.searchParams.set('pithumbsize', '1200');
  geoUrl.searchParams.set('origin', '*');

  const geoResp = await fetch(geoUrl.toString());
  if (geoResp.ok) {
    const geoJson = await geoResp.json();
    const pages = Object.values(geoJson?.query?.pages || {});
    const match = pages.find(p => titleMatchesVenue(p?.title) && safeUrl(p?.thumbnail?.source || ''));
    if (match) return safeUrl(match.thumbnail.source);
  }
  }

  // 2) Name search fallback - only accept a result titled like the venue.
  const q = `${name} restaurant`;
  const searchUrl = new URL('https://en.wikipedia.org/w/api.php');
  searchUrl.searchParams.set('action', 'query');
  searchUrl.searchParams.set('format', 'json');
  searchUrl.searchParams.set('formatversion', '2');
  searchUrl.searchParams.set('list', 'search');
  searchUrl.searchParams.set('srlimit', '5');
  searchUrl.searchParams.set('srsearch', q);
  searchUrl.searchParams.set('origin', '*');

  const searchResp = await fetch(searchUrl.toString());
  if (!searchResp.ok) return '';
  const searchJson = await searchResp.json();
  const first = (searchJson?.query?.search || []).find(r => titleMatchesVenue(r?.title));
  if (!first?.pageid) return '';

  const pageUrl = new URL('https://en.wikipedia.org/w/api.php');
  pageUrl.searchParams.set('action', 'query');
  pageUrl.searchParams.set('format', 'json');
  pageUrl.searchParams.set('formatversion', '2');
  pageUrl.searchParams.set('pageids', String(first.pageid));
  pageUrl.searchParams.set('prop', 'pageimages');
  pageUrl.searchParams.set('piprop', 'thumbnail');
  pageUrl.searchParams.set('pithumbsize', '1200');
  pageUrl.searchParams.set('origin', '*');

  const pageResp = await fetch(pageUrl.toString());
  if (!pageResp.ok) return '';
  const pageJson = await pageResp.json();
  const page = Object.values(pageJson?.query?.pages || {})[0] || null;
  return safeUrl(page?.thumbnail?.source || '');
}

async function getOrFetchPlacePhoto (card = {}) {
  const key = getPlacePhotoLookupKey(card);
  if (!key || key === '||') return '';

  if (_placePhotoCache.has(key)) return _placePhotoCache.get(key) || '';
  if (_placePhotoPending.has(key)) return _placePhotoPending.get(key);

  const pending = (async () => {
  try {
    let url = '';
    let websiteParked = false;
    try {
      const api = await fetchPlacePhotoFromApi(card);
      url = api?.photoUrl || '';
      websiteParked = !!api?.websiteParked;
      _placePhotoMeta.set(key, {
        websiteParked,
        websiteChecked: !!api?.websiteChecked,
      });
    } catch {
      url = '';
    }
    if (!url) {
      try {
        url = await fetchPlacePhotoFromWikiClient(card);
      } catch {
        url = '';
      }
    }
    if (url && !isLikelyRealPlacePhotoUrl(url)) url = '';
    _placePhotoCache.set(key, url || '');
    if (websiteParked) _parkedWebsiteKeys.add(key);
    return url || '';
  } catch {
    _placePhotoCache.set(key, '');
    return '';
  } finally {
    _placePhotoPending.delete(key);
  }
  })();

  _placePhotoPending.set(key, pending);
  return pending;
}

function syncSwipeDeckPhotosFromNearby () {
  const deck = Array.isArray(state.swipeDeck) ? state.swipeDeck : [];
  if (!deck.length) return;

  const byKey = new Map((_nearbyCards || []).map(c => [String(c.key || ''), c]));
  let changed = false;
  state.swipeDeck = deck.map(item => {
  if (!item || item.source !== 'nearby') return item;
  const fromNearby = byKey.get(String(item.key || ''));
  const nextPhoto = safeUrl(fromNearby?.photoUrl || '');
  if (!nextPhoto || !hasReliableNearbyCardPhoto(fromNearby)) return item;
  if (hasReliableNearbyCardPhoto(item) && safeUrl(item.photoUrl || '') === nextPhoto) return item;
  changed = true;
  return { ...item, photoUrl: nextPhoto, photoSource: fromNearby?.photoSource || 'place' };
  });

  if (changed) renderBearSwipeCard();
}

async function enrichNearbyCardsRealPhotos () {
  const candidates = (_nearbyCards || [])
  .filter(c => !hasReliableNearbyCardPhoto(c))
  .slice(0, 24);

  if (!candidates.length) return;

  // Render each small batch immediately; slow later lookups must not hide
  // photos already found for the first visible restaurants.
  for (let i = 0; i < candidates.length; i += 3) {
  const batch = candidates.slice(i, i + 3);
  const results = await Promise.allSettled(
    batch.map(async card => ({ card, url: await getOrFetchPlacePhoto(card) }))
  );
  applyNearbyPhotoResults(results);
  }
}

function applyNearbyPhotoResults (results) {
  let changed = false;
  for (const r of results) {
  if (r.status !== 'fulfilled') continue;
  const { card, url } = r.value;
  const idx = _nearbyCards.findIndex(c => String(c.key) === String(card.key));
  if (idx < 0) continue;
  const next = { ..._nearbyCards[idx] };
  let cardChanged = false;
  const lookupKey = getPlacePhotoLookupKey(card);
  const meta = _placePhotoMeta.get(lookupKey) || {};
  if (_parkedWebsiteKeys.has(lookupKey) || meta.websiteParked) {
    next.website = '';
    next.websiteVerified = false;
    cardChanged = true;
  }
  if (url && isLikelyRealPlacePhotoUrl(url) && !hasReliableNearbyCardPhoto(_nearbyCards[idx])) {
    next.photoUrl = url;
    next.photoSource = 'place';
    cardChanged = true;
  }
  if (cardChanged) {
    _nearbyCards[idx] = next;
    changed = true;
  }
  }

  if (changed) {
  renderNearbyCardsFromState();
  syncSwipeDeckPhotosFromNearby();
  }
}

function getNearbyRadiusMiles () {
  return Math.max(1, Math.min(100, Number(state.settings.nearbyRadiusMiles) || 25));
}

function getNearbyRadiusMeters () {
  return getNearbyRadiusMiles() * 1609.34;
}

function getFilteredNearbyCards (cards = _nearbyCards, mode = _nearbyFilterMode) {
  if (!Array.isArray(cards) || !cards.length) return [];
  if (mode === 'trending') {
  return cards.filter(c => /Very Popular|Trending/i.test(String(c.popularity || '')));
  }
  if (mode === 'budget') {
  return cards.filter(c => {
    const price = verifiedPriceLevel(c.savedRestaurant, c.priceLevel);
    return price >= 1 && price <= 2;
  });
  }
  return cards;
}

function renderNearbyCardsFromState () {
  const list = document.getElementById('nearby-home-list');
  if (!list) return;
  const filtered = getFilteredNearbyCards();

  if (!filtered.length) {
  const msg = _nearbyFilterMode === 'budget'
    ? 'Budget needs a saved price on a nearby spot. Open All to browse everything around you.'
    : _nearbyFilterMode === 'trending'
      ? 'Trending needs a real public rating. Open All to see every nearby spot.'
      : 'No nearby cards to show yet.';
  list.innerHTML = `<div class="nearby-home-loading">${escHtml(msg)}</div>`;
  return;
  }

  list.innerHTML = `${_nearbyBannerMsg ? `<div class="nearby-home-loading">${escHtml(_nearbyBannerMsg)}</div>` : ''}` +
  filtered.map(card => renderNearbyVisualCard(card)).join('');

  wireNearbyCardLinks(list);
}

function wireNearbyCardLinks (root) {
  root.querySelectorAll('.nearby-home-card').forEach(cardEl => {
  cardEl.style.cursor = 'pointer';
  // Body tap stays inside the app (ftb-v257): a saved spot opens its
  // detail modal, an unsaved place opens the place preview (Save /
  // Directions / Find menu). Google Maps opens only from the card's
  // explicit Directions link, never from the card body.
  const open = () => {
    const data = _nearbyPreviewData.get(String(cardEl.dataset.nearbyKey || ''));
    if (!data) return;
    if (data.isSaved && data.restaurantId) { openDetailModal(data.restaurantId); return; }
    openPlacePreview({
      name: data.name, cuisine: data.cuisine, address: data.address,
      website: data.website, lat: data.lat, lng: data.lng, photo: data.photo,
      priceLevel: data.priceLevel, googleRating: data.googleRating, googleReviews: data.googleReviews,
    });
  };
  cardEl.addEventListener('click', e => {
    if (e.target.closest('a, button')) return;
    open();
  });
  cardEl.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.closest('a, button')) return;
    e.preventDefault();
    open();
  });
  });
}

function setNearbyCards (cards = [], opts = {}) {
  const preferredNearbyFallbackByCuisine = (cuisine = '', amenity = '') => {
  const raw = `${String(cuisine || '').toLowerCase()} ${String(amenity || '').toLowerCase()}`;
  if (/(mexican|taco|birria|burrito|quesadilla|enchilada)/.test(raw)) return ['assets/food/tacos.jpg', 'assets/food/burrito.jpg', 'assets/food/quesadilla.jpg'];
  if (/(irish|pub|gastropub|fish and chips|shepherd|bangers)/.test(raw)) return ['assets/food/steak.jpg', 'assets/food/burger.jpg', 'assets/food/seafood.jpg'];
  if (/(italian|pasta|pizza|ristorante)/.test(raw)) return ['assets/food/italian_pasta.jpg', 'assets/food/pasta.jpg', 'assets/food/pizza.jpg'];
  if (/(japanese|sushi|ramen)/.test(raw)) return ['assets/food/sushi.jpg', 'assets/food/ramen.jpg', 'assets/food/udon.jpg'];
  if (/(korean)/.test(raw)) return ['assets/food/korean_bbq.jpg', 'assets/food/bibimbap.jpg'];
  if (/(chinese|dumpling|wok)/.test(raw)) return ['assets/food/dumplings.jpg', 'assets/food/chow_mein.jpg', 'assets/food/fried_rice.jpg'];
  if (/(indian|curry|masala|biryani)/.test(raw)) return ['assets/food/butter_chicken.jpg', 'assets/food/biryani.jpg', 'assets/food/indian_curry.jpg'];
  if (/(thai|pad thai)/.test(raw)) return ['assets/food/pad_thai.jpg', 'assets/food/thai_curry.jpg'];
  if (/(seafood|fish|shrimp)/.test(raw)) return ['assets/food/seafood.jpg', 'assets/food/shrimp.jpg', 'assets/food/salmon.jpg'];
  if (/(burger|american|diner)/.test(raw)) return ['assets/food/burger.jpg', 'assets/food/fries.jpg', 'assets/food/fried_chicken.jpg'];
  if (/(cafe|coffee|tea|bakery|breakfast)/.test(raw)) return ['assets/food/eggs_benedict.jpg', 'assets/food/french_toast.jpg', 'assets/food/pancakes.jpg'];
  return [];
  };

  const assignDiverseNearbyFallbackPhotos = (rows = []) => {
  const used = new Set();
  return rows.map((card, idx) => {
    if (!card || typeof card !== 'object') return card;

    const existingRaw = String(card.photoUrl || '').trim();
    const existing = safeUrl(existingRaw);
    const hasLocalFoodAsset = /^(\.\/)?assets\/food\//i.test(existingRaw);
    const canKeepExisting = card.isSaved ? !!existing : hasReliableNearbyCardPhoto(card);

    if (canKeepExisting) {
      if (existing) used.add(existing);
      return card;
    }
    if (hasLocalFoodAsset && existing) {
      used.add(existing);
      return { ...card, photoUrl: existing, photoSource: 'local' };
    }

    const preferred = preferredNearbyFallbackByCuisine(card.cuisine || '', card.amenity || '')
      .map(u => safeUrl(u || ''))
      .filter(Boolean);
    const unused = preferred.filter(u => !used.has(u));
    const seed = `${card.key || idx}|${card.name || ''}|${card.cuisine || ''}`;
    const chosen = unused[0]
      || preferred[preferred.length ? (miniHash(seed) % preferred.length) : 0]
      || localNearbyFoodPhoto(card.cuisine || '', card.amenity || '', seed);
    if (chosen) used.add(chosen);
    return chosen ? { ...card, photoUrl: chosen, photoSource: 'local' } : card;
  });
  };

  _nearbyCards = assignDiverseNearbyFallbackPhotos(
  (Array.isArray(cards) ? cards : []).filter(card => isCredibleVenueName(card?.name))
  );
  _nearbyBannerMsg = String(opts.banner || '');
  renderNearbyCardsFromState();
  if (state.filter.search) renderSearchMode();
  enrichNearbyCardsRealPhotos();
}

function runNearbyLuckyBite () {
  const picks = getFilteredNearbyCards();
  if (!picks.length) {
  showToast('No bites yet', 'No nearby cards are available for Lucky Bite right now.', 'info');
  return;
  }
  const pick = picks[Math.floor(Math.random() * picks.length)];
  const list = document.getElementById('nearby-home-list');
  if (list) {
  list.querySelectorAll('.nearby-home-card.lucky').forEach(el => el.classList.remove('lucky'));
  const cardEl = list.querySelector(`.nearby-home-card[data-nearby-key="${pick.key}"]`);
  if (cardEl) {
    cardEl.classList.add('lucky');
    cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }
  }

  showToast('Lucky Bite!', `${pick.name} is tonight's wild card.`, 'success');
  if (pick.isSaved && pick.restaurantId) {
  setTimeout(() => openDetailModal(pick.restaurantId), 180);
  } else {
  setTimeout(() => {
    if (Number.isFinite(pick.lat) && Number.isFinite(pick.lon)) {
      const dest = `${pick.lat},${pick.lon}`;
      window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dest)}`, '_blank', 'noopener');
    } else {
      openDiscover();
    }
  }, 180);
  }
}

function applyNearbyFilterMode (mode = 'all') {
  _nearbyFilterMode = ['all', 'trending', 'budget'].includes(mode) ? mode : 'all';
  document.querySelectorAll('.nearby-filter-chip').forEach(chip => {
  chip.classList.toggle('active', chip.dataset.nearbyFilter === _nearbyFilterMode);
  });
  renderNearbyCardsFromState();
}

// Public Overpass servers come and go: in Oct 2026 overpass-api.de answered
// "at capacity" and kumi/private.coffee hung, and trying them one after
// another with long timeouts left "Finding restaurants" up for ~30s. Race
// them instead, bring in Nominatim early, and skip servers that just failed.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const NEARBY_HEDGE_MS = 2500;            // start the next source if no answer by then
const OVERPASS_DOWN_MS = 10 * 60 * 1000; // skip a failed server for 10 minutes
const _overpassDownUntil = {};

// Starts task i at i * hedgeMs, or as soon as a running one fails; resolves
// with the first success and aborts the rest.
function firstSuccess (tasks, hedgeMs) {
  return new Promise((resolve, reject) => {
  const ctrls = [];
  const timers = [];
  let next = 0;
  let running = 0;
  let done = false;
  let lastErr = null;
  const stop = () => { done = true; timers.forEach(clearTimeout); ctrls.forEach(c => c.abort()); };
  const start = () => {
    if (done || next >= tasks.length) return;
    const ctrl = new AbortController();
    ctrls.push(ctrl);
    const task = tasks[next++];
    running++;
    task(ctrl.signal)
      .then(value => { if (!done) { stop(); resolve(value); } })
      .catch(err => {
        running--;
        if (done) return;
        lastErr = err;
        if (next < tasks.length) start();
        else if (running === 0) { stop(); reject(lastErr || new Error('Nearby lookup unavailable')); }
      });
  };
  start();
  for (let i = 1; i < tasks.length; i++) timers.push(setTimeout(start, i * hedgeMs));
  });
}

/* Overpass endpoint health tracking: deprioritize mirrors that failed recently
   so a dead/hung mirror doesn't eat the entire timeout budget. */
const OVERPASS_FAIL_KEY = 'ftb_overpass_failures_v1';
const OVERPASS_FAIL_TTL = 10 * 60 * 1000; // 10 minutes

function getOverpassFailures () {
  try { return JSON.parse(localStorage.getItem(OVERPASS_FAIL_KEY)) || {}; } catch (_) { return {}; }
}

function markOverpassEndpointHealthy (endpoint) {
  try {
    const fails = getOverpassFailures();
    if (fails[endpoint]) {
      delete fails[endpoint];
      localStorage.setItem(OVERPASS_FAIL_KEY, JSON.stringify(fails));
    }
  } catch (_) {}
}

function markOverpassEndpointFailed (endpoint) {
  try {
    const fails = getOverpassFailures();
    fails[endpoint] = Date.now();
    localStorage.setItem(OVERPASS_FAIL_KEY, JSON.stringify(fails));
  } catch (_) {}
}

function orderOverpassEndpoints (endpoints) {
  const fails = getOverpassFailures();
  const now = Date.now();
  const fresh = [], stale = [];
  for (const ep of endpoints) {
    const failedAt = Number(fails[ep] || 0);
    (failedAt && (now - failedAt) < OVERPASS_FAIL_TTL ? stale : fresh).push(ep);
  }
  return [...fresh, ...stale];
}

async function fetchOverpassElements (query, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) || 6000;
  const ordered = orderOverpassEndpoints(opts.endpoints || OVERPASS_ENDPOINTS);
  const failures = getOverpassFailures();
  const healthy = ordered.filter(u => !(_overpassDownUntil[u] > Date.now()) && !(Number(failures[u]) + OVERPASS_FAIL_TTL > Date.now()));
  const endpoints = healthy.length ? healthy : ordered;

  const overpassTask = endpoint => async signal => {
  const ctrl = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  signal.addEventListener('abort', () => ctrl.abort());
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      body: new URLSearchParams({ data: query }),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      if (resp.status === 429 || resp.status >= 500) _overpassDownUntil[endpoint] = Date.now() + OVERPASS_DOWN_MS;
      throw new Error(`Overpass ${resp.status}`);
    }
    const json = await resp.json();
    const elements = (json.elements || []).filter(isCredibleFoodVenue);
    if (!elements.length) throw new Error('Overpass empty');
    markOverpassEndpointHealthy(endpoint);
    return elements;
  } catch (err) {
    if (timedOut) _overpassDownUntil[endpoint] = Date.now() + OVERPASS_DOWN_MS;
    if (timedOut || err?.name !== 'AbortError') markOverpassEndpointFailed(endpoint);
    throw err;
  } finally {
    clearTimeout(t);
  }
  };

  const tasks = endpoints.map(overpassTask);
  const useNominatim = opts.nominatimFallback && Number.isFinite(opts.lat) && Number.isFinite(opts.lng);
  if (useNominatim) {
  // Second in line: it answers in about a second when Overpass is struggling.
  tasks.splice(1, 0, async signal => {
    const fallback = await fetchNominatimNearbyElements(
      opts.lat, opts.lng, Number(opts.radiusMeters) || 1609, Number(opts.limit) || 30, signal);
    if (!fallback.length) throw new Error('Nominatim empty');
    return fallback;
  });
  }
  return firstSuccess(tasks, NEARBY_HEDGE_MS);
}

async function fetchNominatimNearbyElements (lat, lng, radiusMeters = 1609, limit = 30, signal = undefined) {
  const safeLat = Number(lat);
  const safeLng = Number(lng);
  if (!Number.isFinite(safeLat) || !Number.isFinite(safeLng)) return [];

  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * Math.max(0.2, Math.cos(safeLat * Math.PI / 180)));
  const left = safeLng - dLng;
  const right = safeLng + dLng;
  const top = safeLat + dLat;
  const bottom = safeLat - dLat;
  const viewbox = `${left},${top},${right},${bottom}`;
  const terms = ['restaurant', 'cafe', 'fast food', 'bar'];

  // Nominatim's usage policy allows one request per second, so space them out.
  const responses = await Promise.all(terms.map(async (term, i) => {
  if (i) await new Promise(r => setTimeout(r, i * 1000));
  if (signal?.aborted) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&bounded=1&extratags=1&addressdetails=1&limit=${Math.max(6, Math.ceil(limit / terms.length))}&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(term)}`;
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 10000);
    try {
      const resp = await fetch(url, {
        headers: { 'Accept-Language': 'en' },
        signal: ctrl.signal,
      });
      if (!resp.ok) return [];
      const json = await resp.json();
      return Array.isArray(json) ? json : [];
    } catch (err) {
      if (!signal?.aborted) console.warn('[Nearby] Nominatim request failed:', err);
      return [];
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }));

  const seen = new Set();
  const merged = [];
  responses.flat().forEach(item => {
  const nLat = Number(item.lat);
  const nLng = Number(item.lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return;

  const name = String(item.name || '').trim();
  if (!name) return;
  const amenityType = String(item.type || '').replace(/\s+/g, '_');
  const allowed = new Set(['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream']);
  if (item.class && item.class !== 'amenity' && item.class !== 'shop') return;
  if (amenityType && !allowed.has(amenityType)) return;

  const key = `${normalizeName(name)}|${nLat.toFixed(5)}|${nLng.toFixed(5)}`;
  if (seen.has(key)) return;

  const tags = {
    name,
    amenity: amenityType || 'restaurant',
    cuisine: item.extratags?.cuisine || '',
    opening_hours: item.extratags?.opening_hours || '',
    website: cleanVenueWebsite(item.extratags?.website || ''),
    phone: item.extratags?.phone || '',
    'addr:street': item.address?.road || item.address?.pedestrian || item.address?.suburb || '',
    'addr:housenumber': item.address?.house_number || '',
    'addr:city': item.address?.city || item.address?.town || item.address?.village || item.address?.county || '',
  };
  if (!isCredibleVenueName(name, tags)) return;
  seen.add(key);

  merged.push({
    lat: nLat,
    lon: nLng,
    tags,
  });
  });

  return merged.slice(0, limit);
}

function getWeekStartIso () {
  const now = new Date();
  const start = new Date(now);
  start.setDate(now.getDate() - now.getDay());
  return start.toISOString().slice(0, 10);
}

function scoreMoodPick (r, mood) {
  const cuisine = String(r.cuisine || '').toLowerCase();
  let s = Math.random() * 0.25;
  s += (r.myRating || 0) * 1.5;
  s += r.isFavorite ? 1.6 : 0;
  s += r.status === 'want-to-try' ? 1.2 : 0.2;
  if (Number.isFinite(distOf(r))) s += Math.max(0, 1.2 - distOf(r) / 4500);

  if (mood === 'quick') {
  if ((r.priceRange || 0) <= 2) s += 1.6;
  if (['cafe', 'pizza', 'american', 'mexican', 'thai'].some(c => cuisine.includes(c))) s += 1.1;
  } else if (mood === 'date') {
  if ((r.priceRange || 0) >= 2) s += 1.5;
  if ((r.googleRating || 0) >= 4.4) s += 1.2;
  if (['italian', 'french', 'japanese', 'seafood', 'steakhouse'].some(c => cuisine.includes(c))) s += 1.2;
  } else if (mood === 'comfort') {
  if (['italian', 'american', 'mexican', 'indian', 'chinese', 'bbq'].some(c => cuisine.includes(c))) s += 1.8;
  if ((r.priceRange || 0) <= 3) s += 0.8;
  } else if (mood === 'healthy') {
  if (['mediterranean', 'greek', 'japanese', 'vietnamese', 'thai', 'vegan'].some(c => cuisine.includes(c))) s += 1.8;
  if ((r.priceRange || 0) <= 3) s += 0.5;
  } else if (mood === 'spicy') {
  if (['thai', 'indian', 'mexican', 'korean', 'chinese'].some(c => cuisine.includes(c))) s += 1.8;
  const heat = /spicy|hot|chili|chile|jalap|nashville|buffalo|cajun|szechuan|sichuan|vindaloo|diablo|arrabbiata|kimchi|harissa|peri/;
  if (dishesOf(r).some(d => heat.test(String(d.name || '').toLowerCase()))) s += 1.4;
  } else if (mood === 'adventurous') {
  if (['thai', 'indian', 'korean', 'ethiopian', 'vietnamese', 'peruvian', 'japanese', 'chinese', 'filipino', 'malaysian'].some(c => cuisine.includes(c))) s += 1.8;
  if (r.status === 'want-to-try') s += 1.0;
  if ((r.googleReviews || 0) > 0 && (r.googleReviews || 0) < 200) s += 0.6;
  } else if (mood === 'late-night') {
  if (['mexican', 'pizza', 'american', 'thai', 'korean', 'bbq', 'chinese', 'indian'].some(c => cuisine.includes(c))) s += 1.8;
  if ((r.priceRange || 0) <= 2) s += 0.6;
  } else if (mood === 'budget') {
  if ((r.priceRange || 0) <= 2) s += 1.8;
  if ((r.priceRange || 0) <= 1) s += 0.6;
  } else if (mood === 'fancy') {
  if ((r.priceRange || 0) >= 3) s += 1.6;
  if ((r.googleRating || 0) >= 4.4) s += 1.2;
  } else if (mood === 'new') {
  if (r.status === 'want-to-try') s += 2.2;
  if (!(r.visits || []).length) s += 0.8;
  } else if (mood === 'surprise') {
  s += Math.random() * 2;
  }
  return s;
}

function renderMoodPicksHome (selectedMood = null) {
  const section = document.getElementById('mood-picks-home');
  const list = document.getElementById('mood-picks-list');
  const chipsWrap = document.getElementById('mood-picks-chips');
  if (!section || !list || !chipsWrap) return;

  if (state.restaurants.length < HOME_MIN_SPOTS_FOR_PICKS) {
  section.classList.add('hidden');
  return;
  }

  const activeChip = chipsWrap.querySelector('.home-mood-chip.active');
  const mood = selectedMood || activeChip?.dataset.mood || 'quick';
  chipsWrap.querySelectorAll('.home-mood-chip').forEach(ch => ch.classList.toggle('active', ch.dataset.mood === mood));

  const picks = state.restaurants.filter(nearEnoughToSuggest)
  .map(r => ({ ...r, _moodScore: scoreMoodPick(r, mood) }))
  .sort((a, b) => b._moodScore - a._moodScore)
  .slice(0, 3);

  section.classList.toggle('hidden', !picks.length);
  if (!picks.length) {
  list.innerHTML = '';
  return;
  }

  list.innerHTML = picks.map(r => {
  const meta = `${escHtml(r.cuisine || 'Restaurant')}${r.myRating ? ` • ${'★'.repeat(r.myRating)}` : ''}`;
  const dist = distOf(r);
  const distMeta = Number.isFinite(dist) ? ` • ${fmtDist(dist)} away` : '';
  const moodFit = Math.max(40, Math.min(98, Math.round(r._moodScore * 9.5)));
  const topDish = goToDishOf(r);
  return `<button class="mood-pick-card" type="button" data-id="${r.id}">
    <div class="mood-pick-top">
      <div class="mood-pick-name">${escHtml(r.name)}</div>
      <div class="mood-pick-fit">${moodFit}%</div>
    </div>
    <div class="mood-pick-meta">${meta}${distMeta}</div>
    ${topDish ? `<div class="mood-pick-dish">Get the ${escHtml(topDish.name)}</div>` : ''}
    <div class="mood-pick-meter"><span style="width:${moodFit}%"></span></div>
  </button>`;
  }).join('');

  list.querySelectorAll('.mood-pick-card[data-id]').forEach(btn => {
  btn.addEventListener('click', () => openDetailModal(btn.dataset.id));
  });
}

function renderWeeklyRecapHome () {
  const wrap = document.getElementById('week-recap-home');
  const text = document.getElementById('week-recap-text');
  if (!wrap || !text) return;

  if (state.restaurants.length < HOME_MIN_SPOTS_FOR_PICKS) {
  wrap.classList.add('hidden');
  return;
  }

  const weekStart = getWeekStartIso();
  let checkins = 0;
  const cuisineHits = {};

  state.restaurants.forEach(r => {
  const visits = r.visits || [];
  visits.forEach(v => {
    if ((v.date || '') >= weekStart) {
      checkins++;
      const c = r.cuisine || 'Other';
      cuisineHits[c] = (cuisineHits[c] || 0) + 1;
    }
  });
  if ((r.dateVisited || '') >= weekStart && !visits.length) {
    checkins++;
    const c = r.cuisine || 'Other';
    cuisineHits[c] = (cuisineHits[c] || 0) + 1;
  }
  });

  const fav = state.restaurants.filter(r => r.isFavorite).length;
  const topCuisine = Object.entries(cuisineHits).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  text.innerHTML = `<strong>${checkins}</strong> check-in${checkins === 1 ? '' : 's'} this week • <strong>${fav}</strong> favorite${fav === 1 ? '' : 's'}`
  + (topCuisine ? ` • <strong>${escHtml(topCuisine)}</strong> in the lead` : ' • Log a meal to start a streak');
  wrap.classList.remove('hidden');
}

function renderTodayStatusRow () {
  const row = document.getElementById('today-status-row');
  if (!row) return;

  const all = state.restaurants || [];
  const favorites = all.filter(r => r.isFavorite).length;
  const visited = all.filter(r => r.status === 'visited').length;
  const nearby = all.filter(r => Number.isFinite(distOf(r)) && distOf(r) <= getNearbyRadiusMeters()).length;
  const avgMine = all.filter(r => (r.myRating || 0) > 0);
  const avg = avgMine.length ? (avgMine.reduce((s, r) => s + (r.myRating || 0), 0) / avgMine.length).toFixed(1) : null;

  row.innerHTML = `
  <span class="today-status-pill">Saved <strong>${all.length}</strong></span>
  <span class="today-status-pill">Visited <strong>${visited}</strong></span>
  <span class="today-status-pill">Favorites <strong>${favorites}</strong></span>
  <span class="today-status-pill">Nearby <strong>${nearby}</strong></span>
  <span class="today-status-pill">Average <strong>${avg ? `${avg}★` : '-'}</strong></span>
  `;
}

let _homeVibeTicker = null;

function getHomeVibeMeta (hour = new Date().getHours()) {
  if (hour < 11) {
  return { key: 'morning', label: 'Brunch Hunt' };
  }
  if (hour < 17) {
  return { key: 'day', label: 'Lunch Mode' };
  }
  if (hour < 22) {
  return { key: 'evening', label: 'Dinner Prime' };
  }
  return { key: 'night', label: 'Late Bite' };
}

function applyHomeVibeMood (vibeKey) {
  if (!vibeKey) return;

  const prev = document.body.dataset.homeVibe || '';
  document.body.dataset.homeVibe = vibeKey;

  const header = document.querySelector('.app-header');
  if (header && prev && prev !== vibeKey) {
  header.classList.remove('header-vibe-shift');
  void header.offsetWidth;
  header.classList.add('header-vibe-shift');
  }
}

function renderTodayVibeRow () {
  const row = document.getElementById('today-vibe-row');
  if (!row) return;

  const vibeMeta = getHomeVibeMeta();
  const mood = document.querySelector('.home-mood-chip.active')?.textContent?.trim() || 'Quick';
  const nearby = state.restaurants.filter(r => Number.isFinite(distOf(r)) && distOf(r) <= getNearbyRadiusMeters()).length;

  applyHomeVibeMood(vibeMeta.key);
  const prevVibe = row.dataset.vibe || '';
  row.dataset.vibe = vibeMeta.key;
  if (prevVibe && prevVibe !== vibeMeta.key) {
  row.classList.remove('today-vibe-refresh');
  void row.offsetWidth;
  row.classList.add('today-vibe-refresh');
  }

  row.innerHTML = `
  <span class="today-vibe-pill">Now: ${vibeMeta.label}</span>
  <span class="today-vibe-pill">Mood: ${escHtml(mood)}</span>
  <span class="today-vibe-pill">Nearby: ${nearby}</span>
  `;
}

function initHomeVibeTicker () {
  if (_homeVibeTicker) clearInterval(_homeVibeTicker);
  _homeVibeTicker = setInterval(() => {
  if (document.visibilityState === 'hidden') return;
  renderTodayVibeRow();
  }, 15 * 60 * 1000);
}

function stageHomeModules () {
  const home = document.getElementById('home-discovery');
  if (!home || state.settings.uiMotion === 'reduced' || state.settings.homeModulesStaged) return;
  home.classList.add('staged');
  state.settings.homeModulesStaged = true;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  setTimeout(() => home.classList.remove('staged'), 900);
}

// Dishes you rated 1-2 stars ("Skip") across every spot — the Never again list.
function getNeverAgainDishes () {
  const out = [];
  (state.restaurants || []).forEach(r => {
    dishesOf(r).forEach(d => {
      if (d.verdict === 'skip') out.push({ r, d });
    });
  });
  return out.sort((a, b) => String(b.d.date || '').localeCompare(String(a.d.date || '')));
}

function getDishLeaderboardData () {
  const map = {};
  const verdictScore = { again: 3, ok: 1, skip: -2 };
  (state.restaurants || []).forEach(r => {
  dishesOf(r).forEach(item => {
    const key = dishKey(item.name);
    if (!key || item.verdict === 'want' || item.verdict === 'skip') return;
    if (!map[key]) map[key] = { key, name: item.name, score: 0, count: 0, restaurants: new Set(), topRestaurantId: r.id };
    const row = map[key];
    row.count += 1;
    row.restaurants.add(r.id);
    row.score += (verdictScore[item.verdict] || 0) + (item.rating || 0);
  });
  });

  return Object.values(map)
  .map(row => ({ ...row, restaurantCount: row.restaurants.size }))
  .sort((a, b) => b.score - a.score || b.count - a.count)
  .slice(0, 12);
}

function openDishLeaderboard () {
  const overlay = document.getElementById('dish-board-overlay');
  const list = document.getElementById('dish-board-list');
  if (!overlay || !list) return;

  const top = getDishLeaderboardData();
  if (!top.length) {
  list.innerHTML = '<div class="dish-empty">No dish data yet. Start adding dish notes and ratings first.</div>';
  } else {
  list.innerHTML = top.map((d, i) => {
    const badge = i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`;
    return `<button class="dish-board-row" type="button" data-id="${d.topRestaurantId}">
      <div class="dish-board-rank">${badge}</div>
      <div class="dish-board-main">
        <div class="dish-board-name">${escHtml(d.name)}</div>
        <div class="dish-board-meta">${d.count} note${d.count === 1 ? '' : 's'} • ${d.restaurantCount} place${d.restaurantCount === 1 ? '' : 's'}</div>
      </div>
      <div class="dish-board-score">${d.score}</div>
    </button>`;
  }).join('');
  list.querySelectorAll('.dish-board-row[data-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      closeDishLeaderboard();
      setTimeout(() => openDetailModal(btn.dataset.id), 120);
    });
  });
  }

  // Never again: every dish you rated 1-2 stars, with a way to take it off
  // the list if you change your mind (it keeps the dish, just un-skips it).
  const never = getNeverAgainDishes();
  if (never.length) {
  list.insertAdjacentHTML('beforeend', `<div class="dish-board-never"><div class="dish-board-never-title">🚫 Never again</div>${never.map(({ r, d }) => `
    <div class="dish-board-never-row">
      <div class="dish-board-never-main"><div class="dish-board-never-name">${escHtml(d.name)}</div><div class="dish-board-never-meta">${escHtml(r.name)}${d.rating ? ` · ${'★'.repeat(d.rating)}` : ''}${d.note ? ` · ${escHtml(d.note)}` : ''}</div></div>
      <button type="button" class="btn-sm btn-ghost dish-board-never-remove" data-r="${escHtml(r.id)}" data-d="${escHtml(d.id)}">Remove</button>
    </div>`).join('')}</div>`);
  list.querySelectorAll('.dish-board-never-remove').forEach(b => b.addEventListener('click', () => {
    const r = state.restaurants.find(x => x.id === b.dataset.r);
    const d = r && dishesOf(r).find(x => x.id === b.dataset.d);
    if (r && d) upsertDish(r, { name: d.name, verdict: 'ok' });
    openDishLeaderboard();
  }));
  }

  overlay.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}

function closeDishLeaderboard () {
  document.getElementById('dish-board-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

function miniHash (str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Dishes marked "Next time" across every saved spot, nearest first.
// Your saved spots that are open right now: cravings first, then your
// want-to-try list, then favorites. Uses hours from Google place info.
function openNowPicks (now = new Date()) {
  const score = r => (dishesOf(r).some(d => d.verdict === 'want') ? 3 : 0)
  + (r.status === 'want-to-try' ? 2 : 0) + (r.isFavorite ? 1 : 0) + (r.myRating >= 4 ? 1 : 0);
  return (state.restaurants || [])
  .filter(nearEnoughToSuggest)
  .map(r => ({ r, st: openStatus(r, now) }))
  .filter(x => x.st?.open)
  .sort((a, b) => (score(b.r) - score(a.r)) || (distOf(a.r) - distOf(b.r)) || a.r.name.localeCompare(b.r.name));
}

function renderOpenNowHome () {
  const section = document.getElementById('open-now-home');
  const list = document.getElementById('open-now-home-list');
  if (!section || !list) return;
  const picks = openNowPicks();
  section.classList.toggle('hidden', !picks.length);
  if (!picks.length) return;
  const count = document.getElementById('open-now-home-count');
  if (count) count.textContent = `${picks.length} open`;
  list.innerHTML = picks.slice(0, 6).map(({ r, st }) => {
  const crave = dishesOf(r).find(d => d.verdict === 'want');
  const dist = distOf(r);
  const sub = [crave ? `Craving: ${crave.name}` : r.status === 'want-to-try' ? 'On your list' : r.isFavorite ? 'A favorite' : '',
    Number.isFinite(dist) ? fmtDist(dist) : ''].filter(Boolean).join(' · ');
  return `<button class="open-now-card" type="button" data-id="${escHtml(r.id)}">
    <span class="onc-name">${cuisineEmoji(r.cuisine)} ${escHtml(r.name)}</span>
    <span class="onc-status ${st.soon ? 'soon' : ''}">${escHtml(st.text)}</span>
    ${sub ? `<span class="onc-sub">${escHtml(sub)}</span>` : ''}
  </button>`;
  }).join('');
  list.querySelectorAll('.open-now-card').forEach(el => el.addEventListener('click', () => openDetailModal(el.dataset.id)));
}
// Opening and closing times pass while the app sits open.
setInterval(() => { if (!document.hidden) renderOpenNowHome(); }, 5 * 60 * 1000);

function renderCraveHome () {
  const section = document.getElementById('crave-home');
  const list = document.getElementById('crave-home-list');
  if (!section || !list) return;
  const all = (state.restaurants || []).filter(isAvailableSpot);
  if (!all.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');

  const craves = [];
  all.forEach(r => dishesOf(r).forEach(d => {
  if (d.verdict === 'want') craves.push({ r, d, dist: distOf(r) });
  }));
  craves.sort((a, b) => (a.dist - b.dist) || String(a.d.name).localeCompare(String(b.d.name)));

  const count = document.getElementById('crave-home-count');
  if (count) count.textContent = craves.length ? `${craves.length} dish${craves.length === 1 ? '' : 'es'}` : '';
  if (!craves.length) {
  list.innerHTML = '<div class="crave-empty">Dishes you want to order next time. Heard about a great one? Open the spot, type it under Your Order and tap <strong>Next time</strong>.</div>';
  return;
  }
  list.innerHTML = craves.slice(0, 8).map(({ r, d, dist }) => `
  <button class="crave-card" type="button" data-id="${escHtml(r.id)}">
    <span class="crave-dish">${escHtml(d.name)}</span>
    <span class="crave-where">${escHtml(r.name)}${Number.isFinite(dist) ? ` · ${fmtDist(dist)}` : ''}</span>
  </button>`).join('');
  list.querySelectorAll('.crave-card[data-id]').forEach(el => {
  el.addEventListener('click', () => openDetailModal(el.dataset.id));
  });
}

function forYouReason (item) {
  const crave = dishesOf(item).find(d => d.verdict === 'want');
  if (crave) return `Craving: ${crave.name}`;
  if (item.isFavorite) return 'Favorite';
  if (item._distMeters < 1300) return 'Near you';
  if ((item.myRating || 0) >= 4) return 'Highly rated';
  if (item.status === 'want-to-try') return 'Try next';
  return 'Good match';
}

const DAILY_QUEST_DEFS = {
  add_spot: {
  title: 'Add One New Spot',
  desc: 'Add one restaurant to your list today.',
  cta: 'Add a Spot Now',
  progressLabel: 'spots added'
  },
  rate_spot: {
  title: 'Drop a Fresh Rating',
  desc: 'Rate one restaurant to sharpen your recommendation engine.',
  cta: 'Rate a Spot',
  progressLabel: 'ratings added'
  },
  note_spot: {
  title: 'Leave a Flavor Note',
  desc: 'Write notes for one spot so future you can pick smarter.',
  cta: 'Add Notes',
  progressLabel: 'notes added'
  },
  favorite_spot: {
  title: 'Crown a Favorite',
  desc: 'Mark one place as favorite to train your premium picks.',
  cta: 'Pick a Favorite',
  progressLabel: 'favorites added'
  },
  visit_spot: {
  title: 'Log a Visit',
  desc: 'Move one restaurant into visited and keep your history current.',
  cta: 'Log a Visit',
  progressLabel: 'visits logged'
  }
};

function getDailyQuestDateKey () {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getQuestMetricValue (type) {
  const all = state.restaurants || [];
  if (type === 'add_spot') return all.length;
  if (type === 'rate_spot') return all.filter(r => (r.myRating || 0) > 0).length;
  if (type === 'note_spot') return all.filter(r => String(r.notes || '').trim().length >= 12).length;
  if (type === 'favorite_spot') return all.filter(r => r.isFavorite).length;
  if (type === 'visit_spot') return all.filter(r => r.status === 'visited').length;
  return 0;
}

function getQuestTypeCandidates () {
  const all = state.restaurants || [];
  const hasRestaurants = all.length > 0;
  const candidates = ['add_spot'];
  if (hasRestaurants) {
  candidates.push('rate_spot', 'note_spot', 'favorite_spot', 'visit_spot');
  }
  return candidates;
}

function createDailyQuest () {
  const date = getDailyQuestDateKey();
  const types = getQuestTypeCandidates();
  const pick = types[miniHash(`${date}|${state.restaurants.length}`) % types.length];
  const base = getQuestMetricValue(pick);
  return { date, type: pick, base, claimedAt: null };
}

function loadDailyQuest () {
  try {
  return JSON.parse(localStorage.getItem(DAILY_QUEST_KEY)) || null;
  } catch {
  return null;
  }
}

function saveDailyQuest (quest) {
  localStorage.setItem(DAILY_QUEST_KEY, JSON.stringify(quest));
}

function getDailyQuestState () {
  let quest = loadDailyQuest();
  const today = getDailyQuestDateKey();
  if (!quest || quest.date !== today || !DAILY_QUEST_DEFS[quest.type]) {
  quest = createDailyQuest();
  saveDailyQuest(quest);
  }
  return quest;
}

function getQuestActionRestaurant (type) {
  const all = state.restaurants || [];
  if (!all.length) return null;
  if (type === 'rate_spot') return all.find(r => (r.myRating || 0) === 0) || all[0];
  if (type === 'note_spot') return all.find(r => String(r.notes || '').trim().length < 12) || all[0];
  if (type === 'favorite_spot') return all.find(r => !r.isFavorite) || all[0];
  if (type === 'visit_spot') return all.find(r => r.status !== 'visited') || all[0];
  return all[0];
}

function launchQuestAction (type) {
  if (type === 'add_spot') {
  openAddModal();
  return;
  }
  const target = getQuestActionRestaurant(type);
  if (!target) {
  showToast('Daily Quest', 'Add at least one restaurant to start this quest.', 'info');
  return;
  }
  openDetailModal(target.id);
}

function claimDailyQuestReward (quest) {
  if (quest.claimedAt) return;
  quest.claimedAt = Date.now();
  saveDailyQuest(quest);
  awardXp(20, 'Daily Quest');
  showCelebrationMoment('Daily Quest Complete', 'Reward claimed: +20 XP', { durationMs: 2100, glow: true, confetti: true, confettiMs: 2000, haptic: 'medium' });
  showToast('Quest Complete', 'Daily quest reward claimed: +20 XP.', 'success');
}

function onDailyQuestPrimaryClick () {
  const quest = getDailyQuestState();
  const now = getQuestMetricValue(quest.type);
  const done = now >= ((quest.base || 0) + 1);
  if (done) {
  claimDailyQuestReward(quest);
  renderDailyQuestHome();
  return;
  }
  launchQuestAction(quest.type);
}

function renderDailyQuestHome () {
  const wrap = document.getElementById('daily-quest-home');
  if (!wrap) return;

  const quest = getDailyQuestState();
  const def = DAILY_QUEST_DEFS[quest.type] || DAILY_QUEST_DEFS.add_spot;
  const base = Number(quest.base || 0);
  const now = getQuestMetricValue(quest.type);
  const target = base + 1;
  const delta = Math.max(0, now - base);
  const pct = Math.max(0, Math.min(100, Math.round((delta / Math.max(1, target - base)) * 100)));
  const done = now >= target;
  const claimed = !!quest.claimedAt;
  const label = done ? (claimed ? 'Reward claimed' : 'Claim reward') : def.cta;
  const meterDeg = Math.round((pct / 100) * 360);

  wrap.classList.add('compact-quest-pill');
  wrap.innerHTML = `
  <div class="daily-quest-compact-wrap">
    <button
      id="daily-quest-action-btn"
      class="daily-quest-pulse-btn ${done && !claimed ? 'is-ready' : ''} ${done && claimed ? 'is-claimed' : ''}"
      type="button"
      title="${escHtml(def.title)} - ${escHtml(def.desc)}"
      style="--quest-arc:${meterDeg}deg;"
    >
      <span class="daily-quest-pulse-core">🎯</span>
    </button>
    <div class="daily-quest-compact-meta">
      <div class="daily-quest-compact-title">Daily Quest ${done && !claimed ? 'Ready' : ''}</div>
      <div class="daily-quest-compact-desc">${escHtml(label)} • ${Math.min(delta, 1)}/1</div>
    </div>
    <button id="daily-quest-open-achievements-btn" class="daily-quest-btn" type="button">Stats</button>
  </div>
  `;

  const actionBtn = document.getElementById('daily-quest-action-btn');
  const achievementsBtn = document.getElementById('daily-quest-open-achievements-btn');
  if (actionBtn) {
  actionBtn.disabled = done && claimed;
  actionBtn.onclick = () => onDailyQuestPrimaryClick();
  }
  if (achievementsBtn) achievementsBtn.onclick = () => openAchievements();
}

function renderForYouHome () {
  const section = document.getElementById('for-you-home');
  const list = document.getElementById('for-you-home-list');
  if (!section || !list) return;

  const all = state.restaurants || [];
  if (all.length < HOME_MIN_SPOTS_FOR_PICKS) {
  section.classList.add('hidden');
  return;
  }

  const scored = all.filter(nearEnoughToSuggest).map(r => {
  const dishes = dishesOf(r);
  const likedCount = dishes.filter(d => d.verdict === 'again').length;
  const dislikedCount = dishes.filter(d => d.verdict === 'skip').length;
  // A dish you've been meaning to try is a strong reason to go back.
  const favDishCount = dishes.filter(d => d.verdict === 'want').length;
  const dist = distOf(r);
  const nearbyBonus = Number.isFinite(dist) ? Math.max(0, 7 - dist / 850) : 0;
  const ratingScore = (r.myRating || 0) * 7 + (r.googleRating || 0) * 2;
  const statusScore = r.status === 'want-to-try' ? 8 : 3;
  const favoriteScore = r.isFavorite ? 14 : 0;
  const noteScore = likedCount * 5 + favDishCount * 3 - dislikedCount * 5;
  const varietyJitter = (miniHash(`${r.id}|${_forYouSeed}`) % 100) / 100;
  const score = ratingScore + statusScore + favoriteScore + noteScore + nearbyBonus + varietyJitter;
  return { ...r, _score: score, _distMeters: dist };
  }).sort((a, b) => b._score - a._score).slice(0, 3);

  // Every saved spot is far away (say, you're traveling): nothing to suggest.
  section.classList.toggle('hidden', !scored.length);
  if (!scored.length) {
  list.innerHTML = '';
  return;
  }

  list.innerHTML = scored.map(r => {
  const reason = forYouReason(r);
  const dist = Number.isFinite(r._distMeters) ? fmtDist(r._distMeters) : '';
  const rating = r.myRating ? ` • You ${'★'.repeat(r.myRating)}` : (r.googleRating ? ` • ⭐${r.googleRating}` : '');
  const match = Math.max(45, Math.min(99, Math.round(r._score * 1.7)));
  const basePhoto = pickRealRestaurantPhoto({ savedRestaurant: r, cuisine: r.cuisine, amenity: 'restaurant', allowFallback: false });
  const cachedPhoto = safeUrl(_placePhotoCache.get(getPlacePhotoLookupKey({ name: r.name, lat: r.lat, lon: r.lng })) || '');
  const photoUrl = safeUrl(basePhoto.url || '') || cachedPhoto;
  const sourceLabel = basePhoto.source === 'user' ? 'Your photo' : '';
  return `<button class="for-you-card" data-id="${r.id}" type="button" title="Open ${escHtml(r.name)}">
    <div class="for-you-card-top">
      <span class="for-you-chip">${escHtml(reason)}</span>
      <span class="for-you-chip alt">${match}% match</span>
    </div>
    <div class="for-you-row">
      ${photoUrl ? `<img class="for-you-thumb" src="${escHtml(photoUrl)}" alt="${escHtml(r.name)}" loading="lazy" />` : ''}
      <div class="for-you-content">
      <div class="for-you-card-name">${escHtml(r.name)}</div>
      <div class="for-you-card-meta">${escHtml(r.cuisine || 'Restaurant')}${rating}</div>
      <div class="for-you-card-meta">${dist ? ` ${dist}` : (r.status === 'want-to-try' ? 'Ready when you are' : 'Saved in your den')}</div>
      <div class="for-you-source">${escHtml(sourceLabel)}</div>
      </div>
    </div>
    <div class="for-you-meter"><span style="width:${match}%"></span></div>
  </button>`;
  }).join('');

  list.querySelectorAll('.for-you-card[data-id]').forEach(el => {
  el.addEventListener('click', () => openDetailModal(el.dataset.id));
  });

  enrichForYouHomePhotos(scored);
}

async function enrichForYouHomePhotos (scoredRows = []) {
  const rows = Array.isArray(scoredRows) ? scoredRows : [];
  const targets = rows
  .filter(r => !safeUrl(r.photo || ''))
  .slice(0, 3);

  if (!targets.length) return;

  let changed = false;
  for (const r of targets) {
  const key = getPlacePhotoLookupKey({ name: r.name, lat: r.lat, lon: r.lng });
  if (_placePhotoCache.has(key) && _placePhotoCache.get(key)) continue;
  const found = await getOrFetchPlacePhoto({ name: r.name, lat: r.lat, lon: r.lng, address: r.address });
  if (found) changed = true;
  }

  if (changed) {
  renderForYouHome();
  }
}

function pickRandom (arr = []) {
  if (!arr.length) return '';
  return arr[Math.floor(Math.random() * arr.length)];
}

function setBearSwipeJoke (text = '') {
  const jokeEl = document.getElementById('bear-swipe-joke');
  if (!jokeEl) return;
  jokeEl.textContent = text || pickRandom(BEAR_SWIPE_JOKES);
}

function buildSwipeDeckFromElements (elements = []) {
  const profile = getSwipePreferenceProfile();
  return (elements || []).slice(0, 24).map((el, idx) => {
  const tags = el.tags || {};
  const cuisine = (tags.cuisine || '').split(';')[0];
  const amenity = tags.amenity || 'restaurant';
  const cuisineLabel = formatCuisineLabel(cuisine || amenity || 'restaurant');
  const photoPick = pickRealRestaurantPhoto({ tags, cuisine, amenity, width: 960, height: 640 });
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  const address = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean).join(' ');
  return {
    key: `nearby-${el.id || idx}`,
    source: 'nearby',
    name: tags.name || 'Mystery Spot',
    cuisine,
    cuisineLabel,
    amenity,
    distMeters: Number.isFinite(el._dist) ? el._dist : Infinity,
    lat,
    lon,
    address,
    photoUrl: photoPick.url,
    photoFallbacks: getMoodFoodImageCandidates(cuisine || amenity || 'food', `nearby-${el.id || idx}`).slice(1),
    photoSource: photoPick.source,
    isSaved: false,
    restaurantId: null,
    priceLevel: estimatePriceLevel({ cuisine, amenity, savedRestaurant: null }),
  };
  }).sort((a, b) => {
  const aC = Number(profile.byCuisine[swipeCuisineKey(a)] || 0);
  const bC = Number(profile.byCuisine[swipeCuisineKey(b)] || 0);
  let aS = Math.max(-2.2, Math.min(2.2, aC * 0.5));
  let bS = Math.max(-2.2, Math.min(2.2, bC * 0.5));
  if (Number(a.priceLevel || 0) > 0) aS += Math.max(-0.8, Math.min(0.8, profile.priceBias * (Number(a.priceLevel || 0) - 2) * 0.3));
  if (Number(b.priceLevel || 0) > 0) bS += Math.max(-0.8, Math.min(0.8, profile.priceBias * (Number(b.priceLevel || 0) - 2) * 0.3));
  if (Number.isFinite(a.distMeters)) aS += Math.max(-0.8, Math.min(0.8, profile.nearBias * Math.max(0, 1 - (Number(a.distMeters) / 3000)) * 2));
  if (Number.isFinite(b.distMeters)) bS += Math.max(-0.8, Math.min(0.8, profile.nearBias * Math.max(0, 1 - (Number(b.distMeters) / 3000)) * 2));
  return bS - aS;
  }).slice(0, 12);
}

function buildSwipeDeckFromSaved (savedRows = []) {
  const profile = getSwipePreferenceProfile();
  return (savedRows || []).slice(0, 20).map((r, idx) => {
  const cuisine = r.cuisine || '';
  const cuisineLabel = formatCuisineLabel(cuisine || 'Restaurant');
  const photoPick = pickRealRestaurantPhoto({ savedRestaurant: r, cuisine, amenity: 'restaurant', width: 960, height: 640 });
  return {
    key: `saved-${r.id || idx}`,
    source: 'saved',
    name: r.name || 'Saved Spot',
    cuisine,
    cuisineLabel,
    amenity: 'restaurant',
    distMeters: Number.isFinite(r._distMeters) ? r._distMeters : Infinity,
    lat: Number.isFinite(r.lat) ? r.lat : null,
    lon: Number.isFinite(r.lng) ? r.lng : null,
    address: r.address || '',
    photoUrl: photoPick.url,
    photoFallbacks: getMoodFoodImageCandidates(cuisine || 'food', `saved-${r.id || idx}`).slice(1),
    photoSource: photoPick.source,
    isSaved: true,
    restaurantId: r.id || null,
    priceLevel: Number(r.priceRange || 0) || estimatePriceLevel({ cuisine, amenity: 'restaurant', savedRestaurant: r }),
  };
  }).sort((a, b) => {
  const aC = Number(profile.byCuisine[swipeCuisineKey(a)] || 0);
  const bC = Number(profile.byCuisine[swipeCuisineKey(b)] || 0);
  let aS = Math.max(-2, Math.min(2, aC * 0.45));
  let bS = Math.max(-2, Math.min(2, bC * 0.45));
  if (Number(a.priceLevel || 0) > 0) aS += Math.max(-0.7, Math.min(0.7, profile.priceBias * (Number(a.priceLevel || 0) - 2) * 0.3));
  if (Number(b.priceLevel || 0) > 0) bS += Math.max(-0.7, Math.min(0.7, profile.priceBias * (Number(b.priceLevel || 0) - 2) * 0.3));
  return bS - aS;
  }).slice(0, 10);
}

const BEAR_SWIPE_LOCAL_FALLBACKS = [
  'assets/food/pizza.jpg',
  'assets/food/pasta.jpg',
  'assets/food/steak.jpg',
  'assets/food/fried_chicken.jpg',
  'assets/food/churros.jpg',
  'assets/food/tacos.jpg',
  'assets/food/sushi.jpg'
];

const BEAR_SWIPE_LOCAL_FOOD_IMAGES = {
  pancakes: 'assets/food/pancakes.jpg',
  waffles: 'assets/food/waffles.jpg',
  omelette: 'assets/food/omelette.jpg',
  french_toast: 'assets/food/french_toast.jpg',
  eggs_benedict: 'assets/food/eggs_benedict.jpg',
  burger: 'assets/food/burger.jpg',
  fries: 'assets/food/fries.jpg',
  pizza: 'assets/food/pizza.jpg',
  pasta: 'assets/food/pasta.jpg',
  lasagna: 'assets/food/lasagna.jpg',
  gnocchi: 'assets/food/gnocchi.jpg',
  italian_pasta: 'assets/food/italian_pasta.jpg',
  sushi: 'assets/food/sushi.jpg',
  ramen: 'assets/food/ramen.jpg',
  udon: 'assets/food/udon.jpg',
  dumplings: 'assets/food/dumplings.jpg',
  fried_rice: 'assets/food/fried_rice.jpg',
  chow_mein: 'assets/food/chow_mein.jpg',
  biryani: 'assets/food/biryani.jpg',
  butter_chicken: 'assets/food/butter_chicken.jpg',
  tikka_masala: 'assets/food/tikka_masala.jpg',
  dosa: 'assets/food/dosa.jpg',
  indian_curry: 'assets/food/indian_curry.jpg',
  pad_thai: 'assets/food/pad_thai.jpg',
  thai_curry: 'assets/food/thai_curry.jpg',
  pho: 'assets/food/pho.jpg',
  banh_mi: 'assets/food/banh_mi.jpg',
  tacos: 'assets/food/tacos.jpg',
  burrito: 'assets/food/burrito.jpg',
  quesadilla: 'assets/food/quesadilla.jpg',
  enchiladas: 'assets/food/enchiladas.jpg',
  shawarma: 'assets/food/shawarma.jpg',
  kebab: 'assets/food/shawarma.jpg',
  falafel: 'assets/food/falafel.jpg',
  steak: 'assets/food/steak.jpg',
  seafood: 'assets/food/seafood.jpg',
  salmon: 'assets/food/salmon.jpg',
  shrimp: 'assets/food/shrimp.jpg',
  fried_chicken: 'assets/food/fried_chicken.jpg',
  mac_and_cheese: 'assets/food/mac_and_cheese.jpg',
  grilled_cheese: 'assets/food/grilled_cheese.jpg',
  caesar_salad: 'assets/food/caesar_salad.jpg',
  poke_bowl: 'assets/food/poke_bowl.jpg',
  bibimbap: 'assets/food/bibimbap.jpg',
  korean_bbq: 'assets/food/korean_bbq.jpg',
  paella: 'assets/food/paella.jpg',
  gelato: 'assets/food/gelato.jpg',
  cheesecake: 'assets/food/cheesecake.jpg',
  churros: 'assets/food/churros.jpg',
};

function resolveExactLocalDishKey (term = '') {
  const raw = String(term || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return '';

  const keys = Object.keys(BEAR_SWIPE_LOCAL_FOOD_IMAGES)
  .sort((a, b) => b.replace(/_/g, ' ').length - a.replace(/_/g, ' ').length);
  for (const key of keys) {
  const words = key.replace(/_/g, ' ');
  if (raw === key || raw === words || raw.includes(words)) return key;
  }

  if (/\b(gelato|ice cream|sorbet)\b/.test(raw)) return 'gelato';
  if (/\bcheesecake\b/.test(raw)) return 'cheesecake';
  if (/\bchurros?\b/.test(raw)) return 'churros';
  if (/\b(tiramisu|donuts?|pastry|cake slice|chocolate cake)\b/.test(raw)) return 'cheesecake';
  if (/\b(cheeseburger|smash ?burger)\b/.test(raw)) return 'burger';
  if (/\b(penne|vodka sauce|fettuccine|alfredo)\b/.test(raw)) return 'italian_pasta';
  if (/\b(spaghetti|carbonara|bolognese|ravioli)\b/.test(raw)) return 'pasta';
  if (/\b(brisket|ribs|pulled pork)\b/.test(raw)) return 'steak';
  return '';
}

const BEAR_SWIPE_FOOD_BANK = {
  breakfast: [['pancakes', 'breakfast'], ['waffles', 'brunch'], ['omelette', 'breakfast']],
  burgers: [['burger', 'fries'], ['cheeseburger', 'food'], ['smashburger', 'burger']],
  pizza: [['pizza', 'slice'], ['margherita', 'pizza'], ['pepperoni', 'pizza']],
  sushi: [['sushi', 'nigiri'], ['sashimi', 'sushi'], ['sushi', 'rolls']],
  ramen: [['ramen', 'noodles'], ['tonkotsu', 'ramen'], ['miso', 'ramen']],
  mexican: [['tacos', 'mexican'], ['burrito', 'mexican'], ['quesadilla', 'mexican']],
  italian: [['pasta', 'italian'], ['lasagna', 'italian'], ['gnocchi', 'italian']],
  korean: [['bibimbap', 'korean'], ['korean', 'bbq'], ['tteokbokki', 'korean']],
  chinese: [['dumplings', 'chinese'], ['fried-rice', 'chinese'], ['chow-mein', 'chinese']],
  indian: [['butter-chicken', 'indian'], ['biryani', 'indian'], ['tandoori', 'indian']],
  thai: [['pad-thai', 'thai'], ['thai-curry', 'thai'], ['tom-yum', 'thai']],
  bbq: [['bbq', 'ribs'], ['brisket', 'bbq'], ['smoked-meat', 'bbq']],
  seafood: [['seafood', 'platter'], ['salmon', 'dish'], ['shrimp', 'seafood']],
  steakhouse: [['steak', 'dinner'], ['ribeye', 'steak'], ['filet', 'steak']],
  desserts: [['dessert', 'cake'], ['gelato', 'dessert'], ['churros', 'dessert']],
  sandwich: [['sandwich', 'deli'], ['grilled-cheese', 'sandwich'], ['panini', 'sandwich']],
  american: [['diner', 'food'], ['comfort-food', 'dinner'], ['fried-chicken', 'meal']],
  default: [['food', 'dish'], ['restaurant', 'food'], ['plated', 'food']]
};

function getCuisineBankPairs (key = 'default') {
  return BEAR_SWIPE_FOOD_BANK[key] || BEAR_SWIPE_FOOD_BANK.default;
}

function getLocalDishCandidates (raw = '', key = 'default') {
  const picks = [];
  const add = k => {
  const url = BEAR_SWIPE_LOCAL_FOOD_IMAGES[k];
  if (url && !picks.includes(url)) picks.push(url);
  };

  const text = String(raw || '').toLowerCase();

  if (/(penne|vodka|lasagna|gnocchi|spaghetti|carbonara|alfredo|ravioli|pasta)/.test(text)) add('italian_pasta');
  if (/(pancake|waffle|french toast|eggs benedict|hash brown|omelette|breakfast|brunch)/.test(text)) ['pancakes', 'waffles', 'french_toast', 'eggs_benedict', 'omelette'].forEach(add);
  if (/(burger|cheeseburger|fries|smash burger)/.test(text)) ['burger', 'fries'].forEach(add);
  if (/(pizza|margherita|deep dish|pepperoni)/.test(text)) add('pizza');
  if (/(sushi|nigiri|sashimi|chirashi|roll)/.test(text)) add('sushi');
  if (/(ramen|udon|tsukemen|tonkotsu|shoyu|miso ramen)/.test(text)) ['ramen', 'udon'].forEach(add);
  if (/(taco|burrito|quesadilla|enchilada|birria|al pastor|pozole)/.test(text)) ['tacos', 'burrito', 'quesadilla', 'enchiladas'].forEach(add);
  if (/(korean|bibimbap|kimchi|tteokbokki|japchae|korean bbq)/.test(text)) ['bibimbap', 'korean_bbq'].forEach(add);
  if (/(dumpling|fried rice|chow mein|mapo|peking|dim sum|bao|kung pao)/.test(text)) ['dumplings', 'fried_rice', 'chow_mein'].forEach(add);
  if (/(biryani|butter chicken|tandoori|paneer|masala|naan|dal|dosa|indian)/.test(text)) ['biryani', 'butter_chicken', 'tikka_masala', 'dosa', 'indian_curry'].forEach(add);
  if (/(pad thai|thai curry|tom yum|pad see ew|thai basil)/.test(text)) ['pad_thai', 'thai_curry'].forEach(add);
  if (/(shawarma|kebab|falafel|hummus)/.test(text)) ['kebab', 'shawarma', 'falafel'].forEach(add);
  if (/(seafood|salmon|shrimp|fish|lobster|octopus|paella)/.test(text)) ['seafood', 'salmon', 'shrimp', 'paella'].forEach(add);
  if (/(steak|ribeye|filet|sirloin|prime rib|steakhouse)/.test(text)) add('steak');
  if (/(cake|gelato|dessert|donut|donuts|churro|cheesecake|tiramisu|pastry)/.test(text)) ['gelato', 'cheesecake', 'churros'].forEach(add);
  if (/(sandwich|blt|grilled cheese|toastie|panini|banh mi)/.test(text)) ['banh_mi', 'grilled_cheese'].forEach(add);
  if (/(american|fried chicken|mac|meatloaf|comfort food|diner)/.test(text)) ['fried_chicken', 'mac_and_cheese', 'burger'].forEach(add);
  if (/(irish|pub|gastropub|fish and chips|shepherd|shepherds pie|bangers and mash)/.test(text)) ['salmon', 'steak', 'fried_chicken'].forEach(add);
  if (/(salad|caesar|cobb|greek)/.test(text)) add('caesar_salad');
  if (/(poke)/.test(text)) add('poke_bowl');
  if (/(pho)/.test(text)) add('pho');

  const byCuisine = {
  breakfast: ['pancakes', 'waffles', 'french_toast', 'eggs_benedict', 'omelette'],
  burgers: ['burger', 'fries'],
  pizza: ['pizza'],
  sushi: ['sushi'],
  ramen: ['ramen', 'udon'],
  mexican: ['tacos', 'burrito', 'quesadilla', 'enchiladas'],
  italian: ['italian_pasta', 'pasta', 'lasagna', 'gnocchi'],
  korean: ['bibimbap', 'korean_bbq'],
  chinese: ['dumplings', 'fried_rice', 'chow_mein'],
  indian: ['biryani', 'butter_chicken', 'tikka_masala', 'dosa', 'indian_curry'],
  thai: ['pad_thai', 'thai_curry'],
  bbq: ['kebab', 'shawarma', 'steak'],
  seafood: ['seafood', 'salmon', 'shrimp', 'paella'],
  steakhouse: ['steak'],
  desserts: ['gelato', 'cheesecake', 'churros'],
  sandwich: ['banh_mi', 'grilled_cheese'],
  american: ['fried_chicken', 'mac_and_cheese', 'burger'],
  default: ['burger', 'steak', 'fried_chicken', 'salmon'],
  };

  (byCuisine[key] || byCuisine.default).forEach(add);
  return picks;
}

function getMoodFoodImageCandidates (term = 'food', seed = '') {
  const raw = String(term || '').trim().toLowerCase();
  const normalized = normalizeMoodTermKey(raw);
  const key = (() => {
  if (/(pancake|waffle|french toast|eggs benedict|hash brown|omelette|breakfast|brunch)/.test(raw)) return 'breakfast';
  if (/(burger|cheeseburger|fries|smash burger)/.test(raw)) return 'burgers';
  if (/(pizza|margherita|deep dish|pepperoni)/.test(raw)) return 'pizza';
  if (/(sushi|nigiri|sashimi|chirashi|roll)/.test(raw)) return 'sushi';
  if (/(ramen|udon|tsukemen|tonkotsu|shoyu|miso ramen)/.test(raw)) return 'ramen';
  if (/(taco|burrito|quesadilla|enchilada|birria|al pastor|pozole)/.test(raw)) return 'mexican';
  if (/(pasta|lasagna|gnocchi|risotto|carbonara|alfredo|spaghetti|ravioli|penne)/.test(raw)) return 'italian';
  if (/(korean|bibimbap|kimchi|tteokbokki|japchae|korean bbq)/.test(raw)) return 'korean';
  if (/(dumpling|fried rice|chow mein|mapo|peking|dim sum|bao|kung pao)/.test(raw)) return 'chinese';
  if (/(biryani|butter chicken|tandoori|paneer|masala|naan|dal|dosa|indian)/.test(raw)) return 'indian';
  if (/(pad thai|thai curry|tom yum|pad see ew|thai basil)/.test(raw)) return 'thai';
  if (/(bbq|brisket|ribs|smoked|pulled pork|burnt ends)/.test(raw)) return 'bbq';
  if (/(seafood|salmon|shrimp|fish and chips|lobster|octopus|paella)/.test(raw)) return 'seafood';
  if (/(steak|ribeye|filet|sirloin|prime rib|steakhouse)/.test(raw)) return 'steakhouse';
  if (/(cake|gelato|dessert|donut|donuts|churro|cheesecake|tiramisu|pastry)/.test(raw)) return 'desserts';
  if (/(sandwich|blt|grilled cheese|toastie|panini)/.test(raw)) return 'sandwich';
  if (/(american|fried chicken|mac|meatloaf|comfort food|diner)/.test(raw)) return 'american';
  if (/(irish|pub|gastropub|fish and chips|shepherd|shepherds pie|bangers and mash)/.test(raw)) return 'irish';
  return normalized;
  })();
  const variants = {
  ramen: ['ramen bowl', 'tonkotsu ramen', 'miso ramen', 'shoyu ramen'],
  pizza: ['margherita pizza', 'wood fired pizza', 'pepperoni pizza', 'detroit pizza'],
  sushi: ['sushi platter', 'nigiri sushi', 'sashimi set', 'sushi rolls'],
  burgers: ['burger and fries', 'smash burger', 'classic cheeseburger', 'double burger'],
  mexican: ['street tacos', 'burrito bowl', 'quesadilla', 'enchiladas'],
  italian: ['fresh pasta', 'lasagna', 'gnocchi', 'italian dinner'],
  bbq: ['barbecue brisket', 'bbq ribs', 'smoked meats', 'pulled pork'],
  desserts: ['dessert plate', 'gelato', 'cake slice', 'pastry'],
  seafood: ['grilled salmon', 'seafood platter', 'shrimp dish', 'fish tacos'],
  steakhouse: ['ribeye steak', 'steak dinner', 'filet mignon', 'grilled steak'],
  korean: ['bibimbap', 'korean bbq', 'kimchi fried rice', 'tteokbokki'],
  chinese: ['dumplings', 'chinese noodles', 'wok stir fry', 'fried rice'],
  indian: ['butter chicken', 'biryani', 'indian curry', 'tandoori'],
  thai: ['pad thai', 'thai curry', 'thai noodles', 'tom yum soup'],
  breakfast: ['pancakes breakfast', 'eggs and toast', 'waffles', 'breakfast platter'],
  sandwich: ['club sandwich', 'deli sandwich', 'grilled cheese', 'chicken sandwich'],
  american: ['american diner food', 'mac and cheese', 'fried chicken dinner', 'comfort food'],
  irish: ['irish pub food', 'fish and chips', 'shepherds pie', 'steak and potatoes'],
  default: ['beautiful food', 'restaurant dish', 'chef plated food', 'dinner plate']
  };

  const cuisineFallbackByKey = {
  breakfast: ['pancakes', 'waffles', 'french_toast', 'eggs_benedict', 'omelette'],
  burgers: ['burger', 'fries'],
  pizza: ['pizza'],
  sushi: ['sushi'],
  ramen: ['ramen', 'udon'],
  mexican: ['tacos', 'burrito', 'quesadilla', 'enchiladas'],
  italian: ['italian_pasta', 'pasta', 'lasagna', 'gnocchi'],
  korean: ['bibimbap', 'korean_bbq'],
  chinese: ['dumplings', 'fried_rice', 'chow_mein'],
  indian: ['biryani', 'butter_chicken', 'tikka_masala', 'dosa', 'indian_curry'],
  thai: ['pad_thai', 'thai_curry'],
  bbq: ['kebab', 'shawarma', 'steak'],
  seafood: ['seafood', 'salmon', 'shrimp', 'paella'],
  steakhouse: ['steak'],
  desserts: ['gelato', 'cheesecake', 'churros'],
  sandwich: ['banh_mi', 'grilled_cheese'],
  american: ['fried_chicken', 'mac_and_cheese', 'burger'],
  irish: ['salmon', 'steak', 'fried_chicken'],
  default: ['burger', 'steak', 'fried_chicken', 'salmon'],
  };

  const picks = variants[key] || variants.default;
  const hash = Math.abs(miniHash(`${key}|${seed || Date.now()}`));
  const phrase = picks[hash % picks.length];
  const exactKey = resolveExactLocalDishKey(raw || phrase);
  const exactUrl = exactKey ? BEAR_SWIPE_LOCAL_FOOD_IMAGES[exactKey] : '';
  const local = getLocalDishCandidates(raw || phrase, key);
  const cuisineFallback = (cuisineFallbackByKey[key] || cuisineFallbackByKey.default)
  .map(k => BEAR_SWIPE_LOCAL_FOOD_IMAGES[k])
  .filter(Boolean);
  const base = [exactUrl, ...local, ...cuisineFallback].filter(Boolean);
  const unique = [...new Set(base)];
  if (unique.length) return unique;
  return [...BEAR_SWIPE_LOCAL_FALLBACKS];
}

// Real, varied food photos for the mood swipe deck (the 49 local assets are
// 1-per-dish and repeat constantly with the deck's ~120 cards). Wikimedia
// Commons has thousands of tagged food photos and is free/CORS-open like the
// Wikipedia lookup already used for real venue photos, so each mood term gets
// its own pool instead of reusing the same static jpg.
const _moodPhotoCache = new Map();
const _moodPhotoPending = new Map();

function isLikelyRealFoodPhotoUrl (url = '') {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return false;
  if (/\.svg(?:\?|$)/i.test(u)) return false;
  if (/(logo|icon|favicon|placeholder|map[_-]?pin|marker|flag_of|coat_of_arms|seal_of|diagram|map_of)/i.test(u)) return false;
  return true;
}

async function fetchMoodFoodPhotosFromWiki (term = '') {
  const q = String(term || '').trim();
  if (!q) return [];
  try {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  url.searchParams.set('generator', 'search');
  url.searchParams.set('gsrnamespace', '6');
  url.searchParams.set('gsrsearch', `filetype:bitmap ${q} food`);
  url.searchParams.set('gsrlimit', '24');
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'url');
  url.searchParams.set('iiurlwidth', '900');
  url.searchParams.set('origin', '*');

  const resp = await fetch(url.toString());
  if (!resp.ok) return [];
  const json = await resp.json();
  const pages = Object.values(json?.query?.pages || {});
  const urls = pages
    .map(p => safeUrl(p?.imageinfo?.[0]?.thumburl || p?.imageinfo?.[0]?.url || ''))
    .filter(Boolean)
    .filter(isLikelyRealFoodPhotoUrl);
  return [...new Set(urls)];
  } catch {
  return [];
  }
}

function getOrFetchMoodPhotos (term = '') {
  const key = normalizeMoodTermKey(term);
  if (!key) return Promise.resolve([]);
  if (_moodPhotoCache.has(key)) return Promise.resolve(_moodPhotoCache.get(key) || []);
  if (_moodPhotoPending.has(key)) return _moodPhotoPending.get(key);

  const pending = fetchMoodFoodPhotosFromWiki(term)
  .then(urls => {
    _moodPhotoCache.set(key, urls);
    return urls;
  })
  .catch(() => {
    _moodPhotoCache.set(key, []);
    return [];
  })
  .finally(() => {
    _moodPhotoPending.delete(key);
  });

  _moodPhotoPending.set(key, pending);
  return pending;
}

// Kicks off (uncached) fetches for the upcoming few mood cards, and if the
// currently-visible card's term resolves, swaps its image in directly.
function prefetchMoodSwipePhotos (fromIdx = 0) {
  // Mood cards stay on curated local dish photos. Wikimedia Commons search
  // was swapping in watermarked / wrong-subject images (e.g. cheesecake
  // labeled Gelato) after the card rendered.
  void fromIdx;
}

function pickBearSwipePhotoUrl (item, idx = 0) {
  const isLocalFoodAsset = (u = '') => /assets\/food\/[a-z0-9_\-]+\.(?:jpg|jpeg|png|webp)$/i.test(String(u || ''));

  if (item?.source === 'mood') {
  const exactKey = resolveExactLocalDishKey(item.cuisine || item.cuisineLabel || item.name || '');
  const exactUrl = exactKey ? safeUrl(BEAR_SWIPE_LOCAL_FOOD_IMAGES[exactKey] || '') : '';
  if (exactUrl) return exactUrl;
  }

  const primary = safeUrl(item?.photoUrl || '');
  if (primary) {
  if (item?.source !== 'mood') return primary;
  if (isLocalFoodAsset(primary)) return primary;
  }

  const localCandidates = [
  ...(Array.isArray(item?.photoFallbacks) ? item.photoFallbacks : []),
  ...getMoodFoodImageCandidates(item?.cuisine || item?.name || 'food', `${item?.key || 'swipe'}-${idx}`),
  ...BEAR_SWIPE_LOCAL_FALLBACKS,
  ];

  for (const c of localCandidates) {
  const safe = safeUrl(c || '');
  if (!safe) continue;
  if (item?.source === 'mood' && !isLocalFoodAsset(safe)) continue;
  return safe;
  }

  return safeUrl('assets/food/pizza.jpg');
}

function extractLocalFoodKeyFromUrl (url = '') {
  const str = String(url || '');
  const match = str.match(/assets\/food\/([a-z0-9_\-]+)\.(jpg|jpeg|png|webp)/i);
  return match ? String(match[1]).toLowerCase() : '';
}

function formatLocalFoodKeyLabel (key = '') {
  const k = String(key || '').trim().toLowerCase();
  if (!k) return '';
  const aliases = {
  italian_pasta: 'Penne Vodka',
  bbq_ribs: 'BBQ Ribs',
  korean_bbq: 'Korean BBQ',
  mac_and_cheese: 'Mac and Cheese',
  fried_rice: 'Fried Rice',
  french_toast: 'French Toast',
  eggs_benedict: 'Eggs Benedict',
  pad_thai: 'Pad Thai',
  thai_curry: 'Thai Curry',
  tikka_masala: 'Tikka Masala',
  poke_bowl: 'Poke Bowl',
  banh_mi: 'Banh Mi',
  grilled_cheese: 'Grilled Cheese',
  caesar_salad: 'Caesar Salad',
  };
  return aliases[k] || formatCuisineLabel(k.replace(/_/g, ' '));
}

function getMoodFoodImage (term = 'food', seed = '') {
  return getMoodFoodImageCandidates(term, seed)[0] || 'feedbear.jpg';
}

function buildMoodSwipeDeck (elements = [], savedRows = []) {
  void elements;
  void savedRows;

  const defaults = [
  'burger', 'fries', 'club sandwich', 'breakfast platter', 'pancakes', 'waffles', 'omelette',
  'pizza', 'pasta', 'lasagna', 'gnocchi', 'risotto', 'sushi', 'ramen', 'udon',
  'dumplings', 'fried rice', 'chow mein', 'hot and sour soup', 'biryani', 'butter chicken',
  'naan', 'tikka masala', 'dosa', 'pad thai', 'thai curry', 'pho', 'banh mi',
  'tacos', 'burrito', 'quesadilla', 'enchiladas', 'shawarma', 'kebab', 'falafel',
  'bbq ribs', 'brisket', 'steak', 'seafood platter', 'salmon', 'shrimp scampi',
  'fried chicken', 'mac and cheese', 'grilled cheese', 'caesar salad', 'poke bowl',
  'bibimbap', 'korean bbq', 'paella', 'gelato', 'cheesecake', 'churros'
  ];

  const largeCuisinePool = [
  'american burger', 'double cheeseburger', 'loaded fries', 'club sandwich', 'blt sandwich', 'turkey sandwich',
  'breakfast burrito', 'french toast', 'eggs benedict', 'hash browns', 'chicken and waffles', 'avocado toast',
  'new york pizza', 'deep dish pizza', 'wood fired pizza', 'margherita pizza',
  'spaghetti bolognese', 'fettuccine alfredo', 'penne vodka', 'ravioli', 'carbonara',
  'sushi rolls', 'nigiri', 'sashimi', 'chirashi bowl', 'tempura',
  'ramen tonkotsu', 'miso ramen', 'shoyu ramen', 'spicy ramen', 'tsukemen',
  'dim sum', 'bao buns', 'kung pao chicken', 'mapo tofu', 'peking duck',
  'biryani rice', 'palak paneer', 'chana masala', 'dal makhani', 'tandoori chicken',
  'pad see ew', 'green curry', 'red curry', 'thai basil chicken', 'mango sticky rice',
  'pho bo', 'bun cha', 'spring rolls', 'banh xeo', 'com tam',
  'street tacos', 'carne asada tacos', 'al pastor', 'birria tacos', 'pozole',
  'shawarma wrap', 'lamb kebab', 'chicken kebab', 'falafel bowl', 'hummus plate',
  'bbq brisket', 'pulled pork', 'smoked ribs', 'burnt ends', 'cornbread',
  'ribeye steak', 'filet mignon', 'sirloin steak', 'steak frites', 'prime rib',
  'lobster roll', 'fish and chips', 'clam chowder', 'seafood paella', 'grilled octopus',
  'fried chicken sandwich', 'nashville hot chicken', 'buffalo wings', 'chicken tenders',
  'mac n cheese', 'meatloaf', 'chili bowl', 'pot roast',
  'cobb salad', 'greek salad', 'caesar salad', 'mediterranean bowl',
  'poke bowl', 'acai bowl', 'grain bowl',
  'bibimbap bowl', 'korean fried chicken', 'tteokbokki', 'japchae',
  'paella valenciana', 'gazpacho', 'patatas bravas',
  'gelato scoop', 'cheesecake slice', 'chocolate cake', 'tiramisu', 'donuts', 'churros'
  ];

  const profile = getSwipePreferenceProfile();
  const preferred = Object.entries(profile?.byCuisine || {})
  .filter(([, score]) => Number(score) > 0)
  .sort((a, b) => Number(b[1]) - Number(a[1]))
  .map(([c]) => String(c || '').trim().toLowerCase())
  .filter(Boolean)
  .slice(0, 16);

  const terms = [...new Set([...preferred, ...defaults, ...largeCuisinePool])]
  .map(t => String(t || '').trim().toLowerCase())
  .filter(Boolean);

  const roundSeed = Date.now();
  const prefs = loadSwipePrefs();
  const recentYes = (prefs.history || [])
  .filter(h => h && h.reaction === 'yes')
  .slice(-90);
  const recentYesTerms = new Set(recentYes
  .map(h => normalizeMoodTermKey(h.term || h.cuisine || ''))
  .filter(Boolean));
  const recentYesDishKeys = new Set(recentYes
  .map(h => String(h.dishKey || '').trim().toLowerCase())
  .filter(Boolean));

  const shuffled = terms
  .filter(term => !recentYesTerms.has(normalizeMoodTermKey(term)))
  .map(term => ({ term, sort: miniHash(`${term}|${roundSeed}|mood`) }))
  .sort((a, b) => a.sort - b.sort)
  .slice(0, 170);

  const seenCards = new Set();
  const deck = [];
  shuffled.forEach((item, idx) => {
  const seed = `${item.term}-${roundSeed}-${idx}`;
  const exactKey = resolveExactLocalDishKey(item.term);
  const candidates = getMoodFoodImageCandidates(item.term, seed);
  const chosen = (exactKey && BEAR_SWIPE_LOCAL_FOOD_IMAGES[exactKey]) || candidates[0] || 'assets/food/pizza.jpg';
  const localKey = extractLocalFoodKeyFromUrl(chosen) || exactKey;
  const matchedLabel = formatLocalFoodKeyLabel(localKey) || formatCuisineLabel(item.term);
  const normalizedTerm = normalizeMoodTermKey(item.term);
  const dedupeKey = `${String(localKey || '').toLowerCase()}|${String(matchedLabel || '').toLowerCase()}`;

  if (localKey && recentYesDishKeys.has(String(localKey).toLowerCase())) return;
  if (seenCards.has(dedupeKey) || seenCards.has(`term:${normalizedTerm}`)) return;

  seenCards.add(dedupeKey);
  seenCards.add(`term:${normalizedTerm}`);

  deck.push({
    key: `mood-${item.term}-${idx}`,
    source: 'mood',
    name: `${matchedLabel} mood`,
    cuisine: item.term,
    cuisineLabel: matchedLabel,
    amenity: 'food',
    photoUrl: chosen,
    photoFallbacks: [chosen],
    photoSource: 'local',
    dishKey: localKey,
    isSaved: false,
    restaurantId: null,
    distMeters: Infinity,
    priceLevel: estimatePriceLevel({ cuisine: item.term, amenity: 'restaurant', savedRestaurant: null }),
  });
  });

  return deck.slice(0, 120);
}

function openDirectionsForSwipeItem (item) {
  if (!item) return;

  if (item.source === 'mood') {
  showToast('Mood swipe', 'This deck is for craving vibes. Pick For Me uses your swipes to find nearby spots.', 'info');
  return;
  }

  if (item.isSaved && item.restaurantId) {
  const r = state.restaurants.find(x => x.id === item.restaurantId);
  if (r) {
    openDirections(r);
    return;
  }
  }

  if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
  const dest = `${item.lat},${item.lon}`;
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`, '_blank', 'noopener');
  return;
  }

  const q = item.address || item.name;
  if (q) {
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}&travelmode=driving`, '_blank', 'noopener');
  return;
  }

  showToast('Directions unavailable', 'No location details are available for this spot yet.', 'info');
}

function openSwipeChoiceDetails (item) {
  if (!item) return;
  if (item.source === 'mood') {
  showTonightsPick();
  showToast('Mood locked in', `${item.cuisineLabel || 'Food'} vibe noted.`, 'success');
  return;
  }
  if (item.isSaved && item.restaurantId) {
  openDetailModal(item.restaurantId);
  return;
  }
  openAddModalPreFilled(item.name, item.cuisine, {
  name: item.name || '',
  address: item.address || '',
  website: item.website || '',
  lat: Number.isFinite(item.lat) ? Number(item.lat) : null,
  lon: Number.isFinite(item.lon ?? item.lng) ? Number(item.lon ?? item.lng) : null,
  });
}

function hideBearSwipeHome () {
  // Bear Swipe v2 brings its own dish photos, so it never depends on saved or nearby spots.
  if (window.BearSwipe) { window.BearSwipe.init(); return; }
  const mod = document.getElementById('bear-swipe-home');
  if (mod) mod.classList.add('hidden');
}

const SWIPE_DRAG_THRESHOLD_PX = 68;
const SWIPE_DRAG_ROTATION_FACTOR = 0.045;
let _swipeGestureIgnoreClickUntil = 0;
let _swipeDragState = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  dx: 0,
  dy: 0,
  moved: false,
};

function resetBearSwipeDragVisual (cardEl) {
  if (!cardEl) return;
  cardEl.style.transform = '';
  cardEl.style.removeProperty('--swipe-dx');
  cardEl.dataset.dragDir = '';
  cardEl.classList.remove('is-dragging', 'swipe-throw-left', 'swipe-throw-right', 'swipe-snap-back');
}

function animateBearSwipeThrow (cardEl, reaction) {
  if (!cardEl) return;
  const throwClass = reaction === 'yes' ? 'swipe-throw-right' : 'swipe-throw-left';
  const clawClass = reaction === 'yes' ? 'claw-right' : 'claw-left';
  cardEl.classList.remove('swipe-throw-left', 'swipe-throw-right', 'claw-left', 'claw-right', 'swipe-snap-back');
  const mediaEl = cardEl.querySelector('.bear-swipe-photo-wrap');
  mediaEl?.classList.remove('claw-left', 'claw-right');
  // Force reflow so repeated fast swipes always replay claw/tracer animations.
  void cardEl.offsetWidth;
  if (mediaEl) void mediaEl.offsetWidth;

  cardEl.classList.remove('swipe-snap-back');
  cardEl.classList.add(throwClass);
  cardEl.classList.add(clawClass);
  mediaEl?.classList.add(clawClass);
  playBearSwipeScratch(mediaEl, reaction);
  _swipeGestureIgnoreClickUntil = Date.now() + 420;

  window.setTimeout(() => {
  cardEl.classList.remove(throwClass, clawClass);
  mediaEl?.classList.remove('claw-left', 'claw-right');
  resetBearSwipeDragVisual(cardEl);
  nextBearSwipeCard(reaction);
  }, 320);
}

function playBearSwipeScratch (mediaEl, reaction) {
  if (!mediaEl) return;
  mediaEl.querySelector('.bear-swipe-scratch')?.remove();

  const scratch = document.createElement('div');
  scratch.className = `bear-swipe-scratch ${reaction === 'yes' ? 'right' : 'left'}`;
  mediaEl.appendChild(scratch);
  window.setTimeout(() => scratch.remove(), 520);
}

function triggerBearSwipeParty (cardEl) {
  if (!cardEl) return;
  const existing = cardEl.querySelector('.bear-swipe-party');
  if (existing) {
  existing.classList.remove('pop');
  void existing.offsetWidth;
  existing.classList.add('pop');
  const existingVideo = existing.querySelector('.bear-swipe-party-video');
  if (existingVideo) {
    try {
      existingVideo.currentTime = 0;
      const playTry = existingVideo.play();
      if (playTry && typeof playTry.catch === 'function') playTry.catch(() => {});
    } catch (_) {}
  }
  setBearSwipeJoke('Bear dance break. Burger secured.');
  return;
  }

  const partyEl = document.createElement('div');
  partyEl.className = 'bear-swipe-party pop';
  partyEl.innerHTML = `<video class="bear-swipe-party-video" autoplay loop controls playsinline webkit-playsinline muted aria-label="Dancing bear celebration" preload="metadata"><source src="assets/videos/dancingbear.webm" type="video/webm" /><source src="assets/videos/dancingbear.mp4" type="video/mp4" /></video><div class="bear-swipe-party-actions"><button class="bear-swipe-party-close icon-btn" type="button" aria-label="Close">✕</button></div><span class="bear-swipe-party-text">SNACK DANCE</span>`;
  cardEl.appendChild(partyEl);
  partyEl.addEventListener('click', e => e.stopPropagation());
  partyEl.querySelector('.bear-swipe-party-close')?.addEventListener('click', () => partyEl.remove());
  const partyVideo = partyEl.querySelector('.bear-swipe-party-video');
  if (partyVideo) {
  const swapToGif = () => {
    const gifUrl = safeUrl('assets/videos/dancingbear.gif');
    if (!gifUrl || !partyVideo.isConnected) return;
    const gif = document.createElement('img');
    gif.className = 'bear-swipe-party-video';
    gif.src = gifUrl;
    gif.alt = 'Dancing bear celebration';
    partyVideo.replaceWith(gif);
  };

  partyVideo.defaultMuted = true;
  partyVideo.muted = true;
  partyVideo.setAttribute('muted', '');
  partyVideo.addEventListener('error', () => {
    swapToGif();
    showToast('Bear dance fallback', 'Using GIF celebration for this device.', 'info');
  }, { once: true });

  try {
    const playTry = partyVideo.play();
    if (playTry && typeof playTry.catch === 'function') {
      playTry.catch(() => {
        swapToGif();
      });
    }
  } catch (_) {}
  }
  setBearSwipeJoke('Bear dance break. Burger secured.');
}

function bindBearSwipePhotoFallbacks (photoEl, item = {}) {
  if (!photoEl) return;
  const normalizeFallbackUrl = u => {
  const raw = String(u || '').trim();
  if (!raw) return '';
  if (/^(assets\/|\.\/assets\/|feedbear\.png$|file:\/\/)/i.test(raw)) return raw;
  return safeUrl(raw);
  };

  const sameDish = item?.source === 'mood'
  ? [item.photoUrl, item.dishKey ? BEAR_SWIPE_LOCAL_FOOD_IMAGES[item.dishKey] : '']
  : [
    ...(Array.isArray(item.photoFallbacks) ? item.photoFallbacks : []),
    ...BEAR_SWIPE_LOCAL_FALLBACKS,
  ];
  const queue = sameDish.map(normalizeFallbackUrl).filter(Boolean);

  let idx = 0;
  let settled = false;
  let timeoutId = null;

  const armTimeout = () => {
  if (timeoutId) window.clearTimeout(timeoutId);
  timeoutId = window.setTimeout(() => {
    if (settled) return;
    if (!photoEl.complete || photoEl.naturalWidth <= 0) {
      if (useNext()) {
        armTimeout();
        return;
      }
      collapseToEmpty();
    }
  }, 1400);
  };

  const useNext = () => {
  while (idx < queue.length) {
    const next = queue[idx++];
    if (next && next !== photoEl.src) {
      photoEl.src = next;
      return true;
    }
  }
  return false;
  };

  const collapseToEmpty = () => {
  const hard = safeUrl('assets/food/pizza.jpg');
  if (hard && photoEl.isConnected && photoEl.src !== hard) {
    photoEl.src = hard;
    settled = true;
    return;
  }

  const wrap = photoEl.closest('.bear-swipe-photo-wrap');
  if (wrap) {
    photoEl.remove();
    if (!wrap.querySelector('.bear-swipe-photo-empty')) {
      const empty = document.createElement('div');
      empty.className = 'bear-swipe-photo-empty';
      empty.innerHTML = '<span>Loading tasty photo...</span>';
      wrap.prepend(empty);
    }
  }
  };

  armTimeout();

  photoEl.addEventListener('load', () => {
  if (photoEl.naturalWidth > 0) {
    settled = true;
    if (timeoutId) window.clearTimeout(timeoutId);
  }
  });

  photoEl.addEventListener('error', () => {
  if (useNext()) {
    armTimeout();
    return;
  }
  collapseToEmpty();
  });
}

function attachBearSwipeDragHandlers (cardEl) {
  if (!cardEl || cardEl.dataset.dragBound === '1') return;

  const isBlockedTarget = target => target?.closest?.('button, a, input, textarea, select, [data-swipe-details], [data-swipe-directions]');

  const startDrag = (x, y, id) => {
  _swipeDragState.active = true;
  _swipeDragState.pointerId = id;
  _swipeDragState.startX = x;
  _swipeDragState.startY = y;
  _swipeDragState.dx = 0;
  _swipeDragState.dy = 0;
  _swipeDragState.moved = false;
  cardEl.classList.add('is-dragging');
  cardEl.style.transition = 'none';
  };

  const moveDrag = (x, y, id) => {
  if (!_swipeDragState.active || _swipeDragState.pointerId !== id) return;
  const dx = x - _swipeDragState.startX;
  const dy = y - _swipeDragState.startY;

  _swipeDragState.dx = dx;
  _swipeDragState.dy = dy;
  _swipeDragState.moved = Math.abs(dx) > 6 || Math.abs(dy) > 6;

  if (Math.abs(dx) < Math.abs(dy) * 0.9) return;

  const rotation = Math.max(-10, Math.min(10, dx * SWIPE_DRAG_ROTATION_FACTOR));
  cardEl.style.transform = `translateX(${dx}px) rotate(${rotation}deg)`;
  cardEl.style.setProperty('--swipe-dx', `${dx}px`);
  cardEl.dataset.dragDir = dx > 14 ? 'right' : dx < -14 ? 'left' : '';
  };

  const endDrag = id => {
  if (!_swipeDragState.active || _swipeDragState.pointerId !== id) return;

  const dx = _swipeDragState.dx;
  const dy = _swipeDragState.dy;
  const wasDrag = _swipeDragState.moved;
  const horizontalIntent = Math.abs(dx) > Math.abs(dy) * 0.9;

  cardEl.classList.remove('is-dragging');
  cardEl.style.transition = '';

  _swipeDragState.active = false;
  _swipeDragState.pointerId = null;

  if (wasDrag && horizontalIntent && Math.abs(dx) >= SWIPE_DRAG_THRESHOLD_PX) {
    animateBearSwipeThrow(cardEl, dx > 0 ? 'yes' : 'no');
    return;
  }

  if (wasDrag) _swipeGestureIgnoreClickUntil = Date.now() + 180;

  cardEl.classList.add('swipe-snap-back');
  window.setTimeout(() => {
    cardEl.classList.remove('swipe-snap-back');
    resetBearSwipeDragVisual(cardEl);
  }, 180);
  };

  cardEl.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (isBlockedTarget(e.target)) return;
  startDrag(e.clientX, e.clientY, `ptr-${e.pointerId}`);
  try { cardEl.setPointerCapture?.(e.pointerId); } catch (_) {}
  });
  cardEl.addEventListener('pointermove', e => moveDrag(e.clientX, e.clientY, `ptr-${e.pointerId}`));
  cardEl.addEventListener('pointerup', e => endDrag(`ptr-${e.pointerId}`));
  cardEl.addEventListener('pointercancel', e => endDrag(`ptr-${e.pointerId}`));

  cardEl.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  if (isBlockedTarget(e.target)) return;
  startDrag(e.clientX, e.clientY, 'mouse');
  });
  window.addEventListener('mousemove', e => moveDrag(e.clientX, e.clientY, 'mouse'));
  window.addEventListener('mouseup', () => endDrag('mouse'));

  cardEl.addEventListener('touchstart', e => {
  if (isBlockedTarget(e.target)) return;
  const t = e.touches?.[0];
  if (!t) return;
  startDrag(t.clientX, t.clientY, 'touch');
  }, { passive: true });
  cardEl.addEventListener('touchmove', e => {
  const t = e.touches?.[0];
  if (!t) return;
  moveDrag(t.clientX, t.clientY, 'touch');
  }, { passive: true });
  cardEl.addEventListener('touchend', () => endDrag('touch'));

  cardEl.dataset.dragBound = '1';
}

function renderBearSwipeCard () {
  const cardEl = document.getElementById('bear-swipe-card');
  const moduleEl = document.getElementById('bear-swipe-home');
  if (!cardEl || !moduleEl) return;

  const deck = state.swipeDeck || [];
  const idx = state.swipeIndex || 0;
  if (!deck.length || idx >= deck.length) {
  cardEl.innerHTML = `<div class="bear-swipe-empty">\n      <div class="bear-swipe-empty-title">Out of cards, cub boss.</div>\n      <div class="bear-swipe-empty-sub">Hit New Stack and we will keep the snack hunt going.</div>\n    </div>`;
  setBearSwipeJoke('That stack was un-bear-lievably fast. New stack?');
  return;
  }

  const item = deck[idx];
  const isMoodDeck = item.source === 'mood';
  const hiddenName = isMoodDeck ? 'Mystery craving vibe' : (item.source === 'saved' ? 'Saved mystery snack' : 'Nearby mystery snack');
  const reveal = !!state.swipeReveal;
  const progress = `${idx + 1}/${deck.length}`;
  const swipePhoto = pickBearSwipePhotoUrl(item, idx);
  const hasSwipePhoto = !!swipePhoto;
  const revealPrompt = 'Swipe left or right to train your cravings.';
  const detailPrompt = 'Swipe yes/no to train your cravings.';

  cardEl.innerHTML = `<div class="bear-swipe-photo-wrap">\n      ${hasSwipePhoto
    ? `<img class="bear-swipe-photo" src="${swipePhoto}" alt="${escHtml(item.cuisineLabel || 'Food photo')}" loading="lazy" />`
    : `<div class="bear-swipe-photo-empty"><span>Loading tasty photo...</span></div>`}\n      <div class="bear-swipe-topline">\n        <span class="bear-swipe-chip">${escHtml(item.cuisineLabel)}</span>\n        <span class="bear-swipe-chip alt">${escHtml(progress)}</span>\n      </div>\n    </div>\n    <div class="bear-swipe-content">\n      <div class="bear-swipe-name ${reveal ? 'revealed' : 'hidden'}">${escHtml(reveal ? item.name : hiddenName)}</div>\n      <div class="bear-swipe-meta">${reveal
      ? (isMoodDeck
        ? 'Mood-only swipe deck: tune your appetite first, then pick a place.'
        : (item.isSaved ? 'Saved in your den. Tap details for full info.' : 'Tap details for full info. Location stays hidden here.'))
      : revealPrompt}</div>\n      ${reveal && !isMoodDeck ? `<div class="bear-swipe-reveal-row">\n          <button class="btn-sm btn-secondary" data-swipe-details="1" type="button">Details</button>\n          <button class="btn-sm btn-orange" data-swipe-directions="1" type="button">Directions</button>\n        </div>` : `<div class="bear-swipe-secret">${escHtml(detailPrompt)}</div>`}\n    </div>`;

  cardEl.classList.toggle('is-revealed', reveal);

  cardEl.onclick = e => {
  if (Date.now() < _swipeGestureIgnoreClickUntil) return;
  if (e.target?.closest?.('button, a, input, textarea, select, [data-swipe-details], [data-swipe-directions]')) return;
  if (!state.swipeReveal) revealBearSwipeCard();
  triggerBearSwipeParty(cardEl);
  };

  const photoEl = cardEl.querySelector('.bear-swipe-photo');
  bindBearSwipePhotoFallbacks(photoEl, item);
  photoEl?.addEventListener('click', e => {
  e.stopPropagation();
  if (Date.now() < _swipeGestureIgnoreClickUntil) return;
  if (!state.swipeReveal) revealBearSwipeCard();
  triggerBearSwipeParty(cardEl);
  });

  cardEl.querySelector('[data-swipe-details]')?.addEventListener('click', e => {
  e.stopPropagation();
  openSwipeChoiceDetails(item);
  });

  cardEl.querySelector('[data-swipe-directions]')?.addEventListener('click', e => {
  e.stopPropagation();
  openDirectionsForSwipeItem(item);
  });

  attachBearSwipeDragHandlers(cardEl);

  if (isMoodDeck) prefetchMoodSwipePhotos(idx);
}

function nextBearSwipeCard (reaction = '') {
  const deck = state.swipeDeck || [];
  const idx = state.swipeIndex || 0;
  const item = deck[idx];

  if (item && (reaction === 'yes' || reaction === 'no')) {
  recordSwipePreference(item, reaction);
  }

  if (reaction === 'yes' && item) {
  state.swipeLikes = (state.swipeLikes || []).concat([{ key: item.key, ts: Date.now() }]).slice(-50);
  }
  if (reaction === 'yes' || reaction === 'no') {
  setBearSwipeJoke(pickRandom(BEAR_REACTION_COPY[reaction] || BEAR_SWIPE_JOKES));
  }

  if (reaction === 'no' && item?.cuisine) {
  const blocked = normalizeMoodTermKey(item.cuisine);
  state.swipeDeck = deck.filter((d, i) => {
    if (i <= idx) return true;
    return normalizeMoodTermKey(d.cuisine) !== blocked;
  });
  }

  state.swipeIndex = idx + 1;
  state.swipeReveal = false;
  renderBearSwipeCard();
}

function revealBearSwipeCard () {
  const deck = state.swipeDeck || [];
  if (!deck.length || state.swipeIndex >= deck.length) return;
  if (state.swipeReveal) return;
  state.swipeReveal = true;
  setBearSwipeJoke('Reveal unlocked. Bear in mind: calories are emotional math.');
  renderBearSwipeCard();
}

function renderBearSwipeHomeFromElements (elements = []) {
  // Bear Swipe v2 (bear-swipe.js) owns the home card now.
  if (window.BearSwipe) { window.BearSwipe.init(); return; }
  const mod = document.getElementById('bear-swipe-home');
  if (!mod) return;
  const savedRows = (state.restaurants || []).slice(0, 24);
  const deck = buildMoodSwipeDeck(elements, savedRows);
  if (!deck.length) {
  hideBearSwipeHome();
  return;
  }
  mod.classList.remove('hidden');
  state.swipeDeck = deck;
  state.swipeIndex = 0;
  state.swipeReveal = false;
  renderBearSwipeCard();
  setBearSwipeJoke();
}

function renderBearSwipeHomeFromSaved (savedRows = []) {
  // Bear Swipe v2 (bear-swipe.js) owns the home card now.
  if (window.BearSwipe) { window.BearSwipe.init(); return; }
  const mod = document.getElementById('bear-swipe-home');
  if (!mod) return;
  const deck = buildMoodSwipeDeck([], savedRows);
  if (!deck.length) {
  hideBearSwipeHome();
  return;
  }
  mod.classList.remove('hidden');
  state.swipeDeck = deck;
  state.swipeIndex = 0;
  state.swipeReveal = false;
  renderBearSwipeCard();
  setBearSwipeJoke('Mood deck loaded. Trust your paws.' );
}

function initBearSwipeHome () {
  // Bear Swipe v2 (bear-swipe.js) owns the home card now.
  if (window.BearSwipe) { window.BearSwipe.init(); return; }
  const mod = document.getElementById('bear-swipe-home');
  const card = document.getElementById('bear-swipe-card');
  const noBtn = document.getElementById('bear-swipe-no-btn');
  const yesBtn = document.getElementById('bear-swipe-yes-btn');
  const refreshBtn = document.getElementById('bear-swipe-refresh-btn');
  if (!mod || !card || !noBtn || !yesBtn || !refreshBtn) return;
  if (mod.dataset.bound === '1') return;

  card.addEventListener('click', () => {
  if (Date.now() < _swipeGestureIgnoreClickUntil) return;
  if (!state.swipeReveal) {
    revealBearSwipeCard();
    return;
  }
  triggerBearSwipeParty(card);
  });
  card.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (Date.now() < _swipeGestureIgnoreClickUntil) return;
    if (!state.swipeReveal) revealBearSwipeCard();
    else triggerBearSwipeParty(card);
    return;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    animateBearSwipeThrow(card, 'no');
    return;
  }
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    animateBearSwipeThrow(card, 'yes');
  }
  });
  noBtn.addEventListener('click', () => {
  if (Date.now() < _swipeGestureIgnoreClickUntil) return;
  animateBearSwipeThrow(card, 'no');
  });
  yesBtn.addEventListener('click', () => {
  if (Date.now() < _swipeGestureIgnoreClickUntil) return;
  animateBearSwipeThrow(card, 'yes');
  });
  refreshBtn.addEventListener('click', () => {
  if (_homeDiscCache?.elements?.length) {
    renderBearSwipeHomeFromElements(_homeDiscCache.elements);
    return;
  }
  const localRows = (state.restaurants || [])
    .map(r => ({ ...r, _distMeters: distOf(r) }))
    .filter(r => Number.isFinite(r._distMeters) && r._distMeters <= getNearbyRadiusMeters())
    .sort((a, b) => a._distMeters - b._distMeters);
  renderBearSwipeHomeFromSaved(localRows);
  });

  mod.dataset.bound = '1';
}

// ── Cave of the Day: today's stop in the daily rotation ──
// Fetched from api/cave-of-the-day (a daily rotation through every
// public cave, friends first: when we know the viewer's own public
// handle, it rides along so their friends' caves lead their
// rotation). The card first renders before sign-in has settled, so
// the load waits for sign-in (bounded, the same settled test the
// profile setup uses) before asking for the handle - without the
// wait every viewer silently got the shared rotation. A sign-in
// that lands after the card loaded refreshes it with the handle
// via window.refreshCaveOfTheDayHome (the post-sign-in batch in
// firebase.js calls it). The card in app.html already holds the
// Connie fallback, so a failed fetch just leaves that in place —
// the slot is never empty.
let _caveOfTheDayLoaded = false;
let _caveOfTheDayFor = null; // handle the card was fetched for ('' = shared rotation)
async function _caveOfTheDayHandle () {
  try {
    if (typeof myShareLink === 'function') {
      const m = String(await myShareLink()).match(/@([a-z0-9_]{3,20})$/i);
      if (m) return m[1].toLowerCase();
    }
  } catch { /* no handle: the shared rotation */ }
  return '';
}
function _paintCaveOfTheDay (d) {
  if (!d || !d.handle) return;
  const link = document.getElementById('cave-of-the-day-link');
  const img = document.getElementById('cave-of-the-day-img');
  const name = document.getElementById('cave-of-the-day-name');
  const meta = document.getElementById('cave-of-the-day-meta');
  if (link) link.href = d.url || ('/@' + d.handle);
  if (img && d.scene) { img.src = '/assets/caves/' + d.scene; img.alt = (d.themeLabel || 'Cave') + ' — Cave of the Day'; }
  if (name) name.textContent = d.caveName || (d.name + "'s " + (d.themeLabel || 'cave'));
  if (meta) meta.textContent = d.votes > 0
    ? d.votes + (d.votes === 1 ? ' person loves this cave today' : ' people love this cave today')
    : "Today's featured cave — go say hi";
}
async function _loadCaveOfTheDay (waitForSignIn) {
  if (waitForSignIn) {
    // Sign-in settles a beat after first paint; a short bounded wait
    // lets a signed-in viewer's own handle ride along. A stalled
    // sign-in just falls back to the shared rotation.
    for (let w = 0; w < 40 && !(window._ftbAuthReady && !window._ftbAccountSwitching && window._ftbUid !== undefined); w++) await new Promise(r => setTimeout(r, 100));
  }
  const handle = await _caveOfTheDayHandle();
  const r = await fetch(handle ? '/api/cave-of-the-day?for=' + encodeURIComponent(handle) : '/api/cave-of-the-day');
  const d = r.ok ? await r.json() : null;
  if (d && d.handle) { _caveOfTheDayFor = handle; _paintCaveOfTheDay(d); }
  return d;
}
function renderCaveOfTheDayHome () {
  const section = document.getElementById('cave-of-the-day-home');
  if (!section || _caveOfTheDayLoaded) return;
  _caveOfTheDayLoaded = true;
  section.classList.remove('hidden');
  _loadCaveOfTheDay(true).catch(() => { /* the Connie fallback stays in place */ });
}
// Sign-in landed after the card loaded with the shared rotation:
// refetch with the viewer's handle so their friends lead.
window.refreshCaveOfTheDayHome = async () => {
  if (!_caveOfTheDayLoaded || _caveOfTheDayFor) return;
  try { await _loadCaveOfTheDay(false); } catch { /* the shared pick stays */ }
};

function initHomeDiscoverySection () {
  const list = document.getElementById('nearby-home-list');
  if (!list) return;
  initBearSwipeHome();
  renderTodayStatusRow();
  renderTodayVibeRow();
  stageHomeModules();
  renderCaveOfTheDayHome();
  if (typeof renderMyCaveHome === 'function') renderMyCaveHome();
  if (typeof renderHomeHero === 'function') renderHomeHero();
  if (typeof renderDailyChallengeHome === 'function') renderDailyChallengeHome();
  renderForYouHome();
  renderWeeklyRecapHome();
  renderMoodPicksHome();
  if (state.userLat && state.userLng) {
  loadHomeDiscovery();
  } else {
  const savedRows = (state.restaurants || [])
    .slice()
    .sort((a, b) => (Number(b.myRating || 0) - Number(a.myRating || 0)) || (Number(b.googleRating || 0) - Number(a.googleRating || 0)))
    .slice(0, 12);
  if (savedRows.length) {
    renderBearSwipeHomeFromSaved(savedRows);
  } else {
    hideBearSwipeHome();
  }
  // Show teaser CTA when location is not yet enabled
  list.innerHTML = `<div class="nearby-home-teaser" id="nearby-home-teaser">
    <div class="nearby-home-teaser-icon"></div>
    <div class="nearby-home-teaser-body">
      <div class="nearby-home-teaser-title">Sniff what is near your cave right now</div>
      <div class="nearby-home-teaser-sub">Real restaurants within ${getNearbyRadiusMiles()} mile${getNearbyRadiusMiles() === 1 ? '' : 's'} and exactly zero unbearable decisions.</div>
    </div>
    <button class="btn-sm btn-orange nearby-home-teaser-btn" id="nearby-teaser-enable-btn">Enable</button>
  </div>`;
  document.getElementById('nearby-teaser-enable-btn')?.addEventListener('click', enableLocation);
  }
}

async function loadHomeDiscovery () {
  if (!state.userLat || !state.userLng) return;
  const section = document.getElementById('home-discovery');
  const list    = document.getElementById('nearby-home-list');
  if (!section || !list) return;
  section.classList.remove('hidden');

  // Serve from cache if fresh
  if (_homeDiscCache && Date.now() - _homeDiscCacheTime < HOME_DISC_TTL) {
  renderTodayStatusRow();
  renderTodayVibeRow();
  renderHomeDiscovery(_homeDiscCache);
  renderBearSwipeHomeFromElements(_homeDiscCache.elements || []);
  renderForYouHome();
  renderWeeklyRecapHome();
  renderMoodPicksHome();
  loadAiRec(_homeDiscCache);
  return;
  }

  // If cache is stale, still render it immediately for instant UX while refreshing.
  if (_homeDiscCache?.elements?.length) {
  renderTodayStatusRow();
  renderTodayVibeRow();
  renderHomeDiscovery(_homeDiscCache);
  renderBearSwipeHomeFromElements(_homeDiscCache.elements || []);
  renderForYouHome();
  renderWeeklyRecapHome();
  renderMoodPicksHome();
  loadAiRec(_homeDiscCache);
  }

  list.innerHTML = `
  <div class="home-skeleton home-skeleton-title"></div>
  <div class="home-skeleton home-skeleton-row"></div>
  <div class="home-skeleton home-skeleton-row"></div>
  `;
  try {
  const { userLat: lat, userLng: lng } = state;
  const radiusMeters = Math.round(getNearbyRadiusMeters());
  // The strip keeps the 24 closest spots, which in a city are a mile or two
  // away. Querying the full 25-mile radius first was slow and is what busy
  // servers drop, so start close and widen only when that comes up short.
  const fetchWithin = r => fetchOverpassElements(
    `[out:json][timeout:20];(node["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream)$"](around:${r},${lat},${lng});way["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream)$"](around:${r},${lat},${lng}););out center 80;`,
    { timeoutMs: 9000, nominatimFallback: true, lat, lng, radiusMeters: r, limit: 80 });
  const nearRadius = Math.min(radiusMeters, 4828);
  let elementsRaw = await fetchWithin(nearRadius).catch(err => { if (nearRadius >= radiusMeters) throw err; return []; });
  if (nearRadius < radiusMeters && (elementsRaw || []).filter(isCredibleFoodVenue).length < 8) {
    elementsRaw = await fetchWithin(radiusMeters).catch(err => { if (elementsRaw?.length) return elementsRaw; throw err; });
  }
  const raw = (elementsRaw || []).filter(isCredibleFoodVenue);
  const withDist = raw.map(el => {
    const elLat = el.lat ?? el.center?.lat;
    const elLon = el.lon ?? el.center?.lon;
    const d = (elLat != null && elLon != null) ? haversine(lat, lng, elLat, elLon) : Infinity;
    return { ...el, _dist: d };
  }).filter(el => Number.isFinite(el._dist) && el._dist <= radiusMeters)
    .sort((a, b) => a._dist - b._dist)
    .slice(0, 24);

  _homeDiscCache = { elements: withDist, lat, lng };
  _homeDiscCacheTime = Date.now();
  renderCuisineFilter(); // nearby cuisines join the filter
  renderTodayStatusRow();
  renderTodayVibeRow();
  renderHomeDiscovery(_homeDiscCache);
  renderBearSwipeHomeFromElements(withDist);
  renderForYouHome();
  renderWeeklyRecapHome();
  renderMoodPicksHome();
  loadAiRec(_homeDiscCache);
  } catch (err) {
  renderNearbyHomeFallback(err);
  }
}

function renderNearbyHomeFallback (err = null) {
  const list = document.getElementById('nearby-home-list');
  if (!list) return;
  const radiusMeters = getNearbyRadiusMeters();
  const radiusMiles = getNearbyRadiusMiles();

  const localFallback = (state.restaurants || [])
  .map(r => ({ ...r, _distMeters: distOf(r) }))
  .filter(r => Number.isFinite(r._distMeters) && r._distMeters <= radiusMeters)
  .sort((a, b) => a._distMeters - b._distMeters)
  .slice(0, 5);

  if (localFallback.length) {
  renderBearSwipeHomeFromSaved(localFallback);
  const cards = localFallback.map((r, idx) => {
    const priceLevel = verifiedPriceLevel(r);
    const popularity = nearbyPopularityLabel(r._distMeters, r);
    const photoPick = pickRealRestaurantPhoto({ savedRestaurant: r, cuisine: r.cuisine, amenity: 'restaurant', width: 960, height: 960 });
    return {
      key: `saved-${r.id || idx}`,
      name: r.name,
      cuisine: r.cuisine,
      amenity: 'restaurant',
      photoUrl: photoPick.url,
      distMeters: r._distMeters,
      lat: Number.isFinite(r.lat) ? Number(r.lat) : null,
      lon: Number.isFinite(r.lng) ? Number(r.lng) : null,
      address: r.address || '',
      website: r.website || '',
      priceLevel,
      popularity,
      isSaved: true,
      restaurantId: r.id,
      savedRestaurant: r,
    };
  });
  setNearbyCards(cards, {
    banner: `Live lookup is busy, so your bear assistant is foraging in saved places within ${radiusMiles} mile${radiusMiles === 1 ? '' : 's'}.`,
  });
  return;
  }

  hideBearSwipeHome();

  list.innerHTML = err?.name === 'AbortError'
  ? '<div class="nearby-home-loading">Nearby search took a quick hibernation break. Try again in a moment.</div>'
  : '<div class="nearby-home-loading">Nearby live results are temporarily unavailable, but your saved den is still open for business.</div>';
}

function renderHomeDiscovery ({ elements }) {
  const list = document.getElementById('nearby-home-list');
  elements = (elements || []).filter(isCredibleFoodVenue);
  const cuisineWanted = cuisineFilterKey(state.filter?.cuisine);
  if (cuisineWanted && elements.length) {
  const matching = elements.filter(el => cuisineFilterKey(el.tags?.cuisine) === cuisineWanted);
  if (!matching.length) {
    if (list) list.innerHTML = `<div class="nearby-home-loading">No ${escHtml(cuisineFilterLabel(cuisineWanted))} spots nearby yet. <button type="button" class="btn-ghost btn-sm" onclick="clearFilters()">Show all</button></div>`;
    return;
  }
  elements = matching;
  }
  if (!list || !elements.length) {
  hideBearSwipeHome();
  if (list) {
    const miles = getNearbyRadiusMiles();
    list.innerHTML = `<div class="nearby-home-loading">No nearby spots found within ${miles} mile${miles === 1 ? '' : 's'} yet. The bear keeps looking.</div>`;
  }
  return;
  }
  const savedNames = new Set(state.restaurants.map(r => normalizeName(r.name)));
  const cards = elements.map((el, idx) => {
  const tags    = el.tags || {};
  const name    = tags.name || 'Unknown';
  const isSaved = savedNames.has(normalizeName(name));
  const cuisine = (tags.cuisine || '').split(';')[0];
  const amenity = tags.amenity || 'restaurant';
  const savedRestaurant = isSaved
    ? state.restaurants.find(r => normalizeName(r.name) === normalizeName(name)) || null
    : null;
  const photoPick = pickRealRestaurantPhoto({ savedRestaurant, tags, cuisine, amenity, width: 960, height: 960 });
  const priceLevel = verifiedPriceLevel(savedRestaurant);
  const popularity = nearbyPopularityLabel(el._dist, savedRestaurant);
  return {
    key: `live-${el.id || idx}`,
    name,
    cuisine,
    amenity,
    // Live nearby cards should stay food-forward; avoid generic place/building shots.
    photoUrl: isSaved ? photoPick.url : '',
    distMeters: el._dist,
    lat: Number.isFinite(el.lat ?? el.center?.lat) ? Number(el.lat ?? el.center?.lat) : null,
    lon: Number.isFinite(el.lon ?? el.center?.lon) ? Number(el.lon ?? el.center?.lon) : null,
    address: [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean).join(' '),
    website: cleanVenueWebsite(tags.website || tags['contact:website'] || tags.url || ''),
    priceLevel,
    popularity,
    isSaved,
    restaurantId: savedRestaurant?.id || '',
    savedRestaurant,
  };
  });
  setNearbyCards(cards.filter(card => isCredibleVenueName(card.name)));
}

// Today's pick for everyone: Decision Mode's scoring (meal time, open now,
// cravings, friends, weather) picks one saved spot and says why. Kept for the
// rest of the meal so it doesn't reshuffle on every render.
// `reroll` swaps in another of the top three (the refresh button).
// Bear Swipe's latest "Tonight you're craving …", good for a few hours.
const SWIPE_CRAVING_TTL = 6 * 3600000;
const CRAVING_MATCH = {
  american: /american|burger|diner|bbq|barbecue|steak|wings|chicken|sandwich|grill|southern|hot dog/,
  southern: /southern|soul|cajun|creole|fried chicken|bbq|barbecue/,
  bbq: /bbq|barbecue|smokehouse|brisket/,
  mexican: /mexican|taco|tex-?mex|burrito|taqueria|birria/,
  'latin american': /latin|peruvian|cuban|brazilian|colombian|salvadoran|venezuelan|argentin|mexican/,
  japanese: /japanese|sushi|ramen|izakaya|udon|teriyaki/,
  chinese: /chinese|dim sum|szechuan|sichuan|cantonese|dumpling/,
  vietnamese: /vietnamese|pho|banh mi/,
  indian: /indian|curry|nepal|pakistani|tandoor/,
  'middle eastern': /middle eastern|lebanese|mediterranean|falafel|shawarma|persian|kebab|halal/,
  greek: /greek|mediterranean|gyro/,
  turkish: /turkish|kebab|mediterranean/,
  italian: /italian|pizza|pasta/,
  pizza: /pizza|italian/,
  french: /french|bistro|crepe/,
  'eastern european': /eastern european|polish|russian|ukrainian|hungarian|georgian/,
  african: /african|ethiopian|nigerian|moroccan|somali/,
  seafood: /seafood|fish|oyster|poke|crab|lobster|shrimp/,
  breakfast: /breakfast|brunch|diner|pancake|waffle|cafe/,
  bakery: /bakery|pastry|donut|doughnut|bagel|bread/,
  dessert: /dessert|ice cream|gelato|bakery|donut|doughnut|frozen yogurt|sweets|cake/,
  drinks: /coffee|tea|boba|bar|juice|cafe|brewery/,
  healthy: /healthy|salad|poke|vegan|vegetarian|bowl/,
  sandwiches: /sandwich|deli|sub\b|hoagie/,
  steakhouse: /steak/,
};

function swipeCraving () {
  try {
  const c = JSON.parse(localStorage.getItem('ftb_bear_swipe_v2') || '{}').craving;
  if (c?.cuisine && Date.now() - (c.at || 0) < SWIPE_CRAVING_TTL) return c;
  } catch { /* private mode */ }
  return null;
}

function matchesCraving (cuisine, craving) {
  const key = String(craving || '').toLowerCase();
  const re = CRAVING_MATCH[key] || new RegExp(key.replace(/[^a-z ]/g, '') || '^$');
  return re.test(String(cuisine || '').toLowerCase());
}

// Your saved spots that fit a craving, open ones first, then nearest.
function savedCravingSpots (craving, limit = 3) {
  return (state.restaurants || []).filter(r => matchesCraving(r.cuisine, craving))
  .map(r => ({ r, st: openStatus(r), dist: distOf(r) }))
  .filter(x => !(x.st && !x.st.open))
  .sort((a, b) => (b.st?.open ? 1 : 0) - (a.st?.open ? 1 : 0) || a.dist - b.dist)
  .slice(0, limit)
  .map(({ r, st, dist }) => ({ id: r.id, name: r.name, cuisine: r.cuisine || '', status: st?.text || '', dist: Number.isFinite(dist) ? fmtDist(dist) : '' }));
}

// Bear Swipe just named a craving: Today's Pick follows it.
function onBearSwipeCraving () {
  if (usesAiDailyPick()) loadAiRec(_homeDiscCache || { elements: [] });
  else showLocalDailyPick();
}

function localDailyPick (now = new Date(), { reroll = false } = {}) {
  if ((state.restaurants || []).filter(nearEnoughToSuggest).length < 2) return null;
  const meal = mealtimeOf(now);
  const swipe = swipeCraving();
  const key = `ftb_daily_pick_${now.toDateString()}_${meal}${swipe ? `_${swipe.at}` : ''}`;
  let id = '';
  try { id = sessionStorage.getItem(key) || ''; } catch { /* private mode */ }
  let pick = id && !reroll ? state.restaurants.find(r => r.id === id) : null;
  let reasons = [];
  if (!pick) {
  const saved = _decisionModeState;
  _decisionModeState = { mood: meal === 'dinner' ? 'comfort' : 'quick', budget: 0, miles: 10, party: 2, with: [] };
  try {
    const shortlist = buildDecisionModeShortlist().filter(x => nearEnoughToSuggest(x.r));
    const pool = reroll ? shortlist.filter(x => x.r.id !== id) : shortlist;
    const top = reroll ? pool[Math.floor(Math.random() * pool.length)] : pool[0];
    if (top) { pick = top.r; reasons = top.reasons; }
  } finally { _decisionModeState = saved; }
  if (!pick) return null;
  try { sessionStorage.setItem(key, pick.id); } catch { /* private mode */ }
  }
  const day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const why = (reasons.length ? reasons : [pick.status === 'want-to-try' ? 'on your Want to Try list' : 'a spot you love'])
  .filter(r => !/fast decision pick|balanced overall/.test(r)).slice(0, 2).join(', ');
  return { r: pick, text: `${day} ${MEALTIME_LABEL[meal]}: ${pick.name}${why ? `. ${why.charAt(0).toUpperCase()}${why.slice(1)}.` : '.'}` };
}

