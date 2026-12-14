/* Dinner Vote page: vote.html?v=CODE. Talks to api/vote.js. Each browser
   gets a random voter id, so voting again replaces your earlier vote. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const code = String(new URLSearchParams(location.search).get('v') || '').toUpperCase();
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };
  let voterId = store.get('ftb_voter_id');
  if (!voterId) {
    voterId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    store.set('ftb_voter_id', voterId);
  }
  const VOTED_KEY = `ftb_voted_${code}`;
  let room = null;
  let picks = {};
  let swipeIdx = 0;
  let swipeSending = false;
  let poll = null;

  const isSwipeRoom = () => !!(room && room.mode === 'swipe');
  const mapsUrl = o => o.lat != null ? `https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.name} ${o.address || ''}`)}`;
  const saveLink = o => {
    const p = new URLSearchParams({ 'share-target': '1', title: o.name });
    if (o.address) p.set('addr', o.address);
    return `app.html?${p.toString()}`;
  };

  function showError (msg) {
    $('vote-sub').textContent = msg;
    $('vote-form').classList.add('hidden');
    $('vote-swipe')?.classList.add('hidden');
    $('vote-results').classList.add('hidden');
  }

  function renderForm () {
    $('vote-title').textContent = room.host ? `${room.host} wants to know: where should we eat?` : 'Where should we eat?';
    $('vote-sub').textContent = `${room.options.length} spots. Say yes to any you'd go to.`;
    $('vote-options').innerHTML = room.options.map((o, i) => `
      <div class="vote-option">
        <div><strong>${esc(o.name)}</strong><small>${esc([o.cuisine, o.rating ? `${o.rating}★` : '', (o.address || '').split(',')[0]].filter(Boolean).join(' · '))}</small></div>
        <div class="vote-yn" role="group" aria-label="${esc(o.name)}">
          <button type="button" class="yes" data-i="${i}" data-v="1" aria-pressed="${picks[i] === true}">Yes</button>
          <button type="button" class="no" data-i="${i}" data-v="0" aria-pressed="${picks[i] === false}">No</button>
        </div>
      </div>`).join('');
    $('vote-form').classList.remove('hidden');
    $('vote-swipe')?.classList.add('hidden');
    $('vote-results').classList.add('hidden');
  }

  function renderSwipeMatchBanner () {
    const banner = $('swipe-match-banner');
    if (!banner || !room) return;
    const matches = Array.isArray(room.matches) ? room.matches : [];
    if (!matches.length) { banner.classList.add('hidden'); banner.innerHTML = ''; return; }
    const top = room.options[matches[0]];
    if (!top) return;
    banner.innerHTML = `🎉 <strong>It's a Match!</strong> ${esc(top.name)} (${room.yes[matches[0]]} yes) · <a href="${esc(mapsUrl(top))}" target="_blank" rel="noopener">Directions</a> · <a class="vote-save-spot" href="${esc(saveLink(top))}">Save to my Bear</a>`;
    banner.classList.remove('hidden');
  }

  function renderSwipeDeck () {
    const swipeEl = $('vote-swipe');
    if (!swipeEl) { renderForm(); return; }
    $('vote-title').textContent = room.host ? `Swipe Together with ${room.host}` : 'Swipe Together';
    $('vote-sub').textContent = 'Swipe right (or tap Yum!) on spots you want tonight. When 2+ people say yes, it is a match!';
    $('vote-form').classList.add('hidden');
    $('vote-results').classList.add('hidden');
    swipeEl.classList.remove('hidden');
    if (!$('swipe-name').value) $('swipe-name').value = store.get('ftb_voter_name') || '';
    renderSwipeMatchBanner();
    const total = room.options.length;
    if (swipeIdx >= total) { finishSwipeDeck(); return; }
    const o = room.options[swipeIdx];
    $('swipe-progress').textContent = `Spot ${swipeIdx + 1} of ${total}`;
    const vc = (room.voters || []).length;
    $('swipe-live-count').textContent = vc ? `${vc} swiping` : 'First to swipe';
    const meta = [o.cuisine, o.rating ? `${o.rating}★` : '', (o.address || '').split(',')[0]].filter(Boolean).join(' · ');
    const stage = $('swipe-stage');
    stage.innerHTML = `
      <article class="swipe-card" id="swipe-active-card" data-i="${swipeIdx}">
        <span class="swipe-stamp swipe-stamp-yes" aria-hidden="true">YUM!</span>
        <span class="swipe-stamp swipe-stamp-no" aria-hidden="true">PASS</span>
        <div class="swipe-card-cuisine">${esc(o.cuisine || 'Dining Spot')}</div>
        <h2 class="swipe-card-name">${esc(o.name)}</h2>
        <p class="swipe-card-meta">${esc(meta || 'Tap Yum! or Pass below')}</p>
        ${o.address ? `<p class="swipe-card-addr">${esc(o.address)}</p>` : ''}
      </article>`;
    bindSwipeCardDrag(stage.querySelector('#swipe-active-card'));
  }

  function bindSwipeCardDrag (card) {
    if (!card) return;
    let startX = 0, dx = 0, dragging = false;
    card.addEventListener('pointerdown', e => {
      if (e.button && e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      dx = 0;
      card.setPointerCapture?.(e.pointerId);
      card.style.transition = 'none';
    });
    card.addEventListener('pointermove', e => {
      if (!dragging) return;
      dx = e.clientX - startX;
      const rot = Math.max(-14, Math.min(14, dx / 16));
      card.style.transform = `translateX(${dx}px) rotate(${rot}deg)`;
      card.classList.toggle('is-yes', dx > 28);
      card.classList.toggle('is-no', dx < -28);
    });
    const release = () => {
      if (!dragging) return;
      dragging = false;
      card.style.transition = '';
      if (dx > 72) commitSwipe(true);
      else if (dx < -72) commitSwipe(false);
      else {
        card.style.transform = '';
        card.classList.remove('is-yes', 'is-no');
      }
    };
    card.addEventListener('pointerup', release);
    card.addEventListener('pointercancel', release);
  }

  async function submitVotePayload (name, yesList) {
    const resp = await fetch('/api/vote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'vote', code, voter: { id: voterId, name }, yes: yesList }),
    });
    const data = await resp.json();
    if (!resp.ok && !data.options) throw new Error(data.error || 'Your vote did not go through.');
    room = data;
    store.set('ftb_voter_name', name);
    return data;
  }

  async function commitSwipe (isYes) {
    if (!room || swipeSending || swipeIdx >= room.options.length) return;
    const nameInput = $('swipe-name');
    let name = (nameInput?.value || '').trim();
    if (!name) {
      nameInput?.focus();
      if (nameInput) nameInput.placeholder = 'Add your name first';
      return;
    }
    const idx = swipeIdx;
    picks[idx] = !!isYes;
    const card = $('swipe-active-card');
    if (card) {
      card.style.transition = 'transform .2s ease, opacity .2s ease';
      card.style.transform = `translateX(${isYes ? 260 : -260}px) rotate(${isYes ? 14 : -14}deg)`;
      card.style.opacity = '0';
    }
    swipeIdx++;
    // Sync swipes live on every yes (or last card) so matches pop in real time across phones!
    const yesNow = Object.keys(picks).filter(i => picks[i]).map(Number);
    if (isYes || swipeIdx >= room.options.length) {
      swipeSending = true;
      try {
        await submitVotePayload(name, yesNow);
      } catch (err) {
        $('vote-sub').textContent = err.message || 'Could not sync swipe. Try again.';
      } finally {
        swipeSending = false;
      }
    }
    setTimeout(() => {
      if (swipeIdx >= room.options.length) finishSwipeDeck();
      else renderSwipeDeck();
    }, 180);
  }

  async function finishSwipeDeck () {
    const name = ($('swipe-name')?.value || store.get('ftb_voter_name') || 'A friend').trim() || 'A friend';
    const yes = Object.keys(picks).filter(i => picks[i]).map(Number);
    try {
      await submitVotePayload(name, yes);
      store.set(VOTED_KEY, '1');
      renderResults();
    } catch (err) {
      $('vote-sub').textContent = err.message || 'Could not send your swipes. Try again.';
    }
  }

  let pickedTieIdx = null;
  async function shareMatchResult (spot) {
    if (!spot) return;
    const text = `🎉 We matched on ${spot.name}! Directions: ${mapsUrl(spot)}`;
    const url = location.href;
    const status = $('vote-share-status');
    try {
      if (navigator.share) { await navigator.share({ title: `Match: ${spot.name} · Feed The Bear`, text, url }); return; }
    } catch (err) { if (err?.name === 'AbortError') return; }
    try {
      await navigator.clipboard.writeText(`${text} · ${url}`);
      if (status) status.textContent = 'Match copied — paste it in your chat!';
    } catch {
      if (status) status.textContent = text;
    }
  }

  function renderResults () {
    const total = room.voters.length;
    const most = Math.max(1, ...room.yes);
    const w = room.winner != null ? room.options[room.winner] : null;
    const matches = Array.isArray(room.matches) ? room.matches : [];
    const activeMatchIdx = (pickedTieIdx != null && matches.includes(pickedTieIdx)) ? pickedTieIdx : (matches[0] ?? null);
    const topMatch = activeMatchIdx != null ? room.options[activeMatchIdx] : null;
    if (isSwipeRoom() && topMatch) {
      const others = matches.filter(i => i !== activeMatchIdx).map(i => room.options[i]?.name).filter(Boolean);
      $('vote-winner').innerHTML = `🎉 <strong>${pickedTieIdx != null ? 'Tie-breaker pick: ' : "It's a Match! "}${esc(topMatch.name)}</strong><small>${room.yes[activeMatchIdx]} of ${total} swiped Yum! · <a href="${esc(mapsUrl(topMatch))}" target="_blank" rel="noopener">Directions</a> · <a class="vote-save-spot" href="${esc(saveLink(topMatch))}">Save to my Bear</a>${others.length ? ` · Also matched: ${esc(others.join(', '))}` : ''}</small>
        <div class="vote-match-actions">
          <button type="button" id="vote-share-match" class="vote-chip-btn">Share match</button>
          ${matches.length >= 2 ? `<button type="button" id="vote-spin-match" class="vote-chip-btn">🎲 Spin (${matches.length} matches)</button>` : ''}
        </div>
        <div id="vote-share-status" class="vote-share-status" role="status"></div>`;
      $('vote-share-match')?.addEventListener('click', () => shareMatchResult(topMatch));
      $('vote-spin-match')?.addEventListener('click', () => {
        const pool = matches.length > 1 ? matches.filter(i => i !== activeMatchIdx) : matches;
        pickedTieIdx = pool[Math.floor(Math.random() * pool.length)];
        renderResults();
      });
    } else {
      $('vote-winner').innerHTML = w
        ? `🏆 <strong>${esc(w.name)}</strong> is winning<small>${room.yes[room.winner]} of ${total} said yes · <a href="${esc(mapsUrl(w))}" target="_blank" rel="noopener">Directions</a> · <a class="vote-save-spot" href="${esc(saveLink(w))}">Save to my Bear</a></small>`
        : (isSwipeRoom() ? 'No matches yet — waiting for everyone to swipe!' : 'No yes votes yet.');
    }
    $('vote-tally').innerHTML = room.options.map((o, i) => `
      <div class="vote-row${matches.includes(i) ? ' is-match' : ''}">
        <div class="vote-row-top"><span>${matches.includes(i) ? '🎉 ' : ''}${esc(o.name)}</span><span>${room.yes[i]} yes</span></div>
        <div class="vote-bar"><span style="width:${Math.round((room.yes[i] / most) * 100)}%"></span></div>
      </div>`).join('');
    $('vote-voters').textContent = total ? `Voted so far: ${room.voters.join(', ')}` : '';
    $('vote-title').textContent = room.closed
      ? 'The vote is over'
      : (isSwipeRoom() ? (topMatch ? 'We have a match!' : 'Waiting for a match…') : 'Here is how it is going');
    $('vote-sub').textContent = room.closed
      ? ''
      : (isSwipeRoom() ? 'Updates live every few seconds as friends swipe.' : 'This updates as friends vote.');
    $('vote-change').textContent = isSwipeRoom() ? 'Swipe again' : 'Change my vote';
    $('vote-change').classList.toggle('hidden', !!room.closed);
    $('vote-new-round')?.classList.toggle('hidden', !isSwipeRoom());
    $('vote-form').classList.add('hidden');
    $('vote-swipe')?.classList.add('hidden');
    $('vote-results').classList.remove('hidden');
  }

  async function load () {
    if (!/^[A-Z0-9]{6}$/.test(code)) { showError('This vote link is missing its code. Ask for the link again.'); return; }
    try {
      const resp = await fetch(`/api/vote?code=${code}`);
      const data = await resp.json();
      if (!resp.ok) { showError(data.error || 'That vote was not found.'); return; }
      room = data;
      if (room.closed || store.get(VOTED_KEY)) renderResults();
      else if (isSwipeRoom()) {
        if (!$('vote-swipe').classList.contains('hidden')) {
          renderSwipeMatchBanner();
          const vc = (room.voters || []).length;
          if ($('swipe-live-count')) $('swipe-live-count').textContent = vc ? `${vc} swiping` : 'First to swipe';
        } else {
          renderSwipeDeck();
        }
      }
      else if (!$('vote-form').classList.contains('hidden')) { /* keep their unsent taps */ }
      else renderForm();
    } catch {
      showError('Could not load the vote. Check your connection and try again.');
    }
  }

  $('vote-options').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    picks[b.dataset.i] = b.dataset.v === '1';
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });

  $('swipe-pass')?.addEventListener('click', () => commitSwipe(false));
  $('swipe-yum')?.addEventListener('click', () => commitSwipe(true));

  $('vote-submit').addEventListener('click', async () => {
    const name = $('vote-name').value.trim();
    if (!name) { $('vote-name').focus(); $('vote-name').placeholder = 'Add your name first'; return; }
    const yes = Object.keys(picks).filter(i => picks[i]).map(Number);
    const btn = $('vote-submit');
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      await submitVotePayload(name, yes);
      store.set(VOTED_KEY, '1');
      renderResults();
    } catch (err) {
      $('vote-sub').textContent = err.message || 'Your vote did not go through. Try again.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Send my vote';
    }
  });

  $('vote-change').addEventListener('click', () => {
    if (isSwipeRoom()) {
      swipeIdx = 0;
      picks = {};
      renderSwipeDeck();
    } else {
      renderForm();
    }
  });
  $('vote-name').value = store.get('ftb_voter_name') || '';

  load();
  // Keep the tally fresh while the page is open (faster in live Swipe Together rooms).
  poll = setInterval(() => {
    if (document.hidden || !room || room.closed) return;
    if (!$('vote-results').classList.contains('hidden') || (isSwipeRoom() && !$('vote-swipe')?.classList.contains('hidden'))) load();
  }, 4500);
})();
