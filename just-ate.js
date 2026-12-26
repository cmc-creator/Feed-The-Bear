/* ════════════════════════════════════════════════════════════
   Feed The Bear - Just Ate (10-second meal & receipt logger)
   Extracted cleanly from app.js. Loads via <script defer> right after app.js
   so all shared globals stay seamlessly linked.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ── Just Ate: log a meal in about ten seconds ──────────────── */
// `found`: a real restaurant picked from search (Google), used when it isn't saved yet.
let _justAte = { placeId: null, verdict: null, media: [], stars: 0, found: null, results: [], confirmed: false };
let _justAteSearchTimer = null;
let _justAteSearchSeq = 0;

// Neighborhood, city and state where you are now ("Arcadia, Phoenix, Arizona"),
// for Byte Cub to talk about. Looked up once per ~1 km moved; '' when unknown.
let _areaName = { key: '', name: '' };
async function userAreaName () {
  if (!Number.isFinite(state.userLat)) return '';
  const key = `${state.userLat.toFixed(2)},${state.userLng.toFixed(2)}`;
  if (_areaName.key === key) return _areaName.name;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${state.userLat.toFixed(3)}&lon=${state.userLng.toFixed(3)}`,
      { headers: { 'Accept-Language': 'en' }, signal: ctrl.signal }).finally(() => clearTimeout(timer));
    const a = (await resp.json())?.address || {};
    const name = [a.neighbourhood || a.suburb, a.city || a.town || a.village || a.county, a.state]
      .filter(Boolean).filter((x, i, all) => all.indexOf(x) === i).join(', ').slice(0, 120);
    _areaName = { key, name };
    return name;
  } catch { return ''; }
}

// Real restaurants matching what's typed (our Google Places search). [] when unavailable.
async function searchRealPlaces (q) {
  const at = Number.isFinite(state.userLat) ? `&lat=${state.userLat.toFixed(2)}&lng=${state.userLng.toFixed(2)}` : '';
  try {
  const resp = await apiGet(`/api/place-info?mode=search&q=${encodeURIComponent(q)}${at}`);
  if (!resp.ok) return [];
  const list = (await resp.json())?.places;
  return Array.isArray(list) ? list.filter(p => p && p.name) : [];
  } catch { return []; }
}

function searchJustAtePlaces () {
  clearTimeout(_justAteSearchTimer);
  const q = (document.getElementById('just-ate-place')?.value || '').trim();
  if (q.length < 3) { _justAte.results = []; renderJustAtePlaces(); return; }
  const seq = ++_justAteSearchSeq;
  _justAteSearchTimer = setTimeout(async () => {
  const found = await searchRealPlaces(q);
  if (seq !== _justAteSearchSeq) return;
  const saved = new Set(state.restaurants.map(r => normalizeName(r.name)));
  _justAte.results = found.filter(p => !saved.has(normalizeName(p.name))).slice(0, 5);
  renderJustAtePlaces();
  }, 450);
}

function setJustAteStars (n) {
  _justAte.stars = n;
  document.querySelectorAll('#just-ate-stars .ja-star').forEach(b => {
  b.classList.toggle('on', Number(b.dataset.n) <= n);
  b.setAttribute('aria-checked', String(Number(b.dataset.n) === n));
  });
}

function justAteSuggestions (query = '') {
  const q = dishKey(query);
  const list = state.restaurants || [];
  if (q) return list.filter(r => dishKey(r.name).includes(q)).slice(0, 6);
  // Nothing typed: nearest spots first, then the ones you touched most recently.
  return [...list]
  .sort((a, b) => (distOf(a) - distOf(b)) || (b.updatedAt || 0) - (a.updatedAt || 0))
  .slice(0, 6);
}

function renderJustAtePlaces () {
  const box = document.getElementById('just-ate-places');
  const input = document.getElementById('just-ate-place');
  if (!box || !input) return;
  const typed = input.value.trim();
  const picks = justAteSuggestions(typed);
  const exact = picks.some(r => dishKey(r.name) === dishKey(typed)) || dishKey(_justAte.found?.name) === dishKey(typed);
  const results = _justAte.results || [];
  box.innerHTML = picks.map(r => {
  const dist = distOf(r);
  return `<button type="button" class="ja-place${r.id === _justAte.placeId ? ' active' : ''}" data-id="${escHtml(r.id)}" aria-pressed="${r.id === _justAte.placeId}">
    <span class="ja-place-name">${escHtml(r.name)}</span><span class="ja-place-dist">${escHtml([r.status === 'want-to-try' ? 'On your list' : 'Saved', Number.isFinite(dist) ? fmtDist(dist) : ''].filter(Boolean).join(' · '))}</span>
  </button>`;
  }).join('') + results.map((p, i) => {
  const on = !!(_justAte.found && _justAte.found.placeId === p.placeId);
  return `<button type="button" class="ja-place ja-place-real${on ? ' active' : ''}" data-g="${i}" aria-pressed="${on}">
    <span class="ja-place-name">${escHtml(p.name)}</span><span class="ja-place-dist">${escHtml([p.rating ? `★ ${p.rating.toFixed(1)}` : '', p.address].filter(Boolean).join(' · '))}</span>
  </button>`;
  }).join('') + (typed && !exact
  ? `<button type="button" class="ja-place ja-place-new${_justAte.placeId === null && !_justAte.found ? ' active' : ''}" data-new="1">+ Use “${escHtml(typed)}”</button>`
  : '');
  syncJustAteSave();
}

function syncJustAteSave () {
  const btn = document.getElementById('just-ate-save');
  const typed = (document.getElementById('just-ate-place')?.value || '').trim();
  const off = foodMediaBusy() || !!window._ftbAccountSwitching || !(_justAte.placeId || typed);
  if (btn) btn.disabled = off;
  // ftb-v255: the glowing top save ARRIVES with confirmation - it is not
  // on the form at all while she is still searching, and appears, live,
  // at the top the moment she picks the place she ate at (its disabled
  // state then mirrors the footer button, e.g. while media uploads).
  const topBtn = document.getElementById('just-ate-save-top');
  if (topBtn) {
    topBtn.classList.toggle('hidden', !_justAte.confirmed);
    topBtn.disabled = off;
  }
}

// The place you are standing in (ftb-v256): users could not figure
// out how to log a place they were currently at. When Just Ate opens
// with location on, the nearest found place is named at the top of
// the card and picked, so the Log it bar is live on arrival - the
// same confirm-then-form shape as quick add. Only a genuinely close
// find (about a block) is auto-picked; anything farther stays a
// normal suggestion chip below, and typing or tapping Change takes
// the pick back at any time.
function suggestJustAteHere () {
  const strip = document.getElementById('just-ate-here');
  if (!strip) return;
  strip.classList.add('hidden');
  if (!state.locationEnabled || !Number.isFinite(state.userLat)) return;
  const HERE_MAX_M = 300;
  let best = null;
  (state.restaurants || []).forEach(r => {
    const d = distOf(r);
    if (d <= HERE_MAX_M && (!best || d < best.d)) best = { d, saved: r };
  });
  const els = Array.isArray(_homeDiscCache?.elements) ? _homeDiscCache.elements : [];
  els.forEach(el => {
    const t = el.tags || {};
    if (!t.name || !Number.isFinite(el._dist) || el._dist > HERE_MAX_M) return;
    if (best && el._dist >= best.d) return;
    const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
    best = { d: el._dist, found: {
      name: t.name, kind: String(t.cuisine || t.amenity || '').split(';')[0],
      address: [street, t['addr:city'] || ''].filter(Boolean).join(', '),
      lat: Number.isFinite(el.lat) ? el.lat : (el.center?.lat ?? null),
      lng: Number.isFinite(el.lon) ? el.lon : (el.center?.lon ?? null),
      rating: 0, reviews: 0, priceLevel: 0, placeId: '',
    } };
  });
  if (!best) return;
  const input = document.getElementById('just-ate-place');
  if (best.saved) {
    _justAte.placeId = best.saved.id;
    _justAte.found = null;
    if (best.saved.myRating && !_justAte.stars) setJustAteStars(best.saved.myRating);
  } else {
    _justAte.placeId = null;
    _justAte.found = best.found;
  }
  _justAte.confirmed = true;
  document.getElementById('just-ate-here-name').textContent =
    `${best.saved ? best.saved.name : best.found.name} · ${fmtDist(best.d)} away`;
  strip.classList.remove('hidden');
  // Render the chip list BEFORE filling the input: the list filters by
  // the input text, so filling it first would narrow the chips to just
  // this place and hide every other saved spot she might pick instead.
  renderJustAtePlaces();
  if (input) input.value = best.saved ? best.saved.name : best.found.name;
  syncJustAteSave();
}

function openJustAte (restaurantId = null, foundPlace = null) {
  invalidateFoodMedia();
  const overlay = document.getElementById('just-ate-overlay');
  if (!overlay) return;
  const preset = restaurantId ? state.restaurants.find(r => r.id === restaurantId) : null;
  _justAte = { placeId: preset?.id || null, verdict: null, media: [], stars: 0, found: null, results: [], confirmed: !!preset };
  document.getElementById('just-ate-place').value = preset?.name || '';
  const linkInput = document.getElementById('just-ate-link');
  if (linkInput) linkInput.value = '';
  const spendInput = document.getElementById('just-ate-spend');
  if (spendInput) spendInput.value = '';
  setJustAteStars(preset?.myRating || 0);
  document.getElementById('just-ate-dish').value = '';
  document.getElementById('just-ate-note').value = '';
  document.querySelectorAll('#just-ate-tags .ja-tag').forEach(t => t.classList.remove('active'));
  setJustAteMedia([]);
  document.querySelectorAll('#just-ate-verdicts .yo-btn').forEach(b => {
  b.classList.remove('active'); b.setAttribute('aria-checked', 'false');
  });
  renderJustAtePlaces();
  if (!preset && !foundPlace) suggestJustAteHere();
  // A place handed in by the "you are here" prompt (ftb-v342): picked and
  // confirmed the same way suggestJustAteHere picks one, so Log it is one
  // tap and the standing-here strip names it.
  if (foundPlace && !preset) {
    _justAte.found = {
      name: foundPlace.name, kind: foundPlace.kind || '',
      address: foundPlace.address || '',
      lat: Number.isFinite(foundPlace.lat) ? foundPlace.lat : null,
      lng: Number.isFinite(foundPlace.lng) ? foundPlace.lng : null,
      rating: foundPlace.rating || 0, reviews: foundPlace.reviews || 0,
      priceLevel: foundPlace.priceLevel || 0, placeId: foundPlace.placeId || '',
    };
    _justAte.confirmed = true;
    const input = document.getElementById('just-ate-place');
    renderJustAtePlaces();
    if (input) input.value = foundPlace.name;
    const strip = document.getElementById('just-ate-here');
    const hereName = document.getElementById('just-ate-here-name');
    if (strip && hereName) {
      hereName.textContent = Number.isFinite(foundPlace.distM)
        ? `${foundPlace.name} · ${fmtDist(foundPlace.distM)} away`
        : foundPlace.name;
      strip.classList.remove('hidden');
    }
    syncJustAteSave();
  }
  overlay.classList.remove('hidden');
  document.body.classList.add('overlay-open');
  trackProductEvent('just_ate_opened', { hasPreset: !!preset, fromHerePrompt: !!foundPlace });
  setTimeout(() => document.getElementById(preset || _justAte.confirmed ? 'just-ate-dish' : 'just-ate-place')?.focus(), 60);
}

async function scanJustAteImage (file) {
  const btn = document.getElementById('just-ate-scan-btn');
  const label = document.getElementById('just-ate-scan-label');
  if (btn) btn.disabled = true;
  if (label) label.textContent = 'Reading receipt / screenshot… 🐻';
  trackProductEvent('receipt_scan_started', { surface: 'just_ate' });
  try {
    const photo = await shrinkImageToJpeg(file);
    const info = await AI.scanReceiptOrScreenshot(photo, 'image/jpeg');
    const placeEl = document.getElementById('just-ate-place');
    const dishEl = document.getElementById('just-ate-dish');
    const spendEl = document.getElementById('just-ate-spend');
    const noteEl = document.getElementById('just-ate-note');
    if (info.name && placeEl) {
      placeEl.value = info.name;
      const saved = state.restaurants.find(x => dishKey(x.name) === dishKey(info.name));
      _justAte.placeId = saved?.id || null;
      _justAte.found = saved ? null : { name: info.name, address: info.address || '', kind: info.cuisine || '' };
      _justAte.confirmed = true;
      document.getElementById('just-ate-here')?.classList.add('hidden');
      renderJustAtePlaces();
      if (!saved) searchJustAtePlaces();
    }
    const dishes = Array.isArray(info.dishes) ? info.dishes : [];
    if (dishes[0]?.name && dishEl && !dishEl.value.trim()) dishEl.value = dishes[0].name;
    if (info.totalSpend && spendEl) spendEl.value = info.totalSpend.toFixed(2);
    const extraBits = [
      dishes.length > 1 ? `Also ordered: ${dishes.slice(1, 5).map(d => d.name).join(', ')}` : '',
      info.note || '',
    ].filter(Boolean);
    if (extraBits.length && noteEl && !noteEl.value.trim()) noteEl.value = extraBits.join(' · ').slice(0, 300);
    trackProductEvent('receipt_scan_done', { surface: 'just_ate', kind: info.kind, hasName: !!info.name, hasSpend: !!info.totalSpend, dishCount: dishes.length });
    const summary = [info.name, dishes[0]?.name, info.totalSpend ? `$${info.totalSpend.toFixed(2)}` : ''].filter(Boolean).join(' · ');
    showToast(summary ? 'Scanned!' : 'Scan complete', summary || 'Fill in any missing details and tap Log it.', summary ? 'success' : 'info');
  } catch (err) {
    console.warn('[FTB] Just Ate scan failed:', err);
    showToast('Scan failed', 'Byte Cub could not read that image right now. Try a clearer photo.', 'error');
  } finally {
    if (btn) btn.disabled = false;
    if (label) label.textContent = 'Scan receipt or screenshot';
  }
}

function setJustAteMedia (list = []) {
  _justAte.media = mergeFoodMedia([], list);
  const n = _justAte.media.length;
  const preview = document.getElementById('just-ate-photo-preview');
  const label = document.getElementById('just-ate-photo-label');
  if (label) label.textContent = n ? `Add more (${n}/${FOOD_MEDIA_MAX})` : 'Add photos & videos';
  if (!preview) return;
  preview.classList.toggle('hidden', !n);
  preview.innerHTML = n ? pendingMediaHtml(_justAte.media) : '';
}

// Tapping a tag adds it to the note, tapping again takes it out.
function toggleJustAteTag (btn) {
  const noteEl = document.getElementById('just-ate-note');
  if (!noteEl || !btn) return;
  const tag = btn.textContent.trim();
  const parts = noteEl.value.split(/\s*·\s*/).map(s => s.trim()).filter(Boolean);
  const i = parts.indexOf(tag);
  if (i === -1) parts.push(tag); else parts.splice(i, 1);
  noteEl.value = parts.join(' · ');
  btn.classList.toggle('active', i === -1);
}

function closeJustAte () {
  invalidateFoodMedia();
  document.getElementById('just-ate-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

function saveJustAte () {
  if (foodMediaBusy()) { showToast('Please wait', 'Finish adding media before saving.', 'info'); return; }
  if (window._ftbAccountSwitching) { showToast('Please wait', 'Your account is still loading. Give it a second, then save again.', 'info'); return; }
  const placeName = (document.getElementById('just-ate-place')?.value || '').trim();
  const dishName = (document.getElementById('just-ate-dish')?.value || '').trim();
  const spendRaw = parseFloat(document.getElementById('just-ate-spend')?.value || '');
  const spendVal = Number.isFinite(spendRaw) && spendRaw > 0 && spendRaw < 100000 ? Math.round(spendRaw * 100) / 100 : null;
  const note = (document.getElementById('just-ate-note')?.value || '').trim().slice(0, 300);
  const media = _justAte.media || [];
  const photo = media[0]?.photo || '';
  let r = state.restaurants.find(x => x.id === _justAte.placeId);
  // A typed name that matches a saved spot exactly counts as that spot.
  if (!r && placeName) r = state.restaurants.find(x => dishKey(x.name) === dishKey(placeName));
  const isNew = !r;
  if (isNew) {
  if (!placeName) return;
  if (typeof isPremium === 'function' && !isPremium() && state.restaurants.length >= FREE_RESTAURANT_LIMIT) {
    showToast('Cub limit reached', `Cub includes up to ${FREE_RESTAURANT_LIMIT} spots. Upgrade to Grizzly for unlimited saves.`, 'info');
    showGrizzlyUpsell('limit');
    return;
  }
  const today = iso();
  // A real restaurant picked from search brings its address, map pin, cuisine and Google rating.
  const f = _justAte.found && dishKey(_justAte.found.name) === dishKey(placeName) ? _justAte.found : null;
  const kind = String(f?.kind || '').replace(/\s*(restaurant|food|place)$/i, '').replace(/^(restaurant|food)$/i, '');
  r = {
    id: uid(), name: placeName.slice(0, 80), cuisine: kind.slice(0, 40), priceRange: f?.priceLevel || 0,
    address: f?.address || '', lat: Number.isFinite(f?.lat) ? f.lat : null, lng: Number.isFinite(f?.lng) ? f.lng : null,
    website: '', photo: '', googleRating: f?.rating || 0, googleReviews: f?.reviews || 0, myRating: 0, notes: '', tags: [],
    collectionId: null, priority: '', status: 'visited', dateAdded: today, dateVisited: today,
    updatedAt: Date.now(), visits: [],
  };
  state.restaurants.unshift(r);
  }

  if (!Array.isArray(r.visits)) r.visits = [];
  const stars = _justAte.stars || 0;
  const visit = { date: iso(), note, rating: stars, dish: dishName, spend: spendVal };
  if (stars) r.myRating = stars;
  addLinkTo(r, document.getElementById('just-ate-link')?.value || '');
  setMediaOn(visit, media);
  if (!visit.photo) visit.photo = '';
  r.visits.push(visit);
  if (spendVal && typeof _invalidateSpendCache === 'function') _invalidateSpendCache();
  r.status = 'visited';
  r.dateVisited = r.dateVisited || iso();
  // First photo of a spot becomes its cover so the list stops showing placeholders.
  if (photo && !r.photo) r.photo = photo;
  r.updatedAt = Date.now();
  // Rate the dish with the same stars: an explicit verdict tap wins,
  // otherwise the stars decide (4-5 = order again, 1-2 = skip).
  const dish = dishName ? upsertDish(r, { name: dishName, verdict: _justAte.verdict || undefined, rating: stars || undefined, media, note: note || null }) : null;
  if (!dishName) saveData();
  const verdict = dish?.verdict || 'ok';

  closeJustAte();
  renderAll();
  if (photo) photoReveal(photo, dishName || r.name);
  if (stars >= 4) noteGoodMoment();
  trackProductEvent('just_ate_logged', { restaurantId: r.id, isNew, hasDish: !!dishName, hasPhoto: !!photo, mediaCount: media.length, hasNote: !!note, verdict: dishName ? verdict : null });
  showToast(`${r.name} is on your Been There list`,
  [stars ? '★'.repeat(stars) : '', dishName ? `${DISH_VERDICT_LABEL[verdict]}: ${dishName}` : ''].filter(Boolean).join(' · ') || 'Find it any time under Lists.',
  'success', { label: 'Share', run: () => sharePlace(r) });
  if (typeof celebrateMilestones === 'function') celebrateMilestones();
  offerShareMeal({ r, dish: dishName, verdict: dishName ? verdict : '', photo, video: media[0]?.video || '', media, note, afterSave: true });
}

// "At The Mission get the guacamole, skip the churros" — the text a friend
// actually wants before they go.
function buildOrderShareText (r) {
  const names = v => dishesOf(r).filter(d => d.verdict === v).map(d => d.name);
  const lines = [`What to order at ${r.name}${r.cuisine ? ` (${r.cuisine})` : ''}:`];
  // Recommend only real winners; fall back to "fine" dishes when there are none.
  const get = names('again').length ? names('again') : names('ok').slice(0, 2);
  if (get.length) lines.push(`Get: ${get.join(', ')}`);
  if (names('want').length) lines.push(`On my list: ${names('want').join(', ')}`);
  if (names('skip').length) lines.push(`Skip: ${names('skip').join(', ')}`);
  if (r.address) lines.push(r.address);
  const mapsLink = spotMapsLink(r);
  if (mapsLink) lines.push(mapsLink);
  lines.push('', `Saved with Feed The Bear ${location.origin}/`);
  return lines.join('\n');
}

async function shareYourOrder () {
  const r = state.restaurants.find(x => x.id === state.detailId);
  if (!r || !dishesOf(r).length) return;
  const text = buildOrderShareText(r);
  trackProductEvent('share_order_clicked', { restaurantId: r.id, dishes: dishesOf(r).length });
  // A story-sized picture card; the plain-text share below is the fallback.
  if (window.StoryCard) {
  try { await StoryCard.open(r, text); return; } catch (err) { console.warn('[FTB] story card failed:', err); }
  }
  if (navigator.share) {
  try { await navigator.share({ title: `What to order at ${r.name}`, text }); return; }
  catch (err) { if (err?.name === 'AbortError') return; }
  }
  try {
  await navigator.clipboard.writeText(text);
  showToast('Copied!', 'Paste it to a friend who is going.', 'success');
  } catch {
  showToast('Could not share', 'Your browser blocked sharing here.', 'error');
  }
}

function logYourOrder (verdict) {
  if (foodMediaBusy()) { showToast('Please wait', 'Finish adding media before saving.', 'info'); return; }
  if (window._ftbAccountSwitching) { showToast('Please wait', 'Your account is still loading. Give it a second, then save again.', 'info'); return; }
  const input = document.getElementById('your-order-input');
  const name = (input?.value || '').trim();
  if (!name) {
  input?.focus();
  showToast('What did you have?', 'Type the dish name first.', 'info');
  return;
  }
  const r = state.restaurants.find(x => x.id === state.detailId);
  const pending = _yoPendingMedia;
  const dish = upsertDish(r, { name, verdict, media: pending });
  if (!dish) return;
  input.value = '';
  if (pending.length) photoReveal(pending[0].photo, dish.name);
  setYourOrderPending([]);
  renderYourOrder(r.id);
  renderAll();
  const msg = verdict === 'want' ? `${dish.name} is on your Crave List for next time.`
  : verdict === 'again' ? `Saved: get the ${dish.name} again.`
  : verdict === 'skip' ? `Noted. You'll pass on the ${dish.name}.`
  : `${dish.name} logged.`;
  showToast(DISH_VERDICT_LABEL[verdict], msg, 'success');
}

