**English** · [Español](es/ARQUITECTURA.md)

# Architecture

## Components

| Component | Role | Files |
|---|---|---|
| Google Form + Sheet | Agents request a report (property, language, reason). A new response has an empty *Status*, read as *Pending*; then *In queue → Done* (or *Not found*, *Duplicate*, *Error*) | (yours) |
| Apps Script | Daily run: selects the work, loads data, studies each property, renders the report, queues the e-mail | `src/*` |
| BigQuery | Portfolio, enquiries, portal positioning and weekly stats, market feed, closings | `src/Queries.gs` |
| Google Drive | One folder per day (`YYYY-MM-DD`) with the reports and the day's data cache; after 7 days it goes to the Drive bin (emptied by Drive after about 30 days) or, with `DELETE_PERMANENTLY`, is deleted for good | |
| Outbox Sheet | One row per e-mail (tab `Outbox`) and one row per run (tab `Run log`) | |
| n8n | Sends the e-mails with Gmail, marks rows *SENT*, closes requests; imports the weekly positioning file | `n8n/*.json` |

## Daily run

`dailyRun()` is a time trigger (`installTriggers()` creates it at `RUN_HOUR` in `TIMEZONE`, Europe/Madrid by default; Apps Script starts a daily trigger at some point within the hour it was given, so the run starts between 9 and 10). It takes a script lock, then:

0. **Recovery.** If a run from an earlier day was left unfinished (Apps Script stopped it), it is closed: its form requests still *In queue* go back to *Pending* and are picked up today.
   The sweep of a day with no run at all is not recovered: a listing that reached day 20 on it is picked up at its next mark (day 31).

1. **Prepare** (`prepareRun_`)
   - Loads the day's data: from the Drive cache `_data.json` if it exists, otherwise from BigQuery (six queries), and saves the cache.
   - Reads the form sheet. Each *Pending* row becomes a job and moves to *In queue*; a row left *In queue* with no e-mail in the outbox (a run that
     stopped right after marking it) is retried. Unknown properties become *Not found*; the same property asked again by the same person that day
     becomes *Duplicate*, also in a second run of the day; beyond `MAX_FORM_REPORTS_PER_DAY` (or `MAX_FORM_REPORTS_PER_REQUESTER`) rows stay *Pending* for the next day.
     A request from an address outside `ALLOWED_REQUESTER_DOMAINS` is still processed, but the report goes to the listing agent, never to that address.
     The requester is the address Google Forms verifies (column *Email address*) when the sheet has it; a typed *Agent email* is only the fallback, and the
     daily limits count the verified address. A request is known by its form *Timestamp* (as the sheet shows it), so sorting or deleting rows does not
     make a run retry or lose it; the row number is kept only for people.
     A request whose e-mail could not be sent (the mailer marked it `ERROR` after the report was written) becomes *Error* and is not queued again on its own:
     check Gmail's *Sent* folder and set it back to *Pending* to retry. A report that could not be written (an `ERROR` row with no file) is retried in the next run.
   - Sweep: every listing active on the portal whose days without an enquiry are 20, 31, 61, 91… (`sweepDue_`) becomes a job,
     unless it already has a form job today or an e-mail created today (a second run the same day queues no sweep report twice).
   - Saves the job list as `_jobs_<runId>.json` and the run state (cursor, counters) in Script Properties, and only then changes the form statuses,
     so an execution stopped in between never loses a request.
2. **Batches** (`processBatch_`)
   - For each job: `buildReportModel_` → `renderReport_` → HTML file in the day folder → `buildEmail_` → outbox row (status `PENDING`).
   - The outbox row and the cursor are saved after every job, and a watchdog `continueRun` trigger (8 minutes) exists while the batch works,
     so a batch stopped by Apps Script resumes at the next job. If it stopped between the outbox row and the cursor, the row already written is recognised and the
     e-mail is not queued twice; at worst the one report being written when it stopped is written again.
   - Rows are appended below the last one and the sheet grows when it is full (a new Google Sheet has 1,000 rows).
   - After `BATCH_SECONDS` (270 s by default, counted from the start of the run, data loading included) it schedules `continueRun` one minute later.
     Each batch always processes at least one job, so the run cannot loop forever.
   - An error in one property is logged in the outbox (`ERROR` + message) and does not stop the others.
