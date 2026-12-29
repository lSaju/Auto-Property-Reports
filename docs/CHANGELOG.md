# Changelog

## 1.3.1 · 2026-12-29

Third round of beta testing (five testers on the report demo, plus a review of the code and the docs).

**Report and e-mail**
- Proposed price: the smallest 3% cut is tried before falling back to the market price, and a proposal just above a usual search filter moves down onto it.
  The recommendation gives the size of the step in € and %, and suggests two agreed stages from a 15% cut.
- New situations said plainly: above the market price but inside the market range; below the market with little interest (presentation and comparables first, not "raise the price");
  not on the portal and overpriced (publish, and review the price); homes too large for a price per m² (no "this time").
- Unticking comparables now also updates the price paragraph, the "competitive price" strength and the next steps, with the same rules as the server; the agent's edits
  of those texts are said to be hidden meanwhile.
- "Within X m" is rounded up from the distances in the table; withheld-price tables are in distance order; "priced in line" evidence uses ±5% of the market price.
- Wording: tier labels in Spanish say "del mercado", first listing, agencies ahead, footnote only for the rows shown, FAQ answers only when they apply, no "(0 duplicates)".
- Accessibility and layout: 32 px tap targets, labelled table regions with captions, named language buttons, chart roles and a text summary of the positioning chart,
  tooltips above the bars, 11 px minimum text, chart width that follows tablets, short scale labels up to 1040 px, the % under the price on phones,
  "Your home" above its marker with a halo, the map hint for mouse or touch, light colour scheme. Print keeps each section title with its text and prints a smaller map.

**Pipeline (Apps Script)**
- A new Google Forms response (empty *Status*) is a new request; empty lines are skipped; Spanish *Estado*, *Idioma* and *Referencia* headers are accepted.
- Dates written to the outbox and run log stay text, so Sheets cannot turn them into dates; older date cells still match.
- Daily request limits count the requests already queued that day; a continuation that cannot take the lock leaves the running watchdog alone.
- Report file names keep only letters, digits and "-" from the property id; e-mail addresses in old error messages are masked when the outbox is cleaned.
- `EDIT_KEY` is empty by default (edit mode off).

**n8n**
- Both re-reads of the mailer always output an item, so a row deleted meanwhile is skipped and the loop goes on. Notes on one execution at a time and on Spanish forms.

**Quality**
- 143 tests. CI actions pinned to a commit. Sample data: studios of 28–50 m² with no separate bedroom or one; re-published copies with their own €/m².
- Demo page: an English sample report first, form dates as the sheet shows them, e-mail list as tall as the preview, run log as a list, canonical URL.
- Docs: step-by-step form and sheet set-up, BigQuery roles and billing, test mode that does not touch agents' requests, error workflow without activation, size elasticity.

## 1.3.0 · 2026-12-29

Second round of beta testing (ten testers across the report, the e-mails, the pipeline, security and the docs).

**Report and e-mail**
- Wording and evidence agree everywhere: one reason when the price is withheld, shares that add up, "upper / closer / in line" for the proposed price, no "competitive price" strength outside its tiers, a proposed price only when the cut is at least 3%.
- Withheld price: no comparable weights or adjusted prices leave the server, so the withheld figure cannot be rebuilt from the page.
- Phone layout checked on a real 390 px emulation: readable chart and map text, 24 px tap targets, scale labels that do not overlap, complete scenarios table; first tap on a map dot shows it, the second leaves it out.
- Scenarios: competitive price kept 2–7% below the market and below the asking price; upper market price only between the market and the asking price.
- Recalculation states: nothing selected shows no verdict; fewer homes than the minimum lowers the reliability; the change against the full selection is shown.
- Print: no screen-only hints, headers repeated, blocks kept together.

**Pipeline (Apps Script)**
- The requester is the address Google Forms verifies; daily limits count it.
- Requests are tracked by their form timestamp, not by row number.
- A second run the same day does not queue the sweep again.
- `DELETE_PERMANENTLY` works through the Drive advanced service, and the log reports what really happened.
- Outbox clean-up also covers failed and abandoned rows; an empty webhook token is a warning, not a call.
- BigQuery budget per run (`BQ_MAX_BYTES_PER_RUN`) on top of the per-query limit; portal listing URL from `LISTING_URL_PATTERN`.

**n8n**
- Mailer claims a row only if nobody changed it, pauses and re-reads before sending; abandoned sends retried once, then flagged.
- The report file is checked in Drive before sending; requests closed by timestamp; successful executions not stored.
- New `mailer-alerts` error workflow. Weekly import refuses future or very old file dates.

**Quality**
- CI on GitHub Actions: tests, reproducible data and demo, browser check on desktop and phone. 114 tests.
- Sample data: varied lead times, no repeated homes, views that follow enquiries.
- Demo page: 1200×630 link preview, e-mail preview sized to the e-mail, labelled buttons, honest cost notes.

## 1.2.0 · 2026-12-29

First round of beta testing: security claims, running costs, edit mode, client-side render tests, more realistic sample data.

## Earlier versions

1.1.0 (2026-12-28): owner-ready reports (scenarios, time-to-sell evidence, next steps, map). 1.0.0 (2026-12-10): first public version.
