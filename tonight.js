/* ════════════════════════════════════════════════════════════
   Feed The Bear - Take Them Here, Tonight Vote & Shared Lists
   Extracted cleanly from app.js. Loads via <script defer> right after app.js
   so all shared globals stay seamlessly linked.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ── Take Them Here (ftb-v251) ───────────────────────────────
   A one-place recommendation card to send a friend: your pick,
   your rating, and the dish to order. A recommendation means
   been there and loved it, so the card only exists for places
   you visited and rated 4 or 5 - anything else gets an honest
   word about why not, never a dressed-up want. The dish is
   your Order This Again flag when you set one (v250), else
   your go-to dish. Drawn on a canvas in the Year in Food
   story-card style, shared outside the app the same way. */
function takeThemHerePick (r) {
  if (!r) return null;
  const been = r.status === 'visited' || (Array.isArray(r.visits) && r.visits.length > 0);
  const rating = Number(r.myRating) || 0;
  if (!been || rating < 4) return null;
  const dish = dishesOf(r).find(d => dishOrderAgain(d)) || goToDishOf(r) || null;
  return { r, rating, dish: dish ? dish.name : '' };
}
window.takeThemHerePick = takeThemHerePick;

function drawTakeThemCard (pick) {
  const W = 1080, H = 1350, PAD = 84;
  const FONT = 'Manrope, system-ui, sans-serif';
  const GOLD = '#e7b44a', CREAM = '#fff6e6', DIM = 'rgba(255, 246, 230, .72)';
  const r = pick.r;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1c2a20'); bg.addColorStop(1, '#0e1710');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(28, 28, W - 56, H - 56);
  const wrap = (text, width, max) => {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  words.forEach(w => {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = w; }
    else line = next;
  });
  if (line) lines.push(line);
  return lines.slice(0, max);
  };
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText('🐻 FEED THE BEAR', W / 2, 130);
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText('TAKE THEM HERE', W / 2, 210);
  ctx.fillStyle = CREAM;
  ctx.font = `800 76px ${FONT}`;
  const nameLines = wrap(r.name, W - PAD * 2, 3);
  nameLines.forEach((line, i) => ctx.fillText(line, W / 2, 360 + i * 88));
  let y = 360 + nameLines.length * 88 + 30;
  const sub = [r.cuisine || '', cityOfPlace(r)].filter(Boolean).join(' · ');
  if (sub) { ctx.fillStyle = DIM; ctx.font = `600 40px ${FONT}`; ctx.fillText(sub, W / 2, y); y += 90; }
  ctx.fillStyle = GOLD;
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText('★'.repeat(pick.rating), W / 2, y + 30);
  ctx.fillStyle = DIM;
  ctx.font = `600 38px ${FONT}`;
  ctx.fillText('my rating, from my own visits', W / 2, y + 100);
  y += 240;
  if (pick.dish) {
  ctx.fillStyle = GOLD;
  ctx.font = `800 42px ${FONT}`;
  ctx.fillText('ORDER THIS', W / 2, y);
  ctx.fillStyle = CREAM;
  ctx.font = `800 58px ${FONT}`;
  wrap(pick.dish, W - PAD * 2, 2).forEach((line, i) => ctx.fillText(line, W / 2, y + 80 + i * 70));
  }
  ctx.fillStyle = DIM;
  ctx.font = `600 36px ${FONT}`;
  ctx.fillText('Been there, loved it - my pick for you', W / 2, H - 170);
  ctx.fillText('feed-the-bear.com', W / 2, H - 105);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

