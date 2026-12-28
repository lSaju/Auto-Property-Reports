/**
 * Configuration template. Copy it to src/config.js (git-ignored) and fill in your own values.
 * Anything you leave out keeps the default in src/Config.gs.
 */
var CONFIG_OVERRIDES = {
  COMPANY_NAME: 'Your Agency',
  SUPPORT_EMAIL: 'data@your-agency.example',

  DATA_SOURCE: 'bigquery',
  BQ_PROJECT: 'your-gcp-project',
  BQ_DATASET: 'real_estate',

  REQUESTS_SHEET_ID: 'spreadsheet-id-of-the-form-responses',
  QUEUE_SHEET_ID: 'spreadsheet-id-of-the-outbox',
  REPORTS_FOLDER_ID: 'drive-folder-id',

  N8N_WEBHOOK_URL: 'https://your-n8n.example/webhook/property-reports',
  N8N_WEBHOOK_TOKEN: 'a-long-random-string',

  // Only these domains may receive a report they requested through the form; anyone else's request goes to the listing agent.
  ALLOWED_REQUESTER_DOMAINS: ['your-agency.example'],

  NEXT_REVIEW_DAYS: 14,       // date of the next review shown in "Next steps"
  // Portal search price steps: [up to price, step]. The report shows the search band the price falls in.
  SEARCH_PRICE_STEPS: [[400000, 20000], [1000000, 50000], [null, 250000]],

  CC_EXCLUDED: [],
  BCC_BY_RECIPIENT: {},

  TEST_MODE: true,            // start in test mode: everything goes to TEST_EMAIL
  TEST_EMAIL: 'you@your-agency.example',
  TEST_MAX_PROPERTIES: 3,

  EDIT_KEY: 'choose-one'
};
