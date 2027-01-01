// Landing page store badges and Grizzly pricing (Jan 1, 2027 batch).
// No build stamp bump: app.js and sw.js stay at ftb-v343 as a matched
// pair (the app reloads itself when the two disagree), and index.html
// is network-first in sw.js, so the new landing page lands on its own.
// The iOS app has been live on the App Store since Nov 30, 2026, so the
// hero badge is a real link, not "coming soon". Grizzly shows both prices
// ($4.99/mo or $53.89/yr) wherever the landing page quotes Grizzly pricing.
// No Microsoft Store badge: there is no Feed the Bear listing there.
const fs = require('fs');
const path = require('path');
const { check, finish } = require('./lib');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

check(html.includes('href="https://apps.apple.com/app/feed-the-bear-food-diary/id6833204509"'), 'landing: App Store badge links to the live iOS listing');
check(html.includes('href="https://play.google.com/store/apps/details?id=com.feedthebear.app"'), 'landing: Google Play badge links to the live Android listing');
check(!/coming soon to the/i.test(html), 'landing: no stale "coming soon" App Store badge');
check(!/apps\.microsoft\.com|microsoft\.com\/store/i.test(html), 'landing: no Microsoft Store badge (no FTB listing exists there)');
check(html.includes('$4.99/mo or $53.89/yr'), 'landing: Grizzly pricing shows $4.99/mo or $53.89/yr');
check((html.match(/\$53\.89\/yr/g) || []).length >= 2, 'landing: the annual price appears in both the price line and the Grizzly button');
check(!/—|–/.test(html), 'landing: no em or en dashes anywhere on the page');
finish('landing');
