// Loads the Apps Script sources into a fresh Node VM context with the gas-shim, so tests and the demo
// run exactly the code that is deployed. Returns the context (every .gs global is a property of it).
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

export function loadGas({ config = {}, requests } = {}) {
  const ctx = vm.createContext({ console });
  vm.runInContext(readFileSync(join(ROOT, 'tools', 'gas-shim.js'), 'utf8'), ctx, { filename: 'gas-shim.js' });
  // Digest and base64 as Apps Script's Utilities return them (signed bytes), for the report's Content-Security-Policy
  Object.assign(ctx.Utilities, {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, s) => Array.from(createHash(alg).update(String(s), 'utf8').digest(), b => (b > 127 ? b - 256 : b)),
    base64Encode: bytes => Buffer.from(bytes.map(b => b & 255)).toString('base64'),
  });
  const files = readdirSync(SRC).filter(f => f.endsWith('.gs')).sort();
  for (const f of files) vm.runInContext(readFileSync(join(SRC, f), 'utf8'), ctx, { filename: f });
  for (const f of readdirSync(SRC).filter(f => f.endsWith('.html'))) ctx.__SHIM.html[f.replace(/\.html$/, '')] = readFileSync(join(SRC, f), 'utf8');

  // Fictitious environment: one spreadsheet for requests, one for the outbox, a Drive root folder
  const S = ctx.__SHIM;
  const root = S.newRootFolder('Property reports');
  vm.runInContext(`setConfig_(${JSON.stringify({
    REQUESTS_SHEET_ID: 'sheet-requests', QUEUE_SHEET_ID: 'sheet-outbox', REPORTS_FOLDER_ID: root,
    // The demo's edit key is public on purpose (the demo page tells it); a real deployment has none until EDIT_KEY is set
    FIXED_NOW: '2026-12-07', EDIT_KEY: 'change-me', ...config,
  })})`, ctx);
  const req = ctx.SpreadsheetApp.openById('sheet-requests').insertSheet('Requests');
  req.appendRow(['Timestamp', 'Status', 'Email address', 'Office', 'Team', 'Property ID', 'Language', 'Reason']);
  for (const r of requests || ctx.SAMPLE_DATA.requests) req.appendRow([r.timestamp, r.status, r.agent_email, r.office, r.team, r.property_id, r.language, r.reason]);
  ctx.ROOT_FOLDER_ID = root;
  return ctx;
}

/** Runs the daily pipeline the way Apps Script would: dailyRun, then every continueRun trigger it schedules. */
export function runDaily(ctx, maxBatches = 50) {
  ctx.dailyRun();
  for (let i = 0; i < maxBatches; i++) {
    const t = ctx.__SHIM.triggers.find(x => x.getHandlerFunction() === 'continueRun');
    if (!t) break;
    ctx.continueRun();
  }
  return ctx;
}

/** Rows of a tab as objects keyed by the header. */
export function tabObjects(ctx, sheetId, tab) {
  const sh = ctx.SpreadsheetApp.openById(sheetId).getSheetByName(tab);
  if (!sh) return [];
  const [h, ...rows] = sh._rows;
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
