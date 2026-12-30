/**
 * PIPELINE
 * ---------------------------------------------------------------------------
 * dailyRun()      time trigger, every morning at RUN_HOUR
 *   1. prepare    load the day's data once (BigQuery -> JSON cache in Drive) and build the job list:
 *                 - form requests in "Pending"  -> "In queue"
 *                 - proactive sweep: listings that reach day 20, 31, 61, 91... without an enquiry
 *   2. batches    for each job: model -> HTML report in today's Drive folder -> outbox row.
 *                 Stops after BATCH_SECONDS and re-schedules itself (continueRun) to stay under
 *                 Apps Script's 6-minute limit; the cursor lives in Script Properties.
 *   3. finalise   pings the n8n webhook (n8n sends the e-mails and marks rows SENT / requests Done),
 *                 writes the run log (counts, BigQuery bytes and cost) and deletes folders older
 *                 than RETENTION_DAYS.
 * A script lock prevents two runs from overlapping. Progress is saved after every report, and a
 * watchdog trigger resumes the run if Apps Script stops it mid-batch; a run left unfinished on an
 * earlier day is closed (its pending form requests go back to "Pending") before today's starts.
 */

var REQ_STATUS = { PENDING: 'Pending', QUEUED: 'In queue', DONE: 'Done', NOT_FOUND: 'Not found', DUPLICATE: 'Duplicate', ERROR: 'Error' };
var OUTBOX_HEADERS = ['batch_id', 'created_at', 'status', 'kind', 'property_id', 'lang', 'to', 'cc', 'bcc', 'subject',
                      'body_html', 'file_id', 'file_name', 'file_url', 'price_published', 'request_row', 'sent_at', 'error', 'claimed_by',
                      'request_ts', 'claimed_at', 'attempts', 'requester'];
var RUN_LOG_HEADERS = ['run_id', 'started', 'finished', 'form_jobs', 'sweep_jobs', 'reports', 'errors', 'price_not_published',
                       'batches', 'bq_bytes', 'bq_cost_usd'];
// Columns Google Sheets must keep as plain text: a date-looking string written to a normal cell becomes a real date,
// and a Date read back never equals "2026-12-07" or the form timestamp (a second run would then queue every e-mail again)
var OUTBOX_TEXT_COLS = ['created_at', 'request_ts', 'claimed_at', 'sent_at'];
var RUN_LOG_TEXT_COLS = ['run_id', 'started', 'finished'];
var PROP = { RUN: 'RUN_STATE' };
var LOG_LINES_ = [];

function log_(msg) { LOG_LINES_.push(msg); if (typeof Logger !== 'undefined') Logger.log(msg); }

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

function dailyRun() {
  var t0 = Date.now();
  withLock_(function () {
    var st = getRunState_();
    if (st && st.runId.slice(0, 10) === isoDate_(todayMs_())) { log_('WARN  Today\'s run is already in progress: continuing it'); return processBatch_(t0); }
    if (st) abandonRun_(st);
    prepareRun_();
    processBatch_(t0);
  });
}

function continueRun() {
  var t0 = Date.now();
  // The triggers are removed only once the lock is ours: a continuation that fires while another execution holds the
  // lock must not delete that execution's watchdog (the run would then never resume if it is stopped)
  withLock_(function () { deleteTriggers_('continueRun'); if (getRunState_()) processBatch_(t0); });
}

/**
 * A run from an earlier day that never finished (an error, a quota, a stopped trigger): the reports
 * already queued stay in the outbox; form requests it did not reach go back to "Pending" so today's
 * run picks them up. Sweep jobs are not carried over: today's sweep recomputes them.
 */
function abandonRun_(st) {
  var c = getConfig_();
  log_('WARN  Unfinished run ' + st.runId + ' (' + st.cursor + ' jobs done): closing it before today\'s run');
  try {
    resumeCursor_(st);   // a report queued just before the stop is not asked for again
    var jobs = readJson_(DriveApp.getFolderById(st.folderId), '_jobs_' + st.runId + '.json') || [];
    var rows = jobs.slice(st.cursor).filter(function (j) { return j.kind === 'form' && j.row; });
    if (rows.length) {
      var sh = sheet_(c.REQUESTS_SHEET_ID, c.REQUESTS_TAB), H = headerIndex_(sh.getDataRange().getValues()[0]);
      rows.forEach(function (j) { sh.getRange(j.row, H.status + 1).setValue(REQ_STATUS.PENDING); });
    }
  } catch (e) { log_('WARN  Could not restore the requests of ' + st.runId + ': ' + e.message); }
  setRunState_(null);
}

