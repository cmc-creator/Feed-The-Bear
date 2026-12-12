/* ════════════════════════════════════════════════════════════
   Feed The Bear - Byte Cub Chat Buddy (extracted from app.js)
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ════════════════════════════════════════════════════════════
   CHAT BUDDY - BYTE CUB
   ════════════════════════════════════════════════════════════ */
const GREETINGS = [
  "Hey! I'm Byte Cub, your food assistant. Tell me where you ate (\"I went to Tacos Chiwas, had the birria, 5 stars\") and I'll log it, or ask me to save a place, pick dinner, or show your lists.",
  "Hi foodie! Try \"add Bacanora to my want to try\", \"what should I eat tonight?\" or \"I had lunch at Pizzeria Bianco, 4 stars\". I'll take care of it.",
];

const FOOD_TIPS = [
  'Pro tip: Always check if a restaurant takes reservations before you go - nothing worse than a long wait when you\'re starving! ',
  'Foodie fact: The best time to try a new restaurant is often a Tuesday or Wednesday - quieter, and the kitchen isn\'t overwhelmed!',
  'Hot tip: Follow your favorite restaurants on social media. They often post flash specials and secret menu items! ',
  'Did you know? Lunch menus at upscale restaurants often have the same great food at half the dinner price! ',
  'Sneak peek strategy: Check a restaurant\'s Google rating AND Yelp - two perspectives are better than one! ⭐',
  'The best restaurant in any city is usually NOT on the main tourist street. Wander a few blocks away! ',
  'When in doubt, order what the table next to you is having - if it looks amazing, it probably is! ',
];

const GENERAL_RESPONSES = [
  (q) => q.match(/\b(hi|hello|hey|yo|sup)\b/i) && randomFrom([
  'Hey! What foodie adventure shall we plan today?',
  'Hello, fellow food lover!  What can I help you find?',
  'Hi there! Ready to discover something delicious? ',
  ]),
  (q) => q.match(/\b(help|how|what can)\b/i) && `Here's how I can help:\n\n• **Find** restaurants by cuisine, rating, tags, or status\n• **Recommend** high-rated spots you still need to try\n• **Nearby** discovery based on your live location\n• **Surprise me** for instant decision relief\n• **Top cuisine** insights from your visit history\n• **Collections** to organize date nights, lunch spots, and more\n• **Share cards** so your picks look great on social\n\nSay what you're craving and I'll do the rest.`,
  (q) => q.match(/\b(nearby|close|near me|around me|area)\b/i) && nearbyResponse(),
  (q) => q.match(/\b(surprise|random|anything|don.?t care|pick for me|choose for me)\b/i) && surpriseMeResponse(),
  (q) => q.match(/\b(recommend|suggest|best|top|favorite|favourite)\b/i) && recommendResponse(),
  (q) => q.match(/\b(want.?to.?try|bucket|list|haven.?t visited|unvisited)\b/i) && wantToTryResponse(),
  (q) => q.match(/\b(visited|been|went|tried|already)\b/i) && visitedResponse(),
  (q) => q.match(/\b(tip|advice|hack|secret|trick|pro tip)\b/i) && randomFrom(FOOD_TIPS),
  (q) => q.match(/\b(note|notes|reminder|remember)\b/i) && notesResponse(),
  (q) => q.match(/\b(direction|navigate|how to get|get there)\b/i) && `To get directions, just click the **Directions** button on any restaurant card - it'll open Google Maps and route you right to the door! `,
  (q) => q.match(/\b(rate|rating|star|review)\b/i) && `You can rate any restaurant from 1-5 stars when you add or edit it. I also show the **Google rating** and review count so you know what others think! ⭐`,
  (q) => q.match(/\b(add|new restaurant|save)\b/i) && `Click **＋ Add Restaurant** in the header to add a new spot. You can even paste a Google Maps link and I'll auto-fill the details instantly! `,
  (q) => q.match(/\b(notification|alert|remind|ping)\b/i) && `Enable location tracking (the  button in the header) and I'll alert you whenever you're within walking distance of a restaurant on your list! `,
  (q) => q.match(/\b(cheap|budget|affordable|\$[^$])/i) && budgetResponse(),
  (q) => q.match(/\b(expensive|fancy|upscale|fine dining|\$\$\$\$)/i) && fancyResponse(),
  (q) => q.match(/\b(collection|list|group|category)\b/i) && collectionsResponse(),
  (q) => q.match(/\b(tag|tagged|#)\b/i) && tagQueryResponse(q),
  (q) => q.match(/\b(most|history|pattern|cuisine breakdown|eating most|ate most)\b/i) && topCuisineResponse(),
  (q) => cuisineFromQuery(q) && cuisineResponse(cuisineFromQuery(q)),
  // Phase 11 - enhanced responses
  (q) => q.match(/\b(taste|dna|profile|personality|my style|what am i|who am i|flavor|flavour)\b/i) && tasteDnaResponse(),
  (q) => q.match(/\b(never tried|new cuisine|never been|haven.?t been|exotic|different cuisine)\b/i) && neverTriedCuisineResponse(),
  (q) => q.match(/\b(breakfast|brunch|lunch|dinner|tonight|this evening|morning|noon|supper)\b/i) && timeBasedResponse(q),
  (q) => q.match(/\b(how many|how much|total|count|my stats|how am i doing|how.?re? i doing)\b/i) && myStatsResponse(),
  (q) => q.match(/\b(note|funny note|funniest|memorable moment|best memory)\b/i) && funnyNoteResponse(),
  (q) => q.match(/\b(going tonight|plans tonight|where tonight|eat tonight)\b/i) && goingTonightResponse(),
];

function chatResponse (userText) {
  const q = userText.trim();
  for (const fn of GENERAL_RESPONSES) {
  const r = fn(q);
  if (r) return r;
  }
  // Fallback: search restaurants by name
  const nameMatch = state.restaurants.find(r =>
  q.toLowerCase().includes(r.name.toLowerCase())
  );
  if (nameMatch) return restaurantDetailResponse(nameMatch);

  // Generic fallback
  return randomFrom([
  `Try asking "surprise me", "what's nearby", or "top cuisine breakdown" and I'll pull your best options.`,
  `Ask me for "date night ideas", "best rated", or "my collections" and I'll curate from your list. `,
  `Tell me a cuisine like "Thai" or "Sushi", and I'll instantly surface your top choices.`,
  ]);
}

function getNearbyDiscoveryRows (limit = 12) {
  const rows = (Array.isArray(_homeDiscCache?.elements) ? _homeDiscCache.elements : []).filter(isCredibleFoodVenue);
  if (!rows.length) return [];
  return rows.slice(0, Math.max(1, Number(limit) || 12)).map((el, idx) => {
  const tags = el.tags || {};
  const name = String(tags.name || '').trim() || `Nearby Spot ${idx + 1}`;
  const cuisine = String((tags.cuisine || tags.amenity || 'restaurant').split(';')[0] || '').trim();
  const lat = Number.isFinite(el.lat ?? el.center?.lat) ? Number(el.lat ?? el.center?.lat) : null;
  const lng = Number.isFinite(el.lon ?? el.center?.lon) ? Number(el.lon ?? el.center?.lon) : null;
  const dist = Number.isFinite(el._dist)
    ? Number(el._dist)
    : (Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(state.userLat) && Number.isFinite(state.userLng)
        ? haversine(state.userLat, state.userLng, lat, lng)
        : Infinity);
  const address = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean).join(' ');
  return {
    id: `nearby-${el.id || idx}`,
    _nearbyElement: true,
    key: `nearby-${el.id || idx}`,
    name,
    cuisine,
    amenity: tags.amenity || 'restaurant',
    status: 'want-to-try',
    priceRange: 0,
    website: cleanVenueWebsite(tags.website || tags['contact:website'] || tags.url || ''),
    address,
    lat,
    lng,
    _distMeters: dist,
    myRating: 0,
    googleRating: Number(tags.stars || 0) || 0,
    isFavorite: false,
    notes: '',
    visits: [],
  };
  });
}

function nearbyResponse () {
  if (!state.locationEnabled && !getNearbyDiscoveryRows(1).length) {
  return `Enable location tracking first (click the location button in the header) and I will show what is nearby right now.`;
  }
  const nearby = state.restaurants
  .filter(isAvailableSpot)
  .filter(r => r.lat && r.lng)
  .map(r => ({ ...r, dist: haversine(state.userLat, state.userLng, r.lat, r.lng) }))
  .filter(r => r.dist < 5000)
  .sort((a,b) => a.dist - b.dist)
  .slice(0, 5);

  if (!nearby.length) {
  const liveNearby = getNearbyDiscoveryRows(5).filter(r => Number.isFinite(r._distMeters));
  if (!liveNearby.length) return `No nearby places are cached yet. Open Discover and run a scan so I can suggest local options.`;
  const list = liveNearby.map(r => `${cuisineEmoji(r.cuisine)} ${r.name} (${fmtDist(r._distMeters)})`).join(' • ');
  return `You do not have saved nearby spots yet, but live nearby picks are: ${list}`;
  }
  const list = nearby.map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name} (${fmtDist(r.dist)})</span>`
  ).join('');
  return `Here's what's close to you right now! \n${list}`;
}

function recommendResponse () {
  const unvisited = state.restaurants.filter(r => isAvailableSpot(r) && r.status === 'want-to-try' && r.googleRating > 0);
  if (!unvisited.length) {
  const top = state.restaurants.filter(isAvailableSpot).sort((a,b) => (b.googleRating||0) - (a.googleRating||0)).slice(0,3);
  if (!top.length) {
    const nearby = getNearbyDiscoveryRows(3);
    if (!nearby.length) return `Your saved list is empty, and I do not have live nearby data yet. Open Discover, run a scan, and I will recommend from nearby immediately.`;
    const nearbyList = nearby.map(r => `${cuisineEmoji(r.cuisine)} ${r.name}${Number.isFinite(r._distMeters) ? ` (${fmtDist(r._distMeters)})` : ''}`).join(' • ');
    return `You are starting fresh, so here are live nearby recommendations: ${nearbyList}. Tap Discover to save your favorites.`;
  }
  const list = top.map(r => `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name} ⭐${r.googleRating}</span>`).join('');
  return `Your top-rated spots:\n${list}`;
  }
  const top = unvisited.sort((a,b) => b.googleRating - a.googleRating).slice(0, 3);
  const list = top.map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name} - ⭐${r.googleRating}</span>`
  ).join('');
  return `Here are your highest-rated spots you haven't tried yet! \n${list}\n\nGet out there and eat!`;
}

