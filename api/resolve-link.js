/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: the name behind a shared link
   ════════════════════════════════════════════════════════════
   GET /api/resolve-link?url=<a link shared into the app>
   A website share often carries nothing but a short link (share.google,
   maps.app.goo.gl) - no name anywhere in it - so those shares landed in
   the add form as "Shared Place". Follow the link here on the server
   (the browser cannot: CORS), then read the name from where it lands:
   a Google Maps /place/<name> URL, the page's og:site_name, or the
   brand end of its <title>. Returns { name, finalUrl }.

   Signed-in members only (the usual guard), IP rate limited, https
   only, and every redirect hop is re-checked so the fetcher cannot be
   pointed at internal addresses.
   ════════════════════════════════════════════════════════════ */

const { guard } = require('./_guard');
const { overLimit } = require('./_limit');

const UA = 'Mozilla/5.0 (compatible; FeedTheBear/1.0; +https://www.feed-the-bear.com)';
const MAX_HOPS = 5;
const MAX_HTML = 256 * 1024;

function hostOf (u) { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } }

// Never fetch internal targets: localhost names, .local/.internal
// suffixes, and private or loopback IP literals.
function hostBlocked (h) {
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  if (h === '::1' || h.startsWith('[')) return true;
  return false;
}

function timedFetch (url, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { headers: { 'User-Agent': UA }, redirect: 'manual', signal: ctrl.signal })
    .finally(() => clearTimeout(timer));
}

const decode = s => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

function metaTag (html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i');
  return decode((html.match(re) || html.match(re2) || [])[1] || '').trim();
}

// Bot-check and error pages are not restaurants. A site behind
// Cloudflare answers this fetcher (no JavaScript, plain UA) with its
// challenge page, whose title is literally "Just a moment..." - and
// that string was landing in the add form as the place's name
// (Connie, 2026-12-06: "it says just a moment"). Any candidate name
// matching one of these is junk: return no name and let the form ask.
const CHALLENGE_TITLE_RE = /just a moment|attention required|access denied|please verify|checking your browser|security check|are you a robot|error 10\d\d/i;
function isChallengeTitle (t) { return CHALLENGE_TITLE_RE.test(String(t || '')); }

// "Newsletter - September 2045 | Cooper's Hawk" -> "Cooper's Hawk":
// with a pipe, the brand is the short end (the site name slot in SEO
// titles); with only a dash, the name leads ("Luigi's - Pizza & Pasta").
function nameFromTitle (raw) {
  const t = decode(raw).replace(/\s+/g, ' ').trim();
  if (!t || isChallengeTitle(t)) return '';
  if (t.includes(' | ')) {
    const parts = t.split(' | ').map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      const last = parts[parts.length - 1];
      if (last.length <= 45) return last;
      return parts[0];
    }
  }
  return t.replace(/\s[-–—].*$/, '').trim();
}

function nameFromMapsUrl (finalUrl) {
  try {
    const u = new URL(finalUrl);
    const m = u.pathname.match(/\/place\/([^/@?]+)/);
    if (m) return decodeURIComponent(m[1]).replace(/\+/g, ' ').trim();
    const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
    if (q && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(q)) return decodeURIComponent(q).replace(/\+/g, ' ').trim();
  } catch { /* not a URL */ }
  return '';
}

