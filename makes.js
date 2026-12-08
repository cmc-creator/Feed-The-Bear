/* ════════════════════════════════════════════════════════════
   Feed The Bear - I Made This: your home-cooking showcase.
   Dishes you cooked yourself, kept in their own corner of the
   cave. A make is NOT a restaurant spot: it never enters
   state.restaurants, never shows in recommendations, the
   Friends say panel, or any restaurant list. It lives in its
   own localStorage keys and syncs on your profile doc the same
   way your friends list does (see fbSaveMakesCloud in
   firebase.js). Loads right after friends.js, so names from
   app.js and friends.js work here.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ── I Made This: home-cooked dishes, shown off in your cave ──
   Photo, dish name, a would-make-again flag, and an optional
   recipe (free-text notes and/or a link). Stored per account
   like the friends list: local keys plus a timestamp, backed up
   to users/{uid}/meta/profile as `makes` / `makesAt`. */
const MAKES_KEY = 'ftb_makes_v1';
const MAKES_AT_KEY = 'ftb_makes_at_v1';
const MAKES_MAX = 100;
// Photos ride along as data URLs (same as dish photos), so keep
// them light: the profile doc that carries the backup caps at
// 1 MB, and the cloud copy drops the oldest photos first.
const MAKE_PHOTO_MAX_DIM = 640;
const MAKE_PHOTO_MAX_CHARS = 500000;

function sanitizeMake (raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name ?? '').trim().slice(0, 80);
  if (!name) return null;
  let photo = '';
  const rawPhoto = String(raw.photo ?? '');
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(rawPhoto) && rawPhoto.length <= MAKE_PHOTO_MAX_CHARS) photo = rawPhoto;
  else if (/^https?:/i.test(safeUrl(rawPhoto))) photo = safeUrl(rawPhoto).slice(0, 500);
  let link = '';
  const rawLink = String(raw.link ?? '').trim();
  if (rawLink && /^https?:/i.test(safeUrl(rawLink))) link = safeUrl(rawLink).slice(0, 500);
  return {
    id: String(raw.id || uid()).slice(0, 40),
    name,
    photo,
    again: !!raw.again,
    notes: String(raw.notes ?? '').slice(0, 2000),
    link,
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

function getMakes () {
  try {
    const list = JSON.parse(localStorage.getItem(MAKES_KEY));
    return (Array.isArray(list) ? list : []).map(sanitizeMake).filter(Boolean);
  } catch { return []; }
}

function makesUpdatedAt () {
  try { return Number(localStorage.getItem(MAKES_AT_KEY)) || 0; } catch { return 0; }
}

// Mirrors saveFriends: local write plus a debounced cloud backup
// when the list itself changed (touch). Refreshing the render or
// adopting the cloud copy is not a change.
function saveMakes (list, { touch = true } = {}) {
  const clean = (Array.isArray(list) ? list : []).map(sanitizeMake).filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, MAKES_MAX);
  try {
    localStorage.setItem(MAKES_KEY, JSON.stringify(clean));
    if (touch) localStorage.setItem(MAKES_AT_KEY, String(Date.now()));
  } catch { /* storage full: the in-page list still renders from the caller's copy */ }
  if (touch && typeof fbSaveMakesCloud === 'function') fbSaveMakesCloud();
  return clean;
}

function addMake (data) {
  const make = sanitizeMake({ ...(data || {}), id: uid(), createdAt: Date.now() });
  if (!make) return null;
  saveMakes([make, ...getMakes()]);
  renderMakes();
  return make;
}

function deleteMake (id) {
  const list = getMakes();
  const next = list.filter(m => m.id !== id);
  if (next.length === list.length) return false;
  saveMakes(next);
  renderMakes();
  return true;
}

