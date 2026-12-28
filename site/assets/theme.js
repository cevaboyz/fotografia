// Day/night theme, kept in step with the main site: same localStorage key and the same
// rule (dark between sunset and sunrise of the visitor's time zone, unless they chose
// otherwise until the next change). A classic blocking script, so the class is set
// before the first paint. No dependencies.
(function () {
  'use strict';
  var KEY = 'theme-override';
  var root = document.documentElement;

  // Rough coordinates for common time zones; otherwise longitude from the UTC offset.
  var ZONES = {
    'Europe/Rome': [41.9, 12.5],
    'Europe/London': [51.5, -0.1],
    'Europe/Paris': [48.86, 2.35],
    'Europe/Berlin': [52.52, 13.4],
    'Europe/Madrid': [40.42, -3.7],
    'Europe/Zurich': [47.37, 8.54],
    'Europe/Vienna': [48.21, 16.37],
    'Europe/Amsterdam': [52.37, 4.9],
    'Europe/Stockholm': [59.33, 18.07],
    'Europe/Athens': [37.98, 23.73],
    'America/New_York': [40.71, -74.0],
    'America/Chicago': [41.88, -87.63],
    'America/Los_Angeles': [34.05, -118.24],
    'America/Sao_Paulo': [-23.55, -46.63],
    'Asia/Tokyo': [35.68, 139.69],
    'Asia/Shanghai': [31.23, 121.47],
    'Asia/Kolkata': [28.61, 77.21],
    'Australia/Sydney': [-33.87, 151.21],
  };

  function coords() {
    var tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {
      /* very old browser: fall through to the offset */
    }
    if (ZONES[tz]) return ZONES[tz];
    var lon = -new Date().getTimezoneOffset() / 4;
    return [tz.indexOf('Australia') === 0 || tz.indexOf('America/Argentina') === 0 ? -30 : 42, lon];
  }

  // Standard sunrise equation (same constants as the main site).
  var rad = Math.PI / 180;
  var dayMs = 864e5;
  var J1970 = 2440588;
  var J2000 = 2451545;
  var J0 = 0.0009;
  var obliquity = rad * 23.4397;
  function sunTimes(date, lat, lng) {
    var lw = rad * -lng;
    var phi = rad * lat;
    var d = date.valueOf() / dayMs - 0.5 + J1970 - J2000;
    var n = Math.round(d - J0 - lw / (2 * Math.PI));
    var ds = J0 + lw / (2 * Math.PI) + n;
    var M = rad * (357.5291 + 0.98560028 * ds);
    var C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    var L = M + C + rad * 102.9372 + Math.PI;
    var dec = Math.asin(Math.sin(obliquity) * Math.sin(L));
    var noon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    var cosW = (Math.sin(-0.833 * rad) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosW < -1 || cosW > 1) return null; // polar day or night
    var w = Math.acos(cosW);
    var set = J2000 + J0 + (w + lw) / (2 * Math.PI) + n + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    var fromJulian = function (j) {
      return new Date((j + 0.5 - J1970) * dayMs);
    };
    return { rise: fromJulian(noon - (set - noon)), set: fromJulian(set) };
  }

  function solar(now) {
    var c = coords();
    var today = sunTimes(now, c[0], c[1]);
    if (!today) {
      var h = now.getHours();
      var day = h >= 7 && h < 19;
      var next = new Date(now);
      next.setHours(day ? 19 : 7, 0, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      return { night: !day, next: next.getTime() };
    }
    if (now < today.rise) return { night: true, next: today.rise.getTime() };
    if (now < today.set) return { night: false, next: today.set.getTime() };
    var tomorrow = sunTimes(new Date(now.getTime() + dayMs), c[0], c[1]);
    return { night: true, next: tomorrow ? tomorrow.rise.getTime() : now.getTime() + 12 * 36e5 };
  }

  function readOverride(now) {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && (o.mode === 'dark' || o.mode === 'light') && now < o.until) return o;
      if (o) localStorage.removeItem(KEY);
    } catch (e) {
      /* storage blocked or corrupt value: behave as "no override" */
    }
    return null;
  }

  var api = {
    isNight: function () {
      return root.classList.contains('dark');
    },
  };

  function apply() {
    var now = new Date();
    var s = solar(now);
    var o = readOverride(now.getTime());
    var night = o ? o.mode === 'dark' : s.night;
    root.classList.toggle('dark', night);
    root.dataset.themeSource = o ? 'manual' : 'auto';
    // The colour of the page and of the browser's bar is left to app.js: its finder is a dark room at any hour,
    // and only the contact sheet follows day and night.
  }

  api.toggle = function () {
    var mode = api.isNight() ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode: mode, until: solar(new Date()).next }));
    } catch (e) {
      // Storage unavailable (private mode): still switch for this page view.
      root.classList.toggle('dark', mode === 'dark');
      return mode;
    }
    apply();
    return mode;
  };

  window.__theme = api;
  root.classList.remove('no-js');
  root.classList.add('js');
  apply();
  // The page is about to open on the contact sheet (app.js decides the same way): by day its first paint is already the
  // light table, instead of a dark page that turns light.
  var sheet = location.hash.indexOf('#foto=') !== 0 || Boolean(history.state && history.state.sheet);
  root.classList.toggle('is-table', sheet && !api.isNight());
})();
