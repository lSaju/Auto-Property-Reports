// Test bench. No dependencies: node tests/run.mjs
// Runs the deployed code (src/*.gs) in Node with simulated Google services and the fictitious data.
//   1. Helpers and the comparables engine (duplicates, weights, elasticity, reference, confidence)
//   2. Criteria: sweep days, price tiers, language parsing, texts in both languages
//   3. E-mails: recipients, CC exclusions, BCC, test mode, variants
//   4. Pipeline end to end: form statuses, outbox, batching under the time budget, webhook, run log, retention
//   5. HTML report: self-contained (no external scripts), embedded data, client-side recalculation
//   6-8. Owner evidence, pipeline and page safety
//   9. Beta-test fixes: scale, scenarios, recommendations, data coherence, minimised page data, edit mode, typography
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
    assert.match(e.subject, /^Market report BH-1078 · .+, Altamar · [0-9]+ days without enquiries$/);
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
    assert.match(G.buildEmail_(mm, { kind: 'form', requester: 'x@brisahomes.example' }).html, /no incluye análisis automático de precio para una vivienda de este tamaño/, 'a size reason: no "this time"');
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
  test('pipeline: 7 form requests + 9 sweep reports queued, no errors', () => {
    assert.equal(out.filter(r => r.kind === 'form').length, 7);
    assert.deepEqual(out.filter(r => r.kind === 'sweep').map(r => r.property_id), ['BH-1043', 'BH-1102', 'BH-1166', 'BH-1196', 'BH-1225', 'BH-1238', 'BH-1253', 'BH-1305', 'BH-1334']);
    assert.ok(out.every(r => r.status === 'PENDING' && r.file_id && r.subject && r.body_html));
  });
  test('pipeline: Pending requests move to "In queue", Done ones are untouched', () => {
    assert.deepEqual(req.map(r => r.Status), ['Done'].concat(Array(7).fill('In queue')));
  });
  test('pipeline: report language follows the form (Español -> es)', () => {
    assert.equal(out.find(r => r.property_id === 'BH-1120').lang, 'es');
  });
  test('pipeline: reports saved in a folder named after the day, plus the data cache', () => {
    const folder = Object.values(G.__SHIM.drive).find(f => f.folder && f.name === '2026-12-07');
    assert.ok(folder);
    const names = folder.files.map(f => f.getName());
    assert.ok(names.includes('_data.json'));
    assert.equal(names.filter(n => n.endsWith('.html')).length, 16);
  });
  test('pipeline: run log row and state cleared', () => {
    const log = tabObjects(G, 'sheet-outbox', 'Run log');
    assert.equal(log.length, 1); assert.equal(log[0].reports, 16); assert.equal(log[0].errors, 0);
    assert.equal(log[0].started, '2026-12-07 09:00:00', 'run log uses the run hour in office time, not midnight or UTC');
    assert.match(log[0].finished, /^2026-12-07 09:0\d:\d\d$/, 'finished = start + the real duration');
    assert.equal(G.getRunState_(), null);
  });
  test('pipeline: running again the same day queues nothing new (requests already in queue, sweep once a day by design)', () => {
    G.dailyRun();
    assert.equal(tabObjects(G, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 7);
  });

  const B = fresh({ config: { BATCH_SECONDS: 0, N8N_WEBHOOK_URL: 'https://n8n.example/webhook/reports', N8N_WEBHOOK_TOKEN: 't0k3n' } });
  B.dailyRun();
  test('batching: over the time budget the run stops and schedules continueRun', () => {
    assert.ok(B.__SHIM.triggers.some(t => t.getHandlerFunction() === 'continueRun'));
    assert.ok(B.getRunState_().cursor < 16);
    assert.equal(tabObjects(B, 'sheet-outbox', 'Outbox').length, B.getRunState_().cursor, 'progress saved report by report');
    assert.equal(B.__SHIM.fetches.length, 0, 'webhook only at the end');
  });
  runDaily(B);
  test('batching: continuations finish the job exactly once, then ping n8n once', () => {
    const o = tabObjects(B, 'sheet-outbox', 'Outbox');
    assert.equal(o.length, 16);
    assert.equal(new Set(o.map(r => r.property_id + r.kind)).size, 16);
    assert.equal(B.__SHIM.fetches.length, 1);
    const f = B.__SHIM.fetches[0];
    assert.equal(f.opts.headers['X-Webhook-Token'], 't0k3n');
    assert.deepEqual(JSON.parse(f.opts.payload), { batch_id: '2026-12-07_0900', reports: 16 });
    assert.equal(tabObjects(B, 'sheet-outbox', 'Run log')[0].batches, 16);
    assert.ok(!B.__SHIM.triggers.some(t => t.getHandlerFunction() === 'continueRun'));
  });

  const T = runDaily(fresh({ config: { TEST_MODE: true, TEST_MAX_PROPERTIES: 1, RUN_FORM_REQUESTS: false } }));
  test('test mode + TEST_MAX_PROPERTIES: one sweep report, to the QA mailbox, form untouched', () => {
    const o = tabObjects(T, 'sheet-outbox', 'Outbox');
    assert.equal(o.length, 1); assert.equal(o[0].to, 'qa@brisahomes.example');
    assert.equal(tabObjects(T, 'sheet-requests', 'Requests').filter(r => r.Status === 'Pending').length, 7);
  });

  const R = fresh();
  test('retention: day folders older than RETENTION_DAYS go to the bin, others stay', () => {
    const root = R.DriveApp.getFolderById(R.ROOT_FOLDER_ID);
    ['2026-11-20', '2026-11-29', '2026-11-30'].forEach(n => root.createFolder(n).createFile('_data.json', '{}'));
    ['templates', '2026-11-01'].forEach(n => root.createFolder(n));   // made by hand: never deleted, even with a date name
    runDaily(R);
    const alive = []; const it = root.getFolders(); while (it.hasNext()) alive.push(it.next().getName());
    assert.deepEqual(alive.sort(), ['2026-11-01', '2026-11-30', '2026-12-07', 'templates']);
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

/* ====================================================================== 6. OWNER EVIDENCE, CONSISTENCY AND SAFETY */
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const models = G.SAMPLE_DATA.properties.map(p => G.buildReportModel_(p.property_id, idx, {}));
  test('dataset: at least 100 properties in the portfolio, every price tier represented', () => {
    assert.ok(G.SAMPLE_DATA.properties.length >= 100);
    const tiers = new Set(models.filter(m => m.price.published).map(m => m.price.tier));
    assert.equal(tiers.size, 9);
  });
  test('realism: comparables within ±40 % of the market price, owners priced like real ones, sensible reviews', () => {
    const pub = models.filter(m => m.price.published);
    for (const m of pub) for (const r of m.comparables.rows) {
      const d = r.j / m.price.referenceExact - 1;
      assert.ok(d > -0.4 && d < 0.4, m.id + ': comparable at ' + Math.round(100 * d) + ' % of the market price');
    }
    const devs = pub.map(m => m.price.deviation);
    assert.ok(Math.min(...devs) > -0.3 && Math.max(...devs) < 0.5, 'subject deviations ' + Math.min(...devs) + '…' + Math.max(...devs));
    assert.ok(devs.filter(d => d < -0.02).length / devs.length <= 0.25, 'too many homes priced below the market');
    assert.ok(devs.filter(d => d > 0.07).length / devs.length >= 0.4, 'most owners of a stuck portfolio ask above the market');
    for (const m of pub) if (m.price.target && m.price.tier >= 7) {
      const cut = 1 - m.price.target / m.property.price;
      assert.ok(cut >= 0.03 && cut <= 0.3, m.id + ' proposed cut ' + cut);
    }
    for (const m of models) if (m.closings && m.closings.margin != null) assert.ok(m.closings.margin > 0 && m.closings.margin < 15, m.id + ' margin');
  });
  test('plurals: never "1 contactos", "1 visits"… in any text, report labels or e-mail', () => {
    assert.equal(G.fill_('{n#% visit|% visits}', { n: 1 }), '1 visit');
    assert.equal(G.fill_('{n#% visit|% visits}', { n: 3 }), '3 visits');
    assert.equal(G.fill_('{n#once|% times}', { n: 1 }), 'once');
    const bad = /(^|[^\d.,])1 (contactos|visitas|cierres|veces|dosieres|viviendas|anuncios|compradores|ventas|enquiries|contacts|viewings|closings|times|brochures|homes|listings|buyers|sales|dormitorios|bedrooms)\b/;
    for (const m of models) for (const lang of ['en', 'es']) {
      const all = JSON.stringify(m.texts[lang]) + G.buildEmail_(m, { kind: 'sweep' }).html;
      assert.doesNotMatch(all, bad, m.id + ' ' + lang);
    }
  });
  test('e-mail: professional layout, proposed price only when the review is worth it (≥ 3 %)', () => {
    for (const m of models) {
      const html = G.buildEmail_(m, { kind: 'sweep' }).html;
      assert.match(html, /role="presentation"/); assert.match(html, /display:none;max-height:0/);   // preheader
      for (const k of ['Diagnóstico|Diagnosis', 'Cómo usar el informe adjunto|Using the attached report', 'Correo interno|Internal e-mail']) assert.match(html, new RegExp(k), m.id);
      const shown = /Precio de venta propuesto|Proposed asking price/.test(html);
      const cut = m.price.target ? 1 - m.price.target / m.property.price : 0;
      assert.equal(shown, !!(m.price.published && m.price.tier >= 6 && m.price.target && cut >= 0.03), m.id);
      assert.doesNotMatch(html, /undefined|NaN|\{\w+[}#]/, m.id);
    }
  });
  test('every report model: no unfilled placeholders, NaN or undefined in any text, both languages', () => {
    for (const m of models) for (const lang of ['en', 'es']) {
      const all = JSON.stringify(m.texts[lang]);
      assert.doesNotMatch(all, /\{\w+\}|NaN|undefined|Infinity/, m.id + ' ' + lang);
    }
  });
  test('proposed price: always below the asking price and never more than 6.5 % over the market price', () => {
    for (const m of models.filter(x => x.price.published && x.price.target)) {
      assert.ok(m.price.target <= m.property.price - 5000, m.id + ' target ' + m.price.target + ' vs ' + m.property.price);
      assert.ok(m.price.target / m.property.area <= m.price.referenceExact * 1.065 + 1, m.id);
      assert.ok(G.priceTier_(m.price.target / m.property.area / m.price.referenceExact - 1).index <= 5, m.id + ' target tier');
    }
  });
  test('recommendation never asks to move "towards" the current price', () => {
    for (const m of models) for (const lang of ['en', 'es']) {
      const t = m.texts[lang].recommendation + ' ' + m.texts[lang].plan.join(' ');
      assert.ok(!t.includes(G.fmtInt_(m.property.price, lang) + ' €'), m.id + ': ' + t);
    }
  });
  test('time-to-sell evidence: only when overpriced homes clearly took longer, with enough sold homes', () => {
    let shown = 0;
    for (const m of models.filter(x => x.absorption)) {
      shown++;
      const A = m.absorption;
      assert.ok(A.inLine.sold >= 8 && A.above.sold >= 8, m.id);
      assert.ok(A.above.medianDays >= A.inLine.medianDays * 1.15, m.id);
      if (!A.stillGap) assert.doesNotMatch(m.texts.en.absorption, /still for sale/, m.id);
    }
    // Only with 8+ sold homes in each group (the rest of the time the report says nothing): about one report in ten in the sample
    assert.ok(shown >= 10, 'evidence shown in ' + shown + ' reports');
  });
  test('next steps: owner decision first when overpriced, always ends with a dated review; at most 3 strengths', () => {
    for (const m of models) {
      assert.equal(m.plan[m.plan.length - 1].k, 'review');
      const silent = m.leads.daysSinceLast >= 20;
      if (m.price.published && m.price.tier >= 6) assert.equal(m.plan[0].k, silent ? 'priceAdjust' : m.price.tier >= 7 ? 'priceReview' : 'priceWatch', m.id);
      if (!m.visibility.published) assert.ok(!m.plan.some(x => /^presentation/.test(x.k)), m.id + ': no presentation step for a listing not yet published');
      assert.ok(m.strengths.length <= 3);
    }
  });
  test('lead sources: plain rounding, equal counts show equal shares', () => {
    for (const m of models.filter(x => x.leads.total)) for (const x of m.leads.bySource) near(x.pct, 100 * x.n / m.leads.total, 0.5, m.id);
    assert.deepEqual(G.roundedShares_([1, 1, 1]), [33, 33, 33]);
    assert.deepEqual(G.roundedShares_([2, 1]), [67, 33]);
  });
  test('wording: singular enquiry, "today" and "yesterday"', () => {
    assert.equal(G.leadsText_(1, 'en'), '1 enquiry'); assert.equal(G.leadsText_(3, 'es'), '3 contactos');
    assert.equal(G.agoText_(0, 'es'), 'hoy'); assert.equal(G.agoText_(1, 'en'), 'yesterday'); assert.equal(G.agoText_(5, 'es'), 'hace 5 días');
  });
  test('buyer search bands: smallest usual "up to" filter that shows the price, and the one below', () => {
    const steps = G.getConfig_().SEARCH_PRICE_STEPS;
    assert.deepEqual(JSON.parse(JSON.stringify(G.searchBands_(420000, steps))), { band: 450000, below: 400000 });
    assert.deepEqual(JSON.parse(JSON.stringify(G.searchBands_(300000, steps))), { band: 300000, below: 280000 });
    assert.deepEqual(JSON.parse(JSON.stringify(G.searchBands_(1100000, steps))), { band: 1250000, below: 1000000 });
    assert.equal(G.searchBands_(NaN, steps), null);
  });
  test('missing or zero asking price: no verdict is published', () => {
    for (const price of [null, 0, '']) {
      const d = G.loadDailyData_(); const p = { ...d.properties[0], asking_price: price, unit_price: price };
      const m = G.buildReportModel_(p.property_id, G.indexData_({ ...d, properties: [p] }), {});
      assert.equal(m.price.published, false); assert.match(m.texts.en.price, /no asking price/);
    }
  });
  test('only http(s) links reach the report (javascript:, data: and relative links are dropped)', () => {
    assert.equal(G.safeUrl_('javascript:alert(1)'), ''); assert.equal(G.safeUrl_('data:text/html,x'), ''); assert.equal(G.safeUrl_('/x'), '');
    assert.equal(G.safeUrl_('https://market-feed.example/home/1'), 'https://market-feed.example/home/1');
    const d = G.loadDailyData_(); const market = d.market.map(r => ({ ...r, listing_url: 'javascript:alert(document.domain)', portal_ad_id: null }));
    const m = G.buildReportModel_('BH-1043', G.indexData_({ ...d, market }), {});
    assert.ok(m.comparables.rows.every(r => !/^javascript:/i.test(r.l)));
  });
  test('dates: only valid ISO dates are accepted', () => {
    assert.ok(isNaN(G.parseDate_('2026-02-30'))); assert.ok(isNaN(G.parseDate_('07/12/2026')));
    assert.equal(G.isoDate_(G.parseDate_('2024-02-29')), '2024-02-29');
    assert.equal(new Date(G.parseDate_('2026-12-07T09:15:00+01:00')).toISOString(), '2026-12-07T08:15:00.000Z');
  });
  test('e-mail: talking points for overpriced homes, none about price when it is withheld', () => {
    const hi = models.find(m => m.price.published && m.price.tier >= 7);
    const e = G.buildEmail_(hi, { kind: 'sweep' });
    assert.match(e.html, /Talking points for the owner|Argumentos para el propietario/);
    const lo = models.find(m => !m.price.published);
    assert.doesNotMatch(G.buildEmail_(lo, { kind: 'sweep' }).html, /€\/m²; /);
  });
}

/* ====================================================================== 7. PIPELINE SAFETY */
{
  const E = runDaily(fresh({ requests: [{ timestamp: '2026-12-07 08:00', status: 'Pending', agent_email: 'outsider@evil.example', property_id: 'BH-1078', language: 'English' },
    { timestamp: '2026-12-07 08:01', status: 'Pending', agent_email: 'hugo.serrano@brisahomes.example', property_id: 'BH-1078', language: 'English' }] }));
  const o = tabObjects(E, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form');
  test('form requests from outside the company never receive a report: it goes to the listing agent', () => {
    assert.equal(o[0].to, 'noa.ferrer@brisahomes.example');
    assert.ok(!JSON.stringify(o).includes('evil.example'));
  });
  test('greeting: the requester by name, never the listing agent’s name for someone else', () => {
    assert.match(o[1].body_html, /Hi Hugo,/);
    assert.match(o[0].body_html, /Hi Noa,/);
  });
  test('sweep: only live listings on the portal', () => {
    const d = fresh(); d.SAMPLE_DATA.properties.find(p => p.property_id === 'BH-1043').portal_state = 'inactive';
    runDaily(d);
    assert.ok(!tabObjects(d, 'sheet-outbox', 'Outbox').some(r => r.kind === 'sweep' && r.property_id === 'BH-1043'));
  });
  test('an unfinished run from an earlier day is closed: its requests go back to Pending and today runs normally', () => {
    const X = fresh({ config: { BATCH_SECONDS: 0 } });
    X.dailyRun();                                   // stops after the first report, as if Apps Script had been stopped
    X.__SHIM.triggers.length = 0;                   // the continuation never fires
    X.setConfig_({ FIXED_NOW: '2026-12-08', BATCH_SECONDS: 270 });
    runDaily(X);
    const out = tabObjects(X, 'sheet-outbox', 'Outbox');
    assert.equal(out.filter(r => r.batch_id.startsWith('2026-12-07')).length, 1, 'yesterday: only the report already queued');
    assert.equal(out.filter(r => r.batch_id.startsWith('2026-12-08') && r.kind === 'form').length, 6, 'today: the 6 requests yesterday did not reach');
    assert.equal(X.getRunState_(), null);
  });
  test('a failure while finishing (e.g. retention) never leaves the run stuck', () => {
    const Y = fresh();
    Y.purgeOldFolders_ = () => { throw new Error('no permission to trash'); };
    runDaily(Y);
    assert.equal(Y.getRunState_(), null);
    assert.equal(tabObjects(Y, 'sheet-outbox', 'Run log').length, 1);
  });
}

/* ====================================================================== 8. REPORT PAGE SAFETY */
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const html = G.renderReport_(G.buildReportModel_('BH-1043', idx, {}));
  test('report: Content-Security-Policy allows exactly the embedded script (sha256) and nothing external', () => {
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    const js = html.match(/<script>([\s\S]*?)<\/script><\/body>/)[1];
    assert.ok(csp.includes("'sha256-" + createHash('sha256').update(js, 'utf8').digest('base64') + "'"));
    assert.match(csp, /default-src 'none'/); assert.match(csp, /base-uri 'none'/); assert.match(csp, /form-action 'none'/);
  });
  test('report: readable without JavaScript (e-mail and Drive previews show the key figures)', () => {
    const body = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    assert.match(body, /419\.900 €/); assert.match(body, /Our recommendation|Nuestra recomendación/);
  });
  test('report script: edits are stored as plain text and shown escaped (no stored HTML)', () => {
    const js = G.__SHIM.html.ReportClient;
    assert.match(js, /store\('edit:' \+ lang \+ ':' \+ p\.getAttribute\('data-k'\), p\.textContent\)/);
    assert.doesNotMatch(js, /store\([^)]*innerHTML/);
    assert.match(js, /LS = 'brisa-report:' \+ M\.id \+ ':' \+ M\.generatedOn \+ ':' \+ hash\(JSON\.stringify\(M\.texts\)\)/, 'saved edits are tied to this exact report');
    assert.match(js, /hasOwnProperty\.call\(UI, lang\) \|\| D\.langs\.indexOf\(lang\) < 0/, 'a stored language is validated (no prototype keys)');
  });
}

/* ====================================================================== 9. BETA-TEST FIXES */
/** Runs the report's own script against a minimal fake DOM and returns the HTML it renders. */
function renderClient(html, { hash = '', width = 1000, storage = {} } = {}) {
  const json = html.match(/<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/)[1];
  const js = html.match(/<script>([\s\S]*?)<\/script><\/body>/)[1];
  const els = {};
  const el = () => ({ style: {}, innerHTML: '', textContent: '', firstChild: null, setAttribute() {}, getAttribute() { return null; }, focus() {} });
  const doc = {
    getElementById: k => k === 'report-data' ? { textContent: json } : (els[k] = els[k] || el()),
    createElement: () => el(), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, activeElement: null,
    body: { appendChild() {}, classList: { contains: () => false, add() {}, remove() {} } }, documentElement: {}, title: ''
  };
  const ls = { ...storage, getItem(k) { return k in this ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } };
  const win = { innerWidth: width, innerHeight: 800, addEventListener() {}, print() {} };
  vm.runInNewContext(js, { document: doc, window: win, localStorage: ls, location: { hash, search: '' }, setTimeout, clearTimeout, JSON, Math, String, Object, Array });
  return els.app.innerHTML;
}
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const ids = G.SAMPLE_DATA.properties.map(p => p.property_id);
  const models = ids.map(id => G.buildReportModel_(id, idx, {}));
  const pub = models.filter(m => m.price.published);
  const T = G.SAMPLE_DATA;

  test('price scale: the marker always sits inside the segment of the home\'s own tier', () => {
    for (const m of pub) {
      const page = renderClient(G.renderReport_(m));
      const left = +page.match(/class="mk" style="left:([\d.]+)%"/)[1];
      assert.ok(left >= (m.price.tier - 1) / 9 * 100 && left <= m.price.tier / 9 * 100, m.id + ' tier ' + m.price.tier + ' at ' + left + ' %');
      assert.match(page, /class="mid" style="left:38\.9%"/, '"In line" under the fourth segment');
    }
  });
  test('scenarios: market and current price always shown; competitive 2-7 % below the market and below the asking price; upper price only between them', () => {
    let quicks = 0;
    for (const m of pub) {
      const es = G.buildReportModel_(m.id, idx, { lang: 'es' }), page = renderClient(G.renderReport_(es));
      const scen = page.slice(page.indexOf('class="tbl-wrap scen"'), page.indexOf('</table>', page.indexOf('class="tbl-wrap scen"')));
      const rows = [...scen.matchAll(/<th scope="row" class="l">([^<]+)<\/th><td><b>([\d.]+)\u00a0€/g)].map(x => ({ name: x[1], price: +x[2].replace(/\./g, '') }));
      const market = rows.find(r => /^Precio de mercado/.test(r.name)), quick = rows.find(r => /^Precio competitivo/.test(r.name));
      assert.ok(market, m.id + ': market row');
      assert.ok(rows.some(r => /Precio actual|precio actual/.test(r.name)), m.id + ': current row');
      const mk = es.price.referenceExact * es.property.area, cur = es.property.price;
      if (quick) { quicks++; const d = es.property.area * 0 + quick.price / mk - 1; assert.ok(d >= -0.07 && d < -0.02 + 1e-9, m.id + ' competitive ' + d); assert.ok(quick.price < cur, m.id + ': competitive below the asking price'); }
      else assert.ok(es.price.tier <= 4, m.id + ': overpriced homes always get a competitive price');
      const high = rows.find(r => /^Parte alta del mercado/.test(r.name));
      if (high) { assert.ok(high.price > market.price && high.price < cur, m.id + ': upper price between the market and the asking price'); assert.ok(high.price / mk - 1 >= 0.015, m.id + ' upper price "in line"'); }
      assert.doesNotMatch(scen, />ninguna</, m.id + ': never "pide más que ninguna"');
    }
    assert.ok(quicks >= 80, 'competitive rows ' + quicks);
  });
  test('recommendations follow the situation (publish, below market, silent, overpriced)', () => {
    for (const m of models) {
      const r = m.texts.en.recommendation, silent = m.leads.daysSinceLast >= 20;
      if (!m.visibility.published) { assert.match(r, /We suggest publishing the listing/, m.id); continue; }
      if (!m.price.published) { assert.match(r, /personalised valuation/, m.id); continue; }
      if (m.price.tier >= 7) assert.match(r, silent ? /no enquiries for \d+ days/ : /We suggest lowering the asking price/, m.id);
      if (m.price.tier <= 2) assert.match(r, /below similar homes/, m.id);
      if (silent || m.price.tier >= 6 || m.price.tier <= 2) assert.doesNotMatch(r, /well positioned/, m.id + ': never "keep" when it should act');
      if (m.price.tier <= 2 || m.price.tier >= 6) assert.doesNotMatch(r, /close to the market|price is in line with the market/, m.id);
      assert.doesNotMatch(JSON.stringify(m.texts), /if enquiries slow down|si los contactos se frenan/, m.id);
    }
  });
  test('data coherence: e-mail contacts = Portal A enquiries of the week, viewings ≤ enquiries, realistic bedrooms', () => {
    const DAY = 86400000;
    for (const p of T.properties) {
      const L = T.leads.filter(l => l.property_id === p.property_id);
      assert.ok(p.viewings <= L.length, p.property_id + ' viewings');
      assert.ok(p.rooms <= { flat: 4, house: 6, country: 7 }[p.type] && p.baths <= Math.max(p.rooms, 1), p.property_id + ' rooms');
      if (!p.portal_ad_id) {
        assert.ok(L.every(l => l.source === 'WEBSITE' || l.source === 'OTHER'), p.property_id + ': no portal enquiries without a portal listing');
        assert.ok(G.daysBetween_(G.parseDate_(p.published_at), G.parseDate_(T.generated_for)) <= 30, p.property_id + ': unpublished means recent');
      }
      for (const w of T.weekly.filter(x => x.property_id === p.property_id)) {
        const ws = G.parseDate_(w.week_start), n = L.filter(l => l.source === 'PORTAL_A' && G.parseDate_(l.created_at.slice(0, 10)) >= ws && G.parseDate_(l.created_at.slice(0, 10)) < ws + 7 * DAY).length;
        assert.equal(w.email_contacts, n, p.property_id + ' ' + w.week_start);
      }
    }
    for (const r of T.market) assert.ok(r.bedrooms <= { flat: 4, house: 6, country: 7 }[r.type] && r.bathrooms <= Math.max(r.bedrooms, 1), r.market_id);
    // Studios are small, with no separate bedroom or one; a re-published copy's €/m² follows its own price
    for (const r of T.market) { if (r.subtype === 'studio') assert.ok(r.total_area <= 50 && r.bedrooms <= 1, r.market_id); near(r.price_per_sqm, r.price / r.total_area, 0.01, r.market_id); }
    const streetTown = {};
    for (const p of T.properties) { const st = p.address.replace(/, \d+$/, ''); assert.ok(!streetTown[st] || streetTown[st] === p.town, st + ' in two towns'); streetTown[st] = p.town; }
  });
  test('market figures: the median is inside the range; unticking any single comparable moves it only a little', () => {
    const jumps = [];
    const wq = (pts, q) => { let tot = 0, acc = 0; const cum = []; pts.forEach(p => tot += p[1]); pts.forEach(p => { acc += p[1]; cum.push((acc - p[1] / 2) / tot); });
      if (pts.length === 1 || q <= cum[0]) return pts[0][0]; for (let i = 1; i < pts.length; i++) if (q <= cum[i]) return pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * (q - cum[i - 1]) / (cum[i] - cum[i - 1]); return pts[pts.length - 1][0]; };
    for (const m of pub) {
      assert.ok(m.price.p25 <= m.price.reference && m.price.reference <= m.price.p75, m.id);
      assert.equal(m.price.reference, Math.round(m.price.referenceExact), m.id);
      const rows = m.comparables.rows.filter(r => r.w > 0), base = wq(rows.map(r => [r.j, r.w]).sort((a, b) => a[0] - b[0]), 0.5);
      let worst = 0;
      rows.forEach((r, k) => { worst = Math.max(worst, Math.abs(wq(rows.filter((x, i) => i !== k).map(x => [x.j, x.w]).sort((a, b) => a[0] - b[0]), 0.5) / base - 1)); });
      jumps.push(worst);
    }
    assert.ok(Math.max(...jumps) < 0.08, 'worst jump ' + Math.max(...jumps));
    assert.ok(jumps.filter(j => j <= 0.05).length / jumps.length >= 0.9, 'most reports move less than 5 %');
    const w = G.capWeights_([10, 1, 1, 1, 1, 1, 1, 1, 1, 1], 0.15), tot = w.reduce((a, b) => a + b, 0);
    assert.ok(Math.max(...w) / tot <= 0.15 + 1e-9, 'capped share');
  });
  test('page data: no internal team data, run kind or engine diagnostics; withdrawn homes placed to 100 m', () => {
    for (const m of models.slice(0, 40)) {
      const data = JSON.parse(G.renderReport_(m).match(/id="report-data">([\s\S]*?)<\/script>/)[1]).model;
      for (const k of ['teamLeadEmail', 'team', 'office', 'mandate']) assert.ok(!(k in data.property), m.id + ' ' + k);
      assert.ok(!('kind' in data), m.id);
      for (const k of ['confidenceScore', 'nEffective', 'elasticity', 'scaleM']) assert.ok(!(k in data.price), m.id + ' ' + k);
      assert.ok(data.property.agentEmail && data.property.agentPhone, m.id + ': the agent contact is there for the owner');
      if (data.comparables) for (const r of data.comparables.rows) if (!r.s && r.x !== null) assert.ok(r.x % 100 === 0 && r.y % 100 === 0, m.id + ' withdrawn position');
    }
    G.setConfig_({ LISTING_LINKS: false });
    const data = JSON.parse(G.renderReport_(pub[0]).match(/id="report-data">([\s\S]*?)<\/script>/)[1]).model;
    assert.ok(data.comparables.rows.every(r => r.l === ''), 'LISTING_LINKS false: no links');
    G.setConfig_({ LISTING_LINKS: true });
  });
  test('withheld price: no market figure, range, deviation, tier or target leaves the server; reason "large" first', () => {
    const held = models.filter(m => !m.price.published);
    assert.ok(held.length >= 1);
    for (const m of held) {
      for (const k of ['reference', 'p25', 'p75', 'deviation', 'tier', 'target', 'referenceExact']) assert.ok(!(k in m.price), m.id + ' ' + k);
      assert.ok(!m.absorption, m.id);
      if (m.property.area > 500) assert.match(m.texts.en.price, /very large homes/, m.id);
      const page = renderClient(G.renderReport_(m));
      assert.doesNotMatch(page, /simulator in section/, m.id + ': FAQ without the simulator');
    }
  });
  test('wording: plurals and Spanish agreement, unpublished intro, no "−0.0 %", English typography', () => {
    assert.equal(G.fill_(G.REPORT_UI.en.bedrooms, { n: 1 }), '1 bedroom');
    assert.equal(G.fill_(G.REPORT_UI.es.bedrooms, { n: 3 }), '3 dormitorios');
    for (const m of models) {
      assert.doesNotMatch(m.texts.es.intro, /publicada|publicado/, m.id);
      if (!m.visibility.published) assert.match(m.texts.en.intro, /joined our portfolio/, m.id);
      const en = JSON.stringify(m.texts.en);
      assert.doesNotMatch(en, /\d %|\d €/, m.id + ': English uses 12% and €310,000');
      assert.doesNotMatch(en + JSON.stringify(m.texts.es), /[−-]0[.,]0 ?%/, m.id);
      assert.doesNotMatch(m.texts.en.agent + m.texts.es.agent, /\b0 (viewings|brochures|visitas|dosieres)/, m.id);
      if (m.portal.contacts4 === 0 && m.visibility.published) assert.doesNotMatch(m.texts.es.portal, /recibió 0 contactos/, m.id);
    }
    const en = renderClient(G.renderReport_(G.buildReportModel_('BH-1078', idx, { lang: 'en' })));
    const plain = en.replace(/<[^>]+>/g, ' '); assert.doesNotMatch(plain, /\d %|\d €(?!\/)/, 'English page typography: ' + (plain.match(/.{40}(\d %|\d €(?!\/)).{20}/) || [''])[0]);
  });
  test('edit mode: the button only appears with #edit in the address', () => {
    const h = G.renderReport_(models[0]);
    assert.doesNotMatch(renderClient(h), /data-act="edit"/);
    assert.match(renderClient(h, { hash: '#edit' }), /data-act="edit"/);
  });
  test('e-mail: two-by-two key figures, phone-friendly padding, sweep subject with the address', () => {
    const m = G.buildReportModel_('BH-1043', idx, {}), e = G.buildEmail_(m, { kind: 'sweep' });
    assert.match(e.html, /@media only screen and \(max-width:520px\)/);
    assert.ok(!/width="25%"/.test(e.html));
    assert.match(e.subject, /BH-1043 · .+, Puerto Lirio · 31 días sin contactos/);
  });
}
{
  const D = fresh({ requests: [
    { timestamp: '2026-12-07 08:00', status: 'Pending', agent_email: 'hugo.serrano@brisahomes.example', property_id: 'BH-1078', language: 'English' },
    { timestamp: '2026-12-07 08:02', status: 'Pending', agent_email: 'hugo.serrano@brisahomes.example', property_id: 'BH-1078', language: 'English' },
    { timestamp: '2026-12-06 08:00', status: 'In queue', agent_email: 'hugo.serrano@brisahomes.example', property_id: 'BH-1120', language: 'English' }] });
  runDaily(D);
  const req = tabObjects(D, 'sheet-requests', 'Requests'), out = tabObjects(D, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form');
  test('form: a repeated request the same day is marked Duplicate; a stuck "In queue" row is retried', () => {
    assert.deepEqual(req.map(r => r.Status), ['In queue', 'Duplicate', 'In queue']);
    assert.deepEqual(out.map(r => r.property_id).sort(), ['BH-1078', 'BH-1120']);
    assert.ok('claimed_by' in tabObjects(D, 'sheet-outbox', 'Outbox')[0]);
  });
  test('execution log: no line is repeated (each merge note names its property)', () => {
    const L = fresh(); L.LOG_LINES_.length = 0; runDaily(L);
    assert.equal(new Set(L.LOG_LINES_).size, L.LOG_LINES_.length, L.LOG_LINES_.filter((x, i, a) => a.indexOf(x) !== i).join(' | '));
  });
  test('webhook: only https, and a non-2xx answer is a warning', () => {
    const H = fresh({ config: { N8N_WEBHOOK_URL: 'http://n8n.example/webhook/reports' } }); H.LOG_LINES_.length = 0; runDaily(H);
    assert.equal(H.__SHIM.fetches.length, 0); assert.ok(H.LOG_LINES_.some(l => /must start with https/.test(l)));
    const K = fresh({ config: { N8N_WEBHOOK_URL: 'https://n8n.example/webhook/reports', N8N_WEBHOOK_TOKEN: 't' } }); K.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403 });
    K.LOG_LINES_.length = 0; runDaily(K); assert.ok(K.LOG_LINES_.some(l => /^WARN  n8n webhook answered HTTP 403/.test(l)));
  });
  test('secrets: Script Properties take precedence over the config file', () => {
    const P = fresh(); P.__SHIM.props.EDIT_KEY = 'from-props'; P.resetConfig_();
    P.setConfig_({ REQUESTS_SHEET_ID: 'sheet-requests', QUEUE_SHEET_ID: 'sheet-outbox', FIXED_NOW: '2026-12-07' });
    assert.equal(P.getConfig_().EDIT_KEY, 'from-props');
  });
  test('outbox: sent e-mails older than OUTBOX_KEEP_DAYS lose recipients and body, keep the audit columns', () => {
    const O = fresh(); runDaily(O);
    const sh = O.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), h = sh._rows[0];
    sh._rows[1][h.indexOf('status')] = 'SENT'; sh._rows[1][h.indexOf('created_at')] = '2026-10-01';
    O.purgeOutbox_();
    const r = tabObjects(O, 'sheet-outbox', 'Outbox')[0];
    assert.equal(r.to, ''); assert.equal(r.body_html, ''); assert.equal(r.status, 'SENT'); assert.ok(r.property_id);
  });
}
{
  const wf = JSON.parse(readFileSync(new URL('../n8n/report-mailer.workflow.json', import.meta.url), 'utf8'));
  test('n8n mailer: claims each row with its execution id and checks it is still its own before sending', () => {
    const txt = JSON.stringify(wf);
    assert.match(txt, /claimed_by/); assert.match(txt, /\$execution\.id/);
    assert.ok(wf.nodes.some(n => n.type === 'n8n-nodes-base.code' && /ALLOWED_DOMAINS/.test(JSON.stringify(n.parameters))), 'recipient check');
    assert.equal(wf.settings.timezone, 'Europe/Madrid');
  });
}

/* ====================================================================== 10. BETA ROUND 2 */
/** Like renderClient, but keeps the page's event handlers so a test can click buttons and tick boxes. */
function liveClient(html, { hash = '', width = 1000, storage = {} } = {}) {
  const json = html.match(/<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/)[1];
  const js = html.match(/<script>([\s\S]*?)<\/script><\/body>/)[1];
  const els = {}, on = {}, attrs = {};
  const el = () => ({ style: {}, innerHTML: '', textContent: '', firstChild: null, setAttribute(k, v) { attrs[k] = v; }, getAttribute() { return null; }, focus() {} });
  const doc = {
    getElementById: k => k === 'report-data' ? { textContent: json } : (els[k] = els[k] || el()),
    createElement: () => el(), querySelectorAll: () => [], querySelector: () => null, addEventListener(t, f) { (on[t] = on[t] || []).push(f); }, activeElement: null,
    body: { appendChild() {}, classList: { contains: () => false, add() {}, remove() {} } }, documentElement: {}, title: ''
  };
  const ls = { ...storage, getItem(k) { return k in this ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } };
  const loc = { hash, search: '' }, won = {};
  const win = { innerWidth: width, innerHeight: 800, addEventListener(t, f) { (won[t] = won[t] || []).push(f); }, print() {} };
  vm.runInNewContext(js, { document: doc, window: win, localStorage: ls, location: loc, setTimeout, clearTimeout, JSON, Math, String, Object, Array, Date });
  const button = data => ({ closest: s => s === 'button' ? { dataset: data } : null });
  return {
    html: () => els.app.innerHTML, attrs, loc, won,
    click: data => on.click.forEach(f => f({ target: button(data) })),
    tick: (i, checked) => on.change.forEach(f => f({ target: { matches: () => true, dataset: { i: String(i) }, checked } }))
  };
}
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const ids = G.SAMPLE_DATA.properties.map(p => p.property_id);
  const models = ids.map(id => G.buildReportModel_(id, idx, {}));
  const pub = models.filter(m => m.price.published), held = models.filter(m => !m.price.published);
  const styles = readFileSync(new URL('../src/ReportStyles.html', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../src/ReportClient.html', import.meta.url), 'utf8');
  const all = m => JSON.stringify(m.texts);

  test('mobile: the hidden weight labels stay inside their scrolling table, the scenarios table is never cut, its first column is not the checkbox one', () => {
    assert.match(styles, /\.tbl-wrap\{position:relative;/);
    assert.match(styles, /\.tbl-wrap\.scen\{max-height:none\}/);
    assert.match(styles, /\.tbl-wrap:not\(\.ro\):not\(\.scen\) th:first-child/);
    assert.match(styles, /\.scale \.long\{display:none\}\.scale \.short\{display:inline\}/, 'short scale labels on phones');
    assert.match(client, /function pageW\(\) \{ var d = document\.documentElement; return \(d && d\.clientWidth\)/, 'narrow drawing from the page width, not innerWidth');
  });
  test('print: recommendation and map never split, interactive hints hidden, the scenarios note kept, the FAQ restored after printing', () => {
    const pr = styles.slice(styles.indexOf('@media print'));
    assert.match(pr, /\.advice/); assert.match(pr, /\.mapbox/); assert.match(pr, /\.screen-only\{display:none!important\}|\.screen-only\{display:none/);
    assert.doesNotMatch(pr, /,\.hint,/, 'the scenarios footnote prints');
    assert.match(client, /afterprint/);
    const page = renderClient(G.renderReport_(pub[0]));
    assert.match(page, /<details class="screen-only">/, 'the simulator question is not printed');
    assert.match(page, /<span class="screen-only"> (Click a dot|Haga clic en un punto|Tap a dot|Toque un punto)/, 'the "select a dot" sentence is not printed');
  });
  test('withheld price: no adjusted price or weight per home leaves the server, no such columns, one reason everywhere', () => {
    assert.ok(held.length >= 3);
    for (const m of held) {
      const page = renderClient(G.renderReport_(m)), data = JSON.parse(G.renderReport_(m).match(/id="report-data">([\s\S]*?)<\/script>/)[1]).model;
      if (data.comparables) for (const r of data.comparables.rows) { assert.equal(r.j, null, m.id); assert.equal(r.w, null, m.id); }
      assert.doesNotMatch(page, /€\/m² adjusted|Weight in the calculation|Market range|Rango de mercado/, m.id);
      const reason = G.tr_(m.price.reason, 'en');
      for (const t of [m.texts.en.recommendation, m.texts.en.price, m.texts.en.plan[0]]) assert.ok(t.includes(reason), m.id + ': ' + t);
      assert.doesNotMatch(all(m), /not enough comparable homes|no hay suficientes viviendas comparables/, m.id + ': no second reason');
      const mail = G.buildEmail_(m, { kind: 'sweep' });
      assert.doesNotMatch(mail.html, /Untick comparables|desmárcala/, m.id + ': e-mail how-to without the simulator');
    }
  });
  test('distances: withdrawn homes to 100 m, homes for sale to 10 m', () => {
    for (const m of models) if (m.comparables) for (const r of m.comparables.rows) assert.equal(r.d % (r.s ? 10 : 100), 0, m.id + ' ' + r.d);
  });
  test('texts: no "upper part of the range" when the price is already inside it, no nested brackets, no "more visible" for premium listings', () => {
    for (const m of models) {
      const t = all(m);
      if (m.price.published && m.price.unitExact <= m.price.p75) assert.doesNotMatch(t, /upper part of the market range|parte alta del rango/, m.id);
      assert.doesNotMatch(t, /\([^)]*\(/, m.id + ': nested brackets');
      assert.doesNotMatch(t, /aparece arriba|near the top of the results/, m.id);
      if (m.visibility.published && m.visibility.package !== 'regular') assert.doesNotMatch(t, /more visible listing|anuncio más visible|featured package|paquete destacado/, m.id);
      const keys = m.plan.map(s => s.k);
      if (keys.includes('visibility')) assert.ok(!keys.includes('presentation'), m.id + ': one visibility step');
      if (m.leads.daysSinceLast !== null && m.leads.daysSinceLast < 14) assert.ok(!keys.some(k => /^presentation/.test(k)), m.id + ': recent interest, no new presentation');
    }
  });
  test('price advice agrees with itself: below-market price is not a strength, silent homes priced near the market are not told to review the price', () => {
    for (const m of pub) {
      if (m.price.tier <= 2) assert.ok(!m.strengths.includes('priceCompetitive'), m.id);
      if (m.leads.daysSinceLast >= 20 && m.price.tier <= 5) assert.doesNotMatch(m.texts.es.leads, /revisar precio/, m.id);
      if (m.price.tier === 5 && m.closings.margin !== null && 100 * m.price.deviation > m.closings.margin) {
        assert.doesNotMatch(m.texts.en.price + m.texts.en.recommendation, /within the usual negotiation margin/, m.id);
        assert.match(m.texts.en.price, /negotiation margin in the area/, m.id);
      }
    }
  });
  test('proposed price: at least 3 % below the asking price; the e-mail proposes exactly the report\'s figure and never a second price', () => {
    let proposals = 0;
    for (const m of pub) {
      if (m.price.target) assert.ok((m.property.price - m.price.target) / m.property.price >= 0.03 - 1e-9, m.id);
      const mail = G.buildEmail_(m, { kind: 'sweep' }), txt = mail.html.replace(/<[^>]+>/g, ' ');
      if (m.price.tier >= 6 && m.price.target) {
        proposals++;
        assert.ok(txt.includes(G.fmtInt_(m.price.target, m.lang)), m.id + ': proposal in the e-mail');
        assert.ok(m.texts[m.lang].recommendation.includes(G.fmtInt_(m.price.target, m.lang)) || m.texts[m.lang].plan[0].includes(G.fmtInt_(m.price.target, m.lang)), m.id + ': same figure in the report');
        assert.doesNotMatch(txt, /appear to buyers searching “up to [\d,]+ €”|aparecería también para los compradores que buscan «hasta [\d.]+ €»/, m.id + ': no second price');
      }
      assert.doesNotMatch(txt, /working: [^.]*: /, m.id + ': no double colon');
    }
    assert.ok(proposals >= 30, 'proposals ' + proposals);
  });
  test('wording round 2: Spanish agreement, "views" vs "viewings", "withdrawn" not "sold", shares add up', () => {
    for (const m of models) {
      const t = all(m);
      assert.doesNotMatch(t, /\b1 (retiradas|viviendas|contactos|similar homes)\b/, m.id);
      assert.doesNotMatch(t, /vendidas recientemente|recently sold/, m.id);
      assert.doesNotMatch(t, /visitas online/, m.id);
      assert.doesNotMatch(t, /desde (Otros|Nuestra)|from (Other|Our) /, m.id + ': source in lower case mid-sentence');
      const s = m.leads.bySource.map(x => x.pct), eq = m.leads.bySource.every(x => x.n === m.leads.bySource[0].n);
      // Exactly 100 whenever whole or one-decimal shares can add up with equal counts kept equal; otherwise within one point
      if (s.length) assert.ok(eq || Math.abs(s.reduce((a, b) => a + b, 0) - 100) <= 1, m.id + ' shares ' + s);
      if (!m.property.published) assert.doesNotMatch(m.texts.es.agent, /se puso a la venta/, m.id);
    }
    const es = G.REPORT_UI.es;
    assert.equal(es.wViews, 'Visualizaciones'); assert.match(es.d4, /retiradas recientemente/); assert.equal(es.scMoreNone, '0 de cada 10');
  });
  test('client: nothing selected shows no verdict; one home is "indicative", not a range; fewer than 8 homes means low reliability', () => {
    const es = G.buildReportModel_('BH-1043', idx, { lang: 'es' }), c = liveClient(G.renderReport_(es));
    c.click({ act: 'none' });
    const none = c.html(), adv = none.slice(none.indexOf('class="advice"'), none.indexOf('</section>', none.indexOf('class="advice"')));
    assert.match(adv, /Seleccione al menos una vivienda similar en la sección 6/); assert.doesNotMatch(adv, /por encima|ajustarlo/);
    c.tick(0, true);
    const one = c.html();
    assert.match(one, /Solo hay una vivienda similar seleccionada/); assert.doesNotMatch(one, /(?<!\d)1 viviendas/);
    for (let i = 1; i < 4; i++) c.tick(i, true);
    const few = c.html();
    assert.match(few, /<h2 id="h-comparables">/); assert.match(few, /<div class="num" aria-hidden="true">6<\/div><div><h2 id="h-comparables">/);
    assert.match(few, /La fiabilidad de esta estimación es baja: se basa en 4 viviendas/); assert.match(few, /Con menos de 8 viviendas seleccionadas/);
    assert.match(few, /frente a las \d+ viviendas del informe/, 'the change against the full selection is shown');
  });
  test('client: "pide más que" is weighted, so the market price sits near the middle; competitive and upper prices bracket it', () => {
    for (const m of pub.slice(0, 40)) {
      const page = renderClient(G.renderReport_(G.buildReportModel_(m.id, idx, { lang: 'en' })));
      const row = page.match(/<th scope="row" class="l">Market price[^<]*<\/th>[\s\S]*?<\/tr>/);
      const k = row && row[0].match(/(\d+) of 10 similar/);
      if (k) assert.ok(+k[1] >= 3 && +k[1] <= 7, m.id + ' market price asks more than ' + k[1] + ' of 10');
    }
  });
  test('client: edits mark only their own language; #edit added later shows the button; the slider value is read in the page\'s typography', () => {
    const m = G.buildReportModel_('BH-1043', idx, { lang: 'en' }), html = G.renderReport_(m);
    const ls = JSON.parse(html.match(/id="report-data">([\s\S]*?)<\/script>/)[1]).model;
    const h = s => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(16); };
    const key = 'brisa-report:' + ls.id + ':' + ls.generatedOn + ':' + h(JSON.stringify(ls.texts)) + ':edit:es:intro';
    assert.doesNotMatch(renderClient(html, { storage: { [key]: 'Texto' } }), /edited-note/, 'a Spanish edit does not mark the English copy');
    const c = liveClient(html);
    assert.doesNotMatch(c.html(), /data-act="edit"/);
    c.loc.hash = '#edit'; c.won.hashchange.forEach(f => f());
    assert.match(c.html(), /data-act="edit"/);
    assert.match(c.attrs['aria-valuetext'], /^€[\d,]+, \+[\d.]+%, /);
  });
  test('client: map dots are one tab stop with arrow keys, at least 32 px to tap; numbers never break from their unit', () => {
    const page = renderClient(G.renderReport_(pub[0]));
    assert.equal((page.match(/class="dot"[^>]*tabindex="0"/g) || []).length, 1);
    assert.equal((page.match(/<rect class="b" role="img" tabindex="0"/g) || []).length, 1);
    assert.doesNotMatch(page, /\d (€|%)</, 'no breaking space before a unit');
    assert.match(client, /Math\.max\(rr, 16 \* ms\)/);
  });
  test('demo build: no hard-coded reason for withheld prices', () => {
    const b = readFileSync(new URL('../tools/build-demo.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(b, /'not enough comparable homes'/);
  });
}

/* ====================================================================== 11. BETA ROUND 2: PIPELINE AND n8n */
{
  const G = fresh();
  test('form: the verified "Email address" column wins over a typed agent e-mail; the timestamp column is found', () => {
    const H = G.headerIndex_(['Timestamp', 'Email address', 'Status', 'Agent email', 'Property ID', 'Language']);
    assert.equal(H.agent_email, 1); assert.equal(H.timestamp, 0);
    const H2 = G.headerIndex_(['Status', 'Agent email', 'Property ID', 'Language']);
    assert.equal(H2.agent_email, 1); assert.equal(H2.timestamp, -1, 'no timestamp column: optional');
    const H3 = G.headerIndex_(['Marca temporal', 'Dirección de correo electrónico', 'Status', 'Agent email', 'Property ID', 'Language']);
    assert.equal(H3.agent_email, 1, 'Spanish Google Forms header'); assert.equal(H3.timestamp, 0);
  });
  test('pipeline: a second run the same day does not queue the sweep again', () => {
    const S = fresh(); runDaily(S);
    const first = tabObjects(S, 'sheet-outbox', 'Outbox').length;
    assert.ok(tabObjects(S, 'sheet-outbox', 'Outbox').some(r => r.kind === 'sweep'));
    S.LOG_LINES_.length = 0; runDaily(S);
    assert.equal(tabObjects(S, 'sheet-outbox', 'Outbox').length, first);
    assert.ok(S.LOG_LINES_.some(l => /0 form requests \+ 0 sweep reports/.test(l)), S.LOG_LINES_.join('\n'));
  });
  test('requests are known by their form timestamp: sorting the sheet does not make a run retry or lose them', () => {
    const S = fresh(); runDaily(S);
    const out = tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form');
    assert.ok(out.length && out.every(r => /^2026-\d\d-\d\d \d\d:\d\d/.test(String(r.request_ts))), 'request_ts written');
    const sh = S.SpreadsheetApp.openById('sheet-requests').getSheetByName('Requests');
    const body = sh._rows.splice(1); body.reverse(); sh._rows.push(...body);   // someone sorts the sheet newest first
    S.LOG_LINES_.length = 0; runDaily(S);
    assert.ok(!S.LOG_LINES_.some(l => /left "In queue"/.test(l)), 'nothing retried');
    assert.equal(tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, out.length);
  });
  test('outbox made by an older version: the new columns are added at the end, old rows untouched', () => {
    const S = fresh(), old = G.OUTBOX_HEADERS.slice(0, 19);
    const sh = S.SpreadsheetApp.openById('sheet-outbox').insertSheet('Outbox');
    sh.appendRow(old); sh.appendRow(old.map((h, i) => (h === 'status' ? 'SENT' : h === 'created_at' ? '2026-12-01' : 'x' + i)));
    runDaily(S);
    assert.deepEqual([...sh._rows[0]], [...G.OUTBOX_HEADERS]);
    assert.equal(sh._rows[1][0], 'x0');
    assert.ok(tabObjects(S, 'sheet-outbox', 'Outbox').length > 2);
  });
  test('DELETE_PERMANENTLY: deletes through the Drive service when enabled; without it, bin and an honest warning', () => {
    const mk = () => { const X = fresh({ config: { DELETE_PERMANENTLY: true } }); X.DriveApp.getFolderById(X.ROOT_FOLDER_ID).createFolder('2026-11-01').createFile('_data.json', '{}'); X.LOG_LINES_.length = 0; return X; };
    const A = mk(); runDaily(A);
    assert.ok(A.LOG_LINES_.some(l => /^WARN  DELETE_PERMANENTLY is on but the Drive advanced service is not enabled/.test(l)));
    assert.ok(A.LOG_LINES_.some(l => /1 folder\(s\) older than 7 days moved to the Drive bin/.test(l)));
    assert.ok(!A.LOG_LINES_.some(l => /deleted permanently/.test(l)));
    const B = mk(), removed = []; B.Drive = { Files: { remove: id => removed.push(id) } }; runDaily(B);
    assert.equal(removed.length, 1); assert.ok(B.LOG_LINES_.some(l => /1 folder\(s\) older than 7 days deleted permanently/.test(l)));
    const man = JSON.parse(readFileSync(new URL('../src/appsscript.json', import.meta.url), 'utf8'));
    assert.ok(man.dependencies.enabledAdvancedServices.some(s => s.userSymbol === 'Drive' && s.version === 'v3'), 'Drive service declared');
  });
  test('outbox clean-up: old SENT, ERROR and abandoned SENDING rows lose personal data; PENDING rows are left alone', () => {
    const O = fresh(); runDaily(O);
    const sh = O.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), h = sh._rows[0];
    ['SENT', 'ERROR', 'SENDING', 'PENDING'].forEach((s, i) => { sh._rows[i + 1][h.indexOf('status')] = s; sh._rows[i + 1][h.indexOf('created_at')] = '2026-10-01'; sh._rows[i + 1][h.indexOf('to')] = 'a@brisahomes.example'; });
    O.purgeOutbox_();
    const r = tabObjects(O, 'sheet-outbox', 'Outbox');
    assert.deepEqual(r.slice(0, 4).map(x => x.to), ['', '', '', 'a@brisahomes.example']);
  });
  test('webhook: an empty token is a warning and no call (n8n would refuse it anyway)', () => {
    const W = fresh({ config: { N8N_WEBHOOK_URL: 'https://n8n.example/webhook/reports' } }); W.LOG_LINES_.length = 0; runDaily(W);
    assert.equal(W.__SHIM.fetches.length, 0);
    assert.ok(W.LOG_LINES_.some(l => /^WARN  N8N_WEBHOOK_TOKEN is empty/.test(l)));
  });
  test('listing links: the portal URL comes from LISTING_URL_PATTERN; without a pattern, the feed\'s own (safe) URL', () => {
    const L = fresh();
    L.setConfig_({ LISTING_URL_PATTERN: 'https://www.portal-real.example/ad/{id}/' });
    assert.equal(L.listingUrl_({ portal_ad_id: '90 1', listing_url: 'https://feed.example/1' }, true), 'https://www.portal-real.example/ad/90%201/');
    assert.equal(L.listingUrl_({ portal_ad_id: '901', listing_url: 'https://feed.example/1' }, false), 'https://feed.example/1');
    L.setConfig_({ LISTING_URL_PATTERN: '' });
    assert.equal(L.listingUrl_({ portal_ad_id: '901', listing_url: 'javascript:alert(1)' }, true), '');
    assert.doesNotMatch(readFileSync(new URL('../src/Comparables.gs', import.meta.url), 'utf8'), /portal\.example/);
  });
  test('BigQuery: each query gets at most what is left of the run budget, and the run stops before going over', () => {
    const Q = fresh({ config: { DATA_SOURCE: 'bigquery', BQ_MAX_BYTES_BILLED: '20000000000', BQ_MAX_BYTES_PER_RUN: '25000000000' } }), limits = [];
    Q.BigQuery = { Jobs: { query: req => { limits.push(Number(req.maximumBytesBilled)); return { jobComplete: true, jobReference: {}, schema: { fields: [] }, rows: [], totalBytesBilled: '10000000000' }; } } };
    assert.throws(() => Q.loadDailyData_(), /BQ_MAX_BYTES_PER_RUN/);
    assert.deepEqual(limits, [20e9, 15e9, 5e9]);
  });
}
{
  const wf = JSON.parse(readFileSync(new URL('../n8n/report-mailer.workflow.json', import.meta.url), 'utf8'));
  const nodeOf = n => wf.nodes.find(x => x.name === n);
  const next = (n, out = 0) => ((wf.connections[n] || {}).main || [])[out]?.map(x => x.node) || [];
  const runCode = (name, globals) => vm.runInNewContext('(function(){' + nodeOf(name).parameters.jsCode + '\n})()', globals);
  test('n8n mailer: every connection points to a node that exists; ids and names are unique', () => {
    const names = new Set(wf.nodes.map(n => n.name));
    assert.equal(names.size, wf.nodes.length); assert.equal(new Set(wf.nodes.map(n => n.id)).size, wf.nodes.length);
    for (const [from, c] of Object.entries(wf.connections)) { assert.ok(names.has(from), from); for (const o of c.main) for (const x of o) assert.ok(names.has(x.node), from + ' -> ' + x.node); }
  });
  test('n8n mailer: check, read, claim only if unchanged, pause, read again, send only if still ours', () => {
    const path = ['Read outbox', 'Rows to send', 'One at a time'];
    assert.deepEqual(next('Read outbox'), ['Rows to send']); assert.deepEqual(next('Rows to send'), ['One at a time']);
    let n = next('One at a time', 1)[0];
    const seen = [];
    while (n && n !== 'Send with Gmail' && seen.length < 20) { seen.push(n); n = next(n)[0]; }
    assert.deepEqual(seen, ['Drive file', 'Day folder', 'Check row', 'Row valid?', 'Read before claim', 'Still free?', 'Claim row (SENDING)', 'Let other claims land', 'Read the row again', 'Still ours?', 'Download report']);
    assert.deepEqual(next('Still free?', 1), ['One at a time'], 'claimed by someone else: skipped');
    assert.deepEqual(next('Row valid?', 1), ['Mark ERROR']);
    const claim = nodeOf('Claim row (SENDING)').parameters.columns.value;
    assert.ok(claim.claimed_at && claim.attempts && /\$execution\.id/.test(claim.claimed_by));
    assert.ok(path.length);
  });
  test('n8n mailer: PENDING rows are sent; SENDING abandoned 30 min is retried once, then flagged stuck', () => {
    const iso = min => new Date(Date.now() - min * 60000).toISOString();
    const rows = [{ status: 'PENDING', to: 'a@x' }, { status: 'PENDING', to: '' }, { status: 'SENT', to: 'a@x' },
      { status: 'SENDING', to: 'a@x', claimed_at: iso(5), attempts: 1 }, { status: 'SENDING', to: 'a@x', claimed_at: iso(45), attempts: 1 },
      { status: 'SENDING', to: 'a@x', claimed_at: iso(45), attempts: 2 }, { status: 'SENDING', to: 'a@x', claimed_at: '' }];
    const out = runCode('Rows to send', { $input: { all: () => rows.map(json => ({ json })) }, Date });
    assert.equal(out.length, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(out.map(o => [o.json.status, !!o.json.stuck]))), [['PENDING', false], ['SENDING', false], ['SENDING', true]]);
  });
  test('n8n mailer: the row check blocks foreign recipients, a missing or binned file and a file outside the reports folder', () => {
    const row = { to: 'ana@brisahomes.example', cc: '', bcc: '', file_name: 'BH-1043_2026-12-07_es.html', created_at: '2026-12-07' };
    const ok = { id: 'f', name: row.file_name, parents: ['d'], trashed: false }, day = { id: 'd', name: '2026-12-07', parents: ['REPLACE_WITH_REPORTS_FOLDER_ID'] };
    const check = (r, file, folder) => runCode('Check row', { $: n => ({ item: { json: n === 'One at a time' ? r : file } }), $json: folder }).json.invalid;
    assert.equal(check(row, ok, day), '');
    assert.match(check({ ...row, cc: 'x@gmail.com' }, ok, day), /recipient x@gmail\.com/);
    assert.match(check(row, { error: { message: '404' } }, {}), /not found in Drive/);
    assert.match(check(row, { ...ok, trashed: true }, day), /in the bin/);
    assert.match(check(row, ok, { ...day, parents: ['someone-elses-folder'] }), /not in a day folder of the reports folder/);
    assert.match(check({ ...row, stuck: true, attempts: 2 }, ok, day), /stuck in SENDING/);
  });
  test('n8n mailer: the form request is closed by its timestamp (by row only for older rows); success executions are not stored', () => {
    assert.deepEqual(nodeOf('Request -> Done').parameters.columns.matchingColumns, ['Timestamp']);
    assert.deepEqual(next('Known by timestamp?', 1), ['Request -> Done (by row)']);
    assert.equal(wf.settings.saveDataSuccessExecution, 'none'); assert.equal(wf.settings.saveDataErrorExecution, 'all');
    assert.match(nodeOf('Note 1').parameters.content, /Error workflow/);
  });
  test('n8n alerts: an Error Trigger e-mails the data team, without report contents', () => {
    const al = JSON.parse(readFileSync(new URL('../n8n/mailer-alerts.workflow.json', import.meta.url), 'utf8'));
    assert.ok(al.nodes.some(n => n.type === 'n8n-nodes-base.errorTrigger'));
    const mail = al.nodes.find(n => n.type === 'n8n-nodes-base.gmail').parameters;
    assert.doesNotMatch(JSON.stringify(mail), /body_html|subject\b.*json\.to/);
  });
  test('n8n weekly import: the delete runs once per upload, and a future or very old file date is refused', () => {
    const wk = JSON.parse(readFileSync(new URL('../n8n/weekly-positioning-import.workflow.json', import.meta.url), 'utf8'));
    assert.equal(wk.nodes.find(n => n.name === 'Replace this week (delete first)').executeOnce, true);
    const code = wk.nodes.find(n => n.name === 'Normalise columns').parameters.jsCode;
    assert.match(code, /is in the future/); assert.match(code, /more than 120 days old/);
  });
}
{
  const D = fresh().SAMPLE_DATA;
  test('sample data: lead times are spread over the hour, no lead twice, no identical homes, no views rush on silent listings', () => {
    assert.ok(new Set(D.leads.map(l => l.created_at.slice(-2))).size > 40, 'minutes vary');
    const k = D.leads.map(l => l.property_id + l.created_at); assert.equal(new Set(k).size, k.length, 'no duplicate lead');
    const sig = D.properties.map(p => [p.type, p.area, p.rooms, p.baths, p.asking_price].join('|')); assert.equal(new Set(sig).size, sig.length, 'no identical homes');
    assert.ok(!D.properties.some(p => p.type === 'flat' && p.area < 120 && p.rooms >= 4), 'a flat under 120 m² has at most 3 bedrooms');
    const last = {}; for (const l of D.leads) if (!last[l.property_id] || l.created_at > last[l.property_id]) last[l.property_id] = l.created_at;
    let up = 0, down = 0;
    for (const p of D.properties.filter(x => x.portal_ad_id)) {
      const w = D.weekly.filter(x => x.property_id === p.property_id).map(x => x.views), a = w.slice(-4).reduce((s, x) => s + x, 0), b = w.slice(-8, -4).reduce((s, x) => s + x, 0);
      const silent = (Date.parse(D.generated_for) - Date.parse(last[p.property_id].slice(0, 10))) / 864e5;
      if (b && silent > 60) assert.ok(a / b < 1.4, p.property_id + ': silent ' + silent + ' days, views +' + Math.round((a / b - 1) * 100) + '%');
      if (b && a / b < 0.9) down++; else up++;
    }
    assert.ok(up >= 0.3 * (up + down), 'not every listing is losing views: ' + up + ' of ' + (up + down) + ' hold or grow');
  });
}
{
  const idxHtml = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');
  test('demo index: 1200×630 link preview with alt text, e-mail frame without scripts, labelled buttons, card headings', () => {
    assert.match(idxHtml, /og:image" content="[^"]+\/assets\/og-image\.png"/);
    assert.match(idxHtml, /og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="[^"]{20,}"/);
    assert.match(idxHtml, /<iframe id="mail" title="E-mail preview" sandbox="allow-same-origin">/);
    assert.doesNotMatch(idxHtml, /allow-scripts/);
    assert.equal((idxHtml.match(/aria-label="Open report BH-\d+ \((EN|ES), opens in a new tab\)"/g) || []).length, 16);
    assert.equal((idxHtml.match(/aria-label="See e-mail for BH-\d+"/g) || []).length, 16);
    assert.equal((idxHtml.match(/<h3 class="addr">/g) || []).length, 16);
    assert.match(idxHtml, /about 1–2 cents/); assert.doesNotMatch(idxHtml, /well above the market/);
  });
  test('CI: tests, reproducible data and demo, and the browser check run on every push and pull request', () => {
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    assert.match(ci, /pull_request/); assert.match(ci, /npm test/); assert.match(ci, /git diff --exit-code -- src\/SampleData\.gs demo/); assert.match(ci, /check-demo\.mjs/);
    assert.match(ci, /permissions:\s*\n\s*contents: read/);
  });
}

/* ====================================================================== 12. BETA ROUND 3: PIPELINE, n8n, CI */
{
  test('form: a new Google Forms response (empty Status) is a new request; an empty line is skipped', () => {
    const reqs = [{ timestamp: '2026-12-06 09:10', status: '', agent_email: 'lucia.navarro@brisahomes.example', property_id: 'BH-1043', language: 'English' },
      { timestamp: '', status: '', agent_email: '', property_id: '', language: '' }];
    const S = fresh({ requests: reqs }); S.LOG_LINES_.length = 0; runDaily(S);
    const form = tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form');
    assert.equal(form.length, 1); assert.equal(form[0].property_id, 'BH-1043');
    assert.equal(tabObjects(S, 'sheet-requests', 'Requests')[0].Status, 'In queue');
    assert.ok(!S.LOG_LINES_.some(l => /not in the portfolio/.test(l)), 'the empty line is not a "Not found"');
  });
  test('Sheets turns date-looking text into dates: the outbox keeps those columns as text, and old date cells still match', () => {
    const S = fresh(); runDaily(S);
    const sh = S.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), h = sh._rows[0];
    assert.equal(typeof sh._rows[1][h.indexOf('created_at')], 'string', 'created_at stays text');
    assert.equal(typeof sh._rows[1][h.indexOf('request_ts')], 'string', 'request_ts stays text');
    // An outbox written before the fix: its cells are real dates
    sh._rows.slice(1).forEach(r => { r[h.indexOf('created_at')] = new Date('2026-12-07T00:00:00+01:00'); if (r[h.indexOf('request_ts')]) r[h.indexOf('request_ts')] = new Date(String(r[h.indexOf('request_ts')]).replace(' ', 'T') + '+01:00'); });
    const before = sh._rows.length; S.LOG_LINES_.length = 0; runDaily(S);
    assert.equal(sh._rows.length, before, 'second run the same day: nothing queued again');
    assert.ok(!S.LOG_LINES_.some(l => /left "In queue"/.test(l)), S.LOG_LINES_.join('\n'));
  });
  test('continueRun: a continuation that cannot take the lock leaves the running execution\'s watchdog alone', () => {
    const S = fresh();
    S.ScriptApp.newTrigger('continueRun').timeBased().after(480000).create();
    S.LockService.getScriptLock = () => ({ tryLock: () => false, releaseLock: () => {} });
    S.continueRun();
    assert.equal(S.__SHIM.triggers.filter(t => t.getHandlerFunction() === 'continueRun').length, 1);
  });
  test('daily form limits count the whole day: a second run by hand gets no fresh allowance', () => {
    const S = fresh({ config: { MAX_FORM_REPORTS_PER_DAY: 3, RUN_SWEEP: false } }); runDaily(S);
    assert.equal(tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 3);
    runDaily(S);
    assert.equal(tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 3, 'still 3 today');
    S.setConfig_({ MAX_FORM_REPORTS_PER_DAY: 5 }); runDaily(S);
    assert.equal(tabObjects(S, 'sheet-outbox', 'Outbox').filter(r => r.kind === 'form').length, 5);
  });
  test('file names: an id with other characters still gives a name the n8n mailer accepts', () => {
    const G = fresh();
    assert.equal(G.reportFileName_({ id: 'BH_10.43', generatedOn: '2026-12-07', lang: 'es' }), 'BH-10-43_2026-12-07_es.html');
  });
  test('outbox clean-up: addresses written into the error column are masked, the error itself stays', () => {
    const O = fresh(); runDaily(O);
    const sh = O.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), h = sh._rows[0];
    sh._rows[1][h.indexOf('status')] = 'ERROR'; sh._rows[1][h.indexOf('created_at')] = '2026-10-01'; sh._rows[1][h.indexOf('error')] = 'Blocked by the mailer check: recipient ana.lopez@gmail.com';
    O.purgeOutbox_();
    assert.equal(tabObjects(O, 'sheet-outbox', 'Outbox')[0].error, 'Blocked by the mailer check: recipient …@gmail.com');
  });
  test('edit mode is off unless EDIT_KEY is set (the demo sets its public key itself)', () => {
    const src = readFileSync(new URL('../src/Config.gs', import.meta.url), 'utf8');
    assert.match(src, /EDIT_KEY: '',/);
    assert.doesNotMatch(src, /REQUEST_FORM_URL/);
  });
  test('n8n mailer: both re-reads always output an item, so a deleted row is skipped and the loop goes on; one execution at a time', () => {
    const wf = JSON.parse(readFileSync(new URL('../n8n/report-mailer.workflow.json', import.meta.url), 'utf8'));
    for (const n of ['Read before claim', 'Read the row again']) assert.equal(wf.nodes.find(x => x.name === n).alwaysOutputData, true, n);
    assert.deepEqual(wf.connections['Still ours?'].main[1].map(x => x.node), ['One at a time']);
    const note = wf.nodes.find(x => x.name === 'Note 1').parameters.content;
    assert.match(note, /N8N_CONCURRENCY_PRODUCTION_LIMIT=1/); assert.match(note, /Marca temporal/);
  });
  test('CI: actions pinned to a commit, current Node', () => {
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    assert.match(ci, /actions\/checkout@[0-9a-f]{40}/); assert.match(ci, /actions\/setup-node@[0-9a-f]{40}/); assert.doesNotMatch(ci, /@v4\b/);
  });
}

/* ====================================================================== 13. BETA ROUND 3: ENGINE, TEXTS AND PAGE */
{
  const G = fresh();
  const idx = G.indexData_(G.loadDailyData_());
  const models = G.SAMPLE_DATA.properties.map(p => G.buildReportModel_(p.property_id, idx, { lang: 'en' }));
  const pub = models.filter(m => m.price.published), held = models.filter(m => !m.price.published);
  const client = readFileSync(new URL('../src/ReportClient.html', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../src/ReportStyles.html', import.meta.url), 'utf8');
  const djb = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(16); };

  test('"within X m" is rounded up to 100 m from the distances in the table, never below the farthest home', () => {
    for (const m of models.filter(x => x.comparables)) {
      const far = Math.max(...m.comparables.rows.map(r => r.d));
      assert.equal(m.comparables.radiusM % 100, 0, m.id); assert.ok(m.comparables.radiusM >= far && m.comparables.radiusM - far < 100, m.id + ' ' + m.comparables.radiusM + ' vs ' + far);
    }
  });
  test('price withheld: the table rows are in distance order (the weight order would hint at the withheld price)', () => {
    for (const m of held.filter(x => x.comparables)) { const d = m.comparables.rows.map(r => r.d); assert.deepEqual(d, d.slice().sort((a, b) => a - b), m.id); }
  });
  test('target: the smallest 3 % cut when the upper price is too close, then moved down onto a usual search filter when the step is small', () => {
    const steps = G.getConfig_().SEARCH_PRICE_STEPS;
    const t = G.priceTarget_(400000, 395000, 360000, steps);
    assert.ok(t <= 388000 && t >= 360000, 'between the market price and 3 % under the asking price: ' + t);
    assert.equal(G.snapToSearch_(405000, 390000, steps), 400000, 'just above "up to 400,000 €" -> 400,000 €');
    assert.equal(G.snapToSearch_(405000, 410000, steps), 405000, 'never below 98 % of the market price');
    for (const m of pub.filter(x => x.price.target)) assert.ok((m.property.price - m.price.target) / m.property.price >= 0.03 - 1e-9, m.id);
  });
  test('absorption: "priced in line" is within ±5 % of the market price (homes well below it sell faster for another reason)', () => {
    const src = readFileSync(new URL('../src/Analysis.gs', import.meta.url), 'utf8');
    assert.match(src, /Math\.abs\(dev\) <= ENGINE_OWNER\.IN_LINE/);
  });
  test('weak interest: silent, or two months on sale with at most one enquiry a month', () => {
    const silentDay = G.getConfig_().SWEEP_FIRST_DAY, m = d => ({ leads: d.leads, property: { daysOnMarket: d.days } });
    assert.equal(G.weakInterest_(m({ leads: { daysSinceLast: silentDay, total: 9 }, days: 40 })), true);
    assert.equal(G.weakInterest_(m({ leads: { daysSinceLast: 15, total: 2 }, days: 90 })), true);
    assert.equal(G.weakInterest_(m({ leads: { daysSinceLast: 2, total: 2 }, days: 90 })), false, 'recent interest is not low interest');
    assert.equal(G.weakInterest_(m({ leads: { daysSinceLast: 3, total: 6 }, days: 90 })), false);
    assert.equal(G.weakInterest_(m({ leads: { daysSinceLast: 3, total: 1 }, days: 45 })), false, 'too early to say');
  });
  test('below the market with little interest: the texts do not suggest raising the price, they check presentation and comparables', () => {
    const quiet = pub.filter(x => x.price.tier <= 2 && G.weakInterest_(x));
    assert.ok(quiet.length >= 1);
    for (const m of quiet) {
      assert.match(m.texts.en.recommendation, /and even so interest is low/, m.id);
      assert.match(m.texts.en.price, /even so interest is low/, m.id);
      assert.ok(m.plan.some(s => s.k === 'priceConfirmQuiet'), m.id);
    }
  });
  test('inside the market range but above its centre: the texts and the e-mail say both', () => {
    const ins = pub.filter(x => x.price.insideRange);
    assert.ok(ins.length >= 3, 'cases ' + ins.length);
    for (const m of ins) {
      assert.ok(m.price.tier >= 6 && m.price.unitExact <= m.price.p75, m.id);
      assert.match(m.texts.en.price, /still inside the market range/, m.id);
      assert.match(G.buildEmail_(m, { kind: 'sweep' }).html, /inside that range but/, m.id);
    }
    for (const m of pub.filter(x => !x.price.insideRange)) assert.doesNotMatch(m.texts.en.price, /still inside the market range/, m.id);
  });
  test('overpriced: the proposal says how big the step is, and a step of 15 % or more can be taken in two stages', () => {
    for (const m of pub.filter(x => x.price.tier >= 6 && x.price.target && x.visibility.published)) {
      assert.match(m.texts.en.recommendation, /\(€[\d,]+ less, −[\d.]+%\)/, m.id);
      const cut = 1 - m.price.target / m.property.price;
      assert.equal(/two stages/.test(m.texts.en.recommendation), cut >= 0.15, m.id + ' cut ' + cut);
    }
  });
  test('not published and overpriced: publish first, and the price review is said too', () => {
    const c = models.filter(x => !x.visibility.published && x.price.published && x.price.tier >= 6 && x.price.target);
    assert.ok(c.length >= 1);
    for (const m of c) assert.match(m.texts.en.recommendation, /invisible to most buyers.*at around €[\d,]+/, m.id);
  });
  test('a home too large for a price per m²: no "this time", the same reason in recommendation, comparables, page and e-mail', () => {
    const big = held.filter(x => x.price.reasonKey === 'large');
    assert.ok(big.length >= 1);
    for (const m of big) {
      assert.match(m.texts.en.recommendation, /of a home this size is not assessed automatically/, m.id);
      assert.doesNotMatch(G.buildEmail_(m, { kind: 'sweep' }).html, /this time|esta vez/i, m.id);
      const page = renderClient(G.renderReport_(m));
      assert.match(page, /priced by its total budget/, m.id);
    }
  });
  test('page: enquiries "since it joined our portfolio" when unpublished; "first among" for the first listing; "Next to" agencies when behind several', () => {
    for (const m of models.filter(x => !x.visibility.published)) assert.match(renderClient(G.renderReport_(m)), /since the home joined our portfolio/, m.id);
    for (const m of models.filter(x => x.visibility.published && x.visibility.agencies > 1 && x.visibility.rank === 1)) assert.match(renderClient(G.renderReport_(m)), /Our listing appears first among/, m.id);
  });
  test('scenarios footnote explains only the rows on screen', () => {
    let both = 0, none = 0;
    for (const m of pub) {
      const page = renderClient(G.renderReport_(m)), scen = page.slice(page.indexOf('class="tbl-wrap scen"'));
      const foot = scen.slice(scen.indexOf('<p class="hint note-print">'), scen.indexOf('</p>', scen.indexOf('<p class="hint note-print">')));
      const hasHigh = />Upper market price</.test(scen.slice(0, scen.indexOf('</table>'))), hasQuick = />Competitive price</.test(scen.slice(0, scen.indexOf('</table>')));
      assert.equal(/“Upper market price” is/.test(foot), hasHigh, m.id); assert.equal(/“Competitive price” is/.test(foot), hasQuick, m.id);
      if (hasHigh && hasQuick) both++; if (!hasHigh && !hasQuick) none++;
    }
    assert.ok(both >= 1, 'pages with both rows');
  });
  test('FAQ: "lowering the price" only when a lower price is proposed; "days without enquiries" only when the listing is quiet', () => {
    for (const m of models) {
      const page = renderClient(G.renderReport_(m)), silent = m.leads.daysSinceLast !== null && m.leads.daysSinceLast >= G.getConfig_().SWEEP_FIRST_DAY;
      if (m.price.published) assert.equal(/Does lowering the price mean losing money\?/.test(page), m.price.tier >= 6, m.id);
      assert.equal(/Why do the days without enquiries matter\?/.test(page), silent, m.id);
    }
  });
  test('unticking a comparable: recommendation and next steps move together to the same proposal, with its size', () => {
    let checked = 0;
    for (const m of pub.filter(x => x.price.tier >= 7 && x.visibility.published && x.comparables.rows.length > 10)) {
      const c = liveClient(G.renderReport_(m)); c.tick(0, false);
      const html = c.html(), adv = html.slice(html.indexOf('class="advice"'), html.indexOf('</section>', html.indexOf('class="advice"')));
      const plan = html.slice(html.indexOf('<ol class="plan">'), html.indexOf('</ol>', html.indexOf('<ol class="plan">')));
      const t = (plan.match(/towards (€\d{1,3}(?:,\d{3})*)/) || [])[1];
      if (!t) continue;
      checked++;
      assert.ok(adv.replace(/\u00a0/g, ' ').includes(t + ' (€'), m.id + ': same target ' + t + ' with its size');
      assert.doesNotMatch(plan, /data-k="plan/, m.id + ': not editable while it follows the selection');
    }
    assert.ok(checked >= 3, 'cases ' + checked);
  });
  test('unticking everything: "competitive price" is no longer listed as a strength; the agent\'s edits are said to be hidden', () => {
    const m = pub.find(x => x.strengths.includes('priceCompetitive'));
    const k = 'brisa-report:' + m.id + ':' + m.generatedOn + ':' + djb(JSON.stringify(m.texts)) + ':edit:en:intro';
    const c = liveClient(G.renderReport_(m), { storage: { [k]: 'Edited intro' } });
    assert.match(c.html(), /strength\d" class|data-k="strength/);
    const before = c.html().match(/<div class="strengths">[\s\S]*?<\/ul>/)[0];
    c.click({ act: 'none' });
    const after = c.html(), st = (after.match(/<div class="strengths">[\s\S]*?<\/ul>/) || [''])[0];
    assert.ok(st.length < before.length, 'the price strength is gone');
    assert.match(after, /shown again when every similar home is selected/);
  });
  test('page accessibility: skip target focusable, tables are labelled regions with captions, language buttons named, light colour scheme', () => {
    const m = pub[0], html = G.renderReport_(m), page = renderClient(html);
    assert.match(html, /<meta name="color-scheme" content="only light">/); assert.match(styles, /color-scheme:only light/);
    assert.match(page, /<h2 id="h-sum" tabindex="-1">/);
    assert.match(page, /class="tbl-wrap scen" tabindex="0" role="region" aria-label="[^"]+"><table><caption class="sr">/);
    assert.match(page, /class="tbl-wrap cmp" tabindex="0" role="region" aria-label="[^"]+"><table><caption class="sr">/);
    assert.match(page, /data-lang="es" lang="es" aria-label="Español"/);
    assert.match(page, /<th scope="col" class="srt/);
    assert.match(page, /<svg class="chart" viewBox="[^"]+" role="group"/, 'weekly chart: a group of labelled bars');
    assert.match(page, /role="img" aria-label="Your home among similar homes\. Market price/);
    assert.equal((page.match(/>Your home<\/text>/g) || []).length, 1, '"Your home" on the map once, on a light plate');
    assert.match(page, /<span class="screen-only"> Click a dot/, 'mouse wording without a touch screen');
    assert.match(client, /pointer:coarse/);
  });
  test('styles: 32 px targets, no 10.5 px labels, short scale labels up to 1040 px and in print, headers kept with their text in print', () => {
    assert.doesNotMatch(styles.slice(0, styles.indexOf('@media print')), /font-size:10\.5px/);
    assert.match(styles, /th\.srt button\.sort\{[^}]*min-height:36px/);
    assert.match(styles, /summary\{[^}]*min-height:32px/);
    assert.match(styles, /@media screen and \(max-width:1040px\)\{\s*\.scale \.long\{display:none\}/);
    const pr = styles.slice(styles.indexOf('@media print'));
    assert.match(pr, /section>header\{break-after:avoid\}|h2,section>header\{break-after:avoid\}/);
    assert.match(pr, /section>header\+\*/); assert.match(pr, /\.scale \.long\{display:none\}/);
    assert.match(styles, /\.scen \.c-vs\{display:none\}\.scen \.sub\.nar\{display:block\}/, 'phones: the % under the price');
  });
  test('comparables text: the duplicates are mentioned only when some were removed', () => {
    for (const m of models.filter(x => x.comparables)) for (const lang of ['en', 'es']) {
      assert.doesNotMatch(m.texts[lang].comparables, /\(0 /, m.id);
      if (m.comparables.stats.duplicates) assert.match(m.texts[lang].comparables, /duplicate|duplicad/, m.id);
    }
  });
  test('demo page: an English sample report first, dates as the sheet shows them, nothing cut, canonical and site name', () => {
    const page = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');
    const first = page.match(/<a class="card" href="reports\/([^"]+)"/)[1];
    assert.match(first, /_en\.html$/, first);
    assert.doesNotMatch(page, /GMT[+-]\d{4}/, 'no raw JavaScript dates');
    assert.match(page, /<link rel="canonical"/); assert.match(page, /og:site_name/); assert.match(page, /og:locale/);
    assert.match(page, />README en español</); assert.match(page, /id="more"/);
  });
  test('form headers of a Spanish Google Form are recognised (Estado, Idioma, Referencia)', () => {
    const H = G.headerIndex_(['Marca temporal', 'Dirección de correo electrónico', 'Referencia', 'Idioma', 'Motivo', 'Estado']);
    assert.deepEqual([H.timestamp, H.agent_email, H.property_id, H.language, H.status], [0, 1, 2, 3, 5]);
  });
  test('wording: Spanish tier labels say "del mercado"; small fixes stay', () => {
    const es = G.PRICE_TIERS.map(t => t.label.es);
    for (const l of es.filter(x => /^(Ligeramente|Claramente|Muy) por (debajo|encima)$/.test(x))) assert.fail('label without "del mercado": ' + l);
    assert.equal(G.REPORT_UI.en.scMoreNone, '0 of 10 similar');
    assert.match(G.OWNER_TEXTS.strengths.firstPosition.es, /en primer lugar/);
    assert.match(G.EMAIL_TEXTS.kpi.last.en, /^last one /);
  });
}

/* ====================================================================== 13. BETA ROUND 4 */
{
  const G = fresh(), idx = G.indexData_(G.loadDailyData_()), ids = G.SAMPLE_DATA.properties.map(p => p.property_id);
  const models = ids.map(id => G.buildReportModel_(id, idx, { lang: 'en' })), pub = models.filter(m => m.price.published);
  const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), styles = src('src/ReportStyles.html');
  const plain = h => h.replace(/\u00a0/g, ' ');
  const rowsOf = page => { const a = page.indexOf('class="tbl-wrap scen"'), t = plain(page.slice(a, page.indexOf('</table>', a)));
    return [...t.matchAll(/<th scope="row" class="l">([^<]+)<\/th><td><b>€([\d,]+)/g)].map(x => ({ name: x[1], price: +x[2].replace(/,/g, '') })); };
  const advice = page => plain(page.slice(page.indexOf('class="advice"'), page.indexOf('</section>', page.indexOf('class="advice"'))));
  const planOf = page => plain(page.slice(page.indexOf('<ol class="plan">'), page.indexOf('</ol>', page.indexOf('<ol class="plan">'))));
  const outboxOf = S => tabObjects(S, 'sheet-outbox', 'Outbox');
  const oneRequest = [{ timestamp: '2026-12-06 09:10:11', status: 'Pending', agent_email: 'lucia.navarro@brisahomes.example', property_id: 'BH-1043', language: 'English' }];

  test('scenarios: the proposed price of the report is a row of the table in every report, and the e-mail gives the same figure', () => {
    let n = 0;
    for (const m of pub) {
      const rows = rowsOf(renderClient(G.renderReport_(m))), prop = rows.find(r => /proposed price/i.test(r.name));
      if (!m.price.target) { assert.ok(!prop, m.id + ': no proposal, no row'); continue; }
      n++; assert.ok(prop, m.id + ': proposed row'); assert.equal(prop.price, m.price.target, m.id);
      assert.ok(m.texts.en.recommendation.includes('€' + G.fmtInt_(m.price.target, 'en')), m.id);
      if (m.visibility.published) assert.ok(G.buildEmail_(m, { kind: 'sweep' }).html.includes('€' + G.fmtInt_(m.price.target, 'en')), m.id);
    }
    assert.ok(n >= 40, 'proposals ' + n);
  });
  test('scenarios: after unticking homes the proposal of the recommendation is still a row, and the market price has one rounding', () => {
    let n = 0;
    for (const m of pub) {
      const c = liveClient(G.renderReport_(m));
      for (const i of [0, 2, 3]) {
        c.tick(i, false); const page = c.html(), t = (advice(page).match(/(?:towards|around) €([\d,]+)/) || [])[1], rows = rowsOf(page);
        if (!t) continue;
        n++; assert.ok(rows.some(r => r.price === +t.replace(/,/g, '')), m.id + ' ' + t + ' in ' + JSON.stringify(rows));
      }
      const market = rowsOf(renderClient(G.renderReport_(m))).find(r => /^Market price|· market price/.test(r.name));
      assert.equal(market.price, G.round5k_(m.price.referenceExact * m.property.area), m.id);
    }
    assert.ok(n >= 80, 'checked ' + n);
  });
  test('scenarios: the current price is always shown exactly, whatever is next to it', () => {
    for (const m of pub) assert.ok(rowsOf(renderClient(G.renderReport_(m))).some(r => /current price/i.test(r.name) && r.price === m.property.price), m.id);
  });
  test('long silence: after 90 days without an enquiry the proposal is the market price', () => {
    const c = pub.filter(m => m.price.target && m.leads.daysSinceLast >= 90); assert.ok(c.length >= 3);
    for (const m of c) assert.ok(m.price.target <= G.round5k_(m.price.referenceExact * m.property.area), m.id);
  });
  test('fewer than 8 homes selected: no figure is proposed anywhere, and the reader is told how many are needed', () => {
    const m = pub.find(x => x.price.tier >= 7 && x.visibility.published), c = liveClient(G.renderReport_(m));
    c.click({ act: 'none' }); for (let i = 0; i < 3; i++) c.tick(i, true);
    const page = c.html();
    assert.match(advice(page), /only 3 similar homes selected.*Select at least 8/); assert.doesNotMatch(advice(page), /€\d/);
    assert.doesNotMatch(planOf(page), /€\d/); assert.match(planOf(page), /at least 8 similar homes/);
    assert.ok(!rowsOf(page).some(r => /proposed/i.test(r.name)));
  });
  test('custom selection: said on screen and on paper, and the time-on-market figures follow it', () => {
    const m = pub.find(x => x.comparables.stats.medianDays !== null && x.comparables.rows.length > 12), c = liveClient(G.renderReport_(m));
    assert.doesNotMatch(c.html(), /Custom selection/);
    c.tick(0, false); const page = plain(c.html()), n = m.comparables.rows.length;
    assert.match(page, new RegExp('class="edited-note custom-note">Custom selection: the price figures use ' + (n - 1) + ' of the ' + n));
    assert.match(page, new RegExp('Similar homes</div><div class="v">' + (n - 1) + '<'));
    assert.doesNotMatch(styles.slice(styles.indexOf('@media print')), /custom-note[^{]*\{[^}]*display:none/);
  });
  test('interest: "recent interest" and "interest is low" never in the same report', () => {
    for (const m of models) { const t = JSON.stringify(m.texts.en); assert.ok(!(/There is recent interest/.test(t) && /interest is low/.test(t)), m.id); }
  });
  test('sole agency or first listing: quiet homes are not told to review the visibility', () => {
    for (const m of models.filter(x => G.visibilityOk_(x))) assert.doesNotMatch(m.texts.en.recommendation + m.texts.en.price + m.texts.en.leads, /review\w* (the presentation and|price, presentation and|first the presentation and) visibility|the visibility and the comparables/, m.id);
  });
  test('negotiation margin: mentioned only when the district has enough closings to know it', () => {
    let n = 0;
    for (const m of pub.filter(x => x.closings.margin === null)) { n++; assert.doesNotMatch(JSON.stringify(m.texts), /usual negotiation margin|margen de negociación habitual/, m.id); }
    assert.ok(n >= 1);
  });
  test('the recommendation and the next steps agree: a refresh in the steps is also in the recommendation of a well-priced home', () => {
    for (const m of pub.filter(x => x.visibility.published && x.price.tier >= 3 && x.price.tier <= 5 && G.fading_(x) && x.leads.daysSinceLast < 20)) assert.match(m.texts.en.recommendation, /refreshing the presentation/, m.id);
    for (const m of pub.filter(x => /keeping the current strategy/.test(x.texts.en.recommendation))) assert.ok(!m.plan.some(s => /^presentation/.test(s.k)), m.id);
  });
  test('review date: never on a weekend or a holiday (every day of a year, holidays configurable)', () => {
    const c = G.getConfig_(), day = 86400000;
    for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2027, 0, 1); d += day) {
      const r = new Date(G.nextWorkingDay_(d, c.HOLIDAYS)), md = r.toISOString().slice(5, 10);
      assert.ok(r >= d && r.getUTCDay() % 6 !== 0 && !c.HOLIDAYS.includes(md), r.toISOString());
    }
    assert.equal(new Date(G.nextWorkingDay_(Date.UTC(2026, 11, 25), ['12-25', '2026-12-28'])).toISOString().slice(0, 10), '2026-12-29');
  });
  test('wording round 4: English comparisons, "within 5 %", one enquiry without a percentage, ties, no "0 withdrawn"', () => {
    for (const m of models) for (const l of ['en', 'es']) {
      const t = JSON.stringify(m.texts[l]);
      assert.doesNotMatch(t, /about the same than|and 0 withdrawn|y 0 retiradas|1 enquiry, 100|1 contacto, el 100|priced in line with the market stopped|etapas/, m.id + ' ' + l);
      const b = m.leads.bySource; if (b.length > 1 && b[0].n === b[1].n) assert.match(t, l === 'en' ? /mostly from .* and |spread across/ : /sobre todo desde .* y |repartidos entre/, m.id);
    }
    assert.match(G.splitText_(10, 0, 'en'), /^all of them currently for sale$/); assert.match(G.splitText_(0, 4, 'es'), /^todas retiradas/);
  });
  test('unpublished homes: "days in our portfolio" on the page and in the e-mail', () => {
    const m = models.find(x => !x.property.published && x.price.published);
    assert.match(renderClient(G.renderReport_(m)), /Days in our portfolio/); const h = G.buildEmail_(m, { kind: 'form' }).html;
    assert.match(h, /in our portfolio for \d+ days/); assert.match(h, /not on the main portal yet/); assert.doesNotMatch(h, /on the market for/);
  });
  test('greeting: shared mailboxes are not people; double first names are kept', () => {
    assert.equal(G.nameFromEmail_('info@x.example'), ''); assert.equal(G.nameFromEmail_('maria-jose.lopez@x.example'), 'Maria Jose'); assert.equal(G.nameFromEmail_('hugo.serrano@x.example'), 'Hugo');
  });
  test('e-mail subject: always one line, whatever the address contains', () => {
    const m = JSON.parse(JSON.stringify(models[0])); m.property.address = 'Calle A\r\nBcc: someone@else.example';
    assert.doesNotMatch(G.buildEmail_(m, { kind: 'form' }).subject, /[\r\n\t]/);
  });
  test('an e-mail the mailer could not send is not prepared again every day: the request becomes Error', () => {
    const S = fresh({ requests: oneRequest, config: { RUN_SWEEP: false } }); runDaily(S);
    const sh = S.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), h = sh._rows[0];
    sh._rows[1][h.indexOf('status')] = 'ERROR'; sh._rows[1][h.indexOf('error')] = 'recipient refused';
    for (const d of ['2026-12-08', '2026-12-09']) { S.setConfig_({ FIXED_NOW: d }); runDaily(S); }
    assert.equal(outboxOf(S).length, 1); assert.equal(tabObjects(S, 'sheet-requests', 'Requests')[0].Status, 'Error');
    const rq = S.SpreadsheetApp.openById('sheet-requests').getSheetByName('Requests'); rq._rows[1][1] = 'Pending'; runDaily(S);
    assert.equal(outboxOf(S).length, 2, 'a person can ask for another try');
  });
  test('a report that failed in the script itself is tried again; a sweep e-mail the mailer refused is not', () => {
    const S = fresh({ requests: oneRequest, config: { RUN_SWEEP: false } }), real = S.renderReport_;
    S.renderReport_ = () => { throw new Error('quota'); }; runDaily(S); assert.equal(outboxOf(S)[0].status, 'ERROR');
    S.renderReport_ = real; S.setConfig_({ FIXED_NOW: '2026-12-08' }); runDaily(S);
    assert.deepEqual(outboxOf(S).map(r => r.status), ['ERROR', 'PENDING']);
    const W = fresh({ requests: [] }); runDaily(W);
    const sh = W.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), n = sh._rows.length; sh._rows[1][2] = 'ERROR'; runDaily(W);
    assert.equal(sh._rows.length, n);
  });
  test('outbox: grows past the 1,000 rows of a new sheet, and the new rows keep their text columns', () => {
    const S = fresh(), sh = S.SpreadsheetApp.openById('sheet-outbox').insertSheet('Outbox'); sh.appendRow(G.OUTBOX_HEADERS);
    for (let i = 1; i < 998; i++) sh.appendRow(['old', '2026-01-01', 'SENT']);
    assert.throws(() => sh.getRange(1001, 1).setValue('x'), /outside the dimensions/, 'the simulation has a finite grid');
    runDaily(S); const rows = outboxOf(S).filter(r => r.batch_id !== 'old');
    assert.equal(rows.length, 16); assert.ok(rows.every(r => typeof r.created_at === 'string' && r.status === 'PENDING'));
  });
  test('a stop between the outbox row and the saved cursor does not queue the e-mail twice', () => {
    const S = fresh(), real = S.setRunState_; let calls = 0;
    S.setRunState_ = st => { if (st && st.cursor === 3 && !calls++) throw new Error('execution stopped'); return real(st); };
    assert.throws(() => S.dailyRun(), /execution stopped/); S.setRunState_ = real;
    while (S.__SHIM.triggers.some(t => t.getHandlerFunction() === 'continueRun')) S.continueRun();
    const ids = outboxOf(S).map(r => r.kind + r.property_id); assert.equal(ids.length, 16); assert.equal(new Set(ids).size, 16);
    assert.equal(tabObjects(S, 'sheet-outbox', 'Run log')[0].reports, 16);
  });
  test('duplicate rule across the runs of a day: the same person asking again for the same home is marked Duplicate', () => {
    const S = fresh({ requests: oneRequest, config: { RUN_SWEEP: false } }); runDaily(S);
    S.SpreadsheetApp.openById('sheet-requests').getSheetByName('Requests').appendRow(['2026-12-07 12:00:00', 'Pending', 'lucia.navarro@brisahomes.example', '', '', 'BH-1043', 'English', '']);
    runDaily(S); assert.equal(outboxOf(S).length, 1); assert.equal(tabObjects(S, 'sheet-requests', 'Requests')[1].Status, 'Duplicate');
    assert.equal(outboxOf(S)[0].requester, 'lucia.navarro@brisahomes.example');
  });
  test('an outbox of version 1.3.0 with real dates, in a sheet that shows them its own way: the request is recognised', () => {
    const S = fresh({ requests: oneRequest, config: { RUN_SWEEP: false } }); S.__SHIM.displayDate = d => d.toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }); runDaily(S);
    const sh = S.SpreadsheetApp.openById('sheet-outbox').getSheetByName('Outbox'), k = sh._rows[0].indexOf('request_ts');
    sh._rows[1][k] = new Date('2026-12-06T09:10:11+01:00'); S.setConfig_({ FIXED_NOW: '2026-12-08' }); S.LOG_LINES_.length = 0; runDaily(S);
    assert.equal(outboxOf(S).length, 1); assert.ok(!S.LOG_LINES_.some(l => /left "In queue"/.test(l)));
    S.SpreadsheetApp.openById('sheet-requests').getSheetByName('Requests').appendRow(['2026-12-08 08:00:00', 'Pending', 'x', '', '', 'BH-1078', 'English', '']); runDaily(S);
    assert.equal(sh._rows[1][k], '2026-12-06 09:10:11', 'the old date is now text');
  });
  test('TEST_MAX_PROPERTIES only limits the sweep in TEST_MODE', () => {
    const S = fresh({ config: { TEST_MAX_PROPERTIES: 1, RUN_FORM_REQUESTS: false } }); runDaily(S); assert.equal(outboxOf(S).length, 9);
    const Q = fresh({ config: { TEST_MODE: true, TEST_MAX_PROPERTIES: 1, RUN_FORM_REQUESTS: false } }); runDaily(Q); assert.equal(outboxOf(Q).length, 1);
  });
  test('n8n mailer: the nodes that write after the send retry (a Sheets hiccup must not leave a sent e-mail unmarked)', () => {
    const w = JSON.parse(src('n8n/report-mailer.workflow.json'));
    for (const n of ['Mark SENT', 'Mark ERROR', 'Request -> Done', 'Request -> Done (by row)']) { const x = w.nodes.find(y => y.name === n); assert.ok(x.retryOnFail && x.maxTries === 3 && x.waitBetweenTries === 5000, n); }
    assert.ok(!w.nodes.find(y => y.name === 'Send with Gmail').retryOnFail, 'the send itself is never repeated blindly');
  });
  test('manifest: the scope of the sheet menu is declared', () => assert.ok(JSON.parse(src('src/appsscript.json')).oauthScopes.includes('https://www.googleapis.com/auth/script.container.ui')));
  test('styles: only the direct end labels of the scale are positioned (nested ones would collapse and leave the box)', () => {
    assert.match(styles, /\.scale \.ends>span\{position:absolute/); assert.doesNotMatch(styles, /\.scale \.ends span\{position:absolute/);
    assert.match(src('tools/check-demo.mjs'), /320,390,768,834,1024,1440/); assert.match(src('tools/check-demo.mjs'), /media:'print'/);
  });
  test('weight bars are never capped: homes with different weights must not look equal on tablets or paper', () => assert.doesNotMatch(styles, /\.wbar\{max-width/));
  test('sample data: conditions vary, prices are not all round, the table shows the condition', () => {
    const P = G.SAMPLE_DATA.properties; assert.equal(new Set(P.map(p => p.condition)).size, 3);
    assert.ok(P.filter(p => p.asking_price % 5000).length >= P.length * 0.3);
    assert.match(renderClient(G.renderReport_(pub[0])), /data-sort="c">Condition/);
  });
  test('root page: description and link preview, like the demo page', () => { for (const k of ['name="description"', 'og:image"', 'og:title', 'twitter:card']) assert.ok(src('index.html').includes(k), k); });
  const DOCS = ['docs/ARCHITECTURE.md', 'docs/es/ARQUITECTURA.md'];
  test('docs: the test count and the version are the real ones everywhere', () => {
    const n = src('tests/run.mjs').split('\n').filter(l => /^\s*test\(/.test(l)).length;
    for (const f of [...DOCS, 'README.md', 'README.es.md', 'llms.txt']) {
      const said = [...src(f).matchAll(/(\d+) (?:tests|pruebas)\b/g)].map(m => +m[1]);
      assert.ok(said.length && said.every(x => x === n), f + ' says ' + said + ', there are ' + n);
    }
    assert.equal(src('docs/CHANGELOG.md').match(/^## (\S+)/m)[1], JSON.parse(src('package.json')).version);
  });
  test('docs: outbox columns and request statuses listed as the code writes them', () => {
    for (const f of DOCS) { assert.ok(src(f).includes('`' + G.OUTBOX_HEADERS.join(', ') + '`'), f + ' columns'); assert.ok(src(f).includes('*' + G.REQ_STATUS.ERROR + '*'), f + ' Error status'); }
  });
  test('docs: the deployment keeps the manifest, names every credential and fixed name, and ends with a go-live step', () => {
    for (const f of DOCS) {
      const d = src(f);
      assert.doesNotMatch(d, /clasp clone <|--rootDir/, f + ': clasp clone would overwrite appsscript.json');
      for (const k of ['clasp login', 'script.google.com/home/usersettings', '"rootDir":"src"', '.claspignore', 'Header Auth', 'Google Sheets', 'Google BigQuery', 'Basic Auth', '`Positioning`', '`QUEUE_TAB`',
        '`TEST_MODE: false`', '`TEST_MAX_PROPERTIES: 0`', '`RUN_FORM_REQUESTS: true`', '**0 = ', '`renovate`']) assert.ok(d.includes(k), f + ' lacks ' + k);
      assert.ok(d.indexOf('LISTING_URL_PATTERN') < d.indexOf('6. **n8n'), f + ': LISTING_URL_PATTERN is an Apps Script setting');
    }
    assert.match(src('.claspignore'), /SampleData\.gs/);
  });
  test('config template: every key exists in the defaults, holidays included', () => {
    const c = {}; vm.createContext(c); vm.runInContext(src('config.example.js'), c);
    const defaults = src('src/Config.gs');
    for (const k of Object.keys(c.CONFIG_OVERRIDES)) assert.match(defaults, new RegExp('\\b' + k + ':'), k);
    assert.ok(c.CONFIG_OVERRIDES.HOLIDAYS.length && c.CONFIG_OVERRIDES.LONG_SILENCE_DAYS);
  });
  test('screenshot 14 (time to sell) is taken from a report that has that evidence', () => {
    const page = src('tools/screenshots.mjs').match(/'14-time-to-sell', p: R \+ '([^']+)'/)[1];
    assert.match(src('demo/reports/' + page), /"absorption":\{"inLine"/);
  });
}


console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
