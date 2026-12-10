// Generates the fictitious dataset used by the demo and the tests: src/SampleData.gs
// Deterministic (seeded PRNG), so the demo, the screenshots and the tests are reproducible.
// Every company, person, street and figure is invented. Coordinates point to open sea.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TODAY = '2026-12-07';
const T0 = Date.parse(TODAY + 'T00:00:00Z');
const DAY = 86400000;

let seed = 20260207;
function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const pick = a => a[Math.floor(rnd() * a.length)];
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const r2 = x => Math.round(x * 100) / 100;

// Fictitious coastal area: three towns, each with districts and a price level
const TOWNS = [
  { town: 'Puerto Lirio', lat: 39.9000, lon: 1.6200, districts: [['Old Harbour', 1.18], ['Marina', 1.32], ['Las Dunas', 0.95]] },
  { town: 'Altamar', lat: 39.9600, lon: 1.7100, districts: [['Mirador', 1.05], ['Centro', 0.92], ['Pinares', 1.10]] },
  { town: 'Vallesol', lat: 40.0400, lon: 1.5600, districts: [['Huerta', 0.78], ['Ermita', 0.84]] },
];
const BASE = { flat: 3150, house: 2750, country: 2050 };
const SUBTYPES = { flat: ['apartment', 'apartment', 'apartment', 'penthouse', 'duplex', 'studio'], house: ['detached', 'detached', 'semi-detached', 'terraced'], country: ['country house'] };
const CONDITIONS = ['good', 'good', 'good', 'renovate', 'new'];
const AREA = { flat: [55, 160], house: [130, 380], country: [180, 520] };
const SOURCES = ['Portal A', 'Portal B', 'Portal C', 'Agency websites'];
const STREETS = ['Calle del Faro', 'Avenida de las Gaviotas', 'Calle Coral', 'Paseo de la Brisa', 'Calle Salinas', 'Camino del Olivar', 'Calle Mistral', 'Plaza de la Concha', 'Calle Velero', 'Camino de la Ermita'];

function offset(lat, lon, maxM) { const d = Math.sqrt(rnd()) * maxM, a = rnd() * 2 * Math.PI; return [lat + (d * Math.cos(a)) / 111000, lon + (d * Math.sin(a)) / (111000 * Math.cos(lat * Math.PI / 180))]; }
function unitPrice(type, factor, area, cond) {
  const condF = cond === 'new' ? 1.12 : cond === 'renovate' ? 0.82 : 1;
  const ref = { flat: 95, house: 240, country: 330 }[type];
  return BASE[type] * factor * condF * Math.pow(area / ref, -0.16) * Math.exp(gauss() * 0.11);
}

// ---------------- Market feed (every listing of every agency in the area) ----------------
const market = [];
let mid = 500000;
for (const t of TOWNS) for (const [district, factor] of t.districts) {
  const [dlat, dlon] = offset(t.lat, t.lon, 2500);
  for (const type of ['flat', 'flat', 'flat', 'house', 'country']) {
    const n = type === 'flat' ? 24 : type === "house" ? 40 : 14;
    for (let i = 0; i < n; i++) {
      const [lat, lon] = offset(dlat, dlon, type === 'flat' ? 1800 : 4500);
      const area = Math.round(AREA[type][0] + rnd() * (AREA[type][1] - AREA[type][0]));
      const cond = pick(CONDITIONS);
      const ppsqm = unitPrice(type, factor, area, cond);
      const active = rnd() < 0.56;
      const dom = Math.round(20 + rnd() * 260);
      const end = active ? null : iso(T0 - Math.round(rnd() * 250) * DAY);   // some older than 6 months: filtered out
      const rec = {
        market_id: 'MF' + (mid++), town: t.town, district, type, subtype: pick(SUBTYPES[type]), condition: cond,
        total_area: area, plot_area: type === 'flat' ? null : Math.round(area * (1 + rnd() * 3)),
        terrace_area: rnd() < 0.55 ? Math.round(5 + rnd() * 30) : 0,
        bedrooms: Math.max(1, Math.round(area / (type === 'flat' ? 32 : 45) + gauss() * 0.6)),
        bathrooms: Math.max(1, Math.round(area / 70 + gauss() * 0.4)),
        price: Math.round(ppsqm * area / 1000) * 1000, lat: +lat.toFixed(6), lon: +lon.toFixed(6),
        status: active ? 'active' : 'withdrawn', end_date: end, days_on_market: dom,
        listings: 1 + (rnd() < 0.25 ? 1 : 0) + (rnd() < 0.08 ? 1 : 0),
        sources: SOURCES.filter(() => rnd() < 0.5).join(', ') || 'Portal A', operation: 'sale',
        portal_ad_id: rnd() < 0.4 ? String(80000000 + Math.floor(rnd() * 9999999)) : null,
        listing_url: active ? 'https://market-feed.example/home/' + mid : null,
      };
      rec.price_per_sqm = r2(rec.price / area);
      rec.portal_state = rec.portal_ad_id ? (active ? 'active' : 'inactive') : null;
      market.push(rec);
      // ~8 % re-published by another agency at the same spot: the engine must merge them
      if (rnd() < 0.08) market.push({ ...rec, market_id: 'MF' + (mid++), lat: +(lat + 0.00008).toFixed(6), price: Math.round(rec.price * 1.004 / 1000) * 1000, sources: 'Portal B', listings: 1, portal_ad_id: null, portal_state: null });
    }
  }
}

