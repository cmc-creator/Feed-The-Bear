// Restaurant from a TikTok/Instagram link (api/link-spot.js), with the
// outside services faked: reads the caption, finds the place, and refuses
// to fetch sites that aren't social media.
const path = require('path');
const { check, finish } = require('./lib');

const fetched = [];
const pageUas = [];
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
  if (url === 'https://www.tiktok.com/@/video/7400000000000000003') return ttPage({ desc: 'Taco Tuesday at Chiwas Tacos 🌮 #phxfood', author: { nickname: 'phxeats' } });
  if (url === 'https://www.tiktok.com/@/video/7400000000000000004') return ttPage({ desc: 'the birria ramen everyone talks about in downtown Phoenix', author: { nickname: 'phxeats' } });
  // X: the post text comes from the public oEmbed endpoint's HTML blob.
  if (url.includes('publish.twitter.com')) return json({ author_name: 'phxeats', html: '<blockquote><p lang="en">Dinner at Tacos Chiwas in Phoenix tonight</p></blockquote>' });
  // Threads: oEmbed likewise; the link itself is on threads.com.
  if (url.includes('threads.net/api/oembed')) return json({ author_name: 'phxeats', html: '<p>Pizzeria Bianco in Phoenix, still the best margherita</p>' });
  // Facebook: read from the page's share tags.
  if (url.includes('facebook.com/')) { pageUas.push(opts.headers?.['User-Agent'] || ''); return { ok: true, status: 200, headers: { get: () => '' }, text: async () => '<meta property="og:description" content="Birria night at Tacos Chiwas, Phoenix" />' }; }
  // Yelp refuses to be read at all; only the link's slug names the place.
  if (url.includes('yelp.com')) return { ok: false, status: 403, headers: { get: () => '' }, text: async () => '' };
  if (url.startsWith('https://vm.tiktok.com/ZMgood')) return { ok: false, status: 301, headers: { get: h => (h === 'location' ? 'https://www.tiktok.com/@barrett/video/7400000000000000001?_r=1' : '') }, text: async () => '' };
  if (url.startsWith('https://vm.tiktok.com/')) return { ok: false, status: 301, headers: { get: h => (h === 'location' ? 'http://169.254.169.254/latest' : '') }, text: async () => '' };
  if (url.includes('instagram.com/p/')) return { ok: true, status: 200, headers: { get: () => '' }, text: async () => '<meta property="og:description" content="Pizzeria Bianco in Phoenix, still the best margherita" />' };
  if (url.includes('generativelanguage.googleapis.com')) {
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    let g = { name: '', city: 'Phoenix', dish: '' };
    if (/birria ramen/.test(prompt)) g = { name: '', city: 'Phoenix', dish: 'birria ramen' };
    else if (/Chiwas Tacos/.test(prompt)) g = { name: 'Chiwas Tacos', city: 'Phoenix', dish: 'tacos' };
    else if (/Zzz Unknown/.test(prompt)) g = { name: 'Zzz Unknown Eats', city: 'Phoenix', dish: '' };
    else if (/birria|Tacos Chiwas/.test(prompt)) g = { name: 'Tacos Chiwas', city: 'Phoenix', dish: 'house special' };
    else if (/Bianco/.test(prompt)) g = { name: 'Pizzeria Bianco', city: 'Phoenix', dish: 'house special' };
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(g) }] } }] });
  }
  if (url.includes('places.googleapis.com')) {
    const q = JSON.parse(opts.body).textQuery;
    placeQueries.push(q);
    if (q === 'CityOnly') return json({ places: [{ displayName: { text: 'CityOnly' }, formattedAddress: 'CityOnly, AZ, USA', location: { latitude: 33.45, longitude: -112.07 }, primaryType: 'locality', googleMapsUri: 'https://maps.google.com/?cid=2' }] });
    if (/Zzz/.test(q)) return json({ places: [] });
    // The name+city spellings miss this one; the name on its own finds it.
    if (q === 'Chiwas Tacos, Phoenix' || q === 'Chiwas Tacos restaurant, Phoenix') return json({ places: [] });
    if (q === 'birria ramen Phoenix') return json({ places: [{ id: 'pid-ramen', displayName: { text: 'Ramen Dojo' }, formattedAddress: '9 Main St, Phoenix, AZ', location: { latitude: 33.45, longitude: -112.07 }, rating: 4.5, googleMapsUri: 'https://maps.google.com/?cid=3' }] });
    if (/joes pizza/i.test(q)) return json({ places: [{ id: 'pid-joes', displayName: { text: 'Joes Pizza' }, formattedAddress: '7 Main St, Phoenix, AZ', location: { latitude: 33.45, longitude: -112.07 }, rating: 4.4, googleMapsUri: 'https://maps.google.com/?cid=4' }] });
    return json({ places: [{ id: 'pid-1', displayName: { text: q.split(',')[0] }, formattedAddress: '1 Main St, Phoenix, AZ', location: { latitude: 33.45, longitude: -112.07 }, rating: 4.7, googleMapsUri: 'https://maps.google.com/?cid=1' }] });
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
  r = await call('https://www.instagram.com/p/C1abcDEF/');
  check(r.places[0]?.name === 'Pizzeria Bianco', 'an Instagram post is read from its share tags');
  r = await call('Pizzeria Bianco downtown');
  check(r.places[0]?.name === 'Pizzeria Bianco', 'typing a name works too');
  check(r.places[0]?.placeId === 'pid-1' && /cid=1/.test(r.places[0]?.mapsUrl || ''), 'a found place carries its place id and map link');
  r = await call('https://x.com/phxeats/status/1800000000000000001');
  check(r.places[0]?.name === 'Tacos Chiwas' && fetched.some(u => u.includes('publish.twitter.com')), `an X post is read through oEmbed (${r.places[0]?.name})`);
  r = await call('https://www.threads.com/@phxeats/post/C9xyzABC');
  check(r.places[0]?.name === 'Pizzeria Bianco', `a threads.com post is read too (${r.places[0]?.name})`);
  pageUas.length = 0;
  r = await call('https://www.facebook.com/phxeats/posts/123456789');
  check(r.places[0]?.name === 'Tacos Chiwas' && pageUas.length && !/FeedTheBear/.test(pageUas[0]), `a Facebook post is read from its share tags, fetched as a browser (${r.places[0]?.name})`);
  r = await call('https://www.yelp.com/biz/joes-pizza-phoenix');
  check(r.places[0]?.name === 'Joes Pizza', `a Yelp link that refuses to be read is still found from the name in the link (${r.places[0]?.name})`);
  placeQueries.length = 0;
  r = await call('https://www.tiktok.com/@phxeats/video/7400000000000000003');
  check(r.places[0]?.name === 'Chiwas Tacos' && placeQueries[placeQueries.length - 1] === 'Chiwas Tacos', `when name+city misses, the name on its own is tried (${placeQueries.join(' | ')})`);
  r = await call('https://www.tiktok.com/@phxeats/video/7400000000000000004');
  check(r.places[0]?.name === 'Ramen Dojo', `a post that names a dish but no restaurant still finds a place (${r.places[0]?.name})`);
  r = await call('Zzz Unknown Eats');
  check(r.places.length === 0 && r.guess?.name === 'Zzz Unknown Eats' && /found the name Zzz Unknown Eats/.test(r.error), 'a name that cannot be pinned is handed back with the name, not a dead end');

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