/** Installs the daily trigger (run once by hand from the editor, or from the menu when the script is bound to a sheet). */
function installTriggers() {
  var c = getConfig_();
  deleteTriggers_('dailyRun');
  ScriptApp.newTrigger('dailyRun').timeBased().everyDays(1).atHour(c.RUN_HOUR).inTimezone(c.TIMEZONE).create();
  log_('INFO  dailyRun scheduled every day at ' + c.RUN_HOUR + ':00 (' + c.TIMEZONE + ')');
}

/** Manual report for one property, outside the daily run: returns the Drive file URL. */
function buildReportFor(propertyId, lang) {
  var idx = indexData_(loadDayData_(dayFolder_()));
  var m = buildReportModel_(propertyId, idx, { lang: lang ? parseLang_(lang) : undefined, kind: 'manual' });
  if (!m) throw new Error('Property not found: ' + propertyId);
  var f = dayFolder_().createFile(reportFileName_(m), renderReport_(m), MimeType.HTML);
  return f.getUrl();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Property reports')
    .addItem('Run now', 'dailyRun').addItem('Install daily trigger', 'installTriggers').addToUi();
}

// ---------------------------------------------------------------------------
// 1. Prepare
// ---------------------------------------------------------------------------

function prepareRun_() {
  var c = getConfig_(), started = runClock_();
  var runId = isoDate_(todayMs_()) + '_' + (c.FIXED_NOW ? pad2_(c.RUN_HOUR) + '00' : Utilities.formatDate(new Date(), c.TIMEZONE, 'HHmm'));
  log_('START Run ' + runId + (c.TEST_MODE ? ' (TEST MODE)' : ''));
  var folder = dayFolder_();
  var data = loadDayData_(folder), idx = indexData_(data);
  var jobs = [], seen = {}, marks = [];

  if (c.RUN_FORM_REQUESTS) {
    var sh = sheet_(c.REQUESTS_SHEET_ID, c.REQUESTS_TAB), range = sh.getDataRange(), values = range.getValues(), H = headerIndex_(values[0]);
    // A request is known by its form timestamp (as the sheet displays it, which is what n8n reads), not by its row:
    // rows move when someone sorts or deletes lines in the response sheet. The row number is kept for people.
    var shown = H.timestamp >= 0 ? range.getDisplayValues() : null;
    // The daily limits count what earlier runs of the same day already queued (a second run by hand gets no fresh allowance)
    // ...and one report per property and requester a day holds across those runs too
    var inOutbox = outboxRequestRows_(), used = formRowsToday_(), perKey = used.keys, perRequester = {}, already = used.total;
    for (var r = 1; r < values.length; r++) {
      var status = String(values[r][H.status]).trim(), ts = shown ? String(shown[r][H.timestamp]).trim() : '';
      // Google Forms leaves Status empty on a new response (it is not a question): an empty status is a new request.
      // A completely empty line (no property) is skipped silently.
      if (status === '' && String(values[r][H.property_id]).trim() === '') continue;
      // "In queue" with no e-mail in the outbox: a run marked it and then stopped before queuing it. It is retried.
      // An outbox of an older version may hold the timestamp as a date in the sheet's own format: the same instant is the same request.
      var sent = ts ? inOutbox.ts[ts] || inOutbox.ts[sheetStamp_(values[r][H.timestamp])] : inOutbox.row[r + 1];
      // The mailer could not send it: a person has to look (the reason is in the outbox). Never prepared again by itself, every day
      if (status === REQ_STATUS.QUEUED && sent === 'ERROR') { marks.push([r + 1, REQ_STATUS.ERROR]); log_('WARN  Row ' + (r + 1) + ': the mailer could not send its report (see "error" in the outbox), marked Error; set it to Pending to try again'); continue; }
      if (status === REQ_STATUS.QUEUED && !sent) log_('WARN  Row ' + (r + 1) + ' was left "In queue" without a report: retrying it');
      else if (status !== REQ_STATUS.PENDING && status !== '') continue;
      var pid = String(values[r][H.property_id]).trim().toUpperCase();
      if (!idx.properties[pid]) { marks.push([r + 1, REQ_STATUS.NOT_FOUND]); log_('WARN  Row ' + (r + 1) + ': ' + pid + ' not in the portfolio'); continue; }
      // The form's e-mail field is typed by people: only company addresses receive a report; otherwise it goes to the listing agent
      var asked = String(values[r][H.agent_email]).trim(), requester = allowedRequester_(asked);
      if (asked && !requester) log_('WARN  Row ' + (r + 1) + ': ' + asked + ' is not a company address, the report goes to the listing agent');
      // One report per property and requester per day: repeated submissions are marked, not sent again
      var key = pid + '|' + (requester || '-'), who = requester || '-';
      if (perKey[key]) { marks.push([r + 1, REQ_STATUS.DUPLICATE]); log_('INFO  Row ' + (r + 1) + ': same request as ' + (perKey[key] === true ? 'one already answered today' : 'row ' + perKey[key]) + ', marked Duplicate'); continue; }
      if (already + jobs.length >= c.MAX_FORM_REPORTS_PER_DAY || (used.by[who] || 0) + (perRequester[who] || 0) >= c.MAX_FORM_REPORTS_PER_REQUESTER) {
        log_('WARN  Row ' + (r + 1) + ': daily limit of form reports reached, it stays Pending for tomorrow'); continue;
      }
      perKey[key] = r + 1; perRequester[who] = (perRequester[who] || 0) + 1;
      jobs.push({ kind: 'form', propertyId: pid, lang: parseLang_(values[r][H.language]), requester: requester, requesterName: requester ? nameFromEmail_(requester) : '', row: r + 1, ts: ts });
      marks.push([r + 1, REQ_STATUS.QUEUED]);
      seen[pid] = true;
    }
  }
  var formJobs = jobs.length;

  if (c.RUN_SWEEP) {
    // A second run the same day (started by hand, or after a failure) does not queue the sweep again:
    // a property that already has an e-mail created today is skipped
    var sweep = [], today = outboxToday_();
    data.properties.forEach(function (p) {
      var pid = String(p.property_id);
      if (seen[pid] || today[pid] || !p.portal_ad_id || p.portal_state !== 'active') return;   // only live listings, and not twice the same day
      var days = daysWithoutLead_(p, idx.leads[pid]);
      if (sweepDue_(days)) sweep.push({ kind: 'sweep', propertyId: pid, lang: parseLang_(p.lang), days: days });
    });
    if (c.TEST_MODE && c.TEST_MAX_PROPERTIES > 0) sweep = sweep.slice(0, c.TEST_MAX_PROPERTIES);
    jobs = jobs.concat(sweep);
  }
  log_('INFO  ' + formJobs + ' form requests + ' + (jobs.length - formJobs) + ' sweep reports');
  // Jobs and state are saved BEFORE the requests change status: if the execution stops in between, the next run
  // finds the requests still Pending (or "In queue" with no e-mail, which it retries), never lost
  writeJson_(folder, '_jobs_' + runId + '.json', jobs);
  setRunState_({ runId: runId, folderId: folder.getId(), cursor: 0, base: batchRows_(runId).length, started: started, t0: Date.now(), batches: 0,
                 formJobs: formJobs, sweepJobs: jobs.length - formJobs, reports: 0, errors: 0, notPublished: 0, bytes: data.bytes || 0 });
  if (marks.length) marks.forEach(function (mk) { sh.getRange(mk[0], H.status + 1).setValue(mk[1]); });
}

