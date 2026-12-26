/* ════════════════════════════════════════════════════════════
   Feed The Bear - "You are here" log prompt (ftb-v342)
   Loads via <script defer> right after just-ate.js.

   Connie, 2026-12-26, sitting at Wildflower: "Can we have it know
   or take an educated guess where you're at and ask if you want to
   log? Like it looks like you might be at Wildflower, want to log
   this?"

   What this is: when Feed The Bear is opened (or comes back to the
   front) with location on AND this feature switched on in My
   Account, it looks up the eating places closest to where the
   phone is - through the same Google Places endpoint Log it
   search already uses (api/place-info, mode=nearby) - and, if one
   place is clearly the closest, asks "It looks like you might be
   at [Name], want to log this?" One tap on Log it opens Just Ate
   with that place picked. If two or three places are too close to
   call (a plaza), the prompt offers the top picks instead of
   guessing wrong.

   What this is NOT: the Want to Try proximity alerts in app.js.
   Those only ever fire for Want to Try spots and are untouched.
   This prompt is about logging where you are right now, and it
   never fires for a place already logged today.

   Honest limits: this runs while the app is open or coming to the
   front. A web app cannot watch where you are while it is closed,
   so there is no background geofence here and none is faked. The
   one extra in-session check is a dwell check: if the app stays
   open and the phone stays in the same spot for a while, it checks
   once more, in case you opened the app before you sat down.

   Privacy: your location stays on your phone. The only thing sent
   is a nearby places lookup, the same kind Log it search already
   sends, so the closest places can be found.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ── Tunables ─────────────────────────────────────────────── */
const HERE_LOOKUP_RADIUS_M = 500;  // how far out the Google lookup reaches
const HERE_PROMPT_RADIUS_M = 250;  // a place must be this close to prompt (about a block)
const HERE_PLAZA_GAP_M = 75;       // 2nd place within this much of the 1st = too close to call
const HERE_SUPPRESS_MS = 6 * 60 * 60 * 1000; // a dismissed place rests 6 hours
const HERE_CHECK_GAP_MS = 15 * 60 * 1000;    // at most one lookup per 15 minutes per spot
const HERE_CHECK_MOVE_M = 200;     // ...unless you moved this far since the last one
const HERE_DWELL_MS = 8 * 60 * 1000;         // sat in one spot this long with the app open
const HERE_DWELL_DRIFT_M = 60;     // ...and stayed within this much of where you started
const HERE_STORE_KEY = 'ftb_here_prompt_v1';

/* ── Small pure helpers (also used by tests) ──────────────── */
function herePlaceKey (p) {
  if (!p) return '';
  if (p.placeId) return `pid:${p.placeId}`;
  return `name:${String(p.name || '').trim().toLowerCase()}`;
}

function hereDistM (lat1, lng1, p) {
  if (Number.isFinite(p?.distM)) return p.distM;
  if (!Number.isFinite(lat1) || !Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) return Infinity;
  return haversine(lat1, lng1, p.lat, p.lng);
}

// Closest first, inside the prompt radius, dead places and dupes out.
function rankHereCandidates (places, lat, lng) {
  const seen = new Set();
  return (Array.isArray(places) ? places : [])
    .filter(p => p && p.name && p.businessStatus !== 'CLOSED_PERMANENTLY')
    .map(p => ({ ...p, distM: hereDistM(lat, lng, p) }))
    .filter(p => Number.isFinite(p.distM) && p.distM <= HERE_PROMPT_RADIUS_M)
    .sort((a, b) => a.distM - b.distM)
    .filter(p => { const k = herePlaceKey(p); if (seen.has(k)) return false; seen.add(k); return true; });
}

// Decide what to show. `quiet` maps place key -> timestamp it rests
// until; `loggedKeys` holds keys of places already logged today.
// Returns { type:'clear', place } when one place is clearly closest,
// { type:'plaza', places } (top 3) when the closest few are too
// close to call, or null when there is nothing worth asking about.
function pickHerePrompt (places, lat, lng, quiet = {}, loggedKeys = new Set(), now = Date.now()) {
  const usable = rankHereCandidates(places, lat, lng)
    .filter(p => (quiet[herePlaceKey(p)] || 0) <= now && !loggedKeys.has(herePlaceKey(p)));
  if (!usable.length) return null;
  const [first, second] = usable;
  if (second && second.distM - first.distM <= HERE_PLAZA_GAP_M) {
    return { type: 'plaza', places: usable.slice(0, 3) };
  }
  return { type: 'clear', place: first };
}

