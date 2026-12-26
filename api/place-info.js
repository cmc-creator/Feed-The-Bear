/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: Place Info (Google Places)
   ════════════════════════════════════════════════════════════
   GET /api/place-info?name=&lat=&lng=&address=
   Returns the Google rating, review count, price level, opening
   hours, phone, website and Maps link for one restaurant.

   Uses the same GOOGLE_PLACES_API_KEY as restaurant-image.js.
   Responses are cached at the CDN for a week, and the app keeps
   them on the saved spot, so each place is looked up rarely.
   ════════════════════════════════════════════════════════════ */

const { guard, planOf } = require('./_guard');
const { overLimit } = require('./_limit');

const FIELDS = [
  'places.id', 'places.displayName', 'places.location', 'places.formattedAddress', 'places.rating', 'places.userRatingCount',
  'places.priceLevel', 'places.regularOpeningHours', 'places.nationalPhoneNumber',
  'places.websiteUri', 'places.googleMapsUri', 'places.businessStatus',
].join(',');

const PRICE = { PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };
const STOP = ['the', 'and', 'restaurant', 'cafe', 'bar', 'grill', 'kitchen', 'eatery', 'co'];

// Rate limits live in the database, so they hold across server restarts (_limit.js).

const tokens = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t && !STOP.includes(t));

function nameScore (a, b) {
  const want = tokens(a);
  const got = tokens(b);
  if (!want.length || !got.length) return 0;
  return want.filter(t => got.includes(t)).length / want.length;
}

function metersBetween (lat1, lng1, lat2, lng2) {
  const rad = d => d * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

function safeHttpUrl (value) {
  try {
    const u = new URL(String(value || ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch { return ''; }
}

/* GET /api/place-info?mode=search&q=&lat=&lng=
   Type-ahead for Add a spot and the home search's "Nearby matches":
   up to 20 real places matching what's typed. We ask Google for the
   full 20 (its per-request max) with a 25 km location bias, because
   at 10 a place literally named for the search word was crowded out
   by category matches and never reached the app (Connie searched
   "cheesecake" in Surprise, AZ and The Cheesecake Factory, ~12 km
   away, never came back). Ranking is ours: strong name matches first
   (a place named for the query is what the user typed for), nearest
   first inside each name tier. Cached at the CDN per query and
   rounded location, so repeated searches don't hit Google again. */
const SEARCH_FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.shortFormattedAddress',
  'places.location', 'places.primaryTypeDisplayName', 'places.rating', 'places.userRatingCount', 'places.priceLevel',
  'places.businessStatus',
].join(',');

async function searchPlaces (req, res, key) {
  const q = String(req.query.q || '').trim().slice(0, 80);
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (q.length < 3) return res.status(400).json({ places: [], error: 'Type at least 3 letters' });
  const body = { textQuery: q, maxResultCount: 20 };
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 25000 } };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': SEARCH_FIELDS },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) {
      console.warn('[FTB] place-search HTTP', resp.status, (await resp.text()).slice(0, 200));
      return res.status(502).json({ places: [] });
    }
    const places = ((await resp.json())?.places || []).map(p => ({
      placeId: p.id || '',
      name: String(p.displayName?.text || '').slice(0, 80),
      address: String(p.shortFormattedAddress || p.formattedAddress || '').slice(0, 160),
      lat: Number(p.location?.latitude), lng: Number(p.location?.longitude),
      kind: String(p.primaryTypeDisplayName?.text || '').slice(0, 40),
      rating: Number(p.rating) || 0,
      reviews: Number(p.userRatingCount) || 0,
      priceLevel: PRICE[p.priceLevel] || 0,
      businessStatus: String(p.businessStatus || ''),
    })).filter(p => p.name && p.businessStatus !== 'CLOSED_PERMANENTLY');
    // Name matches first, then nearest (ftb-v257): a place whose name
    // matches the query is what the user is looking for, so it must
    // never sit behind nearer places that merely match the category.
    // nameScore is the share of query tokens found in the place name
    // (1 = every word of the query is in the name). Stable sort, so
    // equal scores keep Google's order, and inside a tier the nearest
    // wins when we know where the user is. Same shape out.
    const dist = p => (Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(p.lat) && Number.isFinite(p.lng)
      ? metersBetween(lat, lng, p.lat, p.lng) : Infinity);
    places.sort((a, b) => (nameScore(q, b.name) - nameScore(q, a.name)) || (dist(a) - dist(b)));
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
    return res.status(200).json({ places });
  } catch (err) {
    console.warn('[FTB] place-search failed:', err.message);
    return res.status(502).json({ places: [] });
  }
}

/* GET /api/place-info?mode=nearby&lat=&lng=&radius=
   The places closest to where the user is standing, for the "you are
   here" log prompt (ftb-v342). Same endpoint, same Google key and the
   same place shape as mode=search: Google's searchNearby with a small
   circle (500 m unless asked otherwise, capped at 1000 m), eating
   places only, ranked by distance - nearest first, no name games,
   because the whole point is "which place am I in". Short CDN cache:
   where you are changes faster than a typed search does. */
const NEARBY_FIELDS = SEARCH_FIELDS;
const NEARBY_TYPES = ['restaurant', 'cafe', 'bakery', 'fast_food', 'bar', 'meal_takeaway'];