// ---------------- Our portfolio (the properties reports are about) ----------------
const AGENTS = [
  ['Lucía Navarro', 'lucia.navarro', 'Puerto Lirio', 'Coast'], ['Hugo Serrano', 'hugo.serrano', 'Puerto Lirio', 'Coast'],
  ['Noa Ferrer', 'noa.ferrer', 'Altamar', 'Hills'], ['Irene Campos', 'irene.campos', 'Altamar', 'Hills'],
  ['Diego Molina', 'diego.molina', 'Vallesol', 'Inland'],
];
const LEADS = { Coast: 'raul.ortega', Hills: 'marta.vidal', Inland: 'raul.ortega' };
const MAIL = u => u + '@brisahomes.example';

// [id, townIdx, districtIdx, type, area, rooms, baths, pricing vs market, daysSinceLastLead, agentIdx, published, lang, mandate]
const SPEC = [
  ['BH-1043', 0, 0, 'flat', 98, 3, 2, 1.16, 31, 0, true, 'es', 'open'],
  ['BH-1078', 1, 0, 'flat', 84, 2, 1, 1.01, 9, 2, true, 'en', 'exclusive'],
  ['BH-1102', 0, 1, 'house', 245, 4, 3, 1.27, 61, 1, true, 'en', 'open'],
  ['BH-1120', 1, 2, 'flat', 112, 3, 2, 0.93, 14, 3, true, 'es', 'exclusive'],
  ['BH-1135', 2, 1, 'country', 610, 7, 5, 1.05, 37, 4, true, 'es', 'open'],
  ['BH-1150', 1, 1, 'flat', 76, 2, 1, 1.00, 5, 2, false, 'en', 'open'],
  ['BH-1166', 0, 2, 'flat', 69, 2, 1, 1.08, 20, 0, true, 'en', 'open'],
  ['BH-1181', 2, 0, 'house', 205, 4, 2, 0.97, 45, 4, true, 'es', 'exclusive'],
];

