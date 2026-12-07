// Restaurant from a TikTok/Instagram link (api/link-spot.js), with the
// outside services faked: reads the caption, finds the place, and refuses
// to fetch sites that aren't social media.
const path = require('path');
const { check, finish } = require('./lib');

const fetched = [];
const placeQueries = [];
global.fetch = async (url, opts = {}) => {
  url = String(url);
  fetched.push(url);
  const json = data => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data), headers: { get: () => '' } });
  // TikTok: the video page's JSON (oEmbed no longer has the caption).
  const ttPage = item => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => '<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">' + JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: item } } } }) + '</script></html>' });
  if (url === 'https://www.tiktok.com/@/video/7312345678901234567') return ttPage({ desc: 'The best birria in Phoenix 🌮 @tacosch #phxfood', author: { nickname: 'phxeats' } });
  if (url === 'https://www.tiktok.com/@/video/7400000000000000001') return ttPage({ desc: 'must try 🤪 #foodtok', author: { nickname: 'barrett' }, poi: { name: 'Cocina Adamex', address: '416 N 7th Ave, Phoenix, AZ 85007', city: 'Phoenix' } });
  if (url === 'https://www.tiktok.com/@/video/7400000000000000002') return ttPage({ desc: 'The best birria in Phoenix 🌮 @tacosch #phxfood', author: { nickname: 'phxeats' }, poi: { name: 'Phoenix', address: 'Phoenix, Arizona, USA', city: '', category: 'Place and Address', ttTypeNameSuper: 'Place and Address' } });
  // A hashtags-only photo post (Connie's real 2026-12-06 share): the name
  // is nowhere in the caption, but TikTok's search hints point at it.
  if (url === 'https://www.tiktok.com/@/video/7400000000000000003') return ttPage({ desc: '#restaurantsnearme #restaurantsinaccra', author: { nickname: 'msmiami' }, suggestedWords: ['Restaurants Near Me', 'plane restaurant in accra', 'Best Restaurant'], imagePost: { images: [{ imageURL: { urlList: ['https://img.example/plane.jpg'] } }] } });
  // A photo post with no usable hint either: only the photo itself can
  // name the place (its sign).
  if (url === 'https://www.tiktok.com/@/video/7400000000000000004') return ttPage({ desc: '#foodtok #yum', author: { nickname: 'quietposter' }, suggestedWords: ['food near me'], imagePost: { images: [{ imageURL: { urlList: ['https://img.example/sign.jpg'] } }] } });
  // The 2026-12-06 production failure, replayed: the guesser names the
  // creator instead of the restaurant, and Places answers that bad guess
  // with junk that must not block the hint fallback.
  if (url === 'https://www.tiktok.com/@/video/7400000000000000005') return ttPage({ desc: 'Trying the famous plane restaurant! #accra #foodtok', author: { nickname: 'msmiami' }, suggestedWords: ['plane restaurant in accra', 'food near me'], imagePost: { images: [{ imageURL: { urlList: ['https://img.example/plane2.jpg'] } }] } });
  // Same failure with the creator's name inside the caption itself: the
  // author guard has to discard the guess before any search runs.
  if (url === 'https://www.tiktok.com/@/video/7400000000000000006') return ttPage({ desc: 'msmiami approved #restaurantsnearme #restaurantsinaccra', author: { nickname: 'msmiami' }, suggestedWords: ['plane restaurant in accra', 'Best Restaurant'] });
  if (url === 'https://img.example/plane2.jpg') return { ok: true, status: 200, headers: { get: h => (h === 'content-type' ? 'image/jpeg' : '') }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer, text: async () => '' };
  if (url === 'https://img.example/sign.jpg') return { ok: true, status: 200, headers: { get: h => (h === 'content-type' ? 'image/jpeg' : '') }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer, text: async () => '' };
  if (url.startsWith('https://vm.tiktok.com/ZMgood')) return { ok: false, status: 301, headers: { get: h => (h === 'location' ? 'https://www.tiktok.com/@barrett/video/7400000000000000001?_r=1' : '') }, text: async () => '' };
  if (url.startsWith('https://vm.tiktok.com/')) return { ok: false, status: 301, headers: { get: h => (h === 'location' ? 'http://169.254.169.254/latest' : '') }, text: async () => '' };
  if (url.includes('instagram.com/p/')) return { ok: true, status: 200, headers: { get: () => '' }, text: async () => '<meta property="og:description" content="Pizzeria Bianco in Phoenix, still the best margherita" />' };
  if (url.includes('generativelanguage.googleapis.com')) {
    const parts = JSON.parse(opts.body).contents[0].parts;
    if (parts.some(p => p.inlineData)) return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Sign Spot Diner', city: 'Accra', dish: '' }) }] } }] });
    const prompt = parts[0].text;
    if (/famous plane restaurant|msmiami approved/.test(prompt)) return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Ms Miami', city: '', dish: '' }) }] } }] });
    const name = /birria/.test(prompt) ? 'Tacos Chiwas' : /Bianco/.test(prompt) ? 'Pizzeria Bianco' : '';
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name, city: 'Phoenix', dish: name ? 'house special' : '' }) }] } }] });
  }
  if (url.includes('places.googleapis.com')) {
    const q = JSON.parse(opts.body).textQuery;
    placeQueries.push(q);
    if (q === 'plane restaurant in accra') return json({ places: [{ displayName: { text: 'La Tante DC 10 Restaurant' }, formattedAddress: 'Airport Area, Accra, Ghana', location: { latitude: 5.6, longitude: -0.17 }, rating: 4.2, userRatingCount: 900, primaryType: 'restaurant', googleMapsUri: 'https://maps.google.com/?cid=3' }] });
    // What Places really answered for the "Ms Miami" guess on 2026-12-06:
    // three confident, unrelated places (from the production log).
    if (q.startsWith('Ms Miami')) return json({ places: [
      { displayName: { text: 'Miami lounge, sports bar and restaurant' }, formattedAddress: '12 Ocean Dr, Miami, FL', location: { latitude: 25.7, longitude: -80.1 }, rating: 4.1, userRatingCount: 300, primaryType: 'restaurant', googleMapsUri: 'https://maps.google.com/?cid=4' },
      { displayName: { text: 'MS Grill & Restaurant' }, formattedAddress: '9 Palm Ave, Miami, FL', location: { latitude: 25.8, longitude: -80.2 }, rating: 4.0, userRatingCount: 120, primaryType: 'restaurant', googleMapsUri: 'https://maps.google.com/?cid=5' },
      { displayName: { text: 'MS. Q Cafe & Restaurant' }, formattedAddress: '3 Bay St, Miami, FL', location: { latitude: 25.9, longitude: -80.3 }, rating: 3.9, userRatingCount: 80, primaryType: 'restaurant', googleMapsUri: 'https://maps.google.com/?cid=6' },
    ] });
    if (q === 'CityOnly') return json({ places: [{ displayName: { text: 'CityOnly' }, formattedAddress: 'CityOnly, AZ, USA', location: { latitude: 33.45, longitude: -112.07 }, primaryType: 'locality', googleMapsUri: 'https://maps.google.com/?cid=2' }] });
    return json({ places: [{ displayName: { text: q.split(',')[0] }, formattedAddress: '1 Main St, Phoenix, AZ', location: { latitude: 33.45, longitude: -112.07 }, rating: 4.7, googleMapsUri: 'https://maps.google.com/?cid=1' }] });
  }
  throw new Error('unexpected fetch ' + url);
};
process.env.GEMINI_API_KEY = 'k';
process.env.GOOGLE_PLACES_API_KEY = 'k';
// Lookups need a signed-in member (api/_guard.js): a fake Firebase that knows one.
const Module = require('module');
const fakeAdmin = {
  apps: [1],
  auth: () => ({ verifyIdToken: async t => { if (t !== 'member-token') throw new Error('bad'); return { uid: 'member1' }; } }),
  firestore: () => ({ doc: () => ({ get: async () => ({ data: () => ({}) }), set: async () => {} }) }),
};
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fakeAdmin : realLoad.call(this, req, ...rest); };
const handler = require(path.join(__dirname, '..', 'api', 'link-spot.js'));
Module._load = realLoad;

