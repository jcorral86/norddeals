/* NordDeals: reads content/*.md and draws the page. No build step, no dependencies. */
(function () {
  'use strict';

  var CHECK = /[?&]check\b/.test(location.search);
  var app = document.getElementById('app');
  var warnings = [];
  var site = { data: {}, body: '' };
  var cars = [];
  var region = [];
  var filters = { make: '', price: '', year: '', km: '', fuel: '', gearbox: '', status: '', sort: 'default' };
  var listScroll = 0;

  function warn(msg) { warnings.push(msg); }

  // ---- Simple .md reader -------------------------------------------------
  // Front matter between --- lines: "key: value" and lists ("key:" then "  - item").
  function parseMd(text) {
    text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    var data = {};
    var body = text;
    var m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (m) {
      body = m[2];
      var key = null;
      m[1].split('\n').forEach(function (line) {
        if (!line.trim() || /^\s*#/.test(line)) return;
        var item = line.match(/^\s+-\s*(.*)$/);
        if (item && key) {
          if (!Array.isArray(data[key])) data[key] = [];
          data[key].push(item[1].trim());
          return;
        }
        var kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
        if (kv) {
          key = kv[1];
          data[key] = kv[2].trim() === '' ? [] : kv[2].trim();
        }
      });
    }
    return { data: data, body: body.trim() };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Paragraphs with **bold**, *italics* and [links](https://...).
  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  }

  function paras(text) {
    return text.split(/\n{2,}/).map(function (p) { return p.trim(); })
      .filter(function (p) { return p && !/^#/.test(p); });
  }

  function html(list) {
    return list.map(function (p) { return '<p>' + inline(p.replace(/\n/g, ' ')) + '</p>'; }).join('');
  }

  function load(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' did not load (' + r.status + ')');
      return r.text();
    }).then(parseMd);
  }

  // ---- Formatting --------------------------------------------------------
  function num(v) {
    if (v == null || Array.isArray(v) || v === '') return null;
    var n = Number(String(v).replace(/[^\d.]/g, ''));
    return isNaN(n) ? null : n;
  }
  function group(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function euro(n) { return n == null ? '' : '€' + group(n); }
  function kms(n) { return n == null ? '' : group(n) + ' km'; }
  function cap(s) { return s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : ''; }
  function str(v) { return Array.isArray(v) ? '' : (v || ''); }

  // ---- Cars --------------------------------------------------------------
  function toCar(folder, md) {
    var d = md.data;
    var split = md.body.split(/^##\s+Price history\s*$/m);
    var text = paras(split[0] || '');
    var history = [];
    if (split[1]) {
      split[1].split(/^###\s+/m).slice(1).forEach(function (chunk) {
        var lines = chunk.trim().split('\n');
        var head = lines.shift().split('·');
        history.push({
          date: (head[0] || '').trim(),
          price: num(head[1]),
          note: lines.join(' ').trim()
        });
      });
    }
    var photos = (Array.isArray(d.photos) ? d.photos : []).map(function (p) {
      var bits = p.split('|');
      return { file: bits[0].trim(), caption: (bits[1] || '').trim() };
    }).filter(function (p) { return p.file; });

    return {
      folder: folder,
      data: d,
      title: str(d.title),
      make: str(d.make),
      model: str(d.model),
      year: num(d.year),
      km: num(d.km),
      price: num(d.price),
      fuel: str(d.fuel),
      gearbox: str(d.gearbox),
      power: str(d.power),
      plz: str(d.plz),
      town: str(d.town),
      seller: str(d.seller),
      warranty: str(d.warranty),
      link: str(d.link),
      status: str(d.status) || 'available',
      seen: str(d.seen),
      summary: text[0] || '',
      more: text.slice(1),
      history: history,
      photos: photos,
      sample: folder.indexOf('sample-') === 0
    };
  }

  function photoUrl(car, file) {
    return 'content/cars/' + encodeURIComponent(car.folder) + '/' + encodeURIComponent(file);
  }

  // Plain drawing for cars without photos.
  function drawing(car) {
    return '<svg class="car-drawing" viewBox="0 0 240 120" role="img" aria-label="Drawing of a car (no photo)">' +
      '<path d="M22 84 L30 62 Q34 54 44 52 L78 48 L102 30 Q108 26 118 26 L164 26 Q174 26 180 32 L198 50 L214 54 Q222 56 222 64 L222 84 Z" fill="currentColor" opacity=".16"/>' +
      '<path d="M108 34 L118 32 L140 32 L140 50 L88 50 Z M146 32 L164 32 Q170 32 174 36 L188 50 L146 50 Z" fill="currentColor" opacity=".28"/>' +
      '<circle cx="66" cy="86" r="15" fill="currentColor" opacity=".55"/><circle cx="178" cy="86" r="15" fill="currentColor" opacity=".55"/>' +
      '<circle cx="66" cy="86" r="6" fill="var(--surface)"/><circle cx="178" cy="86" r="6" fill="var(--surface)"/>' +
      '</svg>';
  }

  function badge(car, big) {
    var d = car.deal;
    if (!d || d.score == null) {
      return '<span class="deal deal-none' + (big ? ' deal-big' : '') + '">Not enough data yet</span>';
    }
    return '<span class="deal deal-' + esc(d.colour) + (big ? ' deal-big' : '') + '" title="' + esc(d.reason) + '">' +
      '<b>' + d.score + '</b> ' + esc(d.label) + '</span>';
  }

  function tags(car) {
    var t = '';
    if (car.sample) t += '<span class="tag tag-sample">Sample</span>';
    if (car.deal && car.deal.dropped) t += '<span class="tag tag-drop">Price dropped</span>';
    if (car.status === 'reserved') t += '<span class="tag tag-reserved">Reserved</span>';
    if (car.status === 'sold') t += '<span class="tag tag-sold">Sold</span>';
    return t;
  }

  function facts(car) {
    return [car.year, kms(car.km), cap(car.fuel), cap(car.gearbox)].filter(Boolean).join(' · ');
  }

  // ---- Home: list + filters ---------------------------------------------
  var FILTER_DEFS = {
    make: { label: 'Make', type: 'select', options: function () { return unique('make'); } },
    price: { label: 'Max price', type: 'select', options: function () { return steps('price', [8000, 10000, 12000, 14000, 16000, 18000, 20000, 25000, 30000], euro); } },
    year: { label: 'From year', type: 'select', options: function () { return steps('year', range(2010, new Date().getFullYear()), String).reverse(); } },
    km: { label: 'Max km', type: 'select', options: function () { return steps('km', [30000, 50000, 75000, 100000, 125000, 150000], kms); } },
    fuel: { label: 'Fuel', type: 'select', options: function () { return unique('fuel').map(function (o) { return [o[0], cap(o[1])]; }); } },
    gearbox: { label: 'Gearbox', type: 'select', options: function () { return unique('gearbox').map(function (o) { return [o[0], cap(o[1])]; }); } },
    status: { label: 'Status', type: 'select', options: function () { return [['available', 'Available'], ['reserved', 'Reserved']]; } }
  };

  function range(a, b) { var r = []; for (var i = a; i <= b; i++) r.push(i); return r; }
  function listed() { return cars.filter(function (c) { return c.status !== 'sold'; }); }
  function unique(field) {
    var seen = {};
    listed().forEach(function (c) { if (c[field]) seen[c[field]] = true; });
    return Object.keys(seen).sort().map(function (v) { return [v, v]; });
  }
  function steps(field, values, fmt) {
    var vals = listed().map(function (c) { return c[field]; }).filter(function (v) { return v != null; });
    if (!vals.length) return [];
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    return values.filter(function (v) {
      return field === 'year' ? v >= min && v <= max : v >= min && v < max;
    }).map(function (v) { return [String(v), fmt(v)]; });
  }

  function matches(c) {
    if (c.status === 'sold') return false;
    if (filters.make && c.make !== filters.make) return false;
    if (filters.price && !(c.price != null && c.price <= +filters.price)) return false;
    if (filters.year && !(c.year != null && c.year >= +filters.year)) return false;
    if (filters.km && !(c.km != null && c.km <= +filters.km)) return false;
    if (filters.fuel && c.fuel !== filters.fuel) return false;
    if (filters.gearbox && c.gearbox !== filters.gearbox) return false;
    if (filters.status && c.status !== filters.status) return false;
    return true;
  }

  var SORTS = {
    'default': ['Our order', null],
    'best': ['Best deal', function (a, b) { return dealScore(b) - dealScore(a); }],
    'price-asc': ['Price: low to high', function (a, b) { return (a.price || 0) - (b.price || 0); }],
    'price-desc': ['Price: high to low', function (a, b) { return (b.price || 0) - (a.price || 0); }],
    'year-desc': ['Newest first', function (a, b) { return (b.year || 0) - (a.year || 0); }],
    'km-asc': ['Lowest km', function (a, b) { return (a.km || 0) - (b.km || 0); }]
  };

  function dealScore(c) { return c.deal && c.deal.score != null ? c.deal.score : -1; }

  // Today's picks: the 6 folders in index.md, or else the 6 highest scores.
  var pickFolders = [];
  function picks() {
    var list;
    if (pickFolders.length === 6) {
      list = pickFolders.map(function (f) { return cars.filter(function (c) { return c.folder === f; })[0]; })
        .filter(function (c) { return c && c.status !== 'sold'; });
    } else {
      list = cars.filter(function (c) { return c.status === 'available' && dealScore(c) >= 0; })
        .sort(function (a, b) { return dealScore(b) - dealScore(a); }).slice(0, 6);
    }
    return list;
  }

  function selectHtml(name, label, options, value, anyText) {
    return '<label class="field"><span>' + esc(label) + '</span><select data-filter="' + name + '">' +
      (anyText ? '<option value="">' + esc(anyText) + '</option>' : '') +
      options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (String(value) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select></label>';
  }

  function card(c) {
    var img = c.photos.length
      ? '<img src="' + photoUrl(c, c.photos[0].file) + '" alt="' + esc(c.title) + '" loading="lazy">'
      : drawing(c);
    return '<a class="card" href="#car/' + encodeURIComponent(c.folder) + '">' +
      '<div class="card-media">' + img + '</div>' +
      '<div class="card-body">' +
        '<div class="card-tags">' + tags(c) + '</div>' +
        '<h3>' + esc(c.title) + '</h3>' +
        '<p class="card-facts">' + esc(facts(c)) + '</p>' +
        '<p class="card-town">' + esc(c.town) + '</p>' +
        '<div class="card-foot"><span class="card-price">' + esc(euro(c.price)) + '</span>' + badge(c) + '</div>' +
        (c.deal && c.deal.score != null ? '<p class="card-reason">' + esc(c.deal.reason) + '</p>' : '') +
      '</div></a>';
  }

  function renderHome() {
    var d = site.data;
    var enabled = (Array.isArray(d.filters) && d.filters.length ? d.filters : Object.keys(FILTER_DEFS))
      .filter(function (f) { return FILTER_DEFS[f]; });

    var controls = enabled.map(function (f) {
      var def = FILTER_DEFS[f];
      return selectHtml(f, def.label, def.options(), filters[f], 'Any');
    }).join('');
    controls += selectHtml('sort', 'Sort', Object.keys(SORTS).map(function (k) { return [k, SORTS[k][0]]; }), filters.sort, null);

    app.innerHTML =
      '<section class="hero">' +
        '<h1>' + esc(str(d.title) || 'NordDeals') + '</h1>' +
        '<p class="tagline">' + esc(str(d.tagline)) + '</p>' +
        '<div class="intro">' + html(paras(site.body)) + '</div>' +
      '</section>' +
      (function () {
        var p = picks();
        return p.length ? '<section class="picks"><h2>Today\'s picks</h2><div class="cards">' + p.map(card).join('') + '</div></section>' : '';
      })() +
      '<h2 class="list-title">All cars</h2>' +
      '<section class="filters" aria-label="Filters">' + controls +
        '<button type="button" class="reset" id="reset">Clear filters</button>' +
      '</section>' +
      '<p class="count" id="count" aria-live="polite"></p>' +
      '<section class="cards" id="cards"></section>';

    app.querySelectorAll('select[data-filter]').forEach(function (s) {
      s.addEventListener('change', function () { filters[s.getAttribute('data-filter')] = s.value; renderCards(); });
    });
    document.getElementById('reset').addEventListener('click', function () {
      Object.keys(filters).forEach(function (k) { filters[k] = k === 'sort' ? 'default' : ''; });
      renderHome();
    });
    renderCards();
  }

  function renderCards() {
    var list = cars.filter(matches);
    var sorter = SORTS[filters.sort] && SORTS[filters.sort][1];
    if (sorter) list = list.slice().sort(sorter);
    document.getElementById('count').textContent = list.length === 1 ? '1 car' : list.length + ' cars';
    document.getElementById('cards').innerHTML = list.length
      ? list.map(card).join('')
      : '<p class="empty">No cars match these filters. Try clearing one.</p>';
  }

  // ---- Car page ----------------------------------------------------------
  function renderCar(folder) {
    var c = cars.filter(function (x) { return x.folder === folder; })[0];
    if (!c) {
      app.innerHTML = '<p class="back"><a href="#">← All cars</a></p><p class="empty">This car is not here. It may have been removed.</p>';
      return;
    }
    var media = c.photos.length
      ? '<div class="gallery">' + c.photos.map(function (p) {
          return '<figure><img src="' + photoUrl(c, p.file) + '" alt="' + esc(p.caption || c.title) + '">' +
            (p.caption ? '<figcaption>' + esc(p.caption) + '</figcaption>' : '') + '</figure>';
        }).join('') + '</div>'
      : '<div class="gallery gallery-empty">' + drawing(c) + '<p>No photos yet.</p></div>';

    var rows = [
      ['Year', c.year], ['Mileage', kms(c.km)], ['Fuel', cap(c.fuel)], ['Gearbox', cap(c.gearbox)],
      ['Power', c.power], ['Town', c.town + (c.plz ? ' (' + c.plz + ')' : '')],
      ['Seller', c.seller === 'dealer' ? 'Dealer' : c.seller === 'private' ? 'Private seller' : ''],
      ['Last checked', c.seen]
    ].filter(function (r) { return r[1]; });

    var history = c.history.length
      ? '<section class="history"><h2>Price history</h2><ol>' + c.history.map(function (h) {
          return '<li><span class="h-date">' + esc(h.date) + '</span><span class="h-price">' + esc(euro(h.price)) + '</span>' +
            (h.note ? '<span class="h-note">' + esc(h.note) + '</span>' : '') + '</li>';
        }).join('') + '</ol></section>'
      : '';

    var d = c.deal;
    var scoreBox = '<section class="score-box">' + badge(c, true) +
      (d && d.score != null
        ? '<p class="score-reason">' + esc(d.reason) + '</p>' +
          '<ul class="score-parts"><li>Price compared with similar cars: ' + d.base + '</li>' +
          d.bonuses.map(function (b) { return '<li>' + esc(b.name) + ': +' + b.points + '</li>'; }).join('') +
          (d.bonuses.length && d.bonus < d.bonuses.reduce(function (s, b) { return s + b.points; }, 0) ? '<li>Bonuses are capped at +' + d.bonus + '</li>' : '') +
          '</ul>' +
          '<p class="score-how">Similar cars: same make, model and fuel, ' +
          (d.widened ? 'year within 2 and mileage within 40,000 km' : 'year within 1 and mileage within 25,000 km') + '.</p>'
        : '<p class="score-reason">We need at least 5 similar cars to compare the price. There are not enough yet.</p>') +
      '</section>';

    var ad = c.sample
      ? '<p class="note">This is a sample car. There is no real ad behind it.</p>'
      : (c.link ? '<p><a class="button" href="' + esc(c.link) + '" target="_blank" rel="noopener nofollow">See the original ad</a></p>' : '');

    app.innerHTML =
      '<p class="back"><a href="#">← All cars</a></p>' +
      '<article class="car">' +
        media +
        '<div class="car-main">' +
          '<div class="card-tags">' + tags(c) + '</div>' +
          '<h1>' + esc(c.title) + '</h1>' +
          '<p class="car-price">' + esc(euro(c.price)) + '</p>' +
          scoreBox +
          saveButton(c) +
          '<p class="summary">' + inline(c.summary) + '</p>' +
          '<dl class="facts">' + rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>' +
          html(c.more) +
          ad +
        '</div>' +
      '</article>' + history;
    document.title = c.title + ' · NordDeals';
    wireSave(c);
    onOpenCar(c);
  }

  // ---- Game --------------------------------------------------------------
  var G = window.NordGame;
  var game = G ? G.load() : null;
  var round = null; // { cars, i, guesses, range, answered }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function isGreat(c) {
    if (!c.deal || c.deal.score == null || !window.NordScore) return false;
    var labels = window.NordScore.parseLabels(site.data.labels);
    var top = labels.length ? Math.max.apply(null, labels.map(function (l) { return l.min; })) : 80;
    return c.deal.score >= top;
  }

  function levels() { return G.parseLevels(site.data.levels); }

  function updatePlayLink() {
    var a = document.getElementById('play-link');
    if (a && game) a.textContent = 'Play · ' + group(game.points) + ' pts';
  }

  var toastTimer = null;
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function keep(r, msg) {
    game = r.state;
    G.save(game);
    updatePlayLink();
    if (r.earned && msg) toast('+' + r.earned + ' points · ' + msg);
  }

  function onOpenCar(c) {
    if (!G) return;
    keep(G.openCar(game, c.folder, isGreat(c), today()), 'Great deal spotted');
  }

  function saveButton(c) {
    if (!G) return '';
    var on = !!game.saved[c.folder];
    return '<button type="button" class="save' + (on ? ' on' : '') + '" id="save" aria-pressed="' + on + '">' +
      (on ? '★ Saved' : '☆ Save this car') + '</button>';
  }

  function wireSave(c) {
    var b = document.getElementById('save');
    if (!b) return;
    b.addEventListener('click', function () {
      keep(G.toggleSave(game, c.folder), 'Car saved');
      b.outerHTML = saveButton(c);
      wireSave(c);
    });
  }

  function progressHtml() {
    var lv = G.levelFor(game.points, levels());
    var cur = lv.current, next = lv.next;
    var pct = next ? Math.round(((game.points - (cur ? cur.min : 0)) / (next.min - (cur ? cur.min : 0))) * 100) : 100;
    var streak = G.currentStreak(game, today());
    var badges = G.parseBadges(site.data.badges);
    var saved = cars.filter(function (c) { return game.saved[c.folder]; });
    return '<section class="progress">' +
        '<div class="stats">' +
          '<div><span class="stat-num">' + group(game.points) + '</span><span class="stat-label">points</span></div>' +
          '<div><span class="stat-num">' + esc(cur ? cur.name : '–') + '</span><span class="stat-label">level</span></div>' +
          '<div><span class="stat-num">' + streak + '</span><span class="stat-label">day streak' + (game.bestStreak > 1 ? ' (best ' + game.bestStreak + ')' : '') + '</span></div>' +
          '<div><span class="stat-num">' + group(game.bestRound) + '</span><span class="stat-label">best round</span></div>' +
        '</div>' +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
        '<p class="bar-note">' + (next ? group(next.min - game.points) + ' points to ' + esc(next.name) + '.' : 'Top level reached.') + '</p>' +
        (badges.length ? '<h3>Badges</h3><ul class="badges">' + badges.map(function (b) {
          var has = G.hasBadge(game, b.id);
          return '<li class="' + (has ? 'has' : '') + '"><strong>' + (has ? '✓ ' : '') + esc(b.name) + '</strong><span>' + esc(b.text) + '</span></li>';
        }).join('') + '</ul>' : '') +
        '<h3>How to earn points</h3>' +
        '<ul class="how"><li>Guess the price: within 5% = 100, within 10% = 60, within 20% = 25.</li>' +
        '<li>Open a Great deal: +10 (once per car).</li><li>Save a car: +5 (once per car).</li>' +
        '<li>Open at least one car a day to keep your streak.</li></ul>' +
        '<p class="note">Points stay in this browser only. No account, nothing is sent anywhere.</p>' +
        (saved.length ? '<h3>Saved cars</h3><div class="cards">' + saved.map(card).join('') + '</div>' : '') +
      '</section>';
  }

  function renderPlay() {
    document.title = 'Play · NordDeals';
    if (!G) {
      app.innerHTML = '<p class="back"><a href="#">← All cars</a></p><p class="empty">The game did not load. The car list still works.</p>';
      return;
    }
    app.innerHTML = '<p class="back"><a href="#">← All cars</a></p>' +
      '<h1 class="play-title">Guess the price</h1>' +
      '<div class="play">' +
        '<section class="guess" id="guess"></section>' +
        '<div id="progress"></div>' +
      '</div>';
    drawProgress();
    drawGuess();
  }

  function drawProgress() {
    var p = document.getElementById('progress');
    if (p) p.innerHTML = progressHtml();
  }

  function startRound() {
    var list = G.pickRound(cars);
    round = { cars: list, i: 0, guesses: [], range: G.sliderRange(cars), answered: false };
  }

  function drawGuess() {
    var box = document.getElementById('guess');
    if (!box) return;
    // Back from "See this car": skip the car already answered.
    if (round && round.guesses.length > round.i) round.i = round.guesses.length;

    if (!round) {
      box.innerHTML = '<p>We show you a car without its price. Move the slider to your guess. ' +
        'Ten cars per round; the closer you are, the more points you get.</p>' +
        (G.pickRound(cars).length ? '<button type="button" class="button" id="start">Start a round</button>'
          : '<p class="empty">There are no cars with a price yet.</p>');
      var s = document.getElementById('start');
      if (s) s.addEventListener('click', function () { startRound(); drawGuess(); });
      return;
    }

    if (round.i >= round.cars.length) {
      var r = G.finishRound(game, round.guesses);
      game = r.state; G.save(game); updatePlayLink();
      box.innerHTML = '<h2>Round finished</h2><p class="round-total">' + group(r.total) + ' points</p>' +
        '<ol class="round-list">' + round.guesses.map(function (g) {
          return '<li><span>' + esc(g.car.title) + '</span><span>' + esc(euro(g.car.price)) + '</span><span>+' + g.points + '</span></li>';
        }).join('') + '</ol>' +
        '<button type="button" class="button" id="again">Play again</button>';
      round = null;
      document.getElementById('again').addEventListener('click', function () { startRound(); drawGuess(); });
      drawProgress();
      return;
    }

    var c = round.cars[round.i];
    var rg = round.range;
    var mid = Math.round((rg.min + rg.max) / 2 / rg.step) * rg.step;
    var img = c.photos.length ? '<img src="' + photoUrl(c, c.photos[0].file) + '" alt="' + esc(c.title) + '">' : drawing(c);
    box.innerHTML =
      '<p class="round-step">Car ' + (round.i + 1) + ' of ' + round.cars.length +
        ' · ' + group(round.guesses.reduce(function (s, g) { return s + g.points; }, 0)) + ' points so far</p>' +
      '<div class="guess-car">' +
        '<div class="card-media">' + img + '</div>' +
        '<div><div class="card-tags">' + tags(c).replace(/<span class="tag tag-drop">[^<]*<\/span>/, '') + '</div>' +
        '<h2>' + esc(c.title) + '</h2>' +
        '<p class="card-facts">' + esc(facts(c)) + '</p>' +
        '<p class="card-town">' + esc(c.town) + (c.seller === 'private' ? ' · Private seller' : c.seller === 'dealer' ? ' · Dealer' : '') + '</p></div>' +
      '</div>' +
      '<label class="slider"><span>Your guess: <output id="guess-out">' + euro(mid) + '</output></span>' +
        '<input type="range" id="guess-in" min="' + rg.min + '" max="' + rg.max + '" step="' + rg.step + '" value="' + mid + '">' +
        '<span class="slider-ends"><span>' + euro(rg.min) + '</span><span>' + euro(rg.max) + '</span></span>' +
      '</label>' +
      '<div id="answer"><button type="button" class="button" id="lock">Guess</button></div>';

    var input = document.getElementById('guess-in');
    var out = document.getElementById('guess-out');
    input.addEventListener('input', function () { out.textContent = euro(+input.value); });
    document.getElementById('lock').addEventListener('click', function () {
      var guess = +input.value;
      var pts = G.guessPoints(guess, c.price);
      // One decimal, so "10.4% under" does not look like the 10% band.
      var off = Math.round(Math.abs(guess - c.price) / c.price * 1000) / 10;
      round.guesses.push({ car: c, guess: guess, points: pts });
      input.disabled = true;
      var last = round.i + 1 >= round.cars.length;
      document.getElementById('answer').innerHTML =
        '<div class="result ' + (pts ? 'hit' : 'miss') + '">' +
          '<p><strong>' + esc(euro(c.price)) + '</strong> · you were ' + (off === 0 ? 'spot on' : off + '% ' + (guess > c.price ? 'over' : 'under')) +
          ' · <strong>+' + pts + ' points</strong></p>' +
          '<p>' + badge(c) + (c.status === 'sold' ? ' <span class="tag tag-sold">Sold</span>' : '') +
          ' <a href="#car/' + encodeURIComponent(c.folder) + '">See this car</a></p>' +
        '</div>' +
        '<button type="button" class="button" id="next">' + (last ? 'See the result' : 'Next car') + '</button>';
      document.getElementById('next').addEventListener('click', function () { round.i++; drawGuess(); });
      document.getElementById('next').focus();
    });
  }

  // ---- Router ------------------------------------------------------------
  function route() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    var m = h.match(/^car\/(.+)$/);
    if (h === 'play') {
      if (!document.querySelector('.car') && !document.querySelector('.play')) listScroll = window.scrollY;
      renderPlay();
      window.scrollTo(0, 0);
    } else if (m) {
      if (!document.querySelector('.car') && !document.querySelector('.play')) listScroll = window.scrollY;
      renderCar(m[1]);
      window.scrollTo(0, 0);
    } else {
      document.title = (str(site.data.title) || 'NordDeals') + ' · Draft';
      renderHome();
      window.scrollTo(0, listScroll);
    }
  }

  // ---- Checks ------------------------------------------------------------
  var REQUIRED = ['title', 'make', 'model', 'year', 'km', 'price', 'fuel', 'plz', 'town', 'link'];
  var ALLOWED = {
    fuel: ['petrol', 'diesel', 'hybrid', 'electric', 'lpg', 'other'],
    gearbox: ['manual', 'automatic'],
    seller: ['dealer', 'private'],
    status: ['available', 'reserved', 'sold']
  };

  function checkCar(c) {
    var d = c.data;
    var where = 'Car "' + c.folder + '": ';
    REQUIRED.forEach(function (f) {
      if (d[f] === undefined || d[f] === '' || Array.isArray(d[f])) warn(where + 'missing ' + f + '.');
    });
    Object.keys(ALLOWED).forEach(function (f) {
      if (d[f] && !Array.isArray(d[f]) && ALLOWED[f].indexOf(d[f]) < 0) warn(where + 'unknown ' + f + ' "' + d[f] + '".');
    });
    ['year', 'km', 'price'].forEach(function (f) {
      if (d[f] && !/^\d+$/.test(String(d[f]))) warn(where + f + ' should be a plain number.');
    });
    if (c.plz && region.length && !region.some(function (p) { return c.plz.indexOf(p) === 0; })) {
      warn(where + 'postcode ' + c.plz + ' is outside the region.');
    }
    if (d.map && !Array.isArray(d.map) && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(d.map)) warn(where + 'map should be "latitude, longitude".');
    for (var i = 1; i < c.history.length; i++) {
      if (c.history[i].date > c.history[i - 1].date) { warn(where + 'price history should have the newest entry on top.'); break; }
    }
    return Promise.all(c.photos.map(function (p) {
      return fetch(photoUrl(c, p.file), { method: 'HEAD', cache: 'no-cache' })
        .then(function (r) { if (!r.ok) warn(where + 'photo ' + p.file + ' does not load.'); })
        .catch(function () { warn(where + 'photo ' + p.file + ' does not load.'); });
    }));
  }

  function showCheck() {
    var box = document.createElement('div');
    box.className = 'check-box ' + (warnings.length ? 'bad' : 'ok');
    box.innerHTML = warnings.length
      ? '<strong>' + warnings.length + ' warning' + (warnings.length > 1 ? 's' : '') + '</strong><ul>' +
        warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>'
      : '<strong>✓ All good</strong>';
    box.setAttribute('data-check', warnings.length ? 'warnings' : 'ok');
    document.body.appendChild(box);
  }

  // ---- Start -------------------------------------------------------------
  Promise.all([
    load('content/site.md').catch(function (e) { warn(e.message); return null; }),
    load('content/index.md').catch(function (e) { warn(e.message); return null; })
  ]).then(function (res) {
    if (res[0]) site = res[0];
    var s = site.data;
    if (res[0]) {
      ['title', 'tagline', 'region'].forEach(function (f) {
        if (!s[f] || (Array.isArray(s[f]) && !s[f].length)) warn('site.md: missing ' + f + '.');
      });
    }
    region = (Array.isArray(s.region) ? s.region : String(s.region || '').split(','))
      .map(function (p) { return p.trim(); }).filter(Boolean);

    var index = res[1] ? res[1].data : {};
    var folders = Array.isArray(index.cars) ? index.cars : [];
    var picks = Array.isArray(index.picks) ? index.picks : [];
    if (picks.length && picks.length !== 6) warn('index.md: picks needs exactly 6 cars (has ' + picks.length + ').');
    picks.forEach(function (p) { if (folders.indexOf(p) < 0) warn('index.md: pick "' + p + '" is not in the cars list.'); });
    pickFolders = picks;

    return Promise.all(folders.map(function (folder) {
      return load('content/cars/' + folder + '/car.md')
        .then(function (md) { return toCar(folder, md); })
        .catch(function (e) { warn(e.message); return null; });
    }));
  }).then(function (list) {
    cars = list.filter(Boolean);
    if (window.NordScore) {
      // Sold cars still count as similar cars.
      cars.forEach(function (c) { c.deal = window.NordScore.score(c, cars, { labels: site.data.labels }); });
    } else {
      warn('assets/score.js did not load: no deal scores.');
    }
    if (G) {
      if (!G.parseLevels(site.data.levels).length) warn('site.md: no levels for the game.');
      G.parseBadges(site.data.badges).forEach(function (b) {
        if (!G.BADGE_TESTS[b.id]) warn('site.md: unknown badge "' + b.id + '" (known: ' + Object.keys(G.BADGE_TESTS).join(', ') + ').');
      });
    } else {
      warn('assets/game.js did not load: no game.');
    }
    updatePlayLink();
    route();
    window.addEventListener('hashchange', route);
    if (CHECK) return Promise.all(cars.map(checkCar)).then(showCheck);
  });
})();