async function shareTakeThemHere (r) {
  const pick = takeThemHerePick(r);
  if (!pick) {
  showToast('Not a pick yet', 'Take Them Here is for a place you have been and loved - visit it and rate it 4 or 5 stars first.', 'info');
  return;
  }
  const stars = '★'.repeat(pick.rating);
  const text = `Take them here: ${r.name} - I rated it ${stars}.${pick.dish ? ` Order the ${pick.dish}.` : ''} My pick on Feed The Bear: https://www.feed-the-bear.com`;
  trackProductEvent('take_them_here_shared', { hasDish: !!pick.dish });
  try {
  const blob = await drawTakeThemCard(pick);
  if (blob) {
    const file = new File([blob], `${String(r.name).replace(/[^a-z0-9-]/gi, '-')}-take-them-here.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    if (navigator.share) { await navigator.share({ text }); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  } catch (err) {
  if (err?.name === 'AbortError') return; // they changed their mind
  }
  try {
  if (navigator.share) await navigator.share({ text });
  else { await navigator.clipboard.writeText(text); showToast('Copied', 'Paste it to a friend.', 'success'); }
  } catch { /* closed the share sheet */ }
}
window.shareTakeThemHere = shareTakeThemHere;

/* ════════════════════════════════════════════════════════════
   BULK SELECT & ACTIONS
   ════════════════════════════════════════════════════════════ */
function toggleBulkMode () {
  state.bulkMode = !state.bulkMode;
  state.selectedIds.clear();
  document.body.classList.toggle('bulk-mode', state.bulkMode);
  document.getElementById('bulk-bar').classList.toggle('hidden', !state.bulkMode);
  document.getElementById('bulk-select-btn').classList.toggle('active', state.bulkMode);
  updateBulkCount();
  renderCards();
}
function updateBulkCount () {
  const n = state.selectedIds.size;
  document.getElementById('bulk-count').textContent = n === 0 ? 'Select restaurants' : `${n} selected`;
  ['bulk-tag-btn','bulk-collection-btn','bulk-export-btn','bulk-delete-btn'].forEach(id => {
  document.getElementById(id).disabled = n === 0;
  });
}
function bulkDelete () {
  const n = state.selectedIds.size;
  if (!n || !confirm(`Delete ${n} restaurant${n>1?'s':''}? This cannot be undone.`)) return;
  recordRestaurantDeletion([...state.selectedIds]);
  state.restaurants = state.restaurants.filter(r => !state.selectedIds.has(r.id));
  saveData(); toggleBulkMode(); renderAll();
  showToast('Deleted', `${n} restaurant${n>1?'s':''} removed.`, 'info');
}
function bulkTag () {
  if (!state.selectedIds.size) return;
  const tag = prompt('Tag to add to all selected:');
  if (!tag?.trim()) return;
  const t = tag.trim().toLowerCase();
  state.selectedIds.forEach(id => {
  const idx = state.restaurants.findIndex(r => r.id === id);
  if (idx !== -1) { if (!state.restaurants[idx].tags) state.restaurants[idx].tags = []; if (!state.restaurants[idx].tags.includes(t)) state.restaurants[idx].tags.push(t); }
  });
  saveData(); toggleBulkMode(); renderAll();
  showToast('Tagged!', `"${t}" added to ${state.selectedIds.size} restaurants.`, 'success');
}
function bulkExport () {
  const sel = state.restaurants.filter(r => state.selectedIds.has(r.id));
  if (!sel.length) return;
  const blob = new Blob([JSON.stringify(sel, null, 2)], {type:'application/json'});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a'); a.href=url; a.download=`ftb-export-${iso()}.json`; a.click(); URL.revokeObjectURL(url);
  showToast('Exported!', `${sel.length} restaurants saved.`, 'success');
}
function bulkMoveToCollection () {
  if (!state.selectedIds.size) return;
  const cols = state.settings.collections || [];
  if (!cols.length) { showToast('No Lists', 'Create a list first via the  button.', 'info'); return; }
  const names = cols.map((c,i) => `${i+1}. ${c.name}`).join('\n');
  const choice = prompt(`Move to which list?\n\n${names}\n\n(Enter number, or 0 to remove from all):`);
  const num = parseInt(choice);
  if (isNaN(num)) return;
  const col = num===0 ? null : cols[num-1];
  state.selectedIds.forEach(id => { const idx = state.restaurants.findIndex(r=>r.id===id); if (idx!==-1) state.restaurants[idx].collectionId = col?.id||null; });
  saveData(); toggleBulkMode(); renderAll();
  showToast('Moved!', col ? `Added to "${col.name}".` : 'Removed from all lists.', 'success');
}

/* ════════════════════════════════════════════════════════════
   CUSTOM LISTS / COLLECTIONS
   ════════════════════════════════════════════════════════════ */
const COLLECTION_COLORS = ['#E8B15A','#E74C3C','#9B59B6','#3498DB','#2ECC71','#F39C12','#1ABC9C','#E91E63'];
let _newCollectionColor = COLLECTION_COLORS[0];
let _sharedManageCollectionId = null;
const _sharedRealtimeUnsubs = {};

function getSharedListsMap () {
  if (!state.settings.sharedLists || typeof state.settings.sharedLists !== 'object') state.settings.sharedLists = {};
  return state.settings.sharedLists;
}

function getCollaboratorId () {
  const key = 'ftb_collab_id_v1';
  let id = localStorage.getItem(key);
  if (!id) {
  id = uid();
  localStorage.setItem(key, id);
  }
  return id;
}

function getActorName () {
  const profile = loadUserProfile?.() || null;
  if (profile?.name) return profile.name;
  if (typeof _auth !== 'undefined' && _auth?.currentUser) {
  return _auth.currentUser.displayName || _auth.currentUser.email || 'Foodie';
  }
  return 'Foodie';
}

function sharedAgo (ts) {
  const ms = Math.max(0, Date.now() - Number(ts || 0));
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function ensureSharedMeta (collectionId) {
  const map = getSharedListsMap();
  if (!map[collectionId]) {
  map[collectionId] = {
    token: uid(),
    cloudId: null,
    ownerName: getActorName(),
    collaborators: [],
    activity: [],
    updatedAt: Date.now(),
    // The list's creator (firestore.rules: only the creator may delete
    // the list). Stamped once here and never changed afterwards.
    createdBy: window._ftbUid || null,
  };
  }
  const meta = map[collectionId];
  if (!Array.isArray(meta.collaborators)) meta.collaborators = [];
  if (!Array.isArray(meta.activity)) meta.activity = [];
  if (!meta.ownerName) meta.ownerName = getActorName();
  // Lists shared before createdBy existed gain a creator the next time
  // their owner syncs (the meta lives in the owner's own settings).
  if (!meta.createdBy && window._ftbUid) meta.createdBy = window._ftbUid;
  return meta;
}

function getSharedCloudId (collectionId) {
  const meta = ensureSharedMeta(collectionId);
  if (!meta.cloudId) {
  const base = `${collectionId}-${meta.token || uid()}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  meta.cloudId = base.slice(0, 120);
  }
  return meta.cloudId;
}

// ── Shared places ──────────────────────────────────────────
// The places themselves ride in the same sharedLists doc as the
// meta (the firestore.rules for that collection already govern the
// whole doc). A place keeps its local restaurant id as its shared
// id (spid), so the owner and a joiner are looking at the same
// entry; fields merge last-writer-wins by updatedAt.
function sharedPlaceSnapshot (r) {
  return {
  spid: r.id,
  name: String(r.name || '').slice(0, 80),
  cuisine: String(r.cuisine || '').slice(0, 40),
  address: String(r.address || '').slice(0, 200),
  priceRange: Number(r.priceRange) || 0,
  status: r.status === 'visited' ? 'visited' : 'want-to-try',
  myRating: Number(r.myRating) || 0,
  notes: String(r.notes || '').slice(0, 300),
  dateVisited: r.dateVisited || null,
  updatedAt: Number(r.updatedAt) || 0,
  };
}

// Shared docs are written by every collaborator: treat as untrusted.
function sanitizeSharedPlaces (list) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  return (Array.isArray(list) ? list : []).slice(0, 500).map(p => ({
  spid: str(p?.spid, 64).replace(/[^\w-]/g, ''),
  name: str(p?.name, 80),
  cuisine: str(p?.cuisine, 40),
  address: str(p?.address, 200),
  priceRange: Math.min(4, Math.max(0, Number(p?.priceRange) || 0)),
  status: p?.status === 'visited' ? 'visited' : 'want-to-try',
  myRating: Math.min(5, Math.max(0, Number(p?.myRating) || 0)),
  notes: str(p?.notes, 300),
  dateVisited: p?.dateVisited ? str(p.dateVisited, 10) : null,
  updatedAt: Number(p?.updatedAt) || 0,
  })).filter(p => p.spid && p.name);
}

function sharedPlacesOf (collectionId) {
  return (state.restaurants || []).filter(r => r.collectionId === collectionId).map(sharedPlaceSnapshot);
}

// Fold a snapshot received from the cloud into the local list.
// Returns how many local entries changed.
function mergeSharedPlaces (collectionId, places, snapUpdatedAt = 0) {
  const incoming = sanitizeSharedPlaces(places);
  const byId = new Map();
  (state.restaurants || []).forEach(r => { if (r.collectionId === collectionId) byId.set(r.id, r); });
  let changed = 0;
  incoming.forEach(p => {
  const local = byId.get(p.spid);
  if (!local) {
    const entry = {
      id: p.spid, name: p.name, cuisine: p.cuisine, priceRange: p.priceRange,
      address: p.address, lat: null, lng: null, website: '', photo: '',
      googleRating: 0, googleReviews: 0, myRating: p.myRating, notes: p.notes,
      tags: [], collectionId, status: p.status,
      dateAdded: iso(), dateVisited: p.dateVisited,
      visits: p.status === 'visited' && p.dateVisited ? [{ date: p.dateVisited, rating: p.myRating, dish: '', note: '' }] : [],
      updatedAt: p.updatedAt || Date.now(),
    };
    state.restaurants.unshift(entry);
    byId.set(p.spid, entry);
    changed++;
    return;
  }
  if ((p.updatedAt || 0) > (Number(local.updatedAt) || 0)) {
    local.name = p.name; local.cuisine = p.cuisine; local.address = p.address;
    local.priceRange = p.priceRange; local.status = p.status; local.myRating = p.myRating;
    local.notes = p.notes; local.dateVisited = p.dateVisited; local.updatedAt = p.updatedAt;
    if (p.status === 'visited' && p.dateVisited && !(local.visits || []).some(v => v.date === p.dateVisited)) {
      local.visits = [...(local.visits || []), { date: p.dateVisited, rating: p.myRating, dish: '', note: '' }];
    }
    changed++;
  }
  });
  // A place a collaborator removed disappears here too - but only
  // when this snapshot is at least as new as the local entry, so a
  // place added on this phone a second ago is never eaten by a
  // stale snapshot still in flight.
  const keep = new Set(incoming.map(p => p.spid));
  const before = state.restaurants.length;
  state.restaurants = state.restaurants.filter(r =>
    r.collectionId !== collectionId || keep.has(r.id) || (Number(r.updatedAt) || 0) > snapUpdatedAt);
  changed += before - state.restaurants.length;
  if (changed) { saveData(); renderAll(); }
  return changed;
}
window.ftbSharedPlacesSnapshot = sharedPlacesOf;
window.ftbApplySharedPlaces = (collectionId, places, ts) => mergeSharedPlaces(collectionId, places, ts);

const _sharedPlacesSync = { timer: null, hashes: {} };
function sharedPlacesHash (collectionId) {
  return sharedPlacesOf(collectionId).map(p => `${p.spid}:${p.updatedAt}:${p.status}`).join('|');
}
function queueSharedPlacesSync () {
  if (!window._ftbUid || typeof fbSharedListUpsert !== 'function') return;
  if (!Object.keys(getSharedListsMap()).length) return;
  clearTimeout(_sharedPlacesSync.timer);
  _sharedPlacesSync.timer = setTimeout(() => {
  Object.keys(getSharedListsMap()).forEach(cid => {
    const h = sharedPlacesHash(cid);
    if (_sharedPlacesSync.hashes[cid] === h) return;
    _sharedPlacesSync.hashes[cid] = h;
    syncSharedMetaToCloud(cid);
  });
  }, 1200);
}

function syncSharedMetaToCloud (collectionId) {
  const meta = getSharedListsMap()[collectionId];
  if (!meta || !window._ftbUid || typeof fbSharedListUpsert !== 'function') return;
  const col = (state.settings.collections || []).find(c => c.id === collectionId);
  if (!col) return;
  const cloudId = getSharedCloudId(collectionId);
  const places = sharedPlacesOf(collectionId);
  const payload = {
  localId: collectionId,
  name: col.name,
  color: col.color,
  token: meta.token,
  ownerName: meta.ownerName,
  createdBy: meta.createdBy || undefined,
  collaborators: meta.collaborators || [],
  activity: meta.activity || [],
  updatedAt: Date.now(),
  };
  // The doc is written with merge, so leaving `places` out keeps the
  // cloud copy. A joiner who has added nothing yet must not push an
  // empty array over the owner's places before their first snapshot
  // arrives - only the creator, or anyone holding places, sends it.
  if (places.length || (meta.createdBy && meta.createdBy === window._ftbUid)) payload.places = places;
  if (meta.tonightVote) payload.tonightVote = sanitizeTonightVote(meta.tonightVote);
  fbSharedListUpsert(cloudId, payload);
}

function applySharedCloudData (collectionId, data) {
  if (!data) return;
  const meta = ensureSharedMeta(collectionId);
  if (data.token) meta.token = data.token;
  if (data.cloudId) meta.cloudId = data.cloudId;
  if (data.ownerName) meta.ownerName = data.ownerName;
  if (Array.isArray(data.collaborators)) meta.collaborators = sanitizeCollaborators(data.collaborators);
  if (Array.isArray(data.activity)) meta.activity = sanitizeSharedActivity(data.activity);
  meta.updatedAt = Number(data.updatedAt) || Date.now();
  if (Array.isArray(data.places)) {
  mergeSharedPlaces(collectionId, data.places, Number(data.updatedAt) || 0);
  _sharedPlacesSync.hashes[collectionId] = sharedPlacesHash(collectionId);
  }
  if (data.tonightVote) {
  const before = JSON.stringify(meta.tonightVote || null);
  meta.tonightVote = sanitizeTonightVote(data.tonightVote);
  if (JSON.stringify(meta.tonightVote) !== before && _sharedManageCollectionId === collectionId) renderTonightVoteSection();
  }
}

/* ── Tonight Vote (ftb-v251) ─────────────────────────────────
   The shared list decides dinner: members vote on the list's
   places for tonight, and anyone can call it - the place with
   the most votes wins, ties broken by whoever was voted for
   first. The vote rides in the same sharedLists doc as the
   places (the rules already govern the whole doc), keyed to
   tonight's date: a new day is a new vote, yesterday's result
   is never carried over. One vote per member, movable until
   the call. */
function sanitizeTonightVote (v) {
  if (!v || typeof v !== 'object') return null;
  const str = (x, n) => String(x ?? '').slice(0, n);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(v.date, 10)) ? str(v.date, 10) : '';
  if (!date) return null;
  const votes = {};
  Object.entries(v.votes && typeof v.votes === 'object' ? v.votes : {}).slice(0, 50).forEach(([cid, vote]) => {
  const id = str(cid, 64).replace(/[^\w-]/g, '');
  const spid = str(vote?.spid, 64).replace(/[^\w-]/g, '');
  if (!id || !spid) return;
  votes[id] = { name: str(vote?.name, 40) || 'Foodie', spid, ts: Number(vote?.ts) || 0 };
  });
  return {
  date,
  round: Math.max(1, Number(v.round) || 1),
  votes,
  closedAt: Number(v.closedAt) || 0,
  winnerSpid: str(v.winnerSpid, 64).replace(/[^\w-]/g, ''),
  winnerName: str(v.winnerName, 80),
  };
}

