/* ════════════════════════════════════════════════════════════
   Feed The Bear - Photo & Video Store, Media Picker & Drag-and-Drop
   Extracted cleanly from app.js. Loads via <script defer> right after app.js
   so all shared globals stay seamlessly linked.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ── Photo store ────────────────────────────────────────────────
   localStorage holds ~5 MB, so a few dozen food photos filled it and every
   save failed. Photos now live in IndexedDB (hundreds of MB). In memory the
   restaurants still carry data URLs, so nothing else changes; only the
   saved copy swaps each photo for an "idb:<hash>" reference.
   A photo is written to IndexedDB before the list that references it, so
   closing the app mid-save can't leave a dangling reference. */
const PHOTO_DB = 'ftb-photos';
const PHOTO_STORE = 'photos';
const PHOTO_REF = 'idb:';

/* ── Food videos (Grizzly) ──────────────────────────────────────
   Up to 15 seconds. The file is kept as a Blob in IndexedDB's "videos"
   store and referenced as "vid:<id>" on the dish or visit; a poster frame
   becomes its photo, so everything that shows photos keeps working.
   Videos stay on the device that recorded them (Firestore can't hold
   them); other devices show the poster. */
const VIDEO_STORE = 'videos';
const VIDEO_REF = 'vid:';
const FOOD_VIDEO_MAX_SECONDS = 15;
const FOOD_VIDEO_MAX_BYTES = 80 * 1024 * 1024;

// Duration plus a JPEG poster frame from a video file.
function readVideoPoster (file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    const done = (fn, arg) => { clearTimeout(timer); URL.revokeObjectURL(url); fn(arg); };
    const timer = setTimeout(() => done(reject, new Error('timeout')), 10000);
    v.onerror = () => done(reject, new Error('unreadable'));
    // Some WebM files report an infinite duration until you seek to the end.
    let measuring = false;
    const seekPoster = () => { v.currentTime = Math.min(0.5, (Number.isFinite(v.duration) ? v.duration : 1) / 2); };
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) { seekPoster(); return; }
      measuring = true;
      v.currentTime = 1e101;
    };
    v.onseeked = () => {
      if (measuring) { measuring = false; seekPoster(); return; }
      const duration = Number.isFinite(v.duration) ? v.duration : 0;
      let poster = '';
      try {
        const scale = Math.min(1, FOOD_PHOTO_MAX_DIM / Math.max(v.videoWidth || 1, v.videoHeight || 1));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((v.videoWidth || 640) * scale));
        c.height = Math.max(1, Math.round((v.videoHeight || 480) * scale));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        poster = c.toDataURL('image/jpeg', FOOD_PHOTO_QUALITY);
      } catch { /* some formats decode without a drawable frame */ }
      done(resolve, { duration, poster });
    };
  });
}

function storeFoodVideo (file) {
  const id = uid();
  return photoDbOp('readwrite', store => store.put(file, id), VIDEO_STORE).then(ok => {
    if (!ok) throw new Error('No video storage on this device');
    return VIDEO_REF + id;
  });
}

function getFoodVideo (ref) {
  if (!String(ref || '').startsWith(VIDEO_REF)) return Promise.resolve(null);
  let req;
  return photoDbOp('readonly', store => { req = store.get(ref.slice(VIDEO_REF.length)); return req; }, VIDEO_STORE)
    .then(() => (req?.result instanceof Blob ? req.result : null))
    .catch(() => null);
}

const FOOD_MEDIA_MAX = 11;
const FOOD_PHOTO_MAX = 10;

function mergeFoodMedia (existing, added, { notify = true } = {}) {
  const out = [];
  let photos = 0, videos = 0, omitted = 0;
  for (const item of [...existing, ...added]) {
    if (!item?.photo) continue;
    if (item.video ? videos >= 1 : photos >= FOOD_PHOTO_MAX) { omitted++; continue; }
    if (item.video) videos++; else photos++;
    out.push(item);
  }
  if (omitted && notify) showToast('10 photos and one video per moment', 'Some media was not added. Remove an item to make room.', 'info');
  return out;
}