3. **Finalise** (`finaliseRun_`)
   - Calls the n8n webhook (`https` only) with `{batch_id, reports}` and an `X-Webhook-Token` header; any answer other than 2xx is logged as a warning.
     If it fails, n8n's hourly schedule sends the batch anyway.
   - Appends the run log in office time (`yyyy-MM-dd HH:mm:ss`): jobs, reports, errors, price analyses withheld, batches, BigQuery bytes and cost (`USD_PER_TB`).
   - Clears the run state first, then (each step guarded, so a failure cannot leave the run open) moves to the bin the day folders older
     than `RETENTION_DAYS` that the system created (they contain `_data.json`; other folders are never touched), or deletes them for good with
     `DELETE_PERMANENTLY` through the Drive advanced service (v3, declared in `appsscript.json`; if it is not enabled the folders go to the bin
     and the log says so), and blanks the recipients, subject and body of `SENT`, `ERROR` and abandoned `SENDING` outbox rows older than
     `OUTBOX_KEEP_DAYS` (30), keeping the audit columns. `PENDING` rows are never touched.
   - Without `N8N_WEBHOOK_TOKEN` the webhook is not called (a warning is logged): the hourly schedule sends the batch.
   - BigQuery: every query is capped by `BQ_MAX_BYTES_BILLED` and by what is left of `BQ_MAX_BYTES_PER_RUN` for the six queries together;
     the run stops before going over.

## Outbox columns

`batch_id, created_at, status, kind, property_id, lang, to, cc, bcc, subject, body_html, file_id, file_name, file_url, price_published, request_row, sent_at, error, claimed_by, request_ts, claimed_at, attempts, requester`

`status`: `PENDING` (written by Apps Script) → `SENDING` (claimed by n8n: execution id in `claimed_by`, time in `claimed_at`, `attempts` + 1) → `SENT` or `ERROR` (written by n8n).
`request_ts` is the form timestamp n8n uses to close the request as *Done*; `request_row` is for people (and for rows written by older versions).
`requester` is the company address that asked for the report (`-` when it was not one); the duplicates and the daily limit per person are counted with it, whoever the e-mail goes to.
An outbox created by an older version gets the missing columns added at the end on the next run.

## Recipients

| | To | Cc | Bcc |
|---|---|---|---|
| Form request | whoever asked (if allowed; otherwise the listing agent) | listing agent (if someone else) + team lead | `BCC_BY_RECIPIENT[to]` |
| Sweep | listing agent | team lead | `BCC_BY_RECIPIENT[to]` |

`CC_EXCLUDED` removes addresses from Cc. `TEST_MODE` replaces everything with `TEST_EMAIL`, prefixes `[TEST]` and shows the real recipients in a banner;
`TEST_MAX_PROPERTIES` limits the sweep, and only while `TEST_MODE` is on.

## Report model

`buildReportModel_` computes every figure once and the texts in every language (`sectionTexts_`). The HTML page embeds the model as JSON
and renders itself (`ReportClient.html`), so the language switch, the simulator and the comparable selection work without a server.
The e-mail reads the same model, so the report and the e-mail can never disagree.

Paragraph criteria (all in `Analysis.gs` and `Texts.gs`):

- **Visibility:** not published / only our agency / we are first / we are in position *n* of *m* agencies.
- **Enquiries:** none / *n* enquiries, top source and share (plain rounding); from day 20 without enquiries, a call to action.
- **Recommendation:** not published on the portal → publish (and, from "above", the price review too); price withheld → valuation; from "clearly above" → review the price (adjust it, if silent),
  with the size of the step in € and %, and two agreed stages suggested from a 15% cut; "above" → watch it (adjust, if silent); below the market → confirm it is intentional, or, with little
  interest (silent, or after two months at most one enquiry a month and none in the last two weeks), check presentation, visibility and the comparables first; then visibility, presentation (when silent) and "keep".
  The tier follows the deviation as shown (rounded to 0.1%).
