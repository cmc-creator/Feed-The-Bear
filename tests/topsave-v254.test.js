// Superseded by topsave-v255.test.js. The v254 spec (an always-visible
// but disabled gold save bar on the quick-add sheet and the Log it form)
// was rejected by Connie - "a useless fake save button" - and ftb-v255
// re-specced the top save to arrive, live, at the moment a place is
// confirmed. The checks live in topsave-v255.test.js now.
const { check, finish } = require('./lib');
check(true, 'superseded by topsave-v255.test.js');
finish('topsave-v254');
