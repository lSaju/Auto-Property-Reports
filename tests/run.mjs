// Test bench. No dependencies: node tests/run.mjs
// Runs the deployed code (src/*.gs) in Node with simulated Google services and the fictitious data.
//   1. Helpers and the comparables engine (duplicates, weights, elasticity, reference, confidence)
//   2. Criteria: sweep days, price tiers, language parsing, texts in both languages
//   3. E-mails: recipients, CC exclusions, BCC, test mode, variants
//   4. Pipeline end to end: form statuses, outbox, batching under the time budget, webhook, run log, retention
//   5. HTML report: self-contained (no external scripts), embedded data, client-side recalculation
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
    assert.equal(log[0].started, '2026-12-07T09:00:00.000Z', 'run log uses the run hour, not midnight');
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
      assert.ok(A.inLine.sold >= 4 && A.above.sold >= 4, m.id);
      assert.ok(A.above.medianDays >= A.inLine.medianDays * 1.15, m.id);
      if (!A.stillGap) assert.doesNotMatch(m.texts.en.absorption, /still for sale/, m.id);
    }
    assert.ok(shown >= 30, 'evidence shown in ' + shown + ' reports');
  });
  test('next steps: owner decision first when overpriced, always ends with a dated review; at most 3 strengths', () => {
    for (const m of models) {
      assert.equal(m.plan[m.plan.length - 1].k, 'review');
      if (m.price.published && m.price.tier >= 6) assert.equal(m.plan[0].k, 'priceReview');
      assert.ok(m.strengths.length <= 3);
    }
  });
  test('lead sources: shares add up to 100 %', () => {
    for (const m of models.filter(x => x.leads.total)) assert.equal(m.leads.bySource.reduce((s, x) => s + x.pct, 0), 100, m.id);
    assert.deepEqual(G.roundedShares_([1, 1, 1]), [34, 33, 33]);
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
    assert.match(body, /420,000 €|420\.000 €/); assert.match(body, /Our recommendation|Nuestra recomendación/);
  });
  test('report script: edits are stored as plain text and shown escaped (no stored HTML)', () => {
    const js = G.__SHIM.html.ReportClient;
    assert.match(js, /store\('edit:' \+ lang \+ ':' \+ p\.getAttribute\('data-k'\), p\.textContent\)/);
    assert.doesNotMatch(js, /store\([^)]*innerHTML/);
    assert.match(js, /LS = 'brisa-report:' \+ M\.id \+ ':' \+ M\.generatedOn/);
  });
}

console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
