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

  var result = { passed: passed, failed: failed };
  if (typeof module === 'object' && module.exports) {
    failed.forEach(function (f) { console.log('FAIL ' + f); });
    console.log(passed + ' passed, ' + failed.length + ' failed');
    if (failed.length) process.exitCode = 1;
  } else {
    root.NordScoreTest = result;
  }
})(this);