/**
 * An ERROR row written by this script (the report itself failed: there is no file) is worth another try. One written by the
 * mailer (it has a file: a refused address, a bounced attachment...) would fail again every day, so it is not queued again.
 */
function isReportError_(o) { return o.status === 'ERROR' && !String(o.file_id || '').trim(); }

/** Requests that already have an e-mail in the outbox, by form timestamp and by row: 'OK' (queued, being sent or sent) or 'ERROR' (the mailer gave up). */
function outboxRequestRows_() {
  var out = { ts: {}, row: {} };
  outboxRows_().forEach(function (o) {
    if (isReportError_(o)) return;
    var set = function (map, k) { if (map[k] !== 'OK') map[k] = o.status === 'ERROR' ? 'ERROR' : 'OK'; };
    if (o.request_ts !== '') set(out.ts, o.request_ts);
    if (o.request_row !== '' && o.request_row !== undefined) set(out.row, Number(o.request_row));
  });
  return out;
}

/** Properties with an e-mail created today (a report that failed in this script does not count: it is tried again). */
function outboxToday_() {
  var today = isoDate_(todayMs_()), out = {};
  outboxRows_().forEach(function (o) { if (o.created_at === today && !isReportError_(o)) out[String(o.property_id)] = true; });
  return out;
}

