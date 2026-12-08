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

  // ── 9. ftb-v216: instant preview, the copy cut, the bear ──
  // The owner could not tell whether she had picked the right
  // photo: the preview waited on a second decode of the picked
  // shot (the storage shrink), and a decode that stalls while
  // the WebView wakes up after the system picker left the form
  // photoless. The preview is now set straight from the pick.
  {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
    const makesSrc = fs.readFileSync(path.join(__dirname, '..', 'makes.js'), 'utf8');
    check(!html.includes('never in your restaurant picks') && !makesSrc.includes('never in your restaurant picks'),
      'the "never in your restaurant picks" line is removed from the shipped files');
    check(!html.includes('Home cooking only') && !html.includes('makes-hint'),
      'the showcase no longer explains that makes live apart from restaurant picks');
    check(html.includes('id="make-celebration"'), 'celebration overlay markup exists');
    check(html.includes('assets/cub-avatar.jpg'), 'celebration uses the cub photo');
    check(html.includes('Bear is hoping for a bite'), 'celebration carries the one fun line');
    check(html.includes('id="make-photo-change-hint"'), 'add form has the tap-to-change hint under the photo preview');
  }

  // Stub the picker with a wide shot drawn in-page, so the storage
  // shrink has real work to do.
  await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800; c.height = 600;
    c.getContext('2d').fillStyle = '#c86428';
    c.getContext('2d').fillRect(0, 0, 800, 600);
    window.__stubPhoto = c.toDataURL('image/jpeg', 0.9);
    window.pickFoodPhoto = async () => window.__stubPhoto;
  });
  await p.evaluate(() => openMakeForm());
  await p.click('#make-photo-choose-btn');
  const previewFast = await p.waitForFunction(() => {
    const img = document.getElementById('make-form-photo-preview');
    if (!img || img.classList.contains('hidden') || (img.getAttribute('src') || '').length <= 500) return false;
    // Actually on screen, not just unhidden on paper: the shipped
    // bug left the loaded photo at visibility:hidden (the app's
    // img-failed mark, earned from an empty src on form open).
    const r = img.getBoundingClientRect();
    return getComputedStyle(img).visibility === 'visible' && r.width > 0 && r.height > 0 && !img.classList.contains('img-failed');
  }, null, { timeout: 1500 }).then(() => true).catch(() => false);
  check(previewFast, 'photo preview is on screen immediately after the pick, before the storage shrink');
  check(await p.evaluate(() => {
    const hint = document.getElementById('make-photo-change-hint');
    const rm = document.getElementById('make-photo-remove-btn');
    return !!hint && !hint.classList.contains('hidden') && !!rm && !rm.classList.contains('hidden');
  }), 'the picked photo brings its change hint and remove button with it');

  // Let the background shrink land, then save: the stored photo is
  // the make-size redraw, and saving pops the celebration.
  await p.waitForTimeout(1200);
  await p.fill('#make-name', 'Celebration Pie');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => {
    const cel = document.getElementById('make-celebration');
    const bear = cel?.querySelector('.make-celebration-bear');
    const dish = document.getElementById('make-celebration-dish');
    return !!cel && !cel.classList.contains('hidden')
      && cel.textContent.includes('hoping for a bite')
      && !!bear && (bear.getAttribute('src') || '').includes('cub-avatar.jpg')
      && !!dish && !dish.classList.contains('hidden')
      && getComputedStyle(dish).visibility === 'visible';
  }), 'saving a dish pops the bear celebration over the dish photo');
  const storedDims = await p.evaluate(async () => {
    const m = getMakes().find(x => x.name === 'Celebration Pie');
    if (!m?.photo) return null;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = m.photo; });
    return { w: img.width, h: img.height };
  });
  check(!!storedDims && storedDims.w === 640 && storedDims.h === 480,
    'the saved photo is still the make-size redraw (640 wide)');
  await p.evaluate(() => document.getElementById('make-celebration').click());
  check(await p.evaluate(() => document.getElementById('make-celebration')?.classList.contains('hidden')),
    'tapping the celebration dismisses it');

  // It comes back for the next save, and dismisses itself.
  await p.evaluate(() => openMakeForm());
  await p.fill('#make-name', 'Second Slice');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => !document.getElementById('make-celebration')?.classList.contains('hidden')),
    'the celebration returns for the next save');
  const selfHid = await p.waitForFunction(() =>
    document.getElementById('make-celebration')?.classList.contains('hidden'),
    null, { timeout: 4500 }).then(() => true).catch(() => false);
  check(selfHid, 'the celebration dismisses itself in about 2.5 seconds');

  // The original bug, replayed: with the shrink decode stalled on
  // purpose, the preview must still appear, straight from the pick.
  await p.evaluate(() => {
    window.__realImage = window.Image;
    window.Image = class { set onload (v) {} set onerror (v) {} set src (v) {} };
    openMakeForm();
  });
  await p.click('#make-photo-choose-btn');
  const stallOk = await p.waitForFunction(() => {
    const img = document.getElementById('make-form-photo-preview');
    if (!img || img.classList.contains('hidden') || (img.getAttribute('src') || '').length <= 500) return false;
    return getComputedStyle(img).visibility === 'visible' && img.getBoundingClientRect().width > 0;
  }, null, { timeout: 1500 }).then(() => true).catch(() => false);
  check(stallOk, 'preview shows even when the storage-shrink decode stalls');
  await p.evaluate(() => { window.Image = window.__realImage; closeMakeForm(); });

  // Tapping the preview picks again.
  await p.evaluate(() => {
    window.__pickCount = 0;
    window.pickFoodPhoto = async () => { window.__pickCount++; return window.__stubPhoto; };
    openMakeForm();
  });
  await p.click('#make-photo-choose-btn');
  await p.waitForFunction(() => !document.getElementById('make-form-photo-preview')?.classList.contains('hidden'));
  await p.click('#make-form-photo-preview');
  check(await p.evaluate(() => window.__pickCount) === 2, 'tapping the photo preview picks a different photo');
  await p.evaluate(() => closeMakeForm());

  // ── 10. ftb-v217: the dish card says it is in her cave ──
  // Makes already sync to her public cave page on their own; the
  // defect was that nothing in the app ever said so. With her
  // public page on (myShareLink resolves to her /@ page - the
  // app's own test for it), the card carries an "In your cave"
  // note by the date and a View in my cave action that goes
  // through openMyCave, the app's own way to her cave page. With
  // the page off, the card claims nothing.
  await p.evaluate(() => {
    window.__realLink = window.myShareLink;
    window.__realCave = window.openMyCave;
    window.__caveOpened = 0;
    window.myShareLink = async () => 'feed-the-bear.com/@bearcook';
    window.openMyCave = () => { window.__caveOpened++; };
    openMakesShowcase();
  });
  const cavePainted = await p.waitForFunction(() => document.querySelector('#makes-feed .make-card .make-cave-state'), null, { timeout: 5000 }).then(() => true).catch(() => false);
  check(cavePainted, 'with the public page on, the dish card says "In your cave" by its date');
  check(await p.evaluate(() => {
    const card = [...document.querySelectorAll('#makes-feed .make-card')].find(el => el.textContent.includes('Celebration Pie'));
    return !!card?.querySelector('[data-make-cave]') && /In your cave/.test(card.querySelector('.make-cave-state')?.textContent || '');
  }), 'and offers a View in my cave action beside Share and Delete');
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('#makes-feed .make-card')].find(el => el.textContent.includes('Celebration Pie'));
    card.querySelector('[data-make-cave]').click();
  });
  check(await p.evaluate(() => window.__caveOpened) === 1, 'View in my cave goes through openMyCave, the app\'s own path to her cave page');
  await p.evaluate(() => {
    window.myShareLink = async () => 'feed-the-bear.com';
    renderMakes();
  });
  await p.waitForTimeout(600);
  check(await p.evaluate(() => !document.querySelector('#makes-feed .make-cave-state') && !document.querySelector('#makes-feed [data-make-cave]')),
    'with the public page off, no card claims to be in her cave');
  await p.evaluate(() => { window.myShareLink = window.__realLink; window.openMyCave = window.__realCave; closeMakesShowcase(); });

  // ── 11. ftb-v217: the make share card fills its frame ──
  // Her first share (photo, would-make-again, no notes, no link)
  // rendered as a photo band over a giant empty middle, branding
  // pinned to the bottom. The make card now draws the photo
  // full-bleed and anchors the words just above the footer.
  check(await p.evaluate(async () => {
    const solid = color => {
      const c = document.createElement('canvas'); c.width = 800; c.height = 600;
      const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 800, 600);
      return c.toDataURL('image/png');
    };
    const blob = await StoryCard.drawStory({
      kind: 'make', kicker: 'I made this', title: 'Ramen', sub: 'Would make again',
      photo: solid('#c86428'), sections: [], footer: 'Home cooking, from my cave',
    });
    const image = await createImageBitmap(blob);
    const c = new OffscreenCanvas(1080, 1920); const g = c.getContext('2d');
    g.drawImage(image, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    const top = px(540, 700), mid = px(540, 1300);
    // The photo color is (200, 100, 40): untouched high on the card,
    // and still showing through the scrim at lower-middle - not the
    // flat (28, 18, 11) void the old layout left there.
    return image.width === 1080 && image.height === 1920
      && top[0] === 200 && top[1] === 100 && top[2] === 40
      && !(mid[0] === 28 && mid[1] === 18 && mid[2] === 11) && mid[0] > 60;
  }), 'make card with no notes: the photo fills the card, no empty band in the middle');
  check(await p.evaluate(async () => {
    const solid = color => {
      const c = document.createElement('canvas'); c.width = 800; c.height = 600;
      const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 800, 600);
      return c.toDataURL('image/png');
    };
    const renders = async spec => {
      const image = await createImageBitmap(await StoryCard.drawStory(spec));
      return image.width === 1080 && image.height === 1920;
    };
    const withNotes = await renders({
      kind: 'make', kicker: 'I made this', title: 'Ramen', sub: 'Would make again',
      photo: solid('#c86428'),
      sections: [{ label: 'From my kitchen', items: ['Extra chili oil and a soft egg'], tone: 'soft' }],
      footer: 'Home cooking, from my cave',
    });
    const noPhoto = await renders({
      kind: 'make', kicker: 'I made this', title: 'Midnight Grilled Cheese', sub: 'Home cooking',
      photo: '', sections: [], footer: 'Home cooking, from my cave',
    });
    return withNotes && noPhoto;
  }), 'make card variants (photo with notes, no photo) render at full size without failing');

  // ── 12. ftb-v220: the add form opens blank, every time ──
  // The owner went to add a new dish and her last dish's photo
  // (the Ramen) was still in the form. The cause: pickMakePhoto
  // awaited the picker and then set the photo unconditionally -
  // a pick whose file read stalls while the WebView wakes after
  // the system picker completes LATE, after the form session
  // that started it has closed (and a fresh one opened), and
  // the stale photo landed in the new form. The fix is a form
  // session counter: open and close both bump it and reset the
  // form, and a pick (or its shrink swap) that belongs to an
  // ended session is dropped.
  {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
    check(html.includes('class="make-photo-well"') && html.includes('id="make-photo-empty"'),
      'the add form leads with a photo well and its empty state');
  }
  const formBlank = () => p.evaluate(() => {
    const img = document.getElementById('make-form-photo-preview');
    return img.classList.contains('hidden') && (img.getAttribute('src') || '') === ''
      && document.getElementById('make-photo-remove-btn')?.classList.contains('hidden')
      && !document.getElementById('make-photo-empty')?.classList.contains('hidden')
      && document.getElementById('make-name')?.value === ''
      && document.getElementById('make-notes')?.value === ''
      && document.getElementById('make-link')?.value === ''
      && document.getElementById('make-again')?.checked === false;
  });
  // (a) Save a dish WITH a photo, reopen: no photo state, blank fields.
  await p.evaluate(() => { window.pickFoodPhoto = async () => window.__stubPhoto; openMakeForm(); });
  await p.click('#make-photo-choose-btn');
  await p.waitForFunction(() => !document.getElementById('make-form-photo-preview')?.classList.contains('hidden'));
  await p.fill('#make-name', 'Reset Stew');
  await p.fill('#make-notes', 'Simmered.');
  await p.fill('#make-link', 'https://example.com/stew');
  await p.check('#make-again');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => {
    const m = getMakes().find(x => x.name === 'Reset Stew');
    return !!m && m.photo.length > 1000 && m.photo.startsWith('data:image');
  }), '(a) setup: the dish saved with its photo');
  await p.evaluate(() => openMakeForm());
  check(await formBlank(), '(a) reopening the form after a save shows no photo and blank fields');
  // (c) A second dish saved with NO photo pick must not inherit one.
  await p.fill('#make-name', 'Plain Rice');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => {
    const m = getMakes().find(x => x.name === 'Plain Rice');
    return !!m && m.photo === '';
  }), '(c) a dish saved without a photo pick has no photo');
  // (b) Pick a photo, close WITHOUT saving, reopen: the pick is gone.
  await p.evaluate(() => openMakeForm());
  await p.click('#make-photo-choose-btn');
  await p.waitForFunction(() => !document.getElementById('make-form-photo-preview')?.classList.contains('hidden'));
  await p.evaluate(() => closeMakeForm());
  await p.evaluate(() => openMakeForm());
  check(await formBlank(), '(b) a photo picked then abandoned by closing is gone on reopen');
  await p.evaluate(() => closeMakeForm());
  // (d) The stale pick itself: a pick that resolves after its
  // form session ended must not land in the fresh form, and a
  // dish saved there must not inherit it.
  await p.evaluate(() => {
    window.__resolvePick = null;
    window.pickFoodPhoto = () => new Promise(res => { window.__resolvePick = res; });
    openMakeForm();
  });
  await p.click('#make-photo-choose-btn');
  await p.waitForTimeout(200);
  await p.evaluate(() => { closeMakeForm(); openMakeForm(); });
  check(await formBlank(), '(d) the reopened form is blank while the old pick is still pending');
  await p.evaluate(() => window.__resolvePick(window.__stubPhoto));
  await p.waitForTimeout(600);
  check(await p.evaluate(() => {
    const img = document.getElementById('make-form-photo-preview');
    return img.classList.contains('hidden') && (img.getAttribute('src') || '') === '';
  }), '(d) the stale pick landing late does not appear in the fresh form');
  await p.fill('#make-name', 'Fresh Start Soup');
  await p.evaluate(() => saveMakeForm());
  check(await p.evaluate(() => {
    const m = getMakes().find(x => x.name === 'Fresh Start Soup');
    return !!m && m.photo === '';
  }), '(d) a dish saved after the stale pick landed has no inherited photo');
  await p.evaluate(() => { window.pickFoodPhoto = async () => window.__stubPhoto; });

  check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
  await browser.close();
  finish('makes');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
