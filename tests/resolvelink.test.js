// The name behind a shared link (api/resolve-link.js): a bot-check
// page is not a restaurant. Cloudflare answers the server fetcher with
// its challenge page ("Just a moment..."), and that string was landing
// in the add form as the place's name (Connie, 2026-12-06).
const { check, finish } = require('./lib');
// The handler's guard pulls firebase-admin at load; stub it like
// linkspot.test.js does - only the pure name functions are exercised.
const Module = require('module');
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'firebase-admin' ? {} : realLoad.call(this, req, ...rest); };
const { nameFromTitle, isChallengeTitle, nameFromPlacesByDomain } = require('../api/resolve-link');
Module._load = realLoad;

check(nameFromTitle('Just a moment...') === '', 'a Cloudflare challenge title yields no name');
check(nameFromTitle('Attention Required! | Cloudflare') === '', 'an Attention Required title yields no name');
check(nameFromTitle('Access Denied') === '', 'an access denied title yields no name');
check(nameFromTitle('Please verify you are a human') === '', 'a verify title yields no name');
check(isChallengeTitle('Checking your browser before accessing example.com') === true, 'browser-check titles are flagged');
check(isChallengeTitle("Cooper's Hawk Winery & Restaurant") === false, 'a real restaurant name is not flagged');
check(nameFromTitle("Luigi's - Pizza & Pasta") === "Luigi's", 'a normal title still resolves to the brand');
check(nameFromTitle('Newsletter - September 2045 | Cooper\'s Hawk') === "Cooper's Hawk", 'a piped title still resolves to the site name');

(async () => {
  // Places fallback: the business is named by its own web address,
  // and only when the place's website domain matches exactly.
  process.env.GOOGLE_PLACES_API_KEY = 'test-key';
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    const q = JSON.parse(opts.body).textQuery;
    check(/hightideseafoodbar\.com goodyear/.test(q), `the Places query carries the domain and the city path (${q})`);
    return { ok: true, json: async () => ({ places: [
      { displayName: { text: 'Some Other Place' }, websiteUri: 'https://other.example.com/', formattedAddress: '1 Nowhere Rd' },
      { displayName: { text: 'High Tide Seafood Bar & Grill' }, websiteUri: 'https://www.hightideseafoodbar.com/', formattedAddress: '123 Main St, Goodyear, AZ' },
    ] }) };
  };
  const hit = await nameFromPlacesByDomain('https://www.hightideseafoodbar.com/goodyear');
  check(hit.name === 'High Tide Seafood Bar & Grill' && /Goodyear/.test(hit.address), 'a domain-matched place names the business');
  global.fetch = async () => ({ ok: true, json: async () => ({ places: [
    { displayName: { text: 'Unrelated' }, websiteUri: 'https://nope.example.com/', formattedAddress: '' },
  ] }) });
  const miss = await nameFromPlacesByDomain('https://www.hightideseafoodbar.com/goodyear');
  check(miss.name === '', 'no domain match means no name, never a wrong one');
  global.fetch = realFetch;
  delete process.env.GOOGLE_PLACES_API_KEY;
  finish('resolvelink');
})();