/**
 * Form reports already queued today: in total, per requester ('-' = no valid company address, sent to the listing agent) and
 * the property|requester pairs already answered (not the ones the mailer could not send: those may be asked for again).
 */
function formRowsToday_() {
  var today = isoDate_(todayMs_()), out = { total: 0, by: {}, keys: {} };
  outboxRows_().forEach(function (o) {
    if (o.created_at !== today || o.kind !== 'form' || isReportError_(o)) return;
    out.total++;
    // Rows of an older version have no "requester" column: their "to" is the requester or the agent
    var who = String(o.requester || '').trim() || allowedRequester_(o.to) || '-'; out.by[who] = (out.by[who] || 0) + 1;
    if (o.status !== 'ERROR') out.keys[String(o.property_id) + '|' + who] = true;
  });
  return out;
}

/**
 * A cell as the text the code compares: an older outbox (or a sheet without plain-text columns) returns real dates,
 * which are turned back into the strings this code wrote ('2026-12-07', '2026-12-05 10:42:00').
 */
function isDateCell_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
function sheetDay_(v) { return isDateCell_(v) ? Utilities.formatDate(v, getConfig_().TIMEZONE, 'yyyy-MM-dd') : String(v === undefined || v === null ? '' : v).trim(); }
function sheetStamp_(v) { return isDateCell_(v) ? Utilities.formatDate(v, getConfig_().TIMEZONE, 'yyyy-MM-dd HH:mm:ss') : String(v === undefined || v === null ? '' : v).trim(); }

/** Outbox rows as objects; an empty list when there is no outbox yet. */
function outboxRows_() {
  var c = getConfig_();
  try {
    var sh = SpreadsheetApp.openById(c.QUEUE_SHEET_ID).getSheetByName(c.QUEUE_TAB);
    if (!sh || sh.getLastRow() < 2) return [];
    var v = sh.getDataRange().getValues(), h = v[0];
    return v.slice(1).map(function (row) {
      var o = {}; h.forEach(function (k, i) { o[k] = row[i]; });
      o.status = String(o.status); o.kind = String(o.kind || ''); o.created_at = sheetDay_(o.created_at); o.request_ts = sheetStamp_(o.request_ts);
      return o;
    });
  } catch (e) { log_('WARN  Outbox not readable: ' + e.message); return []; }
}

/** The day's data: from the Drive cache when an earlier batch already loaded it. */
function loadDayData_(folder) {
  var cached = readJson_(folder, '_data.json');
  if (cached) return cached;
  var data = loadDailyData_();
  writeJson_(folder, '_data.json', data);
  log_('INFO  Data loaded and cached (' + Math.round((data.bytes || 0) / 1048576) + ' MB processed)');
  return data;
}

// ---------------------------------------------------------------------------
// 2. Batches
// ---------------------------------------------------------------------------

