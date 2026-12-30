/*
 * In-memory simulation of the Apps Script services the pipeline uses (SpreadsheetApp, DriveApp,
 * PropertiesService, LockService, ScriptApp, UrlFetchApp, HtmlService, Utilities, Logger).
 * Lets the same .gs files run in the Node tests and the demo build. Nothing here is uploaded to Apps Script.
 * Inspect what happened through globalThis.__SHIM (sheets, drive, fetches, triggers).
 */
(function (G) {
  const S = G.__SHIM = { sheets: {}, drive: {}, fetches: [], triggers: [], props: {}, html: {}, logs: [], seq: 0 };
  const id = p => p + '_' + (++S.seq);

  // ---------- Sheets ----------
  // Like Google Sheets, a date-looking string written to a cell becomes a real date (getValues then returns a Date),
  // unless the column is formatted as plain text ('@'). The tests see the same coercion the real sheet applies.
  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
  // The spreadsheet's time zone is the office's (Europe/Madrid), as in the real deployment
  const TZ = 'Europe/Madrid';
  const wall = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return { s: p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second, ms: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) }; };
  const coerce = (x, text) => {
    if (text || typeof x !== 'string') return x;
    const m = DATE_RE.exec(x.trim()); if (!m) return x;
    const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    return new Date(guess - (wall(guess).ms - guess));   // that wall-clock time in the sheet's zone
  };
  S.displayDate = d => wall(d.getTime()).s;
  function makeSheet(name, ss) {
    // The grid is finite, as in Google Sheets: a range beyond it throws until rows or columns are inserted
    const sh = { name, rows: [], frozen: 0, textCols: new Map(), maxRows: 1000, maxCols: 26 };
    const isText = (r, c) => r <= (sh.textCols.get(c) || 0);   // plain text down to that row: inserted rows need the format again
    const put = (r, c, x) => { sh.rows[r - 1][c - 1] = coerce(x, isText(r, c)); };
    const fit = (r, c) => { while (sh.rows.length < r) sh.rows.push([]); sh.rows.forEach(row => { while (row.length < c) row.push(''); }); };
    const width = () => Math.max(0, ...sh.rows.map(r => r.length));
    const range = (r, c, nr = 1, nc = 1) => { if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sh.maxRows || c + nc - 1 > sh.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.'); return {
      getValues: () => { fit(r + nr - 1, c + nc - 1); return sh.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); },
      setValues: v => { fit(r + v.length - 1, c + v[0].length - 1); v.forEach((row, i) => row.forEach((x, j) => put(r + i, c + j, x))); return api; },
      setNumberFormat: f => { for (let k = c; k < c + nc; k++) { if (f === '@') sh.textCols.set(k, Math.max(sh.textCols.get(k) || 0, r + nr - 1)); else sh.textCols.delete(k); } return api; },
      // As the sheet shows them (strings), like n8n reads them
      getDisplayValues: () => range(r, c, nr, nc).getValues().map(row => row.map(x => (x instanceof Date ? S.displayDate(x) : String(x)))),
      getValue: () => { fit(r, c); return sh.rows[r - 1][c - 1]; },
      setValue: x => { fit(r, c); put(r, c, x); return api; },
    }; };
    const api = {
      getName: () => name, getLastRow: () => sh.rows.length, getLastColumn: () => width(),
      getDataRange: () => range(1, 1, Math.max(sh.rows.length, 1), Math.max(width(), 1)),
      getRange: range, getMaxRows: () => sh.maxRows, getMaxColumns: () => sh.maxCols,
      insertRowsAfter: (after, n) => { if (after !== sh.maxRows) throw new Error('shim: rows are only inserted at the end'); sh.maxRows += n; return api; },
      insertColumnsAfter: (after, n) => { sh.maxCols += n; return api; },
      // appendRow grows the grid by itself, as the real one does
      appendRow: r => { sh.rows.push([]); const n = sh.rows.length; sh.maxRows = Math.max(sh.maxRows, n); r.forEach((x, i) => { sh.rows[n - 1][i] = coerce(x, isText(n, i + 1)); }); return api; }, setFrozenRows: n => { sh.frozen = n; },
      _rows: sh.rows,
    };
    return api;
  }
  G.SpreadsheetApp = {
    openById: sid => {
      if (!S.sheets[sid]) S.sheets[sid] = {};
      const tabs = S.sheets[sid];
      return { getSheetByName: n => tabs[n] || null, insertSheet: n => (tabs[n] = makeSheet(n)) };
    },
    getUi: () => ({ createMenu: () => { const m = { addItem: () => m, addToUi: () => {} }; return m; } }),
  };

  // ---------- Drive ----------
  const iter = arr => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  function makeFile(name, content, mime, parent) {
    const f = { id: id('file'), name, content: String(content), mime, parent, trashed: false };
    S.drive[f.id] = f;
    return {
      getId: () => f.id, getName: () => f.name, getUrl: () => 'https://drive.example/file/' + f.id, setTrashed: t => { f.trashed = t; },
      setContent: c => { f.content = String(c); }, getBlob: () => ({ getDataAsString: () => f.content }), getMimeType: () => f.mime, _f: f,
    };
  }
  function makeFolder(name, parent) {
    const d = { id: id('folder'), name, parent, folder: true, trashed: false, files: [], folders: [] };
    S.drive[d.id] = d;
    const api = {
      getId: () => d.id, getName: () => d.name, setTrashed: t => { d.trashed = t; },
      createFile: (n, c, m) => { const f = makeFile(n, c, m, d.id); d.files.push(f); return f; },
      createFolder: n => { const f = makeFolder(n, d.id); d.folders.push(f); return f; },
      getFilesByName: n => iter(d.files.filter(f => !f._f.trashed && f.getName() === n)),
      getFiles: () => iter(d.files.filter(f => !f._f.trashed)),
      getFoldersByName: n => iter(d.folders.filter(f => !S.drive[f.getId()].trashed && f.getName() === n)),
      getFolders: () => iter(d.folders.filter(f => !S.drive[f.getId()].trashed)),
    };
    d.api = api;
    return api;
  }
  S.newRootFolder = name => makeFolder(name, null).getId();
  G.DriveApp = { getFolderById: fid => { const d = S.drive[fid]; if (!d || !d.folder) throw new Error('No folder ' + fid); return d.api; } };
  G.MimeType = { HTML: 'text/html', PLAIN_TEXT: 'text/plain' };

  // ---------- Properties, lock, triggers, fetch ----------
  G.PropertiesService = { getScriptProperties: () => ({
    getProperty: k => (k in S.props ? S.props[k] : null), setProperty: (k, v) => { S.props[k] = String(v); },
    deleteProperty: k => { delete S.props[k]; }, getProperties: () => ({ ...S.props }),
  }) };
  G.LockService = { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) };
  G.ScriptApp = {
    newTrigger: fn => {
      const t = { fn, kind: '' };
      const b = { timeBased: () => b, after: ms => { t.kind = 'after ' + ms + ' ms'; return b; }, everyDays: n => { t.kind = 'every ' + n + ' day(s)'; return b; },
        atHour: h => { t.kind += ' at ' + h; return b; }, inTimezone: () => b,
        create: () => { const api = { getHandlerFunction: () => fn, _t: t }; S.triggers.push(api); return api; } };
      return b;
    },
    getProjectTriggers: () => S.triggers.slice(),
    deleteTrigger: t => { S.triggers = S.triggers.filter(x => x !== t); },
  };
  G.UrlFetchApp = { fetch: (url, opts) => { S.fetches.push({ url, opts }); return { getResponseCode: () => 200, getContentText: () => '{"ok":true}' }; } };

  // ---------- Html, utilities, logger ----------
  G.HtmlService = { createHtmlOutputFromFile: n => { if (!(n in S.html)) throw new Error('No html file ' + n); return { getContent: () => S.html[n] }; } };
  const p2 = n => String(n).padStart(2, '0');
  G.Utilities = {
    formatDate: (d, tz, f) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
        .formatToParts(d).map(x => [x.type, x.value]));
      return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
    },
    sleep: () => {},
  };
  G.Logger = { log: m => S.logs.push(String(m)) };
})(globalThis);
