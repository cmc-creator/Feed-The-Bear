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
      <div class="make-card-actions">
        <button type="button" class="btn-sm btn-primary make-share-btn" data-make-share="${escHtml(m.id)}">Share</button>
        <button type="button" class="btn-sm btn-secondary make-delete-btn" data-make-delete="${escHtml(m.id)}">Delete</button>
      </div>
    </div>
  </article>`;
}

/* ── Cave state on the card ─────────────────────────────────
   Makes sync to her public cave page on their own, but nothing
   in the app ever said so - she went hunting for a save-to-cave
   button that does not exist. So the card says it: when her
   public page is on (myShareLink resolves to her /@ page, the
   app's own test for that), every dish card gains an "In your
   cave" note by its date and a View in my cave action that goes
   through openMyCave, the app's own way to her cave page. Page
   off or signed out: the helper returns the plain site, and the
   card claims nothing. */
async function paintMakeCaveState () {
  if (typeof myShareLink !== 'function') return;
  let link = '';
  try { link = await myShareLink(); } catch { return; }
  if (!link || !link.includes('/@')) return;
  document.querySelectorAll('#makes-grid .make-card, #makes-feed .make-card').forEach(card => {
    if (card.querySelector('.make-cave-state')) return;
    const date = card.querySelector('.make-card-date');
    if (date) date.insertAdjacentHTML('afterend', '<span class="make-cave-state">In your cave</span>');
    const actions = card.querySelector('.make-card-actions');
    if (actions) actions.insertAdjacentHTML('beforeend', '<button type="button" class="btn-sm btn-secondary make-cave-btn" data-make-cave="1">View in my cave</button>');
  });
}

function renderMakes () {
  const makes = getMakes();
  const onCardClick = e => {
    const s = e.target.closest('[data-make-share]');
    if (s) { shareMake(s.dataset.makeShare); return; }
    if (e.target.closest('[data-make-cave]')) { if (typeof openMyCave === 'function') openMyCave(); return; }
    const b = e.target.closest('[data-make-delete]');
    if (b) deleteMake(b.dataset.makeDelete);
  };
  const grid = document.getElementById('makes-grid');
  if (grid) {
    grid.innerHTML = makes.slice(0, 6).map(m => makeCardHtml(m)).join('');
    grid.onclick = onCardClick;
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
    feed.onclick = onCardClick;
    const feedEmpty = document.getElementById('makes-feed-empty');
    if (feedEmpty) feedEmpty.classList.toggle('hidden', makes.length > 0);
  }
  // Dishes the cloud backup leaves behind (newest-30 cap, photo
  // size budget) get a quiet note where the dishes live, instead
  // of the limit living only in the sign-in sheet.
  const deviceNote = document.getElementById('makes-device-note');
  if (deviceNote) {
    const left = typeof window.ftbMakesDeviceOnly === 'function' ? window.ftbMakesDeviceOnly() : 0;
    deviceNote.textContent = left ? `${left} dish photo${left === 1 ? ' is' : 's are'} only on this device. Backups keep your newest 30 dishes, and the oldest photos stay here when the backup gets big.` : '';
    deviceNote.classList.toggle('hidden', !left);
  }
  paintMakeCaveState();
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

/* ── Sharing: one tap on the make, always the user's tap ──
   The branded route is the same story-card maker a spot's
   Your Order card uses: the dish photo, the dish name, and
   Feed the Bear branding on one card, shared as an image file
   through the share sheet. Without the card maker, the share
   sheet gets the text and the link directly. The link is your
   public cave page when it is public, and the app's home page
   otherwise, so every share lands somewhere real. Nothing here
   ever fires on its own: no prompts, no offers, just the button. */
function makeShareText (m) {
  return `I made ${m.name} at home${m.again ? ', and I would make it again' : ''}. See it in my cave on Feed the Bear.`;
}

async function makeShareUrl () {
  let link = 'feed-the-bear.com';
  try {
    if (typeof myShareLink === 'function') {
      link = await Promise.race([
        myShareLink(),
        new Promise(r => setTimeout(() => r(link), 2000)),
      ]) || link;
    }
  } catch { /* offline: the app link still lands somewhere real */ }
  return `https://${link}`;
}

function makeSharePayload (m, url) {
  return { title: 'Feed the Bear', text: makeShareText(m), url };
}

