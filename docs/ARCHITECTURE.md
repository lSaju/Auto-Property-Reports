**English** · [Español](es/ARQUITECTURA.md)

# Architecture

## Components

| Component | Role | Files |
|---|---|---|
| Google Form + Sheet | Agents request a report (property, language, reason). Status column: *Pending → In queue → Done* | (yours) |
| Apps Script | Daily run: selects the work, loads data, studies each property, renders the report, queues the e-mail | `src/*` |
| BigQuery | Portfolio, enquiries, portal positioning and weekly stats, market feed, closings | `src/Queries.gs` |
| Google Drive | One folder per day (`YYYY-MM-DD`) with the reports and the day's data cache; 7-day retention | |
| Outbox Sheet | One row per e-mail (tab `Outbox`) and one row per run (tab `Run log`) | |
| n8n | Sends the e-mails with Gmail, marks rows *SENT*, closes requests; imports the weekly positioning file | `n8n/*.json` |

## Daily run

`dailyRun()` is a time trigger (`installTriggers()` creates it at `RUN_HOUR`). It takes a script lock, then:

1. **Prepare** (`prepareRun_`)
   - Loads the day's data: from the Drive cache `_data.json` if it exists, otherwise from BigQuery (six queries), and saves the cache.
   - Reads the form sheet. Each *Pending* row becomes a job and moves to *In queue*. Unknown properties become *Not found*.
   - Sweep: every published listing whose days without an enquiry are 20, 31, 61, 91… (`sweepDue_`) becomes a job,
     unless it already has a form job today.
   - Saves the job list as `_jobs_<runId>.json` and the run state (cursor, counters) in Script Properties.
2. **Batches** (`processBatch_`)
   - For each job: `buildReportModel_` → `renderReport_` → HTML file in the day folder → `buildEmail_` → outbox row (status `PENDING`).
   - After `BATCH_SECONDS` (270 s by default) it saves the cursor and schedules `continueRun` one minute later.
     Each batch always processes at least one job, so the run cannot loop forever.
   - An error in one property is logged in the outbox (`ERROR` + message) and does not stop the others.
3. **Finalise** (`finaliseRun_`)
   - Calls the n8n webhook with `{batch_id, reports}` and an `X-Webhook-Token` header. If it fails, n8n's hourly schedule sends the batch anyway.
   - Appends the run log: jobs, reports, errors, price analyses withheld, batches, BigQuery bytes and cost (`USD_PER_TB`).
   - Moves day folders older than `RETENTION_DAYS` to the bin and clears the run state.

## Outbox columns

`batch_id, created_at, status, kind, property_id, lang, to, cc, bcc, subject, body_html, file_id, file_name, file_url, price_published, request_row, sent_at, error`

`status`: `PENDING` (written by Apps Script) → `SENT` or `ERROR` (written by n8n). `request_row` points to the form row n8n closes as *Done*.

## Recipients

| | To | Cc | Bcc |
|---|---|---|---|
| Form request | whoever asked | listing agent (if someone else) + team lead | `BCC_BY_RECIPIENT[to]` |
| Sweep | listing agent | team lead | `BCC_BY_RECIPIENT[to]` |

`CC_EXCLUDED` removes addresses from Cc. `TEST_MODE` replaces everything with `TEST_EMAIL`, prefixes `[TEST]` and shows the real recipients in a banner;
`TEST_MAX_PROPERTIES` limits the sweep while testing.

## Report model

`buildReportModel_` computes every figure once and the texts in every language (`sectionTexts_`). The HTML page embeds the model as JSON
and renders itself (`ReportClient.html`), so the language switch, the simulator and the comparable selection work without a server.
The e-mail reads the same model, so the report and the e-mail can never disagree.

Paragraph criteria (all in `Analysis.gs` and `Texts.gs`):