function wantToTryResponse () {
  const list = state.restaurants.filter(r => r.status === 'want-to-try');
  if (!list.length) return `Your want-to-try list is empty. Start adding restaurants you've been eyeing! `;
  const items = list.slice(0,5).map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name}</span>`
  ).join('');
  return `You've got **${list.length}** restaurants on your want-to-try list! \n${items}${list.length > 5 ? `\n…and ${list.length-5} more!` : ''}`;
}

function visitedResponse () {
  const list = state.restaurants.filter(r => r.status === 'visited');
  if (!list.length) return `You haven't marked any restaurants as visited yet. Go eat something! `;
  const items = list.slice(0,5).map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name}${r.myRating ? ` ${'★'.repeat(r.myRating)}` : ''}</span>`
  ).join('');
  return `You've visited **${list.length}** place${list.length>1?'s':''}! \n${items}`;
}

function notesResponse () {
  const withNotes = state.restaurants.filter(r => r.notes);
  if (!withNotes.length) return `No notes saved yet. When you add or edit a restaurant, you can jot down must-try dishes, tips, or reminders! `;
  const item = randomFrom(withNotes);
  return `Here's a note from **${item.name}**: *"${item.notes.slice(0,120)}${item.notes.length>120?'…':''}"* `;
}

function budgetResponse () {
  const cheap = state.restaurants.filter(r => isAvailableSpot(r) && r.priceRange === 1);
  if (!cheap.length) return `No budget spots on your list yet. Add some $ restaurants and I'll help you find a bargain! `;
  const items = cheap.slice(0,4).map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name} ($)</span>`
  ).join('');
  return `Budget eats on your list! \n${items}`;
}

function fancyResponse () {
  const fancy = state.restaurants.filter(r => isAvailableSpot(r) && r.priceRange >= 3);
  if (!fancy.length) return `No fine dining spots on your list yet. Time to live a little! `;
  const items = fancy.slice(0,4).map(r =>
  `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name} (${priceDollars(r.priceRange)})</span>`
  ).join('');
  return `Your fancy picks! \n${items}`;
}

function cuisineFromQuery (q) {
  const cuisines = [...new Set(state.restaurants.map(r => r.cuisine).filter(Boolean))];
  return cuisines.find(c => q.toLowerCase().includes(c.toLowerCase())) || null;
}

function cuisineResponse (cuisine) {
  const list = state.restaurants.filter(r =>
  isAvailableSpot(r) && (r.cuisine||'').toLowerCase() === cuisine.toLowerCase()
  );
  if (!list.length) return `No ${cuisine} restaurants on your list yet! Add one `;
  const items = list.slice(0,5).map(r =>
  `<span class="chip-link" data-id="${r.id}">${r.name}${r.googleRating ? ` ⭐${r.googleRating}` : ''}</span>`
  ).join('');
  return `Your **${cuisine}** spots (${list.length} total):\n${items}`;
}

function restaurantDetailResponse (r) {
  const dist = distOf(r);
  const distStr = dist < Infinity ? ` - ${fmtDist(dist)} away` : '';
  return `Here's what I know about **${r.name}**:\n\n` +
  (!isAvailableSpot(r) ? 'Permanently closed. Your history is kept.\n' : '') +
  (r.googleRating ? `⭐ Google: ${r.googleRating}/5\n` : '') +
  (r.myRating ? `⭐ Your rating: ${r.myRating}/5\n` : '') +
  (r.address ? ` ${r.address}${distStr}\n` : '') +
  (r.priceRange ? ` ${priceDollars(r.priceRange)}\n` : '') +
  (r.tags?.length ? ` Tags: ${r.tags.join(', ')}\n` : '') +
  (r.notes ? `\n "${r.notes}"` : '') +
  `\n\n<span class="chip-link" data-id="${r.id}">View full details</span>`;
}

function surpriseMeResponse () {
  const available = state.restaurants.filter(isAvailableSpot);
  const unvisited = available.filter(r => r.status === 'want-to-try');
  const pool = unvisited.length ? unvisited : available;
  if (!pool.length) return `Your list is empty! Add some restaurants first.`;
  const r = randomFrom(pool);
  return ` How about… **${r.name}**? ${r.cuisine ? `${cuisineEmoji(r.cuisine)} ${r.cuisine} vibes.` : ''} ${r.googleRating ? `Rated ⭐${r.googleRating}.` : ''} ${r.address ? ` ${r.address}` : ''}\n\n<span class="chip-link" data-id="${r.id}">View details</span>`;
}

function topCuisineResponse () {
  const visited = state.restaurants.filter(r => r.status === 'visited');
  if (!visited.length) return `No visited restaurants yet! Mark some as visited to see your cuisine breakdown `;
  const counts = {};
  visited.forEach(r => { const c = r.cuisine || 'Other'; counts[c] = (counts[c]||0)+1; });
  const sorted = Object.entries(counts).sort(([,a],[,b]) => b-a).slice(0,5);
  const total = visited.length;
  const lines = sorted.map(([c,n]) => `${cuisineEmoji(c)} **${c}** - ${n} visit${n>1?'s':''} (${Math.round(n/total*100)}%)`).join('\n');
  return `Your foodie habits revealed! \n\n${lines}\n\n*Total: ${total} restaurants visited*`;
}

function collectionsResponse () {
  const cols = state.settings.collections || [];
  if (!cols.length) return `You haven't created any custom lists yet. Tap the  button to create lists like "Date Night", "Lunch Spots", or "Hidden Gems"! `;
  const lines = cols.map(c => {
  const count = state.restaurants.filter(r => r.collectionId === c.id).length;
  return `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${c.color};margin-right:4px"></span> **${c.name}** - ${count} restaurant${count!==1?'s':''}`;
  }).join('\n');
  return `Your custom lists \n\n${lines}`;
}

function tagQueryResponse (q) {
  const allTags = [...new Set(state.restaurants.flatMap(r => r.tags||[]))];
  const matched = allTags.find(t => q.toLowerCase().includes(t.toLowerCase()));
  if (matched) {
  const matches = state.restaurants.filter(r => (r.tags||[]).some(t => t.toLowerCase() === matched.toLowerCase()));
  if (!matches.length) return `Nothing tagged "${matched}" yet!`;
  const items = matches.slice(0,5).map(r => `<span class="chip-link" data-id="${r.id}">${cuisineEmoji(r.cuisine)} ${r.name}</span>`).join('');
  return `Restaurants tagged **#${matched}** (${matches.length}):\n${items}`;
  }
  if (!allTags.length) return `No tags yet! Add tags to your restaurants when you save or edit them to quickly filter by vibe, occasion, or food type. `;
  return `Your tags: ${allTags.map(t=>`**#${t}**`).join(', ')}\n\nAsk me about a specific tag!`;
}