function tonightVoteOf (collectionId) {
  const meta = getSharedListsMap()[collectionId];
  const vote = sanitizeTonightVote(meta?.tonightVote);
  if (!vote || vote.date !== iso()) return null;
  return vote;
}
window.tonightVoteOf = tonightVoteOf;

function tonightVoteTally (collectionId) {
  const vote = tonightVoteOf(collectionId);
  const places = new Map(sharedPlacesOf(collectionId).map(p => [p.spid, p]));
  const rows = new Map();
  if (vote) {
  Object.values(vote.votes).forEach(v => {
    if (!rows.has(v.spid)) rows.set(v.spid, { spid: v.spid, name: places.get(v.spid)?.name || 'A place on the list', count: 0, voters: [], firstTs: Infinity });
    const row = rows.get(v.spid);
    row.count++;
    row.voters.push(v.name);
    row.firstTs = Math.min(row.firstTs, v.ts || Infinity);
  });
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.firstTs - b.firstTs || a.name.localeCompare(b.name));
}
window.tonightVoteTally = tonightVoteTally;

function tonightVoteSync (collectionId) {
  // The vote is local-first: a sync layer that cannot run
  // (signed out, backend unreachable) must never break voting.
  try { syncSharedMetaToCloud(collectionId); } catch { /* retried on the next change */ }
}

