// ftb-v253: the service worker must only ever serve files from its own
// build's cache. A bare caches.match() searches every cache on the device,
// so after several quick builds a slow connection could be handed a mix of
// two builds (new app.js with an old friends.js) - and one function missing
// from the mix broke the share/save form: the top save button never
// appeared. Every lookup in sw.js goes through caches.open(CACHE) instead.
const fs = require('fs');
const path = require('path');
const { check, finish } = require('./lib');
const root = path.join(__dirname, '..');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
// Strip comments so the explanation above the fix is not a false positive.
const code = sw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
check(!/(^|[^.\w])caches\.match\s*\(/.test(code), 'sw.js has no bare caches.match - every lookup is scoped to the current cache');
check((code.match(/caches\.open\(CACHE\)/g) || []).length >= 3, 'sw.js opens the current cache for its fallbacks');
finish('sw-cache-scope');
