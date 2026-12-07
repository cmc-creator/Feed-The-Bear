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
const { nameFromTitle, isChallengeTitle } = require('../api/resolve-link');
Module._load = realLoad;

check(nameFromTitle('Just a moment...') === '', 'a Cloudflare challenge title yields no name');
check(nameFromTitle('Attention Required! | Cloudflare') === '', 'an Attention Required title yields no name');
check(nameFromTitle('Access Denied') === '', 'an access denied title yields no name');
check(nameFromTitle('Please verify you are a human') === '', 'a verify title yields no name');
check(isChallengeTitle('Checking your browser before accessing example.com') === true, 'browser-check titles are flagged');
check(isChallengeTitle("Cooper's Hawk Winery & Restaurant") === false, 'a real restaurant name is not flagged');
check(nameFromTitle("Luigi's - Pizza & Pasta") === "Luigi's", 'a normal title still resolves to the brand');
check(nameFromTitle('Newsletter - September 2045 | Cooper\'s Hawk') === "Cooper's Hawk", 'a piped title still resolves to the site name');

finish('resolvelink');