function startTonightVote (collectionId, force = false) {
  const meta = ensureSharedMeta(collectionId);
  const current = tonightVoteOf(collectionId);
  if (current && !current.closedAt) return current;
  if (current?.closedAt && !force) return current;
  const vote = { date: iso(), round: (current?.round || 0) + 1, votes: {}, closedAt: 0, winnerSpid: '', winnerName: '' };
  meta.tonightVote = vote;
  meta.updatedAt = Date.now();
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  tonightVoteSync(collectionId);
  return vote;
}
window.startTonightVote = startTonightVote;

function castTonightVote (collectionId, spid) {
  const place = sharedPlacesOf(collectionId).find(p => p.spid === spid);
  if (!place) return false;
  let vote = tonightVoteOf(collectionId);
  if (vote?.closedAt) return false;
  if (!vote) vote = startTonightVote(collectionId);
  vote.votes[getCollaboratorId()] = { name: getActorName(), spid, ts: Date.now() };
  const meta = ensureSharedMeta(collectionId);
  meta.tonightVote = vote;
  meta.updatedAt = Date.now();
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  tonightVoteSync(collectionId);
  renderTonightVoteSection();
  return true;
}
window.castTonightVote = castTonightVote;

function callTonightVote (collectionId) {
  const vote = tonightVoteOf(collectionId);
  if (!vote || vote.closedAt) return null;
  const tally = tonightVoteTally(collectionId);
  if (!tally.length) return null;
  const winner = tally[0];
  vote.closedAt = Date.now();
  vote.winnerSpid = winner.spid;
  vote.winnerName = winner.name;
  const meta = ensureSharedMeta(collectionId);
  meta.tonightVote = vote;
  meta.updatedAt = Date.now();
  // The activity line is a nicety: if the sync layer cannot
  // run, the call itself still stands.
  try { logSharedActivity(collectionId, `${getActorName()} called tonight's vote: ${winner.name} wins`); } catch { /* the call stands without the log line */ }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  tonightVoteSync(collectionId);
  renderTonightVoteSection();
  return winner;
}
window.callTonightVote = callTonightVote;

