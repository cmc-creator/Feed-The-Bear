/* ════════════════════════════════════════════════════════════
   Feed The Bear - Stats / Analytics View (extracted from app.js)
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ════════════════════════════════════════════════════════════
   STATS / ANALYTICS VIEW
   ════════════════════════════════════════════════════════════ */
function showStatsView () {
  document.getElementById('stats-view').classList.remove('hidden');
  document.getElementById('main-content').classList.add('hidden');
  document.getElementById('map-container').classList.add('hidden');
  renderStatsView();
  renderStreaks();
  renderHeatmap();
  renderLeaderboard();
  renderPriceTrend();
  renderPassport();
  renderBudgetChart();
  renderVisitCalendar();
}

function hideStatsView () {
  const sv = document.getElementById('stats-view');
  if (sv) sv.classList.add('hidden');
  document.getElementById('main-content').classList.remove('hidden');
}

function renderStatsView () {
  const all       = state.restaurants;
  const visited   = all.filter(r => r.status === 'visited');
  const want      = all.filter(r => r.status === 'want-to-try');
  const allVisits = all.flatMap(r => r.visits || []);
  const rated     = visited.filter(r => r.myRating > 0);
  const avgMy     = rated.length
  ? (rated.reduce((s,r) => s + r.myRating, 0) / rated.length).toFixed(1)
  : null;

  // KPI row
  document.getElementById('stats-kpi-row').innerHTML = [
  { label: 'Restaurants Saved', value: all.length,       color: 'var(--primary)' },
  { label: 'Places Visited',    value: visited.length,   color: 'var(--green)' },
  { label: 'Want to Try',       value: want.length,      color: 'var(--blue)' },
  { label: 'Total Check-ins',   value: allVisits.length, color: 'var(--purple, #9B59B6)' },
  { label: 'Avg My Rating',     value: avgMy ? `${avgMy} ★` : '-', color: 'var(--gold)' },
  ].map(k => `
  <div class="kpi-card">
    <div class="kpi-value" style="color:${k.color}">${k.value}</div>
    <div class="kpi-label">${k.label}</div>
  </div>`).join('');

  // Cuisine bar chart
  const cuisineMap = {};
  all.forEach(r => { const k = r.cuisine || 'Other'; cuisineMap[k] = (cuisineMap[k]||0)+1; });
  const maxC = Math.max(...Object.values(cuisineMap), 1);
  document.getElementById('chart-cuisine').innerHTML = Object.entries(cuisineMap)
  .sort(([,a],[,b]) => b-a).slice(0,8)
  .map(([c,n]) => `
    <div class="bar-row">
      <div class="bar-label">${cuisineEmoji(c)} ${escHtml(c)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${(n/maxC*100).toFixed(0)}%;background:${cuisineGrad(c)[0]}"></div></div>
      <div class="bar-count">${n}</div>
    </div>`).join('') || '<div class="chart-empty">No data yet</div>';

  // Visits over time (last 6 months)
  const months = [];
  for (let i = 5; i >= 0; i--) {
  const d = new Date(); d.setMonth(d.getMonth() - i);
  months.push({
    key: `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`,
    label: d.toLocaleString('default', { month: 'short' }),
  });
  }
  const visitsByMonth = {};
  allVisits.forEach(v => {
  const m = (v.date||'').slice(0,7);
  if (m) visitsByMonth[m] = (visitsByMonth[m]||0)+1;
  });
  visited.forEach(r => {
  if (r.dateVisited && !(r.visits||[]).length) {
    const m = r.dateVisited.slice(0,7);
    visitsByMonth[m] = (visitsByMonth[m]||0)+1;
  }
  });
  const maxV = Math.max(...months.map(m => visitsByMonth[m.key]||0), 1);
  document.getElementById('chart-visits').innerHTML = months.map(m => {
  const n = visitsByMonth[m.key] || 0;
  return `<div class="bar-row">
    <div class="bar-label">${m.label}</div>
    <div class="bar-track"><div class="bar-fill" style="width:${(n/maxV*100).toFixed(0)}%;background:var(--green)"></div></div>
    <div class="bar-count">${n}</div>
  </div>`;
  }).join('');

  // Price distribution
  const priceLabels = {1:'$ Budget', 2:'$$ Casual', 3:'$$$ Upscale', 4:'$$$$ Fine Dining'};
  const priceMap = {};
  all.forEach(r => { if (r.priceRange) priceMap[r.priceRange] = (priceMap[r.priceRange]||0)+1; });
  const maxP = Math.max(...Object.values(priceMap), 1);
  document.getElementById('chart-price').innerHTML = [1,2,3,4].map(p => {
  const n = priceMap[p] || 0;
  return `<div class="bar-row">
    <div class="bar-label">${priceLabels[p]}</div>
    <div class="bar-track"><div class="bar-fill" style="width:${(n/maxP*100).toFixed(0)}%;background:var(--gold)"></div></div>
    <div class="bar-count">${n}</div>
  </div>`;
  }).join('');

  // Top rated visited
  const topRated = [...visited].filter(r => r.myRating > 0)
  .sort((a,b) => b.myRating - a.myRating).slice(0,5);
  document.getElementById('chart-top').innerHTML = topRated.length
  ? topRated.map((r,i) => `
      <div class="top-list-item" data-id="${r.id}">
        <span class="top-rank">#${i+1}</span>
        <span class="top-emoji">${cuisineEmoji(r.cuisine)}</span>
        <span class="top-name">${escHtml(r.name)}</span>
        <span class="top-stars">${'\u2605'.repeat(r.myRating)}</span>
      </div>`).join('')
  : '<div class="chart-empty">Rate your visits to see top picks</div>';

  document.querySelectorAll('.top-list-item[data-id]').forEach(el => {
  el.addEventListener('click', () => openDetailModal(el.dataset.id));
  });
  // Taste DNA
  renderTasteDna();
}