/** t0 = when this execution started (data loading counts against the 6-minute limit too). */
function processBatch_(t0) {
  var c = getConfig_(), st = getRunState_();
  t0 = t0 || Date.now();
  // Watchdog: if Apps Script stops this execution, the run resumes from the last saved report
  deleteTriggers_('continueRun');
  ScriptApp.newTrigger('continueRun').timeBased().after(8 * 60 * 1000).create();
  var folder = DriveApp.getFolderById(st.folderId);
  var jobs = readJson_(folder, '_jobs_' + st.runId + '.json') || [];
  var idx = indexData_(loadDayData_(folder));
  var outbox = sheet_(c.QUEUE_SHEET_ID, c.QUEUE_TAB, OUTBOX_HEADERS, OUTBOX_TEXT_COLS);
  st.batches++;
  resumeCursor_(st);
  for (var done = 0; st.cursor < jobs.length; done++) {
    if (done > 0 && Date.now() - t0 > c.BATCH_SECONDS * 1000) break;
    var job = jobs[st.cursor], rows = [];
    try {
      var m = buildReportModel_(job.propertyId, idx, { lang: job.lang, kind: job.kind });
      var file = folder.createFile(reportFileName_(m), renderReport_(m), MimeType.HTML);
      var mail = buildEmail_(m, job);
      rows.push([st.runId, isoDate_(todayMs_()), 'PENDING', job.kind, m.id, m.lang, mail.to, mail.cc, mail.bcc, mail.subject,
                 mail.html, file.getId(), file.getName(), file.getUrl(), m.price.published ? 'yes' : 'no', job.row || '', '', '', '', job.ts || '', '', 0, job.kind === 'form' ? job.requester || '-' : '']);
      st.reports++;
      if (!m.price.published) st.notPublished++;
      log_('OK    ' + job.kind + ' ' + m.id + ' (' + m.lang + ')' + (m.price.published ? '' : ' · price not published'));
    } catch (e) {
      st.errors++;
      rows.push([st.runId, isoDate_(todayMs_()), 'ERROR', job.kind, job.propertyId, job.lang, '', '', '', '', '', '', '', '', '', job.row || '', '', String(e && e.message || e), '', job.ts || '', '', 0, job.kind === 'form' ? job.requester || '-' : '']);
      log_('ERROR ' + job.propertyId + ': ' + (e && e.message || e));
    }
    // One row and one saved cursor per report; a stop between the two is settled by resumeCursor_
    appendRows_(outbox, rows, OUTBOX_HEADERS, OUTBOX_TEXT_COLS);
    st.cursor++;
    setRunState_(st);
  }
  if (st.cursor < jobs.length) {
    deleteTriggers_('continueRun');
    ScriptApp.newTrigger('continueRun').timeBased().after(60 * 1000).create();
    log_('PAUSE Time budget reached at ' + st.cursor + '/' + jobs.length + ': continuing in 1 minute');
    return st;
  }
  return finaliseRun_(st);
}

/**
 * If Apps Script stopped the last execution after writing an outbox row but before saving the cursor, that job is already
 * queued: every job writes exactly one row with the run's batch_id, so the rows say how far the run really got
 * (st.base: rows with the same batch_id from before this run, when two runs start in the same minute).
 */
function batchRows_(runId) { return outboxRows_().filter(function (o) { return String(o.batch_id) === runId; }); }

function resumeCursor_(st) {
  var rows = batchRows_(st.runId).slice(st.base || 0);
  if (rows.length <= st.cursor) return;
  log_('WARN  ' + (rows.length - st.cursor) + ' report(s) were queued just before the last execution stopped: not queued again');
  rows.slice(st.cursor).forEach(function (o) {
    if (isReportError_(o)) { st.errors++; return; }
    st.reports++; if (o.price_published === 'no') st.notPublished++;
  });
  st.cursor = rows.length;
  setRunState_(st);
}

/** Adds rows at the end. A sheet has a fixed grid (1,000 rows when new): it grows first, and the new rows keep the plain-text columns. */
function appendRows_(sh, rows, headers, textCols) {
  var first = sh.getLastRow() + 1, max = sh.getMaxRows(), need = first + rows.length - 1 - max;
  if (need > 0) {
    var add = Math.max(need, 500);
    sh.insertRowsAfter(max, add);
    (textCols || []).forEach(function (k) { sh.getRange(max + 1, headers.indexOf(k) + 1, add, 1).setNumberFormat('@'); });
  }
  sh.getRange(first, 1, rows.length, headers.length).setValues(rows);
}

// ---------------------------------------------------------------------------
// 3. Finalise
// ---------------------------------------------------------------------------

