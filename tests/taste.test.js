// ftb-v249 Byte Cub taste memory: stated notes land on the
// profile, show in "What Byte Cub knows", steer the craving
// engine (and it says so), and can be cleared.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('t1', 'Thai Basil House', 'Thai', { status: 'visited', myRating: 5, dateVisited: '2026-11-02', visits: [{ date: '2026-11-02', dishes: [] }] }),
      // Rated 3 on purpose: a 4+ here would make Mexican a
      // derived like too, and the stated Thai note must be the
      // only taste signal steering this pick.
      spot('t2', 'Casa Verde', 'Mexican', { status: 'visited', myRating: 3, dateVisited: '2026-11-03', visits: [{ date: '2026-11-03', dishes: [] }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const parsed = await p.evaluate(() => {
    const a = window.parseCubCommand('I love Thai food');
    const b = window.parseCubCommand('I am allergic to peanuts');
    const c = window.parseCubCommand('what do you know about my taste');
    return { a, b, c };
  });
  check(parsed.a && parsed.a.kind === 'taste-note', `parse: a love statement becomes a taste note (${JSON.stringify(parsed.a)})`);
  check(parsed.b && parsed.b.sentiment === 'dislike' && /peanut/.test(parsed.b.term), `parse: the allergy becomes a dislike (${JSON.stringify(parsed.b)})`);
  check(parsed.c && parsed.c.kind === 'taste-show', `parse: asking what Cub knows shows the list (${JSON.stringify(parsed.c)})`);

  // Tell Byte Cub through the real chat path.
  await p.evaluate(() => { window.openChat(); window.sendChat('I love Thai food'); });
  await p.waitForFunction(() => (window.tasteProfile().likes || []).some(x => /thai/i.test(x.term)), null, { timeout: 5000 });
  check(true, 'chat: the note is stored and profiled as a love');
  const chatText = await p.$eval('#chat-messages', el => el.textContent);
  check(/Noted: you love/i.test(chatText), `chat: Cub confirms the note out loud (${chatText.slice(0, 120)})`);

  // The Craving Engine leans on it - and says so.
  await p.evaluate(() => { window.closeChat?.(); window.openCravingEngine(); window.runCravingEngine(); });
  await p.waitForFunction(() => {
    const el = document.querySelector('#craving-result');
    return el && !el.classList.contains('hidden') && el.textContent.length > 20;
  }, null, { timeout: 8000 });
  const result = await p.$eval('#craving-result', el => el.textContent);
  check(/Thai Basil House/.test(result), `craving: the Thai place wins (${result.slice(0, 140)})`);
  check(/remembered your taste: you love/i.test(result), `craving: Cub says it used your taste (${result.slice(0, 200)})`);

  // "What Byte Cub knows" lists it, with a remove button.
  await closeAllDialogs(p);
  await p.evaluate(() => window.openTasteKnows());
  await p.waitForSelector('#taste-overlay:not(.hidden)');
  const likes = await p.$eval('#taste-likes', el => el.textContent);
  check(/Thai/.test(likes), `knows: the stated love is listed (${likes.slice(0, 120)})`);
  await p.click('#taste-likes [data-taste-remove]');
  await p.waitForFunction(() => !(window.tasteProfile().likes || []).some(x => x.source === 'told'), null, { timeout: 5000 });
  check(true, 'knows: removing the note takes it out of the profile');

  // Clearing wipes stated notes.
  await p.evaluate(() => { window.addTasteNote('dislike', 'cilantro'); window.clearTasteNotes(); });
  const after = await p.evaluate(() => window.tasteProfile());
  check(!(after.likes || []).some(x => x.source === 'told') && !(after.dislikes || []).some(x => x.source === 'told'), 'clear: stated notes are gone');

  await browser.close();
  finish('taste');
})().catch(e => { console.error(e); process.exit(1); });
