**English** · [Español](README.es.md)

# Auto Property Reports · automated market reports for every listing

Every morning this system decides which properties need a market report, studies each one against the comparable homes around it,
builds an **interactive HTML report** (English or Spanish, printable to PDF) and e-mails it to the listing agent and their team lead.
Agents can also ask for a report through a form and get it the next morning.

It runs on **Google Apps Script**, **BigQuery** and **n8n**: no servers of your own besides n8n, one warehouse load a day (six queries), and e-mails sent from Gmail. See [Running cost](#running-cost).

> **Note:** based on a system I designed and built for a real-estate brokerage in Spain, in production since February 2026.
> This repository is a reimplementation with fictitious data: "Brisa Homes", its towns, agents, listings and figures are all made up.

**Live demo:** [lsaju.github.io/Auto-Property-Reports/demo](https://lsaju.github.io/Auto-Property-Reports/demo/) · or open [`demo/index.html`](demo/index.html) locally (no server needed). The entry page says what to look at, in order:
**1.** a sample report as the owner sees it, **2.** the e-mail the agent receives, **3.** the daily run behind them (form, outbox, run log). AI assistants: see [`llms.txt`](llms.txt).

![Owner report of a flat in Puerto Lirio: price, buyer interest and visibility at a glance, and what is working well](assets/screenshots/02-report-overview.png)

More screenshots in [What it looks like](#what-it-looks-like).

---

## Impact

The system went live in **February 2026**. What changed for the business:

| | Before | With the system |
|---|---|---|
| Who gets a report | Only the properties an agent asked about | Every listing that stalls, automatically, plus every form request |
| When | When someone had time to prepare it | The next morning, every day |
| Criteria | Each person's own comparables and judgement | One engine and one set of rules for the whole company |
| Format | Static documents | Interactive report: price scenarios with the evidence of the area, a map of the comparables, a price simulator and next steps, all adjustable in front of the owner |
| Language | One | English or Spanish, per agent, switchable in the report |

![Weekly price reductions agreed with owners, 2026 against 2025, indexed](assets/impact-price-reductions.svg)

*Indexed chart (100 = average week of 2025), digitised from the internal dashboard; absolute volumes are not published.*

**Price corrections.** In 2026 the number of price reductions agreed with owners grew by **+33.5%** compared with the same period of 2025.
Overpriced homes are the main reason listings stall, and the report gives the agent objective market evidence to have that conversation with the owner.
The rise is a correlation, not an isolated effect: other factors (market, team, season) also play a part.

**Customer service.** Owners stop waiting for the agent to "look into the market": they receive the same evidence the agency uses,
with the comparable homes listed one by one and a clear recommendation. Agents get a nudge on day 20, 31, 61… without enquiries,
before a listing goes stale, instead of finding out at the monthly review.

---

## How it works

```
 Request form ─┐                                          ┌─► Drive: one folder per day, one HTML report per property
               ├─► Apps Script (daily, 9-10) ─► engine ───┤
 Daily sweep ──┘        │ one BigQuery load a day         └─► Outbox sheet ─► n8n ─► Gmail (report attached)
                        ▼                                                      │
                  portfolio · enquiries · portal stats ·                       └─► marks SENT, closes the request
                  market feed · closings
```

1. **What to report.** Form requests in *Pending* (moved to *In queue*), plus a **proactive sweep**: published listings that reach
   **day 20, 31, 61, 91…** without a new enquiry.
2. **Data, once a day.** One warehouse load (six queries: portfolio, enquiries, portal positioning, weekly portal stats, market feed, closings) runs once,
   is capped per query (`BQ_MAX_BYTES_BILLED`) and per run (`BQ_MAX_BYTES_PER_RUN`), cached as JSON in the day's Drive folder and reused by every batch. The run log records the bytes processed and the cost.
3. **Study.** The [comparables engine](#the-comparables-engine) estimates the market price per m² and how much to trust it.
4. **Report.** One self-contained HTML file per property (no CDN, works offline as an attachment) with ten sections, a summary, FAQ and glossary.
5. **E-mail.** Apps Script never sends mail: it writes the e-mail (recipients, subject, body, Drive file) to an **outbox** sheet and calls
   an n8n webhook. n8n sends it with Gmail, marks the row *SENT* and closes the form request (found by its form timestamp, so sorting the sheet is harmless). An hourly schedule in n8n is the safety net.
6. **Housekeeping.**
   - **Long runs:** batches stop under Apps Script's 6-minute limit (data loading included) and re-schedule themselves. Progress is saved after every report, and a watchdog trigger resumes a run that Apps Script stopped where it left off.
   - **Unfinished runs:** a run left open on an earlier day is closed and its form requests go back to *Pending*; a request left *In queue* with no e-mail is retried.
   - **No repeats:** a lock prevents overlapping runs, a second run the same day queues no report twice, the same request twice in a day is marked *Duplicate*, and daily limits cap form reports.
   - **Failed e-mails:** the request is marked *Error* and waits for a person to check it, instead of being sent again on its own.
   - **Clean-up:** day folders older than 7 days that the system created go to the Drive bin (or are deleted for good with `DELETE_PERMANENTLY`), never a folder made by hand; outbox rows older than 30 days keep only their audit columns.
   - **Test mode** sends everything to one mailbox with the real recipients in a banner.

### The report, section by section

Written for the **owner**: plain words, every figure explained, and the evidence of their own area, so that a price review is a decision
they understand rather than a request they resist.

| # | Section | What it shows | Criteria |
|---|---|---|---|
| | At a glance | Price, buyer interest and visibility in three points; **what is working well**; the recommendation | Recommendation follows the comparables selected |
| 1 | The property | Type, size, price, days on market, enquiries | |
| 2 | How visible is the listing? | How many agencies advertise the same home on the main portal and our position | Exclusive / shown first / behind another agency |
| 3 | Who is interested? | Enquiries by source, days since the last one | Alert from day 20 |
| 4 | How does the price compare with the market? | Market price, P25–P75 range, reliability, 9-tier scale, **chart of the home among every similar home**, “asks more than N of 10”, **price simulator** (tier, time to sell, buyer searches reached) | Not published when reliability is low |
| 5 | What would happen at other prices? | **Scenarios**: current price, the proposed price (or the top of the market range when there is none), market price, a competitive price and the owner’s own simulation, each with its position, typical time to sell (≈ when it is an estimate) and the buyer searches it appears in | The proposed price is the same figure in the recommendation, the table and the e-mail: from “above the market”, at least 3% below the asking price and at most 6.5% over the market price, or the market price itself after 90 days without enquiries; competitive price 2–7% below the market price, and below the asking price |
| 6 | Which homes were compared? | **Map** of the comparables around the home and the table (sortable, filterable); **click a home on the map (on a touch screen: tap to see it, tap again) or untick it and every figure recalculates**, recommendation and next steps included | Duplicates across portals merged |
| 7 | How long do homes take to sell? | How long the withdrawn similar homes were listed, negotiation margin of recent sales and **how long homes priced in line vs >10% above took to leave the market** in the area | Evidence only with 8+ homes off the market per group and a clear difference |
| 8 | How is the listing performing online? | Weekly views and e-mail contacts (up to 26 weeks), last 4 weeks vs previous 4 | |
| 9 | What has your agent done? | Viewings, brochures, enquiries handled | Zero values hidden |
| 10 | Next steps | What we propose, **who takes care of it** (owner decision, our work, together) and the date of the next review | |
| | FAQ and glossary | Where the figures come from, why lowering the price is not losing money, how to read the report | |

The agent can switch language, edit any paragraph before sharing and save it as PDF. Edit mode appears when `#edit` (or `?edit`) is added to the report's address and asks for `EDIT_KEY`; with an empty `EDIT_KEY` edit mode is off. The key is cosmetic (it keeps an owner from changing the text by accident; it is not access control), and edits are kept as plain text in the agent's browser and in the PDF they save, never in the HTML file.
The agent's e-mail is a one-screen **briefing**: key figures, diagnosis with the proposed price and the change in € and %, numbered **talking points** for the owner (market range, time-to-sell evidence, negotiation margin, the buyer-search threshold just below the price), next steps with who does each, and how to use the attachment.

### The comparables engine

[`src/Comparables.gs`](src/Comparables.gs), about 400 lines with no dependencies:

1. **Duplicates.** The market feed aggregates every portal, so the same home appears several times. Records with the same type,
   area within 3% and same rooms are merged when they were re-published at the same spot (≤ 40 m, little overlap in time) or share the price (≤ 150 m).
2. **Weights.** Each candidate gets *attribute similarity* (weighted Gower distance over area, rooms, baths, subtype, condition, parking, terrace, garden, pool and lift)
   × *proximity* (Gaussian kernel whose bandwidth adapts to how dense the area is) × *freshness* (withdrawn listings lose weight with age).
   The long tail and the property itself get zero. If too few homes are similar enough, the similarity threshold relaxes step by step,
   and the confidence is lowered. No single home carries more than 15% of the total weight, so leaving one out never swings the result.
3. **Outliers.** Robust z-score (MAD) of log price per m² inside the weighted neighbourhood, plus a hard band around the market price, re-checked until stable.
4. **Size and condition.** Bigger homes cost less per m². Every comparable is adjusted to the subject's size with a size elasticity of −0.18 by default
   (a home twice as large asks about 12% less per m²); with 25 or more weighted comparables it is estimated from them instead (a weighted regression of log(€/m²)
   on log(area), kept between −0.35 and +0.05), and it is damped when the subject is far outside the sample's sizes; a condition grid (to renovate −15%, new +10%) brings each one to the subject's condition.
5. **Reference.** Weighted median of the adjusted prices, with the weighted P25–P75 (the middle half of the similar homes) as the market range.
6. **Confidence.** Effective sample size, dispersion and distance → high / medium / low. Low means the price sections are **not published**
   and the e-mail explains why: a wrong number in front of an owner costs more than no number.

---

## What it looks like

| | |
|---|---|
| ![Demo entry page](assets/screenshots/01-demo-start.png) **Demo entry page**: what it is and where to start | ![Price versus market](assets/screenshots/03-price-and-simulator.png) **Price versus market**: the home among every similar home |
| ![Price scenarios](assets/screenshots/13-price-scenarios.png) **Price scenarios** with the owner’s simulation | ![Time to sell](assets/screenshots/14-time-to-sell.png) **Time to sell**: priced in line vs overpriced, in the same area |
| ![Next steps](assets/screenshots/15-next-steps.png) **Next steps** and FAQ for the owner | ![Comparables map and table](assets/screenshots/04-comparables.png) **Comparables**: click a home on the map, everything recalculates |
| ![Report gallery](assets/screenshots/11-demo-reports.png) **All reports** of the run, each in a different situation | ![Daily run](assets/screenshots/12-demo-daily-run.png) **Daily run**: form, outbox, run log |
| ![Enquiries by source](assets/screenshots/05-enquiries-and-activity.png) **Enquiries** by source | ![Report in Spanish](assets/screenshots/07-spanish.png) **Spanish** version |
| ![Weekly portal activity](assets/screenshots/06-portal-activity.png) **Portal activity** | ![Price not published](assets/screenshots/08-price-not-published.png) **No automatic price**: a home too large for a price per m², with the reason |
| ![E-mail to the agent](assets/screenshots/10-email-sweep.png) **E-mail** to the agent, with talking points | |

<img src="assets/screenshots/09-mobile.png" alt="Report on a phone" width="260">

---

## Security and reliability

- **Reports:** a Content-Security-Policy lets only the report's own script run (pinned by its SHA-256 hash): no external resource, no injected script, no form, no `<base>`. Data is embedded as JSON with `<` escaped, every value is escaped when shown, and only `http(s)` links to listings are kept. The page carries only what the owner needs: no internal team data, no engine diagnostics, withdrawn homes placed to the nearest 100 m, and, when the price is withheld, no market price, range, deviation, tier, proposed price or comparable weights (the similar homes are still listed, with their own asking prices). Edits are stored as plain text, per report. The file also reads without JavaScript (e-mail and Drive previews show the key figures).
- **Who receives what:** form requests from addresses outside `ALLOWED_REQUESTER_DOMAINS` never receive a report (it goes to the listing agent); before Gmail, n8n checks again that every recipient is in an allowed domain; the requester is the address Google Forms verifies, when the form collects verified addresses ([step 1 of the deployment](docs/ARCHITECTURE.md#deploying)), and a typed address is only the fallback; the webhook must be `https` and requires a token (without one Apps Script does not call it), which can live in Script Properties instead of a file; the positioning upload form requires basic auth.
- **Sending:** before Gmail, n8n checks the report file in Drive (it exists, is not in the bin and sits in a day folder of the reports folder). It then re-reads the row and claims it only if nobody changed it (*SENDING*, with its execution id, time and attempt), waits a few seconds, reads it again and sends only if the claim is still its own, so the webhook run and the hourly safety net do not send the same e-mail twice. Sheets has no transactions: two claims would have to land more than those seconds apart after reading the same row, which a run that reads and claims in under a second does not do; for complete certainty run n8n with one production execution at a time. A row left in *SENDING* for 30 minutes is retried once, then marked *ERROR* for a person to check; a failed check, download or send marks the row *ERROR* and the loop continues; an error workflow e-mails the data team when an execution fails.
- **Honest numbers:** no verdict without an asking price; the proposed price is always below the current one; evidence is shown only when the sample supports it; report, simulator and e-mail use the same unrounded figures. Comparables asking more than 35% above or 26% below the market price per m² are set aside, as an appraiser would; the sample data imitates a coastal market (most owners above the market price, typical negotiation margins of about 4–8% per district, most listings between about 1,900 and 4,400 €/m²) and the tests check it.
- **Checked automatically:** on every pull request and every push to `main`, GitHub Actions runs `npm test` (177 tests, Node only), rebuilds the sample data and the demo and checks they match the committed copy, and runs `npm run check`, which opens every page of the demo in headless Chrome on a desktop, and every report also on a 390 px phone, measures labels and tables at six widths (320 to 1440 px) and as printed on A4, exercises the main interactions (map by mouse and touch, checkboxes, sorting, filters, simulator, clear and select all, language, edit mode) and fails on any error, CSP violation, leftover placeholder, overflow or text too small to read.

---

## Running cost

| Piece | What it costs |
|---|---|
| Apps Script, Sheets, Drive, Gmail | Included in the Google Workspace the agency already pays for |
| BigQuery | One load a day (six queries); a portfolio of a few hundred listings processes 2–3 GB a day (under 100 GB a month): about 1–2 cents a day at on-demand prices, and **$0** while the month stays inside the free tier of 1 TB of queries (storage over 10 GB and streamed rows are extra: cents at this size); a limit per query and another per run stop a runaway query before it bills |
| n8n | The only piece that needs a host: **€0** with the free self-hosted Community Edition on a server you already have (or a small VPS of a few euros a month), or a paid n8n Cloud plan (from roughly €20 a month) |

---

## Repository

```
src/                 Apps Script project (what gets deployed)
  Pipeline.gs        daily run, batches, recovery, outbox, webhook, run log, retention
  Data.gs            data layer (sample or BigQuery) and candidate selection
  Queries.gs         the six BigQuery queries (generic schema)
  Comparables.gs     comparables engine
  Analysis.gs        property -> report model: criteria for every paragraph, time-to-sell evidence, strengths, next steps
  Texts.gs           every text in English and Spanish, the 9 price tiers
  Report.gs          renders the self-contained HTML report
  ReportStyles.html  report CSS (print styles included)
  ReportClient.html  report script: charts and map in plain SVG, scenarios, simulator, recalculation, edit mode, language switch
  Email.gs           recipients, e-mail body and talking points
  Util.gs            helpers: dates, weighted quantiles, number formats, templates, safe links
  Config.gs          settings with safe defaults (overridden by src/config.js, not in git; secrets in Script Properties)
  SampleData.gs      generated fictitious data: 120 properties, 1,900+ market listings, 5 towns
  appsscript.json    Apps Script manifest: time zone, BigQuery and Drive advanced services, OAuth scopes
n8n/                 workflow templates: report mailer, mailer alerts (error workflow), weekly positioning import
demo/                the demo built from the sample data: index.html and reports/ (published on GitHub Pages)
assets/              screenshots, link preview image, impact chart
.github/workflows/   CI: tests, reproducible demo, browser check
tools/               sample data generator, Apps Script simulator for Node, demo builder, browser check, screenshots, impact chart
tests/run.mjs        177 tests: engine, criteria, owner evidence, e-mails, pipeline end to end and recovery, report safety, beta-test fixes
docs/                architecture (English and Spanish), CHANGELOG.md
config.example.js    template of src/config.js
.claspignore         keeps the fictitious data out of the deployed project
llms.txt             plain-text map of the repository for AI assistants
package.json         npm scripts (no dependencies)
LICENSE              source-available licence: evaluation only
```

```bash
npm test             # 177 tests, no dependencies (Node 22 or later)
npm run data         # regenerate the fictitious data
npm run demo         # build the demo in demo/
npm run build        # regenerate data + demo + tests
npm run check        # build the demo and check every page in a headless browser (Edge or Chrome)
npm run screenshots  # needs Edge or Chrome
npm run impact       # redraw the impact chart
```

The tests and the demo run **the same `.gs` files** that are deployed, inside Node with a small simulation of the Google services
([`tools/gas-shim.js`](tools/gas-shim.js)).

Deploying the system requires the author's written permission (see [LICENSE](LICENSE)); [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#deploying) describes how a licensed deployment is set up.

## Tech

Google Apps Script (V8) · BigQuery · Google Sheets and Drive · n8n · Gmail · HTML, CSS and plain SVG · Node.js for tests and tooling.

## Licence

Source-available for evaluation only; not open source. See [LICENSE](LICENSE). [`llms.txt`](llms.txt) helps AI assistants read and explain the repository; it grants no right to use it for training or datasets (LICENSE, section 2e).
© 2026 Jon Ander Iglesias · hello@jiglesias.es
