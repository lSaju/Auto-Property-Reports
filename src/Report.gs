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

function renderReport_(model) {
  var c = getConfig_();
  var data = {
    model: model, ui: REPORT_UI, langs: c.LANGS, sources: LEAD_SOURCES, types: TYPES,
    tiers: PRICE_TIERS.map(function (t) { return { key: t.key, max: isFinite(t.max) ? t.max : null, color: t.color, label: t.label, advice: t.advice }; }),
    editHash: editHash_(String(c.EDIT_KEY))
  };
  // "</" inside JSON would close the <script> element early
  var json = JSON.stringify(data).replace(/</g, '\\u003c');
  var ui = REPORT_UI[model.lang] || REPORT_UI.en;
  return '<!DOCTYPE html>\n<html lang="' + model.lang + '"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>' + esc_(ui.title + ' ' + model.id) + '</title><style>' + include_('ReportStyles') + '</style></head>' +
    '<body><div class="wrap" id="app"><noscript>' + esc_(model.texts[model.lang].intro) + '</noscript></div>' +
    '<script type="application/json" id="report-data">' + json + '</script>' +
    '<script>' + include_('ReportClient') + '</script></body></html>';
}

function reportFileName_(model) {
  return model.id + '_' + model.generatedOn + '_' + model.lang + '.html';
}