/* ── Suppression store ────────────────────────────────────── */
function getHereQuiet () {
  try { return JSON.parse(localStorage.getItem(HERE_STORE_KEY)) || {}; } catch { return {}; }
}
function noteHereQuiet (key, until) {
  if (!key) return;
  const log = getHereQuiet();
  log[key] = until;
  // Old rests do nobody any good; keep the store small.
  const now = Date.now();
  Object.keys(log).forEach(k => { if (!(log[k] > now)) delete log[k]; });
  log[key] = until;
  try { localStorage.setItem(HERE_STORE_KEY, JSON.stringify(log)); } catch { /* storage full */ }
}

/* ── Saved-spot matching and "already logged today" ───────── */
function savedSpotFor (place) {
  if (!place || typeof state === 'undefined' || !Array.isArray(state.restaurants)) return null;
  return state.restaurants.find(r =>
    (place.placeId && r.placeId && r.placeId === place.placeId) ||
    dishKey(r.name) === dishKey(place.name)) || null;
}
function loggedToday (r) {
  if (!r) return false;
  const today = iso();
  if (r.dateVisited === today) return true;
  return Array.isArray(r.visits) && r.visits.some(v => v && v.date === today);
}
function hereLoggedKeys (places) {
  const keys = new Set();
  (places || []).forEach(p => {
    const saved = savedSpotFor(p);
    if (saved && loggedToday(saved)) {
      keys.add(herePlaceKey(p));
      if (saved.placeId) keys.add(`pid:${saved.placeId}`);
      keys.add(`name:${String(p.name || '').trim().toLowerCase()}`);
    }
  });
  return keys;
}