const QUICK_REPLIES = [
  'What should I eat tonight?',
  'Show my want to try',
  'Show where I have been',
  'Surprise me!',
  'Date night ideas',
  'Invite a friend',
];

function randomFrom (arr) { return arr[Math.floor(Math.random() * arr.length)]; }

/* ── Chat UI ──────────────────────────────────────────────── */
// Byte Cub is the cub; you are your profile photo or bear.
function setChatAvatar (el, role) {
  if (role === 'bot') {
  el.innerHTML = '<img src="assets/cub-avatar.jpg" alt="Byte Cub" />';
  return;
  }
  const profile = loadUserProfile() || {};
  if (profile.photo) el.innerHTML = `<img src="${escHtml(profile.photo)}" alt="You" />`;
  else renderAvatarInto(el, profile.avatar);
}

function addChatMsg (text, role = 'bot') {
  const messages = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'chat-msg-avatar';
  setChatAvatar(avatar, role);

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  // Convert **bold**, newlines, and preserve chip-links
  bubble.innerHTML = markdownLite(escHtml(text));

  div.appendChild(avatar);
  div.appendChild(bubble);
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;

  // Allow chip-links to open detail modal
  bubble.querySelectorAll('.chip-link[data-id]').forEach(el => {
  el.addEventListener('click', () => openDetailModal(el.dataset.id));
  });
}

function markdownLite (html) {
  // Undo escaping for chip-link spans (they were already safe)
  return html
  .replace(/\n/g, '<br>')
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/&lt;span class=&quot;chip-link&quot; data-id=&quot;(.+?)&quot;&gt;(.+?)&lt;\/span&gt;/g,
    '<span class="chip-link" data-id="$1">$2</span>');
}

function showTyping () {
  const messages = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = 'chat-msg bot';
  div.id = 'typing-indicator';

  const avatar = document.createElement('div');
  avatar.className = 'chat-msg-avatar';
  setChatAvatar(avatar, 'bot');

  const bubble = document.createElement('div');
  bubble.className = 'chat-typing';
  bubble.innerHTML = '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>';

  div.appendChild(avatar);
  div.appendChild(bubble);
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
}

function hideTyping () {
  const el = document.getElementById('typing-indicator');
  if (el) el.remove();
}

/* ── Byte Cub, the assistant ─────────────────────────────────────
   Understands everyday asks and does them: "I went to Tacos Chiwas, had
   the birria, 5 stars" logs it; "add Bacanora to my want to try" saves
   it; "what should I eat?" picks; "show my want to try" opens the list.
   Anything else goes to the AI (Grizzly) or the built-in answers. */
let _cubChatHistory = [];

// Bot message with tappable buttons: [{ label, run, primary }]
function cubSay (text, buttons = []) {
  addChatMsg(text, 'bot');
  _cubChatHistory.push({ role: 'assistant', text });
  CubChats.record('b', text);
  if (!buttons.length) return;
  const row = document.createElement('div');
  row.className = 'chat-actions';
  buttons.forEach(b => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = b.primary ? 'btn-primary btn-sm' : 'btn-secondary btn-sm';
  el.textContent = b.label;
  el.addEventListener('click', () => {
    row.querySelectorAll('button').forEach(x => { x.disabled = true; });
    b.run();
  });
  row.appendChild(el);
  });
  const messages = document.getElementById('chat-messages');
  messages.appendChild(row);
  messages.scrollTop = messages.scrollHeight;
}

const MEAL_WORDS = /^(breakfast|brunch|lunch|dinner|drinks|dessert|coffee|food|a bite|something)\b/i;