// One picked file to { photo } or { photo: poster, video }, or null.
// Videos are Grizzly; `quiet` skips the upsell (already shown this batch).
async function mediaFromFile (file, { quiet = false } = {}) {
  if (!/^(image|video)\//.test(file.type)) {
    showToast('Unsupported file', 'Choose a photo or a video file.', 'error');
    return null;
  }
  if (!file.type.startsWith('video/')) {
    try { return { photo: await readImageFileCompressed(file, FOOD_PHOTO_MAX_DIM, FOOD_PHOTO_QUALITY) }; }
    catch { showToast('Photo Error', `Could not load ${file.name || 'that image'}.`, 'error'); return null; }
  }
  if (!hasGrizzly()) {
    if (!quiet) { trackProductEvent('video_upsell_shown', {}); showGrizzlyUpsell('video'); }
    return null;
  }
  if (file.size > FOOD_VIDEO_MAX_BYTES) { showToast('Video too big', 'Try a shorter clip (up to 15 seconds).', 'error'); return null; }
  try {
    const { duration, poster } = await readVideoPoster(file);
    if (!Number.isFinite(duration) || duration <= 0) {
      showToast('Could not read video length', 'Choose a clip with a readable duration, up to 15 seconds.', 'error');
      return null;
    }
    if (duration > FOOD_VIDEO_MAX_SECONDS + 0.5) {
      showToast('Keep it to 15 seconds', `That clip is ${Math.round(duration)}s. Trim it in your camera app, then add it again.`, 'info');
      return null;
    }
    if (!poster) throw new Error('No video poster');
    const video = await storeFoodVideo(file);
    trackProductEvent('video_added', { seconds: Math.round(duration) });
    return { photo: poster, video };
  } catch {
    showToast('Video Error', 'Could not read that video. Try one from your camera.', 'error');
    return null;
  }
}

// Photo and video picker, several at a time. Resolves an array (empty if
// nothing usable was picked), at most `max` items.
let _foodMediaJobs = 0;
let _mediaContext = 0;
function foodMediaBusy () { return _foodMediaJobs > 0; }
function invalidateFoodMedia () {
  _mediaContext++;
  document.querySelector('.share-nudge')?.remove();
}

function refreshMediaBusy () {
  const busy = foodMediaBusy();
  document.querySelectorAll('#modal-save-btn, #modal-save-btn-top, #just-ate-save, #just-ate-save-top, .your-order-verdicts button').forEach(btn => {
    btn.disabled = busy;
    btn.setAttribute('aria-busy', String(busy));
  });
  syncJustAteSave();
  window.Cub?.syncSave();
  document.querySelectorAll('.food-capture-actions').forEach(el => {
    el.querySelectorAll('button').forEach(btn => { btn.disabled = busy; });
    el.querySelector('.food-media-status').textContent = busy ? 'Adding media... Please wait before saving.' : '';
  });
}

function addFoodCaptureActions (anchor, onPick, { video = true } = {}) {
  const el = document.createElement('div');
  el.className = 'food-capture-actions';
  el.innerHTML = `<div class="food-capture-buttons">
    <button type="button" class="btn-sm food-capture-btn" data-source="photo"><span aria-hidden="true">📷</span> Take photo</button>
    ${video ? '<button type="button" class="btn-sm food-capture-btn" data-source="video"><span aria-hidden="true">🎥</span> Record video</button>' : ''}
    <button type="button" class="btn-sm food-capture-btn" data-source="library"><span aria-hidden="true">🖼️</span> Choose photos or video</button>
    </div>${video ? '<small class="food-video-limits">Video: Grizzly, up to 15 seconds. Clips stay on this device.</small>' : ''}<span class="food-media-status" role="status"></span>`;
  anchor.insertAdjacentElement('afterend', el);
  el.addEventListener('click', e => {
    const button = e.target.closest('button[data-source]');
    if (button) onPick(button.dataset.source);
  });
  return el;
}