- **Visibility:** not published / only our agency / we are first / we are in position *n* of *m* agencies.
- **Enquiries:** none / *n* enquiries, top source and share; from day 20 without enquiries, a call to action.
- **Price:** deviation of the asking €/m² from the reference → one of 9 tiers (from "well below market" to "out of market"),
  each with its advice; from "clearly above" the advice includes a target price (P75 × area).
- **Price not published:** no analysis possible, or low confidence (few/far/different comparables, or homes over 500 m²).
- **Closings:** negotiation margin (median of 1 − deed / last asking price) only with 3 or more closings in the district.
- **Portal activity:** views of the last 4 weeks vs the previous 4.

## Comparables engine

See the summary in the [README](../README.md#the-comparables-engine). The constants are in `ENGINE` at the top of `src/Comparables.gs`:
attribute weights, distance scales per property type, the area band (0.5–1.7 × the subject), elasticity bounds, similarity thresholds,
minimum sample sizes, the tail cut and the outlier z-score.

Candidates (`candidatesFor_`): same operation and type, within `CANDIDATE_RADIUS_M` of the property (3 km flats, 6 km houses, 8 km country),
active or withdrawn in the last `MARKET_WITHDRAWN_MONTHS`, at most `MAX_COMPARABLES_PER_PROPERTY`.

## Data schema

The queries in `src/Queries.gs` expect these tables in `BQ_DATASET` (rename freely: the rest of the code only reads the column aliases):

| Table | Key columns |
|---|---|
| `properties` | property_id, address, town, district, type, subtype, condition, area, rooms, baths, amenities, asking_price, lat, lon, portal_ad_id, portal_state, published_at, agent_id, status, operation, lang, viewings, exposes |
| `agents`, `teams` | agent_id, full_name, email, team, office · team, lead_email |
| `leads` | property_id, source, created_at |
| `portal_positioning` | property_id, rank, package, agencies, file_date (loaded weekly by the n8n import) |
| `portal_weekly_stats` | property_id, week_start, views, favourites, email_contacts |
| `market_listings` | market_id, town, district, type, subtype, condition, total_area, plot_area, terrace_area, bedrooms, bathrooms, price, lat, lon, status, end_date, days_on_market, listings, sources, operation, portal_ad_id, portal_state, listing_url |
| `closings` | town, district, listing_price, deed_price, deed_date |

## n8n workflows

- **`report-mailer.workflow.json`**: webhook (header auth) + hourly schedule → read outbox → only `PENDING` → one at a time →
  download the report from Drive → Gmail with attachment → mark `SENT` → if it came from the form, set the request to *Done*.
  Gmail errors go to a branch that marks the row `ERROR`.
- **`weekly-positioning-import.workflow.json`**: form upload of the main portal's weekly positioning export → normalise columns →
  match with our portfolio (BigQuery) → load into `portal_positioning` → append to a history sheet → summary per team.

Both are templates: import them, connect your own Google credentials and replace the `REPLACE_WITH_...` values.

## Deploying

1. Create a Google Sheet for the form responses (tab `Requests`, columns `Timestamp, Status, Agent email, Office, Team, Property ID, Language, Reason`)
   and an empty one for the outbox (the tabs are created on the first run). Create a Drive folder for the reports.
2. Create an Apps Script project, enable the BigQuery advanced service and copy the files in `src/` (with [clasp](https://github.com/google/clasp) or by hand).
3. Copy `config.example.js` to `src/config.js` and fill it in. Start with `TEST_MODE: true`.
4. Run `dailyRun` once from the editor to authorise the scopes, then `installTriggers`.
5. Import the n8n workflows, set the webhook header token to `N8N_WEBHOOK_TOKEN` and activate them.

## Tests and demo

`tools/load-gas.mjs` loads every `.gs` file into a Node VM together with `tools/gas-shim.js`, an in-memory simulation of
SpreadsheetApp, DriveApp, PropertiesService, LockService, ScriptApp, UrlFetchApp, HtmlService and Utilities. `runDaily()` calls
`dailyRun` and then every `continueRun` trigger it schedules, like Apps Script would. `FIXED_NOW` pins "today" so the results are reproducible.
