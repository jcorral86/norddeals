/* Tests for assets/score.js.
   With Node:      node tools/test.js
   Without Node:   open http://localhost:8768/tools/test.html (same tests, in the browser) */
(function (root) {
  'use strict';
  var S = (typeof require === 'function' && typeof module === 'object')
    ? require('../assets/score.js')
    : root.NordScore;

  var passed = 0, failed = [];
  function eq(name, got, want) {
    if (JSON.stringify(got) === JSON.stringify(want)) passed++;
    else failed.push(name + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  }

  var TODAY = '2026-12-09';
  function car(o) {
    var c = { make: 'Volkswagen', model: 'Golf', fuel: 'petrol', year: 2019, km: 60000, price: 15000, seller: 'dealer', history: [] };
    for (var k in o) c[k] = o[k];
    return c;
  }
  function golfs(prices, extra) {
    return prices.map(function (p) { return car(Object.assign({ price: p }, extra || {})); });
  }

  // Median
  eq('median odd', S.median([3, 1, 2]), 2);
  eq('median even', S.median([4, 1, 3, 2]), 2.5);
  eq('median empty', S.median([]), null);

  // Not enough similar cars
  var lonely = car({});
  eq('no similar', S.score(lonely, [lonely].concat(golfs([1, 2, 3, 4].map(function () { return 15000; }))), { today: TODAY }).score, null);
  eq('no similar reason', S.score(lonely, [lonely], { today: TODAY }).reason, 'Not enough data yet.');

  // Other make, model or fuel never count
  var mixed = [car({ make: 'Skoda' }), car({ model: 'Polo' }), car({ fuel: 'diesel' }), car({}), car({}), car({}), car({})];
  eq('only same make/model/fuel', S.findSimilar(car({}), mixed), null);

  // Exactly at the median -> 50, Fair price
  var target = car({ price: 15000, km: 200000, year: 2010 });
  var pool = golfs([14000, 15000, 16000, 15000, 15000], { km: 200000, year: 2010 });
  var r = S.score(target, [target].concat(pool), { today: TODAY });
  eq('median price score', r.score, 50);
  eq('median price label', r.label, 'Fair price');
  eq('median price reason', r.reason, 'About the same as the median of 5 similar Golfs (€15,000).');

  // 12% below median -> 50 + 12*2.5 = 80, Great deal (old car, no bonuses)
  target = car({ price: 13200, km: 200000, year: 2010 });
  r = S.score(target, [target].concat(pool), { today: TODAY });
  eq('12% below score', r.score, 80);
  eq('12% below label', r.label, 'Great deal');
  eq('12% below reason', r.reason, '€1,800 (12%) below the median of 5 similar Golfs (€15,000).');

  // Far above -> clamped to 0
  target = car({ price: 40000, km: 200000, year: 2010 });
  eq('clamp low', S.score(target, [target].concat(pool), { today: TODAY }).score, 0);
  eq('above reason', S.score(car({ price: 16500, km: 200000, year: 2010 }), pool, { today: TODAY }).reason,
    '€1,500 (10%) above the median of 5 similar Golfs (€15,000).');

  // Widening: year ±2 / km ±40,000 when ±1 / ±25,000 has fewer than 5
  target = car({ year: 2019, km: 60000 });
  var wide = golfs([15000, 15000, 15000, 15000, 15000], { year: 2017, km: 95000 });
  r = S.score(target, [target].concat(wide), { today: TODAY });
  eq('widened used', r.widened, true);
  eq('widened count', r.count, 5);
  var tooFar = golfs([15000, 15000, 15000, 15000, 15000], { year: 2016 });
  eq('too far', S.score(target, tooFar, { today: TODAY }).score, null);

  // Bonuses
  var dropped = car({ km: 200000, year: 2010, price: 15000, history: [{ date: '2026-12-01', price: 15000 }, { date: '2026-11-01', price: 15700 }] });
  r = S.score(dropped, pool, { today: TODAY });
  eq('drop bonus', r.score, 55);
  eq('drop flag', r.dropped, true);
  var oldDrop = car({ km: 200000, year: 2010, history: [{ date: '2026-11-01', price: 15000 }, { date: '2026-10-01', price: 15700 }] });
  eq('old drop no bonus', S.score(oldDrop, pool, { today: TODAY }).score, 50);
  var rise = car({ km: 200000, year: 2010, history: [{ date: '2026-12-05', price: 15000 }, { date: '2026-11-01', price: 14000 }] });
  eq('price rise no bonus', S.score(rise, pool, { today: TODAY }).score, 50);

  var warranty = car({ km: 200000, year: 2010, warranty: 'yes' });
  eq('warranty bonus', S.score(warranty, pool, { today: TODAY }).score, 53);
  eq('private warranty no bonus', S.score(car({ km: 200000, year: 2010, warranty: 'yes', seller: 'private' }), pool, { today: TODAY }).score, 50);

  var lowKmPool = golfs([15000, 15000, 15000, 15000, 15000], { year: 2020, km: 20000 });
  eq('low km bonus', S.score(car({ year: 2020, km: 20000 }), lowKmPool, { today: TODAY }).score, 52);

  var all3 = car({ year: 2020, km: 20000, warranty: 'yes', history: [{ date: '2026-12-08', price: 15000 }, { date: '2026-11-08', price: 16000 }] });
  r = S.score(all3, lowKmPool, { today: TODAY });
  eq('bonus capped at 10', r.bonus, 10);
  eq('bonus capped score', r.score, 60);

  // Score never above 100
  eq('clamp high', S.score(car({ km: 200000, year: 2010, price: 1000, warranty: 'yes' }), pool, { today: TODAY }).score, 100);

  // Labels, also from site.md lines
  var labels = S.parseLabels(['0 | Overpriced | red', '80 | Great deal | green', '60 | Good deal | lightgreen', '40 | Fair price | grey', '20 | High price | orange']);
  eq('label 100', S.labelFor(100, labels).label, 'Great deal');
  eq('label 79', S.labelFor(79, labels).label, 'Good deal');
  eq('label 40', S.labelFor(40, labels).label, 'Fair price');
  eq('label 39', S.labelFor(39, labels).colour, 'orange');
  eq('label 0', S.labelFor(0, labels).label, 'Overpriced');

  // Plural for odd model names
  r = S.score(car({ model: '3 Series', km: 200000, year: 2010 }),
    golfs([15000, 15000, 15000, 15000, 15000], { model: '3 Series', km: 200000, year: 2010 }), { today: TODAY });
  eq('plural with space', r.reason, 'About the same as the median of 5 similar 3 Series cars (€15,000).');

  // ---- Game (assets/game.js) ----
  var G = (typeof require === 'function' && typeof module === 'object')
    ? require('../assets/game.js')
    : root.NordGame;

  // Guess the price
  eq('guess exact', G.guessPoints(10000, 10000), 100);
  eq('guess 5%', G.guessPoints(10500, 10000), 100);
  eq('guess 5.1%', G.guessPoints(9490, 10000), 60);
  eq('guess 10%', G.guessPoints(9000, 10000), 60);
  eq('guess 20%', G.guessPoints(12000, 10000), 25);
  eq('guess 21%', G.guessPoints(12100, 10000), 0);
  eq('guess no price', G.guessPoints(5000, 0), 0);

  var pool10 = [];
  for (var n = 0; n < 14; n++) pool10.push({ folder: 'c' + n, price: 10000 + n * 1000 });
  pool10.push({ folder: 'noprice', price: null });
  var rnd = G.pickRound(pool10, function () { return 0.3; });
  eq('round has 10 cars', rnd.length, 10);
  eq('round skips cars without price', rnd.some(function (c) { return c.folder === 'noprice'; }), false);
  eq('round no repeats', Object.keys(rnd.reduce(function (o, c) { o[c.folder] = 1; return o; }, {})).length, 10);
  eq('small round', G.pickRound(pool10.slice(0, 3)).length, 3);
  eq('slider range', G.sliderRange([{ price: 8000 }, { price: 30000 }]), { min: 4000, max: 45000, step: 100 });

  var fr = G.finishRound(G.fresh(), [{ points: 100 }, { points: 60 }, { points: 0 }, { points: 100 }]);
  eq('round total', fr.total, 260);
  eq('round adds points', fr.state.points, 260);
  eq('round counted', fr.state.rounds, 1);
  eq('close guesses', fr.state.closeGuesses, 2);
  eq('best round kept', G.finishRound(fr.state, [{ points: 25 }]).state.bestRound, 260);

  // Deal hunter: great deals, saves, streak
  var o = G.openCar(G.fresh(), 'a', true, '2026-12-09');
  eq('great deal +10', o.earned, 10);
  eq('great deal once', G.openCar(o.state, 'a', true, '2026-12-09').earned, 0);
  eq('normal car no points', G.openCar(o.state, 'b', false, '2026-12-09').earned, 0);
  eq('streak day 1', o.state.streak, 1);
  var s2 = G.openCar(o.state, 'b', false, '2026-12-10').state;
  eq('streak day 2', s2.streak, 2);
  eq('streak same day', G.openCar(s2, 'c', false, '2026-12-10').state.streak, 2);
  eq('streak across months', G.openCar(G.openCar(G.fresh(), 'a', false, '2026-11-30').state, 'a', false, '2026-12-01').state.streak, 2);
  var s4 = G.openCar(s2, 'b', false, '2026-12-13').state;
  eq('streak broken', s4.streak, 1);
  eq('best streak kept', s4.bestStreak, 2);
  eq('streak shown today', G.currentStreak(s2, '2026-12-11'), 2);
  eq('streak shown broken', G.currentStreak(s2, '2026-12-12'), 0);

  var sv = G.toggleSave(G.fresh(), 'a');
  eq('save +5', sv.earned, 5);
  var un = G.toggleSave(sv.state, 'a');
  eq('unsave', un.state.saved.a, undefined);
  eq('save again no points', G.toggleSave(un.state, 'a').earned, 0);
  eq('points after save/unsave', G.toggleSave(un.state, 'a').state.points, 5);

  // Levels and badges from site.md lines
  var lv = G.parseLevels(['0 | Learner', '200 | Spotter', '800 | Hunter', '2000 | Bargain master']);
  eq('level 0', G.levelFor(0, lv).current.name, 'Learner');
  eq('level 199 next', G.levelFor(199, lv).next.name, 'Spotter');
  eq('level 800', G.levelFor(800, lv).current.name, 'Hunter');
  eq('level top no next', G.levelFor(5000, lv).next, null);
  var bd = G.parseBadges(['sharp-eye | Sharp eye | Guess a price within 5%']);
  eq('badge parsed', bd[0], { id: 'sharp-eye', name: 'Sharp eye', text: 'Guess a price within 5%' });
  eq('badge not yet', G.hasBadge(G.fresh(), 'sharp-eye'), false);
  eq('badge earned', G.hasBadge(fr.state, 'sharp-eye'), true);
  eq('first round badge', G.hasBadge(fr.state, 'first-round'), true);
  eq('unknown badge', G.hasBadge(fr.state, 'nope'), false);
  eq('bad saved state', G.normalise({ points: 'lots', rounds: 3 }).points, 0);

  var result = { passed: passed, failed: failed };
  if (typeof module === 'object' && module.exports) {
    failed.forEach(function (f) { console.log('FAIL ' + f); });
    console.log(passed + ' passed, ' + failed.length + ' failed');
    if (failed.length) process.exitCode = 1;
  } else {
    root.NordScoreTest = result;
  }
})(this);
