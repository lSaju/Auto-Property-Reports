/**
 * Small numeric, date and text helpers shared by the engine, the texts and the report.
 * Pure functions: they run unchanged in Apps Script, in the Node tests and in the demo.
 */

var DAY_MS = 86400000;

function isNum_(x) { return typeof x === 'number' && isFinite(x); }

/** Loose number parsing: '', null and junk become NaN. */
function num_(x) {
  if (x === null || x === undefined || x === '') return NaN;
  if (typeof x === 'number') return x;
  if (typeof x === 'boolean') return x ? 1 : 0;
  var n = Number(String(x).trim());
  return isNaN(n) ? NaN : n;
}

function isBlank_(x) { return x === null || x === undefined || x === '' || (typeof x === 'number' && isNaN(x)); }
function clamp_(x, lo, hi) { return Math.min(Math.max(x, lo), hi); }
function sum_(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
function round_(x, nd) { var f = Math.pow(10, nd || 0); return Math.round(x * f) / f; }
/** Rounds to the nearest multiple of 10^k (round_(123456, -3) -> 123000). */
function roundTo_(x, k) { var f = Math.pow(10, k); return Math.round(x / f) * f; }

function median_(arr) {
  var a = arr.filter(isNum_).sort(function (x, y) { return x - y; });
  if (!a.length) return NaN;
  var h = Math.floor(a.length / 2);
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}

function weightedMean_(x, w) {
  var p = 0, s = 0;
  for (var i = 0; i < x.length; i++) { p += x[i] * w[i]; s += w[i]; }
  return p / s;
}

/** Linear interpolation of x over the increasing points xp -> fp (like numpy.interp). */
function interp_(x, xp, fp) {
  var n = xp.length;
  if (n === 1 || x <= xp[0]) return fp[0];
  if (x >= xp[n - 1]) return fp[n - 1];
  var lo = 0, hi = n - 1;
  while (hi - lo > 1) { var m = (lo + hi) >> 1; if (xp[m] <= x) lo = m; else hi = m; }
  if (xp[lo + 1] === xp[lo]) return fp[lo + 1];
  return fp[lo] + (fp[lo + 1] - fp[lo]) * (x - xp[lo]) / (xp[lo + 1] - xp[lo]);
}

/**
 * Weighted quantiles: each value sits at the centre of its weight on the cumulative axis,
 * and the quantile is interpolated between them. Ignores non-finite values and zero weights.
 */
function weightedQuantiles_(values, weights, qs) {
  var pts = [];
  for (var i = 0; i < values.length; i++) {
    if (isNum_(values[i]) && isNum_(weights[i]) && weights[i] > 0) pts.push([values[i], weights[i]]);
  }
  if (!pts.length) return qs.map(function () { return NaN; });
  pts.sort(function (a, b) { return a[0] - b[0]; });
  var total = sum_(pts.map(function (p) { return p[1]; })), acc = 0;
  var cum = pts.map(function (p) { acc += p[1]; return (acc - 0.5 * p[1]) / total; });
  var vs = pts.map(function (p) { return p[0]; });
  return qs.map(function (q) { return interp_(q, cum, vs); });
}

/** Great-circle distance in metres. */
function distanceM_(lat1, lon1, lat2, lon2) {
  var R = Math.PI / 180;
  var s1 = Math.sin((lat2 - lat1) * R / 2), s2 = Math.sin((lon2 - lon1) * R / 2);
  var a = s1 * s1 + Math.cos(lat1 * R) * Math.cos(lat2 * R) * s2 * s2;
  return 6371000 * 2 * Math.asin(Math.sqrt(clamp_(a, 0, 1)));
}

/** Array.sort is stable in V8, but the old Rhino runtime was not: keep it explicit. */
function stableSort_(arr, cmp) {
  return arr.map(function (v, i) { return [v, i]; })
    .sort(function (a, b) { return cmp(a[0], b[0]) || a[1] - b[1]; })
    .map(function (p) { return p[0]; });
}

function copy_(o) { var r = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }

// ---------------------------------------------------------------------------
// Dates (ISO strings 'YYYY-MM-DD' in, milliseconds UTC inside)
// ---------------------------------------------------------------------------

function parseDate_(s) {
  if (isBlank_(s)) return NaN;
  if (typeof s === 'number') return s;
  if (s instanceof Date) return s.getTime();
  var t = String(s).trim();
  // Only ISO dates (what BigQuery and the sheets return): '07/12/2026' is ambiguous (US or European) and is refused
  var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(t);
  if (!m) return NaN;
  var y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return NaN;   // 2026-02-30 is not a date
  var ms = Date.parse(m[4] === undefined ? m[1] + '-' + m[2] + '-' + m[3] + 'T00:00:00Z' : t.replace(' ', 'T') + (m[7] ? '' : 'Z'));
  return isNaN(ms) ? NaN : ms;
}

function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function isoDate_(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate()); }