async function shareMake (id) {
  const m = getMakes().find(x => x.id === id);
  if (!m) return null;
  const payload = makeSharePayload(m, await makeShareUrl());
  try { window.trackProductEvent?.('make_shared', {}); } catch { /* optional */ }
  if (window.StoryCard?.openStory) {
    try {
      await window.StoryCard.openStory({
        kind: 'make',
        kicker: 'I made this',
        title: m.name,
        sub: m.again ? 'Would make again' : 'Home cooking',
        photo: m.photo || '',
        media: m.photo ? [{ photo: m.photo }] : [],
        sections: m.notes ? [{ label: 'From my kitchen', items: [m.notes.split('\n')[0].slice(0, 90)], tone: 'soft' }] : [],
        footer: 'Home cooking, from my cave',
      }, `${payload.text} ${payload.url}`, `${m.name}-i-made-this`);
      return payload;
    } catch (err) {
      console.warn('[FTB] Make card failed, sharing the link instead:', err);
    }
  }
  try {
    if (navigator.share) { await navigator.share(payload); return payload; }
    throw new Error('no share sheet');
  } catch (err) {
    if (err?.name === 'AbortError') return payload;
    try {
      await navigator.clipboard.writeText(`${payload.text} ${payload.url}`);
      if (typeof showToast === 'function') showToast('Link copied', 'Paste it to a friend.', 'success');
    } catch { /* nothing more to offer */ }
  }
  return payload;
}

/* ── Add form: photo, name, would-make-again, recipe ──
   Form sessions: every open AND every close bumps the session
   counter and resets the form, so no state ever sits in the
   closed form waiting to be inherited. A photo pick captures
   the session that started it; if that session has ended by
   the time the pick lands (the picker's file read can stall
   while the WebView wakes up after the system picker, and the
   read then completes late), the photo belongs to a form that
   no longer exists and is dropped - it must never materialize
   in the fresh form she opened instead (ftb-v220). */
let _makeFormPhoto = '';
let _makeFormSession = 0;
function setMakeFormPhoto (photo) {
  _makeFormPhoto = photo || '';
  const img = document.getElementById('make-form-photo-preview');
  if (img) {
    // Never hand the img an empty src: the browser then fetches
    // the page itself as the "image", the app-wide broken-image
    // handler marks the img img-failed (visibility: hidden), and
    // nothing ever removed the mark - so a picked photo loaded
    // fine and still never showed. No photo means no src
    // attribute at all, and a stale img-failed mark is cleared.
    img.classList.remove('img-failed');
    if (_makeFormPhoto) img.src = safeUrl(_makeFormPhoto);
    else img.removeAttribute('src');
    img.classList.toggle('hidden', !_makeFormPhoto);
  }
  document.getElementById('make-photo-empty')?.classList.toggle('hidden', !!_makeFormPhoto);
  document.getElementById('make-photo-remove-btn')?.classList.toggle('hidden', !_makeFormPhoto);
  document.getElementById('make-photo-change-hint')?.classList.toggle('hidden', !_makeFormPhoto);
}

// Redraw a picked shot at make size. Resolves '' when the shot is
// already small enough or cannot be redrawn; never rejects.
function shrinkMakePhoto (photo) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAKE_PHOTO_MAX_DIM / Math.max(img.width, img.height));
        if (scale >= 1) { resolve(''); return; }
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.7));
      } catch { resolve(''); }
    };
    img.onerror = () => resolve('');
    img.src = photo;
  });
}

async function pickMakePhoto (source) {
  if (typeof pickFoodPhoto !== 'function') return;
  const session = _makeFormSession;
  const photo = await pickFoodPhoto(source);
  if (!photo) return;
  acceptMakePhoto(photo, session);
}

/* A photo dropped on the form's photo well (ftb-v237): the first
   file runs through mediaFromFile - the picker's own per-file
   pipeline, with its type check, compression, and error toasts -
   and then down the exact same accept path as a pick. There is
   no second way an image gets into this form. */
async function acceptMakeDrop (files) {
  const file = files?.[0];
  if (!file || typeof mediaFromFile !== 'function') return;
  const session = _makeFormSession;
  const media = await mediaFromFile(file);
  if (media?.photo) acceptMakePhoto(media.photo, session);
}

/* One photo for the form, however it arrived (picker or drop).
   The session that asked for it must still be the live one, the
   preview shows the moment it lands, and the storage shrink
   swaps in behind it. */
async function acceptMakePhoto (photo, session) {
  // The request outlived the form session that started it (closed,
  // with or without a save, and possibly reopened since): that
  // photo is not this form's to show. Dropping it here is the
  // fix for a previous dish's photo appearing in a fresh form.
  if (session !== _makeFormSession) return;
  // Show the photo the moment it lands. The preview is how she
  // checks she grabbed the right photo, so it never waits on the
  // resize below: that second decode can stall while the WebView
  // wakes back up after the system picker, and a stalled decode
  // used to leave the form sitting photoless with no word why.
  // The shot is already capped at dish-photo size by the picker
  // pipeline, so it is safe to show and to keep as-is.
  setMakeFormPhoto(photo);
  // Best-effort shrink for storage (makes sync through the profile
  // doc, so smaller is kinder): swap the smaller redraw in when it
  // lands, raced against a timeout so it can never hold the photo
  // hostage. If she has already removed or replaced the photo by
  // then, or the form session has ended, her newer state wins and
  // the swap is skipped.
  try {
    const smaller = await Promise.race([
      shrinkMakePhoto(photo),
      new Promise(r => setTimeout(() => r(''), 2500)),
    ]);
    if (smaller && session === _makeFormSession && _makeFormPhoto === photo) setMakeFormPhoto(smaller);
  } catch { /* keep the photo as-is */ }
}

