// I Made This (ftb-v209): the home-cooking showcase in your cave.
// - A make is created with its required fields (dish name) plus the
//   would-make-again flag, recipe notes and a recipe link, and all of
//   it persists in ftb_makes_v1 across a reload.
// - A make with no name is refused.
// - Makes render in the cave section and in their own showcase feed,
//   and the owner can delete one from either place.
// - A make NEVER enters restaurant surfaces: buildProfileData picks
//   (the recommendation rule: been there and liked it), the live
//   friend profile, and state.restaurants all stay restaurant-only.
const { BASE, check, launch, newPage, finish } = require('./lib');

const seed = () => ([
  { id: 'sA', name: 'Taqueria Uno', cuisine: 'Mexican', status: 'visited', myRating: 5, tags: [], visits: [], dateAdded: '2026-11-01', updatedAt: 1,
    dishes: [{ id: 'd1', name: 'Green Chile Burrito', verdict: 'again', rating: 5, note: 'extra spicy', date: '2026-11-10' }] },
]);

// 1x1 transparent PNG, the smallest honest photo.
const TINY_PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

(async () => {
  // ── 0. Entry points (ftb-v215): the big gold Home button from ftb-v211
  // is GONE at the owner's direction, and the ftb-v214 campfire picture
  // in the lists bar sat on the wrong surface too. The way in is now a
  // campfire picture in the Home stats row, beside the Want to Try and
  // Been There counts she sees every time the app opens.
  // Static markup assertions on all three.
  {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
    check(html.indexOf('id="home-makes-btn"') === -1,
      'the big Home I Made This button (#home-makes-btn) stays removed');
    check(html.indexOf('id="list-makes-btn"') === -1,
      'the lists bar picture entry (#list-makes-btn) is removed');
    const picAt = html.indexOf('id="stat-makes-btn"');
    const barAt = html.indexOf('id="stats-bar"');
    const wantAt = html.indexOf('id="stat-want"');
    const beenAt = html.indexOf('id="stat-visited"');
    const filterAt = html.indexOf('class="filter-bar"');
    check(picAt !== -1, 'Home stats row has the I Made This picture entry (#stat-makes-btn)');
    check(barAt !== -1 && picAt > barAt && wantAt !== -1 && picAt > wantAt && beenAt !== -1 && picAt > beenAt,
      'picture entry sits in the Home stats row, beside Want to Try and Been There');
    check(filterAt !== -1 && picAt < filterAt, 'picture entry is in the stats bar, above the filter bar');
    const picTag = picAt === -1 ? '' : html.slice(html.lastIndexOf('<button', picAt), html.indexOf('>', picAt) + 1);
    check(picTag.includes('onclick="openMakesShowcase()"'), 'picture entry opens the makes showcase');
    check(!picTag.includes('list-tab') && !picTag.includes('btn-primary') && !picTag.includes('stat-item'),
      'picture entry is not styled as a pill');
    const picBlock = picAt === -1 ? '' : html.slice(picAt, html.indexOf('</button>', picAt));
    check(picBlock.includes('assets/makes-campfire.jpg'), 'picture entry shows the campfire cooking pit photo');
    check(picBlock.includes('I Made This'), 'picture entry is labeled I Made This');
  }

  const browser = await launch();
  const p = await newPage(browser, { seed: seed() });
  await p.route(/overpass|nominatim|place-info/, r => r.abort());
  await p.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await p.addInitScript(() => {
    const auth = {
      currentUser: null,
      setPersistence: async () => {},
      onAuthStateChanged (fn) { queueMicrotask(() => fn(null)); return () => {}; },
      signOut: async () => {},
    };
    window.firebase = {
      initializeApp () {},
      auth: Object.assign(() => auth, { GoogleAuthProvider: class {}, Auth: { Persistence: { LOCAL: 'local' } } }),
      firestore: () => ({
        doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }), set: async () => {} }),
        collection: () => ({ get: async () => ({ docs: [] }) }),
        batch: () => ({ set: () => {}, delete: () => {}, commit: async () => {} }),
      }),
    };
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  // ── 1. Empty state in the cave section ──
  await p.evaluate(() => openHandleSettings());
  await p.waitForFunction(() => !document.getElementById('handle-overlay')?.classList.contains('hidden'));
  check(await p.evaluate(() => {
    const empty = document.getElementById('makes-empty');
    return !!empty && !empty.classList.contains('hidden') && empty.textContent.includes('Nothing here yet');
  }), 'cave section shows the first-post empty state when there are no makes');
  check(await p.evaluate(() => !!document.getElementById('makes-add-btn')), 'cave section has an obvious Add button');

  // ── 2. Create through the add form ──
  await p.evaluate(() => openMakeForm());
  await p.waitForFunction(() => !document.getElementById('make-form-overlay')?.classList.contains('hidden'));
  await p.fill('#make-name', 'Sunday Lasagna');
  await p.check('#make-again');
  await p.fill('#make-notes', 'Three cheeses, rest 20 minutes.');
  await p.fill('#make-link', 'https://example.com/lasagna');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => document.getElementById('make-form-overlay')?.classList.contains('hidden')), 'saving the form closes it');
  const created = await p.evaluate(() => getMakes()[0]);
  check(!!created && created.name === 'Sunday Lasagna', 'make created with the dish name');
  check(created.again === true, 'would-make-again saved from the form toggle');
  check(created.notes === 'Three cheeses, rest 20 minutes.', 'recipe notes saved');
  check(created.link === 'https://example.com/lasagna', 'recipe link saved');
  check(!!created.id && !!created.createdAt, 'make has an id and a created date');

  // ── 3. A make needs a name ──
  check(await p.evaluate(() => addMake({ name: '   ' }) === null && getMakes().length === 1), 'a make with no dish name is refused');
  await p.evaluate(() => openMakeForm());
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => {
    const err = document.getElementById('make-form-error');
    return !!err && !err.classList.contains('hidden') && getMakes().length === 1
      && !document.getElementById('make-form-overlay')?.classList.contains('hidden');
  }), 'saving the form with no name shows the hint and keeps the form open');
  await p.evaluate(() => closeMakeForm());

  // ── 4. Would-make-again persists, photo renders ──
  await p.evaluate(photo => addMake({ name: 'Pancake Stack', again: true, photo }), TINY_PHOTO);
  await p.reload();
  await p.waitForTimeout(1200);
  check(await p.evaluate(() => {
    const list = getMakes();
    const m = list.find(x => x.name === 'Pancake Stack');
    return list.length === 2 && !!m && m.again === true && m.photo.startsWith('data:image/png');
  }), 'makes and the would-make-again flag persist across a reload');
  await p.evaluate(() => openHandleSettings());
  await p.waitForFunction(() => document.querySelector('#makes-grid .make-card'));
  check(await p.evaluate(() => {
    const cards = [...document.querySelectorAll('#makes-grid .make-card')];
    const pancake = cards.find(el => el.textContent.includes('Pancake Stack'));
    return cards.length === 2 && !!pancake && !!pancake.querySelector('img.make-card-photo')
      && pancake.textContent.includes('Would make again');
  }), 'cave grid shows the makes with photo and would-make-again badge');
  check(await p.evaluate(() => document.getElementById('makes-empty')?.classList.contains('hidden')), 'empty state hides once a make exists');

  // ── 5. Never in restaurant surfaces ──
  check(await p.evaluate(() => {
    const picks = buildProfileData().picks.map(x => x.n);
    return picks.includes('Taqueria Uno') && !picks.includes('Sunday Lasagna') && !picks.includes('Pancake Stack');
  }), 'recommendation picks stay restaurant-only, no makes');
  check(await p.evaluate(() => {
    startSharingLive();
    const live = buildLiveProfile();
    return !!live && !('makes' in live.profile) && !JSON.stringify(live).includes('Sunday Lasagna')
      && !JSON.stringify(live).includes('Pancake Stack');
  }), 'the live friend profile carries no makes');
  check(await p.evaluate(() => state.restaurants.length === 1
    && !state.restaurants.some(r => r.name === 'Sunday Lasagna')), 'makes never enter the restaurant list');

  // ── 6. Showcase feed: notes, link, delete ──
  await p.evaluate(() => openMakesShowcase());
  await p.waitForFunction(() => document.querySelector('#makes-feed .make-card'));
  check(await p.evaluate(() => {
    const cards = [...document.querySelectorAll('#makes-feed .make-card')];
    const lasagna = cards.find(el => el.textContent.includes('Sunday Lasagna'));
    return cards.length === 2 && !!lasagna
      && lasagna.textContent.includes('Three cheeses')
      && !!lasagna.querySelector('a.make-card-link');
  }), 'showcase feed shows the makes with recipe notes and link');
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('#makes-feed .make-card')].find(el => el.textContent.includes('Sunday Lasagna'));
    card.querySelector('[data-make-delete]').click();
  });
  await p.waitForFunction(() => getMakes().length === 1);
  check(await p.evaluate(() => getMakes()[0].name === 'Pancake Stack'
    && ![...document.querySelectorAll('#makes-feed .make-card')].some(el => el.textContent.includes('Sunday Lasagna'))),
    'delete in the showcase removes the make everywhere');
  await p.evaluate(() => closeMakesShowcase());

  // ── 7. Sharing: one tap on the make, name and link in the payload ──
  await p.evaluate(() => openMakesShowcase());
  await p.waitForFunction(() => document.querySelector('#makes-feed .make-card'));
  check(await p.evaluate(() => {
    const feed = [...document.querySelectorAll('#makes-feed .make-card')].find(el => el.textContent.includes('Pancake Stack'));
    const grid = [...document.querySelectorAll('#makes-grid .make-card')].find(el => el.textContent.includes('Pancake Stack'));
    return !!feed?.querySelector('[data-make-share]') && !!grid?.querySelector('[data-make-share]');
  }), 'every make has a Share action, in the showcase and in the cave grid');
  check(await p.evaluate(() => {
    const m = getMakes()[0];
    const payload = makeSharePayload(m, 'https://feed-the-bear.com/@tester');
    return payload.text.includes('Pancake Stack') && payload.text.includes('would make it again')
      && payload.url === 'https://feed-the-bear.com/@tester';
  }), 'the share payload is built from the dish name and the cave link');
  const direct = await p.evaluate(async () => {
    const keep = window.StoryCard;
    window.StoryCard = undefined;
    let got = null;
    navigator.share = d => { got = d; return Promise.resolve(); };
    await shareMake(getMakes()[0].id);
    window.StoryCard = keep;
    return got;
  });
  check(!!direct && direct.text.includes('Pancake Stack') && /feed-the-bear\.com/.test(direct.url || ''),
    'with no card maker, one tap shares the dish name and a Feed the Bear link');
  await p.evaluate(async () => { await shareMake(getMakes()[0].id); });
  await p.waitForFunction(() => {
    const o = document.getElementById('story-card-overlay');
    return !!o && !o.classList.contains('hidden');
  }, null, { timeout: 15000 }).catch(() => {});
  check(await p.evaluate(() => {
    const v = document.querySelector('.story-caption-text')?.value || '';
    return v.includes('Pancake Stack') && v.includes('feed-the-bear.com');
  }), 'the branded share card opens with the dish name and the link in its caption');
  await p.evaluate(() => window.StoryCard.close());
  await p.evaluate(() => closeMakesShowcase());
  check(await p.evaluate(() => {
    const picks = buildProfileData().picks.map(x => x.n);
    return !picks.includes('Pancake Stack') && state.restaurants.length === 1;
  }), 'sharing never leaks a make into restaurant picks');

  // ── 8. Delete from the cave grid too ──
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('#makes-grid .make-card')].find(el => el.textContent.includes('Pancake Stack'));
    card.querySelector('[data-make-delete]').click();
  });
  check(await p.evaluate(() => getMakes().length === 0
    && !document.getElementById('makes-empty')?.classList.contains('hidden')), 'delete in the cave grid works and the empty state returns');

  check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
  await browser.close();
  finish('makes');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