/** "Now" for the whole run. CONFIG.FIXED_NOW pins it (demo, tests, reproducible reruns). */
function nowMs_() {
  var fixed = (typeof getConfig_ === 'function') ? getConfig_().FIXED_NOW : '';
  return fixed ? parseDate_(fixed) : Date.now();
}
function todayMs_() { var n = new Date(nowMs_()); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()); }
function daysBetween_(fromMs, toMs) { return Math.floor((toMs - fromMs) / DAY_MS); }

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

function esc_(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 'Hello {name}' + {name: 'x'} -> 'Hello x'. Unknown keys stay as they are. */
/**
 * Fills {name} placeholders. {name#singular|plural} picks the form by the value (1 → singular) and puts the
 * value where % is: '{n#% visit|% visits}' → '1 visit' / '3 visits'.
 */
function fill_(tpl, vars) {
  return String(tpl).replace(/\{(\w+)(?:#([^|}]*)\|([^}]*))?\}/g, function (m, k, one, many) {
    if (!Object.prototype.hasOwnProperty.call(vars, k) || vars[k] === null || vars[k] === undefined) return m;
    var v = String(vars[k]);
    return one === undefined ? v : (v === '1' ? one : many).replace(/%/g, v);
  });
}

/** Thousands with the language's separator: 1234567 -> '1,234,567' (en) or '1.234.567' (es). */
function fmtInt_(n, lang) {
  var v = Math.round(Number(n));
  if (!isFinite(v)) return '—';
  var s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'es' ? '.' : ',');
  return (v < 0 ? '-' : '') + s;
}

function fmtPct_(x, lang, nd) {
  var s = Math.abs(x).toFixed(nd === undefined ? 1 : nd);
  return lang === 'es' ? s.replace('.', ',') : s;
}

/**
 * Portal searches by maximum price: steps = [[up to, step], ...] (last "up to" null = no limit).
 * Returns the smallest usual filter that still shows the price (band) and the usual filter just
 * below it (below, null if none): a home at 405,000 shows up for "up to 450,000" but not "up to 400,000".
 * The report's script has the same function (searchBands).
 */
function searchBands_(price, steps) {
  if (!isNum_(price) || price <= 0) return null;
  var start = 0;
  for (var i = 0; i < steps.length; i++) {
    var lim = steps[i][0] === null || steps[i][0] === undefined ? Infinity : steps[i][0], st = steps[i][1];
    if (price <= lim) {
      var band = start + Math.ceil((price - start) / st) * st;
      return { band: band, below: band - st > 0 ? band - st : null };
    }
    start = lim;
  }
  return null;
}

/** Only absolute http(s) links: anything else (javascript:, data:, relative paths) becomes ''. */
function safeUrl_(u) {
  var s = String(u === null || u === undefined ? '' : u).trim();
  return /^https?:\/\/[^\s"'<>`]+$/i.test(s) ? s : '';
}

/** Splits comma-separated e-mails, trims and drops blanks. */
function splitEmails_(v) {
  if (isBlank_(v)) return [];
  return String(v).split(',').map(function (e) { return e.trim(); }).filter(Boolean);
}

function unique_(arr) { var seen = {}; return arr.filter(function (x) { if (seen[x]) return false; seen[x] = true; return true; }); }
