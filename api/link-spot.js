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
const PAGE_HOSTS = ['tiktok.com', 'instagram.com', 'youtube.com', 'youtu.be', 'facebook.com', 'fb.watch', 'x.com', 'twitter.com', 'yelp.com', 'threads.net'];
// TikTok's oEmbed stopped returning captions, so TikTok is read from the
// video page instead (tiktokPost below).
const OEMBED = {
  'youtube.com': u => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  'youtu.be': u => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`,
};
const FIELDS = 'places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.websiteUri,places.primaryType';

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
    // Some posts name the place nowhere in the caption: a photo post can
    // carry only hashtags. Two things still help then: TikTok's own search
    // suggestions for the post (often oddly specific, like "plane
    // restaurant in accra"), and the photo itself, whose signs and
    // storefronts a vision read can name.
    const hints = [...new Set((it.suggestedWords || []).map(w => String(w?.word || w || '').trim()).filter(Boolean))].slice(0, 10);
    const firstPhoto = it.imagePost?.images?.[0]?.imageURL?.urlList?.[0] || '';
    const image = String(firstPhoto || it.video?.cover || it.video?.originCover || '').slice(0, 1000);
    return { text, poi, hints, image, author: String(it.author?.nickname || '').slice(0, 80) };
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
        parts.push(j.title, j.author_name);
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
        r = await timedFetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'manual' });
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

const GUESS_ASK = 'Which restaurant, cafe, bar or food truck is it about? Reply with JSON only: '
  + '{"name": "...", "city": "...", "dish": "..."}. Use "" for anything not stated. '
  + 'If no specific place is named, use "" for name. '
  + 'The post creator\'s username or handle is never the restaurant name.';

async function geminiGuess (parts, timeoutMs) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  try {
    const r = await timedFetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1536, temperature: 0 },
      }),
    }, timeoutMs || 9000);
    if (!r.ok) return null;
    const j = await r.json();
    const out = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    const g = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim());
    return { name: String(g.name || '').slice(0, 100), city: String(g.city || '').slice(0, 80), dish: String(g.dish || '').slice(0, 80) };
  } catch { return null; }
}

async function guessRestaurant (text) {
  if (!text) return null;
  const prompt = `This is the caption of a social media food post, or text a user typed.\n"""${text}"""\n` + GUESS_ASK;
  return geminiGuess([{ text: prompt }]);
}

// The post's own photo, read for the name the caption never gave: a sign,
// a storefront, a menu. Only the post's first photo or cover is read, and
// only when the words found nothing.
async function guessFromPhoto (imageUrl) {
  if (!imageUrl) return null;
  try {
    const r = await timedFetch(imageUrl, { headers: { 'User-Agent': UA } }, 8000);
    if (!r.ok) return null;
    const type = String(r.headers.get('content-type') || '').split(';')[0].trim();
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 3500000) return null;
    const prompt = 'This is a photo from a social media food post. Read any sign, storefront, menu or packaging text in it. ' + GUESS_ASK;
    return await geminiGuess([{ text: prompt }, { inlineData: { mimeType: type, data: buf.toString('base64') } }], 12000);
  } catch { return null; }
}

// Places also answers with areas (a city, a neighborhood) when the query
// names one; those are not restaurants and must never be offered as spots.
// An area result has an area type, or gives itself away with an address
// that has no street number and no ratings at all ("Vancouver, BC, Canada").
const AREA_TYPES = new Set(['locality', 'political', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'country', 'sublocality', 'sublocality_level_1', 'neighborhood', 'postal_code', 'postal_town', 'colloquial_area']);
const isVenue = p => !AREA_TYPES.has(p.type) && (/\d/.test(p.address) || p.rating > 0 || p.reviews > 0);

// Name matching for guess-derived results: a place only counts as the
// guessed restaurant when the names genuinely overlap (one contains the
// other once generic words are stripped). Places answers a bad guess with
// confident junk, and junk must read as "no result" so the fallbacks run.
const normName = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const NAME_GENERIC = /\b(restaurant|cafe|coffee|bar|grill|kitchen|eatery|food|the|and|of|llc|inc)\b/g;
const coreName = s => normName(s).replace(NAME_GENERIC, ' ').replace(/\s+/g, ' ').trim();
const nameMatches = (placeName, wantName) => {
  const a = coreName(placeName), b = coreName(wantName);
  return !!a && !!b && Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a));
};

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
      name: p.displayName?.text || '',
      address: p.formattedAddress || '',
      lat: p.location?.latitude ?? null,
      lng: p.location?.longitude ?? null,
      rating: Number(p.rating) || 0,
      reviews: Number(p.userRatingCount) || 0,
      type: p.primaryType || '',
      mapsUrl: /^https:\/\//.test(p.googleMapsUri || '') ? p.googleMapsUri : '',
      website: /^https?:\/\//.test(p.websiteUri || '') ? p.websiteUri : '',
    })).filter(p => p.name && isVenue(p));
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
  const text = [words, caption].filter(Boolean).join('\n');
  // TikTok's search suggestions for the post ride along for the guesser:
  // on a hashtags-only photo post they can be the only words that point
  // anywhere ("plane restaurant in accra").
  // The creator's nickname rides in the caption text, and the guesser once
  // latched onto it as the restaurant ("Ms Miami", 2026-12-06: the search
  // for it returned three junk places, and their non-emptiness blocked the
  // hint and photo fallbacks). The guesser never sees the author line.
  const authorName = tiktok?.author || '';
  const guessBase = authorName
    ? text.split('\n').filter(l => l.trim() !== authorName).join('\n')
    : text;
  const guessText = tiktok?.hints?.length ? `${guessBase}\nSearch hints for this post: ${tiktok.hints.join('; ')}` : guessBase;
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
    [guess, places] = await Promise.all([guessRestaurant(guessText), findPlaces([venuePoi.name, venuePoi.address || venuePoi.city].filter(Boolean).join(', '), lat, lng)]);
  } else {
    guess = await guessRestaurant(guessText);
    // A guess that is just the creator's name is no guess at all.
    if (guess?.name && authorName && normName(guess.name).replace(/ /g, '') === normName(authorName).replace(/ /g, '')) guess = null;
    const city = guess?.city || (areaPoi ? (poi.city || poi.name) : '');
    places = await findPlaces(guess?.name ? [guess.name, city].filter(Boolean).join(', ') : (link ? '' : typed), lat, lng);
    // The name alone can match an area instead of the venue; say "restaurant".
    if (!places.length && guess?.name) {
      places = await findPlaces([`${guess.name} restaurant`, city].filter(Boolean).join(', '), lat, lng);
    }
    // Places answers a bad guess with confident junk (the "Ms Miami"
    // search returned a Miami lounge, an MS grill and an MS cafe). A place
    // only counts when its name actually matches the guessed name; junk is
    // treated as no result, so the hint and photo reads below still run.
    if (guess?.name && places.length) places = places.filter(p => nameMatches(p.name, guess.name));
  }

  // Words found nothing (a hashtags-only photo post is the known case).
  // Two last reads, in order: TikTok's specific search hints for the post,
  // searched as-is with no location bias (the place may be across the
  // world from the reader), then the post's own photo.
  if (!places.length && tiktok?.hints?.length) {
    const generic = /near me|nearby|recommend|best restaurant|to eat|food near|restaurant near|^restaurant$|you took me/i;
    const specific = tiktok.hints.filter(h => !generic.test(h)).slice(0, 3);
    for (const h of specific) {
      places = await findPlaces(h);
      if (places.length) break;
    }
  }
  let photoGuess = null;
  if (!places.length && tiktok?.image) {
    photoGuess = await guessFromPhoto(tiktok.image);
    if (photoGuess?.name) {
      places = await findPlaces([photoGuess.name, photoGuess.city].filter(Boolean).join(', '));
      if (!places.length) places = await findPlaces([`${photoGuess.name} restaurant`, photoGuess.city].filter(Boolean).join(', '));
      if (places.length) places = places.filter(p => nameMatches(p.name, photoGuess.name));
      if (places.length && !guess?.name) guess = photoGuess;
    }
  }

  // One line per lookup in the Vercel runtime logs, so a failed add can be
  // diagnosed after the fact (public place names only, no user data).
  console.log('[FTB] link-spot ' + JSON.stringify({
    host: link ? allowedHost(hostOf(link)) : '',
    caption: caption.length,
    poi: poi?.name || '',
    poiKind: poi?.kind || '',
    guess: guess?.name || '',
    hints: tiktok?.hints?.length || 0,
    photoGuess: photoGuess?.name || '',
    places: places.map(p => p.name),
  }));

  res.setHeader('Cache-Control', 'private, max-age=0');
  return res.status(200).json({
    caption: caption.slice(0, 300),
    guess,
    places,
    error: places.length ? '' : (link && !caption ? 'We could not read that post. Try typing the restaurant name instead.' : 'We could not tell which restaurant that is. Try typing its name.'),
  });
};
module.exports.tiktokPost = tiktokPost; // tests