/* ── Settings ─────────────────────────────────────────────── */
function herePromptOn () {
  return typeof state !== 'undefined' && state.settings?.herePrompt === true;
}
function renderHereRow () {
  const el = document.getElementById('account-hereprompt-state');
  if (!el) return;
  const on = herePromptOn() && state.settings.locationEnabled;
  el.textContent = !herePromptOn()
    ? 'Off. Tap to be asked about logging where you are.'
    : on
      ? 'On. When you open the app at a place, we will ask if you want to log it.'
      : 'On, but location is off. Tap to turn both on.';
}
function openHerePromptSettings () {
  document.querySelectorAll('#hereprompt-choices [data-here]').forEach(b => {
    const want = b.dataset.here === 'on';
    b.classList.toggle('active', want === herePromptOn());
    b.onclick = () => { closeHerePromptSettings(); setHerePrompt(want); };
  });
  document.getElementById('hereprompt-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeHerePromptSettings () {
  document.getElementById('hereprompt-overlay')?.classList.add('hidden');
  if (document.getElementById('account-overlay')?.classList.contains('hidden')) maybeHideOverlay();
}
async function setHerePrompt (on) {
  state.settings.herePrompt = !!on;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch { /* storage full */ }
  renderHereRow();
  if (!on) {
    hideHerePrompt();
    showToast('Log where I am off', 'No more prompts about where you are.', 'info');
    return;
  }
  showToast('Log where I am on', 'Open the app at a place and we will ask if you want to log it.', 'success');
  if (!state.locationEnabled) enableLocation();
  else checkHerePrompt('settings');
}

/* ── The prompt card ──────────────────────────────────────── */
let _hereShown = null; // the pick currently on screen
function showHerePrompt (pick) {
  const card = document.getElementById('here-prompt');
  if (!card) return;
  _hereShown = pick;
  const picksBox = document.getElementById('here-prompt-picks');
  const logBtn = document.getElementById('here-prompt-log');
  const notBtn = document.getElementById('here-prompt-not');
  picksBox.classList.add('hidden');
  picksBox.innerHTML = '';
  if (pick.type === 'plaza') {
    document.getElementById('here-prompt-title').textContent = 'You are close to a few places';
    document.getElementById('here-prompt-msg').textContent = 'Pick the one you are at, or tap Not here if it is none of these.';
    logBtn.classList.add('hidden');
    notBtn.textContent = 'Not here';
    renderHerePicks(pick.places);
    picksBox.classList.remove('hidden');
  } else {
    const p = pick.place;
    document.getElementById('here-prompt-title').textContent = `It looks like you might be at ${p.name}, want to log this?`;
    document.getElementById('here-prompt-msg').textContent =
      [fmtDist(p.distM), p.address].filter(Boolean).join(' · ');
    logBtn.classList.remove('hidden');
    logBtn.textContent = 'Log it';
    notBtn.textContent = 'Not here';
  }
  card.classList.remove('hidden');
  clearTimeout(card._timeout);
  card._timeout = setTimeout(() => {
    // Left alone: hide for this visit only. A place only rests for
    // hours when she actually says no to it.
    if (_hereShown) _hereShown.places
      ? _hereShown.places.forEach(p => noteHereQuiet(herePlaceKey(p), Date.now() + HERE_CHECK_GAP_MS))
      : noteHereQuiet(herePlaceKey(_hereShown.place), Date.now() + HERE_CHECK_GAP_MS);
    hideHerePrompt();
  }, 30000);
  trackProductEvent('here_prompt_shown', { kind: pick.type });
}
function renderHerePicks (places) {
  const picksBox = document.getElementById('here-prompt-picks');
  if (!picksBox) return;
  picksBox.innerHTML = '';
  places.forEach(p => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'here-pick';
    b.textContent = `${p.name} · ${fmtDist(p.distM)}`;
    b.onclick = () => { hideHerePrompt(); logHerePlace(p); };
    picksBox.appendChild(b);
  });
}
function hideHerePrompt () {
  const card = document.getElementById('here-prompt');
  if (card) { card.classList.add('hidden'); clearTimeout(card._timeout); }
  _hereShown = null;
}
function dismissHerePrompt (restMs = HERE_SUPPRESS_MS) {
  if (_hereShown) {
    const until = Date.now() + restMs;
    if (_hereShown.type === 'plaza') _hereShown.places.forEach(p => noteHereQuiet(herePlaceKey(p), until));
    else noteHereQuiet(herePlaceKey(_hereShown.place), until);
    trackProductEvent('here_prompt_dismissed', { kind: _hereShown.type });
  }
  hideHerePrompt();
}
function notHere () {
  if (!_hereShown) return;
  if (_hereShown.type === 'clear') {
    // Wrong guess: rest that place, then offer the other close ones.
    noteHereQuiet(herePlaceKey(_hereShown.place), Date.now() + HERE_SUPPRESS_MS);
    const rest = (_hereShown.alternates || []).filter(p => (getHereQuiet()[herePlaceKey(p)] || 0) <= Date.now());
    if (rest.length) {
      showHerePrompt({ type: 'plaza', places: rest.slice(0, 3) });
      return;
    }
  }
  dismissHerePrompt();
}
function logHerePlace (place) {
  if (!place) return;
  trackProductEvent('here_prompt_logged', { hasPlaceId: !!place.placeId });
  const saved = savedSpotFor(place);
  if (saved) openJustAte(saved.id);
  else openJustAte(null, place);
}

/* ── The check ────────────────────────────────────────────── */
let _hereLastCheck = { at: 0, lat: null, lng: null };
let _hereChecking = false;
let _hereSettleTimer = null;

async function fetchNearbyPlaces (lat, lng) {
  const resp = await apiGet(`/api/place-info?mode=nearby&lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&radius=${HERE_LOOKUP_RADIUS_M}`);
  if (!resp.ok) return [];
  const list = (await resp.json())?.places;
  return Array.isArray(list) ? list.filter(p => p && p.name) : [];
}