function finaliseRun_(st) {
  var c = getConfig_();
  // The run is over as soon as every report is queued: clear the state first, so nothing below can leave it stuck
  setRunState_(null);
  deleteTriggers_('continueRun');
  if (st.reports) notifyN8n_(st);
  var cost = round_(st.bytes / Math.pow(1024, 4) * c.USD_PER_TB, 4);
  try {
    // Local time of the office (TIMEZONE); "finished" adds the real time the run took
    var finished = st.started + Math.max(Date.now() - (st.t0 || Date.now()), 0);
    sheet_(c.QUEUE_SHEET_ID, c.RUN_LOG_TAB, RUN_LOG_HEADERS, RUN_LOG_TEXT_COLS).appendRow([st.runId, localStamp_(st.started), localStamp_(finished),
      st.formJobs, st.sweepJobs, st.reports, st.errors, st.notPublished, st.batches, st.bytes, cost]);
  } catch (e) { log_('WARN  Run log not written: ' + e.message); }
  try { purgeOldFolders_(); } catch (e) { log_('WARN  Retention skipped: ' + e.message); }
  try { purgeOutbox_(); } catch (e) { log_('WARN  Outbox clean-up skipped: ' + e.message); }
  log_('END   ' + st.reports + ' reports queued, ' + st.errors + ' errors, ' + st.batches + ' batch(es), BigQuery ≈ ' + cost + ' USD');
  return st;
}

/** Tells n8n there is a batch to send. If it fails, n8n's own hourly schedule picks the batch up anyway. */
function notifyN8n_(st) {
  var c = getConfig_();
  if (!c.N8N_WEBHOOK_URL) { log_('INFO  No webhook configured: the n8n schedule will send the batch'); return; }
  // The token travels in a header: never over plain http
  if (!/^https:\/\//i.test(String(c.N8N_WEBHOOK_URL))) { log_('WARN  N8N_WEBHOOK_URL must start with https://: webhook not called, the schedule will send the batch'); return; }
  // Without a token n8n (header auth) would refuse the call anyway: say why instead of sending an empty header
  if (!String(c.N8N_WEBHOOK_TOKEN || '').trim()) { log_('WARN  N8N_WEBHOOK_TOKEN is empty (set it in Script Properties): webhook not called, the schedule will send the batch'); return; }
  try {
    var res = UrlFetchApp.fetch(c.N8N_WEBHOOK_URL, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
      headers: { 'X-Webhook-Token': c.N8N_WEBHOOK_TOKEN }, payload: JSON.stringify({ batch_id: st.runId, reports: st.reports }) });
    var code = res.getResponseCode();
    if (code >= 200 && code < 300) log_('INFO  n8n webhook: HTTP ' + code);
    else log_('WARN  n8n webhook answered HTTP ' + code + ': the schedule will send the batch');
  } catch (e) { log_('WARN  n8n webhook failed (' + e.message + '): the schedule will retry'); }
}

/**
 * Day folders are named YYYY-MM-DD; the ones older than RETENTION_DAYS go to the Drive bin (Drive empties it after
 * about 30 days), or are deleted for good with DELETE_PERMANENTLY. Only folders this system created (they hold its
 * _data.json cache) are touched, never a folder someone made by hand.
 */
function purgeOldFolders_() {
  var c = getConfig_(), limit = todayMs_() - c.RETENTION_DAYS * DAY_MS, it = DriveApp.getFolderById(c.REPORTS_FOLDER_ID).getFolders();
  var deleted = 0, binned = 0;
  // DELETE_PERMANENTLY needs the Drive advanced service (declared in appsscript.json). Without it the folders still
  // go to the bin, and the log says so: it never reports a permanent deletion that did not happen.
  var permanent = !!c.DELETE_PERMANENTLY && typeof Drive !== 'undefined' && !!(Drive.Files && Drive.Files.remove);
  if (c.DELETE_PERMANENTLY && !permanent) log_('WARN  DELETE_PERMANENTLY is on but the Drive advanced service is not enabled: old folders go to the Drive bin instead');
  while (it.hasNext()) {
    var f = it.next(), d = parseDate_(f.getName());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.getName()) || !(d < limit) || !f.getFilesByName('_data.json').hasNext()) continue;
    try {
      if (permanent) { Drive.Files.remove(f.getId()); deleted++; }
      else { f.setTrashed(true); binned++; }
    } catch (e) { log_('WARN  Could not delete folder ' + f.getName() + ': ' + e.message); }
  }
  if (deleted) log_('INFO  ' + deleted + ' folder(s) older than ' + c.RETENTION_DAYS + ' days deleted permanently');
  if (binned) log_('INFO  ' + binned + ' folder(s) older than ' + c.RETENTION_DAYS + ' days moved to the Drive bin');
}

