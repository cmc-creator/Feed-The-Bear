/* ════════════════════════════════════════════════════════════
   Feed The Bear - Your Year in Food (ftb-v249)
   A recap card drawn from the year that's actually in the diary:
   visits logged, places tried, the average of your ratings, your
   top-rated place, cave points earned, lists kept. Drawn on a
   canvas in the story-card style and shared the same way (Web
   Share with the image, download as the fallback). No data yet
   means an honest "log your first visit" card state - never
   invented numbers.
   Only window.YearInFood is global.
   ════════════════════════════════════════════════════════════ */

window.YearInFood = (() => {
  'use strict';

  const W = 1080, H = 1350, PAD = 84;
  const FONT = 'Manrope, system-ui, sans-serif';
  const GOLD = '#e7b44a', CREAM = '#fff6e6', DIM = 'rgba(255, 246, 230, .72)';
  const track = (n, d) => { try { window.trackProductEvent?.(n, d); } catch { /* optional */ } };

  const YEAR = 2026;

  function yearStats (year = YEAR) {
    const rests = (typeof state !== 'undefined' && state.restaurants) || [];
    let visits = 0;
    const visitedPlaces = [];
    rests.forEach(r => {
      const vs = Array.isArray(r.visits) ? r.visits : [];
      let mine = vs.filter(v => String(v?.date || '').startsWith(String(year))).length;
      if (!mine && r.dateVisited && String(r.dateVisited).startsWith(String(year))) mine = 1;
      if (mine > 0) { visits += mine; visitedPlaces.push({ r, mine }); }
    });
    const rated = visitedPlaces.filter(x => (x.r.myRating || 0) > 0);
    const avg = rated.length ? rated.reduce((a, x) => a + x.r.myRating, 0) / rated.length : 0;
    const top = [...visitedPlaces].sort((a, b) =>
      (b.r.myRating || 0) - (a.r.myRating || 0) || b.mine - a.mine || String(a.r.name).localeCompare(String(b.r.name)))[0] || null;
    const cuisineCount = {};
    visitedPlaces.forEach(x => { if (x.r.cuisine) cuisineCount[x.r.cuisine] = (cuisineCount[x.r.cuisine] || 0) + x.mine; });
    const topCuisine = Object.entries(cuisineCount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const points = typeof cavePoints === 'function' ? cavePoints().lifetime : 0;
    const lists = ((typeof state !== 'undefined' && state.settings?.collections) || []).length;
    return {
      year, visits, places: visitedPlaces.length, avg, top: top?.r || null, topCuisine,
      points, lists, hasData: visits > 0 || visitedPlaces.length > 0,
    };
  }
  window.yearInFoodStats = yearStats; // tests

  function shareLink () {
    const site = 'https://www.feed-the-bear.com';
    const ask = window.myShareLink ? window.myShareLink().catch(() => site) : Promise.resolve(site);
    return Promise.race([ask, new Promise(r => setTimeout(() => r(site), 2000))]);
  }

  function wrap (ctx, text, width, max) {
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
  }

  async function draw (s) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1c2a20'); bg.addColorStop(1, '#0e1710');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(28, 28, W - 56, H - 56);

    ctx.textAlign = 'center';
    ctx.fillStyle = GOLD;
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText('🐻 FEED THE BEAR', W / 2, 130);
    ctx.fillStyle = CREAM;
    ctx.font = `900 92px ${FONT}`;
    ctx.fillText(`Your Year in Food`, W / 2, 250);
    ctx.fillStyle = GOLD;
    ctx.font = `800 64px ${FONT}`;
    ctx.fillText(String(s.year), W / 2, 330);

    if (!s.hasData) {
      ctx.fillStyle = CREAM;
      ctx.font = `700 52px ${FONT}`;
      wrap(ctx, 'Log your first visit and this card fills up with your year.', W - PAD * 2, 3)
        .forEach((l, i) => ctx.fillText(l, W / 2, 560 + i * 68));
      ctx.fillStyle = DIM;
      ctx.font = `600 36px ${FONT}`;
      ctx.fillText('feed-the-bear.com', W / 2, H - 110);
      return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    }

    const rows = [
      [String(s.visits), s.visits === 1 ? 'visit logged' : 'visits logged'],
      [String(s.places), s.places === 1 ? 'place tried' : 'places tried'],
      [s.avg ? s.avg.toFixed(1) + ' ★' : '-', 'your average rating'],
      [String(s.points), 'cave points earned'],
      [String(s.lists), s.lists === 1 ? 'list kept' : 'lists kept'],
    ];
    let y = 470;
    rows.forEach(([big, small]) => {
      ctx.fillStyle = CREAM;
      ctx.font = `900 84px ${FONT}`;
      ctx.fillText(big, W / 2 - 190, y);
      ctx.fillStyle = DIM;
      ctx.font = `600 40px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(small, W / 2 - 60, y - 6);
      ctx.textAlign = 'center';
      y += 118;
    });

    if (s.top) {
      ctx.fillStyle = GOLD;
      ctx.font = `800 40px ${FONT}`;
      ctx.fillText('TOP RATED BY YOU', W / 2, y + 26);
      ctx.fillStyle = CREAM;
      ctx.font = `900 58px ${FONT}`;
      wrap(ctx, s.top.name, W - PAD * 2, 2).forEach((l, i) => ctx.fillText(l, W / 2, y + 96 + i * 66));
      if (s.top.myRating) {
        ctx.fillStyle = GOLD;
        ctx.font = `700 44px ${FONT}`;
        ctx.fillText('★'.repeat(s.top.myRating) + '☆'.repeat(5 - s.top.myRating), W / 2, y + 96 + 2 * 66 + 8);
      }
    }

    const link = await shareLink();
    ctx.fillStyle = DIM;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(link.replace(/^https?:\/\//, ''), W / 2, H - 96);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  let overlay = null;
  let current = null; // { blob, file, text }

  function buildOverlay () {
    if (overlay) return overlay;
    const el = document.createElement('div');
    el.className = 'modal-overlay hidden year-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="modal-card year-card">
      <div class="modal-header"><h2>Your Year in Food</h2>
      <button type="button" class="icon-btn year-close" aria-label="Close">✕</button></div>
      <div class="year-body"></div>
      <div class="year-actions">
        <button type="button" class="btn-primary year-share">Share</button>
        <button type="button" class="btn-ghost year-save">Save image</button>
      </div></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.querySelector('.year-close').addEventListener('click', close);
    el.querySelector('.year-share').addEventListener('click', shareNow);
    el.querySelector('.year-save').addEventListener('click', saveNow);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.classList.contains('hidden')) close(); });
    overlay = el;
    return el;
  }

  function close () { overlay?.classList.add('hidden'); try { window.maybeHideOverlay?.(); } catch { /* optional */ } }

  async function open () {
    const el = buildOverlay();
    const s = yearStats();
    const body = el.querySelector('.year-body');
    const actions = el.querySelector('.year-actions');
    el.classList.remove('hidden');
    document.body.classList.add('overlay-open');
    track('year_in_food_opened', { hasData: s.hasData });
    if (!s.hasData) {
      current = null;
      actions.style.display = 'none';
      body.innerHTML = '<p class="year-empty">No visits logged yet this year. Log your first visit - tell Byte Cub where you ate - and this card fills up with your year: visits, your top-rated place, cave points and all.</p>';
      return;
    }
    actions.style.display = '';
    body.innerHTML = '<p class="year-empty">Drawing your card…</p>';
    const blob = await draw(s);
    if (!blob) { body.innerHTML = '<p class="year-empty">The card would not draw just now. Try again in a moment.</p>'; return; }
    const url = URL.createObjectURL(blob);
    const file = new File([blob], 'your-year-in-food-2026.png', { type: 'image/png' });
    const text = `My Year in Food ${s.year}: ${s.visits} visits, ${s.places} places tried${s.top ? `, top rated: ${s.top.name}` : ''}. Track yours with Feed The Bear: https://www.feed-the-bear.com`;
    current = { blob, file, text };
    body.innerHTML = '';
    const img = document.createElement('img');
    img.className = 'year-img';
    img.alt = `Your Year in Food ${s.year} recap card`;
    img.src = url;
    body.appendChild(img);
  }

  async function shareNow () {
    if (!current) return;
    const { file, text } = current;
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); track('year_in_food_shared', { via: 'files' }); return; }
      if (navigator.share) { await navigator.share({ text }); track('year_in_food_shared', { via: 'text' }); return; }
    } catch (err) {
      if (err?.name === 'AbortError') return; // they changed their mind
    }
    saveNow(); // no share sheet: the download is the fallback
  }

  function saveNow () {
    if (!current) return;
    const url = URL.createObjectURL(current.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'your-year-in-food-2026.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    track('year_in_food_saved', {});
  }

  function init () {
    document.getElementById('year-in-food-btn')?.addEventListener('click', open);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return { open, stats: yearStats };
})();