async function checkHerePrompt (reason = 'open') {
  if (_hereChecking) return;
  if (!herePromptOn()) return;
  if (typeof state === 'undefined' || !state.locationEnabled) return;
  if (!Number.isFinite(state.userLat) || !Number.isFinite(state.userLng)) return;
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  // Never talk over an open sheet or form.
  if (document.querySelector('.modal-overlay:not(.hidden)')) return;
  if (!document.getElementById('here-prompt')?.classList.contains('hidden')) return;
  const now = Date.now();
  if (reason !== 'dwell' && _hereLastCheck.at > now - HERE_CHECK_GAP_MS &&
      haversine(state.userLat, state.userLng, _hereLastCheck.lat, _hereLastCheck.lng) < HERE_CHECK_MOVE_M) return;
  // One unbidden surface at a time, same calm slot the nearby
  // alerts use: while the app is still settling, wait and retry.
  if (typeof window.ftbSettled === 'function' && !window.ftbSettled()) {
    if (!_hereSettleTimer) {
      const wait = Math.max(200, (window._ftbOpenAt + 4800) - Date.now());
      _hereSettleTimer = setTimeout(() => { _hereSettleTimer = null; checkHerePrompt(reason); }, wait);
    }
    return;
  }
  if (window.claimCalmSlot && !window.claimCalmSlot()) return;
  _hereChecking = true;
  _hereLastCheck = { at: now, lat: state.userLat, lng: state.userLng };
  try {
    const places = await fetchNearbyPlaces(state.userLat, state.userLng);
    if (!places.length) return;
    const pick = pickHerePrompt(places, state.userLat, state.userLng, getHereQuiet(), hereLoggedKeys(places), now);
    if (!pick) return;
    if (pick.type === 'clear') {
      const ranked = rankHereCandidates(places, state.userLat, state.userLng);
      pick.alternates = ranked.filter(p => herePlaceKey(p) !== herePlaceKey(pick.place)).slice(0, 3);
    }
    showHerePrompt(pick);
  } catch { /* lookup failed: stay quiet, try again next open */ }
  finally { _hereChecking = false; }
}

/* ── Dwell: the app stayed open and the phone stayed put ─── */
let _hereAnchor = null; // { lat, lng, since }
setInterval(() => {
  if (!herePromptOn() || typeof state === 'undefined' || !state.locationEnabled) { _hereAnchor = null; return; }
  if (!Number.isFinite(state.userLat)) return;
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  if (!_hereAnchor) { _hereAnchor = { lat: state.userLat, lng: state.userLng, since: Date.now(), fired: false }; return; }
  if (haversine(state.userLat, state.userLng, _hereAnchor.lat, _hereAnchor.lng) > HERE_DWELL_DRIFT_M) {
    _hereAnchor = { lat: state.userLat, lng: state.userLng, since: Date.now(), fired: false };
    return;
  }
  if (!_hereAnchor.fired && Date.now() - _hereAnchor.since >= HERE_DWELL_MS) {
    _hereAnchor.fired = true;
    checkHerePrompt('dwell');
  }
}, 60000);

/* ── Wiring ───────────────────────────────────────────────── */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkHerePrompt('foreground');
});
window.addEventListener('load', () => {
  // Location comes back on its own schedule at boot; wait for it,
  // then run the on-open check once.
  let tries = 0;
  const boot = setInterval(() => {
    tries++;
    if (typeof state !== 'undefined' && state.locationEnabled && Number.isFinite(state.userLat)) {
      clearInterval(boot);
      checkHerePrompt('open');
    } else if (tries > 20) clearInterval(boot);
  }, 1000);
  const logBtn = document.getElementById('here-prompt-log');
  if (logBtn) logBtn.onclick = () => { const pick = _hereShown; hideHerePrompt(); if (pick?.place) logHerePlace(pick.place); };
  const notBtn = document.getElementById('here-prompt-not');
  if (notBtn) notBtn.onclick = notHere;
  const closeBtn = document.getElementById('here-prompt-close');
  if (closeBtn) closeBtn.onclick = () => dismissHerePrompt();
  document.getElementById('hereprompt-close')?.addEventListener('click', closeHerePromptSettings);
  document.getElementById('hereprompt-overlay')?.addEventListener('click', e => { if (e.target.id === 'hereprompt-overlay') closeHerePromptSettings(); });
  renderHereRow();
});

// Used by app.js hooks (location turned on, location restored at
// boot) and by tests.
window.HerePrompt = {
  check: checkHerePrompt,
  pick: pickHerePrompt,
  rank: rankHereCandidates,
  key: herePlaceKey,
  on: herePromptOn,
  openSettings: openHerePromptSettings,
  renderRow: renderHereRow,
};
