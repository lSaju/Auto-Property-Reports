// Test bench. No dependencies: node tests/run.mjs
// Runs the deployed code (src/*.gs) in Node with simulated Google services and the fictitious data.
//   1. Helpers and the comparables engine (duplicates, weights, elasticity, reference, confidence)
//   2. Criteria: sweep days, price tiers, language parsing, texts in both languages
//   3. E-mails: recipients, CC exclusions, BCC, test mode, variants
//   4. Pipeline end to end: form statuses, outbox, batching under the time budget, webhook, run log, retention
//   5. HTML report: self-contained (no external scripts), embedded data, client-side recalculation
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { loadGas, runDaily, tabObjects } from '../tools/load-gas.mjs';

let ok = 0, fail = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + String(e.stack || e.message).split('\n').slice(0, 4).join('\n   ')); } };
const fresh = opts => loadGas(opts);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} ≉ ${b} (±${tol})`);

/* ====================================================================== 1. ENGINE */
{
  const G = fresh();
  test('weighted quantiles: unweighted median and interpolation', () => {
    assert.deepEqual(G.weightedQuantiles_([1, 2, 3], [1, 1, 1], [0.5]), [2]);
    near(G.weightedQuantiles_([10, 20], [1, 1], [0.5])[0], 15, 1e-9);
    assert.equal(G.weightedQuantiles_([5, 100], [1, 0], [0.5])[0], 5, 'zero weight ignored');
  });
  test('haversine distance ~111 km per degree of latitude', () => near(G.distanceM_(40, 1, 41, 1), 111195, 50));
  test('number formatting per language', () => {
    assert.equal(G.fmtInt_(1234567, 'en'), '1,234,567');
    assert.equal(G.fmtInt_(1234567, 'es'), '1.234.567');
    assert.equal(G.fmtPct_(12.345, 'es', 1), '12,3');
  });

  const base = { market_id: 'A', subject_id: 'S', type: 'flat', subtype: 'apartment', condition: 'good', total_area: 90, bedrooms: 3, bathrooms: 2,
    price: 270000, price_per_sqm: 3000, lat: 39.9, lon: 1.62, status: 'active', days_on_market: 30, listings: 1, sources: 'Portal A', operation: 'sale' };
  test('duplicates: same home re-published at the same spot is merged, sources combined', () => {
    const recs = G.marketToComparables_([base, { ...base, market_id: 'B', lat: 39.90005, price: 271000, sources: 'Portal B' }]);
    assert.equal(recs.length, 1);
    assert.equal(recs[0].listings, 2);
    assert.match(recs[0].sources, /Portal A.*Portal B/);
  });
  test('duplicates: a different home next door is kept', () => {
    const recs = G.marketToComparables_([base, { ...base, market_id: 'B', total_area: 120, price: 360000 }]);
    assert.equal(recs.length, 2);
  });
  test('similarity: identical attributes score 1, very different ones much lower', () => {
    const s = { type: 'flat', subtype: 'apartment', condition: 'good', area: 90, rooms: 3, baths: 2 };
    const [same, diff] = G.attributeSimilarity_(s, [{ ...s }, { ...s, area: 160, rooms: 5, baths: 3, subtype: 'penthouse', condition: 'renovate' }]);
    near(same, 1, 1e-9);
    assert.ok(diff < 0.5, 'diff ' + diff);
  });

  // Synthetic market with a known structure: €/m² = 3000 · (area/90)^-0.2 · noise
  const synth = [];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) {
    const area = 50 + rnd() * 110, up = 3000 * Math.pow(area / 90, -0.2) * (0.92 + rnd() * 0.16);
    synth.push({ ...base, market_id: 'M' + i, total_area: Math.round(area), bedrooms: Math.max(1, Math.round(area / 32)), price: Math.round(up * area), price_per_sqm: up,
      lat: 39.9 + (rnd() - 0.5) * 0.02, lon: 1.62 + (rnd() - 0.5) * 0.02, dist_m: null });
  }
  const subject = { id: 'S', type: 'flat', subtype: 'apartment', condition: 'good', area: 90, rooms: 3, baths: 2, unitPrice: 3600, price: 324000, lat: 39.9, lon: 1.62 };
  const A = G.analyseProperty_(subject, G.marketToComparables_(synth));
  test('engine: reference price recovers the synthetic market (≈3000 €/m² at 90 m²)', () => {
    assert.ok(A.ok, A.reason);
    near(A.reference.m2Median, 3000, 120, 'median');
    assert.ok(A.reference.m2P25 < A.reference.m2Median && A.reference.m2Median < A.reference.m2P75);
  });
  test('engine: elasticity is negative (bigger homes cost less per m²)', () => assert.ok(A.reference.elasticity < 0 && A.reference.elasticity > -0.35));
  test('engine: dense, homogeneous sample -> publishable confidence', () => { assert.ok(A.confidence.publish); assert.ok(A.confidence.nEffective >= 8); });
  test('engine: the subject itself never weighs in', () => {
    const own = G.marketToComparables_([{ ...base, market_id: 'S' }, ...synth]);
    const r = G.analyseProperty_(subject, own);
    assert.equal(r.sample.find(c => c.id === 'S').weight, 0);
  });
  test('engine: no candidates / no area / tiny sample are refused with a reason', () => {
    assert.equal(G.analyseProperty_(subject, []).reason, 'no_candidates');
    assert.equal(G.analyseProperty_({ ...subject, area: 0 }, G.marketToComparables_(synth)).reason, 'no_area');
    assert.equal(G.analyseProperty_(subject, G.marketToComparables_(synth.slice(0, 3))).reason, 'small_sample');
  });
  test('engine: outliers (x3 price) are dropped', () => {
    const withOut = synth.concat([{ ...base, market_id: 'X', total_area: 90, price: 810000, price_per_sqm: 9000, dist_m: 10 }]);
    const r = G.analyseProperty_(subject, G.marketToComparables_(withOut));
    assert.equal(r.sample.find(c => c.id === 'X').weight, 0);
  });
  test('engine: very large homes are never published (priced by budget, not per m²)', () => {
    const big = synth.map(s => ({ ...s, total_area: s.total_area * 6, price: s.price * 6 }));
    const r = G.analyseProperty_({ ...subject, area: 560, unitPrice: 2500 }, G.marketToComparables_(big));
    assert.ok(!r.ok || r.confidence.publish === false);
  });
}

/* ====================================================================== 2. CRITERIA AND TEXTS */
{
  const G = fresh();
  test('sweep fires on day 20, 31, 61, 91 and never in between', () => {
    const due = []; for (let d = 0; d <= 125; d++) if (G.sweepDue_(d)) due.push(d);
    assert.deepEqual(due, [20, 31, 61, 91, 121]);
  });
  test('price tiers: 9 contiguous tiers, boundaries are exclusive upper bounds', () => {
    assert.equal(G.PRICE_TIERS.length, 9);
    assert.equal(G.priceTier_(-0.30).index, 1);
    assert.equal(G.priceTier_(0).tier.key, 'in_line');
    assert.equal(G.priceTier_(0.02).tier.key, 'slightly_above');
    assert.equal(G.priceTier_(0.5).index, 9);
  });
  test('language parsing from free form answers', () => {
    for (const s of ['Español', 'spanish', 'es', 'Castellano']) assert.equal(G.parseLang_(s), 'es', s);
    for (const s of ['English', 'inglés', 'en']) assert.equal(G.parseLang_(s), 'en', s);
    assert.equal(G.parseLang_('klingon'), 'en', 'falls back to DEFAULT_LANG');
  });
  test('every UI label exists in both languages', () => {
    const en = Object.keys(G.REPORT_UI.en).sort(), es = Object.keys(G.REPORT_UI.es).sort();
    assert.deepEqual(en, es);
  });
  test('report model: texts in both languages with no unfilled {placeholders}', () => {
    const idx = G.indexData_(G.loadDailyData_());
    for (const p of G.SAMPLE_DATA.properties) {
      const m = G.buildReportModel_(p.property_id, idx, {});
      for (const lang of ['en', 'es']) for (const [k, v] of Object.entries(m.texts[lang])) assert.doesNotMatch(String(v), /\{\w+\}/, `${p.property_id} ${lang}.${k}: ${v}`);
    }
  });
  test('report model: unpublished listing has no visibility or portal data', () => {
    const idx = G.indexData_(G.loadDailyData_());
    const m = G.buildReportModel_('BH-1150', idx, {});
    assert.equal(m.visibility.published, false);
    assert.match(m.texts.en.visibility, /not published/);
  });
  test('report model: days without enquiries match the sample (BH-1043 = 31)', () => {
    const idx = G.indexData_(G.loadDailyData_());
    assert.equal(G.buildReportModel_('BH-1043', idx, {}).leads.daysSinceLast, 31);
  });
}

/* ====================================================================== 3. E-MAILS */
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const m = G.buildReportModel_('BH-1078', idx, { lang: 'en' });
  test('form request: to = requester, cc = agent (if different) + team lead', () => {
    const e = G.buildEmail_(m, { kind: 'form', requester: 'someone.else@brisahomes.example' });
    assert.equal(e.to, 'someone.else@brisahomes.example');
    assert.equal(e.cc, 'noa.ferrer@brisahomes.example, marta.vidal@brisahomes.example');
  });
  test('sweep: to = listing agent, subject says how many days', () => {
    const e = G.buildEmail_(m, { kind: 'sweep', days: 9 });
    assert.equal(e.to, 'noa.ferrer@brisahomes.example');
    assert.match(e.subject, /^Market report BH-1078 · [0-9]+ days without enquiries$/);
  });
  test('CC exclusions and BCC per recipient', () => {
    G.setConfig_({ CC_EXCLUDED: ['MARTA.VIDAL@brisahomes.example'], BCC_BY_RECIPIENT: { 'noa.ferrer@brisahomes.example': 'coach@brisahomes.example' } });
    const e = G.buildEmail_(m, { kind: 'sweep' });
    assert.equal(e.cc, '');
    assert.equal(e.bcc, 'coach@brisahomes.example');
    G.setConfig_({ CC_EXCLUDED: [], BCC_BY_RECIPIENT: {} });
  });
  test('test mode: only TEST_EMAIL, [TEST] subject, banner with the real recipients', () => {
    G.setConfig_({ TEST_MODE: true });
    const e = G.buildEmail_(m, { kind: 'sweep' });
    assert.equal(e.to, 'qa@brisahomes.example'); assert.equal(e.cc, ''); assert.equal(e.bcc, '');
    assert.match(e.subject, /^\[TEST\]/);
    assert.match(e.html, /noa\.ferrer@brisahomes\.example/);
    G.setConfig_({ TEST_MODE: false });
  });
  test('price not published -> the e-mail explains why instead of showing a tier', () => {
    const mm = G.buildReportModel_('BH-1135', idx, {});
    assert.equal(mm.price.published, false);
    assert.match(G.buildEmail_(mm, { kind: 'form', requester: 'x@brisahomes.example' }).html, /no incluye el análisis de precio/);
  });
  test('e-mail HTML escapes data (no injection through the address)', () => {
    const mm = JSON.parse(JSON.stringify(m)); mm.property.address = '<img src=x onerror=alert(1)>';
    assert.doesNotMatch(G.buildEmail_(mm, { kind: 'sweep' }).html, /<img src=x/);
  });
}

/* ====================================================================== 4. PIPELINE */
{
  const G = runDaily(fresh());
  const out = tabObjects(G, 'sheet-outbox', 'Outbox'), req = tabObjects(G, 'sheet-requests', 'Requests');
  test('pipeline: 4 form requests + 3 sweep reports queued, no errors', () => {
    assert.equal(out.filter(r => r.kind === 'form').length, 4);
    assert.deepEqual(out.filter(r => r.kind === 'sweep').map(r => r.property_id), ['BH-1043', 'BH-1102', 'BH-1166']);
    assert.ok(out.every(r => r.status === 'PENDING' && r.file_id && r.subject && r.body_html));
  });
  test('pipeline: Pending requests move to "In queue", Done ones are untouched', () => {
    assert.deepEqual(req.map(r => r.Status), ['Done', 'In queue', 'In queue', 'In queue', 'In queue']);
  });
  test('pipeline: report language follows the form (Español -> es)', () => {
    assert.equal(out.find(r => r.property_id === 'BH-1120').lang, 'es');
  });
  test('pipeline: reports saved in a folder named after the day, plus the data cache', () => {
    const folder = Object.values(G.__SHIM.drive).find(f => f.folder && f.name === '2026-12-07');
    assert.ok(folder);
    const names = folder.files.map(f => f.getName());
    assert.ok(names.includes('_data.json'));
    assert.equal(names.filter(n => n.endsWith('.html')).length, 7);
  });
  test('pipeline: run log row and state cleared', () => {
    const log = tabObjects(G, 'sheet-outbox', 'Run log');
    assert.equal(log.length, 1); assert.equal(log[0].reports, 7); assert.equal(log[0].errors, 0);
    assert.equal(G.getRunState_(), null);
  });
  test('pipeline: running again the same day queues nothing new (requests already in queue, sweep once a day by design)', () => {
    G.dailyRun();
    assert.equal(tabObjects(G, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 4);
  });

  const B = fresh({ config: { BATCH_SECONDS: 0, N8N_WEBHOOK_URL: 'https://n8n.example/webhook/reports', N8N_WEBHOOK_TOKEN: 't0k3n' } });
  B.dailyRun();
  test('batching: over the time budget the run stops and schedules continueRun', () => {
    assert.ok(B.__SHIM.triggers.some(t => t.getHandlerFunction() === 'continueRun'));
    assert.ok(B.getRunState_().cursor < 7);
    assert.equal(B.__SHIM.fetches.length, 0, 'webhook only at the end');
  });
  runDaily(B);
  test('batching: continuations finish the job exactly once, then ping n8n once', () => {
    const o = tabObjects(B, 'sheet-outbox', 'Outbox');
    assert.equal(o.length, 7);
    assert.equal(new Set(o.map(r => r.property_id + r.kind)).size, 7);
    assert.equal(B.__SHIM.fetches.length, 1);
    const f = B.__SHIM.fetches[0];
    assert.equal(f.opts.headers['X-Webhook-Token'], 't0k3n');
    assert.deepEqual(JSON.parse(f.opts.payload), { batch_id: '2026-12-07_0900', reports: 7 });
    assert.equal(tabObjects(B, 'sheet-outbox', 'Run log')[0].batches, 7);
    assert.ok(!B.__SHIM.triggers.some(t => t.getHandlerFunction() === 'continueRun'));
  });

  const T = runDaily(fresh({ config: { TEST_MODE: true, TEST_MAX_PROPERTIES: 1, RUN_FORM_REQUESTS: false } }));
  test('test mode + TEST_MAX_PROPERTIES: one sweep report, to the QA mailbox, form untouched', () => {
    const o = tabObjects(T, 'sheet-outbox', 'Outbox');
    assert.equal(o.length, 1); assert.equal(o[0].to, 'qa@brisahomes.example');
    assert.equal(tabObjects(T, 'sheet-requests', 'Requests').filter(r => r.Status === 'Pending').length, 4);
  });

  const R = fresh();
  test('retention: day folders older than RETENTION_DAYS go to the bin, others stay', () => {
    const root = R.DriveApp.getFolderById(R.ROOT_FOLDER_ID);
    ['2026-11-20', '2026-11-29', '2026-11-30', 'templates'].forEach(n => root.createFolder(n));
    runDaily(R);
    const alive = []; const it = root.getFolders(); while (it.hasNext()) alive.push(it.next().getName());
    assert.deepEqual(alive.sort(), ['2026-11-30', '2026-12-07', 'templates']);
  });

  const N = fresh({ requests: [{ timestamp: '2026-12-07 08:00', status: 'Pending', agent_email: 'a@brisahomes.example', property_id: 'bh-9999', language: 'English' }] });
  runDaily(N);
  test('unknown property in the form -> "Not found", no report', () => {
    assert.equal(tabObjects(N, 'sheet-requests', 'Requests')[0].Status, 'Not found');
    assert.equal(tabObjects(N, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 0);
  });
}

/* ====================================================================== 5. HTML REPORT */
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const m = G.buildReportModel_('BH-1043', idx, {});
  const html = G.renderReport_(m);
  test('report: self-contained, no external scripts, styles or fonts', () => {
    assert.doesNotMatch(html, /<script[^>]+src=/i);
    assert.doesNotMatch(html, /<link[^>]+href=/i);
    assert.doesNotMatch(html, /@import|fonts\.googleapis|cdn\./i);
  });
  test('report: embedded JSON cannot close the script element', () => {
    const mm = JSON.parse(JSON.stringify(m)); mm.property.address = '</script><script>alert(1)</script>';
    const h = G.renderReport_(mm);
    assert.equal((h.match(/<\/script>/g) || []).length, 2);
  });
  test('report: the edit key itself is not in the page, only its hash', () => {
    G.setConfig_({ EDIT_KEY: 'super-secret-key' });
    assert.doesNotMatch(G.renderReport_(m), /super-secret-key/);
  });
  test('report: client recalculation with every comparable selected = server reference', () => {
    const data = JSON.parse(html.match(/<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/)[1]);
    const rows = data.model.comparables.rows;
    // Client method (interpolated weighted median) on all rows vs the server's figure
    const pts = rows.map(r => [r.j, r.w]).sort((a, b) => a[0] - b[0]);
    const tot = pts.reduce((s, p) => s + p[1], 0); let acc = 0;
    const cum = pts.map(p => { acc += p[1]; return (acc - p[1] / 2) / tot; });
    const i = cum.findIndex(c => c >= 0.5);
    const ref = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * (0.5 - cum[i - 1]) / (cum[i] - cum[i - 1]);
    near(ref, data.model.price.reference, data.model.price.reference * 0.02, 'reference');
  });
  test('report: the client script parses', () => {
    const js = html.match(/<script>([\s\S]*?)<\/script><\/body>/)[1];
    assert.doesNotThrow(() => new vm.Script(js));
  });
}

console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