function starsFromText (t) {
  const n = t.match(/\b([1-5])(?:\s*\/\s*5|\s*out of\s*5)?\s*(?:stars?|★)/i) || t.match(/\b([1-5])\s*(?:out of\s*5|\/\s*5)\b/i);
  if (n) return Number(n[1]);
  if (/\b(loved|amazing|incredible|perfect|best|10\/10|obsessed)\b/i.test(t)) return 5;
  if (/\b(great|really good|delicious|so good)\b/i.test(t)) return 4;
  if (/\b(good|solid|nice)\b/i.test(t)) return 4;
  if (/\b(ok|okay|fine|meh|alright|average)\b/i.test(t)) return 3;
  if (/\b(bad|disappointing|not great|didn'?t like|overrated)\b/i.test(t)) return 2;
  if (/\b(terrible|awful|gross|worst)\b/i.test(t)) return 1;
  return 0;
}

// "Tacos Chiwas and had the birria, 5 stars" -> "Tacos Chiwas"
function placeFromText (rest) {
  return String(rest)
  .split(/\s*(?:,|\.(?:\s|$)|!|\?|\s-\s|\s+[1-5]\s*(?:stars?|\/|out of)|\s+and\s+(?:had|got|ordered|tried|it|we|i)\b|\s+(?:had|got|ordered|it was|it's|was|for (?:dinner|lunch|breakfast|brunch)|last night|today|yesterday|tonight|this (?:morning|afternoon|evening))\b)/i)[0]
  .replace(/^(?:the\s+)/i, m => (/^the\s+[a-z]/i.test(rest) ? m : ''))
  .replace(/["“”]/g, '').trim().slice(0, 80);
}

// The first "had the X" / "got the X" that is a dish, not "had dinner at …".
function dishFromText (t) {
  const re = /\b(?:had|got|ordered|tried|ate)\s+(?:the\s+|a\s+|an\s+|some\s+)?([^,.!?]+?)(?=\s*(?:,|\.|!|\?|$|\s+and\b|\s+it\b|\s+which\b|\s+(?:[1-5])\s*(?:stars?|\/)))/gi;
  for (const m of t.matchAll(re)) {
  const dish = m[1].trim();
  if (dish && !MEAL_WORDS.test(dish) && !/^at\b|\bat\s/i.test(dish) && dish.length <= 60) return dish;
  }
  return '';
}

/* ── Byte Cub taste memory ──────────────────────────────────
   What you tell Byte Cub ("I love Thai", "I hate cilantro",
   "I'm allergic to nuts") is stored on your profile as taste
   notes and follows your account. Rating patterns and Bear
   Swipe tastes are folded in as derived likes/dislikes. The
   merged profile steers the Craving Engine and Decision Mode,
   and the pick says when your taste shaped it. "What Byte Cub
   knows" (chat header, or ask in chat) lists it all: stated
   notes can be removed or cleared; derived ones change when
   your ratings do. */
const TASTE_MAX = 24;
function getTasteNotes () {
  const p = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const t = (p.tasteNotes && typeof p.tasteNotes === 'object') ? p.tasteNotes : {};
  const clean = a => (Array.isArray(a) ? a : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean).slice(0, TASTE_MAX);
  return { likes: clean(t.likes), dislikes: clean(t.dislikes) };
}
function saveTasteNotes (notes) {
  if (typeof loadUserProfile !== 'function' || typeof saveUserProfile !== 'function') return false;
  const base = loadUserProfile() || { name: 'Foodie', avatar: DEFAULT_AVATAR, joinDate: iso() };
  saveUserProfile({ ...base, tasteNotes: notes });
  return true;
}
function addTasteNote (sentiment, rawTerm) {
  const term = String(rawTerm || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (term.length < 2 || !/[\p{L}]/u.test(term)) return false;
  const notes = getTasteNotes();
  const key = term.toLowerCase();
  const mine = sentiment === 'like' ? notes.likes : notes.dislikes;
  const other = sentiment === 'like' ? notes.dislikes : notes.likes;
  const oi = other.findIndex(x => x.toLowerCase() === key);
  if (oi >= 0) other.splice(oi, 1); // changed your mind: it moves lists
  if (!mine.some(x => x.toLowerCase() === key)) mine.push(term);
  return saveTasteNotes(notes);
}
function removeTasteNote (sentiment, term) {
  const notes = getTasteNotes();
  const key = String(term || '').toLowerCase();
  const list = sentiment === 'like' ? notes.likes : notes.dislikes;
  const i = list.findIndex(x => x.toLowerCase() === key);
  if (i < 0) return;
  list.splice(i, 1);
  saveTasteNotes(notes);
}
function clearTasteNotes () { saveTasteNotes({ likes: [], dislikes: [] }); }

function tasteProfile () {
  const stated = getTasteNotes();
  const likes = stated.likes.map(term => ({ term, source: 'you told me' }));
  const dislikes = stated.dislikes.map(term => ({ term, source: 'you told me' }));
  const seenL = new Set(likes.map(x => x.term.toLowerCase()));
  const seenD = new Set(dislikes.map(x => x.term.toLowerCase()));
  const byCuisine = {};
  (state.restaurants || []).filter(r => r.status === 'visited' && (r.myRating || 0) > 0 && r.cuisine).forEach(r => {
  const c = String(r.cuisine).trim();
  if (c) (byCuisine[c] = byCuisine[c] || []).push(r.myRating);
  });
  Object.entries(byCuisine).forEach(([c, rs]) => {
  const avg = rs.reduce((a, b) => a + b, 0) / rs.length;
  const key = c.toLowerCase();
  if (avg >= 4 && !seenL.has(key) && !seenD.has(key)) { likes.push({ term: c, source: 'your ratings' }); seenL.add(key); }
  if (avg <= 2 && !seenD.has(key) && !seenL.has(key)) { dislikes.push({ term: c, source: 'your ratings' }); seenD.add(key); }
  });
  try {
  const swipe = JSON.parse(localStorage.getItem('ftb_bear_swipe_v2') || '{}');
  Object.entries(swipe.tastes || {}).forEach(([c, s]) => {
    const key = String(c).toLowerCase();
    if (s >= 2 && !seenL.has(key) && !seenD.has(key)) { likes.push({ term: String(c), source: 'Bear Swipe' }); seenL.add(key); }
    if (s <= -2 && !seenD.has(key) && !seenL.has(key)) { dislikes.push({ term: String(c), source: 'Bear Swipe' }); seenD.add(key); }
  });
  } catch { /* private mode */ }
  return { likes, dislikes };
}
window.tasteProfile = tasteProfile;

// Does this place hit a taste note? Returns { delta: -1|0|1, term }.
function tasteMatchFor (r) {
  const core = t => String(t || '').toLowerCase().replace(/\s*\((?:allergy)\)\s*$/i, '').replace(/\s+(food|cuisine)$/i, '').trim();
  const hay = [r.cuisine, r.name, ...(r.tags || [])].join(' ').toLowerCase();
  const hit = term => { const c = core(term); return c.length >= 3 && hay.includes(c); };
  const prof = tasteProfile();
  const like = prof.likes.find(x => hit(x.term));
  if (like) return { delta: 1, term: like.term };
  const dislike = prof.dislikes.find(x => hit(x.term));
  if (dislike) return { delta: -1, term: dislike.term };
  return { delta: 0, term: '' };
}

function parseTasteStatement (text) {
  const t = String(text || '').trim();
  const clean = raw => raw.replace(/\s*(?:[.!?]+)?\s*(?:please)?\s*$/i, '')
  .replace(/^(?:the|some)\s+/i, '')
  .split(/\s+(?:but|because)\b/i)[0]
  .replace(/\s+/g, ' ').trim().slice(0, 40);
  let m = t.match(/\bi(?:'m| am) allergic to\s+(.+)/i);
  if (m) { const term = clean(m[1]); if (term.length >= 2) return { sentiment: 'dislike', term: `${term} (allergy)` }; }
  m = t.match(/\bi (?:really )?(?:hate|dislike|can't stand|cannot stand|don't like|dont like|do not like)\s+(.+)/i);
  if (m && !/[?]/.test(t)) { const term = clean(m[1]); if (term.length >= 2) return { sentiment: 'dislike', term }; }
  m = t.match(/\bi (?:really )?(?:love|like|adore|enjoy)\s+(.+)/i);
  if (m && !/[?]/.test(t)) { const term = clean(m[1]); if (term.length >= 2 && !/^(it|that|this|you)\b/i.test(term)) return { sentiment: 'like', term }; }
  m = t.match(/\bi(?:'m| am) (vegetarian|vegan|gluten[- ]free|dairy[- ]free|halal|kosher)\b/i);
  if (m) return { sentiment: 'like', term: `${m[1].toLowerCase().replace(/-/g, ' ')} food` };
  return null;
}

function openTasteKnows () {
  renderTasteKnows();
  document.getElementById('taste-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeTasteKnows () {
  document.getElementById('taste-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}
function renderTasteKnows () {
  const likesEl = document.getElementById('taste-likes');
  const disEl = document.getElementById('taste-dislikes');
  if (!likesEl || !disEl) return;
  const prof = tasteProfile();
  const statedKeys = { likes: new Set(getTasteNotes().likes.map(x => x.toLowerCase())), dislikes: new Set(getTasteNotes().dislikes.map(x => x.toLowerCase())) };
  const row = (x, sentiment) => {
  const stated = (sentiment === 'like' ? statedKeys.likes : statedKeys.dislikes).has(x.term.toLowerCase());
  return `<div class="taste-row"><span class="taste-term">${escHtml(x.term)}</span>
    <span class="taste-source">${escHtml(x.source)}</span>
    ${stated ? `<button type="button" class="taste-remove" data-taste-remove="${sentiment}:${escHtml(x.term)}" aria-label="Remove ${escHtml(x.term)}">✕</button>` : ''}</div>`;
  };
  likesEl.innerHTML = prof.likes.length ? prof.likes.map(x => row(x, 'like')).join('') : '<div class="taste-none">Nothing yet. Tell Byte Cub "I love Thai" and it lands here.</div>';
  disEl.innerHTML = prof.dislikes.length ? prof.dislikes.map(x => row(x, 'dislike')).join('') : '<div class="taste-none">Nothing yet. Tell Byte Cub "I hate cilantro" and it lands here.</div>';
}

function parseCubCommand (text) {
  const t = text.trim();
  const low = t.toLowerCase();
  if (/\b(?:eating|food|bear)\s+(?:contests?|competitions?|challenges?)\b/.test(low)) return { kind: 'contests' };
  if (/\b(show|open|see|view|go to|pull up)\b.*\b(want[- ]to[- ]try|wish ?list|to[- ]try)\b/.test(low)) return { kind: 'list', view: 'want-to-try' };
  if (/\b(show|open|see|view|pull up)\b.*\b(been there|visited|places i('ve| have) (been|eaten)|where i('ve| have) (been|eaten))\b/.test(low)) return { kind: 'list', view: 'visited' };
  if (/\b(show|open|see)\b.*\bmy lists?\b/.test(low)) return { kind: 'list', view: 'lists' };
  const noteMatch = t.match(/\b(?:and\s+)?(?:note|remember)(?:\s+that)?\s+(.+)$/i);
  const note = noteMatch ? noteMatch[1].trim() : '';
  const request = noteMatch ? t.slice(0, noteMatch.index).replace(/[,\s]+$/, '') : t;
  let m = request.match(/\b(?:add|save|put|move|mark)\s+(.+?)\s+(?:to|on|in|as)\s+(?:my\s+)?(?:visited|visitied|been[- ]there)(?:\s+list)?[.!]?\s*$/i);
  if (m) {
    const name = placeFromText(m[1]).replace(/^the\s+/i, '');
    if (name.length >= 2) return { kind: 'log', name, dish: dishFromText(request), stars: starsFromText(request), note };
  }
  m = request.match(/\b(?:went to|ate at|eaten at|been to|visited|tried|stopped at|stopped by|had (?:breakfast|brunch|lunch|dinner|drinks|dessert|coffee) at|grabbed (?:breakfast|brunch|lunch|dinner|food|a bite) at)\s+(.+)/i)
  || request.match(/\blog\s+(?:(?:a\s+)?(?:visit|meal)\s+(?:to|at|for)\s+)?(.+)/i);
  if (m) {
  const name = placeFromText(m[1]);
  if (name.length >= 2) return { kind: 'log', name, dish: dishFromText(request), stars: starsFromText(request), note };
  }
  m = request.match(/\b(?:add|save|put)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+)?(?:want[- ]to[- ]try|list|wish ?list|to[- ]try)/i)
  || request.match(/\bi\s+want to try\s+(.+)/i) || request.match(/^(?:can you\s+)?(?:please\s+)?(?:add|save)\s+(.+)/i);
  if (m) {
  const name = placeFromText(m[1]);
  if (name.length >= 2) return { kind: 'want', name, note };
  }
  const food = foodToFind(t);
  if (food) return { kind: 'find', food };
  if (/\b(what|where)\b.*\b(eat|go|dinner|lunch|breakfast|brunch|tonight)\b|\bpick (?:for me|something|a place)\b|\bi'?m hungry\b|\bhelp me (?:decide|choose)\b/.test(low)) return { kind: 'pick' };
  if (/\binvite\b/.test(low)) return { kind: 'invite' };
  if (/\b(dinner vote|group vote|vote)\b/.test(low)) return { kind: 'vote' };
  if (/\bimport\b/.test(low)) return { kind: 'import' };
  if (/\bwhat do you know\b|\bmy taste\b|\bwhat have you (?:learned|remembered)\b|\bwhat do you remember about me\b/.test(low)) return { kind: 'taste-show' };
  if (/\b(?:forget|clear|reset|erase)\b[^.]*\btaste\b|\bforget what you know\b/.test(low)) return { kind: 'taste-clear' };
  const tasteNote = parseTasteStatement(text);
  if (tasteNote) return { kind: 'taste-note', ...tasteNote };
  return null;
}

// "places to get subs near me", "where can I get pho", "find me tacos nearby"
// → "subs" / "pho" / "tacos". '' when it isn't a search for real places.
const NEAR_WORDS = /\b(?:near(?:by| me| here)|around (?:me|here)|close (?:by|to me)|in (?:the|my) area|in town)\b/i;
function foodToFind (t) {
  const low = t.toLowerCase().replace(/[?.!]+$/, '');
  const asks = NEAR_WORDS.test(low)
  || /\bwhere (?:can|could|should|do) (?:i|we) (?:get|find|grab|buy)\b/.test(low)
  || /\b(?:find|search for|look for|looking for|show me|recommend|suggest)\b.*\b(?:places?|spots?|restaurants?|shops?)\b/.test(low)
  || /\bfind me\b/.test(low);
  if (!asks) return '';
  const food = low
  .replace(NEAR_WORDS, ' ')
  .replace(/\b(?:can|could|would) you\b|\bplease\b|\b(?:i|we) (?:want|need|feel like|am craving|'?m craving)\b|\bi'?m (?:looking|craving)\b/g, ' ')
  .replace(/\bwhere (?:can|could|should|do) (?:i|we) (?:get|find|grab|buy)\b/g, ' ')
  .replace(/\b(?:show|find|search|look(?:ing)?|recommend|suggest|give|tell)(?: me| us)?(?: for)?\b/g, ' ')
  .replace(/\b(?:is|are) there\b|\bwhat(?:'?s| is)\b|\bwhats\b|\b(?:anything|something|to eat|eat)\b/g, ' ')
  .replace(/\b(?:some|any|good|great|best|the|a|an|me|us|of|my|nice|cheap|local)\b/g, ' ')
  .replace(/\b(?:places?|spots?|restaurants?|shops?|options?|joints?)\b(?:\s+(?:to|for|that|which|with|where))?(?:\s+(?:get|eat|grab|have|serve|serves|sell|sells|has|find))?/g, ' ')
  .replace(/\b(?:to|for)\s+(?:get|eat|grab|have)\b/g, ' ')
  .replace(/[^\p{L}\p{N}&' -]/gu, ' ')
  .replace(/\s+/g, ' ').trim()
  .replace(/^(?:for|to|get|eat)\s+/, '').trim();
  if (/\b(?:my|saved|list|been there|want to try)\b/.test(food)) return '';
  return food.length >= 2 && food !== 'food' ? food.slice(0, 60) : 'restaurants';
}

// Real places near you for a food ("subs"), whether or not you've saved any.
async function cubFindNearby (food) {
  showTyping();
  const here = await ensureLocationForDiscovery() && Number.isFinite(state.userLat);
  if (!here) {
    hideTyping();
    cubSay("I couldn't get your location just now. Make sure location is allowed for Feed The Bear, then tap below.",
      [{ label: '📍 Try again', primary: true, run: () => cubFindNearby(food) }]);
    return;
  }
  const found = await searchRealPlaces(food.length < 3 ? `${food} restaurant` : food);
  hideTyping();
  const places = found
    .map(p => ({ ...p, m: Number.isFinite(p.lat) ? haversine(state.userLat, state.userLng, p.lat, p.lng) : null }))
    .filter(p => p.m == null || p.m < 40000)
    .sort((a, b) => (a.m ?? Infinity) - (b.m ?? Infinity));
  trackProductEvent('cub_find_nearby', { results: places.length });
  if (!places.length) {
    cubSay(`I couldn't find ${food} near you. Try another word, like "sandwiches" or "pizza".`);
    return;
  }
  const lines = places.map((p, i) => {
  const bits = [p.m != null ? fmtDist(p.m) : '', p.rating ? `★ ${p.rating.toFixed(1)}` : '', p.address.split(',')[0]].filter(Boolean);
  return `${i + 1}. **${p.name}**${bits.length ? `: ${bits.join(' · ')}` : ''}`;
  });
  cubSay(`Closest spots for ${food} near you:\n${lines.join('\n')}\n\nTap one to save it to Want to Try.`,
    places.slice(0, 4).map((p, i) => ({ label: `🔖 ${p.name}`, primary: i === 0, run: () => {
      const r = savedSpotNamed(p.name, p);
      if (r) { cubSay(`**${r.name}** is already saved.`, [{ label: 'Open it', primary: true, run: () => { closeChat(); openDetailModal(r.id); } }]); return; }
      const spot = createSpotFrom({ found: p, status: 'want-to-try' });
      if (spot) { saveData(); renderAll(); cubAddWant(spot); }
    } })));
}

function savedSpotNamed (name, place = null) {
  const key = normalizeName(name);
  const matches = state.restaurants.filter(r => normalizeName(r.name) === key);
  if (place?.placeId) {
    const exact = matches.find(r => r.placeId === place.placeId);
    if (exact) return exact;
  }
  if (place?.address) return matches.find(r => normalizeName(r.address) === normalizeName(place.address)) || null;
  return matches.length === 1 ? matches[0] : null;
}

// Creates a spot from a real place (or just a name). Respects the Cub limit.
function createSpotFrom ({ found = null, name = '', status = 'want-to-try' }) {
  const atLimit = typeof isPremium === 'function' && !isPremium() && state.restaurants.length >= FREE_RESTAURANT_LIMIT;
  const today = iso();
  const kind = String(found?.kind || '').replace(/\s*(restaurant|food|place)$/i, '').replace(/^(restaurant|food)$/i, '');
  const r = {
  id: uid(), name: String(found?.name || name).slice(0, 80), cuisine: kind.slice(0, 40), priceRange: found?.priceLevel || 0,
  address: found?.address || '', lat: Number.isFinite(found?.lat) ? found.lat : null, lng: Number.isFinite(found?.lng) ? found.lng : null,
  placeId: found?.placeId || '', website: '', photo: '', googleRating: found?.rating || 0, googleReviews: found?.reviews || 0, myRating: 0, notes: '', tags: [],
  collectionId: null, priority: '', status, dateAdded: today, dateVisited: status === 'visited' ? today : null,
  updatedAt: Date.now(), visits: [], links: [],
  };
  // Over the free limit: it waits and is saved the moment they go Grizzly.
  if (atLimit) { holdSpotForGrizzly(r); return null; }
  state.restaurants.unshift(r);
  return r;
}

function cubSaveNote (r, note = '') {
  if (!note) return;
  r.notes = [r.notes, note].filter(Boolean).join('\n');
}

function cubLogVisit (r, { dish = '', stars = 0, note = '' } = {}) {
  if (!Array.isArray(r.visits)) r.visits = [];
  r.visits.push({ date: iso(), note, rating: stars, dish, photo: '' });
  cubSaveNote(r, note);
  r.status = 'visited';
  r.dateVisited = r.dateVisited || iso();
  if (stars) r.myRating = stars;
  r.updatedAt = Date.now();
  if (dish) upsertDish(r, { name: dish, verdict: stars >= 4 ? 'again' : stars && stars <= 2 ? 'skip' : 'ok', rating: stars || undefined });
  saveData();
  renderAll();
  trackProductEvent('cub_logged_visit', { hasDish: !!dish, stars });
  const bits = [stars ? '★'.repeat(stars) : '', dish ? `the ${dish}` : ''].filter(Boolean).join(' and ');
  cubSay(`Done! **${r.name}**${r.address ? ` (${r.address})` : ''} is on your Been There list${bits ? ` with ${bits}` : ''}.${note ? `\nSaved note: ${note}` : ''} 🐻`, [
  { label: '📸 Add photos', primary: true, run: () => { closeChat(); openDetailModal(r.id); } },
  ...(stars ? [] : [{ label: '⭐ Rate it', run: () => cubAskStars(r) }]),
  { label: 'See Been There', run: () => { closeChat(); setView('visited'); } },
  ]);
  if (typeof celebrateMilestones === 'function') celebrateMilestones();
}

function cubAskStars (r) {
  cubSay(`How many stars for ${r.name}?`, [1, 2, 3, 4, 5].map(n => ({
  label: '★'.repeat(n), run: () => {
    r.myRating = n;
    const v = (r.visits || []).at(-1);
    if (v) v.rating = n;
    r.updatedAt = Date.now();
    saveData(); renderAll();
    cubSay(`Got it: ${'★'.repeat(n)} for ${r.name}.`);
  },
  })));
}

function cubAddWant (r) {
  trackProductEvent('cub_added_want', {});
  cubSay(`Saved **${r.name}** to your Want to Try list${r.address ? ` (${r.address})` : ''}. 🔖`, [
  { label: 'See Want to Try', primary: true, run: () => { closeChat(); setView('want-to-try'); } },
  { label: 'Open it', run: () => { closeChat(); openDetailModal(r.id); } },
  ]);
}

// Finds the place you mean: one of yours, or real ones to choose from.
async function cubResolve (name, onPick) {
  const generation = _dataGeneration;
  const choose = onPick;
  onPick = value => { if (generation === _dataGeneration && !window._ftbAccountSwitching) choose(value); };
  const query = name.replace(/^the\s+/i, '').trim();
  // "The Daily Grind in Halifax": the city is where the place is, not part
  // of its name. The bare name is what gets looked up and saved - the full
  // string used to ride along and the place was never found. A branch
  // phrasing ("Subway on Waddell") is different: the street picks WHICH
  // spot, so it stays strict and keeps its full name when unverified.
  const branch = query.match(/^(.+?)\s+(on|at|in|near)\s+(.+)$/i);
  const placeName = branch ? branch[1].trim() : query;
  const cityStyle = !!branch && /^(in|near)$/i.test(branch[2]);
  const displayName = cityStyle ? placeName : query;
  const key = normalizeName(placeName);
  // The city as said ("Halifax, Nova Scotia") rarely matches the map's
  // address word for word ("Halifax, NS"), so match on its first part.
  const locationKey = branch ? normalizeName(branch[3].split(',')[0]) : '';
  const matchesBranch = p => !locationKey || normalizeName(`${p.name} ${p.address || ''}`).includes(locationKey);
  const saved = state.restaurants.filter(r => normalizeName(r.name) === key && matchesBranch(r));
  if (saved.length === 1) { onPick({ r: saved[0] }); return; }
  if (saved.length > 1) {
    cubSay('You have more than one saved location. Which one?', saved.map(r => ({
      label: `${r.name}${r.address ? ` · ${r.address}` : ' · address not saved'}`,
      run: () => onPick({ r }),
    })));
    return;
  }
  showTyping();
  const nameMatch = p => normalizeName(p.name).includes(key);
  // The full phrasing first, as before; then the bare name, the same
  // lookup the Add form runs, before giving up. For a city phrasing only,
  // a bare-name match is then offered even when its address doesn't echo
  // the city back - the cub always asks before saving, so it's a
  // question to answer, never a silent substitution. A branch phrasing
  // never substitutes another location.
  let found = (await searchRealPlaces(query)).filter(p => nameMatch(p) && matchesBranch(p));
  let bare = null;
  if (!found.length && branch) {
    bare = await searchRealPlaces(placeName);
    found = bare.filter(p => nameMatch(p) && matchesBranch(p));
    if (!found.length && cityStyle) found = bare.filter(nameMatch);
  }
  if (generation !== _dataGeneration) return;
  hideTyping();
  if (!found.length) {
  cubSay(`I couldn't verify "${displayName}" on the map. I won't substitute another location. Want me to save it with just the name?`, [
    { label: `Yes, use "${displayName}"`, primary: true, run: () => onPick({ name: displayName }) },
  ]);
  return;
  }
  if (found.length === 1) {
  const f = found[0];
  cubSay(`Is it **${f.name}**${f.address ? `, ${f.address}` : ''}?`, [
    { label: 'Yes', primary: true, run: () => {
      const r = savedSpotNamed(f.name, f);
      onPick(r ? { r } : { found: f });
    } },
    { label: `No, just "${displayName}"`, run: () => onPick({ name: displayName }) },
  ]);
  return;
  }
  cubChoose(found, displayName, onPick);
}

function cubChoose (found, name, onPick) {
  cubSay('Which one?', [
  ...found.slice(0, 4).map(f => ({ label: `${f.name}${f.address ? ` · ${f.address}` : ''}`, run: () => {
    const r = savedSpotNamed(f.name, f);
    onPick(r ? { r } : { found: f });
  } })),
  { label: `Just "${name}"`, run: () => onPick({ name }) },
  ]);
}

async function handleCubCommand (cmd) {
  if (cmd.kind === 'contests') {
    cubSay('Open Bear Challenges on Home, or its shortcut in Play / Discover. You can browse restaurant challenges, upcoming competitions, source links and your saved events, or filter by state and city.', [
      { label: 'Open eating competitions', primary: true, run: () => { closeChat(); openFoodEvents(); } },
    ]);
    return;
  }
  if (cmd.kind === 'list') {
  cubSay(cmd.view === 'visited' ? 'Here are the places you have been.' : cmd.view === 'want-to-try' ? 'Here is your Want to Try list.' : 'Here are your lists.');
  setTimeout(() => { closeChat(); setView(cmd.view); }, 500);
  return;
  }
  if (cmd.kind === 'log') {
  await cubResolve(cmd.name, ({ r, found, name }) => {
    const spot = r || createSpotFrom({ found, name, status: 'visited' });
    if (spot) cubLogVisit(spot, cmd);
  });
  return;
  }
  if (cmd.kind === 'want') {
  await cubResolve(cmd.name, ({ r, found, name }) => {
    if (r) {
      if (cmd.note) { cubSaveNote(r, cmd.note); r.updatedAt = Date.now(); saveData(); renderAll(); }
      cubSay((r.status === 'visited' ? `You've already been to **${r.name}**! It's on your Been There list.` : `**${r.name}** is already on your Want to Try list.`) + (cmd.note ? `\nSaved note: ${cmd.note}` : ''), [
        { label: 'Open it', primary: true, run: () => { closeChat(); openDetailModal(r.id); } },
      ]);
      return;
    }
    const spot = createSpotFrom({ found, name, status: 'want-to-try' });
    if (spot) { cubSaveNote(spot, cmd.note); saveData(); renderAll(); cubAddWant(spot); }
  });
  return;
  }
  if (cmd.kind === 'pick') {
  const saved = _decisionModeState;
  _decisionModeState = { mood: mealtimeOf() === 'dinner' ? 'comfort' : 'quick', budget: 0, miles: 10, party: 2, with: [] };
  let top = [];
  try { top = buildDecisionModeShortlist().filter(x => nearEnoughToSuggest(x.r)); } finally { _decisionModeState = saved; }
  if (!top.length) {
    cubSay('Save a few places first and I can pick for you. Want to add one?', [{ label: '＋ Add a place', primary: true, run: () => { closeChat(); openAddPlace(); } }]);
    return;
  }
  cubSay(`My picks for ${MEALTIME_LABEL[mealtimeOf()]}:\n${top.map((x, i) => `${i + 1}. **${x.r.name}**: ${x.reasons.filter(r => !/fast decision pick|balanced overall/.test(r)).slice(0, 2).join(', ') || x.r.cuisine || 'a good fit'}`).join('\n')}`,
    [...top.map((x, i) => ({ label: x.r.name, primary: i === 0, run: () => { closeChat(); openDetailModal(x.r.id); } })),
      { label: 'Put them to a vote', run: () => { closeChat(); openDinnerRooms(top.map(x => x.r.id)); } }]);
  return;
  }
  if (cmd.kind === 'find') { await cubFindNearby(cmd.food); return; }
  if (cmd.kind === 'invite') { cubSay('Sending an invite. They will see your picks and can follow you.'); inviteFriend(); return; }
  if (cmd.kind === 'vote') { closeChat(); openDinnerRooms(); return; }
  if (cmd.kind === 'import') { closeChat(); showImportBookmarks(); }
  if (cmd.kind === 'taste-note') {
  if (!addTasteNote(cmd.sentiment, cmd.term)) { cubSay('I could not save that just now - your ratings still teach me in the meantime.'); return; }
  cubSay(cmd.sentiment === 'like'
    ? `Noted: you love **${cmd.term}**. I will lean toward it in my picks, and I will say when I do.`
    : `Noted: no **${cmd.term}**. I will steer my picks away from it.`,
    [{ label: '🧠 What Byte Cub knows', run: () => openTasteKnows() }]);
  return;
  }
  if (cmd.kind === 'taste-show') { openTasteKnows(); cubSay('Here is everything I have learned about your taste. Remove anything that is off, or clear your notes.'); return; }
  if (cmd.kind === 'taste-clear') {
  clearTasteNotes();
  cubSay('Done - your taste notes are cleared. Your ratings and Bear Swipe still teach me, and you can tell me new ones any time.');
  }
}

/* Byte Cub asked you something ("What did you order at Bacanora?"), so the
   next thing you type is the answer, not a new request. */
let _cubAwaiting = null; // { kind: 'dish', rid, want }

function askDishInChat (rid) {
  const r = state.restaurants.find(x => x.id === rid);
  if (!r) return;
  const want = r.status !== 'visited';
  openChat();
  _cubAwaiting = { kind: 'dish', rid, want };
  cubSay(want
    ? `Heard what to order at ${r.name}? Type the dish and I'll put it on your Crave List.`
    : `What did you order at ${r.name}? Type the dish (or a few, with commas) and I'll remember it.`, [
    { label: 'Not sure', run: () => { _cubAwaiting = null; skipCubAsk(rid); cubSay('No problem! Ask me anything else.'); } },
  ]);
}
window.askDishInChat = askDishInChat;

// "Not sure": don't ask about that place again (cub.js pickTip reads this).
function skipCubAsk (rid) {
  try {
    const list = JSON.parse(localStorage.getItem('ftb_cub_ask_skip_v1') || '[]');
    localStorage.setItem('ftb_cub_ask_skip_v1', JSON.stringify([...new Set([...(Array.isArray(list) ? list : []), rid])].slice(-200)));
  } catch { /* private mode */ }
}

function answerCubQuestion (text) {
  const ask = _cubAwaiting;
  _cubAwaiting = null;
  const r = state.restaurants.find(x => x.id === ask.rid);
  if (!r) return false;
  if (/^(no|nope|nah|not sure|idk|i don'?t (know|remember)|nothing|skip|never ?mind|cancel)\b/i.test(text)) {
    skipCubAsk(r.id);
    cubSay('No problem! Ask me anything else.');
    return true;
  }
  const dishes = text.replace(/^(i (had|ordered|got|tried)|we (had|got)|the|they have|heard( about)?|try)\s+/i, '')
    .split(/\s*(?:,|\band\b|&|\+)\s*/i).map(s => s.replace(/[.!]+$/, '').replace(/^(a|an|the|some)\s+/i, '').trim()).filter(s => s && s.length <= 60).slice(0, 5);
  if (!dishes.length) return false;
  dishes.forEach(name => upsertDish(r, { name, verdict: ask.want ? 'want' : 'ok' }));
  r.updatedAt = Date.now();
  saveData();
  renderAll();
  trackProductEvent('cub_dish_answered', { count: dishes.length, want: ask.want });
  const list = dishes.join(', ');
  if (ask.want) {
    cubSay(`Saved! ${list} ${dishes.length === 1 ? 'is' : 'are'} on your Crave List for ${r.name}.`, [
      { label: `Open ${r.name}`, primary: true, run: () => { closeChat(); openDetailModal(r.id); } },
    ]);
    return true;
  }
  const verdictButtons = dish => ['again', 'ok', 'skip'].map(v => ({
    label: DISH_VERDICT_LABEL[v], primary: v === 'again',
    run: () => { upsertDish(r, { name: dish, verdict: v }); r.updatedAt = Date.now(); saveData(); renderAll(); cubSay(v === 'again' ? 'Noted. A keeper!' : v === 'skip' ? "Noted. I'll steer you away from it." : 'Noted.'); },
  }));
  cubSay(`Got it: ${list} at ${r.name}. ${dishes.length === 1 ? 'Would you order it again?' : 'Saved them all.'}`,
    dishes.length === 1 ? verdictButtons(dishes[0]) : [{ label: `Open ${r.name}`, run: () => { closeChat(); openDetailModal(r.id); } }]);
  return true;
}

async function sendChat (message) {
  if (window._ftbAccountSwitching) return;
  const generation = _dataGeneration;
  const input = document.getElementById('chat-input');
  const text = (typeof message === 'string' ? message : input.value).trim();
  if (!text) return;
  input.value = '';
  addChatMsg(text, 'user');
  _cubChatHistory.push({ role: 'user', text });
  CubChats.record('u', text);

  // An answer to Byte Cub's question, unless it's clearly a new question or request.
  if (_cubAwaiting) {
    if (/\?\s*$/.test(text) || parseCubCommand(text)) _cubAwaiting = null;
    else if (answerCubQuestion(text)) return;
  }

  const cmd = parseCubCommand(text);
  if (cmd) { trackProductEvent('cub_command', { kind: cmd.kind }); await handleCubCommand(cmd); return; }

  // A place you saved, by name: open it.
  const named = savedSpotNamed(text);
  if (named) {
  cubSay(restaurantDetailResponse(named), [{ label: `Open ${named.name}`, primary: true, run: () => { closeChat(); openDetailModal(named.id); } }]);
  return;
  }

  showTyping();
  if (window.AI?.hasAccess?.()) {
    try {
      const area = await userAreaName();
      if (generation !== _dataGeneration) return;
      const reply = await AI.chat(text, _cubChatHistory.slice(-12), state.restaurants, area);
      if (generation !== _dataGeneration) return;
      hideTyping();
      // He asks the app to search real places near you rather than asking where you are.
      const find = String(reply).match(/\[\[\s*FIND:\s*([^\]]{2,60})\]\]/i);
      if (find) { await cubFindNearby(find[1].trim().toLowerCase()); return; }
      if (!String(reply).trim()) throw new Error('Byte Cub returned an empty answer.');
      cubSay(reply);
      return;
    } catch (err) {
      if (generation !== _dataGeneration) return;
      console.warn('[FTB] Byte Cub chat failed:', err);
      hideTyping();
      cubSay("I couldn't reach the AI just now. Here's what I can tell from your saved list:\n\n" + chatResponse(text));
      return;
    }
  }
  setTimeout(() => { if (generation === _dataGeneration) { hideTyping(); cubSay(chatResponse(text)); } }, 350);
}

function openChat () {
  document.getElementById('chat-panel').classList.remove('hidden');
  document.getElementById('ui-overlay').classList.remove('hidden');
  document.body.classList.add('chat-open');
  document.getElementById('chat-input').focus();

  // Your last conversation is still here; otherwise a fresh hello.
  const messages = document.getElementById('chat-messages');
  if (!messages.children.length && !CubChats.restore()) {
  addChatMsg(randomFrom(GREETINGS), 'bot');
  renderQuickReplies();
  }
}

/* ── Byte Cub chat history ──────────────────────────────────────
   Every chat is kept: on this phone (the newest 10 in full) and, signed in,
   on your account (api/chats.js, the newest 30), so "Past chats" can pick
   any of them up again on any device and Byte Cub remembers what was said. */
const CubChats = (() => {
  const KEY = 'ftb_cub_chats_v1';
  const LOCAL_FULL = 10, KEEP = 30, MAX_MSGS = 80, MAX_TEXT = 1500;
  let saveTimer = null;

  function load () {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { d = null; }
    if (!d || typeof d !== 'object' || !d.chats || typeof d.chats !== 'object') d = { uid: '', current: '', chats: {} };
    // Chats from a different account on this phone aren't yours.
    if (d.uid && window._ftbUid && d.uid !== window._ftbUid) d = { uid: window._ftbUid, current: '', chats: {} };
    return d;
  }
  function store (d) {
    d.uid = window._ftbUid || d.uid || '';
    const list = Object.values(d.chats).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, KEEP);
    d.chats = {};
    list.forEach((c, i) => { d.chats[c.id] = i < LOCAL_FULL || c.id === d.current ? c : { ...c, messages: null }; });
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage full: the account copy still has it */ }
  }
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join('') + Date.now().toString(36);
  const titleOf = c => (c.messages || []).find(m => m.r === 'u')?.t.slice(0, 60) || 'Chat with Byte Cub';

  async function api (method, { query = '', body = null } = {}) {
    if (!window._ftbUid) return null;
    const headers = { 'Content-Type': 'application/json', ...(typeof ftbApiHeaders === 'function' ? await ftbApiHeaders() : {}) };
    const resp = await fetch(`/api/chats${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return resp.ok ? resp.json().catch(() => ({})) : null;
  }

  function record (r, t) {
    const text = String(t ?? '').trim().slice(0, MAX_TEXT);
    if (!text) return;
    const d = load();
    let c = d.current && d.chats[d.current];
    if (!c || !Array.isArray(c.messages)) { c = { id: newId(), title: '', updatedAt: 0, messages: [] }; d.current = c.id; }
    c.messages = [...c.messages, { r, t: text, at: Date.now() }].slice(-MAX_MSGS);
    c.updatedAt = Date.now();
    c.title = titleOf(c);
    c.count = c.messages.length;
    d.chats[c.id] = c;
    store(d);
    // A chat with only Byte Cub talking isn't worth keeping on the account yet.
    if (c.messages.some(m => m.r === 'u')) {
      clearTimeout(saveTimer);
      const generation = _dataGeneration;
      saveTimer = setTimeout(() => {
        if (generation !== _dataGeneration) return;
        api('POST', { body: { id: c.id, title: c.title, messages: c.messages } })
          .catch(err => console.warn('[FTB] Chat backup failed:', err));
      }, 1500);
    }
  }

  function show (c) {
    const box = document.getElementById('chat-messages');
    box.innerHTML = '';
    document.getElementById('chat-suggestions').innerHTML = '';
    _cubChatHistory = [];
    _cubAwaiting = null;
    (c.messages || []).forEach(m => {
      addChatMsg(m.t, m.r === 'u' ? 'user' : 'bot');
      _cubChatHistory.push({ role: m.r === 'u' ? 'user' : 'assistant', text: m.t });
    });
  }

  // Opening the chat: your last conversation, if there is one.
  function restore () {
    const d = load();
    const c = d.current && d.chats[d.current];
    if (!c || !Array.isArray(c.messages) || !c.messages.some(m => m.r === 'u')) return false;
    show(c);
    return true;
  }

  function startNew () {
    const d = load();
    d.current = '';
    store(d);
    closeHistory();
    document.getElementById('chat-messages').innerHTML = '';
    _cubChatHistory = [];
    _cubAwaiting = null;
    addChatMsg(randomFrom(GREETINGS), 'bot');
    renderQuickReplies();
    document.getElementById('chat-input')?.focus();
  }

  function when (ms) {
    const d = new Date(ms);
    const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
    if (days <= 0) return `Today, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    if (days === 1) return 'Yesterday';
    if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function drawList (note = '') {
    const d = load();
    const el = document.getElementById('chat-history-list');
    const list = Object.values(d.chats).filter(c => (c.count || c.messages?.length)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    el.innerHTML = list.length
      ? list.map(c => `<div class="chat-history-row${c.id === d.current ? ' current' : ''}">
          <button type="button" class="chat-history-open" data-id="${escHtml(c.id)}">
            <strong>${escHtml(c.title || 'Chat with Byte Cub')}</strong>
            <span>${escHtml(when(c.updatedAt || 0))} · ${c.count || c.messages?.length || 0} messages${c.id === d.current ? ' · open now' : ''}</span>
          </button>
          <button type="button" class="icon-btn chat-history-del" data-id="${escHtml(c.id)}" aria-label="Delete this chat">✕</button>
        </div>`).join('')
      : `<div class="chat-history-empty">${note || 'No past chats yet. Tell Byte Cub where you ate, or ask him anything, and the chat is kept here.'}</div>`;
  }

  async function showHistory () {
    const generation = _dataGeneration;
    document.getElementById('chat-history').classList.remove('hidden');
    document.getElementById('chat-panel').classList.add('history-open');
    drawList(window._ftbUid ? 'Looking for your chats…' : '');
    try {
      const data = await api('GET');
      if (generation !== _dataGeneration) return;
      if (Array.isArray(data?.chats)) {
        const d = load();
        data.chats.forEach(s => {
          if (!/^[a-z0-9]{8,32}$/.test(s.id || '')) return;
          const mine = d.chats[s.id];
          if (!mine || (s.updatedAt || 0) > (mine.updatedAt || 0)) d.chats[s.id] = { id: s.id, title: String(s.title || ''), updatedAt: Number(s.updatedAt) || 0, count: Number(s.count) || 0, messages: null };
        });
        store(d);
      }
    } catch { /* show what this phone has */ }
    if (!document.getElementById('chat-history').classList.contains('hidden')) drawList();
  }
  function closeHistory () {
    document.getElementById('chat-history')?.classList.add('hidden');
    document.getElementById('chat-panel')?.classList.remove('history-open');
  }

  async function openById (id) {
    const generation = _dataGeneration;
    const d = load();
    let c = d.chats[id];
    if (!c) return;
    if (!Array.isArray(c.messages)) {
      const data = await api('GET', { query: `?id=${encodeURIComponent(id)}` }).catch(() => null);
      if (generation !== _dataGeneration) return;
      if (!data?.chat) { showToast("Couldn't open that chat", 'Check your connection and try again.', 'error'); return; }
      c = { ...c, ...data.chat, count: data.chat.messages.length };
    }
    const fresh = load();
    fresh.chats[id] = c;
    fresh.current = id;
    store(fresh);
    closeHistory();
    show(c);
    cubSayQuiet('Picking up where we left off. What else?');
    document.getElementById('chat-input')?.focus();
  }
  // A note from Byte Cub that isn't saved into the chat itself.
  function cubSayQuiet (text) { addChatMsg(text, 'bot'); }

  function remove (id) {
    const d = load();
    delete d.chats[id];
    const wasCurrent = d.current === id;
    if (wasCurrent) d.current = '';
    store(d);
    api('POST', { body: { action: 'delete', id } }).catch(() => {});
    drawList();
    if (wasCurrent) document.getElementById('chat-messages').innerHTML = '';
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('chat-history-btn')?.addEventListener('click', () => {
      if (document.getElementById('chat-history').classList.contains('hidden')) showHistory(); else closeHistory();
    });
    document.getElementById('chat-history-back')?.addEventListener('click', () => {
      closeHistory();
      if (!document.getElementById('chat-messages').children.length && !restore()) startNew();
    });
    document.getElementById('chat-new-btn')?.addEventListener('click', startNew);
    document.getElementById('chat-taste-btn')?.addEventListener('click', () => openTasteKnows());
    document.getElementById('taste-close-btn')?.addEventListener('click', closeTasteKnows);
    document.getElementById('taste-overlay')?.addEventListener('click', e => {
    if (e.target === document.getElementById('taste-overlay')) closeTasteKnows();
    });
    document.getElementById('taste-clear-btn')?.addEventListener('click', () => { clearTasteNotes(); renderTasteKnows(); });
    document.getElementById('taste-lists')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-taste-remove]');
    if (!btn) return;
    const [sentiment, ...rest] = btn.dataset.tasteRemove.split(':');
    removeTasteNote(sentiment, rest.join(':'));
    renderTasteKnows();
    });
    document.getElementById('chat-history-list')?.addEventListener('click', e => {
      const del = e.target.closest('.chat-history-del');
      if (del) { remove(del.dataset.id); return; }
      const open = e.target.closest('.chat-history-open');
      if (open) openById(open.dataset.id);
    });
  });

  function resetSession () {
    clearTimeout(saveTimer);
    _cubChatHistory = [];
    _cubAwaiting = null;
    closeHistory();
    document.getElementById('chat-messages')?.replaceChildren();
    document.getElementById('chat-history-list')?.replaceChildren();
    document.getElementById('chat-suggestions')?.replaceChildren();
  }

  return { record, restore, startNew, showHistory, closeHistory, openById, resetSession };
})();
window.CubChats = CubChats;

function closeChat () {
  document.getElementById('chat-panel').classList.add('hidden');
  document.body.classList.remove('chat-open');
  maybeHideOverlay();
}

function renderQuickReplies () {
  const container = document.getElementById('chat-suggestions');
  container.innerHTML = '';
  QUICK_REPLIES.forEach(text => {
  const btn = document.createElement('button');
  btn.className = 'suggestion-chip';
  btn.textContent = text;
  btn.onclick = () => {
    document.getElementById('chat-input').value = text;
    sendChat();
  };
  container.appendChild(btn);
  });
}