function renderTonightVoteSection () {
  const cid = _sharedManageCollectionId;
  const wrap = document.getElementById('shared-manage-vote');
  if (!cid || !wrap) return;
  const places = sharedPlacesOf(cid);
  const vote = tonightVoteOf(cid);
  const me = getCollaboratorId();
  const myVote = vote?.votes?.[me]?.spid || '';
  const tally = tonightVoteTally(cid);
  const countFor = spid => tally.find(t => t.spid === spid)?.count || 0;
  const votersFor = spid => (tally.find(t => t.spid === spid)?.voters || []).join(', ');
  if (!places.length) {
  wrap.innerHTML = '<div class="dish-empty">Add places to this list, then vote on tonight\'s pick.</div>';
  return;
  }
  if (vote?.closedAt) {
  wrap.innerHTML = `<div class="tv-winner">Tonight's pick: <strong>${escHtml(vote.winnerName || 'No winner')}</strong></div>
    <p class="tv-note">The vote is called. ${tally.reduce((a, t) => a + t.count, 0)} vote(s) in.</p>
    <button type="button" class="btn-sm btn-ghost" data-tv-new>Start a new vote</button>`;
  wrap.querySelector('[data-tv-new]')?.addEventListener('click', () => { startTonightVote(cid, true); renderTonightVoteSection(); });
  return;
  }
  wrap.innerHTML = `<p class="tv-note">${vote ? 'Tap a place to vote - tap another to move your vote.' : 'No vote yet tonight. The first tap starts it.'}</p>`
  + places.map(p => `<div class="tv-row">
      <div class="tv-main">
        <span class="tv-name">${escHtml(p.name)}</span>
        <span class="tv-kind">${p.status === 'visited' ? 'Been there' : 'Want to Try - a want'}</span>
        ${countFor(p.spid) ? `<span class="tv-voters">${countFor(p.spid)} vote${countFor(p.spid) === 1 ? '' : 's'} - ${escHtml(votersFor(p.spid))}</span>` : ''}
      </div>
      <button type="button" class="btn-sm ${myVote === p.spid ? 'btn-primary' : 'btn-ghost'}" data-tv-vote="${escHtml(p.spid)}">${myVote === p.spid ? 'Your pick' : 'Vote'}</button>
    </div>`).join('')
  + (vote && tally.length ? '<button type="button" class="btn-sm btn-primary" data-tv-call style="margin-top:10px">Call it - pick the winner</button>' : '');
  wrap.querySelectorAll('[data-tv-vote]').forEach(b => b.addEventListener('click', () => castTonightVote(cid, b.dataset.tvVote)));
  wrap.querySelector('[data-tv-call]')?.addEventListener('click', () => callTonightVote(cid));
}
window.renderTonightVoteSection = renderTonightVoteSection;

// A joiner leaves: the shared list and its places come off this
// device (places keep their spots, just unfiled); the cloud list
// and everyone else are untouched.
function leaveSharedCollection (collectionId) {
  const col = (state.settings.collections || []).find(c => c.id === collectionId);
  if (!col) return;
  if (!confirm(`Leave "${col.name}"? It comes off this device; the owner's list is untouched.`)) return;
  state.settings.collections = (state.settings.collections || []).filter(c => c.id !== collectionId);
  if (state.settings.sharedLists) delete state.settings.sharedLists[collectionId];
  delete _sharedPlacesSync.hashes[collectionId];
  state.restaurants.forEach(r => { if (r.collectionId === collectionId) r.collectionId = null; });
  saveData();
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  refreshSharedRealtimeSubscriptions();
  renderCollectionsList();
  renderCollectionFilter();
  closeSharedManageModal();
  showToast('Left the list', `"${col.name}" is off this device.`, 'success');
}

// Stop sharing: the cloud doc goes away and this phone forgets the
// sharing meta, but the list and its places stay right here.
function stopSharingCollection (collectionId) {
  const meta = getSharedListsMap()[collectionId];
  const col = (state.settings.collections || []).find(c => c.id === collectionId);
  if (!meta || !col) return;
  if (!confirm(`Stop sharing "${col.name}"? The list and its places stay on this device; everyone else loses access.`)) return;
  const cloudId = meta.cloudId || getSharedCloudId(collectionId);
  if (typeof fbSharedListDelete === 'function' && window._ftbUid) fbSharedListDelete(cloudId);
  delete state.settings.sharedLists[collectionId];
  delete _sharedPlacesSync.hashes[collectionId];
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  refreshSharedRealtimeSubscriptions();
  renderCollectionsList();
  closeSharedManageModal();
  showToast('Sharing stopped', `"${col.name}" is private to this device again.`, 'success');
}

