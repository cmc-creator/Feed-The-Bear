// More from Nyx Collective cross-promo (ftb-v344, Jan 1, 2027 batch).
// A quiet strip at the bottom of My Account links to the two sister
// apps. It lives on the website only: openAccountModal hides it in the
// native store apps, the same rule as the gift row, because the links
// lead out to the sister apps' websites.
const fs = require('fs');
const path = require('path');
const { check, finish } = require('./lib');
const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

check(html.includes('id="account-crosspromo"'), 'crosspromo: section exists in My Account');
check(html.includes('More from Nyx Collective'), 'crosspromo: heading present');
check(html.includes('href="https://www.nyxsurvive.com"'), 'crosspromo: NyxSurvive link present');
check(html.includes('Your Days Ready number for water, food and gear'), 'crosspromo: NyxSurvive line present');
check(html.includes('href="https://nyxmunchling.com"'), 'crosspromo: Munchling link present');
check(html.includes('Log meals, water and steps, grow your critter'), 'crosspromo: Munchling line present');
check(!html.slice(html.indexOf('id="account-crosspromo"'), html.indexOf('id="account-crosspromo"') + 1200).includes('feed-the-bear.com'), 'crosspromo: does not link to itself');
check(js.includes("getElementById('account-crosspromo')") && js.includes('isNativePlatform'), 'crosspromo: hidden in the native store apps');
check(css.includes('.account-crosspromo-title'), 'crosspromo: heading styled');
check(js.includes("const APP_BUILD = 'ftb-v346'") && sw.includes("const CACHE = 'ftb-v346'"), 'crosspromo: app.js and sw.js stamps match at ftb-v346');
check(!/—|–/.test(html.slice(html.indexOf('id="account-crosspromo"'), html.indexOf('id="account-crosspromo"') + 1200)), 'crosspromo: no em or en dashes in the strip');
finish('crosspromo');