function resetMakeForm () {
  _makeFormSession++;
  setMakeFormPhoto('');
  const name = document.getElementById('make-name'); if (name) name.value = '';
  const again = document.getElementById('make-again'); if (again) again.checked = false;
  const notes = document.getElementById('make-notes'); if (notes) notes.value = '';
  const link = document.getElementById('make-link'); if (link) link.value = '';
  document.getElementById('make-form-error')?.classList.add('hidden');
}
function openMakeForm () {
  resetMakeForm();
  document.getElementById('make-form-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeMakeForm () {
  // Reset on close too, not just on open: the closed form holds
  // nothing, so no path back in can inherit the last dish.
  resetMakeForm();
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
  if (make) {
    closeMakeForm();
    showMakeCelebration(make);
  }
  return make;
}

/* ── Celebration: you saved a dish, the bear wants a bite ──
   Direct feedback on your own tap of Save, never fired on its
   own: the cub pops in under your dish photo, leans toward it
   and drools. Gone in about 2.5 seconds, or on any tap. */
let _makeCelebrationTimer = null;
function showMakeCelebration (make) {
  const overlay = document.getElementById('make-celebration');
  if (!overlay) return;
  const dish = document.getElementById('make-celebration-dish');
  if (dish) {
    // Same rule as the form preview: no empty src (it reads as a
    // broken image and earns the img-failed invisibility mark).
    dish.classList.remove('img-failed');
    if (make?.photo) dish.src = safeUrl(make.photo);
    else dish.removeAttribute('src');
    dish.classList.toggle('hidden', !make?.photo);
  }
  overlay.classList.remove('hidden');
  clearTimeout(_makeCelebrationTimer);
  _makeCelebrationTimer = setTimeout(hideMakeCelebration, 2500);
}
function hideMakeCelebration () {
  clearTimeout(_makeCelebrationTimer);
  _makeCelebrationTimer = null;
  document.getElementById('make-celebration')?.classList.add('hidden');
}

// Photo buttons are wired once the page exists (this file loads
// before DOMContentLoaded fires, like every other app script).
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('make-photo-camera-btn')?.addEventListener('click', () => pickMakePhoto('photo'));
  document.getElementById('make-photo-choose-btn')?.addEventListener('click', () => pickMakePhoto('library'));
  // The empty photo well is one big tap target for the same pick.
  document.getElementById('make-photo-empty')?.addEventListener('click', () => pickMakePhoto('library'));
  document.getElementById('make-photo-remove-btn')?.addEventListener('click', () => setMakeFormPhoto(''));
  // The preview is the pick check: tapping it picks again.
  document.getElementById('make-form-photo-preview')?.addEventListener('click', () => { if (_makeFormPhoto) pickMakePhoto('library'); });
  document.getElementById('make-celebration')?.addEventListener('click', hideMakeCelebration);
  // Drag and drop onto the photo well (desktop): the well lights
  // up as the drop target, and a drop that misses it - anywhere
  // else on the form popup - is swallowed, so the browser never
  // navigates away to the dropped file and loses the form.
  const well = document.getElementById('make-photo-well');
  if (well) {
    well.addEventListener('dragover', e => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      well.classList.add('drag-over');
    });
    well.addEventListener('dragleave', e => {
      if (!well.contains(e.relatedTarget)) well.classList.remove('drag-over');
    });
    well.addEventListener('drop', e => {
      e.preventDefault();
      well.classList.remove('drag-over');
      acceptMakeDrop(e.dataTransfer?.files);
    });
  }
  const formOverlay = document.getElementById('make-form-overlay');
  if (formOverlay) {
    formOverlay.addEventListener('dragover', e => e.preventDefault());
    formOverlay.addEventListener('drop', e => e.preventDefault());
  }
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
window.acceptMakeDrop = acceptMakeDrop;
window.openMakeForm = openMakeForm;
window.closeMakeForm = closeMakeForm;
window.saveMakeForm = saveMakeForm;
window.showMakeCelebration = showMakeCelebration;
window.hideMakeCelebration = hideMakeCelebration;
window.shareMake = shareMake;
window.makeShareText = makeShareText;
window.makeShareUrl = makeShareUrl;
window.makeSharePayload = makeSharePayload;