- **Price:** deviation of the asking €/m² from the reference → one of 9 tiers (from "well below market" to "out of market"),
  each with its advice; from "above" (tier 6) the report has a proposed price: the lower of P75 and the market price + 6.5%, × area,
  rounded down to 5,000 €; after `LONG_SILENCE_DAYS` (90) without an enquiry, the market price itself. The market price of the whole home is always shown to
  the nearest 5,000 €. A proposal must be at least 3% (and 5,000 €) below the current price: if it is not, the smallest 3% cut is proposed as long as it stays at or above
  the market price, otherwise the market price, otherwise no proposed price. A proposal just above a usual search filter (405,000 € with buyers filtering by
  "up to 400,000 €") moves down to the filter when that is at most 2% lower and still within 2% of the market price. Above the market price but still inside the
  P25–P75 range, the texts say both.
- **No asking price, or price withheld:** no verdict, no position chart, and no market price, range, deviation, tier or proposed price in the page data.
- **Scenarios:** current price, the **proposed price** when there is one (the same figure as in the recommendation and the e-mail), market price, upper market price
  (when there is no proposal, and only when at least 2% above the market price and below the asking price), a competitive price
  (about 3% under the market price, never above P25 + 3%, kept 2–7% below the market price on the 5,000 € grid, and only below the asking price)
  and the owner's simulation, marked on the row it matches when it matches one.
- **Fewer homes selected than the minimum:** the page keeps the figures of the selection but makes no proposal, and says the sample is too small.
- **Time to sell:** how long the withdrawn similar homes were listed (median, from 3 homes); and the median days on market of homes no longer advertised (usually sold)
  priced in line (within ±5% of the market price) vs more than 10% above it, in the same search, shown only with 8+ such homes in each group and when the overpriced group took at least 15% longer.
  A price between the two groups, or below them, gets an estimate marked "≈".
- **Strengths:** up to three things working well (exclusive listing, first position, enquiries, views trend, viewings…).
- **Next steps:** price review / adjust / watch / hold / confirm / valuation, publish or visibility, presentation (only for published listings that are silent or losing views), follow-up and the next review date (`NEXT_REVIEW_DAYS`, moved to the next working day when it falls on a weekend or one of `HOLIDAYS`), each with who takes care of it.
- **Buyer searches:** with `SEARCH_PRICE_STEPS` the report shows the portal search band the price falls in and the threshold just below it.
- **Price not published:** no analysis possible, or low confidence (few/far/different comparables, or homes over 500 m²).
- **Closings:** negotiation margin (median of 1 − deed / last asking price) only with 3 or more closings in the district.
- **Portal activity:** views of the last 4 weeks vs the previous 4; the e-mail contacts are the portal enquiries of each week.

## Comparables engine

