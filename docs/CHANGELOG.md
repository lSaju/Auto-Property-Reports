# Changelog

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

## 1.2.0

First round of beta testing: security claims, running costs, edit mode, client-side render tests, more realistic sample data.
