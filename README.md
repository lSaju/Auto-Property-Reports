**English** · [Español](README.es.md)

# Auto Property Reports · automated market reports for every listing

Every morning this system decides which properties need a market report, studies each one against the comparable homes around it,
builds an **interactive HTML report** (English or Spanish, printable to PDF) and e-mails it to the listing agent and their team lead.
Agents can also ask for a report through a form and get it the next morning.

It runs on **Google Apps Script**, **BigQuery** and **n8n**: no servers to maintain, one warehouse query a day, and e-mails sent from Gmail.

> **Note:** based on a system I designed and built for a real-estate brokerage in Spain, in production since February 2026.
> This repository is a reimplementation with fictitious data: "Brisa Homes", its towns, agents, listings and figures are all made up.

**Live demo:** [lsaju.github.io/Auto-Property-Reports/demo](https://lsaju.github.io/Auto-Property-Reports/demo/) · or open [`demo/index.html`](demo/index.html) locally (no server needed). The entry page says what to look at, in order:
**1.** a sample report as the owner sees it, **2.** the e-mail the agent receives, **3.** the daily run behind them (form, outbox, run log). AI assistants: see [`llms.txt`](llms.txt).

![Owner report: summary with three key points and a recommendation](assets/screenshots/02-report-overview.png)

More screenshots in [What it looks like](#what-it-looks-like).

---

## Impact

The system went live in **February 2026**. What changed for the business:

| | Before | With the system |
|---|---|---|
| Who gets a report | Only the properties an agent asked about | Every listing that stalls, automatically, plus every form request |
| When | When someone had time to prepare it | The next morning, every day |
| Criteria | Each person's own comparables and judgement | One engine and one set of rules for the whole company |
| Format | Static documents | Interactive report: the agent can adjust comparables and simulate prices in front of the owner |
| Language | One | English or Spanish, per agent, switchable in the report |

![Weekly price reductions agreed with owners, 2026 against 2025, indexed](assets/impact-price-reductions.svg)

**Price corrections.** In 2026 the number of price reductions agreed with owners grew by **+33.5 %** compared with the same period of 2025.
Overpriced homes are the main reason listings stall, and the report gives the agent objective market evidence to have that conversation with the owner.
The rise is a correlation, not an isolated effect: other factors (market, team, season) also play a part.

**Customer service.** Owners stop waiting for the agent to "look into the market": they receive the same evidence the agency uses,
with the comparable homes listed one by one and a clear recommendation. Agents get a nudge on day 20, 31, 61… without enquiries,
before a listing goes stale, instead of finding out at the monthly review.

---

## How it works

```
 Request form ─┐                                          ┌─► Drive: one folder per day, one HTML report per property
               ├─► Apps Script (daily, 09:00) ─► engine ──┤
 Daily sweep ──┘        │ one BigQuery load a day         └─► Outbox sheet ─► n8n ─► Gmail (report attached)
                        ▼                                                      │
                  portfolio · enquiries · portal stats ·                       └─► marks SENT, closes the request
                  market feed · closings
```

1. **What to report.** Form requests in *Pending* (moved to *In queue*), plus a **proactive sweep**: published listings that reach
   **day 20, 31, 61, 91…** without a new enquiry.
2. **Data, once a day.** Six queries (portfolio, enquiries, portal positioning, weekly portal stats, market feed, closings) run once,
   are cached as JSON in the day's Drive folder and reused by every batch. The run log records the bytes processed and the cost.
3. **Study.** The [comparables engine](#the-comparables-engine) estimates the market price per m² and how much to trust it.
4. **Report.** One self-contained HTML file per property (no CDN, works offline as an attachment) with eight sections.
5. **E-mail.** Apps Script never sends mail: it writes the e-mail (recipients, subject, body, Drive file) to an **outbox** sheet and calls
   an n8n webhook. n8n sends it with Gmail, marks the row *SENT* and closes the form request. An hourly schedule in n8n is the safety net.
6. **Housekeeping.** Batches stop under Apps Script's 6-minute limit and re-schedule themselves; a lock prevents overlapping runs;
   folders older than 7 days are deleted; **test mode** sends everything to one mailbox with the real recipients in a banner.

### The report, section by section

| # | Section | What it shows | Criteria |
|---|---|---|---|
| 1 | The property | Type, size, price, days on market, enquiries | |
| 2 | Portal visibility | How many agencies advertise the same home on the main portal and our position | Exclusive / shown first / behind another agency |
| 3 | Enquiries | Donut by source, days since the last one | Alert from day 20 |
| 4 | Price positioning | Market reference, P25–P75 range, confidence, 9-tier scale, **price simulator** | Not published when confidence is low |
| 5 | Comparable market | Every comparable home with distance, size, price, adjusted €/m² and weight; **untick homes and the reference recalculates** | Duplicates across portals merged |
| 6 | Absorption and closings | How long comparables stayed on the market; negotiation margin of recent closings in the district | Margin only with 3+ closings |
| 7 | Online performance | Weekly views and e-mail contacts (26 weeks), last 4 weeks vs previous 4 | |
| 8 | Agent activity | Viewings, brochures, enquiries handled | |

The agent can switch language, edit any paragraph before sharing (edit mode, saved in their browser) and save it as PDF.

### The comparables engine

[`src/Comparables.gs`](src/Comparables.gs), about 350 lines with no dependencies:

1. **Duplicates.** The market feed aggregates every portal, so the same home appears several times. Records with the same type,
   area within 3 % and same rooms are merged when they were re-published at the same spot (≤ 40 m, little overlap in time) or share the price (≤ 150 m).
2. **Weights.** Each candidate gets *attribute similarity* (weighted Gower distance over area, rooms, baths, subtype, condition and amenities)
   × *proximity* (Gaussian kernel whose bandwidth adapts to how dense the area is) × *freshness* (withdrawn listings lose weight with age).
   The long tail and the property itself get zero. If too few homes are similar enough, the similarity threshold relaxes step by step,
   and the confidence is lowered.
3. **Outliers.** Robust z-score (MAD) of log price per m² inside the weighted neighbourhood.
4. **Size elasticity.** Bigger homes cost less per m². A weighted regression of log(€/m²) on log(area) adjusts every comparable to the
   subject's size, damped when the subject is far outside the sample's sizes.
5. **Reference.** Weighted median of the adjusted prices, with P25–P75 as the market range.
6. **Confidence.** Effective sample size, dispersion and distance → high / medium / low. Low means the price sections are **not published**
   and the e-mail explains why: a wrong number in front of an owner costs more than no number.

---

## What it looks like

| | |
|---|---|
| ![Demo entry page](assets/screenshots/01-demo-start.png) **Demo entry page**: what it is and where to start | ![Price versus market](assets/screenshots/03-price-and-simulator.png) **Price versus market**, with simulator |
| ![Report gallery](assets/screenshots/11-demo-reports.png) **All reports** of the run, each in a different situation | ![Daily run](assets/screenshots/12-demo-daily-run.png) **Daily run**: form, outbox, run log |
| ![Comparables table](assets/screenshots/04-comparables.png) **Comparables**: untick a home, the reference recalculates | ![Enquiries donut](assets/screenshots/05-enquiries-and-activity.png) **Enquiries** by source |
| ![Weekly portal activity](assets/screenshots/06-portal-activity.png) **Portal activity** and agent activity | ![Report in Spanish](assets/screenshots/07-spanish.png) **Spanish** version |
| ![Price not published](assets/screenshots/08-price-not-published.png) **Low confidence**: price withheld, with the reason | ![E-mail of the sweep](assets/screenshots/10-email-sweep.png) **E-mail** sent on day 31 without enquiries |

<img src="assets/screenshots/09-mobile.png" alt="Report on a phone" width="260">

---

## Repository

```
src/                 Apps Script project (what gets deployed)
  Pipeline.gs        daily run, batches, outbox, webhook, run log, retention
  Data.gs            data layer (sample or BigQuery) and candidate selection
  Queries.gs         the six BigQuery queries (generic schema)
  Comparables.gs     comparables engine
  Analysis.gs        property -> report model, criteria for every paragraph
  Texts.gs           every text in English and Spanish, the 9 price tiers
  Report.gs          renders the self-contained HTML report
  ReportStyles.html  report CSS (print styles included)
  ReportClient.html  report script: charts in plain SVG, simulator, recalculation, edit mode, language switch
  Email.gs           recipients and e-mail body
  Config.gs          settings with safe defaults (overridden by src/config.js, not in git)
  SampleData.gs      generated fictitious data
n8n/                 workflow templates: report mailer, weekly positioning import
tools/               sample data generator, Apps Script simulator for Node, demo builder, screenshots
tests/run.mjs        42 tests: engine, criteria, e-mails, pipeline end to end, report
docs/                architecture (English and Spanish)
```

```bash
npm test             # 42 tests, no dependencies
npm run build        # regenerate data + demo + tests
npm run screenshots  # needs Edge or Chrome
```

The tests and the demo run **the same `.gs` files** that are deployed, inside Node with a small simulation of the Google services
([`tools/gas-shim.js`](tools/gas-shim.js)).

To deploy your own copy, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#deploying).

## Tech

Google Apps Script (V8) · BigQuery · Google Sheets and Drive · n8n · Gmail · HTML, CSS and plain SVG · Node.js for tests and tooling.

## Licence

Source-available for evaluation only; not open source. See [LICENSE](LICENSE).
© 2026 Jon Ander Iglesias · hello@jiglesias.es
