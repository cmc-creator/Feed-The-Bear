// Place search (api/place-info.js mode=search): the API asks Google
// for the full 20 results and ranks strong name matches first, then
// nearest inside each name tier (ftb-v257) - at the old cap of 10, a
// place literally named for the search word was crowded out by nearer
// category matches and never reached the app.
const path = require('path');
const Module = require('module');
const { check, finish } = require('./lib');

const fake = {
  apps: [1],
  auth: () => ({
    verifyIdToken: async t => {
      if (!String(t || '').startsWith('token-')) throw new Error('bad');
      return { uid: t.slice(6), email_verified: true };
    },
  }),
  firestore: () => ({
    doc: () => ({ get: async () => ({ data: () => ({}) }), set: async () => {} }),
    runTransaction: async fn => fn({
      get: async () => ({ data: () => ({}) }),
      set: () => {},
    }),
  }),
};
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fake : orig.call(this, req, ...rest); };
const placeInfo = require(path.join(__dirname, '..', 'api', 'place-info.js'));
Module._load = orig;

process.env.GOOGLE_PLACES_API_KEY = 'test-key';

// Google's order: the exact-name match 20 km away first, the nearest place last.
const GOOGLE_ORDER = [
  { id: 'far-exact', displayName: { text: 'Tacos Chiwas' }, formattedAddress: 'Far away', location: { latitude: 33.65, longitude: -111.92 }, primaryTypeDisplayName: { text: 'Mexican restaurant' }, rating: 4.8, userRatingCount: 900, priceLevel: 'PRICE_LEVEL_MODERATE' },
  { id: 'mid', displayName: { text: 'Tacos Chiwas Express' }, formattedAddress: '2 km away', location: { latitude: 33.51, longitude: -111.92 }, primaryTypeDisplayName: { text: 'Mexican restaurant' }, rating: 4.2, userRatingCount: 120, priceLevel: 'PRICE_LEVEL_INEXPENSIVE' },
  { id: 'no-coords', displayName: { text: 'Tacos Chiwas Truck' }, formattedAddress: 'Somewhere', primaryTypeDisplayName: { text: 'Food truck' }, rating: 4.0, userRatingCount: 50 },
  { id: 'near', displayName: { text: 'Tacos Chiwas Downtown' }, formattedAddress: 'Right here', location: { latitude: 33.4945, longitude: -111.9265 }, primaryTypeDisplayName: { text: 'Mexican restaurant' }, rating: 4.5, userRatingCount: 300, priceLevel: 'PRICE_LEVEL_MODERATE' },
];
let lastBody = null;
global.fetch = async () => ({
  ok: true,
  json: async () => ({ places: GOOGLE_ORDER }),
});
// Capture the request body Google sees.
const realFetch = global.fetch;
global.fetch = async (url, opts) => { lastBody = JSON.parse(opts.body); return realFetch(url, opts); };

const call = (query = {}) => new Promise(resolve => {
  const res = {
    setHeader () {},
    status (c) { this.c = c; return this; },
    json (d) { resolve({ status: this.c, data: d }); return this; },
  };
  placeInfo({ method: 'GET', query, headers: { 'x-ftb-token': 'token-testUid12345', 'x-forwarded-for': '1.2.3.4' } }, res);
});

(async () => {
  const lat = 33.4942, lng = -111.9261;
  let r = await call({ mode: 'search', q: 'tacos', lat: String(lat), lng: String(lng) });
  check(r.status === 200, 'search answers 200');
  check(lastBody && lastBody.maxResultCount === 20, `search asks Google for the full 20 (got ${lastBody?.maxResultCount})`);
  const names = (r.data.places || []).map(p => p.placeId);
  check(JSON.stringify(names) === JSON.stringify(['near', 'mid', 'far-exact', 'no-coords']),
    `closest first when location is known (got ${names.join(', ')})`);
  const near = (r.data.places || [])[0] || {};
  check(near.placeId === 'near' && near.name === 'Tacos Chiwas Downtown' && near.address === 'Right here' && near.kind === 'Mexican restaurant' && near.rating === 4.5 && near.reviews === 300 && near.priceLevel === 2,
    'the response shape is unchanged (placeId, name, address, lat, lng, kind, rating, reviews, priceLevel)');

  // No location: Google's order is kept, nothing is dropped.
  r = await call({ mode: 'search', q: 'tacos' });
  check(JSON.stringify((r.data.places || []).map(p => p.placeId)) === JSON.stringify(['far-exact', 'mid', 'no-coords', 'near']),
    'without a location Google order is kept');

  // The crowding case (ftb-v257): Google's order for "cheesecake" in
  // Surprise, AZ is mostly bakeries; the place named for the query sits
  // past position 10. The stub now honors maxResultCount like Google,
  // so at the old cap the name match was cut before the API ever saw
  // it. At 20 it survives and the name tier puts it at the top, ahead
  // of nearer category matches.
  const CROWD = [
    ['twisted', 'Twisted Sugar', 33.638, -112.361], ['walmart', 'Walmart Bakery', 33.643, -112.358],
    ['cupn', "Cup'N Cake", 33.629, -112.368], ['bundt', 'Nothing Bundt Cakes', 33.611, -112.344],
    ['crumbl', 'Crumbl Cookies', 33.659, -112.381], ['coldstone', 'Cold Stone Creamery', 33.652, -112.352],
    ['baskin', 'Baskin-Robbins', 33.618, -112.395], ['dq', 'Dairy Queen', 33.601, -112.362],
    ['krispy', 'Krispy Kreme', 33.585, -112.301], ['dutch', 'Dutch Bros Coffee', 33.640, -112.402],
    ['panera', 'Panera Bread', 33.647, -112.318], ['starbucks', 'Starbucks', 33.633, -112.345],
    ['yogurt', 'Yogurtland', 33.668, -112.330], ['sprinkles', 'Sprinkles Cupcakes', 33.624, -112.339],
    ['heaven', 'Cheesecake Heaven', 33.690, -112.410], ['factory', 'The Cheesecake Factory', 33.6333, -112.2361],
  ].map(([id, name, la, ln]) => ({
    id, displayName: { text: name }, shortFormattedAddress: `${name} address`,
    location: { latitude: la, longitude: ln }, primaryTypeDisplayName: { text: 'Bakery' },
    rating: 4.4, userRatingCount: 500, priceLevel: 'PRICE_LEVEL_MODERATE', businessStatus: 'OPERATIONAL',
  }));
  global.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body); lastBody = body;
    return { ok: true, json: async () => ({ places: CROWD.slice(0, body.maxResultCount || CROWD.length) }) };
  };
  r = await call({ mode: 'search', q: 'cheesecake', lat: '33.63', lng: '-112.37' });
  const crowdNames = (r.data.places || []).map(p => p.name);
  check(crowdNames.includes('The Cheesecake Factory'), 'a name match past the old cap of 10 now reaches the app');
  check(crowdNames.indexOf('The Cheesecake Factory') <= 1 && crowdNames.indexOf('Cheesecake Heaven') <= 1,
    `exact name matches rank at the top (got ${crowdNames.slice(0, 3).join(' | ')})`);
  check(crowdNames.length === 16, `category matches are still returned behind them (got ${crowdNames.length})`);

  // Short queries are still rejected.
  r = await call({ mode: 'search', q: 'ta', lat: String(lat), lng: String(lng) });
  check(r.status === 400 && (r.data.places || []).length === 0, 'a query under 3 letters is rejected');

  finish('placesearch');
})();
