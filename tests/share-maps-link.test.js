const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

// Sharing a spot OUT now carries the place's maps link when the spot has one
// (mapsUrl first, then a placeId link, then a coords search link), and is
// byte-for-byte the old text when it has none.
(async () => {
  const browser = await launch();
  const seed = [
    { id: 'L1', name: 'Linked Tacos', status: 'visited', cuisine: 'Mexican', address: '1 Main St, Phoenix, AZ', mapsUrl: 'https://maps.app.goo.gl/ftbtest1', lat: 33.45, lng: -112.07, dishes: [{ id: 'd1', name: 'Birria Tacos', verdict: 'again' }], visits: [], tags: [] },
    { id: 'L2', name: 'PlaceId Pizza', status: 'want-to-try', placeId: 'ChIJFTBtest123', lat: 33.45, lng: -112.07, dishes: [], visits: [], tags: [] },
    { id: 'L3', name: 'Coords Curry', status: 'want-to-try', lat: 33.5, lng: -112.1, dishes: [], visits: [], tags: [] },
    { id: 'L4', name: 'Plain Pho', status: 'want-to-try', address: '9 Side St, Phoenix, AZ', dishes: [{ id: 'd2', name: 'Pho Ga', verdict: 'want' }], visits: [], tags: [] },
    { id: 'L6', name: 'Quiet Ramen', status: 'visited', address: '7 Oak Ave, Phoenix, AZ', dishes: [], visits: [], tags: [] },
  ];
  const p = await newPage(browser, { seed });
  await p.route(/overpass|nominatim|open-meteo/, r => r.abort());
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1000);
  await closeAllDialogs(p);
  await p.evaluate(() => { window._ftbUid = ''; });

  // The link builder itself: mapsUrl wins, then placeId, then coords, else none.
  const links = await p.evaluate(() => {
    const byId = id => state.restaurants.find(r => r.id === id);
    return { l1: spotMapsLink(byId('L1')), l2: spotMapsLink(byId('L2')), l3: spotMapsLink(byId('L3')), l4: spotMapsLink(byId('L4')) };
  });
  check(links.l1 === 'https://maps.app.goo.gl/ftbtest1', `mapsUrl is used as-is (${links.l1})`);
  check(links.l2 === 'https://www.google.com/maps/search/?api=1&query=PlaceId%20Pizza&query_place_id=ChIJFTBtest123',
    `placeId builds the standard query_place_id link (${links.l2})`);
  check(links.l3 === 'https://www.google.com/maps/search/?api=1&query=33.5%2C-112.1',
    `coords build the app's usual maps search link (${links.l3})`);
  check(links.l4 === '', 'a spot with no mapsUrl, placeId or coords gets no link');

  // "What to order" share text.
  const order = await p.evaluate(() => {
    const byId = id => state.restaurants.find(r => r.id === id);
    return { withLink: buildOrderShareText(byId('L1')), noLink: buildOrderShareText(byId('L4')) };
  });
  check(order.withLink === `What to order at Linked Tacos (Mexican):\nGet: Birria Tacos\n1 Main St, Phoenix, AZ\nhttps://maps.app.goo.gl/ftbtest1\n\nSaved with Feed The Bear ${await p.evaluate(() => location.origin)}/`,
    `order share carries the maps link after the address (${JSON.stringify(order.withLink)})`);
  check(!/google\.com\/maps|maps\.app\.goo\.gl/.test(order.noLink) && order.noLink.includes('On my list: Pho Ga'),
    'order share for an unlinked spot is the old text, no dead link');

  // Detail Share button (shareCard) text.
  const card = await p.evaluate(async () => {
    const byId = id => state.restaurants.find(r => r.id === id);
    const storyCardBak = window.StoryCard;
    window.StoryCard = null;
    const out = {};
    navigator.share = async data => { window.__cardText = data.text; };
    await shareCard(byId('L2'));
    out.withLink = window.__cardText;
    await shareCard(byId('L6'));
    out.noLink = window.__cardText;
    window.StoryCard = storyCardBak;
    return out;
  });
  check(card.withLink === 'Next up: PlaceId Pizza. Find it on the map: https://www.google.com/maps/search/?api=1&query=PlaceId%20Pizza&query_place_id=ChIJFTBtest123. I keep all my spots on Feed The Bear: https://www.feed-the-bear.com',
    `share card carries the maps link (${card.withLink})`);
  check(card.noLink === 'Eating at Quiet Ramen. I keep all my spots on Feed The Bear: https://www.feed-the-bear.com',
    `share card for an unlinked spot is the old text (${card.noLink})`);

  // SMS share.
  const sms = await p.evaluate(() => {
    const byId = id => state.restaurants.find(r => r.id === id);
    const opened = [];
    window.open = url => { opened.push(url); };
    shareViaSMS(byId('L1'));
    shareViaSMS(byId('L6'));
    return opened.map(u => decodeURIComponent(u.replace(/^sms:\?body=/, '')));
  });
  check(sms[0].includes('https://maps.app.goo.gl/ftbtest1') && sms[0].includes('- via Feed The Bear'),
    `SMS share carries the maps link (${JSON.stringify(sms[0])})`);
  check(!/google\.com\/maps|maps\.app\.goo\.gl/.test(sms[1]) && sms[1].includes('Quiet Ramen') && sms[1].includes('- via Feed The Bear'),
    'SMS share for an unlinked spot is the old text, no dead link');

  // Meal-moment caption (offerShareMeal default caption). Offers hold off for
  // the first seconds after opening, so wait for the app to settle.
  await p.waitForFunction(() => typeof window.ftbSettled !== 'function' || window.ftbSettled(), null, { timeout: 8000 });
  const captionWith = await p.evaluate(() => {
    const r = state.restaurants.find(x => x.id === 'L1');
    offerShareMeal({ r, media: [] });
    return document.querySelector('.sn-caption-text')?.value || '';
  });
  check(captionWith.includes('Find it on the map: https://maps.app.goo.gl/ftbtest1.') && captionWith.includes('Saved with Feed The Bear https://www.feed-the-bear.com'),
    `meal caption carries the maps link (${captionWith})`);
  await p.click('.sn-x');
  await p.waitForSelector('.share-nudge', { state: 'detached' });
  // The share offer is once a day and takes the session's calm
  // slot by design; reset both so the second spot gets its own
  // offer, the way a fresh day would.
  await p.evaluate(() => { localStorage.removeItem('ftb_share_offer_day_v1'); localStorage.removeItem('ftb_calm_slot_v1'); });
  const captionWithout = await p.evaluate(() => {
    const r = state.restaurants.find(x => x.id === 'L6');
    offerShareMeal({ r, media: [] });
    return document.querySelector('.sn-caption-text')?.value || '';
  });
  check(!/google\.com\/maps|maps\.app\.goo\.gl/.test(captionWithout) && captionWithout.endsWith('Saved with Feed The Bear https://www.feed-the-bear.com'),
    `meal caption for an unlinked spot is the old text (${captionWithout})`);
  await p.click('.sn-x');
  await p.waitForSelector('.share-nudge', { state: 'detached' });

  // Photo gallery share: the dish-photo gallery opened from a spot's detail
  // knows its spot; a gallery opened without one shares exactly as before.
  const gallery = await p.evaluate(async () => {
    const r = state.restaurants.find(x => x.id === 'L1');
    const out = {};
    navigator.share = async data => { window.__galleryShare = data; };
    openPhotoGallery([{ url: 'https://example.com/dish.jpg' }], 0, r);
    await shareCurrentPhoto();
    out.withSpot = window.__galleryShare;
    closePhotoGallery();
    openPhotoGallery([{ url: 'https://example.com/dish.jpg' }], 0);
    await shareCurrentPhoto();
    out.noSpot = window.__galleryShare;
    closePhotoGallery();
    return out;
  });
  check(gallery.withSpot.text === 'Found on Feed The Bear\nhttps://maps.app.goo.gl/ftbtest1' && gallery.withSpot.url === 'https://example.com/dish.jpg',
    `gallery share from a spot carries its maps link (${JSON.stringify(gallery.withSpot)})`);
  check(gallery.noSpot.text === 'Found on Feed The Bear',
    'gallery share without a spot is the old text, no dead link');

  check(!p.errors.some(e => /spotMapsLink/.test(e)), 'no spotMapsLink errors on the page');
  await browser.close();
  finish('share-maps-link');
})();
