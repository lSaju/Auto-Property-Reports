/**
 * Configuration. Every value has a safe default here; a real deployment overrides them in
 * src/config.js (git-ignored, template in config.example.js), which defines CONFIG_OVERRIDES.
 */

var CONFIG_DEFAULTS_ = {
  COMPANY_NAME: 'Brisa Homes',
  TEAM_NAME: { en: 'Analytics Team', es: 'Equipo de Datos' },
  SUPPORT_EMAIL: 'data@brisahomes.example',

  // Where the data comes from: 'bigquery' in production, 'sample' for the demo and the tests
  DATA_SOURCE: 'sample',
  BQ_PROJECT: 'your-gcp-project',
  BQ_DATASET: 'real_estate',

  // Google Sheets / Drive
  REQUESTS_SHEET_ID: '',          // form responses (tab REQUESTS_TAB)
  REQUESTS_TAB: 'Requests',
  QUEUE_SHEET_ID: '',             // outbox read by n8n (tabs QUEUE_TAB and RUN_LOG_TAB)
  QUEUE_TAB: 'Outbox',
  RUN_LOG_TAB: 'Run log',
  REPORTS_FOLDER_ID: '',          // one sub-folder per day: YYYY-MM-DD
  RETENTION_DAYS: 7,
  DELETE_PERMANENTLY: false,      // true: old day folders are deleted for good (needs the Drive advanced service); false: Drive bin (~30 days)
  OUTBOX_KEEP_DAYS: 30,           // finished (SENT, ERROR) or abandoned (SENDING) outbox rows older than this keep only their audit columns: recipients, subject and body are blanked, addresses in "error" masked

  // n8n sends the e-mails (Gmail node); Apps Script only queues them and pings the webhook
  N8N_WEBHOOK_URL: '',            // must be https
  N8N_WEBHOOK_TOKEN: '',          // better in Script Properties (N8N_WEBHOOK_TOKEN), which take precedence over this file

  // Recipients
  ALLOWED_REQUESTER_DOMAINS: ['brisahomes.example'],   // form requests from any other domain go to the listing agent only
  CC_TEAM_LEAD: true,
  CC_EXCLUDED: [],
  BCC_BY_RECIPIENT: {},
  TEST_MODE: false,               // everything to TEST_EMAIL, no CC/BCC, subject tagged [TEST]
  TEST_EMAIL: 'qa@brisahomes.example',
  TEST_MAX_PROPERTIES: 0,         // >0 and only with TEST_MODE: the first N properties of the sweep
  // Form abuse limits: one report per property and requester per day; at most this many form reports a day (the rest wait for tomorrow)
  MAX_FORM_REPORTS_PER_DAY: 60,
  MAX_FORM_REPORTS_PER_REQUESTER: 15,

  // Proactive sweep: a report goes out when a listing reaches these days without a lead
  SWEEP_FIRST_DAY: 20,            // then every SWEEP_EVERY days after day 30: 31, 61, 91...
  SWEEP_EVERY: 30,

  // Run
  TIMEZONE: 'Europe/Madrid',
  RUN_HOUR: 9,
  BATCH_SECONDS: 270,             // margin under Apps Script's 6-minute limit
  RUN_FORM_REQUESTS: true,
  RUN_SWEEP: true,
  FIXED_NOW: '',                  // 'YYYY-MM-DD' pins "today" (demo and tests)

  // Report
  DEFAULT_LANG: 'en',
  LANGS: ['en', 'es'],
  EDIT_KEY: '',                   // unlocks edit mode in the HTML report (cosmetic, not security; never reuse a real password). Empty: no edit mode. Script Properties (EDIT_KEY) take precedence
  LISTING_LINKS: true,            // "View" links to the live listings in the comparables table (the demo turns them off: its URLs are fictitious)
  LISTING_URL_PATTERN: 'https://portal.example/listing/{id}',   // the main portal's listing page; {id} = portal ad id. Empty: the feed's own URL
  NEXT_REVIEW_DAYS: 14,           // the report proposes reviewing the situation again after this many days (the next working day)
  // Days the review never lands on: 'MM-DD' every year or 'YYYY-MM-DD' once. Spain's national holidays; add the regional and local ones
  HOLIDAYS: ['01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'],
  LONG_SILENCE_DAYS: 90,          // after this many days without an enquiry the price proposed is the market price, not the upper market price
  // Maximum-price filters buyers usually pick on portals: [up to this price, step]. The last step has no limit (null).
  SEARCH_PRICE_STEPS: [[400000, 20000], [1000000, 50000], [null, 250000]],
  MARKET_WITHDRAWN_MONTHS: 6,     // withdrawn listings younger than this count as comparables
  MAX_COMPARABLES_PER_PROPERTY: 400,
  CANDIDATE_RADIUS_M: { flat: 3000, house: 6000, country: 8000 },
  USD_PER_TB: 6.25,
  BQ_MAX_BYTES_BILLED: '20000000000',  // a query that would bill more than this (20 GB) fails instead of running
  BQ_MAX_BYTES_PER_RUN: '40000000000'  // the six queries of a run together (40 GB, about 0.25 USD at most); the run stops instead of going over
};

/** Secrets are read from Script Properties when they are set there, so they never need to live in a file. */
var SECRET_KEYS_ = ['N8N_WEBHOOK_TOKEN', 'EDIT_KEY'];

var CONFIG_CACHE_ = null;

function getConfig_() {
  if (CONFIG_CACHE_) return CONFIG_CACHE_;
  var c = copy_(CONFIG_DEFAULTS_);
  var o = (typeof CONFIG_OVERRIDES !== 'undefined') ? CONFIG_OVERRIDES : {};
  for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k];
  try {
    var props = PropertiesService.getScriptProperties();
    SECRET_KEYS_.forEach(function (k) { var v = props.getProperty(k); if (v) c[k] = v; });
  } catch (e) { /* no Script Properties (outside Apps Script) */ }
  if (c.LANGS.indexOf(c.DEFAULT_LANG) < 0) c.DEFAULT_LANG = c.LANGS[0];
  CONFIG_CACHE_ = c;
  return c;
}

/** Tests and the demo change settings at run time. */
function setConfig_(patch) {
  var c = getConfig_();
  for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) c[k] = patch[k];
  return c;
}

function resetConfig_() { CONFIG_CACHE_ = null; }

/** {en, es} value -> the language's string (falls back to English). */
function tr_(v, lang) {
  if (v === null || v === undefined || typeof v !== 'object') return v === null || v === undefined ? '' : String(v);
  return v[lang] || v.en || v.es || '';
}

/** Normalises whatever the form says ('Spanish', 'es', 'Español'...) to a supported language code. */
function parseLang_(raw) {
  var t = String(raw || '').trim().toLowerCase();
  if (t === 'es' || t.indexOf('span') === 0 || t.indexOf('espa') === 0 || t.indexOf('castell') === 0) return 'es';
  if (t === 'en' || t.indexOf('engl') === 0 || t.indexOf('ingl') === 0) return 'en';
  return getConfig_().DEFAULT_LANG;
}