/**
 * Outbox rows older than OUTBOX_KEEP_DAYS that are finished (SENT or ERROR) or abandoned (SENDING: n8n stopped half-way)
 * keep the audit trail (batch, dates, property, status) and lose the personal data. PENDING rows are left alone.
 */
function purgeOutbox_() {
  var c = getConfig_(), sh = SpreadsheetApp.openById(c.QUEUE_SHEET_ID).getSheetByName(c.QUEUE_TAB);
  if (!sh || sh.getLastRow() < 2 || !(c.OUTBOX_KEEP_DAYS > 0)) return;
  var v = sh.getDataRange().getValues(), h = v[0], limit = todayMs_() - c.OUTBOX_KEEP_DAYS * DAY_MS, n = 0;
  var blank = ['to', 'cc', 'bcc', 'subject', 'body_html', 'file_url', 'requester'].map(function (k) { return h.indexOf(k); }).filter(function (i) { return i >= 0; });
  var errCol = h.indexOf('error');
  for (var r = 1; r < v.length; r++) {
    if (!/^(SENT|ERROR|SENDING)$/.test(String(v[r][h.indexOf('status')])) || !(parseDate_(sheetDay_(v[r][h.indexOf('created_at')])) < limit)) continue;
    // The error text stays (it is the audit trail) but loses the addresses n8n writes into it ("recipient x@domain")
    var err = errCol >= 0 ? String(v[r][errCol]) : '', masked = maskEmails_(err);
    if (!blank.some(function (i) { return v[r][i] !== ''; }) && masked === err) continue;
    blank.forEach(function (i) { if (v[r][i] !== '') sh.getRange(r + 1, i + 1).setValue(''); });
    if (masked !== err) sh.getRange(r + 1, errCol + 1).setValue(masked);
    n++;
  }
  if (n) log_('INFO  ' + n + ' e-mail(s) older than ' + c.OUTBOX_KEEP_DAYS + ' days blanked in the outbox');
}

/** "recipient ana.lopez@gmail.com" -> "recipient …@gmail.com": the domain is enough to understand an error. */
function maskEmails_(s) { return String(s).replace(/[^\s@<>"(),;:]+@([a-z0-9-]+(\.[a-z0-9-]+)+)/gi, '…@$1'); }

/** 'yyyy-MM-dd HH:mm:ss' in the office's time zone. With FIXED_NOW the clock is already the office's wall clock. */
function localStamp_(ms) {
  var c = getConfig_();
  if (c.FIXED_NOW) return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
  return Utilities.formatDate(new Date(ms), c.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

// ---------------------------------------------------------------------------
// Helpers: lock, state, Drive, Sheets
// ---------------------------------------------------------------------------

/** Clock for the run log: the real time, or the run hour (office time) on the pinned day when FIXED_NOW is set (demo, tests). */
function runClock_() {
  var c = getConfig_();
  return c.FIXED_NOW ? parseDate_(c.FIXED_NOW) + c.RUN_HOUR * 3600000 : Date.now();
}

/** A company address from the form, or '' (unknown domains and malformed values are refused). */
function allowedRequester_(email) {
  var e = String(email || '').trim().toLowerCase(), m = /^[a-z0-9._%+-]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/.exec(e);
  if (!m) return '';
  var domains = (getConfig_().ALLOWED_REQUESTER_DOMAINS || []).map(function (d) { return String(d).toLowerCase(); });
  return domains.indexOf(m[1]) >= 0 ? e : '';
}

// Shared mailboxes: nobody is called "Info"
var GENERIC_MAILBOX_ = /^(info|admin|administracion|office|oficina|sales|ventas|contact|contacto|hello|hola|team|equipo|support|soporte|data|datos|marketing|mail|no|noreply|reception|recepcion|test|qa)$/i;

/** 'hugo.serrano@…' -> 'Hugo', 'maria-jose.lopez@…' -> 'Maria Jose' (for the greeting); '' when the address does not look like a name. */
function nameFromEmail_(email) {
  var parts = String(email).split('@')[0].split(/[._]/)[0].split('-');
  if (GENERIC_MAILBOX_.test(parts[0]) || !parts.every(function (p) { return /^[a-z]{2,}$/i.test(p); })) return '';
  return parts.map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); }).join(' ');
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) { log_('WARN  Another execution holds the lock'); return null; }
  try { return fn(); } finally { lock.releaseLock(); }
}

function getRunState_() { var v = PropertiesService.getScriptProperties().getProperty(PROP.RUN); return v ? JSON.parse(v) : null; }
function setRunState_(st) {
  var p = PropertiesService.getScriptProperties();
  if (st) p.setProperty(PROP.RUN, JSON.stringify(st)); else p.deleteProperty(PROP.RUN);
}

function deleteTriggers_(handler) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t); });
}

