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
  function makeSheet(name, ss) {
    const sh = { name, rows: [], frozen: 0 };
    const fit = (r, c) => { while (sh.rows.length < r) sh.rows.push([]); sh.rows.forEach(row => { while (row.length < c) row.push(''); }); };
    const width = () => Math.max(0, ...sh.rows.map(r => r.length));
    const range = (r, c, nr = 1, nc = 1) => ({
      getValues: () => { fit(r + nr - 1, c + nc - 1); return sh.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); },
      setValues: v => { fit(r + v.length - 1, c + v[0].length - 1); v.forEach((row, i) => row.forEach((x, j) => { sh.rows[r - 1 + i][c - 1 + j] = x; })); return api; },
      // As the sheet shows them (strings), like n8n reads them
      getDisplayValues: () => range(r, c, nr, nc).getValues().map(row => row.map(x => (x instanceof Date ? x.toISOString().slice(0, 19).replace('T', ' ') : String(x)))),
      getValue: () => { fit(r, c); return sh.rows[r - 1][c - 1]; },
      setValue: x => { fit(r, c); sh.rows[r - 1][c - 1] = x; return api; },
    });
    const api = {
      getName: () => name, getLastRow: () => sh.rows.length, getLastColumn: () => width(),
      getDataRange: () => range(1, 1, Math.max(sh.rows.length, 1), Math.max(width(), 1)),
      getRange: range, appendRow: r => { sh.rows.push(r.slice()); return api; }, setFrozenRows: n => { sh.frozen = n; },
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
