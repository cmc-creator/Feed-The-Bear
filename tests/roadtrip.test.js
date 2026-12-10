// ftb-v251 Worth the Drive: name a destination and your
// been-and-loved places line up - the ones at the destination,
// and the ones near the straight run from your home city, so a
// stop costs little detour. Wants never ride along as stops,
// a loved place far off the run stays out, and the geometry
// only ever uses coordinates already on your places.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      // Home base: Phoenix (the city most of the diary lives in).
      spot('h1', 'Home Diner', { status: 'visited', myRating: 4, address: '1 Main St, Phoenix, AZ', lat: 33.4484, lng: -112.0740, visits: [{ date: '2026-11-01', rating: 4 }] }),
      spot('h2', 'Home Tacos', { status: 'visited', myRating: 5, address: '2 Main St, Phoenix, AZ', lat: 33.4584, lng: -112.0640, visits: [{ date: '2026-11-02', rating: 5 }] }),
      spot('h3', 'Home Wishlist', { status: 'want-to-try', myRating: 0, address: '3 Main St, Phoenix, AZ', lat: 33.4384, lng: -112.0840 }),
      // On the way: Casa Grande sits on the Phoenix to Tucson run.
      spot('w1', 'Casa Grande BBQ', { status: 'visited', myRating: 5, address: '9 Florence Blvd, Casa Grande, AZ', lat: 32.8795, lng: -111.7579, visits: [{ date: '2026-10-01', rating: 5 }] }),
      // At the destination: one with coordinates, one matched by city alone.
      spot('d1', 'Tucson Sonoran Dogs', { status: 'visited', myRating: 5, address: '5 Speedway Blvd, Tucson, AZ', lat: 32.2217, lng: -110.9265, visits: [{ date: '2026-09-01', rating: 5 }] }),
      spot('d2', 'Tucson No Coords Cafe', { status: 'visited', myRating: 4, address: '7 Congress St, Tucson, AZ', visits: [{ date: '2026-09-02', rating: 4 }] }),
      // A want at the destination: never a stop worth making.
      spot('d3', 'Tucson Someday Sushi', { status: 'want-to-try', myRating: 0, address: '8 Congress St, Tucson, AZ', lat: 32.2220, lng: -110.9270 }),
      // Been and liked, but nowhere near the run: Denver stays out.
      spot('x1', 'Denver Detour', { status: 'visited', myRating: 5, address: '1 Colfax Ave, Denver, CO', lat: 39.7392, lng: -104.9903, visits: [{ date: '2026-08-01', rating: 5 }] }),
      // On the run but only rated 3: not loved, not a pick.
      spot('x2', 'Casa Grande Meh', { status: 'visited', myRating: 3, address: '10 Florence Blvd, Casa Grande, AZ', lat: 32.8800, lng: -111.7580, visits: [{ date: '2026-10-01', rating: 3 }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const trip = await p.evaluate(() => {
    const t = { city: 'Tucson, USA', lat: 32.2217, lng: -110.9265 };
    const r = roadTripFor(t);
    return { dest: r.dest.map(x => x.name), along: r.along.map(x => x.name), hasRoute: r.hasRoute };
  });
  check(trip.dest.join() === 'Tucson Sonoran Dogs,Tucson No Coords Cafe', `destination: both loved Tucson places line up (${trip.dest.join(', ')})`);
  check(trip.along.join() === 'Casa Grande BBQ', `on the way: the corridor stop, and only it (${trip.along.join(', ')})`);
  check(trip.hasRoute === true, 'route: the corridor was computed from real coordinates');
  check(![...trip.dest, ...trip.along].some(n => /Someday|Detour|Meh|Wishlist/.test(n)), 'rules: no wants, no far detours, nothing under 4 stars');

  // The view itself, through Travel Mode.
  await p.evaluate(() => {
    localStorage.setItem('ftb_travel_v1', JSON.stringify({ city: 'Tucson, USA', lat: 32.2217, lng: -110.9265 }));
    renderRoadTrip();
  });
  const text = await p.$eval('#road-trip', el => el.textContent);
  check(/Worth the drive - Tucson/.test(text) && /On the way/.test(text) && /Casa Grande BBQ/.test(text), 'view: the drive renders with its on-the-way stop');
  check(/At Tucson/.test(text) && /Tucson Sonoran Dogs/.test(text), 'view: the destination stops render under their own label');
  check(!/Someday Sushi/.test(text), 'view: the want at the destination stays out');

  // No destination set: the section hides.
  await p.evaluate(() => { localStorage.removeItem('ftb_travel_v1'); renderRoadTrip(); });
  check(await p.$eval('#road-trip', el => el.classList.contains('hidden')), 'empty: no destination, no road trip section');

  await browser.close();
  finish('roadtrip');
})().catch(e => { console.error(e); process.exit(1); });