async function nearbyPlaces (req, res, key) {
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ places: [], error: 'Missing location' });
  const radius = Math.min(1000, Math.max(100, parseFloat(req.query.radius) || 500));
  const body = {
    includedTypes: NEARBY_TYPES,
    maxResultCount: 20,
    rankPreference: 'DISTANCE',
    locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius } },
  };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': NEARBY_FIELDS },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) {
      console.warn('[FTB] place-nearby HTTP', resp.status, (await resp.text()).slice(0, 200));
      return res.status(502).json({ places: [] });
    }
    const places = ((await resp.json())?.places || []).map(p => ({
      placeId: p.id || '',
      name: String(p.displayName?.text || '').slice(0, 80),
      address: String(p.shortFormattedAddress || p.formattedAddress || '').slice(0, 160),
      lat: Number(p.location?.latitude), lng: Number(p.location?.longitude),
      kind: String(p.primaryTypeDisplayName?.text || '').slice(0, 40),
      rating: Number(p.rating) || 0,
      reviews: Number(p.userRatingCount) || 0,
      priceLevel: PRICE[p.priceLevel] || 0,
      businessStatus: String(p.businessStatus || ''),
    })).filter(p => p.name && p.businessStatus !== 'CLOSED_PERMANENTLY' && Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map(p => ({ ...p, distM: Math.round(metersBetween(lat, lng, p.lat, p.lng)) }))
      .sort((a, b) => a.distM - b.distM);
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=300');
    return res.status(200).json({ places });
  } catch (err) {
    console.warn('[FTB] place-nearby failed:', err.message);
    return res.status(502).json({ places: [] });
  }
}

/* GET /api/place-info?mode=reviews&id=<placeId>
   A few recent Google review texts for one place, for "What to order" on a
   spot's page (Grizzly; the app asks once a month per spot). Cached a week. */
async function placeReviews (req, res, key) {
  const id = String(req.query.id || '');
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(id)) return res.status(400).json({ reviews: [] });
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch(`https://places.googleapis.com/v1/places/${id}`, {
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'reviews' },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) {
      console.warn('[FTB] place-reviews HTTP', resp.status, (await resp.text()).slice(0, 200));
      return res.status(502).json({ reviews: [] });
    }
    const reviews = ((await resp.json())?.reviews || []).slice(0, 5).map(r => ({
      rating: Number(r.rating) || 0,
      text: String(r.originalText?.text || r.text?.text || '').slice(0, 600),
    })).filter(r => r.text);
    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
    return res.status(200).json({ reviews });
  } catch (err) {
    console.warn('[FTB] place-reviews failed:', err.message);
    return res.status(502).json({ reviews: [] });
  }
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return res.status(503).json({ found: false, error: 'Place info is not set up.' });
  const uid = await guard(req, res);
  if (!uid) return;
  if (req.query.mode === 'reviews' && await planOf(uid) !== 'grizzly') {
    return res.status(402).json({ reviews: [], error: 'Dish tips from reviews are a Grizzly feature.' });
  }
  if (req.query.mode === 'search' || req.query.mode === 'reviews' || req.query.mode === 'nearby') {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    if (await overLimit(`placeinfo:${ip}`, 60, 600)) return res.status(429).json({ places: [], reviews: [], error: 'Slow down a little.' });
    if (req.query.mode === 'search') return searchPlaces(req, res, key);
    if (req.query.mode === 'nearby') return nearbyPlaces(req, res, key);
    return placeReviews(req, res, key);
  }

  const name = String(req.query.name || '').trim().slice(0, 120);
  const address = String(req.query.address || '').trim().slice(0, 200);
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (!name) return res.status(400).json({ found: false, error: 'Missing name' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (await overLimit(`placeinfo:${ip}`, 60, 600)) return res.status(429).json({ found: false, error: 'Slow down a little.' });

  const body = { textQuery: address ? `${name}, ${address}` : name, maxResultCount: 3 };
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 3000 } };
  }

  let places = [];
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) {
      console.warn('[FTB] place-info HTTP', resp.status, (await resp.text()).slice(0, 200));
      return res.status(502).json({ found: false });
    }
    places = (await resp.json())?.places || [];
  } catch (err) {
    console.warn('[FTB] place-info failed:', err.message);
    return res.status(502).json({ found: false });
  }

  // Only trust a result that is clearly the same place: the name matches, or it sits right where the spot is saved.
  const near = p => Number.isFinite(lat) && p.location
    && metersBetween(lat, lng, p.location.latitude, p.location.longitude) < 250;
  const place = places.find(p => nameScore(name, p.displayName?.text) >= 0.6 || (near(p) && nameScore(name, p.displayName?.text) > 0));
  res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
  if (!place) return res.status(200).json({ found: false });

  const hours = place.regularOpeningHours || {};
  return res.status(200).json({
    found: true,
    placeId: place.id || '',
    name: place.displayName?.text || '',
    address: String(place.formattedAddress || '').slice(0, 200),
    lat: Number(place.location?.latitude) || null,
    lng: Number(place.location?.longitude) || null,
    rating: Number(place.rating) || 0,
    reviews: Number(place.userRatingCount) || 0,
    priceLevel: PRICE[place.priceLevel] || 0,
    hours: Array.isArray(hours.weekdayDescriptions) ? hours.weekdayDescriptions.slice(0, 7) : [],
    periods: Array.isArray(hours.periods) ? hours.periods.slice(0, 30).map(p => ({
      open: p.open ? { day: p.open.day, hour: p.open.hour, minute: p.open.minute || 0 } : null,
      close: p.close ? { day: p.close.day, hour: p.close.hour, minute: p.close.minute || 0 } : null,
    })) : [],
    phone: place.nationalPhoneNumber || '',
    businessStatus: String(place.businessStatus || ''),
    website: safeHttpUrl(place.websiteUri),
    mapsUrl: safeHttpUrl(place.googleMapsUri),
  });
};
