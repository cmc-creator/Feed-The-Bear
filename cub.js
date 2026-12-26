/* ════════════════════════════════════════════════════════════
   Feed The Bear - the Cub: quick add + buddy
   1. Quick Add: type a name (or paste a Maps, TikTok or Instagram link), pick a match,
      tap "Been there" or "Want to try", done. The cub fills in cuisine,
      address, and location; Grizzly members can let AI fill the rest.
      The full form is still one tap away ("More details").
   2. Buddy: a cub in the corner with quick actions and, at most once a
      visit, one tip that fits what you've been doing.
   Only window.Cub is global, and app.js functions are only called at run
   time (classic scripts share one scope; a load-time clash once stopped
   app.js from starting).
   ════════════════════════════════════════════════════════════ */

window.Cub = (() => {
  'use strict';

  const AVATAR = 'assets/cub-avatar.jpg';
  const HIDE_KEY = 'ftb_cub_hidden_until';
  const TIP_KEY = 'ftb_cub_tip_session';
  const PENDING_SHARE_KEY = 'ftb_pending_share_v1';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const track = (n, d) => { try { window.trackProductEvent?.(n, d); } catch { /* optional */ } };
  // app.js/firebase.js functions live on window; their let/const values
  // (state, FREE_RESTAURANT_LIMIT, _homeDiscCache) are read by name at run time.
  const app = () => window;

  /* ── Cuisine from a name or OpenStreetMap tag ─────────────── */
  const CUISINE_WORDS = [
    [/taco|taquer|burrito|cantina|mexic|birria|tamal|pozole/i, 'Mexican'], [/sushi|ramen|izakaya|japan|udon|teriyaki|hibachi/i, 'Japanese'],
    [/pho|banh|viet|saigon/i, 'Vietnamese'], [/thai|siam|bangkok/i, 'Thai'], [/korea|seoul|bulgogi|bibim|kbbq/i, 'Korean'],
    [/china|chinese|wok|dim sum|szechuan|sichuan|dumpling|panda|hunan/i, 'Chinese'], [/india|curry|tandoor|masala|biryani|punjab|tikka/i, 'Indian'],
    [/pizz|trattoria|osteria|ristorante|italia|pasta/i, 'Italian'], [/greek|gyro|souvlaki|mediterr/i, 'Mediterranean'],
    [/shawarma|falafel|kebab|lebanes|persian|turk|halal/i, 'Middle Eastern'], [/bbq|barbecue|smokehouse|brisket/i, 'BBQ'],
    [/burger|diner|grill|american|wings/i, 'American'], [/steak|chophouse/i, 'Steakhouse'], [/seafood|fish|oyster|crab|lobster|poke/i, 'Seafood'],
    [/cafe|café|coffee|espresso|roaster/i, 'Cafe'], [/bakery|bakehouse|patisserie|donut|doughnut|bagel/i, 'Bakery'],
    [/breakfast|brunch|pancake|waffle/i, 'Breakfast'], [/ice cream|gelato|dessert|frozen yogurt|creamery/i, 'Dessert'],
    [/french|bistro|brasserie/i, 'French'], [/spanish|tapas|paella/i, 'Spanish'], [/cuban|peru|colomb|venez|empanad|arepa|brazil/i, 'Latin American'],
    [/jamaic|caribbean|jerk/i, 'Caribbean'], [/ethiop|nigeria|african|moroc/i, 'African'], [/vegan|vegetarian|salad|juice|bowl/i, 'Healthy'],
  ];
  function guessCuisine (name = '', tag = '', amenity = '') {
    const fromTag = String(tag || '').split(';')[0].replace(/_/g, ' ').trim();
    if (fromTag) return fromTag.replace(/\b\w/g, c => c.toUpperCase());
    for (const [re, label] of CUISINE_WORDS) if (re.test(name)) return label;
    if (/cafe/.test(amenity)) return 'Cafe';
    if (/ice_cream/.test(amenity)) return 'Dessert';
    return '';
  }

  // A post on social media: the server reads its caption to find the restaurant.
  const SOCIAL_LINK = /https?:\/\/(?:[\w-]+\.)*(?:tiktok\.com|instagram\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch|x\.com|twitter\.com|threads\.net|yelp\.com)\/\S*/i;
  const isSocialLink = text => SOCIAL_LINK.test(String(text || ''));

  // Pull a place name (and coordinates if present) out of a Google Maps link.
  function parseMapsLink (text) {
    try {
      const u = new URL(String(text).trim());
      if (!/google\.|goo\.gl|maps\.app/.test(u.hostname)) return null;
      const place = u.pathname.match(/\/place\/([^/@?]+)/);
      const at = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      const name = place ? decodeURIComponent(place[1]).replace(/\+/g, ' ') : (u.searchParams.get('q') || '');
      if (!name) return null;
      return { name, lat: at ? Number(at[1]) : null, lng: at ? Number(at[2]) : null, address: '', cuisine: guessCuisine(name), source: 'maps' };
    } catch { return null; }
  }

  /* ── Quick Add ───────────────────────────────────────────── */
  let sheet = null;
  let pick = null;          // the chosen place
  let status = null;        // 'visited' | 'want-to-try'
  let visitChoice = null;
  let attachments = [];
  let stars = 0;
  let verdict = null;
  let photo = '';
  let video = '';
  let searchTimer = null;
  let searchSeq = 0;

  function say (text) {
    const bubble = sheet?.querySelector('.qa-say');
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.remove('pop');
    void bubble.offsetWidth;
    bubble.classList.add('pop');
  }

  function nearbyPlaces () {
    const cache = (typeof _homeDiscCache !== 'undefined' && _homeDiscCache) ? _homeDiscCache.elements || [] : [];
    return cache.map(el => {
      const t = el.tags || {};
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
      const city = t['addr:city'] || '';
      return {
        name: t.name || '', lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null,
        address: [street, city].filter(Boolean).join(', '), cuisine: guessCuisine(t.name, t.cuisine, t.amenity),
        website: t.website || t['contact:website'] || '', dist: el._dist, source: 'nearby',
      };
    }).filter(p => p.name);
  }

  function savedMatch (name) {
    const key = app().normalizeName(name);
    return (state.restaurants || []).find(r => app().normalizeName(r.name) === key) || null;
  }

  function suggestionHtml (p, i) {
    const dist = Number.isFinite(p.dist) ? app().fmtDist(p.dist) : '';
    const meta = [p.rating ? `★ ${p.rating.toFixed(1)}` : '', p.cuisine, p.address, dist].filter(Boolean).join(' · ');
    return `<button type="button" class="qa-sugg" data-i="${i}"><strong>${esc(p.name)}</strong>${meta ? `<span>${esc(meta)}</span>` : ''}</button>`;
  }

  let suggestions = [];
  function renderSuggestions (typed, extra = []) {
    const box = sheet.querySelector('.qa-suggs');
    const q = typed.trim().toLowerCase();
    const near = nearbyPlaces();
    const matches = q ? near.filter(p => p.name.toLowerCase().includes(q)) : near.slice(0, 6);
    const seen = new Set();
    suggestions = [...matches, ...extra].filter(p => {
      const k = app().normalizeName(p.name);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 7);
    box.innerHTML = suggestions.map(suggestionHtml).join('') +
      (q ? `<button type="button" class="qa-sugg qa-sugg-new" data-typed="1"><strong>Add “${esc(typed.trim())}”</strong><span>Not listed? Use this name</span></button>` : '');
    if (!q && !near.length) box.innerHTML = '<div class="qa-hint">Type a name, or paste a TikTok, Instagram or Google Maps link.</div>';
  }

  // Real places from Google as you type (our /api/place-info search). Rounded
  // location keeps the CDN cache useful. Null means "fall back to Nominatim".
  async function googleSearch (q) {
    const s = state;
    const at = Number.isFinite(s.userLat) ? `&lat=${s.userLat.toFixed(2)}&lng=${s.userLng.toFixed(2)}` : '';
    try {
      const resp = await app().apiGet(`/api/place-info?mode=search&q=${encodeURIComponent(q)}${at}`);
      if (!resp.ok) return null;
      const list = (await resp.json())?.places;
      if (!Array.isArray(list) || !list.length) return null;
      return list.map(p => ({
        name: p.name, lat: p.lat, lng: p.lng, address: p.address,
        // "Mexican Restaurant" -> "Mexican"; a plain "Restaurant" says nothing.
        cuisine: guessCuisine(p.name, String(p.kind || '').replace(/\s*(restaurant|food|place)$/i, '').replace(/^(restaurant|food)$/i, ''), p.kind), website: '',
        rating: p.rating, reviews: p.reviews, priceRange: p.priceLevel || 0,
        dist: Number.isFinite(s.userLat) && Number.isFinite(p.lat) ? app().haversine(s.userLat, s.userLng, p.lat, p.lng) : undefined,
        source: 'google',
      }));
    } catch { return null; }
  }

  // Places not in the nearby list (one request at a time, debounced):
  // Google first, Nominatim when Google isn't available.
  function searchMore (typed) {
    clearTimeout(searchTimer);
    const q = typed.trim();
    if (q.length < 3) return;
    const seq = ++searchSeq;
    searchTimer = setTimeout(async () => {
      const google = await googleSearch(q);
      if (seq !== searchSeq || !sheet) return;
      if (google) { renderSuggestions(sheet.querySelector('.qa-input').value, google); return; }
      try {
        const s = state;
        const near = Number.isFinite(s.userLat) ? `&viewbox=${s.userLng - 0.4},${s.userLat + 0.3},${s.userLng + 0.4},${s.userLat - 0.3}` : '';
        const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&extratags=1${near}&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } });
        const list = resp.ok ? await resp.json() : [];
        if (seq !== searchSeq || !sheet) return;
        const extra = list.filter(x => ['amenity', 'shop'].includes(x.category || x.class)).map(x => {
          const a = x.address || {};
          const lat = Number(x.lat), lng = Number(x.lon);
          return {
            name: x.name || q, lat, lng,
            address: [[a.house_number, a.road].filter(Boolean).join(' '), a.city || a.town || a.suburb].filter(Boolean).join(', '),
            cuisine: guessCuisine(x.name, x.extratags?.cuisine, x.type), website: x.extratags?.website || '',
            dist: Number.isFinite(s.userLat) ? app().haversine(s.userLat, s.userLng, lat, lng) : undefined, source: 'search',
          };
        });
        renderSuggestions(sheet.querySelector('.qa-input').value, extra);
      } catch { /* offline: nearby suggestions still work */ }
    }, 600);
  }

  // Share candidates are anchored to the reader's own area. The places
  // search behind a shared post is only softly biased (and its hint and
  // photo fallbacks run with no bias at all), so a famous far-away chain
  // can outrank the same-name place down the street - three London
  // Breakfast Clubs offered to a reader in Phoenix (2026-12-07). When
  // any candidate is local (about 100 miles), the far ones are dropped;
  // the rest sort nearest first. A genuine travel share (nothing local)
  // keeps its far candidates, still nearest first.
  const LOCAL_RADIUS_M = 100 * 1609.344;
  function rankShareCandidates (list) {
    const s = state;
    if (!Number.isFinite(s?.userLat) || !Number.isFinite(s?.userLng)) return list;
    const byDist = (a, b) => (Number.isFinite(a.dist) ? a.dist : Infinity) - (Number.isFinite(b.dist) ? b.dist : Infinity);
    const sorted = [...list].sort(byDist);
    const local = sorted.filter(p => Number.isFinite(p.dist) && p.dist <= LOCAL_RADIUS_M);
    return local.length ? local : sorted;
  }

  let linkSeq = 0;
  let linkBusy = false;
  async function lookupLink (text) {
    // A link is being resolved: the sheet is in share mode until it closes.
    sheet?.classList.add('share-mode');
    clearTimeout(searchTimer);
    const seq = ++linkSeq;
    linkBusy = true;
    try { return await lookupLinkNow(text, seq); } finally { if (seq === linkSeq) linkBusy = false; }
  }
  async function lookupLinkNow (text, seq) {
    const box = sheet.querySelector('.qa-suggs');
    box.innerHTML = '<div class="qa-hint qa-link-wait">'
      + '<span class="qa-cookie" aria-hidden="true"><svg viewBox="0 0 64 64">'
      + '<defs><mask id="qa-cookie-mask">'
      + '<circle cx="32" cy="32" r="25" fill="#fff"/>'
      + '<circle class="qa-bite qa-bite-1" cx="56" cy="17" r="8" fill="#000"/>'
      + '<circle class="qa-bite qa-bite-2" cx="58" cy="41" r="9" fill="#000"/>'
      + '<circle class="qa-bite qa-bite-3" cx="37" cy="57" r="8" fill="#000"/>'
      + '<circle class="qa-bite qa-bite-4" cx="12" cy="49" r="7" fill="#000"/>'
      + '</mask></defs>'
      + '<g mask="url(#qa-cookie-mask)">'
      + '<circle cx="32" cy="32" r="25" fill="#cf9250"/>'
      + '<circle cx="32" cy="32" r="23.5" fill="none" stroke="#9c6527" stroke-width="2.5"/>'
      + '<circle cx="24" cy="23" r="3.2" fill="#5b3a1e"/>'
      + '<circle cx="41" cy="19" r="2.6" fill="#5b3a1e"/>'
      + '<circle cx="33" cy="33" r="3.4" fill="#5b3a1e"/>'
      + '<circle cx="19" cy="37" r="2.4" fill="#5b3a1e"/>'
      + '<circle cx="45" cy="44" r="3" fill="#5b3a1e"/>'
      + '<circle cx="26" cy="46" r="2.2" fill="#5b3a1e"/>'
      + '</g></svg></span>'
      + '<span>Nibbling a cookie while I read that post…</span></div>';
    say('Ooh, a food post! Let me see where that is.');
    track('quick_add_link_pasted', { site: (String(text).match(/tiktok|instagram|youtube|youtu\.be|facebook|fb\.watch|x\.com|twitter|threads|yelp/i) || [''])[0].toLowerCase() });
    try {
      const s = state;
      const q = new URLSearchParams({ q: String(text).slice(0, 600) });
      if (Number.isFinite(s.userLat)) { q.set('lat', s.userLat); q.set('lng', s.userLng); }
      // A share landing is a cold start: sign-in may still be restoring
      // when the first lookup goes out, and the server answers those
      // unsigned (its "Sign in to look places up" wall). Wait for the
      // sign-in to settle and try once more before giving up on the
      // post - otherwise a shared link just sits at "Watching that
      // post…" and never finds its restaurant (Connie, 2026-12-06).
      let data = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        let walled = false;
        try {
          const resp = await app().apiGet(`/api/link-spot?${q}`);
          data = await resp.json().catch(() => ({}));
          walled = !resp.ok && /sign in/i.test(String(data?.error || ''));
        } catch { walled = true; data = null; }
        if (seq !== linkSeq || !sheet) return;
        if (!walled || attempt === 1) break;
        for (let w = 0; w < 60 && !window._ftbAuthReady; w++) {
          await new Promise(r => setTimeout(r, 100));
          if (seq !== linkSeq || !sheet) return;
        }
      }
      if (!data) throw new Error('link lookup failed');
      const dish = data.guess?.dish || '';
      suggestions = rankShareCandidates((data.places || []).map(pl => ({
        name: pl.name, address: pl.address || '', lat: Number(pl.lat), lng: Number(pl.lng), website: pl.website || '',
        cuisine: guessCuisine(pl.name, '', pl.type), dish, source: 'social',
        // Keep the post itself: it shows as a TikTok/Instagram link on the spot.
        sourceUrl: (String(text).match(SOCIAL_LINK) || [''])[0],
        dist: Number.isFinite(s.userLat) && Number.isFinite(Number(pl.lat)) ? app().haversine(s.userLat, s.userLng, Number(pl.lat), Number(pl.lng)) : undefined,
      }))).slice(0, 3);
      if (!suggestions.length) {
        if (isSocialLink(text)) { openFormFromShareFallback(text); return; }
        box.innerHTML = `<div class="qa-hint">${esc(data.error || 'We could not tell which restaurant that is. Try typing its name.')}</div>`;
        say("Hmm, I couldn't spot the restaurant in that one. Type its name?");
        sheet.querySelector('.qa-input').value = '';
        return;
      }
      box.innerHTML = suggestions.map(suggestionHtml).join('');
      say(suggestions.length === 1 ? `Found it! Is it ${suggestions[0].name}?` : `I think it's one of these. Which one?`);
      track('quick_add_link_found', { results: suggestions.length });
    } catch {
      if (seq !== linkSeq || !sheet) return;
      if (isSocialLink(text)) { openFormFromShareFallback(text); return; }
      box.innerHTML = '<div class="qa-hint">Could not read that link right now. Try typing the restaurant name.</div>';
    }
  }

  function choose (place) {
    const existing = savedMatch(place.name);
    if (existing) {
      say(`${existing.name} is already in your den! Opening it for you.`);
      setTimeout(() => { close(); app().openDetailModal(existing.id); }, 900);
      return;
    }
    pick = { ...place };
    sheet.classList.add('step-2');
    sheet.querySelector('.qa-place-name').textContent = pick.name;
    sheet.querySelector('.qa-cuisine').value = pick.cuisine || '';
    sheet.querySelector('.qa-place-meta').textContent = [pick.address, Number.isFinite(pick.dist) ? app().fmtDist(pick.dist) + ' away' : ''].filter(Boolean).join(' · ');
    const flavor = pick.cuisine ? `${pick.cuisine}! ` : '';
    // From a food post: you haven't been yet, so default to Want to Try with
    // the dish from the video - then open the full Log It form with everything
    // filled in, so she reviews it and taps Save herself (Connie, 2026-12-05:
    // a share should never land on the list without the form asking first).
    if (pick.source === 'social') {
      setStatus('want-to-try');
      if (pick.dish) sheet.querySelector('.qa-dish').value = pick.dish;
      say('Found it! Opening the form so you can check it and save.');
      track('quick_add_social_to_form', {});
      const p0 = pick;
      setTimeout(() => {
        // She may have saved or closed inside the pause: the pick is
        // gone (or a different one) and the form must not pop over it.
        if (pick !== p0) return;
        moreDetails();
        // No "Found it" popup over the form (owner, 2026-12-07: it covered
        // the fields and told her what the filled form already shows).
        // The filled-in fields are the confirmation.
      }, 650);
      return;
    }
    track('quick_add_place_picked', { source: pick.source, hasCuisine: !!pick.cuisine });
    // ftb-v255: confirming the place opens the form READY to save. Want
    // to Try is picked for her - visibly selected, one tap to change it
    // to Here now or Went before - and the glowing top save is live from
    // this moment, never a greyed ornament gated on more input.
    setStatus('want-to-try');
    say(`${flavor}Have you been, or is it on your hit list?`);
  }

  function setStatus (s) {
    visitChoice = s;
    status = s === 'visited-before' ? 'visited' : s;
    sheet.querySelectorAll('.qa-status').forEach(b => {
      b.classList.toggle('active', b.dataset.status === s);
      b.setAttribute('aria-pressed', String(b.dataset.status === s));
    });
    sheet.classList.toggle('been', status === 'visited');
    sheet.classList.toggle('want', status === 'want-to-try');
    sheet.classList.toggle('went-before', s === 'visited-before');
    sheet.querySelector('.qa-dish').placeholder = status === 'visited' ? 'What did you have? (optional)' : 'Heard about a must-order dish? (optional)';
    say('Photo or video? Both optional. Save, then share.');
    syncSave();
  }

  function syncSave () {
    if (!sheet) return;
    const busy = app().foodMediaBusy();
    const switching = !!window._ftbAccountSwitching;
    sheet.querySelector('.qa-save').disabled = !pick || !status || busy || switching;
    sheet.querySelector('.qa-save').textContent = status === 'visited' ? 'Save my visit' : 'Save place';
    // The glowing top save (ftb-v254, re-specced ftb-v255): the sheet
    // carries the same bar as the full form, pinned at its top - but it
    // only exists on the step-2 form (cub.css hides it during search and
    // selection), and because confirming a place defaults the status, it
    // is live the moment it appears. It mirrors the footer button.
    const topSave = sheet.querySelector('.qa-save-top');
    if (topSave) {
      topSave.disabled = !pick || !status || busy || switching;
      topSave.textContent = status === 'visited' ? 'Save my visit' : 'Save place';
    }
    // A disabled save must say why (it used to just sit greyed out, e.g. for
    // a visited-before entry with no date picked).
    const hint = sheet.querySelector('.qa-save-hint');
    if (hint) hint.textContent = busy ? 'Adding your media... save unlocks when it finishes.'
      : switching ? 'Your account is still loading... save unlocks in a moment.'
      : pick && !status ? 'Pick Want to Try or Visited to save'
      : 'Video: Grizzly, 15s; clips stay on this device.';
  }

  function setStars (n) {
    stars = n;
    sheet.querySelectorAll('.qa-star').forEach((b, i) => b.classList.toggle('on', i < n));
    say(['', 'Oof. Noted, we will steer clear.', 'Meh. Good to know.', 'Solid spot.', 'Ooh, a keeper!', 'Five stars! The bear approves.'][n]);
  }

  async function aiFill () {
    if (!pick) return;
    if (!app().hasGrizzly()) { app().showGrizzlyUpsell('smartfill'); return; }
    const target = pick;
    const generation = _dataGeneration;
    const isCurrent = () => pick === target && generation === _dataGeneration && !sheet.classList.contains('hidden');
    say('Sniffing out the details…');
    try {
      const data = await app().AI.smartFill(target.name, target.address || '');
      if (!isCurrent()) return;
      if (data.cuisine) sheet.querySelector('.qa-cuisine').value = data.cuisine;
      if (data.priceRange) pick.priceRange = Number(data.priceRange) || 0;
      if (data.description) pick.notes = data.description;
      if (Array.isArray(data.tags)) pick.tags = data.tags.slice(0, 6);
      say(`Filled in: ${[data.cuisine, data.priceRange ? '$'.repeat(Number(data.priceRange)) : '', data.tags?.length ? 'tags' : ''].filter(Boolean).join(', ') || 'what I could find'}.`);
    } catch (err) {
      if (!isCurrent()) return;
      console.warn('[FTB] Quick Add smart fill failed:', err);
      say("I couldn't find more just now. You can still save it.");
    }
  }

  let saving = false;
  function save () {
    if (!pick || !status) return;
    const a = app();
    if (a.foodMediaBusy()) { a.showToast('Please wait', 'Finish adding media before saving.', 'info'); return; }
    if (window._ftbAccountSwitching) { a.showToast('Please wait', 'Your account is still loading. Give it a second, then save again.', 'info'); return; }
    const atLimit = typeof a.isPremium === 'function' && !a.isPremium() && state.restaurants.length >= FREE_RESTAURANT_LIMIT;
    const today = a.iso();
    const visitDate = visitChoice === 'visited-before' ? sheet.querySelector('.qa-visit-date').value : today;
    if (visitChoice === 'visited-before' && !sheet.querySelector('.qa-visit-date').checkValidity()) {
      sheet.querySelector('.qa-details').open = true;
      sheet.querySelector('.qa-visit-date').reportValidity();
      return;
    }
    const cuisine = sheet.querySelector('.qa-cuisine').value.trim().slice(0, 40);
    const dish = sheet.querySelector('.qa-dish').value.trim().slice(0, 80);
    const r = {
      id: a.uid(), name: pick.name.slice(0, 80), cuisine, priceRange: pick.priceRange || 0,
      address: pick.address || '', lat: Number.isFinite(pick.lat) ? pick.lat : null, lng: Number.isFinite(pick.lng) ? pick.lng : null,
      website: pick.website || '', photo: '', googleRating: pick.rating || 0, googleReviews: pick.reviews || 0,
      myRating: status === 'visited' ? stars : 0, notes: sheet.querySelector('.qa-notes').value.trim() || pick.notes || '', tags: pick.tags || [],
      collectionId: null, priority: '', status, dateAdded: today,
      links: pick.sourceUrl ? [{ url: pick.sourceUrl.slice(0, 500), added: today }] : [],
      dateVisited: status === 'visited' ? visitDate || null : null, updatedAt: Date.now(), visits: [],
    };
    if (status === 'visited') r.visits.push({ date: visitDate, note: '', rating: stars, dish, photo, ...(video ? { video } : {}) });
    a.setMediaOn(r, attachments);
    if (r.visits[0]) a.setMediaOn(r.visits[0], attachments);
    if (atLimit) {
      // Over the free limit: the spot waits, and is saved the moment they go Grizzly.
      if (typeof a.holdSpotForGrizzly === 'function') a.holdSpotForGrizzly(r, dish ? { name: dish, verdict: status === 'visited' ? (verdict || 'ok') : 'want' } : null);
      else a.showGrizzlyUpsell('limit');
      saving = true;
      close();
      saving = false;
      return;
    }
    state.restaurants.unshift(r);
    if (dish) a.upsertDish(r, { name: dish, verdict: status === 'visited' ? (verdict || (stars >= 4 ? 'again' : stars && stars <= 2 ? 'skip' : 'ok')) : 'want', media: attachments, date: status === 'visited' ? visitDate : today });
    else a.saveData();
    // Cave points are derived from the saved list, so a spot whose save did
    // not actually persist must not stay on it: no points for a failed save.
    if (a.saveData() === false) {
      state.restaurants = state.restaurants.filter(x => x.id !== r.id);
      a.renderAll();
      a.showToast('Could not save', 'Your account is still loading. Give it a second, then save again.', 'error');
      return;
    }
    if (!Number.isFinite(r.lat) && r.address && typeof a.geocodeAddress === 'function') a.geocodeAddress(r.id, r.address);
    a.renderAll();
    track('quick_add_saved', { status, source: pick.source, stars, hasDish: !!dish, hasPhoto: !!photo });
    saving = true;
    close();
    saving = false;
    if (photo) a.photoReveal(photo, dish || r.name);
    a.showToast(status === 'visited' ? `${r.name} logged` : `${r.name} saved`, status === 'visited' ? 'Your visit is saved. Sharing is up to you.' : 'On your Want to Try list.', 'success', { label: 'Share', run: () => a.sharePlace(r) });
    if (typeof a.celebrateMilestones === 'function') a.celebrateMilestones();
    a.offerShareMeal({ r, dish, verdict: status === 'visited' ? verdict || 'ok' : '', photo, video, media: attachments, note: r.notes, rememberedVisit: visitChoice === 'visited-before', afterSave: true });
    if (welcomeActive) { resumeWelcome(true); return; }
    buddyTip(status === 'want-to-try' && !dish ? `Tip: open ${r.name} and add a must-try dish to your Crave List.` : '', true);
  }

  // A social share whose restaurant the lookup could not spot: do NOT dead
  // end at "type its name" - open the full Log It form anyway, link filled
  // in, Want to Try picked, best name guess from the share text in place.
  // (Connie, 2026-12-05: the form should pop up and ask - even when the
  // post itself hides the name, which TikTok shares often do.)
  function openFormFromShareFallback (text) {
    const url = (String(text).match(SOCIAL_LINK) || [''])[0];
    // The name guess must be a name, not share-sheet filler: drop the
    // "Check this out" lead-ins and the bare platform name the share
    // sheet tacks on, and leave the field empty when nothing that
    // reads like a place name survives (the form asks for the name).
    let nameGuess = String(text).replace(/https?:\/\/\S+/g, ' ').split(/\r?\n/).map(l => l.trim()).find(l => l.length > 1) || '';
    nameGuess = nameGuess
      .replace(/^(check (this|it|out)|watch( this)?|shared?( (this|it|from|via))?|from|via)\b[:\s-]*/i, '')
      .replace(/\b(on|via|from|at)\s+(tiktok|instagram|youtube|facebook|threads|yelp)\s*$/i, '')
      .replace(/^(tiktok|instagram|youtube|facebook|threads|yelp)$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    pick = { name: nameGuess.slice(0, 120), address: '', website: url, source: 'social', sourceUrl: url, cuisine: '', dish: '' };
    setStatus('want-to-try');
    say('I could not spot the restaurant in that post, so here is the form with the link filled in. Add the name and tap Save.');
    track('quick_add_social_form_fallback', {});
    setTimeout(() => { moreDetails(); }, 500);
  }

  function moreDetails () {
    if (!pick) return;
    const p = pick;
    // A shared post changes custody here: the sheet hands it to the full
    // form. The old close() deleted the Cub's share stash and nothing
    // stashed the form, so when sign-in settling (or signing in) hid the
    // form for the account switch, the resume pass found nothing and the
    // share was gone for good - a Facebook share that arrived while
    // signed out died exactly there (Connie, 2026-12-17). Move the share
    // into the form's own stash instead, so the same resume that reopens
    // website shares reopens this form after sign-in. Saving the form or
    // closing it on purpose clears that stash (closeModal in app.js), so
    // a dealt-with share never resurrects.
    let fromShare = p.source === 'social';
    try { if (localStorage.getItem(PENDING_SHARE_KEY)) fromShare = true; } catch { /* private mode */ }
    if (fromShare) {
      try {
        localStorage.removeItem(PENDING_SHARE_KEY);
        localStorage.setItem('ftb_pending_webshare_v1', JSON.stringify({
          title: p.name || '', url: p.sourceUrl || p.website || '', text: '', addr: p.address || '', at: Date.now(),
        }));
      } catch { /* private mode */ }
      close({ keepShare: true });
    } else {
      close();
    }
    app().openAddModalPreFilled(p.name, sheet?.querySelector('.qa-cuisine')?.value || p.cuisine || '', {
      name: p.name, address: p.address || '', website: p.website || '', lat: p.lat, lon: p.lng,
      quickDish: sheet.querySelector('.qa-dish').value.trim(),
      quickVerdict: verdict || (stars >= 4 ? 'again' : stars && stars <= 2 ? 'skip' : 'ok'),
      quickUnknownDate: visitChoice === 'visited-before' && !sheet.querySelector('.qa-visit-date').value,
      sourceUrl: p.sourceUrl || '',
    });
    app().setFormMedia(attachments);
    const formDish = document.getElementById('form-dish');
    if (formDish) formDish.value = sheet.querySelector('.qa-dish').value.trim();
    document.getElementById('form-notes').value = sheet.querySelector('.qa-notes').value.trim() || p.notes || '';
    document.getElementById('form-price').value = p.priceRange || '';
    document.getElementById('form-tags').value = (p.tags || []).join(', ');
    document.getElementById('form-google-rating').value = p.rating || '';
    document.getElementById('form-google-reviews').value = p.reviews || '';
    app().setFormStars(stars);
    document.querySelectorAll('input[name="form-status"]').forEach(radio => {
      radio.checked = radio.value === (status || 'want-to-try');
      if (radio.checked) radio.dispatchEvent(new Event('change'));
    });
    document.getElementById('form-date-visited').value = status === 'visited'
      ? (visitChoice === 'visited-before' ? sheet.querySelector('.qa-visit-date').value : app().iso()) : '';
  }

  function build () {
    const el = document.createElement('div');
    el.id = 'quick-add-overlay';
    el.className = 'modal-overlay hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'qa-title');
    el.innerHTML = `
      <div class="modal-card qa-card">
        <div class="qa-top">
          <div class="qa-head">
            <img class="qa-avatar" src="${AVATAR}" alt="" />
            <div class="qa-say" aria-live="polite"></div>
            <button type="button" class="icon-btn qa-close" aria-label="Close">✕</button>
          </div>
          <h2 id="qa-title" class="qa-title">Add a spot</h2>
          <button type="button" class="btn-save-top qa-save-top" disabled>Save place</button>
        </div>
        <div class="qa-step-1">
          <input class="form-input qa-input" type="text" maxlength="120" autocomplete="off" enterkeyhint="search"
            placeholder="Name, or paste a TikTok, Instagram or Maps link" aria-label="Restaurant name, or a TikTok, Instagram or Google Maps link" />
          <div class="qa-suggs"></div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="qa-scan-btn btn-ghost btn-sm" style="flex:1;justify-content:center">🧾 Scan receipt or screenshot <span class="gz-badge" style="margin-left:4px">GRIZZLY</span></button>
            <input type="file" accept="image/*" class="qa-scan-file hidden" />
          </div>
          <details class="qa-import-options"><summary>Import a list instead</summary><button type="button" class="qa-import">Have a list in your notes? <strong>Import it all at once</strong></button></details>
        </div>
        <div class="qa-step-2">
          <div class="qa-place">
            <div class="qa-place-name"></div>
            <div class="qa-place-meta"></div>
            <button type="button" class="qa-change">Not it? Search again</button>
          </div>
          <div class="qa-statuses">
            <button type="button" class="qa-status" data-status="visited" aria-pressed="false">Here now</button>
            <button type="button" class="qa-status" data-status="visited-before" aria-pressed="false">Went before</button>
            <button type="button" class="qa-status" data-status="want-to-try" aria-pressed="false">Want to try</button>
          </div>
          <div class="qa-media"><span class="qa-media-label">Up to 10 photos + 1 video (optional)</span>
            <img class="qa-photo-preview hidden" alt="Your photo" />
            <div class="qa-media-list"></div>
          </div>
          <details class="qa-details"><summary>Add details <span>Optional</span></summary>
          <div class="qa-details-body">
          <label class="qa-visit-date-wrap">Visit date (optional)<input class="form-input qa-visit-date" type="date" /></label>
          <div class="qa-been">
            <span class="qa-field-label">Your rating (optional)</span>
            <div class="qa-stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="qa-star" data-n="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
          </div>
          <div class="qa-extra">
            <div class="qa-row">
              <input class="form-input qa-dish" type="text" maxlength="80" autocomplete="off" aria-label="Dish (optional)" />
            </div>
          </div>
          <div class="qa-row">
            <input class="form-input qa-cuisine" type="text" maxlength="40" placeholder="Cuisine" aria-label="Cuisine" />
            <button type="button" class="qa-ai">Let Cub fill the rest${'<span class="gz-badge qa-ai-badge">GRIZZLY</span>'}</button>
          </div>
          <label>My notes (optional)<textarea class="form-input qa-notes" rows="3" maxlength="2000" placeholder="What you loved, what to order, tips for next time"></textarea></label>
          <button type="button" class="qa-more">More details</button>
          </div></details>
          <button type="button" class="btn-primary qa-save" disabled>Save place</button>
          <p class="qa-save-hint">Save first. Share a photo, video or Story card next.</p>
        </div>
      </div>`;
    document.body.appendChild(el);

    el.querySelector('.qa-import').addEventListener('click', () => {
      track('quick_add_import', {});
      close();
      setTimeout(() => app().showImportBookmarks?.(), 120);
    });

    const scanBtn = el.querySelector('.qa-scan-btn');
    const scanFile = el.querySelector('.qa-scan-file');
    scanBtn?.addEventListener('click', () => {
      if (typeof grizzlyLocked === 'function' && grizzlyLocked('receipt')) return;
      if (!window.AI?.scanReceiptOrScreenshot || !window.AI?.hasAccess?.()) {
        app().showToast?.('Scanner unavailable', 'Sign in with Grizzly to scan receipts or screenshots.', 'info');
        return;
      }
      scanFile?.click();
    });
    scanFile?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !sheet) return;
      const origHtml = scanBtn.innerHTML;
      scanBtn.disabled = true;
      scanBtn.textContent = 'Reading image…';
      say('Reading that screenshot for you…');
      track('quick_add_scan_started', {});
      try {
        const photo = await window.shrinkImageToJpeg(file);
        const info = await window.AI.scanReceiptOrScreenshot(photo, 'image/jpeg');
        if (!sheet) return;
        const topDish = info.dishes?.[0]?.name || '';
        const extraDishes = (info.dishes || []).slice(1, 4).map(d => d.name).join(', ');
        if (topDish) sheet.querySelector('.qa-dish').value = topDish;
        if (info.cuisine) sheet.querySelector('.qa-cuisine').value = info.cuisine;
        const noteBits = [info.note, extraDishes ? `Also spotted: ${extraDishes}` : '', info.totalSpend ? `Receipt total: $${info.totalSpend.toFixed(2)}` : ''].filter(Boolean);
        if (noteBits.length) sheet.querySelector('.qa-notes').value = noteBits.join(' · ').slice(0, 300);
        if (info.name) {
          input.value = info.name;
          renderSuggestions(info.name);
          searchMore(info.name);
          say(`Spotted ${info.name}${topDish ? ` (${topDish})` : ''}! Pick it below.`);
          track('quick_add_scan_done', { kind: info.kind, hasDish: !!topDish });
        } else {
          say("I couldn't spot a restaurant name in that image. Type it above!");
        }
      } catch (err) {
        console.warn('[FTB] Quick Add scan failed:', err);
        say("Couldn't read that image right now. Try typing the name.");
      } finally {
        scanBtn.disabled = false;
        scanBtn.innerHTML = origHtml;
      }
    });

    const input = el.querySelector('.qa-input');
    input.addEventListener('input', () => {
      const link = parseMapsLink(input.value);
      if (link) { choose(link); return; }
      if (isSocialLink(input.value)) { lookupLink(input.value); return; }
      linkSeq++;
      renderSuggestions(input.value);
      searchMore(input.value);
    });
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (suggestions[0]) choose(suggestions[0]);
      else if (input.value.trim()) choose({ name: input.value.trim(), cuisine: guessCuisine(input.value), source: 'typed' });
    });
    el.querySelector('.qa-suggs').addEventListener('click', e => {
      const btn = e.target.closest('.qa-sugg');
      if (!btn) return;
      if (btn.dataset.typed) choose({ name: input.value.trim(), cuisine: guessCuisine(input.value), source: 'typed' });
      else choose(suggestions[Number(btn.dataset.i)]);
    });
    el.querySelector('.qa-change').addEventListener('click', () => {
      el.classList.remove('step-2', 'been', 'want', 'went-before');
      pick = null; status = null; visitChoice = null;
      el.querySelectorAll('.qa-status').forEach(button => {
        button.classList.remove('active'); button.setAttribute('aria-pressed', 'false');
      });
      syncSave();
      input.focus(); say('Who are we looking for?');
    });
    el.querySelectorAll('.qa-status').forEach(b => b.addEventListener('click', () => setStatus(b.dataset.status)));
    el.querySelectorAll('.qa-star').forEach(b => b.addEventListener('click', () => setStars(Number(b.dataset.n))));
    el.querySelector('.qa-ai').addEventListener('click', aiFill);
    const attachMedia = async (source = 'library') => {
      if (source === 'video' && attachments.some(m => m.video)) { app().showToast('One video per moment', 'Remove your clip to record a replacement.', 'info'); return; }
      if (source === 'photo' && attachments.filter(m => !m.video).length >= 10) { app().showToast('10 photos per moment', 'Remove a photo to add another.', 'info'); return; }
      const media = await app().pickFoodMediaList(FOOD_MEDIA_MAX - attachments.length, source);
      if (!media.length) return;
      attachments = app().mergeFoodMedia(attachments, media);
      renderMedia();
      say('Your food memories are ready. Add more or save.');
    };
    const renderMedia = () => {
      photo = attachments[0]?.photo || '';
      video = attachments.find(m => m.video)?.video || '';
      const prev = el.querySelector('.qa-photo-preview');
      prev.src = app().safeUrl(photo);
      prev.classList.toggle('hidden', !photo);
      el.querySelector('.qa-media-list').innerHTML = attachments.length ? app().pendingMediaHtml(attachments) : '';
      el.querySelectorAll('.qa-media-list .pm-item').forEach((item, i) => {
        const image = item.querySelector('img');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'qa-cover-pick';
        button.dataset.cover = i;
        button.setAttribute('aria-label', `Use ${attachments[i].video ? 'video preview' : `photo ${i + 1}`} as cover`);
        button.setAttribute('aria-pressed', String(i === 0));
        image.replaceWith(button);
        button.appendChild(image);
        const label = document.createElement('span');
        label.textContent = i === 0 ? 'Cover' : 'Set cover';
        button.appendChild(label);
      });
      el.querySelector('.qa-media-label').textContent = attachments.length
        ? `${attachments.filter(m => !m.video).length}/10 photos${video ? ' + 1 video' : ''}. Tap a photo to set your cover.`
        : 'Up to 10 photos + 1 video (optional)';
    };
    el.querySelector('.qa-media-list').addEventListener('click', e => {
      const remove = e.target.closest('.pm-remove');
      if (remove) { attachments.splice(Number(remove.dataset.idx), 1); renderMedia(); }
      const cover = e.target.closest('.qa-cover-pick');
      if (cover) {
        const [chosen] = attachments.splice(Number(cover.dataset.cover), 1);
        attachments.unshift(chosen);
        renderMedia();
        el.querySelector('.qa-cover-pick').focus();
      }
    });
    const capture = app().addFoodCaptureActions(el.querySelector('.qa-media'), attachMedia);
    // Dropped files take the same road as picked ones (ftb-v242).
    app().wireDropZone(el.querySelector('.qa-media'), async files => {
      const media = await app().dropFoodMediaList(files, FOOD_MEDIA_MAX - attachments.length);
      if (!media.length) return;
      attachments = app().mergeFoodMedia(attachments, media);
      renderMedia();
      say('Your food memories are ready. Add more or save.');
    });
    capture.querySelector('.food-video-limits').remove();
    el.querySelector('.qa-save-hint').textContent = 'Video: Grizzly, 15s; clips stay on this device.';
    const cameraButton = capture.querySelector('[data-source="photo"]');
    cameraButton.classList.add('qa-photo');
    cameraButton.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Take photo</span>';
    const videoButton = capture.querySelector('[data-source="video"]');
    videoButton.classList.add('qa-video');
    videoButton.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-4v12l-6-4z"/></svg><span>Record video</span>';
    el.querySelector('.qa-save').addEventListener('click', save);
    el.querySelector('.qa-save-top').addEventListener('click', save);
    el.querySelector('.qa-more').addEventListener('click', moreDetails);
    el.querySelector('.qa-close').addEventListener('click', close);
    // A stray tap on the backdrop while a shared post is being read would lose it.
    el.addEventListener('click', e => { if (e.target === el && !linkBusy) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.classList.contains('hidden')) close(); });
    return el;
  }

  function openAdd (prefill = '') {
    app().invalidateFoodMedia();
    sheet = sheet || build();
    pick = null; status = null; visitChoice = null; stars = 0; verdict = null; photo = ''; video = '';
    attachments = [];
    sheet.querySelector('.qa-media-list').innerHTML = '';
    sheet.querySelector('.qa-media-label').textContent = 'Up to 10 photos + 1 video (optional)';
    sheet.querySelector('.qa-notes').value = '';
    sheet.classList.remove('step-2', 'been', 'want', 'went-before', 'share-mode');
    sheet.querySelector('.qa-details').open = false;
    sheet.querySelector('.qa-import-options').open = false;
    sheet.querySelector('.qa-visit-date').value = '';
    sheet.querySelector('.qa-visit-date').max = app().iso();
    sheet.querySelector('.qa-input').value = '';
    sheet.querySelector('.qa-dish').value = '';
    sheet.querySelector('.qa-cuisine').value = '';
    sheet.querySelector('.qa-save').disabled = true;
    const topSaveReset = sheet.querySelector('.qa-save-top');
    if (topSaveReset) { topSaveReset.disabled = true; topSaveReset.textContent = 'Save place'; }
    sheet.querySelector('.qa-photo-preview').classList.add('hidden');
    sheet.querySelectorAll('.qa-star').forEach(b => b.classList.remove('on'));
    sheet.querySelectorAll('.qa-status').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
    sheet.querySelector('.qa-ai-badge').classList.toggle('hidden', app().hasGrizzly());
    renderSuggestions('');
    say(nearbyPlaces().length ? "Where'd you find a good bite? Here's what's near you." : "Where'd you find a good bite? Type a name or paste a Maps link.");
    sheet.classList.remove('hidden');
    document.body.classList.add('overlay-open');
    hideBubble();
    track('quick_add_opened', {});
    setTimeout(() => sheet.querySelector('.qa-input').focus(), 60);
    // Shared to the app or pasted in: look it up right away.
    const shared = String(prefill || '').trim();
    if (shared) {
      // Kept until it's saved or closed, so a reload (or the Android app
      // reopening its page) picks the post back up instead of losing it.
      try { localStorage.setItem(PENDING_SHARE_KEY, JSON.stringify({ text: shared.slice(0, 2000), at: Date.now() })); } catch { /* private mode */ }
      const input = sheet.querySelector('.qa-input');
      const maps = parseMapsLink((shared.match(/https?:\/\/\S+/) || [shared])[0]);
      if (maps) { choose(maps); return; }
      input.value = isSocialLink(shared) ? (shared.match(SOCIAL_LINK) || [shared])[0] : shared;
      if (isSocialLink(shared)) lookupLink(shared);
      else input.dispatchEvent(new Event('input'));
    }
  }

  function close (opts = {}) {
    app().invalidateFoodMedia();
    // Closed on purpose (or saved): the shared post is dealt with. A
    // session reset is not a dismissal, though: the account switch closes
    // every sheet while sign-in settles, and eating the stash there lost
    // shares that landed on a cold start for good (Connie, 2026-12-07) -
    // the switch's completion pass resumes from the stash instead.
    if (!opts.keepShare) {
      try { localStorage.removeItem(PENDING_SHARE_KEY); } catch { /* private mode */ }
    }
    linkBusy = false;
    const wasOpen = sheet && !sheet.classList.contains('hidden');
    sheet?.classList.remove('share-mode');
    sheet?.classList.add('hidden');
    clearTimeout(searchTimer);
    if (typeof app().maybeHideOverlay === 'function') app().maybeHideOverlay();
    if (wasOpen && welcomeActive && !saving) resumeWelcome(false);
  }

  /* ── First-run welcome ───────────────────────────────────────
     Replaces five read-only slides with three things to actually do:
     turn on location, add a first spot, swipe a few dishes. Every step can
     be skipped. Quick Add hands back here when it saves or closes. */
  let welcomeEl = null;
  let welcomeStep = 0;
  let welcomeActive = false;
  let welcomeTimer = null;
  const welcomeDid = new Set();

  const WELCOME_STEPS = [
    { key: 'hi', title: "Hi! I'm Cub.", body: "I'll help you remember every great bite, and find the next one.", go: "Let's go", skip: 'Skip setup' },
    { key: 'location', title: 'Can I sniff around where you are?', body: "I'll show restaurants near you and give you a nudge when something you're craving is close.", go: 'Use my location', skip: 'Not now' },
    { key: 'spot', title: "What's a spot you love?", body: 'Or one you are dying to try. It takes about ten seconds.', go: 'Add my first spot', skip: 'Skip for now' },
    { key: 'swipe', title: 'Last thing: teach me your taste', body: "Swipe a few real dishes. Right if you'd eat it, left if not.", go: 'Show me the dishes', skip: "I'm all set" },
  ];

  function buildWelcome () {
    const el = document.createElement('div');
    el.id = 'cub-welcome';
    el.className = 'cub-welcome hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'cub-welcome-title');
    el.innerHTML = `
      <div class="cw-card">
        <img class="cw-avatar" src="${AVATAR}" alt="Cub the bear cub" />
        <div class="cw-dots" aria-hidden="true">${WELCOME_STEPS.map(() => '<i></i>').join('')}</div>
        <h2 id="cub-welcome-title" class="cw-title"></h2>
        <p class="cw-body"></p>
        <button type="button" class="btn-primary cw-go"></button>
        <button type="button" class="cw-skip"></button>
      </div>`;
    document.body.appendChild(el);
    el.querySelector('.cw-go').addEventListener('click', welcomeGo);
    el.querySelector('.cw-skip').addEventListener('click', () => {
      track('welcome_step_skipped', { step: WELCOME_STEPS[welcomeStep].key });
      if (welcomeStep === 0) finishWelcome(true); else showWelcomeStep(welcomeStep + 1);
    });
    return el;
  }

  // Arrived from a friend's invite: say so first, so it doesn't look ignored.
  function invitedWelcome (body) {
    let by = '';
    let ref = '';
    try { by = localStorage.getItem('ftb_invited_by_v1') || ''; ref = localStorage.getItem('ftb_ref_v1') || ''; } catch { /* private mode */ }
    if (!by && !ref) return body;
    const who = by || 'A friend';
    return `${who} invited you!${ref ? ' You get 14 days of Grizzly free when you upgrade.' : ''} ${body}`;
  }

  function showWelcomeStep (i) {
    if (i >= WELCOME_STEPS.length) { finishWelcome(false); return; }
    welcomeStep = i;
    const s = WELCOME_STEPS[i];
    welcomeEl.querySelector('.cw-title').textContent = s.title;
    welcomeEl.querySelector('.cw-body').textContent = s.key === 'hi' ? invitedWelcome(s.body) : s.body;
    welcomeEl.querySelector('.cw-go').textContent = s.go;
    welcomeEl.querySelector('.cw-skip').textContent = s.skip;
    welcomeEl.querySelectorAll('.cw-dots i').forEach((d, n) => d.classList.toggle('on', n <= i));
    welcomeEl.dataset.step = s.key;
    welcomeEl.classList.remove('hidden');
    document.body.classList.add('overlay-open');
    const card = welcomeEl.querySelector('.cw-card');
    card.classList.remove('cw-in'); void card.offsetWidth; card.classList.add('cw-in');
    track('welcome_step_shown', { step: s.key });
  }

  function welcomeGo () {
    const key = WELCOME_STEPS[welcomeStep].key;
    welcomeDid.add(key);
    track('welcome_step_done', { step: key });
    if (key === 'location') {
      try { app().enableLocation?.(); } catch { /* the browser asks; we move on either way */ }
      showWelcomeStep(welcomeStep + 1);
    } else if (key === 'spot') {
      welcomeEl.classList.add('hidden');
      openAdd();
    } else if (key === 'swipe') {
      finishWelcome(false);
      setTimeout(() => document.getElementById('bear-swipe-home')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    } else {
      showWelcomeStep(welcomeStep + 1);
    }
  }

  // Quick Add calls this when it saves or closes during the welcome.
  function resumeWelcome (saved) {
    if (!welcomeActive || WELCOME_STEPS[welcomeStep]?.key !== 'spot') return;
    if (!saved) welcomeDid.delete('spot');
    clearTimeout(welcomeTimer);
    welcomeTimer = setTimeout(() => { if (welcomeActive) showWelcomeStep(welcomeStep + 1); }, saved ? 900 : 150);
  }

  function finishWelcome (skippedAll) {
    welcomeActive = false;
    welcomeEl?.classList.add('hidden');
    try { app().dismissOnboarding?.(); } catch { /* keeps working without it */ }
    if (typeof app().maybeHideOverlay === 'function') app().maybeHideOverlay();
    track(skippedAll ? 'welcome_skipped' : 'welcome_done', { did: [...welcomeDid].join(',') });
    if (!skippedAll) app().showToast?.("You're all set!", 'Tap me any time for quick actions.', 'success');
  }

  function welcome () {
    if (state?.settings?.onboardingDone) return false;
    welcomeEl = welcomeEl || buildWelcome();
    welcomeActive = true;
    welcomeDid.clear();
    showWelcomeStep(0);
    return true;
  }

  /* ── Buddy ───────────────────────────────────────────────── */
  let buddy = null;
  let bubbleTimer = null;
  let lastAsk = null; // { rid, at }: the restaurant his last tip asked about

  const ACTIONS = [
    ['ask', 'Chat with Byte Cub', () => app().openChat?.()],
    ['add', 'Add a spot', () => openAdd()],
    ['ate', 'I just ate', () => app().openJustAte?.()],
    ['pick', 'Pick for me', () => app().openDecisionMode?.()],
    ['vote', 'Dinner vote with friends', () => app().openDinnerRooms?.()],
    ['swipe', 'Bear Swipe', () => { const m = document.getElementById('bear-swipe-home'); m?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }],
    ['hide', 'Hide the cub for a week', () => hideBuddy()],
  ];

  // Hidden only for this visit (from the chat's header). The old "hide for a
  // week" made Byte Cub vanish for days after one stray tap.
  function hiddenNow () {
    try { localStorage.removeItem(HIDE_KEY); return sessionStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
  }

  function buildBuddy () {
    const el = document.createElement('div');
    el.id = 'cub-buddy';
    el.className = 'cub-buddy';
    el.innerHTML = `
      <div class="cub-bubble hidden" role="status"><span class="cub-bubble-text"></span><button type="button" class="cub-bubble-x" aria-label="Dismiss tip">✕</button></div>
      <button type="button" class="cub-btn" aria-label="Chat with Byte Cub, your food assistant"><img src="${AVATAR}" alt="" /><span class="cub-btn-dot" aria-hidden="true"></span></button>`;
    document.body.appendChild(el);
    // Tapping the cub opens Byte Cub's chat, where every action lives.
    // If he just asked about a restaurant (his Crave List question), the
    // chat opens on that question, so typing the answer works.
    el.querySelector('.cub-btn').addEventListener('click', () => {
      const asked = lastAsk && Date.now() - lastAsk.at < 2 * 60 * 1000 ? lastAsk.rid : '';
      hideBubble();
      lastAsk = null;
      track('cub_chat_opened', { asked: !!asked });
      if (asked && app().askDishInChat) app().askDishInChat(asked);
      else app().openChat?.();
    });
    el.querySelector('.cub-bubble-x').addEventListener('click', e => { e.stopPropagation(); hideBubble(); lastAsk = null; });
    el.querySelector('.cub-bubble').addEventListener('click', e => {
      if (e.target.closest('.cub-bubble-x')) return;
      const { act, restaurant } = el.querySelector('.cub-bubble').dataset;
      hideBubble();
      lastAsk = null;
      if (act) ACTIONS.find(([k]) => k === act)?.[2]();
      else if (restaurant) (app().askDishInChat || app().openDetailModal)(restaurant);
    });
    return el;
  }

  function hideBuddy () {
    try { sessionStorage.setItem(HIDE_KEY, '1'); } catch { /* storage blocked */ }
    buddy?.remove();
    buddy = null;
    app().showToast?.('Byte Cub is napping', "He'll be back next time you open the app. The ＋ button still adds spots.", 'info');
  }

  function hideBubble () {
    clearTimeout(bubbleTimer);
    buddy?.querySelector('.cub-bubble')?.classList.add('hidden');
  }

  // One relevant tip, based on what you've been doing.
  function pickTip () {
    const list = state?.restaurants || [];
    if (!list.length) return { text: "Let's add your first spot! Tap here.", act: 'add' };
    // Places you said "Not sure" about aren't asked again.
    let skip = [];
    try { skip = JSON.parse(localStorage.getItem('ftb_cub_ask_skip_v1') || '[]'); } catch { /* private mode */ }
    const ask = r => !(r.dishes || []).length && !(Array.isArray(skip) && skip.includes(r.id));
    // No "what did you order" bubble (Connie, 2026-12-07): that ask only
    // ever made sense for a place already visited, and pop-ups are for
    // Want to Try spots only. The bubble's one restaurant tip is the
    // Want to Try one below.
    const wantNoDish = list.find(r => r.status === 'want-to-try' && ask(r));
    if (wantNoDish) return { text: `Heard what to order at ${wantNoDish.name}? Tap me to add it to your Crave List.`, restaurant: wantNoDish.id };
    return { text: "Hungry? Let's swipe some dishes.", act: 'swipe' };
  }

  function buddyTip (text = '', force = false) {
    if (!buddy) return;
    let shown = false;
    try { shown = sessionStorage.getItem(TIP_KEY) === '1'; } catch { /* private mode */ }
    if (shown && !force) return;
    // Byte Cub is already saying something (app.js showToast): one thing at a time.
    if (document.body.classList.contains('cub-talking') && !force) return;
    const tip = text ? { text } : pickTip();
    if (!tip?.text) return;
    // Calm rule: an unbidden tip takes the one unbidden slot, so it can
    // never stack on top of a nearby alert or a rate ask - whichever
    // surface comes first wins, the other waits. A tip answering her
    // own tap (force, right after she saves a spot) is not unbidden
    // and skips the slot. The session flag stays unset on a skip, so
    // the tip can still show later.
    if (!force && window.claimCalmSlot && !window.claimCalmSlot()) return;
    const bubble = buddy.querySelector('.cub-bubble');
    bubble.querySelector('.cub-bubble-text').textContent = tip.text;
    bubble.dataset.act = tip.act || '';
    bubble.dataset.restaurant = tip.restaurant || '';
    lastAsk = tip.restaurant ? { rid: tip.restaurant, at: Date.now() } : null;
    bubble.classList.remove('hidden');
    try { sessionStorage.setItem(TIP_KEY, '1'); } catch { /* private mode */ }
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(hideBubble, 9000);
  }

  function init () {
    if (!hiddenNow() && !document.getElementById('cub-buddy')) {
      buddy = buildBuddy();
      setTimeout(() => {
        // Not over another screen, and not before onboarding is done.
        if (welcomeActive || document.body.classList.contains('overlay-open') || !state?.settings?.onboardingDone) return;
        buddyTip();
      }, 8000);
    }
  }

  // A post shared in the last half hour that was never saved or closed
  // (the page reloaded under it): open it again. True if it did. The
  // window matches the website share's: a share that lands signed out
  // waits out the whole sign-in, and signing in can leave the app and
  // come back (Google in Chrome) or take a password reset - at the old
  // 5 minutes the stash quietly expired mid-sign-in and the post was
  // lost with no word to the user (Connie, 2026-12-17).
  function resumeShare () {
    let pending = null;
    try { pending = JSON.parse(localStorage.getItem(PENDING_SHARE_KEY) || 'null'); } catch { /* bad value */ }
    if (!pending?.text || !(Date.now() - Number(pending.at) < 30 * 60 * 1000)) {
      try { localStorage.removeItem(PENDING_SHARE_KEY); } catch { /* private mode */ }
      return false;
    }
    track('quick_add_share_resumed', {});
    openAdd(pending.text);
    return true;
  }

  // Signed in to an account that already set up: close it without a toast.
  function endWelcome () {
    clearTimeout(welcomeTimer);
    welcomeActive = false;
    welcomeEl?.classList.add('hidden');
  }

  function resetSession () {
    endWelcome();
    close({ keepShare: true });
    hideBubble();
    lastAsk = null;
  }

  return { init, openAdd, close, welcome, endWelcome, resetSession, guessCuisine, parseMapsLink, tip: buddyTip, hide: hideBuddy, resumeShare, syncSave, rankShareCandidates };
})();

document.addEventListener('DOMContentLoaded', () => window.Cub.init());