function pickFoodFiles ({ max = FOOD_MEDIA_MAX, source = 'library', accept = 'image/*,video/*' } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = source === 'photo' ? 'image/*' : source === 'video' ? 'video/*' : accept;
    input.multiple = source === 'library' && max > 1;
    if (source !== 'library') input.setAttribute('capture', 'environment');
    input.hidden = true;
    document.body.appendChild(input);
    let settled = false;
    let focusTimer;
    const finish = files => {
      if (settled) return;
      settled = true;
      clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      input.remove();
      resolve(files);
    };
    const onFocus = () => {
      if (!('oncancel' in input)) focusTimer = setTimeout(() => { if (!input.files?.length) finish([]); }, 1000);
    };
    input.onchange = () => finish([...(input.files || [])]);
    input.addEventListener('cancel', () => finish([]), { once: true });
    window.addEventListener('focus', onFocus);
    try { input.click(); }
    catch (err) {
      console.error('[FTB] Media picker failed:', err);
      showToast('Could not open media picker', 'Allow camera access in device settings, or tap Choose photos or video.', 'error');
      finish([]);
    }
  });
}

async function pickFoodMediaList (max = FOOD_MEDIA_MAX, source = 'library', droppedFiles = null) {
  if (max <= 0) { showToast('Your media collection is full', 'Remove an item to add another.', 'info'); return []; }
  if (source === 'video' && !hasGrizzly()) { showGrizzlyUpsell('video'); return []; }
  if (foodMediaBusy()) return [];
  const context = _mediaContext;
  const generation = _dataGeneration;
  _foodMediaJobs++;
  refreshMediaBusy();
  try {
      const files = droppedFiles ? [...droppedFiles] : await pickFoodFiles({ max, source });
      if (context !== _mediaContext || generation !== _dataGeneration) return [];
      if (files.length > max) showToast(`Up to ${max} at a time`, `Added the first ${max}.`, 'info');
      const out = [];
      let upsold = false;
      for (const file of files.slice(0, max)) {
        const isVideo = file.type.startsWith('video/');
        const m = await mediaFromFile(file, { quiet: upsold });
        if (context !== _mediaContext || generation !== _dataGeneration) return [];
        if (isVideo && !m && !hasGrizzly()) upsold = true;
        if (m) out.push(m);
      }
      if (!files.length && source !== 'library') showToast('No media added', 'If camera access is blocked, allow it in device settings or tap Choose photos or video.', 'info');
      return mergeFoodMedia([], out);
  } finally {
    _foodMediaJobs--;
    refreshMediaBusy();
  }
}

// Single-item picker kept for callers that hold one photo.
async function pickFoodMedia (source = 'library') {
  return (await pickFoodMediaList(1, source))[0] || null;
}

/* ── Drag and drop (ftb-v242) ────────────────────────────────
   Files dropped on a photo area run down the exact same
   pipeline as files picked in the dialog - mediaFromFile, the
   caps, the busy state - because pickFoodMediaList takes the
   dropped files as its input. There is no second way in. */
async function dropFoodMediaList (files, max = FOOD_MEDIA_MAX) {
  return pickFoodMediaList(max, 'library', files);
}

/* Make an element a drop zone, the way the makes photo well
   works: it lights up while a drag is over it, and the drop
   hands its files to onFiles. */
function wireDropZone (zone, onFiles) {
  if (!zone) return;
  zone.classList.add('drop-zone');
  zone.addEventListener('dragover', e => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', e => {
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
  });
  zone.addEventListener('drop', e => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
  });
}

/* A drop that misses every zone must never navigate the browser
   away to the dropped file and lose what the user was doing. */
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());

