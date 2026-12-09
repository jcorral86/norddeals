/* NordDeals deal score. All the maths lives here; change numbers only in RULES
   and note the change in CLAUDE.md, "Decisions". Works in the browser
   (window.NordScore) and in Node (require). */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NordScore = api;
})(this, function () {
  'use strict';

  var RULES = {
    minSimilar: 5,        // similar cars needed for a score
    yearRange: 1,         // first try: year ±1
    kmRange: 25000,       // first try: km ±25,000
    wideYearRange: 2,     // if too few: year ±2
    wideKmRange: 40000,   // if too few: km ±40,000
    factor: 2.5,          // score = 50 + discount × 2.5
    bonusMax: 10,         // all bonuses together
    dropBonus: 5,         // price dropped in the last 14 days
    dropDays: 14,
    warrantyBonus: 3,     // dealer warranty (warranty: yes)
    lowKmBonus: 2,        // low km for its age
    lowKmPerYear: 10000   // "low" = under 10,000 km per year of age
  };

  var DEFAULT_LABELS = [
    { min: 80, label: 'Great deal', colour: 'green' },
    { min: 60, label: 'Good deal', colour: 'lightgreen' },
    { min: 40, label: 'Fair price', colour: 'grey' },
    { min: 20, label: 'High price', colour: 'orange' },
    { min: 0, label: 'Overpriced', colour: 'red' }
  ];

  function same(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
  function isNum(n) { return typeof n === 'number' && !isNaN(n); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function group(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function median(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    if (!s.length) return null;
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function dayNumber(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
  }

  function todayIso() { return new Date().toISOString().slice(0, 10); }

  // Same make, model and fuel; year and km within range; never the car itself.
  function similar(car, all, yearRange, kmRange) {
    return all.filter(function (o) {
      return o !== car &&
        same(o.make, car.make) && same(o.model, car.model) && same(o.fuel, car.fuel) &&
        isNum(o.price) && isNum(o.year) && isNum(o.km) &&
        Math.abs(o.year - car.year) <= yearRange &&
        Math.abs(o.km - car.km) <= kmRange;
    });
  }

  function findSimilar(car, all) {
    var list = similar(car, all, RULES.yearRange, RULES.kmRange);
    if (list.length >= RULES.minSimilar) return { cars: list, widened: false };
    list = similar(car, all, RULES.wideYearRange, RULES.wideKmRange);
    if (list.length >= RULES.minSimilar) return { cars: list, widened: true };
    return null;
  }

  // Newest history entry is cheaper than the one before, and recent.
  function priceDropped(car, today) {
    var h = car.history || [];
    if (h.length < 2 || !isNum(h[0].price) || !isNum(h[1].price)) return false;
    if (!(h[0].price < h[1].price)) return false;
    var d = dayNumber(h[0].date), t = dayNumber(today || todayIso());
    return d != null && t != null && t - d >= 0 && t - d <= RULES.dropDays;
  }

  function hasWarranty(car) {
    return car.seller === 'dealer' && /^(yes|true)$/i.test(String(car.warranty || '').trim());
  }

  function lowKm(car, today) {
    if (!isNum(car.km) || !isNum(car.year)) return false;
    var age = Math.max(1, Number(String(today || todayIso()).slice(0, 4)) - car.year);
    return car.km / age < RULES.lowKmPerYear;
  }

  function parseLabels(list) {
    if (!Array.isArray(list) || !list.length) return DEFAULT_LABELS;
    var out = list.map(function (line) {
      var p = String(line).split('|').map(function (s) { return s.trim(); });
      return { min: Number(p[0]), label: p[1] || '', colour: p[2] || 'grey' };
    }).filter(function (l) { return isNum(l.min) && l.label; });
    out.sort(function (a, b) { return b.min - a.min; });
    return out.length ? out : DEFAULT_LABELS;
  }

  function labelFor(score, labels) {
    labels = labels || DEFAULT_LABELS;
    for (var i = 0; i < labels.length; i++) if (score >= labels[i].min) return labels[i];
    return labels[labels.length - 1];
  }

  function plural(model) {
    model = String(model || 'car');
    return /[\s\-]|s$/i.test(model) ? model + ' cars' : model + 's';
  }

  function reasonText(price, reference, count, model) {
    var diff = reference - price;
    var pct = Math.round(Math.abs(diff) / reference * 100);
    var what = 'the median of ' + count + ' similar ' + plural(model) + ' (€' + group(reference) + ')';
    if (Math.abs(diff) < 50 || pct < 1) return 'About the same as ' + what + '.';
    return '€' + group(diff) + ' (' + pct + '%) ' + (diff > 0 ? 'below ' : 'above ') + what + '.';
  }

  // Main entry. options: { today: 'YYYY-MM-DD', labels: [...] from site.md }
  function score(car, all, options) {
    options = options || {};
    var labels = parseLabels(options.labels);
    if (!isNum(car.price) || !isNum(car.year) || !isNum(car.km)) {
      return { score: null, reason: 'Not enough data yet.' };
    }
    var found = findSimilar(car, all);
    if (!found) return { score: null, reason: 'Not enough data yet.', count: 0 };

    var reference = median(found.cars.map(function (c) { return c.price; }));
    var discount = (reference - car.price) / reference * 100;
    var base = clamp(50 + discount * RULES.factor, 0, 100);

    var bonuses = [];
    if (priceDropped(car, options.today)) bonuses.push({ name: 'Price dropped in the last ' + RULES.dropDays + ' days', points: RULES.dropBonus });
    if (hasWarranty(car)) bonuses.push({ name: 'Dealer warranty', points: RULES.warrantyBonus });
    if (lowKm(car, options.today)) bonuses.push({ name: 'Low km for its age', points: RULES.lowKmBonus });
    var bonus = Math.min(RULES.bonusMax, bonuses.reduce(function (s, b) { return s + b.points; }, 0));

    var final = Math.round(clamp(base + bonus, 0, 100));
    var l = labelFor(final, labels);
    return {
      score: final,
      base: Math.round(base),
      bonus: bonus,
      bonuses: bonuses,
      label: l.label,
      colour: l.colour,
      reference: reference,
      discount: discount,
      count: found.cars.length,
      widened: found.widened,
      dropped: priceDropped(car, options.today),
      reason: reasonText(car.price, reference, found.cars.length, car.model)
    };
  }

  return {
    RULES: RULES,
    median: median,
    similar: similar,
    findSimilar: findSimilar,
    priceDropped: priceDropped,
    lowKm: lowKm,
    parseLabels: parseLabels,
    labelFor: labelFor,
    score: score
  };
});