function dayFolder_() {
  var root = DriveApp.getFolderById(getConfig_().REPORTS_FOLDER_ID), name = isoDate_(todayMs_());
  var it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

function readJson_(folder, name) {
  var it = folder.getFilesByName(name);
  return it.hasNext() ? JSON.parse(it.next().getBlob().getDataAsString()) : null;
}

function writeJson_(folder, name, obj) {
  var it = folder.getFilesByName(name), s = JSON.stringify(obj);
  if (it.hasNext()) it.next().setContent(s); else folder.createFile(name, s, MimeType.PLAIN_TEXT);
}

/** Opens a tab; creates it with headers when it does not exist (outbox and run log). textCols: columns kept as plain text. */
function sheet_(spreadsheetId, tab, headers, textCols) {
  var ss = SpreadsheetApp.openById(spreadsheetId), sh = ss.getSheetByName(tab);
  if (!sh) {
    if (!headers) throw new Error('Missing tab: ' + tab);
    sh = ss.insertSheet(tab); sh.appendRow(headers); sh.setFrozenRows(1);
  } else if (headers && sh.getLastColumn() < headers.length) {
    // An outbox made by an older version: the new columns are added at the end, the existing ones never move
    var have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    if (headers.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    if (headers.slice(0, have.length).every(function (h, i) { return h === have[i]; })) sh.getRange(1, have.length + 1, 1, headers.length - have.length).setValues([headers.slice(have.length)]);
    else throw new Error('Tab ' + tab + ': unexpected columns, expected ' + headers.join(', '));
  }
  // Plain text ('@') on the whole column, new rows included: Sheets would otherwise turn "2026-12-07" into a date
  (textCols || []).forEach(function (k) {
    var i = headers.indexOf(k), last = sh.getLastRow(); if (i < 0) return;
    // Real dates left by an older version are written back as text first: with '@' alone they would show as a serial number
    var old = last > 1 ? sh.getRange(2, i + 1, last - 1, 1).getValues() : [], dates = old.some(function (r) { return isDateCell_(r[0]); });
    sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
    if (dates) sh.getRange(2, i + 1, last - 1, 1).setValues(old.map(function (r) { return [k === 'created_at' ? sheetDay_(r[0]) : sheetStamp_(r[0])]; }));
  });
  return sh;
}

/** Form header -> column index. Accepts the usual variants of each column name. */
function headerIndex_(row) {
  // Accents dropped first, so the Spanish headers of Google Forms ("Dirección de correo electrónico") match too
  var norm = row.map(function (h) { return String(h).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }), H = {};
  var want = { status: ['status', 'estado'], property_id: ['propertyid', 'property', 'reference', 'referencia', 'inmueble'], language: ['language', 'reportlanguage', 'idioma'],
               // The address Google Forms verifies ("Email address", collected from the signed-in account) wins over one typed in a question
               agent_email: ['emailaddress', 'direcciondecorreoelectronico', 'agentemail', 'email', 'correoelectronico'], timestamp: ['timestamp', 'marcatemporal'] };
  var optional = { timestamp: true };
  Object.keys(want).forEach(function (k) {
    H[k] = -1;
    for (var i = 0; i < want[k].length && H[k] < 0; i++) H[k] = norm.indexOf(want[k][i]);
    if (H[k] < 0 && !optional[k]) throw new Error('Request form: column not found: ' + k);
  });
  return H;
}
