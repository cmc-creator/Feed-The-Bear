/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: Restaurant from a link
   ════════════════════════════════════════════════════════════
   GET /api/link-spot?q=<TikTok/Instagram/YouTube link or plain text>&lat=&lng=
   Reads the post's caption, asks Gemini which restaurant it is about,
   then finds it on Google Places. Returns up to 3 places to choose from:
     { caption, guess: { name, city, dish }, places: [{ name, address, lat, lng, rating, mapsUrl, website }] }

   Uses GEMINI_API_KEY (ai-gemini.js) and GOOGLE_PLACES_API_KEY (place-info.js).
   ════════════════════════════════════════════════════════════ */

const { guard } = require('./_guard');
const { overLimit } = require('./_limit');
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

// Only these sites are fetched, so the function can't be pointed at anything else.
const PAGE_HOSTS = ['tiktok.com', 'instagram.com', 'youtube.com', 'youtu.be', 'facebook.com', 'fb.watch', 'x.com', 'twitter.com', 'yelp.com', 'threads.net', 'threads.com'];
// TikTok's oEmbed stopped returning captions, so TikTok is read from the
// video page instead (tiktokPost below). X and Threads have public oEmbed
// endpoints that hand back the post text without any key; Instagram and
// Facebook gate theirs behind a Meta app token, so those two are read from
// the page's share tags instead (captionFor below).
const OEMBED = {
  'youtube.com': u => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  'youtu.be': u => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  'x.com': u => `https://publish.twitter.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  'twitter.com': u => `https://publish.twitter.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  'threads.net': u => `https://www.threads.net/api/oembed?url=${encodeURIComponent(u)}`,
  'threads.com': u => `https://www.threads.net/api/oembed?url=${encodeURIComponent(u)}`,
};
const FIELDS = 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.websiteUri,places.primaryType,places.businessStatus';

// oEmbed answers for X/Threads carry the post words inside an HTML blob.
const htmlText = h => decode(String(h || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// Rate limits live in the database, so they hold across server restarts (_limit.js).

function hostOf (u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\.|^m\.|^vm\.|^vt\./, ''); } catch { return ''; }
}
const allowedHost = h => PAGE_HOSTS.find(a => h === a || h.endsWith(`.${a}`)) || '';