See the summary in the [README](../README.md#the-comparables-engine). The constants are in `ENGINE` at the top of `src/Comparables.gs`:
attribute weights, distance scales per property type, the area band (0.5–1.7 × the subject), elasticity bounds, similarity thresholds,
minimum sample sizes, the tail cut, the outlier z-score, the hard band (`MAX_LOG_DEV`), the weight cap (`MAX_WEIGHT_SHARE`, 15%) and the condition grid (`CONDITION_FACTOR`).

Candidates (`candidatesFor_`): same operation and type, within `CANDIDATE_RADIUS_M` of the property (3 km flats, 6 km houses, 8 km country),
active or withdrawn in the last `MARKET_WITHDRAWN_MONTHS`, at most `MAX_COMPARABLES_PER_PROPERTY`.

## Data schema

The queries in `src/Queries.gs` expect these tables in `BQ_DATASET` (rename them in the queries as you like: the rest of the code only reads the column aliases; the weekly
import in n8n uses `real_estate`, `properties`, `agents` and `portal_positioning` by name):

| Table | Key columns |
|---|---|
| `properties` | property_id, address, town, district, neighbourhood, type, subtype, condition, area, rooms, baths, parking, terrace, garden, pool, lift, asking_price, lat, lon, portal_ad_id, portal_state, published_at, agent_id, status, operation, mandate, lang, viewings, exposes |
| `agents`, `teams` | agent_id, full_name, email, phone, team, office · team, lead_email |
| `leads` | property_id, source, created_at |
| `portal_positioning` | property_id, rank, package, agencies, file_date (loaded weekly by the n8n import) |
| `portal_weekly_stats` | property_id, week_start, views, favourites, email_contacts |
| `market_listings` | market_id, town, district, type, subtype, condition, total_area, plot_area, terrace_area, bedrooms, bathrooms, price, lat, lon, status, end_date, days_on_market, listings, sources, operation, portal_ad_id, portal_state, listing_url |
| `closings` | town, district, listing_price, deed_price, deed_date |

Types and values the code relies on:

| Column | Type | Values |
|---|---|---|
| `properties.status`, `operation` | STRING | only `available` and `sale` are read |
| `type` | STRING | `flat`, `house`, `country` (same values in `market_listings`) |
| `subtype` | STRING | free, but the same words in both tables (`apartment`, `penthouse`, `duplex`, `detached`…) |
| `condition` | STRING | `new`, `good`, `renovate` |
| `parking`, `terrace`, `garden`, `pool`, `lift` | INT64 | 1 = yes, 0 = no |
| `portal_ad_id`, `portal_state` | STRING | the ad id on the main portal; `active` = published now. Without both, the home counts as not published |
| `published_at`, `file_date`, `week_start`, `end_date`, `deed_date` | DATE | |
| `leads.created_at` | TIMESTAMP | |
| `leads.source` | STRING | `PORTAL_A`, `PORTAL_B`, `PORTAL_C`, `WEBSITE`, `OTHER` (names shown to the owner: `LEAD_SOURCES` in `src/Texts.gs`) |
| `mandate`, `lang` | STRING | `exclusive` or `open` · `en` or `es` |
| `portal_positioning.rank` | INT64 | our place among the agencies that advertise the home, **0 = first** |
| `portal_positioning.package`, `agencies` | STRING, INT64 | `regular`, `featured`, `top`, `top_plus` · how many agencies advertise the home, ours included |
| `market_listings.status` | STRING | `active`; anything else is read as withdrawn and needs its `end_date` |
| `area`, `total_area`, prices, `lat`, `lon` | NUMERIC or FLOAT64 | m², €, decimal degrees |

## n8n workflows

- **`report-mailer.workflow.json`**: webhook (header auth) + hourly schedule → read outbox → rows to send (`PENDING`, plus `SENDING` rows abandoned for
  30 minutes) → one at a time → look the report file up in Drive (it exists, is not in the bin, its folder is a day folder of the reports folder) →
  check the row (every recipient in `ALLOWED_DOMAINS`, a report file name, the Drive checks) → read the row again and claim it only if nobody changed it
  (`SENDING`, `claimed_by` = execution id, `claimed_at`, `attempts`) → wait 5 seconds → read it again and go on only if the claim is still ours →
  download the report → Gmail with attachment → mark `SENT` → if it came from the form, set the request to *Done* (matched by `Timestamp`).
  A failed check, download or send goes to a branch that marks the row `ERROR` and the loop continues. The nodes that write the result (row and request) are tried three times, so a
  momentary error of Google does not leave a sent e-mail without its mark. An abandoned row is retried once; after two
  attempts it is marked `ERROR` ("stuck") so a person checks Gmail's *Sent* folder before resending. Sheets has no transactions: a double send would need
  two executions to claim the same row more than 5 seconds apart after both read it unchanged; to rule it out completely, limit n8n to one production
  execution at a time (`N8N_CONCURRENCY_PRODUCTION_LIMIT=1`).
  Successful executions are not saved (they contain the e-mails); failed ones are, for diagnosis. On self-hosted n8n prune them with
  `EXECUTIONS_DATA_PRUNE=true` and `EXECUTIONS_DATA_MAX_AGE=168` (hours).
- **`mailer-alerts.workflow.json`**: error workflow. Pick it in the mailer's *Settings → Error workflow*: when a mailer execution fails it e-mails the
  data team the workflow, the node, the error and a link to the execution (no report content).
- **`weekly-positioning-import.workflow.json`**: form upload (basic auth) of the main portal's weekly positioning export, CSV or XLSX → normalise columns →
  match with our portfolio (BigQuery) → delete that week's rows (once per upload) → load into `portal_positioning` (re-uploading a week replaces it) → append to a history sheet → summary per team.
  A file date in the future or more than 120 days old is refused before anything is loaded.
  Rows inserted by streaming stay in BigQuery's streaming buffer for up to about 90 minutes and cannot be deleted meanwhile: re-upload a corrected week after that.

All three are templates: import them, connect your own Google credentials and replace the `REPLACE_WITH_...` values ([step 6](#deploying) lists them). Give the Google Drive credential
access to the reports folder only (for example, a dedicated account the folder is shared with), not to a whole Drive. The Apps Script manifest asks for the full
`drive` scope, because the system creates, reads and bins day folders inside a folder that already exists: one more reason to own the project with a dedicated account.

## Deploying

Deploying the system requires the author's written permission ([LICENSE](../LICENSE), section 2c). These are the steps of a licensed deployment.

1. **Request form and sheet.** With the dedicated Google account of the agency that will own the system (not a person's), create the form in Google Forms with the questions *Property ID*, *Language* and *Reason* (*Agent email* is optional).
   In *Settings → Responses* collect **verified** e-mail addresses and accept responses from your organisation only. Link it to a new Google Sheet:
   the responses tab gets `Timestamp, Email address, Property ID, Language, Reason`. Rename that tab to `Requests` (or set `REQUESTS_TAB`) and add a
   **`Status`** column by hand at the end. A form in Spanish works too: Apps Script accepts *Marca temporal*, *Dirección de correo electrónico* (or *Correo electrónico*), *Referencia* or *Inmueble*,
   *Idioma* and *Estado*. The n8n mailer writes to columns by their exact name: keep `Timestamp` and `Status` as headers, or change them in its nodes
   **Request -> Done** and **Request -> Done (by row)** (see the workflow's first note).
   Responses stay in that sheet: the system never deletes them, so remove old rows when you no longer need them.
   Create an empty Google Sheet for the outbox (its tabs are created on the first run) and a Drive folder for the reports.
2. **Apps Script.** Create the project from the request sheet (*Extensions → Apps Script*): the *Property reports* menu (`onOpen`) only appears in a project bound
   to a sheet (it uses the `script.container.ui` permission); a standalone project works the same without it. The same dedicated account owns it, its triggers and the reports folder.
   The manifest `src/appsscript.json` declares the time zone, the permissions and the BigQuery and Drive advanced services, so it has to reach the project as it is.
   Copy the files by hand (show the manifest first in *Project settings*), or with [clasp](https://github.com/google/clasp) from the repository root:
   ```bash
   npm install -g @google/clasp
   clasp login          # with the dedicated account; first turn on the Apps Script API at script.google.com/home/usersettings
   echo '{"scriptId":"YOUR_SCRIPT_ID","rootDir":"src"}' > .clasp.json    # the id is in Project settings; the file is git-ignored
   clasp push           # answer yes when it asks to overwrite the manifest
   ```
   Do not use `clasp clone` here: it downloads the empty project over `src/appsscript.json` and adds a `Code` file. If you already did, run `git checkout -- src/appsscript.json`
   and delete the added file. In a new project, delete the empty `Code.gs` that Google creates (`clasp push` does it for you).
   `SampleData.gs` (1.3 MB of fictitious data) is only read with `DATA_SOURCE: 'sample'`: `.claspignore` keeps it out of the project; when copying by hand, leave it out.
3. **BigQuery.** In the Google Cloud project of `BQ_PROJECT`: enable the BigQuery API and link a billing account (the weekly import loads rows by streaming,
   which the free sandbox does not allow; a daily load of 2–3 GB stays inside the free 1 TB of queries a month; storage beyond 10 GB and the streamed rows are billed too, cents for tables this size). Load the tables of [Data schema](#data-schema).
   Give the Apps Script account *BigQuery Job User* on the project and *BigQuery Data Viewer* on the dataset; give the n8n Google credential *BigQuery Job User*
   and *BigQuery Data Editor* on the dataset (it writes `portal_positioning`). Keep `BQ_MAX_BYTES_BILLED` and `BQ_MAX_BYTES_PER_RUN` as they are unless the
   run log shows a need. They limit each run, not each day: a second run the same day reuses the day's cache and queries nothing.
4. **Configuration.** Copy `config.example.js` to `src/config.js` and fill it in, `LISTING_URL_PATTERN` included (your portal's listing address, `{id}` = ad id), and copy it to the project
   like the other files (`clasp push` again). Put `N8N_WEBHOOK_TOKEN` and `EDIT_KEY` in Script Properties
   (*Project settings → Script properties*) rather than in the file: they take precedence over it. `EDIT_KEY` is a convenience, not a password: never reuse a real one
   (every report carries a hash of it, so anyone with a report can try keys offline).
   Start with `TEST_MODE: true`: every e-mail goes to `TEST_EMAIL`, but form requests are still processed and their status changes in the real sheet.
   To test without touching agents' requests, also set `RUN_FORM_REQUESTS: false` (sweep only) or point `REQUESTS_SHEET_ID` at a copy of the sheet.
5. **First run.** Run `dailyRun` once from the editor to authorise the scopes, then `installTriggers` (from the editor, or from the menu in a bound project). Check the *Outbox* and
   *Run log* tabs and open a report in the day folder.
6. **n8n.** Import the three workflows and create the credentials:

   | Credential | Used by | Notes |
   |---|---|---|
   | Header Auth | mailer, webhook node | name `X-Webhook-Token`, value = `N8N_WEBHOOK_TOKEN` |
   | Google Sheets | mailer (outbox and request sheets), import (history sheet) | edit access to those sheets |
   | Google Drive | mailer | reports folder only |
   | Gmail | mailer, alerts | the account the e-mails are sent from |
   | Google BigQuery | import | roles in step 3 |
   | Basic Auth | import, upload form | user and password for whoever uploads the file |

   In the mailer's **Check row** node set `ALLOWED_DOMAINS` (it must include the domain of `TEST_EMAIL`, or the tests end in `ERROR`) and `REPORTS_FOLDER_ID`; replace the outbox and request
   spreadsheet ids, and the alert address in the alerts workflow. In the import, replace the project id and, if your dataset is not `real_estate`, change it in its three BigQuery nodes;
   create a sheet with an empty tab `Positioning` for the weekly history. The workflows use the tab names `Outbox` and `Requests`: if you change `QUEUE_TAB` or `REQUESTS_TAB`, change them there too.
   On self-hosted n8n start it with
   `N8N_CONCURRENCY_PRODUCTION_LIMIT=1` (one production execution at a time; on n8n Cloud concurrency depends on the plan). Pick the alerts workflow in the mailer's
   *Settings → Error workflow*: an error workflow runs when it is called and needs no activation. Activate the mailer and the weekly import.
7. **Go live.** Run it for a few days in test mode and read the reports that reach `TEST_EMAIL`. Then, in `src/config.js`: `TEST_MODE: false`, `TEST_MAX_PROPERTIES: 0` and
   `RUN_FORM_REQUESTS: true` (with `REQUESTS_SHEET_ID` back on the real sheet if you tested on a copy), and copy it to the project again. E-mails queued in test mode keep going to `TEST_EMAIL`; the
   listings swept during the tests count as reported that day. The first real e-mails go out with the next daily run.

`EDIT_KEY` is cosmetic: it keeps an owner from editing a report by accident, it is not access control (the page is a file the recipient has).
Edit mode is opened by adding `#edit` or `?edit` to the report's address; with an empty `EDIT_KEY` it is off.

## Tests and demo

`tools/load-gas.mjs` loads every `.gs` file into a Node VM together with `tools/gas-shim.js`, an in-memory simulation of
SpreadsheetApp, DriveApp, PropertiesService, LockService, ScriptApp, UrlFetchApp, HtmlService and Utilities. `runDaily()` calls
`dailyRun` and then every `continueRun` trigger it schedules, like Apps Script would. `FIXED_NOW` pins "today" so the results are reproducible.
`tests/run.mjs` (177 tests) also runs the report's own script against a minimal fake DOM to check what the page renders. Node 22 or later.
`tools/check-demo.mjs` opens every page of the demo in a headless browser, uses its controls, and measures labels and tables at 320, 390, 768, 834, 1024 and 1440 px and as printed on A4, in both languages.