function openDishTracker (restaurantId) {
  const r = state.restaurants.find(x => x.id === restaurantId);
  if (!r) return;
  state.detailId = restaurantId;
  document.getElementById('dish-title').textContent = '🍽️ Dish Tracker';
  document.getElementById('dish-restaurant-name').textContent = r.name;
  document.getElementById('dish-name-input').value = '';
  const dishNoteEl = document.getElementById('dish-note-input');
  if (dishNoteEl) dishNoteEl.value = '';
  _dishRating = 0;
  _renderDishRatingPicker(0);
  renderDishList(restaurantId);
  document.getElementById('dish-overlay').classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeDishTracker () {
  document.getElementById('dish-overlay').classList.add('hidden');
  maybeHideOverlay();
}

// "Cook it at home": Byte Cub writes a home-cook recipe for a dish you loved.
// The button is visible to everyone; only the recipe itself is Grizzly —
// it costs an AI call, and AI is a Grizzly perk.
async function cookDishAtHome (restaurantId, dishId) {
  const r = state.restaurants.find(x => x.id === restaurantId);
  const d = r && dishesOf(r).find(x => x.id === dishId);
  if (!r || !d) return;
  if (!AI.hasAccess()) { showGrizzlyUpsell('recipe'); return; }
  openRecipeModal(d, r);
  const body = document.getElementById('recipe-body');
  if (body) body.innerHTML = '<p class="recipe-loading">Byte Cub is writing your recipe… 🐻</p>';
  try {
    const prompt = `Write a practical home-cook recipe for "${d.name}", a ${r.cuisine || 'restaurant'} dish from ${r.name}${d.note ? ` (my note: ${d.note})` : ''}. Give ingredients with amounts, then numbered steps. Keep it doable in a home kitchen, under 300 words. Plain text, no markdown headings.`;
    const text = await AI.call(prompt, '', { maxTokens: 700, temperature: 0.7 });
    if (body) body.textContent = (text || '').trim() || 'Byte Cub came back empty-handed — try again in a moment.';
  } catch (err) {
    if (body) body.textContent = 'Could not fetch a recipe right now. Check your connection and try again.';
  }
}
function openRecipeModal (d, r) {
  document.getElementById('recipe-title').textContent = `🍳 ${d.name}`;
  document.getElementById('recipe-subtitle').textContent = `Cook it at home · ${r.name}`;
  document.getElementById('recipe-overlay').classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeRecipeModal () {
  document.getElementById('recipe-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}
function _renderDishRatingPicker (val) {
  document.querySelectorAll('.spm').forEach((s, i) => {
  s.classList.toggle('on', i < val);
  });
  _dishRating = val;
}
function addDish () {
  const name = document.getElementById('dish-name-input').value.trim();
  if (!name) { showToast('Name required', 'Enter a dish name.', 'error'); return; }
  const note = (document.getElementById('dish-note-input')?.value || '').trim().slice(0, 200);
  const r = state.restaurants.find(x => x.id === state.detailId);
  if (!upsertDish(r, { name, rating: _dishRating, note: note || undefined })) return;
  document.getElementById('dish-name-input').value = '';
  const noteEl = document.getElementById('dish-note-input');
  if (noteEl) noteEl.value = '';
  _renderDishRatingPicker(0);
  renderDishList(state.detailId);
  renderYourOrder(state.detailId);
  showToast('✓ Dish saved!', name + ' added to your dish log.', 'success');
}
function deleteDish (restaurantId, dishId) {
  removeDish(state.restaurants.find(x => x.id === restaurantId), dishId);
  renderDishList(restaurantId);
  renderYourOrder(restaurantId);
}
function renderDishList (restaurantId) {
  const r = state.restaurants.find(x => x.id === restaurantId);
  const list = dishesOf(r).filter(d => d.verdict !== 'want')
  .sort((a, b) => (b.rating || 0) - (a.rating || 0) || String(b.date || '').localeCompare(String(a.date || '')));
  const el = document.getElementById('dish-list');
  if (!list.length) {
  el.innerHTML = '<div class="dish-empty">No dishes logged yet. Add your first one above!</div>';
  return;
  }
  const goTo = goToDishOf(r);
  el.innerHTML = list.map(d => `
  <div class="dish-item">
    <div class="dish-item-top">
      <div class="dish-item-name">${escHtml(d.name)}${(d.id === goTo?.id || d.orderAgain) ? ' <span class="dish-badge dish-badge-again">★ Order again</span>' : ''}${d.verdict === 'skip' ? ' <span class="dish-badge dish-badge-skip">Skip this</span>' : ''}</div>
      <div class="dish-item-stars">${d.rating ? '★'.repeat(d.rating) + '☆'.repeat(5-d.rating) : '☆'}</div>
      <button class="dish-item-again ${dishOrderAgain(d) ? 'active' : ''}" onclick="toggleOrderAgain('${restaurantId}','${d.id}')" aria-pressed="${dishOrderAgain(d)}" title="Order this again next visit">Order again</button>
      ${(d.verdict === 'again' || (d.rating || 0) >= 4) ? `<button class="dish-item-cook icon-btn" onclick="cookDishAtHome('${restaurantId}','${d.id}')" title="Cook it at home">🍳</button>` : ''}
      <button class="dish-item-delete icon-btn" onclick="deleteDish('${restaurantId}','${d.id}')" title="Remove">✕</button>
    </div>
    ${d.note ? `<div class="dish-item-note">${escHtml(d.note)}</div>` : ''}
    ${d.date ? `<div class="dish-item-date">${d.date}</div>` : ''}
  </div>
  `).join('');
}