// Last resort when the page itself gives no name (a bot-check 403, a
// script-only page): look the business up on Google Places by its own
// web address. Strict acceptance: the place's website domain must
// match the final URL's domain, so a wrong name can never be stamped
// (Connie's High Tide share, 2026-12-06: the link lands on the
// restaurant's Cloudflare-challenged site and nothing else names it).
const GENERIC_PATH_SEGMENTS = new Set(['menu', 'menus', 'home', 'index', 'about', 'contact', 'order', 'order-online', 'reservations', 'reserve', 'locations', 'location', 'shop', 'store', 'www']);
async function nameFromPlacesByDomain (finalUrl) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return { name: '', address: '' };
  let host = '', seg = '';
  try {
    const u = new URL(finalUrl);
    host = u.hostname.replace(/^www\./, '').toLowerCase();
    seg = (u.pathname.split('/').filter(Boolean)[0] || '').replace(/[-_]+/g, ' ').trim().toLowerCase();
  } catch { return { name: '', address: '' }; }
  if (!host || /google|goo\.gl|tiktok|instagram|facebook|youtube|yelp/.test(host)) return { name: '', address: '' };
  const query = host + (seg && seg.length >= 3 && !GENERIC_PATH_SEGMENTS.has(seg) ? ' ' + seg : '');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.websiteUri,places.formattedAddress' },
      body: JSON.stringify({ textQuery: query, maxResultCount: 5 }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!r.ok) return { name: '', address: '' };
    const places = (await r.json()).places || [];
    for (const p of places) {
      let siteHost = '';
      try { siteHost = new URL(p.websiteUri || '').hostname.replace(/^www\./, '').toLowerCase(); } catch { /* no site */ }
      if (siteHost && siteHost === host && p.displayName?.text) {
        return { name: p.displayName.text.trim(), address: p.formattedAddress || '' };
      }
    }
  } catch { /* no fallback name */ }
  return { name: '', address: '' };
}

// Read at most MAX_HTML bytes of a response body.
async function readCapped (resp) {
  if (!resp.body?.getReader) return (await resp.text()).slice(0, MAX_HTML);
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
    if (total >= MAX_HTML) { try { await reader.cancel(); } catch { /* fine */ } break; }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function resolveLink (link) {
  let url = link;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!/^https:\/\//i.test(url) || hostBlocked(hostOf(url))) return { name: '', finalUrl: '' };
    let resp;
    try { resp = await timedFetch(url); } catch { return { name: '', finalUrl: '' }; }
    const loc = resp.headers.get('location') || '';
    if (resp.status >= 300 && resp.status < 400 && loc) {
      try { url = new URL(loc, url).toString(); } catch { return { name: '', finalUrl: '' }; }
      continue;
    }
    // Final response. A bot-check answer (Cloudflare marks it with a
    // cf-mitigated: challenge header and a non-success status) carries
    // no name at all - never read a name off it. The business can
    // still be named by looking its own web address up on Places.
    if (resp.status < 200 || resp.status >= 300 || resp.headers.get('cf-mitigated') === 'challenge') {
      const fb = await nameFromPlacesByDomain(url);
      return { name: fb.name, address: fb.address, finalUrl: url };
    }
    // A Maps place URL names the place on its own.
    const fromMaps = nameFromMapsUrl(url);
    if (fromMaps) return { name: fromMaps, finalUrl: url };
    const type = resp.headers.get('content-type') || '';
    if (!/text\/html/i.test(type)) {
      const fb = await nameFromPlacesByDomain(url);
      return { name: fb.name, address: fb.address, finalUrl: url };
    }
    const html = await readCapped(resp).catch(() => '');
    const site = metaTag(html, 'og:site_name');
    if (site && !isChallengeTitle(site)) return { name: site, finalUrl: url };
    const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
    const ogTitle = metaTag(html, 'og:title');
    const pageName = nameFromTitle(title) || (isChallengeTitle(ogTitle) ? '' : ogTitle);
    if (pageName) return { name: pageName, finalUrl: url };
    const fb = await nameFromPlacesByDomain(url);
    return { name: fb.name, address: fb.address, finalUrl: url };
  }
  return { name: '', finalUrl: '' };
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const link = String(req.query.url || '').trim().slice(0, 600);
  if (!link || !/^https:\/\//i.test(link) || hostBlocked(hostOf(link))) {
    return res.status(400).json({ error: 'That is not a link I can follow.' });
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (await overLimit(`resolvelink:${ip}`, 30, 600)) return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
  if (!await guard(req, res)) return;
  const { name, address, finalUrl } = await resolveLink(link);
  console.log('[FTB] resolve-link ' + JSON.stringify({ host: hostOf(link), got: !!name }));
  res.setHeader('Cache-Control', 'private, max-age=0');
  return res.status(200).json({ name, address: address || '', finalUrl });
};
module.exports.nameFromTitle = nameFromTitle; // tests
module.exports.nameFromMapsUrl = nameFromMapsUrl; // tests
module.exports.isChallengeTitle = isChallengeTitle; // tests
module.exports.nameFromPlacesByDomain = nameFromPlacesByDomain; // tests
