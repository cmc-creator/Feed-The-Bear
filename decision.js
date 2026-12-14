/* ════════════════════════════════════════════════════════════
   Feed The Bear - Decision Mode, Smart Planner, Itinerary & Dinner Vote
   Extracted cleanly from app.js. Loads via <script defer> right after app.js
   so all shared globals stay seamlessly linked.
   ════════════════════════════════════════════════════════════ */

'use strict';

function openSmartPlanner () {
  const dateEl = document.getElementById('smart-date');
  if (dateEl && !dateEl.value) dateEl.value = iso();
  document.getElementById('smart-plan-results').innerHTML = '';
  document.getElementById('smart-planner-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}

function closeSmartPlanner () {
  document.getElementById('smart-planner-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

let _decisionModeState = {
  mood: 'quick',
  budget: 0,
  miles: 5,
  party: 2,
  with: [],
};

function resetDecisionModeState () {
  _decisionModeState = {
  mood: 'quick',
  budget: 0,
  miles: 5,
  party: 2,
  with: [],
  };
}

function syncDecisionModeChips () {
  document.querySelectorAll('.decision-chip[data-group][data-value]').forEach(btn => {
  const group = btn.dataset.group;
  const value = btn.dataset.value;
  const current = _decisionModeState[group];
  const on = Array.isArray(current) ? current.includes(value) : String(current) === String(value);
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  });
}

/* ── Decision context: what time it is and what it's like out ── */
function mealtimeOf (now = new Date()) {
  const h = now.getHours() + now.getMinutes() / 60;
  if (h >= 5 && h < 10.5) return 'breakfast';
  if (h >= 10.5 && h < 15) return 'lunch';
  if (h >= 15 && h < 21) return 'dinner';
  return 'late';
}
const MEALTIME_LABEL = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', late: 'late-night bite' };

const WEATHER_TTL_MS = 30 * 60 * 1000;
let _dmWeather = null; // { at, lat, lng, tempF, wet, snow }

// Current weather from Open-Meteo (free, no key). Cached for half an hour;
// any failure just means picks ignore the weather.
async function fetchDecisionWeather () {
  if (!state.locationEnabled || !Number.isFinite(state.userLat) || !Number.isFinite(state.userLng)) return null;
  const near = _dmWeather && Math.abs(_dmWeather.lat - state.userLat) < 0.1 && Math.abs(_dmWeather.lng - state.userLng) < 0.1;
  if (near && Date.now() - _dmWeather.at < WEATHER_TTL_MS) return _dmWeather;
  try {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${state.userLat.toFixed(2)}&longitude=${state.userLng.toFixed(2)}&current=temperature_2m,precipitation,weather_code&temperature_unit=fahrenheit`;
  const resp = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
  if (!resp.ok) return null;
  const cur = (await resp.json())?.current;
  if (!cur || !Number.isFinite(cur.temperature_2m)) return null;
  const code = Number(cur.weather_code) || 0;
  _dmWeather = {
    at: Date.now(), lat: state.userLat, lng: state.userLng,
    tempF: Math.round(cur.temperature_2m),
    snow: (code >= 71 && code <= 77) || code === 85 || code === 86,
    wet: (cur.precipitation || 0) > 0 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95,
  };
  return _dmWeather;
  } catch { return null; }
}

function weatherFeel (w) {
  if (!w) return '';
  if (w.snow) return 'snowy';
  if (w.wet) return 'rainy';
  if (w.tempF <= 50) return 'chilly';
  if (w.tempF >= 90) return 'hot';
  return '';
}

function renderDecisionContext () {
  const el = document.getElementById('decision-mode-context');
  if (!el) return;
  const now = new Date();
  const day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const w = _dmWeather && Date.now() - _dmWeather.at < WEATHER_TTL_MS ? _dmWeather : null;
  const openCount = state.restaurants.filter(r => openStatus(r, now)?.open).length;
  el.textContent = [
  `${day} ${MEALTIME_LABEL[mealtimeOf(now)]}`,
  w ? `${w.tempF}°F${weatherFeel(w) ? `, ${weatherFeel(w)}` : ''}` : '',
  openCount ? `${openCount} of your spots open now` : '',
  ].filter(Boolean).join(' · ');
}

// Friends you follow, as "Eating with" chips; their tastes join the scoring.
function renderDecisionWithChips () {
  const group = document.getElementById('decision-mode-with');
  const wrap = document.getElementById('decision-with-chips');
  if (!group || !wrap) return;
  const friends = getFriends().slice(0, 8);
  group.classList.toggle('hidden', !friends.length);
  wrap.innerHTML = friends.map(f => `<button class="decision-chip" data-group="with" data-value="${escHtml(f.key)}" type="button" aria-pressed="false">${escHtml(f.name || 'Friend')}</button>`).join('');
}

// How the friends at the table feel about a spot: +/- score and a reason.
function companionFit (r, keys = []) {
  if (!keys.length) return { score: 0, reason: '' };
  const spot = normalizeName(r.name || '');
  let score = 0;
  let reason = '';
  getFriends().filter(f => keys.includes(f.key)).forEach(f => {
  const pick = (f.data?.picks || []).find(p => normalizeName(p.n) === spot);
  const want = (f.data?.w || []).find(x => normalizeName(x.at) === spot);
  if (want) { score += 1.6; reason = reason || `${f.name} wants to try the ${want.d}`; }
  if (!pick) return;
  if (pick.r >= 4) { score += 1.4; reason = reason || `${f.name} loves it here`; }
  else if (pick.r && pick.r <= 2) { score -= 2.5; }
  if ((pick.g || []).length) score += 0.4;
  });
  return { score, reason };
}

function lastVisitOf (r) {
  const dates = (r.visits || []).map(v => v.date).filter(Boolean);
  if (r.dateVisited) dates.push(r.dateVisited);
  return dates.sort().pop() || '';
}

function setDecisionModeConstraint (group, value) {
  if (!group) return;
  if (group === 'with') {
  const key = String(value || '');
  const list = _decisionModeState.with;
  _decisionModeState.with = list.includes(key) ? list.filter(k => k !== key) : [...list, key];
  // Picking friends sets the party size to match, you included.
  const size = _decisionModeState.with.length + 1;
  if (_decisionModeState.with.length) _decisionModeState.party = size >= 4 ? 4 : size;
  } else if (group === 'mood') {
  _decisionModeState.mood = String(value || 'quick');
  } else if (group === 'budget') {
  _decisionModeState.budget = Math.max(0, Number(value || 0));
  } else if (group === 'miles') {
  _decisionModeState.miles = Math.max(1, Number(value || 5));
  } else if (group === 'party') {
  _decisionModeState.party = Math.max(1, Number(value || 2));
  }
  syncDecisionModeChips();
}

function openDecisionMode () {
  resetDecisionModeState();
  renderDecisionWithChips();
  syncDecisionModeChips();
  renderDecisionContext();
  fetchDecisionWeather().then(w => { if (w) renderDecisionContext(); });
  const out = document.getElementById('decision-mode-results');
  if (out) out.innerHTML = '';
  document.getElementById('decision-mode-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
  trackProductEvent('decision_session_started', {
  from: 'home',
  locationEnabled: !!state.locationEnabled,
  restaurantCount: Number(state.restaurants.length || 0),
  });
}

function closeDecisionMode () {
  document.getElementById('decision-mode-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

function decisionConfidenceLabel (level = 0) {
  if (level >= 0.8) return 'High';
  if (level >= 0.5) return 'Medium';
  return 'Low';
}

function buildDecisionModeShortlist () {
  const mood = _decisionModeState.mood || 'quick';
  const budget = Number(_decisionModeState.budget || 0);
  const maxMeters = Math.max(1, Number(_decisionModeState.miles || 5)) * 1609.34;
  const party = Math.max(1, Number(_decisionModeState.party || 2));
  const now = new Date();
  const meal = mealtimeOf(now);
  const w = _dmWeather && Date.now() - _dmWeather.at < WEATHER_TTL_MS ? _dmWeather : null;
  const feel = weatherFeel(w);
  const today = iso();

  const swipe = swipeCraving();

  const scored = state.restaurants.filter(isAvailableSpot).map(r => {
  const distance = distOf(r);
  let score = scoreMoodPick(r, mood);
  const cuisineLc = String(r.cuisine || '').toLowerCase();
  const contextReasons = [];

  // What Bear Swipe just said you're craving comes first.
  if (swipe && matchesCraving(cuisineLc, swipe.cuisine)) { score += 3; contextReasons.push(`you're craving ${swipe.cuisine}`); }

  // Byte Cub's taste memory steers the shortlist too.
  const taste = tasteMatchFor(r);
  if (taste.delta > 0) { score += 0.9; contextReasons.push(`you love ${taste.term}`); }
  else if (taste.delta < 0) score -= 1.2;

  // Closed spots sink; known-open ones get a nudge.
  const st = openStatus(r, now);
  if (st && !st.open) score -= 4;
  else if (st?.open) { score += st.soon ? 0.3 : 1; if (!st.soon) contextReasons.push('open now'); }

  if (meal === 'breakfast' && /(breakfast|brunch|cafe|coffee|bakery|diner)/.test(cuisineLc)) { score += 1.6; contextReasons.push('a breakfast spot'); }
  else if (meal === 'breakfast' && /(steak|bar|pub)/.test(cuisineLc)) score -= 1.2;
  else if (meal === 'late' && /(pizza|burger|fast food|taco|mexican|bar|pub|diner)/.test(cuisineLc)) { score += 1.1; contextReasons.push('good late at night'); }

  if (feel === 'rainy' || feel === 'snowy' || feel === 'chilly') {
    if (/(ramen|pho|soup|indian|italian|bbq|korean|comfort|soul|chinese|vietnamese)/.test(cuisineLc)) { score += 0.9; contextReasons.push(`warm food for a ${feel} day`); }
    if (Number.isFinite(distance) && distance > 8000) score -= 0.8;
  } else if (feel === 'hot' && /(sushi|poke|salad|healthy|mediterranean|greek|ice cream|vietnamese|hawaiian)/.test(cuisineLc)) {
    score += 0.8; contextReasons.push('light food for the heat');
  }

  // Just went? Give it a rest. A proven favorite you haven't had in a month? Bring it back.
  const last = lastVisitOf(r);
  const daysAgo = last ? Math.round((Date.parse(today) - Date.parse(last)) / 864e5) : null;
  if (daysAgo !== null && daysAgo <= 1) score -= 2.5;
  else if (daysAgo !== null && daysAgo <= 3) score -= 1.5;
  else if (daysAgo !== null && daysAgo >= 30 && (r.myRating >= 4 || goToDishOf(r)?.verdict === 'again')) { score += 0.6; contextReasons.push(`haven't been in ${daysAgo >= 60 ? 'months' : 'a while'}`); }

  const companions = companionFit(r, _decisionModeState.with);
  score += companions.score;
  if (companions.reason) contextReasons.unshift(companions.reason);

  if (budget > 0) {
    if ((r.priceRange || 0) > budget) score -= 3.2;
    if ((r.priceRange || 0) > 0 && (r.priceRange || 0) <= budget) score += 0.9;
  }

  if (Number.isFinite(distance)) {
    if (distance <= maxMeters) score += 1.2;
    else score -= Math.min(2.4, (distance - maxMeters) / 2200);
  }

  // A dish you've been craving, or a proven go-to, is the best tie-breaker.
  const crave = dishesOf(r).find(d => d.verdict === 'want');
  const goTo = goToDishOf(r);
  if (crave) score += 1.4;
  else if (goTo && goTo.verdict === 'again') score += 0.7;
  const friendTip = friendTipsFor(r).find(t => t.get.length);
  if (friendTip) score += 0.5;

  const cuisine = cuisineLc;
  if (party >= 4) {
    if ((r.priceRange || 0) <= 2) score += 0.8;
    if (/(pizza|mexican|american|bbq|thai|chinese|italian)/.test(cuisine)) score += 0.8;
  } else if (party === 1) {
    if (/(cafe|japanese|sushi|mediterranean|vietnamese|thai)/.test(cuisine)) score += 0.6;
  }

  const imageConfidence = safeUrl(r.photo || '') ? 0.9 : 0.55;
  const menuConfidence = r.website ? 0.9 : (r.address ? 0.55 : 0.35);
  const distanceConfidence = Number.isFinite(distance)
    ? (distance <= maxMeters ? 0.92 : distance <= maxMeters * 1.5 ? 0.62 : 0.35)
    : 0.42;

  const reasons = [];
  if (crave) reasons.push(`you've been wanting the ${crave.name}`);
  else if (goTo && goTo.verdict === 'again') reasons.push(`your go-to: ${goTo.name}`);
  else if (friendTip) reasons.push(`${friendTip.name} says get the ${friendTip.get[0]}`);
  reasons.push(...contextReasons.slice(0, 1));
  reasons.push(mood === 'date' ? 'date-night fit' : mood === 'comfort' ? 'comfort match' : mood === 'healthy' ? 'lighter option' : 'fast decision pick');
  if (budget > 0 && (r.priceRange || 0) > 0 && (r.priceRange || 0) <= budget) reasons.push('inside budget');
  if (Number.isFinite(distance) && distance <= maxMeters) reasons.push('close enough now');
  if (party >= 4 && (r.priceRange || 0) <= 2) reasons.push('good for groups');
  if (!reasons.length) reasons.push('balanced overall score');

  return {
    r,
    score,
    distance,
    imageConfidence,
    menuConfidence,
    distanceConfidence,
    reasons,
    closed: !!(st && !st.open),
  };
  });

  // Spots known to be closed only fill in when there aren't three others.
  scored.sort((a, b) => b.score - a.score);
  return [...scored.filter(x => !x.closed), ...scored.filter(x => x.closed)].slice(0, 3);
}

function renderDecisionModeResults (shortlist = []) {
  const out = document.getElementById('decision-mode-results');
  if (!out) return;

  if (!state.restaurants.length) {
  out.innerHTML = '<div class="dish-empty">Add a few spots first, then Decision Mode can pick your winner.</div>';
  return;
  }

  if (!shortlist.length) {
  out.innerHTML = '<div class="dish-empty">No matches yet. Try widening distance or budget.</div>';
  return;
  }

  // Without location the distance chips do nothing, so say so instead of
  // quietly ranking a far-away spot as the winner.
  const locationNotice = state.locationEnabled ? '' : `<div class="decision-location-notice">
    <span>Distance isn't counted yet. Turn on location so your ${Number(_decisionModeState.miles || 5)} mi limit applies.</span>
    <button class="btn-secondary btn-sm decision-location-btn" type="button">Use My Location</button>
  </div>`;

  out.innerHTML = locationNotice + shortlist.map((item, idx) => {
  const r = item.r;
  const rankLabel = idx === 0 ? 'Winner' : `Option ${idx + 1}`;
  const distText = Number.isFinite(item.distance) ? fmtDist(item.distance) : 'distance n/a';
  const menuUrl = buildMenuSearchUrl({ name: r.name, address: r.address || '' });
  const directionsUrl = buildGoogleDirectionsUrl({ name: r.name, address: r.address || '', lat: r.lat, lon: r.lng });
  const canMenu = !!menuUrl;
  const canDirections = !!directionsUrl;
  const fit = Math.max(40, Math.min(99, Math.round(item.score * 9.5)));

  return `<article class="decision-result-card${idx === 0 ? ' winner' : ''}" data-id="${r.id}">
    <div class="decision-result-top">
      <span class="decision-result-rank">${rankLabel}</span>
      <span class="decision-result-fit">${fit}% fit</span>
    </div>
    <div class="decision-result-name">${escHtml(r.name || 'Restaurant')}</div>
    <div class="decision-result-meta">${escHtml(r.cuisine || 'Restaurant')} • ${distText}${r.priceRange ? ` • ${'$'.repeat(Math.max(1, Math.min(4, Number(r.priceRange))))}` : ''}</div>
    <div class="decision-result-why">${escHtml(item.reasons.slice(0, 2).join(' • '))}</div>
    <div class="decision-result-confidence">
      <span>Image: ${decisionConfidenceLabel(item.imageConfidence)}</span>
      <span>Menu: ${decisionConfidenceLabel(item.menuConfidence)}</span>
      <span>Distance: ${decisionConfidenceLabel(item.distanceConfidence)}</span>
    </div>
    <div class="decision-result-actions">
      <button class="btn-primary btn-sm decision-result-action" data-action="choose" data-id="${r.id}" type="button">Choose This</button>
      ${idx === 0 ? `<button class="btn-secondary btn-sm decision-result-action" data-action="book" data-id="${r.id}" type="button">🍽️ Book</button>
      <button class="btn-secondary btn-sm decision-result-action" data-action="order" data-id="${r.id}" type="button">🛵 Order</button>` : ''}
      <button class="btn-secondary btn-sm decision-result-action" data-action="backup" data-id="${r.id}" type="button">Save Backup</button>
      <button class="btn-ghost btn-sm decision-result-action" data-action="menu" data-id="${r.id}" ${canMenu ? '' : 'disabled'} type="button">View Menu</button>
      <button class="btn-ghost btn-sm decision-result-action" data-action="directions" data-id="${r.id}" ${canDirections ? '' : 'disabled'} type="button">Directions</button>
    </div>
  </article>`;
  }).join('') + (shortlist.length >= 2
  ? `<button class="btn-secondary decision-vote-btn" type="button" data-ids="${escHtml(shortlist.map(x => x.r.id).join(','))}">Can't agree? Put these ${shortlist.length} to a group vote</button>`
  : '');
}

function runDecisionMode () {
  const shortlist = buildDecisionModeShortlist();
  renderDecisionModeResults(shortlist);
}

function handleDecisionModeActionClick (btn) {
  const action = btn?.dataset?.action;
  const id = btn?.dataset?.id;
  if (!action || !id) return;
  const r = state.restaurants.find(x => x.id === id);
  if (!r) return;

  trackProductEvent('decision_option_selected', {
  action,
  restaurantId: id,
  mood: _decisionModeState.mood,
  budget: _decisionModeState.budget,
  miles: _decisionModeState.miles,
  party: _decisionModeState.party,
  });

  if (action === 'choose') {
  trackProductEvent('decision_session_completed', {
    restaurantId: id,
    mood: _decisionModeState.mood,
  });
  closeDecisionMode();
  setTimeout(() => openDetailModal(id), 120);
  return;
  }

  if (action === 'book' || action === 'order') {
  openPartnerSheet(action, r);
  return;
  }

  if (action === 'backup') {
  r.isFavorite = true;
  saveData();
  renderCards();
  showToast('Backup saved', `${r.name} is now pinned as a backup pick.`, 'success');
  return;
  }

  if (action === 'menu') {
  const url = buildMenuSearchUrl({ name: r.name, address: r.address || '' });
  if (!url) {
    showToast('No menu found', 'Try adding a website for this place first.', 'error');
    return;
  }
  window.open(url, '_blank', 'noopener');
  return;
  }

  if (action === 'directions') {
  const url = buildGoogleDirectionsUrl({ name: r.name, address: r.address || '', lat: r.lat, lon: r.lng });
  if (!url) {
    showToast('No location', 'This place needs an address or coordinates first.', 'error');
    return;
  }
  window.open(url, '_blank', 'noopener');
  }
}

function runSmartPlanner () {
  const budget = Number(document.getElementById('smart-budget')?.value || 0);
  const miles = Math.max(1, Number(document.getElementById('smart-distance')?.value || 8));
  const vibe = document.getElementById('smart-vibe')?.value || 'quick';
  const maxMeters = miles * 1609.34;
  const out = document.getElementById('smart-plan-results');
  if (!out) return;

  const nearbyFallback = getNearbyDiscoveryRows(16);
  const available = state.restaurants.filter(isAvailableSpot);
  const plannerPool = available.length ? available : nearbyFallback;

  const picks = plannerPool.map(r => {
  if (budget && (r.priceRange || 0) > budget) return { r, s: -999 };
  const d = r._nearbyElement ? Number(r._distMeters) : distOf(r);
  if (Number.isFinite(d) && d > maxMeters) return { r, s: -999 };
  let s = scoreMoodPick(r, vibe);
  s += r.isFavorite ? 1 : 0;
  s += r.status === 'want-to-try' ? 0.8 : 0.2;
  return { r, s };
  }).filter(x => x.s > -900).sort((a, b) => b.s - a.s).slice(0, 3);

  if (!picks.length) {
  out.innerHTML = '<div class="dish-empty">No matches. Try increasing distance or budget.</div>';
  return;
  }

  out.innerHTML = picks.map(p => {
  const d = p.r._nearbyElement ? Number(p.r._distMeters) : distOf(p.r);
  const dist = Number.isFinite(d) ? fmtDist(d) : 'distance n/a';
  return `<button class="smart-plan-row" data-id="${p.r.id}" data-nearby="${p.r._nearbyElement ? '1' : '0'}" type="button">
    <div>
      <div class="smart-plan-name">${escHtml(p.r.name)}</div>
      <div class="smart-plan-meta">${escHtml(p.r.cuisine || 'Restaurant')} • ${dist}</div>
    </div>
    <div class="smart-plan-score">${(p.s).toFixed(1)}</div>
  </button>`;
  }).join('');

  out.querySelectorAll('.smart-plan-row[data-id]').forEach(btn => {
  btn.addEventListener('click', () => {
    closeSmartPlanner();
    const row = picks.find(x => String(x.r.id) === String(btn.dataset.id));
    if (btn.dataset.nearby === '1' && row?.r) {
      const near = row.r;
      setTimeout(() => {
        openAddModalPreFilled(near.name, near.cuisine, {
          name: near.name,
          address: near.address || '',
          website: near.website || '',
          lat: Number.isFinite(near.lat) ? Number(near.lat) : null,
          lon: Number.isFinite(near.lng) ? Number(near.lng) : null,
        });
      }, 120);
      return;
    }
    setTimeout(() => openDetailModal(btn.dataset.id), 120);
  });
  });
}

function openSmartItinerary () {
  document.getElementById('smart-itinerary-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}

function closeSmartItinerary () {
  document.getElementById('smart-itinerary-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

function _minutesToTimeLabel (mins) {
  const hh = Math.floor(mins / 60) % 24;
  const mm = mins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildSmartItinerary () {
  const stops = Math.min(4, Math.max(2, Number(document.getElementById('itinerary-stops')?.value || 3)));
  const style = document.getElementById('itinerary-vibe')?.value || 'balanced';
  const start = document.getElementById('itinerary-start')?.value || '18:30';
  const out = document.getElementById('itinerary-results');
  if (!out) return;

  const [sh, sm] = start.split(':').map(Number);
  let t = (Number.isFinite(sh) ? sh : 18) * 60 + (Number.isFinite(sm) ? sm : 30);
  const styleWeights = {
  balanced: { visited: 0.8, fav: 0.5 },
  quick: { visited: 0.5, fav: 0.3 },
  date: { visited: 1.2, fav: 0.9 },
  comfort: { visited: 1.1, fav: 0.8 },
  healthy: { visited: 0.6, fav: 0.4 },
  };
  const w = styleWeights[style] || styleWeights.balanced;

  const pool = state.restaurants.filter(isAvailableSpot)
  .map(r => {
    const d = distOf(r);
    const moodScore = scoreMoodPick(r, style === 'balanced' ? 'quick' : style);
    const rating = Number(r.myRating || 0);
    let score = moodScore + rating * 0.8;
    score += r.status === 'visited' ? w.visited : 0.25;
    score += r.isFavorite ? w.fav : 0;
    if (Number.isFinite(d)) score += Math.max(0, 2.8 - d / 2400);
    return { r, d, score };
  })
  .sort((a, b) => b.score - a.score)
  .slice(0, 12);

  if (!pool.length) {
  out.innerHTML = '<div class="dish-empty">Add restaurants first to generate an itinerary.</div>';
  return;
  }

  const selected = [];
  const used = new Set();
  for (const item of pool) {
  if (selected.length >= stops) break;
  if (used.has(item.r.id)) continue;
  used.add(item.r.id);
  selected.push(item);
  }

  const segments = ['Starter', 'Main', 'Dessert', 'Late Bite'];
  out.innerHTML = selected.map((item, idx) => {
  const d = Number.isFinite(item.d) ? fmtDist(item.d) : 'distance n/a';
  const at = _minutesToTimeLabel(t);
  t += idx === 0 ? 70 : 85;
  return `<button class="smart-plan-row" data-id="${item.r.id}" type="button">
    <div>
      <div class="smart-plan-name">${idx + 1}. ${escHtml(item.r.name)}</div>
      <div class="smart-plan-meta">${segments[idx] || 'Stop'} • ${escHtml(item.r.cuisine || 'Restaurant')} • ${d} • ${at}</div>
    </div>
    <div class="smart-plan-score">${item.score.toFixed(1)}</div>
  </button>`;
  }).join('');

  out.querySelectorAll('.smart-plan-row[data-id]').forEach(btn => {
  btn.addEventListener('click', () => {
    closeSmartItinerary();
    setTimeout(() => openDetailModal(btn.dataset.id), 120);
  });
  });
}

/* ── Dinner Vote ──────────────────────────────────────────
   Pick 2-6 spots, share vote.html?v=CODE, friends vote yes/no without the
   app. Rooms live on the server (api/vote.js); recent ones are listed here. */
const DV_MAX = 10;
const DV_RECENT_KEY = 'ftb_dinner_votes_v1';
const _dvSelected = new Set();

function _dvRecent () {
  try { return JSON.parse(localStorage.getItem(DV_RECENT_KEY)) || []; } catch { return []; }
}
function _dvLink (code) {
  return `https://www.feed-the-bear.com/vote.html?v=${code}`;
}

// Good candidates first: Want to Try and favorites close enough to go to tonight.
function _dvCandidates () {
  const score = r => (r.status === 'want-to-try' ? 3 : 0) + (r.isFavorite ? 2 : 0) + (r.myRating || 0) / 2 - (Number.isFinite(distOf(r)) ? distOf(r) / 16093 : 0);
  return state.restaurants.filter(nearEnoughToSuggest).sort((a, b) => score(b) - score(a)).slice(0, 30);
}

// `presetIds` (e.g. Decision Mode's top 3) are pre-picked; otherwise the best candidates.
function openDinnerRooms (presetIds = null) {
  if (grizzlyLocked('vote')) return;
  _dvSelected.clear();
  const preset = Array.isArray(presetIds) ? presetIds.filter(id => state.restaurants.some(r => r.id === id && isAvailableSpot(r))).slice(0, DV_MAX) : [];
  if (preset.length) preset.forEach(id => _dvSelected.add(id));
  else _dvCandidates().slice(0, 3).forEach(r => _dvSelected.add(r.id));
  renderDinnerVote();
  document.getElementById('dinner-rooms-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}

function closeDinnerRooms () {
  document.getElementById('dinner-rooms-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}

function renderDinnerVote () {
  const picker = document.getElementById('dv-picker');
  if (!picker) return;
  const candidates = _dvCandidates();
  // Pre-picked spots stay visible even if they wouldn't make the candidate list.
  const extra = [..._dvSelected].filter(id => !candidates.some(r => r.id === id))
  .map(id => state.restaurants.find(r => r.id === id)).filter(Boolean);
  const list = [...extra, ...candidates];
  picker.innerHTML = list.length
  ? list.map(r => `<button type="button" class="dv-pick${_dvSelected.has(r.id) ? ' on' : ''}" data-id="${escHtml(r.id)}" aria-pressed="${_dvSelected.has(r.id)}">
      <span class="dv-check" aria-hidden="true">${_dvSelected.has(r.id) ? '✓' : ''}</span>
      <span class="dv-name">${escHtml(r.name)}</span>
      <small>${escHtml([r.cuisine, r.status === 'want-to-try' ? 'Want to Try' : r.myRating ? `${r.myRating}★` : '', Number.isFinite(distOf(r)) ? fmtDist(distOf(r)) : ''].filter(Boolean).join(' · '))}</small>
    </button>`).join('')
  : '<div class="for-you-empty">Save a few spots first, then start a vote.</div>';
  picker.querySelectorAll('.dv-pick').forEach(b => b.addEventListener('click', () => {
  const id = b.dataset.id;
  if (_dvSelected.has(id)) _dvSelected.delete(id);
  else if (_dvSelected.size >= DV_MAX) { showToast(`Up to ${DV_MAX} spots`, 'Unpick one first.', 'info'); return; }
  else _dvSelected.add(id);
  renderDinnerVote();
  }));
  const start = document.getElementById('dv-start');
  if (start) {
  start.disabled = _dvSelected.size < 2;
  start.textContent = _dvSelected.size < 2 ? 'Pick at least 2 spots' : `Start the vote (${_dvSelected.size} spots)`;
  }
  const swipeBtn = document.getElementById('dv-swipe-start');
  if (swipeBtn) {
  swipeBtn.disabled = _dvSelected.size < 2;
  swipeBtn.textContent = _dvSelected.size < 2 ? 'Swipe Together (pick 2+ spots)' : `Swipe Together (${_dvSelected.size} spots)`;
  }
  const recent = _dvRecent().filter(v => Date.parse(v.expiresAt) > Date.now());
  const box = document.getElementById('dv-recent');
  if (box) {
  box.innerHTML = recent.length
    ? `<h3>Your votes</h3>${recent.map(v => `<a class="dv-recent" href="${escHtml(_dvLink(v.code))}" target="_blank" rel="noopener">${v.mode === 'swipe' ? '⚡ ' : ''}${escHtml(v.title)}<span>${v.mode === 'swipe' ? 'Open &amp; swipe ›' : 'See results ›'}</span></a>`).join('')}`
    : '';
  }
}

async function startDinnerVote (modeArg = 'vote') {
  const mode = modeArg === 'swipe' ? 'swipe' : 'vote';
  if (grizzlyLocked('vote')) return;
  const spots = [..._dvSelected].map(id => state.restaurants.find(r => r.id === id)).filter(Boolean);
  if (spots.length < 2) return;
  const btn = document.getElementById(mode === 'swipe' ? 'dv-swipe-start' : 'dv-start');
  if (btn) { btn.disabled = true; btn.textContent = 'Starting…'; }
  try {
  const resp = await fetch('/api/vote', {
    method: 'POST',
    // Starting a vote is checked on the server (Grizzly).
    headers: { 'Content-Type': 'application/json', ...(typeof ftbApiHeaders === 'function' ? await ftbApiHeaders() : {}) },
    body: JSON.stringify({
      action: 'create',
      mode,
      host: (loadUserProfile()?.name || '').slice(0, 30),
      options: spots.map(r => ({ name: r.name, cuisine: r.cuisine || '', address: r.address || '', lat: r.lat ?? null, lng: r.lng ?? null, rating: r.myRating || r.googleRating || 0 })),
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.code) throw new Error(data.error || 'Could not start the vote.');
  const recent = _dvRecent();
  recent.unshift({ code: data.code, mode, title: spots.map(r => r.name).slice(0, 3).join(', ') + (spots.length > 3 ? '…' : ''), expiresAt: new Date(Date.now() + 3 * 864e5).toISOString() });
  try { localStorage.setItem(DV_RECENT_KEY, JSON.stringify(recent.slice(0, 10))); } catch { /* storage full */ }
  trackProductEvent('dinner_vote_started', { options: spots.length, mode });
  await shareDinnerVote(data.code, mode);
  if (mode === 'swipe') {
    showToast('Swipe room ready ⚡', 'Open it now to swipe on your phone too.', 'success', {
      label: 'Swipe now',
      run: () => window.open(_dvLink(data.code), '_blank', 'noopener'),
    });
  }
  renderDinnerVote();
  } catch (err) {
  showToast('Vote not started', err.message || 'Please try again.', 'error');
  renderDinnerVote();
  }
}

async function shareDinnerVote (code, mode = 'vote', friendName = '') {
  const url = _dvLink(code);
  const isSwipe = mode === 'swipe';
  const title = isSwipe ? 'Swipe Together · Feed The Bear' : 'Dinner Vote';
  const who = friendName ? `${friendName}, swipe` : 'Swipe';
  const text = isSwipe
    ? `${who} right on where we should eat tonight — first match wins:`
    : 'Where should we eat? Vote yes or no on each spot (takes 10 seconds):';
  try {
  if (navigator.share) { await navigator.share({ title, text, url }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  try {
  await navigator.clipboard.writeText(`${text} ${url}`);
  showToast(isSwipe ? 'Swipe link copied' : 'Vote link copied', isSwipe ? 'Send it to your friend and open the link to start swiping!' : 'Paste it in your group chat. Results update as friends vote.', 'success');
  } catch {
  prompt('Copy the vote link:', url);
  }
}

// Launch a Swipe Together room straight from a friend's profile or overlap strip.
async function startSwipeWithFriend ({ friendName = '', spots = [] } = {}) {
  if (grizzlyLocked('vote')) return null;
  const seen = new Set();
  const clean = (Array.isArray(spots) ? spots : [])
    .map(s => ({
      name: String(s?.name || s?.n || '').trim().slice(0, 80),
      cuisine: String(s?.cuisine || s?.c || '').trim().slice(0, 40),
      address: String(s?.address || s?.a || '').trim().slice(0, 160),
      lat: Number.isFinite(Number(s?.lat)) ? Number(s.lat) : null,
      lng: Number.isFinite(Number(s?.lng)) ? Number(s.lng) : null,
      rating: Math.min(5, Math.max(0, Number(s?.myRating || s?.rating || s?.r || 0))),
    }))
    .filter(o => {
      if (!o.name) return false;
      const k = o.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, DV_MAX);
  if (clean.length < 2) {
    showToast('Need 2+ spots', 'Save a couple more spots to Swipe Together.', 'info');
    return null;
  }
  try {
    const resp = await fetch('/api/vote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(typeof ftbApiHeaders === 'function' ? await ftbApiHeaders() : {}) },
      body: JSON.stringify({
        action: 'create',
        mode: 'swipe',
        host: (loadUserProfile()?.name || '').slice(0, 30),
        options: clean,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.code) throw new Error(data.error || 'Could not start Swipe Together.');
    const recent = _dvRecent();
    const label = friendName ? `With ${friendName}: ${clean.slice(0, 2).map(o => o.name).join(', ')}` : clean.slice(0, 3).map(o => o.name).join(', ');
    recent.unshift({ code: data.code, mode: 'swipe', title: label, expiresAt: new Date(Date.now() + 3 * 864e5).toISOString() });
    try { localStorage.setItem(DV_RECENT_KEY, JSON.stringify(recent.slice(0, 10))); } catch { /* storage full */ }
    trackProductEvent('dinner_vote_started', { options: clean.length, mode: 'swipe', source: 'friend' });
    await shareDinnerVote(data.code, 'swipe', friendName);
    return data.code;
  } catch (err) {
    showToast('Swipe Together failed', err.message || 'Please try again.', 'error');
    return null;
  }
}
window.startSwipeWithFriend = startSwipeWithFriend;