const properties = [], leads = [], positioning = [], weekly = [];
for (const [id, ti, di, type, area, rooms, baths, over, daysNoLead, ai, published, lang, mandate] of SPEC) {
  const t = TOWNS[ti], [district, factor] = t.districts[di];
  const [lat, lon] = offset(t.lat, t.lon, 1500);
  const fair = BASE[type] * factor * Math.pow(area / ({ flat: 95, house: 240, country: 330 }[type]), -0.16);
  const price = Math.round(fair * over * area / 5000) * 5000;
  const [agent, user, , team] = AGENTS[ai];
  const publishedDays = Math.max(daysNoLead + 40 + Math.round(rnd() * 120), 60);
  const p = {
    property_id: id, address: pick(STREETS) + ', ' + (2 + Math.floor(rnd() * 60)), town: t.town, district, neighbourhood: district,
    type, subtype: type === 'flat' ? 'apartment' : type === 'house' ? 'detached' : 'country house', condition: 'good',
    area, rooms, baths, parking: rnd() < 0.5 ? 1 : 0, terrace: 1, garden: type === 'flat' ? 0 : 1, pool: type === 'flat' ? 0 : (rnd() < 0.5 ? 1 : 0), lift: type === 'flat' ? 1 : 0,
    asking_price: price, unit_price: r2(price / area), lat: +lat.toFixed(6), lon: +lon.toFixed(6),
    portal_ad_id: published ? String(90000000 + Math.floor(rnd() * 999999)) : null, portal_state: published ? 'active' : null,
    published_at: iso(T0 - publishedDays * DAY), operation: 'sale', mandate, lang,
    agent_name: agent, agent_email: MAIL(user), team, office: t.town, team_lead_email: MAIL(LEADS[team]),
    viewings: Math.round(rnd() * 9), exposes: Math.round(8 + rnd() * 70),
  };
  // Leads: spread over the listing's life, the last one exactly daysNoLead days ago
  const nLeads = Math.round(2 + rnd() * 10);
  const leadSources = ['PORTAL_A', 'PORTAL_A', 'PORTAL_A', 'PORTAL_B', 'PORTAL_C', 'WEBSITE', 'OTHER'];
  for (let k = 0; k < nLeads; k++) {
    const ago = k === 0 ? daysNoLead : daysNoLead + Math.round(rnd() * (publishedDays - daysNoLead));
    leads.push({ property_id: id, source: pick(leadSources), created_at: iso(T0 - ago * DAY) + ' ' + String(9 + Math.floor(rnd() * 9)).padStart(2, '0') + ':15' });
  }
  if (published) {
    const agencies = mandate === 'exclusive' ? 1 : 1 + Math.floor(rnd() * 5);
    positioning.push({ property_id: id, rank: Math.floor(rnd() * agencies), package: pick(['regular', 'featured', 'top', 'top_plus']), agencies, file_date: iso(T0 - 3 * DAY) });
    const weeks = Math.floor(publishedDays / 7);
    for (let w = weeks; w >= 1; w--) {
      const ws = T0 - w * 7 * DAY - ((new Date(T0).getUTCDay() + 6) % 7) * DAY;
      const fade = Math.max(0.25, 1 - (weeks - w) / (weeks * 1.4));
      weekly.push({ property_id: id, week_start: iso(ws), views: Math.round((40 + rnd() * 90) * fade / over), favourites: Math.round(rnd() * 5 * fade), email_contacts: rnd() < 0.3 * fade / over ? 1 : 0 });
    }
  }
  properties.push(p);
}

// ---------------- Closings: listing price vs deed price, per zone ----------------
const closings = [];
for (const t of TOWNS) for (const [district] of t.districts) {
  const n = 2 + Math.floor(rnd() * 9);
  for (let i = 0; i < n; i++) { const lp = Math.round((180 + rnd() * 600)) * 1000; closings.push({ town: t.town, district, listing_price: lp, deed_price: Math.round(lp * (1 - 0.02 - rnd() * 0.09) / 1000) * 1000 }); }
}

// ---------------- Pending requests in the request form ----------------
const requests = [
  { timestamp: '2026-12-05 10:42', status: 'Done', agent_email: MAIL('hugo.serrano'), office: 'Puerto Lirio', team: 'Coast', property_id: 'BH-1001', language: 'English', reason: 'Price review with the owner' },
  { timestamp: '2026-12-06 17:05', status: 'Pending', agent_email: MAIL('noa.ferrer'), office: 'Altamar', team: 'Hills', property_id: 'BH-1078', language: 'English', reason: 'Monthly owner meeting' },
  { timestamp: '2026-12-06 18:30', status: 'Pending', agent_email: MAIL('irene.campos'), office: 'Altamar', team: 'Hills', property_id: 'BH-1120', language: 'Español', reason: 'Exclusive mandate renewal' },
  { timestamp: '2026-12-07 08:12', status: 'Pending', agent_email: MAIL('diego.molina'), office: 'Vallesol', team: 'Inland', property_id: 'BH-1135', language: 'Español', reason: 'Owner asks for market data' },
  { timestamp: '2026-12-07 08:47', status: 'Pending', agent_email: MAIL('noa.ferrer'), office: 'Altamar', team: 'Hills', property_id: 'BH-1150', language: 'English', reason: 'New listing' },
];

const data = { generated_for: TODAY, properties, leads, positioning, weekly, market, closings, requests };
const body = '/**\n * GENERATED by tools/generate-sample-data.mjs: do not edit by hand.\n * Fictitious dataset for the demo and the tests (every company, person, street and figure is invented).\n */\nvar SAMPLE_DATA = ' + JSON.stringify(data) + ';\n';
writeFileSync(join(ROOT, 'src', 'SampleData.gs'), body);
console.log(`SampleData.gs: ${properties.length} properties, ${market.length} market listings, ${leads.length} leads, ${weekly.length} weekly rows, ${closings.length} closings, ${requests.length} requests (${(body.length / 1024).toFixed(0)} KB)`);
