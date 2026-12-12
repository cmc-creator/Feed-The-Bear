/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: the places on a shared list
   ════════════════════════════════════════════════════════════
   GET /api/maps-list?url=<a shared list link>
   A Google Maps list share (maps.app.goo.gl, goo.gl/maps, a
   google.com/maps list URL) carries no place names the browser
   can read itself (CORS), so the server follows the link and
   mines the names out of the page it lands on. Apple Maps
   collection links are attempted the same way; Apple's pages
   are script-only for this fetcher, so those usually come back
   blocked and the app offers paste-text instead - said plainly
   in the response, never a silent empty list.

   Signed-in members only (the usual guard), IP rate limited,
   https only, every redirect hop re-checked so the fetcher
   cannot be pointed at internal addresses. Only Maps share
   hosts may start the chain.
   ════════════════════════════════════════════════════════════ */

const { guard } = require('./_guard');
const { overLimit, clientIp } = require('./_limit');
const { hostOf, isPublicHost, resolvesPublic, fetchWithTimeout, readCapped } = require('./_net');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const MAX_HOPS = 6;
const MAX_HTML = 1024 * 1024;
const MAX_NAMES = 250;

// Only Maps share links may start the chain.
function startHostOk (h) {
  return h === 'maps.app.goo.gl' || h === 'goo.gl' || h === 'maps.google.com'
    || h === 'maps.apple.com' || /(^|\.)google\.[a-z.]+$/.test(h);
}

function timedFetch (url, ms = 8000) {
  return fetchWithTimeout(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'manual',
  }, ms);
}

const decode = s => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

// The Maps page embeds its data as an escaped JS blob: quotes are \"
// and characters are \uXXXX. Flatten that back to plain text so the
// patterns below can read it.
function unescapeBlob (html) {
  return String(html || '')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\\"/g, '"').replace(/\\\//g, '/');
}

const JUNK_NAMES = new Set([
  'google maps', 'google', 'maps', 'sign in', 'sign out', 'directions', 'share', 'save', 'saved',
  'nearby', 'send to your phone', 'reviews', 'photos', 'about', 'hours', 'popular times', 'website',
  'call', 'menu', 'order online', 'reserve a table', 'suggest an edit', 'add a missing place',
  'your places', 'lists', 'favorites', 'want to go', 'starred places', 'labeled', 'private',
  'shared', 'contributors', 'overview', 'updates', 'see all', 'read more', 'learn more', 'open now',
  'closed', 'temporarily closed', 'permanently closed', 'unnamed road', 'plus code', 'download',
]);

function cleanName (s) {
  const t = decode(String(s || '')).replace(/\s+/g, ' ').trim().slice(0, 90);
  if (t.length < 2 || t.length > 90) return '';
  if (!/[\p{L}\p{N}]/u.test(t)) return '';
  if (JUNK_NAMES.has(t.toLowerCase())) return '';
  if (/^(https?:|www\.)/i.test(t)) return '';
  return t;
}

/* Extract { title, names: [{name, address}] } from a Maps list page.
   Layered, best-effort - the page is a script blob, so several
   shapes are tried:
   1. JSON-LD ItemList entries.
   2. Init-state entries: ["<name>", "<address>", ...] pairs where
      the address carries a comma (street/city shape).
   3. Init-state feature entries: ["<name>", [null, null, lat, lng]]
      style arrays - a name directly followed by coordinates.
   Whatever is found is deduped in page order. */
function extractListPlaces (html) {
  const raw = String(html || '');
  const out = [];
  const seen = new Set();
  const push = (name, address = '') => {
    const n = cleanName(name);
    if (!n) return;
    const key = n.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: n, address: decode(String(address || '')).replace(/\s+/g, ' ').trim().slice(0, 200) });
  };

  let title = '';
  const titleTag = (raw.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
  title = decode(titleTag).replace(/\s*[-–|]\s*Google Maps.*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (/^(google maps|maps)$/i.test(title)) title = '';

  // 1. JSON-LD
  for (const m of raw.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1]);
      const items = data?.itemListElement || (Array.isArray(data) ? data : []);
      (Array.isArray(items) ? items : []).forEach(it => {
        const item = it?.item || it;
        if (item?.name) push(item.name, item.address?.streetAddress || item.address || '');
      });
    } catch { /* not JSON */ }
  }

  const blob = unescapeBlob(raw);

  // 2. ["name", "address", ...] pairs - address has a comma and a letter.
  for (const m of blob.matchAll(/\["([^"]{2,90})","([^"]{5,200})"/g)) {
    const addr = m[2];
    if (/,/.test(addr) && /[\p{L}]/u.test(addr) && !/^https?:/i.test(addr)) push(m[1], addr);
    if (out.length >= MAX_NAMES) break;
  }

  // 3. ["name",[null,null,lat,lng ...]] coordinate-carrying entries.
  if (out.length < 10) {
    for (const m of blob.matchAll(/\["([^"]{2,90})",\[null,null,-?\d{1,3}\.\d{3,}/g)) {
      push(m[1]);
      if (out.length >= MAX_NAMES) break;
    }
  }

  return { title, names: out.slice(0, MAX_NAMES) };
}

async function fetchListPage (link) {
  let url = link;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!/^https:\/\//i.test(url) || !(await resolvesPublic(hostOf(url)))) return { html: '', finalUrl: '' };
    let resp;
    try { resp = await timedFetch(url); } catch { return { html: '', finalUrl: '' }; }
    const loc = resp.headers.get('location') || '';
    if (resp.status >= 300 && resp.status < 400 && loc) {
      try { url = new URL(loc, url).toString(); } catch { return { html: '', finalUrl: '' }; }
      continue;
    }
    if (resp.status < 200 || resp.status >= 300) return { html: '', finalUrl: url };
    const html = await readCapped(resp, MAX_HTML).catch(() => '');
    return { html, finalUrl: url };
  }
  return { html: '', finalUrl: url };
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const link = String(req.query.url || '').trim().slice(0, 600);
  const host = hostOf(link);
  if (!link || !/^https:\/\//i.test(link) || !isPublicHost(host) || !startHostOk(host)) {
    return res.status(400).json({ error: 'That is not a Maps share link I can follow.' });
  }
  const ip = clientIp(req);
  if (await overLimit(`mapslist:${ip}`, 20, 600)) return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
  if (!await guard(req, res)) return;

  const apple = host === 'maps.apple.com';
  const { html, finalUrl } = await fetchListPage(link);
  const { title, names } = html ? extractListPlaces(html) : { title: '', names: [] };
  console.log('[FTB] maps-list ' + JSON.stringify({ host, got: names.length }));
  res.setHeader('Cache-Control', 'private, max-age=0');
  if (!names.length) {
    // Said plainly: the list could not be read, so the app can offer
    // the paste-text route instead of pretending it imported.
    return res.status(200).json({
      title, names: [], blocked: true, finalUrl,
      reason: apple
        ? 'Apple Maps will not show its lists to our reader. Paste the place names as text instead - one per line works.'
        : 'That list could not be read (it may be private, or Google showed a sign-in wall). Make the list public in Google Maps, or paste the place names as text.',
    });
  }
  return res.status(200).json({ title, names, blocked: false, finalUrl });
};
module.exports.extractListPlaces = extractListPlaces; // tests
module.exports.cleanName = cleanName; // tests