// Every photo/clip on a dish or visit: the main one (photo/video) first,
// then extras in `media`. Older entries simply have no `media`.
function mediaOf (obj) {
  if (!obj) return [];
  const main = obj.photo ? [{ photo: obj.photo, ...(obj.video ? { video: obj.video } : {}) }] : [];
  const extra = Array.isArray(obj.media) ? obj.media.filter(m => m && m.photo) : [];
  return [...main, ...extra];
}

function setMediaOn (obj, list) {
  const items = mergeFoodMedia([], list || []);
  if (items[0]) obj.photo = items[0].photo; else delete obj.photo;
  if (items[0]?.video) obj.video = items[0].video; else delete obj.video;
  if (items.length > 1) obj.media = items.slice(1).map(m => ({ photo: m.photo, ...(m.video ? { video: m.video } : {}) }));
  else delete obj.media;
}

// Small thumbnail strip for media waiting to be saved, each removable.
function pendingMediaHtml (list, hint) {
  return `<div class="pm-strip">${list.map((m, i) => `<span class="pm-item">
      <img src="${escHtml(safeUrl(m.photo))}" alt="" />${m.video ? '<span class="video-badge small" aria-label="Video">▶</span>' : ''}
      <button type="button" class="pm-remove" data-idx="${i}" aria-label="Remove ${m.video ? 'video' : 'photo'} ${i + 1}">✕</button>
    </span>`).join('')}</div>${hint ? `<span class="pm-hint">${escHtml(hint)}</span>` : ''}`;
}

let _videoViewerUrl = '';
async function playFoodVideo (ref, caption = '') {
  const blob = await getFoodVideo(ref);
  if (!blob) { showToast('Video not on this device', 'Videos stay on the phone that recorded them. The photo shows everywhere.', 'info'); return; }
  let viewer = document.getElementById('video-viewer');
  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'video-viewer';
    viewer.className = 'video-viewer hidden';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', 'Food video');
    viewer.innerHTML = '<button type="button" class="video-viewer-close" aria-label="Close">✕</button><video controls playsinline autoplay loop></video><div class="video-viewer-caption"></div>';
    document.body.appendChild(viewer);
    const close = () => {
      const v = viewer.querySelector('video');
      v.pause(); v.removeAttribute('src'); v.load();
      if (_videoViewerUrl) { URL.revokeObjectURL(_videoViewerUrl); _videoViewerUrl = ''; }
      viewer.classList.add('hidden');
    };
    viewer.querySelector('.video-viewer-close').addEventListener('click', close);
    viewer.addEventListener('click', e => { if (e.target === viewer) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !viewer.classList.contains('hidden')) close(); });
  }
  if (_videoViewerUrl) URL.revokeObjectURL(_videoViewerUrl);
  _videoViewerUrl = URL.createObjectURL(blob);
  viewer.querySelector('video').src = _videoViewerUrl;
  viewer.querySelector('.video-viewer-caption').textContent = caption;
  viewer.classList.remove('hidden');
  viewer.querySelector('video').play()?.catch?.(() => {});
}
let _photoDb = null;            // Promise<IDBDatabase|null>
let _photosHydrated = false;    // in-memory photos restored from IndexedDB
const _photoRefCache = new Map(); // data URL -> ref
const _storedPhotoRefs = new Set();
let _saveChain = Promise.resolve();

function openPhotoDb () {
  if (_photoDb) return _photoDb;
  _photoDb = new Promise(resolve => {
    try {
      const req = indexedDB.open(PHOTO_DB, 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE);
        if (!db.objectStoreNames.contains(VIDEO_STORE)) db.createObjectStore(VIDEO_STORE);
        if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts');
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); _photoDb = null; _photoDbReady = false; };
        _photoDbReady = true;
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
      // A blocked open must not poison the cache: clear it so the next call
      // retries the open instead of resolving null for the whole session.
      req.onblocked = () => { _photoDb = null; resolve(null); };
    } catch { resolve(null); }
  });
  return _photoDb;
}