// Shared list docs are written by every collaborator, so treat them as untrusted.
function sanitizeCollaborators (list) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  return list.slice(0, 50).map(c => ({
  id: str(c?.id, 64).replace(/[^\w-]/g, ''),
  name: str(c?.name, 40),
  role: ['owner', 'editor', 'viewer'].includes(c?.role) ? c.role : 'viewer',
  updatedAt: Number(c?.updatedAt) || 0,
  })).filter(c => c.id);
}
function sanitizeSharedActivity (list) {
  return list.slice(0, 10).map(a => ({
  id: String(a?.id ?? '').slice(0, 64),
  text: String(a?.text ?? '').slice(0, 160),
  ts: Number(a?.ts) || 0,
  })).filter(a => a.text);
}

function refreshSharedRealtimeSubscriptions () {
  Object.values(_sharedRealtimeUnsubs).forEach(unsub => { try { unsub(); } catch {} });
  Object.keys(_sharedRealtimeUnsubs).forEach(k => delete _sharedRealtimeUnsubs[k]);
  if (!window._ftbUid || typeof fbSharedListSubscribe !== 'function') return;
  const uid = window._ftbUid;
  const generation = _dataGeneration;

  Object.entries(getSharedListsMap()).forEach(([cid, meta]) => {
  const cloudId = getSharedCloudId(cid);
  _sharedRealtimeUnsubs[cid] = fbSharedListSubscribe(cloudId, data => {
    if (!data || uid !== window._ftbUid || generation !== _dataGeneration) return;
    applySharedCloudData(cid, { ...data, cloudId });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    renderCollectionsList();
    if (_sharedManageCollectionId === cid) renderSharedManageModal();
  });
  });
}

function logSharedActivity (collectionId, text) {
  const meta = ensureSharedMeta(collectionId);
  meta.activity.unshift({ id: uid(), text, ts: Date.now() });
  meta.activity = meta.activity.slice(0, 10);
  meta.updatedAt = Date.now();
  syncSharedMetaToCloud(collectionId);
}

function addOrUpdateCollaborator (collectionId, role = 'editor') {
  const meta = ensureSharedMeta(collectionId);
  const cid = getCollaboratorId();
  const name = getActorName();
  const existing = meta.collaborators.find(c => c.id === cid);
  if (existing) {
  existing.name = name;
  existing.role = role;
  existing.updatedAt = Date.now();
  } else {
  meta.collaborators.push({ id: cid, name, role, updatedAt: Date.now() });
  }
  meta.updatedAt = Date.now();
  syncSharedMetaToCloud(collectionId);
}

function encodeInvitePayload (obj) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
}

function decodeInvitePayload (encoded) {
  return JSON.parse(decodeURIComponent(escape(atob(encoded))));
}

function buildCollectionShareLink (collectionId, role = 'editor') {
  const col = (state.settings.collections || []).find(c => c.id === collectionId);
  if (!col) return '';
  const meta = ensureSharedMeta(collectionId);
  const payload = {
  v: 1,
  id: collectionId,
  t: meta.token,
  n: col.name,
  c: col.color,
  o: meta.ownerName,
  r: role,
  };
  return `${location.origin}${location.pathname}#join-list=${encodeURIComponent(encodeInvitePayload(payload))}`;
}

function shareCollectionInvite (collectionId) {
  const col = (state.settings.collections || []).find(c => c.id === collectionId);
  if (!col) return;
  const asked = (prompt('Invite role for this link: owner, editor, or viewer', 'editor') || 'editor').trim().toLowerCase();
  const role = ['owner', 'editor', 'viewer'].includes(asked) ? asked : 'editor';
  addOrUpdateCollaborator(collectionId, 'owner');
  const link = buildCollectionShareLink(collectionId, role);
  if (!link) return;

  const done = () => {
  logSharedActivity(collectionId, `${getActorName()} shared link (${role})`);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  renderCollectionsList();
  showToast('Invite ready ', `Share link for ${col.name} copied.`, 'success');
  };

  if (navigator.clipboard?.writeText) {
  navigator.clipboard.writeText(link).then(done).catch(() => {
    prompt('Copy this shared list link:', link);
    done();
  });
  } else {
  prompt('Copy this shared list link:', link);
  done();
  }
}

function joinCollectionFromPayload (payload) {
  if (!payload?.id || !payload?.t) return false;
  if (!state.settings.collections) state.settings.collections = [];

  let target = state.settings.collections.find(c => c.id === payload.id) || null;
  const map = getSharedListsMap();
  const existingMeta = map[payload.id];

  if (target && existingMeta?.token && existingMeta.token !== payload.t) {
  const newId = `${payload.id}-${uid().slice(0, 4)}`;
  target = null;
  payload.id = newId;
  }

  if (!target) {
  target = {
    id: payload.id,
    name: payload.n || 'Shared List',
    color: payload.c || COLLECTION_COLORS[0],
  };
  state.settings.collections.push(target);
  }

  map[target.id] = {
  ...(map[target.id] || {}),
  token: payload.t,
  cloudId: map[target.id]?.cloudId || null,
  ownerName: payload.o || map[target.id]?.ownerName || 'Friend',
  collaborators: Array.isArray(map[target.id]?.collaborators) ? map[target.id].collaborators : [],
  activity: Array.isArray(map[target.id]?.activity) ? map[target.id].activity : [],
  updatedAt: Date.now(),
  };

  const role = ['owner', 'editor', 'viewer'].includes(payload.r) ? payload.r : 'editor';
  addOrUpdateCollaborator(target.id, role);
  logSharedActivity(target.id, `${getActorName()} joined as ${role}`);

  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  renderCollectionsList();
  renderCollectionFilter();
  populateFormCollections();
  state.filter.collection = target.id;
  const sel = document.getElementById('filter-collection');
  if (sel) sel.value = target.id;
  renderAll();
  showToast('Joined shared list ', `You joined ${target.name} as ${role}.`, 'success');
  syncSharedMetaToCloud(target.id);
  refreshSharedRealtimeSubscriptions();
  return true;
}

