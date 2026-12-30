/**
 * HTML REPORT
 * ---------------------------------------------------------------------------
 * One self-contained HTML file per property: styles, script and data inline, no CDN, no tracking.
 * It opens in any browser (also offline, as an e-mail attachment) and prints to PDF.
 * The page renders itself from the embedded model (ReportClient.html).
 */

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

/** Same djb2 hash as the client: the page never contains the edit key itself. */
function editHash_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); }

/**
 * What the page embeds: the model minus what the owner does not need (internal team data, the run's kind,
 * engine diagnostics). The agent's own contact stays: the owner is meant to have it.
 */
function publicModel_(model) {
  var m = JSON.parse(JSON.stringify(model)), c = getConfig_();
  delete m.kind;
  ['teamLeadEmail', 'team', 'office', 'mandate'].forEach(function (k) { delete m.property[k]; });
  if (m.comparables && c.LISTING_LINKS === false) m.comparables.rows.forEach(function (r) { r.l = ''; });
  return m;
}

function renderReport_(model) {
  var c = getConfig_();
  var data = {
    model: publicModel_(model), ui: REPORT_UI, langs: c.LANGS, sources: LEAD_SOURCES, types: TYPES, recs: RECOMMENDATIONS,
    // The page rewrites the price paragraph and the price step of the next steps when comparables are unticked
    plan: OWNER_TEXTS.plan, priceTexts: { priceBelowQuiet: SECTION_TEXTS.priceBelowQuiet, priceBelowQuietVisOk: SECTION_TEXTS.priceBelowQuietVisOk, insideRange: SECTION_TEXTS.insideRange,
      priceSlightlyWide: SECTION_TEXTS.priceSlightlyWide, priceSlightlyNoMargin: SECTION_TEXTS.priceSlightlyNoMargin, withdrawn: SECTION_TEXTS.withdrawn },
    tiers: PRICE_TIERS.map(function (t) { return { key: t.key, max: isFinite(t.max) ? t.max : null, color: t.color, label: t.label, advice: t.advice }; }),
    // No key set: no edit mode at all
    editHash: c.EDIT_KEY ? editHash_(String(c.EDIT_KEY)) : ''
  };
  // "</" inside JSON would close the <script> element early
  var json = JSON.stringify(data).replace(/</g, '\\u003c');
  var ui = REPORT_UI[model.lang] || REPORT_UI.en, script = include_('ReportClient');
  // Only this exact script may run: no external resource, no injected script, no form, no <base> (Content-Security-Policy)
  var digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, script, Utilities.Charset.UTF_8));
  var csp = "default-src 'none'; script-src 'sha256-" + digest + "'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  return '<!DOCTYPE html>\n<html lang="' + model.lang + '"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">' +
    '<title>' + esc_(ui.title + ' ' + model.id + ' · ' + model.property.address) + '</title><style>' + include_('ReportStyles') + '</style></head>' +
    '<body><main class="wrap" id="app">' + staticSummary_(model) + '</main>' +
    '<script type="application/json" id="report-data">' + json + '</script>' +
    '<script>' + script + '</script></body></html>';
}

/**
 * What the file shows before (or without) its script: previews in Gmail, Outlook or Drive, and
 * browsers with JavaScript off. The script replaces it with the interactive report.
 */
function staticSummary_(m) {
  var L = m.lang, ui = REPORT_UI[L] || REPORT_UI.en, T = m.texts[L], P = m.property, Pr = m.price;
  var row = function (k, v) { return '<tr><th scope="row" style="text-align:left;padding:4px 16px 4px 0;font-weight:600">' + esc_(k) + '</th><td>' + esc_(v) + '</td></tr>'; };
  var html = '<div class="static"><p class="eyebrow">' + esc_(ui.title + ' · ' + P.id) + '</p><h1>' + esc_(P.address) + '</h1>' +
    '<p>' + esc_(P.district + ', ' + P.town) + '</p><table>' +
    row(ui.kAsking, fmtInt_(P.price, L) + ' €') + row(ui.kUnit, fmtInt_(P.unit, L) + ' €/m²') +
    (Pr.published ? row(ui.kMarket, fmtInt_(Pr.reference, L) + ' €/m²') + row(ui.kDiff, signOf_(Pr.deviation) + fmtPct_(100 * Pr.deviation, L, 1) + ' %') : '') +
    row(P.published ? ui.kDays : ui.kDaysPortfolio, fmtInt_(P.daysOnMarket, L)) + row(ui.kLeads, fmtInt_(m.leads.total, L)) + '</table>' +
    '<h2>' + esc_(ui.recTitle) + '</h2><p>' + esc_(T.recommendation) + '</p><p>' + esc_(T.intro) + '</p><p>' + esc_(T.price) + '</p></div>';
  return L === 'en' ? enTypo_(html) : html;
}

/** BH-1043_2026-12-07_es.html. Anything but letters, digits and "-" in the id becomes "-": the n8n mailer only sends files named like this. */
function reportFileName_(model) {
  return String(model.id).replace(/[^A-Za-z0-9-]/g, '-') + '_' + model.generatedOn + '_' + model.lang + '.html';
}