/* ── Rendering: the cave section preview plus the showcase ── */
function makeCardHtml (m, { feed = false } = {}) {
  const when = new Date(m.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const photo = m.photo ? `<img class="make-card-photo" src="${escHtml(safeUrl(m.photo))}" alt="${escHtml(m.name)}" loading="lazy" />` : '';
  const badge = m.again ? '<span class="make-again-badge">Would make again</span>' : '';
  const notes = feed && m.notes ? `<p class="make-card-notes">${escHtml(m.notes)}</p>` : '';
  const link = feed && m.link ? `<a class="make-card-link" href="${escHtml(m.link)}" target="_blank" rel="noopener">Recipe link</a>` : '';
  return `<article class="make-card${feed ? ' make-card-feed' : ''}" data-make-id="${escHtml(m.id)}">
    ${photo}
    <div class="make-card-body">
      <b class="make-card-name">${escHtml(m.name)}</b>
      <span class="make-card-date">${escHtml(when)}</span>
      ${badge}${notes}${link}
      <button type="button" class="btn-sm btn-secondary make-delete-btn" data-make-delete="${escHtml(m.id)}">Delete</button>
    </div>
  </article>`;
}

function renderMakes () {
  const makes = getMakes();
  const grid = document.getElementById('makes-grid');
  if (grid) {
    grid.innerHTML = makes.slice(0, 6).map(m => makeCardHtml(m)).join('');
    grid.onclick = e => {
      const b = e.target.closest('[data-make-delete]');
      if (b) deleteMake(b.dataset.makeDelete);
    };
  }
  const empty = document.getElementById('makes-empty');
  if (empty) empty.classList.toggle('hidden', makes.length > 0);
  const allBtn = document.getElementById('makes-all-btn');
  if (allBtn) {
    allBtn.classList.toggle('hidden', !makes.length);
    allBtn.textContent = makes.length > 6 ? `See all ${makes.length} of my makes` : 'See all my makes';
  }
  const feed = document.getElementById('makes-feed');
  if (feed && !document.getElementById('makes-overlay')?.classList.contains('hidden')) {
    feed.innerHTML = makes.map(m => makeCardHtml(m, { feed: true })).join('');
    feed.onclick = e => {
      const b = e.target.closest('[data-make-delete]');
      if (b) deleteMake(b.dataset.makeDelete);
    };
    const feedEmpty = document.getElementById('makes-feed-empty');
    if (feedEmpty) feedEmpty.classList.toggle('hidden', makes.length > 0);
  }
}

function openMakesShowcase () {
  document.getElementById('makes-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
  renderMakes();
}
function closeMakesShowcase () {
  document.getElementById('makes-overlay')?.classList.add('hidden');
  if (typeof maybeHideOverlay === 'function') maybeHideOverlay();
}

/* ── Add form: photo, name, would-make-again, recipe ── */
let _makeFormPhoto = '';
function setMakeFormPhoto (photo) {
  _makeFormPhoto = photo || '';
  const img = document.getElementById('make-form-photo-preview');
  if (img) {
    img.src = _makeFormPhoto ? safeUrl(_makeFormPhoto) : '';
    img.classList.toggle('hidden', !_makeFormPhoto);
  }
  document.getElementById('make-photo-remove-btn')?.classList.toggle('hidden', !_makeFormPhoto);
}

async function pickMakePhoto (source) {
  if (typeof pickFoodPhoto !== 'function') return;
  const photo = await pickFoodPhoto(source);
  if (!photo) return;
  // Makes sync through the profile doc, so shrink harder than a
  // dish photo: redraw the picked shot at make size.
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = photo; });
    const scale = Math.min(1, MAKE_PHOTO_MAX_DIM / Math.max(img.width, img.height));
    if (scale < 1) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      setMakeFormPhoto(c.toDataURL('image/jpeg', 0.7));
      return;
    }
  } catch { /* keep the picked photo as-is */ }
  setMakeFormPhoto(photo);
}

function openMakeForm () {
  setMakeFormPhoto('');
  const name = document.getElementById('make-name'); if (name) name.value = '';
  const again = document.getElementById('make-again'); if (again) again.checked = false;
  const notes = document.getElementById('make-notes'); if (notes) notes.value = '';
  const link = document.getElementById('make-link'); if (link) link.value = '';
  document.getElementById('make-form-error')?.classList.add('hidden');
  document.getElementById('make-form-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeMakeForm () {
  document.getElementById('make-form-overlay')?.classList.add('hidden');
  if (typeof maybeHideOverlay === 'function') maybeHideOverlay();
}

function saveMakeForm () {
  const name = document.getElementById('make-name')?.value || '';
  if (!name.trim()) {
    document.getElementById('make-form-error')?.classList.remove('hidden');
    document.getElementById('make-name')?.focus();
    return null;
  }
  const make = addMake({
    name,
    photo: _makeFormPhoto,
    again: !!document.getElementById('make-again')?.checked,
    notes: document.getElementById('make-notes')?.value || '',
    link: document.getElementById('make-link')?.value || '',
  });
  if (make) closeMakeForm();
  return make;
}

// Photo buttons are wired once the page exists (this file loads
// before DOMContentLoaded fires, like every other app script).
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('make-photo-camera-btn')?.addEventListener('click', () => pickMakePhoto('photo'));
  document.getElementById('make-photo-choose-btn')?.addEventListener('click', () => pickMakePhoto('library'));
  document.getElementById('make-photo-remove-btn')?.addEventListener('click', () => setMakeFormPhoto(''));
  renderMakes();
});

window.getMakes = getMakes;
window.makesUpdatedAt = makesUpdatedAt;
window.saveMakes = saveMakes;
window.addMake = addMake;
window.deleteMake = deleteMake;
window.sanitizeMake = sanitizeMake;
window.renderMakes = renderMakes;
window.openMakesShowcase = openMakesShowcase;
window.closeMakesShowcase = closeMakesShowcase;
window.openMakeForm = openMakeForm;
window.closeMakeForm = closeMakeForm;
window.saveMakeForm = saveMakeForm;