function joinCollectionFromInput () {
  const input = document.getElementById('join-list-input');
  const raw = (input?.value || '').trim();
  if (!raw) return;
  try {
  const hash = raw.includes('#') ? raw.split('#')[1] : raw;
  const params = new URLSearchParams(hash.startsWith('join-list=') ? hash : hash.replace(/^.*\?/, ''));
  const encoded = params.get('join-list') || (hash.startsWith('join-list=') ? hash.slice('join-list='.length) : '');
  if (!encoded) throw new Error('bad-link');
  const payload = decodeInvitePayload(decodeURIComponent(encoded));
  joinCollectionFromPayload(payload);
  if (input) input.value = '';
  } catch {
  showToast('Invalid link', 'That shared list link looks invalid.', 'error');
  }
}

function processSharedListInviteFromUrl () {
  const hash = window.location.hash || '';
  if (!hash.includes('join-list=')) return;
  try {
  const params = new URLSearchParams(hash.slice(1));
  const encoded = params.get('join-list');
  if (!encoded) return;
  const payload = decodeInvitePayload(decodeURIComponent(encoded));
  const ask = confirm(`Join shared list "${payload.n || 'Shared List'}" as ${payload.r || 'editor'}?`);
  if (ask) joinCollectionFromPayload(payload);
  } catch {
  showToast('Invalid invite', 'Could not parse shared list invite.', 'error');
  } finally {
  history.replaceState({}, document.title, window.location.pathname + window.location.search);
  }
}

function initCollections () {
  const panel = document.getElementById('collections-panel');
  const swatchRow = document.getElementById('collection-color-swatches');
  swatchRow.innerHTML = COLLECTION_COLORS.map(c =>
  `<div class="collection-color-swatch${c===_newCollectionColor?' selected':''}" data-color="${c}" style="background:${c}" title="${c}"></div>`
  ).join('');
  swatchRow.querySelectorAll('.collection-color-swatch').forEach(sw => {
  sw.addEventListener('click', () => {
    _newCollectionColor = sw.dataset.color;
    swatchRow.querySelectorAll('.collection-color-swatch').forEach(s => s.classList.remove('selected'));
    sw.classList.add('selected');
  });
  });
  document.getElementById('collections-btn').addEventListener('click', () => {
  panel.classList.add('open');
  document.getElementById('ui-overlay').classList.remove('hidden');
  renderCollectionsList();
  });
  document.getElementById('collections-panel-close').addEventListener('click', () => {
  panel.classList.remove('open'); maybeHideOverlay();
  });
  document.getElementById('join-list-btn')?.addEventListener('click', joinCollectionFromInput);
  document.getElementById('join-list-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    joinCollectionFromInput();
  }
  });
  document.getElementById('add-collection-btn').addEventListener('click', () => {
  const name = document.getElementById('new-collection-name').value.trim();
  if (!name) return;
  if (!state.settings.collections) state.settings.collections = [];
  state.settings.collections.push({id: uid(), name, color: _newCollectionColor});
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  document.getElementById('new-collection-name').value = '';
  renderCollectionsList(); renderCollectionFilter();
  showToast('List Created!', `"${name}" ready.`, 'success');
  });

  window.addEventListener('storage', e => {
  if (e.key !== SETTINGS_KEY) return;
  try {
    const next = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    state.settings = { ...state.settings, ...next };
    renderCollectionsList();
    renderCollectionFilter();
    populateFormCollections();
    renderAll();
  } catch {}
  });

  processSharedListInviteFromUrl();
  refreshSharedRealtimeSubscriptions();
  renderCollectionFilter();
}
function renderCollectionsList () {
  const list = document.getElementById('collections-list');
  const me = getCollaboratorId();
  const cols = state.settings.collections || [];
  if (!cols.length) { list.innerHTML = '<div style="color:var(--text-dim);font-size:.82rem;padding:8px 0">No custom lists yet. Create one below!</div>'; return; }
  list.innerHTML = cols.map(c => {
  const count = state.restaurants.filter(r => r.collectionId === c.id).length;
  const shared = getSharedListsMap()[c.id];
  const mine = shared?.collaborators?.find(x => x.id === me);
  const sharedLabel = shared ? `<span class="collection-shared-pill">Shared • ${escHtml((mine?.role || 'editor').toUpperCase())}</span>` : '';
  const activity = shared?.activity?.[0]
    ? `<div class="collection-item-activity">${escHtml(shared.activity[0].text)} · ${sharedAgo(shared.activity[0].ts)}</div>`
    : '';
  return `<div class="collection-item" data-cid="${c.id}">
    <div class="collection-dot" style="background:${c.color}"></div>
    <div class="collection-item-main">
      <div class="collection-item-name-row">
        <div class="collection-item-name">${escHtml(c.name)}</div>
        ${sharedLabel}
      </div>
      ${activity}
    </div>
    <div class="collection-item-count">${count}</div>
    ${count ? `<button class="collection-item-maps" data-maps="${c.id}" title="Open this list in Google Maps">Maps</button>` : ''}
    <button class="collection-item-share" data-share="${c.id}" title="Share list"></button>
    <button class="collection-item-manage" data-manage="${c.id}" title="Manage collaborators"></button>
    <button class="collection-item-del" data-del="${c.id}" title="Delete">✕</button>
  </div>`;
  }).join('');
  list.querySelectorAll('.collection-item-maps').forEach(btn => {
  btn.addEventListener('click', e => { e.stopPropagation(); openListInMaps(btn.dataset.maps); });
  });
  list.querySelectorAll('.collection-item-share').forEach(btn => {
  btn.addEventListener('click', e => { e.stopPropagation(); shareCollectionInvite(btn.dataset.share); });
  });
  list.querySelectorAll('.collection-item-manage').forEach(btn => {
  btn.addEventListener('click', e => { e.stopPropagation(); openSharedManageModal(btn.dataset.manage); });
  });
  list.querySelectorAll('.collection-item-del').forEach(btn => {
  btn.addEventListener('click', e => { e.stopPropagation(); deleteCollection(btn.dataset.del); });
  });
}
function deleteCollection (id) {
  if (!confirm('Delete this list? Restaurants won\'t be deleted.')) return;
  const sharedMeta = state.settings.sharedLists?.[id] || null;
  state.settings.collections = (state.settings.collections||[]).filter(c => c.id!==id);
  if (state.settings.sharedLists && state.settings.sharedLists[id]) delete state.settings.sharedLists[id];
  state.restaurants.forEach(r => { if (r.collectionId===id) r.collectionId=null; });
  saveData(); localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  renderCollectionsList(); renderCollectionFilter(); renderAll();
  if (typeof fbSharedListDelete === 'function' && window._ftbUid) {
  const cloudId = sharedMeta?.cloudId || `${id}`;
  fbSharedListDelete(cloudId);
  }
  refreshSharedRealtimeSubscriptions();
}