const call = q => new Promise(resolve => {
  let status = 200;
  handler({ method: 'GET', query: { q, lat: '33.49', lng: '-111.92' }, headers: { 'x-ftb-token': 'member-token' } }, {
    status (s) { status = s; return this; }, setHeader () {}, json (d) { resolve({ status, ...d }); return this; },
  });
});

(async () => {
  let r = await call('https://www.tiktok.com/@phxeats/video/7312345678901234567');
  check(r.places[0]?.name === 'Tacos Chiwas' && /birria/.test(r.caption), `a TikTok link finds the restaurant (${r.places[0]?.name})`);
  r = await call("Check out barrett's video! #TikTok https://vm.tiktok.com/ZMgood/");
  check(r.places[0]?.name === 'Cocina Adamex' && /Adamex/.test(r.caption), `a shared TikTok short link is followed and its location tag names the place (${r.places[0]?.name})`);
  check(fetched.some(u => u === 'https://www.tiktok.com/@/video/7400000000000000001'), 'the short link resolves to the video page');
  placeQueries.length = 0;
  r = await call('https://www.tiktok.com/@phxeats/video/7400000000000000002');
  check(r.places[0]?.name === 'Tacos Chiwas' && !placeQueries.some(q => /^Phoenix,/.test(q)), `a city-tagged TikTok searches the restaurant, not the city (${r.places[0]?.name}; queries: ${placeQueries.join(' | ')})`);
  r = await call('CityOnly');
  check(r.places.length === 0 && /could not tell/.test(r.error), 'a Places answer that is only a city is not offered as a restaurant');
  r = await call('https://www.tiktok.com/@msjenny86/photo/7400000000000000003');
  check(r.places[0]?.name === 'La Tante DC 10 Restaurant', `a hashtags-only photo post is found through TikTok's search hints (${r.places[0]?.name})`);
  check(!fetched.some(u => u.includes('img.example/plane.jpg')), 'the photo is not read when a hint already found the place');
  r = await call('https://www.tiktok.com/@quietposter/photo/7400000000000000004');
  check(r.places[0]?.name === 'Sign Spot Diner' && r.guess?.name === 'Sign Spot Diner', `a photo post with no usable words is named by reading its photo (${r.places[0]?.name})`);
  fetched.length = 0;
  r = await call('https://www.tiktok.com/@msmiami/video/7400000000000000005');
  check(r.places[0]?.name === 'La Tante DC 10 Restaurant', `junk places for a creator-name guess are dropped and the hint still finds the place (${r.places.map(p => p.name).join(' | ')})`);
  check(!fetched.some(u => u.includes('img.example/plane2.jpg')), 'the photo is not read when the hint path recovers the place');
  placeQueries.length = 0;
  r = await call('https://www.tiktok.com/@msmiami/video/7400000000000000006');
  check(r.places[0]?.name === 'La Tante DC 10 Restaurant', `a guess equal to the creator's name is discarded and the hint finds the place (${r.places.map(p => p.name).join(' | ')})`);
  check(!placeQueries.some(q => q.startsWith('Ms Miami')), 'the discarded creator-name guess is never searched');
  r = await call('https://www.instagram.com/p/C1abcDEF/');
  check(r.places[0]?.name === 'Pizzeria Bianco', 'an Instagram post is read from its share tags');
  r = await call('Pizzeria Bianco downtown');
  check(r.places[0]?.name === 'Pizzeria Bianco', 'typing a name works too');

  fetched.length = 0;
  r = await call('https://evil.example.com/internal');
  check(!fetched.length && r.places.length === 0 && /not from TikTok/.test(r.error), 'other websites are never fetched');
  fetched.length = 0;
  r = await call('https://vm.tiktok.com/ZMabc123/');
  check(!fetched.some(u => u.includes('169.254')), 'a short link that redirects off the allowed sites is not followed');
  r = await call('');
  check(r.status === 400, 'an empty paste is rejected');
  finish('linkspot');
})();
