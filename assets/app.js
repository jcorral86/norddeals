/* NordDeals: reads content/*.md and draws the page. No build step, no dependencies. */
(function () {
  'use strict';

  var CHECK = /[?&]check\b/.test(location.search);
  var warnings = [];

  function warn(msg) { warnings.push(msg); }

  // ---- Simple .md reader -------------------------------------------------
  // Front matter between --- lines: "key: value" and lists ("key:" then "  - item").
  function parseMd(text) {
    text = text.replace(/\r\n?/g, '\n');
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

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Paragraphs with **bold**, *italics* and [links](https://...).
  function inline(s) {
    return escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  }

  function paragraphs(body) {
    return body.split(/\n{2,}/).filter(function (p) { return p.trim() && !/^#/.test(p.trim()); })
      .map(function (p) { return '<p>' + inline(p.trim().replace(/\n/g, ' ')) + '</p>'; }).join('');
  }

  function load(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' did not load (' + r.status + ')');
      return r.text();
    }).then(parseMd);
  }

  // ---- Checks ------------------------------------------------------------
  var REQUIRED = ['title', 'make', 'model', 'year', 'km', 'price', 'fuel', 'plz', 'town', 'link'];
  var FUELS = ['petrol', 'diesel', 'hybrid', 'electric', 'lpg', 'other'];

  function checkCar(folder, car, region) {
    var d = car.data;
    var where = 'Car "' + folder + '": ';
    REQUIRED.forEach(function (f) {
      if (d[f] === undefined || d[f] === '' || Array.isArray(d[f])) warn(where + 'missing ' + f + '.');
    });
    if (d.fuel && FUELS.indexOf(d.fuel) < 0) warn(where + 'unknown fuel "' + d.fuel + '".');
    if (d.plz && region.length && !region.some(function (p) { return String(d.plz).indexOf(p) === 0; })) {
      warn(where + 'postcode ' + d.plz + ' is outside the region.');
    }
    var photos = Array.isArray(d.photos) ? d.photos : [];
    return Promise.all(photos.map(function (p) {
      var file = p.split('|')[0].trim();
      return fetch('content/cars/' + folder + '/' + file, { method: 'HEAD', cache: 'no-cache' })
        .then(function (r) { if (!r.ok) warn(where + 'photo ' + file + ' does not load.'); })
        .catch(function () { warn(where + 'photo ' + file + ' does not load.'); });
    }));
  }

  function showCheck() {
    var box = document.createElement('div');
    box.className = 'check-box ' + (warnings.length ? 'bad' : 'ok');
    if (warnings.length) {
      box.innerHTML = '<strong>' + warnings.length + ' warning' + (warnings.length > 1 ? 's' : '') + '</strong><ul>' +
        warnings.map(function (w) { return '<li>' + escapeHtml(w) + '</li>'; }).join('') + '</ul>';
    } else {
      box.innerHTML = '<strong>✓ All good</strong>';
    }
    box.setAttribute('data-check', warnings.length ? 'warnings' : 'ok');
    document.body.appendChild(box);
  }

  // ---- Start -------------------------------------------------------------
  Promise.all([
    load('content/site.md').catch(function (e) { warn(e.message); return null; }),
    load('content/index.md').catch(function (e) { warn(e.message); return null; })
  ]).then(function (res) {
    var site = res[0], index = res[1];
    var region = [];

    if (site) {
      var s = site.data;
      ['title', 'tagline', 'region'].forEach(function (f) {
        if (!s[f] || (Array.isArray(s[f]) && !s[f].length)) warn('site.md: missing ' + f + '.');
      });
      if (s.title) {
        document.getElementById('site-title').textContent = s.title;
        document.title = s.title + ' · Draft';
      }
      if (s.tagline) document.getElementById('site-tagline').textContent = s.tagline;
      document.getElementById('site-intro').innerHTML = paragraphs(site.body);
      region = (Array.isArray(s.region) ? s.region : String(s.region || '').split(','))
        .map(function (p) { return p.trim(); }).filter(Boolean);
    }

    var cars = index && Array.isArray(index.data.cars) ? index.data.cars : [];
    var picks = index && Array.isArray(index.data.picks) ? index.data.picks : [];
    if (picks.length && picks.length !== 6) warn('index.md: picks needs exactly 6 cars (has ' + picks.length + ').');

    if (!CHECK) return;
    return Promise.all(cars.map(function (folder) {
      return load('content/cars/' + folder + '/car.md')
        .then(function (car) { return checkCar(folder, car, region); })
        .catch(function (e) { warn(e.message); });
    }));
  }).then(function () {
    if (CHECK) showCheck();
  });
})();