function photoDbOp (mode, fn, storeName = PHOTO_STORE) {
  const attempt = () => openPhotoDb().then(db => db && new Promise((resolve, reject) => {
    let tx;
    try { tx = db.transaction(storeName, mode); }
    catch (err) { reject(err); return; }
    const out = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(out?.result ?? true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
  return attempt().catch(err => {
    // The cached connection was closed under this call (a versionchange in
    // another tab, or a reopen race): the transaction throws "The database
    // connection is closing". Drop the dead connection and retry once on a
    // fresh one instead of surfacing that raw error as a permanent failure.
    if (!/closing|closed|InvalidState/i.test(String(err?.message || err?.name || ''))) throw err;
    _photoDb = null;
    _photoDbReady = false;
    return attempt();
  });
}

// Two 32-bit FNV-1a passes with different seeds: a 64-bit content key.
function photoRefFor (dataUrl) {
  let ref = _photoRefCache.get(dataUrl);
  if (ref) return ref;
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ dataUrl.length;
  for (let i = 0; i < dataUrl.length; i++) {
    const c = dataUrl.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  ref = `${PHOTO_REF}${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
  _photoRefCache.set(dataUrl, ref);
  return ref;
}

// The saved copy of the list, plus any photos that still need writing.
function serializeRestaurants (offload, restaurants = state.restaurants) {
  const pending = new Map();
  const json = JSON.stringify(restaurants, (key, value) => {
    if (offload && key === 'photo' && typeof value === 'string' && value.startsWith('data:image/')) {
      const ref = photoRefFor(value);
      if (!_storedPhotoRefs.has(ref)) pending.set(ref, value);
      return ref;
    }
    return value;
  });
  return { json, pending };
}

// A heads-up before saving stops working, at most once a day. Two things can
// fill up: the ~5 MB area holding the list itself, and the room the browser
// gives the app for photos and videos.
const STORAGE_WARN_KEY = 'ftb_storage_warned_v1';
const LIST_STORAGE_CHARS = 5 * 1024 * 1024;
const PHOTO_ROOM_MIN_BYTES = 50 * 1024 * 1024;
let _storageWarnedDay = '';
async function storageIsLow () {
  try {
    let chars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      chars += key.length + (localStorage.getItem(key) || '').length;
    }
    if (chars >= LIST_STORAGE_CHARS * 0.8) return true;
  } catch { /* storage blocked */ }
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return quota > 0 && quota - usage < PHOTO_ROOM_MIN_BYTES;
  } catch { return false; } // older browsers can't say
}
async function warnIfStorageLow () {
  const today = new Date().toDateString();
  if (_storageWarnedDay === today) return;
  try { if (localStorage.getItem(STORAGE_WARN_KEY) === today) return; } catch { /* private mode */ }
  if (!(await storageIsLow()) || _storageWarnedDay === today) return;
  _storageWarnedDay = today;
  try { localStorage.setItem(STORAGE_WARN_KEY, today); } catch { /* full: remembered for this visit */ }
  showToast('Storage almost full', 'New photos may soon stop saving on this device. Remove photos or videos you no longer need, or free up space.', 'info');
}

function writeRestaurantsToLocalStorage (json) {
  try {
    localStorage.setItem(STORAGE_KEY, json);
  } catch (err) {
    console.error('[FTB] saveData failed:', err);
    showToast('Storage Full', 'Could not save — device storage is full. Try removing large photos from entries.', 'error');
  }
}

async function persistRestaurants (generation = _dataGeneration) {
  const db = await openPhotoDb();
  if (generation !== _dataGeneration || window._ftbAccountSwitching) return;
  // Until stored photos are back in memory, the list still holds references;
  // saving them as-is is fine, but new data URLs must be offloaded too.
  const { json, pending } = serializeRestaurants(!!db);
  if (db && pending.size) {
    try {
      await photoDbOp('readwrite', store => pending.forEach((v, k) => store.put(v, k)));
      pending.forEach((_, k) => _storedPhotoRefs.add(k));
    } catch (err) {
      console.warn('[FTB] photo store write failed, keeping photos inline:', err);
      if (generation === _dataGeneration && !window._ftbAccountSwitching) writeRestaurantsToLocalStorage(serializeRestaurants(false).json);
      return;
    }
  }
  if (generation === _dataGeneration && !window._ftbAccountSwitching) writeRestaurantsToLocalStorage(json);
}

// Put stored photos back into the in-memory restaurants.
async function hydrateStoredPhotos () {
  const generation = _dataGeneration;
  const db = await openPhotoDb(); // also lets later saves offload photos
  if (generation !== _dataGeneration) return;
  const holders = [];
  const visit = obj => {
    if (obj && typeof obj.photo === 'string' && obj.photo.startsWith(PHOTO_REF)) holders.push(obj);
    (Array.isArray(obj?.media) ? obj.media : []).forEach(m => { if (typeof m?.photo === 'string' && m.photo.startsWith(PHOTO_REF)) holders.push(m); });
  };
  (state.restaurants || []).forEach(r => {
    visit(r);
    (r.visits || []).forEach(visit);
    (r.dishes || []).forEach(visit);
  });
  if (!holders.length || !db) { _photosHydrated = true; return; }
  _photosHydrated = false; // e.g. a sign-in merge brought references back; hold sync
  const refs = [...new Set(holders.map(h => h.photo))];
  const found = new Map();
  try {
    await photoDbOp('readonly', store => refs.forEach(ref => {
      const req = store.get(ref);
      req.onsuccess = () => { if (typeof req.result === 'string') found.set(ref, req.result); };
    }));
  } catch (err) {
    console.warn('[FTB] photo store read failed:', err);
  }
  if (generation !== _dataGeneration) return;
  holders.forEach(h => {
    const data = found.get(h.photo);
    if (data) {
      _storedPhotoRefs.add(h.photo);
      _photoRefCache.set(data, h.photo);
      h.photo = data;
    }
  });
  _photosHydrated = true;
  renderAll();
}

function photosReadyForSync () { return _photosHydrated; }

let _photoDbReady = false;
let _queuedSaves = 0;
let _dataGeneration = 0;

const ACCOUNT_LOCAL_KEYS = [
  STORAGE_KEY, SETTINGS_KEY, USER_KEY, 'ftb_deleted_v1', 'ftb_dishes_v1', 'ftb_menu_notes_v1',
  'ftb_dishes_merged_v1', 'ftb_friends_v1', 'ftb_friends_at_v1', 'ftb_friends_uid_v1',
  'ftb_invites_sent_v1', 'ftb_invite_code_v1', 'ftb_follow_noted_v1', 'ftb_followed_back_v1',
  'ftb_cub_chats_v1', 'ftb_cub_ask_skip_v1', 'ftb_waiting_spot_v1', SWIPE_PREFS_KEY,
  'ftb_bear_swipe_v2', DAILY_QUEST_KEY, 'ftb_challenges_v1', 'ftb_reminders', 'ftb_travel_v1',
  'ftb_crave_alerts_v1', 'ftb_near_alerts_v1', 'ftb_dinner_votes_v1', 'ftb_area_sent_v1',
  'ftb_collab_id_v1', 'ftb_makes_v1', 'ftb_makes_at_v1',
];
const APPEARANCE_KEYS = ['theme', 'themeChoice', 'themeManual', 'uiDensity', 'uiCorners', 'uiMotion',
  'onboardingDone', 'profileSetupDone', 'locationBannerDismissed', 'locationEnabled'];
// Belong to the phone, not the account: switching accounts never asks for location again.
const DEVICE_SETTING_KEYS = ['locationEnabled', 'locationBannerDismissed'];

