/* NordDeals game rules: points, streak, levels and badges.
   Everything is kept in this browser (localStorage). No accounts, no server.
   Works in the browser (window.NordGame) and in Node (require) for tools/test.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NordGame = factory();
})(this, function () {
  'use strict';

  var RULES = {
    roundSize: 10,          // cars per round of Guess the price
    guess: [                // within this share of the price -> points
      [0.05, 100],
      [0.10, 60],
      [0.20, 25]
    ],
    greatDealPoints: 10,    // opening a Great deal (once per car)
    savePoints: 5,          // saving a car (once per car)
    storageKey: 'norddeals-game'
  };

  // Badges the code knows how to check. site.md (badges:) says which ones show and their names.
  var BADGE_TESTS = {
    'first-round': function (s) { return s.rounds >= 1; },
    'sharp-eye': function (s) { return s.closeGuesses >= 1; },
    'steady-hand': function (s) { return s.bestRound >= 500; },
    'deal-spotter': function (s) { return count(s.opened) >= 5; },
    'collector': function (s) { return count(s.saved) >= 5; },
    'week-streak': function (s) { return s.bestStreak >= 7; }
  };

  function count(o) { return o ? Object.keys(o).length : 0; }

  function fresh() {
    return {
      points: 0, rounds: 0, bestRound: 0, closeGuesses: 0,
      opened: {},       // Great deals already rewarded
      saved: {},        // cars saved now
      savedEver: {},    // cars already rewarded for saving
      lastDay: '', streak: 0, bestStreak: 0
    };
  }

  function normalise(s) {
    var f = fresh();
    if (!s || typeof s !== 'object') return f;
    Object.keys(f).forEach(function (k) {
      if (s[k] !== undefined && typeof s[k] === typeof f[k]) f[k] = s[k];
    });
    return f;
  }

  // ---- Guess the price ---------------------------------------------------
  function guessPoints(guess, price) {
    if (!(price > 0) || !(guess >= 0)) return 0;
    var off = Math.abs(guess - price) / price;
    for (var i = 0; i < RULES.guess.length; i++) {
      if (off <= RULES.guess[i][0] + 1e-9) return RULES.guess[i][1];
    }
    return 0;
  }

  // Up to roundSize cars with a price, in random order. rand() like Math.random.
  function pickRound(cars, rand) {
    rand = rand || Math.random;
    var pool = cars.filter(function (c) { return c && c.price > 0; }).slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    return pool.slice(0, RULES.roundSize);
  }

  // Slider limits: wide enough not to give the answer away, in steps of 500.
  function sliderRange(cars) {
    var prices = cars.map(function (c) { return c.price; }).filter(function (p) { return p > 0; });
    if (!prices.length) return { min: 0, max: 50000, step: 100 };
    var lo = Math.min.apply(null, prices), hi = Math.max.apply(null, prices);
    return {
      min: Math.max(0, Math.floor(lo * 0.5 / 500) * 500),
      max: Math.ceil(hi * 1.5 / 500) * 500,
      step: 100
    };
  }

  function finishRound(state, guesses) {
    var s = normalise(state);
    var total = 0;
    guesses.forEach(function (g) {
      total += g.points;
      if (g.points === RULES.guess[0][1]) s.closeGuesses++;
    });
    s.points += total;
    s.rounds++;
    if (total > s.bestRound) s.bestRound = total;
    return { state: s, total: total };
  }

  // ---- Deal hunter -------------------------------------------------------
  function dayBefore(day) {
    var d = new Date(day + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }

  // A car was opened today. Returns the new state and the points it earned.
  function openCar(state, folder, isGreat, today) {
    var s = normalise(state);
    var earned = 0;
    if (s.lastDay !== today) {
      s.streak = s.lastDay === dayBefore(today) ? s.streak + 1 : 1;
      s.lastDay = today;
      if (s.streak > s.bestStreak) s.bestStreak = s.streak;
    }
    if (isGreat && !s.opened[folder]) {
      s.opened[folder] = true;
      earned = RULES.greatDealPoints;
      s.points += earned;
    }
    return { state: s, earned: earned };
  }

  // Save or unsave a car. Points only the first time a car is saved.
  function toggleSave(state, folder) {
    var s = normalise(state);
    var earned = 0;
    if (s.saved[folder]) {
      delete s.saved[folder];
    } else {
      s.saved[folder] = true;
      if (!s.savedEver[folder]) {
        s.savedEver[folder] = true;
        earned = RULES.savePoints;
        s.points += earned;
      }
    }
    return { state: s, earned: earned };
  }

  // Streak to show today: it is broken if no car was opened today or yesterday.
  function currentStreak(state, today) {
    var s = normalise(state);
    return s.lastDay === today || s.lastDay === dayBefore(today) ? s.streak : 0;
  }

  // ---- Levels and badges (from site.md) ----------------------------------
  // "200 | Spotter"
  function parseLevels(lines) {
    return (lines || []).map(function (l) {
      var b = String(l).split('|');
      return { min: Number(b[0]), name: (b[1] || '').trim() };
    }).filter(function (l) { return !isNaN(l.min) && l.name; })
      .sort(function (a, b) { return a.min - b.min; });
  }

  function levelFor(points, levels) {
    var cur = null, next = null;
    levels.forEach(function (l) {
      if (points >= l.min) cur = l;
      else if (!next) next = l;
    });
    return { current: cur, next: next };
  }

  // "sharp-eye | Sharp eye | Guess a price within 5%"
  function parseBadges(lines) {
    return (lines || []).map(function (l) {
      var b = String(l).split('|');
      return { id: (b[0] || '').trim(), name: (b[1] || '').trim(), text: (b[2] || '').trim() };
    }).filter(function (b) { return b.id && b.name; });
  }

  function hasBadge(state, id) {
    var test = BADGE_TESTS[id];
    return test ? !!test(normalise(state)) : false;
  }

  // ---- Storage (browser only) --------------------------------------------
  function load() {
    try {
      return normalise(JSON.parse(window.localStorage.getItem(RULES.storageKey) || 'null'));
    } catch (e) { return fresh(); }
  }
  function save(state) {
    try { window.localStorage.setItem(RULES.storageKey, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  return {
    RULES: RULES,
    BADGE_TESTS: BADGE_TESTS,
    fresh: fresh,
    normalise: normalise,
    guessPoints: guessPoints,
    pickRound: pickRound,
    sliderRange: sliderRange,
    finishRound: finishRound,
    openCar: openCar,
    toggleSave: toggleSave,
    currentStreak: currentStreak,
    dayBefore: dayBefore,
    parseLevels: parseLevels,
    levelFor: levelFor,
    parseBadges: parseBadges,
    hasBadge: hasBadge,
    load: load,
    save: save
  };
});
