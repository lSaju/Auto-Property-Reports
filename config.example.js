/**
 * Configuration template. Copy it to src/config.js (git-ignored) and fill in your own values.
 * Anything you leave out keeps the default in src/Config.gs.
 */
var CONFIG_OVERRIDES = {
  COMPANY_NAME: 'Your Agency',
  SUPPORT_EMAIL: 'data@your-agency.example',
  TEAM_NAME: { en: 'Analytics Team', es: 'Equipo de Datos' },   // signs the e-mails and the report footer

  DATA_SOURCE: 'bigquery',
  BQ_PROJECT: 'your-gcp-project',
  BQ_DATASET: 'real_estate',

  REQUESTS_SHEET_ID: 'spreadsheet-id-of-the-form-responses',
  QUEUE_SHEET_ID: 'spreadsheet-id-of-the-outbox',
  REPORTS_FOLDER_ID: 'drive-folder-id',

  N8N_WEBHOOK_URL: 'https://your-n8n.example/webhook/property-reports',   // https only
  // Secrets: better in Script Properties (N8N_WEBHOOK_TOKEN, EDIT_KEY), which take precedence over this file
  N8N_WEBHOOK_TOKEN: '',

  // Only these domains may receive a report they requested through the form; anyone else's request goes to the listing agent.
  ALLOWED_REQUESTER_DOMAINS: ['your-agency.example'],

  NEXT_REVIEW_DAYS: 14,       // date of the next review shown in "Next steps" (moved to the next working day)
  // 'MM-DD' every year or 'YYYY-MM-DD': add your regional and local holidays, Easter included
  HOLIDAYS: ['01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'],
  LONG_SILENCE_DAYS: 90,      // after this many days without an enquiry the proposed price is the market price itself
  // Portal search price steps: [up to price, step]. The report shows the search band the price falls in.
  SEARCH_PRICE_STEPS: [[400000, 20000], [1000000, 50000], [null, 250000]],

  CC_EXCLUDED: [],
  BCC_BY_RECIPIENT: {},

  TEST_MODE: true,            // go live: false. Start in test mode: everything goes to TEST_EMAIL (form requests still change status in the real sheet)
  RUN_FORM_REQUESTS: true,    // go live: true; false while testing against the real form: sweep only, agents' requests untouched
  TEST_EMAIL: 'you@your-agency.example',   // its domain must be in ALLOWED_DOMAINS of the n8n mailer
  TEST_MAX_PROPERTIES: 3,     // size of the sweep in test mode (0: all); ignored when TEST_MODE is false

  TIMEZONE: 'Europe/Madrid',
  RUN_HOUR: 9,                // the daily run starts within this hour (office time)
  RETENTION_DAYS: 7,          // day folders (reports and data cache) older than this go to the Drive bin
  MAX_FORM_REPORTS_PER_DAY: 60,
  MAX_FORM_REPORTS_PER_REQUESTER: 15,
  DELETE_PERMANENTLY: false,  // true: old day folders are deleted for good (Drive advanced service v3, declared in appsscript.json;
                              // if it is not enabled they go to the bin and the log says so); false: Drive bin (~30 days)
  OUTBOX_KEEP_DAYS: 30,       // sent, failed or abandoned e-mails older than this keep only their audit columns in the outbox
  BQ_MAX_BYTES_BILLED: '20000000000',   // per query (20 GB)
  BQ_MAX_BYTES_PER_RUN: '40000000000',  // the six queries of a run together (40 GB, about 0.25 USD at most)

  // The main portal's listing page for the "View" links; {id} = portal ad id. Empty: the market feed's own URL
  LISTING_URL_PATTERN: 'https://your-portal.example/listing/{id}',

  EDIT_KEY: ''                // cosmetic: keeps owners from editing by accident; never a real password (reports carry its hash). Script Properties. Empty: off
};