function timedFetch (url, opts = {}, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

const decode = s => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

function metaTag (html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i');
  return decode((html.match(re) || html.match(re2) || [])[1] || '');
}

const UA = 'Mozilla/5.0 (compatible; FeedTheBear/1.0; +https://www.feed-the-bear.com)';
// Share tags are served to browsers; an obvious bot string gets a login
// wall from Instagram/Facebook instead of the post's og tags.
const PAGE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const TIKTOK_ID_RE = /\/(?:video|photo)\/(\d{8,25})/;

// A TikTok share is usually a short link (vm.tiktok.com/…, tiktok.com/t/…)
// that redirects to /@user/video/<id>. Follow it, staying on TikTok, to the id.
async function tiktokId (link) {
  let url = link;
  for (let hop = 0; hop < 5; hop++) {
    const m = url.match(TIKTOK_ID_RE);
    if (m) return m[1];
    if (!/^https:\/\//.test(url) || allowedHost(hostOf(url)) !== 'tiktok.com') return '';
    const r = await timedFetch(url, { headers: { 'User-Agent': UA }, redirect: 'manual' }, 5000);
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : '';
    if (!next) return '';
    url = new URL(next, url).toString();
  }
  return (url.match(TIKTOK_ID_RE) || [])[1] || '';
}

// The video page carries the post as JSON: caption, creator, on-screen text,
// and the location tag (for a restaurant video, usually the restaurant).
async function tiktokPost (link) {
  try {
    const id = await tiktokId(link);
    if (!id) return null;
    const r = await timedFetch(`https://www.tiktok.com/@/video/${id}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } }, 7000);
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 2500000);
    const m = html.match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return null;
    const it = JSON.parse(m[1])?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
    if (!it) return null;
    const stickers = (it.stickersOnItem || []).flatMap(s => s?.stickerText || []);
    const extra = (it.contents || []).map(c => c?.desc).filter(d => d && d !== it.desc);
    const poi = it.poi?.name ? {
      name: String(it.poi.name).slice(0, 100),
      address: String(it.poi.address || '').slice(0, 160),
      city: String(it.poi.city || '').slice(0, 80),
      // What kind of tag this is: a venue ("Food and Drink") or just the
      // area ("Place and Address" - a city or district tag).
      kind: String(it.poi.ttTypeNameSuper || it.poi.category || '').slice(0, 60),
    } : null;
    const text = [it.desc, ...extra, ...stickers, it.author?.nickname, poi ? `Location: ${[poi.name, poi.address, poi.city].filter(Boolean).join(', ')}` : '']
      .filter(Boolean).map(s => String(s).trim()).join('\n').slice(0, 1500);
    return { text, poi };
  } catch { return null; }
}

// The words of the post: oEmbed when the site has it, else the page's share tags.
async function captionFor (link) {
  const host = allowedHost(hostOf(link));
  if (!host) return '';
  const parts = [];
  try {
    if (OEMBED[host]) {
      const r = await timedFetch(OEMBED[host](link));
      if (r.ok) {
        const j = await r.json();
        parts.push(j.title, j.author_name, htmlText(j.html));
      }
    }
  } catch { /* fall back to the page */ }
  if (!parts.filter(Boolean).length) {
    try {
      // Short links redirect; follow each hop only while it stays on an allowed site.
      let url = link;
      let r = null;
      for (let hop = 0; hop < 4; hop++) {
        if (!/^https:\/\//.test(url) || !allowedHost(hostOf(url))) { r = null; break; }
        r = await timedFetch(url, { headers: { 'User-Agent': PAGE_UA, 'Accept-Language': 'en' }, redirect: 'manual' });
        const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : '';
        if (!next) break;
        url = new URL(next, url).toString();
        r = null;
      }
      if (r?.ok) {
        const html = (await r.text()).slice(0, 400000);
        parts.push(metaTag(html, 'og:title'), metaTag(html, 'og:description'), metaTag(html, 'description'));
      }
    } catch { /* nothing readable */ }
  }
  return [...new Set(parts.filter(Boolean).map(s => String(s).trim()))].join('\n').slice(0, 1500);
}

// Some links carry the place in the address itself - above all Yelp, whose
// pages refuse to be read but whose links are /biz/<name-city>. Post ids
// (/p/…, /reel/…, /video/…) say nothing and are skipped.
function slugText (link) {
  try {
    const segs = new URL(link).pathname.split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } })
      .filter(s => /[a-z]/i.test(s) && !/^(video|photo|reel|reels|p|watch|share|biz|status)$/i.test(s));
    const seg = segs.sort((a, b) => b.replace(/[^a-z]/gi, '').length - a.replace(/[^a-z]/gi, '').length)[0] || '';
    const words = seg.replace(/[-_+]+/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
    return words.replace(/[^a-z ]/gi, '').trim().length >= 4 ? words.slice(0, 100) : '';
  } catch { return ''; }
}

async function guessRestaurant (text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !text) return null;
  const prompt = `This is the caption of a social media food post, or text a user typed.\n"""${text}"""\n`
    + 'Which restaurant, cafe, bar or food truck is it about? Reply with JSON only: '
    + '{"name": "...", "city": "...", "dish": "..."}. Use "" for anything not stated. '
    + 'If no specific place is named, use "" for name.';
  try {
    const r = await timedFetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1536, temperature: 0 },
      }),
    }, 9000);
    if (!r.ok) return null;
    const j = await r.json();
    const out = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    const g = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim());
    return { name: String(g.name || '').slice(0, 100), city: String(g.city || '').slice(0, 80), dish: String(g.dish || '').slice(0, 80) };
  } catch { return null; }
}

// Places also answers with areas (a city, a neighborhood) when the query
// names one; those are not restaurants and must never be offered as spots.
// An area result has an area type, or gives itself away with an address
// that has no street number and no ratings at all ("Vancouver, BC, Canada").
const AREA_TYPES = new Set(['locality', 'political', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'country', 'sublocality', 'sublocality_level_1', 'neighborhood', 'postal_code', 'postal_town', 'colloquial_area']);
const isVenue = p => !AREA_TYPES.has(p.type) && (/\d/.test(p.address) || p.rating > 0 || p.reviews > 0);

async function findPlaces (query, lat, lng) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key || !query) return [];
  const body = { textQuery: query, maxResultCount: 3 };
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 50000 } };
  }
  try {
    const r = await timedFetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(body),
    });
    if (!r.ok) return [];
    return ((await r.json()).places || []).map(p => ({
      placeId: p.id || '',
      name: p.displayName?.text || '',
      address: p.formattedAddress || '',
      lat: p.location?.latitude ?? null,
      lng: p.location?.longitude ?? null,
      rating: Number(p.rating) || 0,
      reviews: Number(p.userRatingCount) || 0,
      type: p.primaryType || '',
      businessStatus: p.businessStatus || '',
      mapsUrl: /^https:\/\//.test(p.googleMapsUri || '') ? p.googleMapsUri : '',
      website: /^https?:\/\//.test(p.websiteUri || '') ? p.websiteUri : '',
    })).filter(p => p.name && p.businessStatus !== 'CLOSED_PERMANENTLY' && isVenue(p));
  } catch { return []; }
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = String(req.query.q || '').trim().slice(0, 600);
  if (!q) return res.status(400).json({ error: 'Paste a link or a restaurant name.' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (await overLimit(`linkspot:${ip}`, 30, 600)) return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
  if (!await guard(req, res)) return;
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);

  const link = (q.match(/https?:\/\/\S+/) || [])[0] || '';
  const typed = q.replace(link, '').trim();
  if (link && !allowedHost(hostOf(link)) && !typed) {
    return res.status(200).json({ caption: '', guess: null, places: [], error: 'That link is not from TikTok, Instagram, YouTube, Facebook, X, Threads or Yelp. Try typing the restaurant name instead.' });
  }

  const tiktok = link && allowedHost(hostOf(link)) === 'tiktok.com' ? await tiktokPost(link) : null;
  const caption = tiktok?.text || (link ? await captionFor(link) : '');
  // The TikTok app's share text ("Check out this video…") says nothing useful.
  const words = tiktok?.text ? typed.replace(/check out .{0,60}?(video|tiktok)!?|#tiktok/gi, '').trim() : typed;
  // When the post itself can't be read, the link's own words are the last
  // clue (a Yelp /biz/<name-city> link names the place outright).
  const slug = link ? slugText(link) : '';
  const text = [words, caption, slug].filter(Boolean).join('\n');
  // A location-tagged TikTok names the place outright, so Places and Gemini
  // (just for the dish) run side by side; otherwise Gemini's guess is searched,
  // and without one, plain typed text is searched as-is. But a tag is not
  // always the venue: people also tag the city or district ("Place and
  // Address"), and searching one of those returns the city itself as the
  // "restaurant". An area tag only hints the city for the guess search.
  const poi = tiktok?.poi;
  const areaPoi = !!poi && /place and address/i.test(poi.kind || '');
  const venuePoi = poi && !areaPoi ? poi : null;
  let guess, places;
  if (venuePoi) {
    [guess, places] = await Promise.all([guessRestaurant(text), findPlaces([venuePoi.name, venuePoi.address || venuePoi.city].filter(Boolean).join(', '), lat, lng)]);
  } else {
    guess = await guessRestaurant(text);
    const city = guess?.city || (areaPoi ? (poi.city || poi.name) : '');
    // Keep trying while there's a clue left: name with the city, name with
    // "restaurant" (the name alone can match an area instead of the venue),
    // the name on its own (a wrong or missing city sinks the first two),
    // then the dish with the city, then whatever words we actually have -
    // the typed text, or the link's own slug when the post couldn't be read.
    const tries = [];
    if (guess?.name) {
      tries.push([guess.name, city].filter(Boolean).join(', '), [`${guess.name} restaurant`, city].filter(Boolean).join(', '), guess.name);
    }
    if (guess?.dish && city) tries.push(`${guess.dish} ${city}`);
    if (!guess?.name) tries.push(typed, slug);
    places = [];
    for (const qy of [...new Set(tries.map(s => String(s || '').trim()).filter(Boolean))]) {
      places = await findPlaces(qy, lat, lng);
      if (places.length) break;
    }
  }

  // One line per lookup in the Vercel runtime logs, so a failed add can be
  // diagnosed after the fact (public place names only, no user data).
  console.log('[FTB] link-spot ' + JSON.stringify({
    host: link ? allowedHost(hostOf(link)) : '',
    caption: caption.length,
    slug: slug || '',
    poi: poi?.name || '',
    poiKind: poi?.kind || '',
    guess: guess?.name || '',
    places: places.map(p => p.name),
  }));

  res.setHeader('Cache-Control', 'private, max-age=0');
  return res.status(200).json({
    caption: caption.slice(0, 300),
    guess,
    places,
    error: places.length ? '' : (guess?.name
      ? `We found the name ${guess.name}, but could not pin it on the map. Try typing its name.`
      : (link && !caption && !slug ? 'We could not read that post. Try typing the restaurant name instead.' : 'We could not tell which restaurant that is. Try typing its name.')),
  });
};
module.exports.tiktokPost = tiktokPost; // tests