function openSharedManageModal (collectionId) {
  _sharedManageCollectionId = collectionId;
  renderSharedManageModal();
  document.getElementById('shared-manage-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}

function closeSharedManageModal () {
  document.getElementById('shared-manage-overlay')?.classList.add('hidden');
  _sharedManageCollectionId = null;
  maybeHideOverlay();
}

function renderSharedManageModal () {
  const cid = _sharedManageCollectionId;
  if (!cid) return;
  const meta = ensureSharedMeta(cid);
  const col = (state.settings.collections || []).find(c => c.id === cid);
  const title = document.getElementById('shared-manage-title');
  const subtitle = document.getElementById('shared-manage-subtitle');
  const collabList = document.getElementById('shared-manage-collab-list');
  const actList = document.getElementById('shared-manage-activity-list');
  if (!collabList || !actList) return;
  if (title) title.textContent = ` ${col?.name || 'Shared List'} Manager`;
  if (subtitle) subtitle.textContent = `Owner: ${meta.ownerName || 'Unknown'} • ${meta.collaborators.length} collaborator(s)`;
  const stopBtn = document.getElementById('shared-manage-stop-btn');
  if (stopBtn) {
  const mine = !meta.createdBy || !window._ftbUid || meta.createdBy === window._ftbUid;
  stopBtn.textContent = mine ? 'Stop sharing' : 'Leave this list';
  stopBtn.dataset.mode = mine ? 'stop' : 'leave';
  }

  collabList.innerHTML = meta.collaborators.length
  ? meta.collaborators.map(c => `<div class="shared-collab-row">
      <div class="shared-collab-name">${escHtml(c.name || 'Foodie')}</div>
      <select class="shared-collab-role" data-collab="${escHtml(c.id)}">
        <option value="owner" ${c.role === 'owner' ? 'selected' : ''}>Owner</option>
        <option value="editor" ${c.role === 'editor' ? 'selected' : ''}>Editor</option>
        <option value="viewer" ${c.role === 'viewer' ? 'selected' : ''}>Viewer</option>
      </select>
      <button class="shared-collab-remove" data-collab="${escHtml(c.id)}" type="button">Remove</button>
    </div>`).join('')
  : '<div class="dish-empty">No collaborators yet.</div>';

  actList.innerHTML = meta.activity.length
  ? meta.activity.map(a => `<div class="shared-activity-row">
      <div class="shared-activity-text">${escHtml(a.text || '')}</div>
      <div class="shared-activity-time">${sharedAgo(a.ts)}</div>
    </div>`).join('')
  : '<div class="dish-empty">No activity yet.</div>';

  renderTonightVoteSection();
}

function updateCollaboratorRole (collabId, role) {
  const cid = _sharedManageCollectionId;
  if (!cid) return;
  const meta = ensureSharedMeta(cid);
  const item = meta.collaborators.find(c => c.id === collabId);
  if (!item) return;
  item.role = role;
  item.updatedAt = Date.now();
  logSharedActivity(cid, `${item.name || 'Foodie'} role changed to ${role}`);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  renderCollectionsList();
  renderSharedManageModal();
  syncSharedMetaToCloud(cid);
}

function removeCollaborator (collabId) {
  const cid = _sharedManageCollectionId;
  if (!cid) return;
  const meta = ensureSharedMeta(cid);
  const who = meta.collaborators.find(c => c.id === collabId);
  meta.collaborators = meta.collaborators.filter(c => c.id !== collabId);
  logSharedActivity(cid, `${who?.name || 'Foodie'} removed from list`);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  renderCollectionsList();
  renderSharedManageModal();
  syncSharedMetaToCloud(cid);
}

