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
/** Small deterministic hash (FNV-1a) for details that must not consume the random stream. */
function hashInt(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/**
 * Asking prices as people write them: some round (420,000), many just under a round figure (419,000; 424,900), the rest to
 * the thousand. Chosen by a hash of the id, so the random stream (and every other figure) does not depend on it.
 */
function askingPrice(x, id) {
  const h = hashInt('price' + id) % 100, five = Math.round(x / 5000) * 5000;
  return h < 40 ? five : h < 65 ? five - 100 : h < 80 ? five - 1000 : Math.round(x / 1000) * 1000;
}
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const r2 = x => Math.round(x * 100) / 100;

// Fictitious coastal area: five towns, each with districts and a price level
const TOWNS = [
  { town: 'Puerto Lirio', lat: 39.9000, lon: 1.6200, districts: [['Puerto Viejo', 1.14], ['Marina', 1.24], ['Las Dunas', 0.98]] },
  { town: 'Altamar', lat: 39.9600, lon: 1.7100, districts: [['Mirador', 1.05], ['Centro', 0.92], ['Pinares', 1.10]] },
  { town: 'Vallesol', lat: 40.0400, lon: 1.5600, districts: [['Huerta', 0.78], ['Ermita', 0.84]] },
  { town: 'Cala Serena', lat: 39.9300, lon: 1.7900, districts: [['Playa', 1.26], ['Casco Antiguo', 1.06], ['Los Almendros', 0.95]] },
  { town: 'Monteluz', lat: 40.0100, lon: 1.6700, districts: [['Parque', 0.98], ['Estación', 0.89], ['Colinas', 1.12]] },
];
const BASE = { flat: 3150, house: 2750, country: 2050 };
// About one flat in twelve is a studio, as in a typical coastal market
const SUBTYPES = { flat: ['apartment', 'apartment', 'apartment', 'apartment', 'apartment', 'apartment', 'apartment', 'penthouse', 'penthouse', 'duplex', 'duplex', 'studio'], house: ['detached', 'detached', 'semi-detached', 'terraced'], country: ['country house'] };
const CONDITIONS = ['good', 'good', 'good', 'renovate', 'new'];
const AREA = { flat: [55, 160], house: [130, 380], country: [180, 520] };
const SOURCES = ['Portal A', 'Portal B', 'Portal C', 'Agency websites'];
// Each town has its own streets: the same street name never appears in two towns
const STREETS = [
  ['Calle del Faro', 'Paseo de la Brisa', 'Calle Velero', 'Avenida del Puerto', 'Calle Ancla', 'Plaza de la Lonja'],
  ['Avenida de las Gaviotas', 'Calle Mirador', 'Calle de los Pinos', 'Paseo Alto', 'Calle Mistral', 'Plaza del Reloj'],
  ['Camino del Olivar', 'Camino de la Ermita', 'Calle Huerta Vieja', 'Calle del Molino', 'Calle Acequia', 'Plaza de la Fuente'],
  ['Calle Coral', 'Plaza de la Concha', 'Calle Salinas', 'Paseo Marítimo', 'Calle Almendro', 'Calle de la Muralla'],
  ['Calle de la Estación', 'Avenida del Parque', 'Calle Colina', 'Calle Jazmín', 'Paseo de los Tilos', 'Plaza Mayor'],
];
/** Bedrooms and bathrooms that look like real homes: capped by type, bathrooms follow the bedrooms. */
const BED_CAP = { flat: 4, house: 6, country: 7 };
const bathsFor = (beds, noise) => Math.max(1, Math.min(beds, Math.round(beds * 0.55 + 0.35 + noise)));

/** Centre of a district: on a ring 1.6 km around the town centre, so neighbouring districts do not overlap. */
function districtCentre(t, di) {
  const a = 2 * Math.PI * di / t.districts.length + t.lat * 100, d = 1600;
  return [t.lat + d * Math.cos(a) / 111000, t.lon + d * Math.sin(a) / (111000 * Math.cos(t.lat * Math.PI / 180))];
}
// How far from the district centre each type is spread (flats in the urban core, country homes far out)
const SPREAD = { flat: 800, house: 1600, country: 3200 };
function offset(lat, lon, maxM) { const d = Math.sqrt(rnd()) * maxM, a = rnd() * 2 * Math.PI; return [lat + (d * Math.cos(a)) / 111000, lon + (d * Math.sin(a)) / (111000 * Math.cos(lat * Math.PI / 180))]; }
/** Asking price per m² = fair value x noise; returns the price and how far it sits from the fair value (log). */
function unitPrice(type, factor, area, cond) {
  const condF = cond === 'new' ? 1.12 : cond === 'renovate' ? 0.82 : 1;
  const ref = { flat: 95, house: 240, country: 330 }[type];
  // Listings of the same kind in the same district rarely ask more than ±15-20 % from each other per m²
  const noise = gauss() * 0.075;
  return { price: BASE[type] * factor * condF * Math.pow(area / ref, -0.16) * Math.exp(noise), noise };
}

// ---------------- Market feed (every listing of every agency in the area) ----------------
const market = [];
let mid = 500000;
for (const t of TOWNS) t.districts.forEach(([district, factor], di) => {
  const [dlat, dlon] = districtCentre(t, di);
  for (const type of ['flat', 'flat', 'flat', 'house', 'country']) {
    const n = type === 'flat' ? 24 : type === "house" ? 40 : 14;
    for (let i = 0; i < n; i++) {
      const [lat, lon] = offset(dlat, dlon, SPREAD[type]);
      const area = Math.round(AREA[type][0] + rnd() * (AREA[type][1] - AREA[type][0]));
      const cond = pick(CONDITIONS);
      // About a quarter of the market is overpriced (typically 7-25 %): those listings stay longer and are more often still
      // for sale. That is the relationship the report shows owners ("homes priced like yours took N days to sell").
      const over = rnd() < 0.27 ? 1.07 + rnd() * 0.18 : 1;
      const up = unitPrice(type, factor, area, cond);
      const ppsqm = up.price * over;
      const dev = Math.log(over) + 0.8 * up.noise;
      const active = rnd() < 0.48 + 0.4 * Math.min(Math.max(dev, 0), 0.25) / 0.25;
      const fullDom = Math.round(Math.min(Math.max(58 * Math.exp(3.4 * Math.max(dev, -0.1)) * Math.exp(gauss() * 0.32), 12), 480));
      const dom = active ? Math.max(5, Math.round(fullDom * (0.35 + rnd() * 0.75))) : fullDom;
      const end = active ? null : iso(T0 - Math.round(rnd() * 250) * DAY);   // some older than 6 months: filtered out
      const rec = {
        market_id: 'MF' + (mid++), town: t.town, district, type, subtype: pick(SUBTYPES[type]), condition: cond,
        total_area: area, plot_area: type === 'flat' ? null : Math.round(area * (1 + rnd() * 3)),
        terrace_area: rnd() < 0.55 ? Math.round(5 + rnd() * 30) : 0,
        bedrooms: Math.min(BED_CAP[type], Math.max(1, Math.round(area / (type === 'flat' ? 35 : 48) + gauss() * 0.6))),
        bathrooms: 0,
        price: askingPrice(ppsqm * area, 'MF' + (mid - 1)), lat: +lat.toFixed(6), lon: +lon.toFixed(6),
        status: active ? 'active' : 'withdrawn', end_date: end, days_on_market: dom,
        listings: 1 + (rnd() < 0.25 ? 1 : 0) + (rnd() < 0.08 ? 1 : 0),
        sources: SOURCES.filter(() => rnd() < 0.5).join(', ') || 'Portal A', operation: 'sale',
        portal_ad_id: rnd() < 0.4 ? String(80000000 + Math.floor(rnd() * 9999999)) : null,
        listing_url: active ? 'https://market-feed.example/home/' + mid : null,
      };
      rec.bathrooms = bathsFor(rec.bedrooms, gauss() * 0.4);
      // Studios are small and have no separate bedroom (or one): 28-50 m², priced per m² like a small flat (no extra random draw,
      // so the rest of the feed stays the same)
      if (rec.subtype === 'studio') {
        const sa = Math.round(28 + 22 * (area - AREA.flat[0]) / (AREA.flat[1] - AREA.flat[0]));
        rec.price = askingPrice(ppsqm * Math.pow(sa / area, -0.16) * sa, rec.market_id);
        rec.total_area = sa; rec.bedrooms = sa < 40 ? 0 : 1; rec.bathrooms = 1;
      }
      rec.price_per_sqm = r2(rec.price / rec.total_area);
      rec.portal_state = rec.portal_ad_id ? (active ? 'active' : 'inactive') : null;
      market.push(rec);
      // ~8 % re-published by another agency at the same spot: the engine must merge them
      if (rnd() < 0.08) market.push({ ...rec, market_id: 'MF' + (mid++), lat: +(lat + 0.00008).toFixed(6), price: rec.price + 1000, sources: 'Portal B', listings: 1, portal_ad_id: null, portal_state: null });
      // The re-published copy's €/m² follows its own price
      if (market[market.length - 1].market_id !== rec.market_id) { const dup = market[market.length - 1]; dup.price_per_sqm = r2(dup.price / dup.total_area); }
    }
  }
});

// ---------------- Our portfolio (the properties reports are about) ----------------
const AGENTS = [
  ['Lucía Navarro', 'lucia.navarro', 'Puerto Lirio', 'Coast'], ['Hugo Serrano', 'hugo.serrano', 'Puerto Lirio', 'Coast'],
  ['Noa Ferrer', 'noa.ferrer', 'Altamar', 'Hills'], ['Irene Campos', 'irene.campos', 'Altamar', 'Hills'],
  ['Diego Molina', 'diego.molina', 'Vallesol', 'Inland'], ['Sara Gil', 'sara.gil', 'Cala Serena', 'Coast'],
  ['Pablo Ruiz', 'pablo.ruiz', 'Monteluz', 'Inland'], ['Elena Soto', 'elena.soto', 'Cala Serena', 'Coast'],
];
// Fictitious numbers: the 555 range is not assigned in Spain
const PHONE = i => '+34 555 010 ' + String(201 + i * 7);
const LEADS = { Coast: 'raul.ortega', Hills: 'marta.vidal', Inland: 'ines.prado' };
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
  ['BH-1196', 3, 0, 'flat', 88, 2, 2, 1.22, 91, 5, true, 'es', 'open'],
  ['BH-1204', 3, 1, 'house', 180, 4, 3, 1.11, 12, 7, true, 'en', 'open'],
  ['BH-1217', 3, 2, 'flat', 72, 2, 1, 0.92, 3, 5, true, 'en', 'exclusive'],
  ['BH-1225', 4, 0, 'flat', 102, 3, 2, 1.04, 61, 6, true, 'es', 'open'],
  ['BH-1238', 4, 1, 'flat', 64, 1, 1, 1.35, 121, 6, true, 'es', 'open'],
  ['BH-1249', 4, 2, 'house', 260, 5, 3, 1.14, 33, 6, true, 'en', 'open'],
  ['BH-1253', 0, 1, 'flat', 135, 3, 2, 1.19, 20, 1, true, 'en', 'exclusive'],
  ['BH-1262', 1, 0, 'house', 210, 4, 3, 1.02, 7, 3, true, 'es', 'exclusive'],
  ['BH-1270', 2, 0, 'flat', 90, 3, 1, 1.12, 50, 4, true, 'es', 'open'],
  ['BH-1284', 0, 2, 'house', 150, 3, 2, 0.88, 2, 0, true, 'en', 'exclusive'],
  ['BH-1291', 3, 0, 'flat', 115, 3, 2, 1.06, 26, 7, true, 'es', 'open'],
  ['BH-1305', 1, 2, 'flat', 95, 3, 2, 1.17, 31, 3, true, 'en', 'open'],
  ['BH-1312', 4, 0, 'country', 340, 5, 3, 1.09, 18, 6, true, 'es', 'open'],
  ['BH-1326', 2, 1, 'flat', 58, 1, 1, 0.99, 0, 4, false, 'es', 'open'],
  ['BH-1334', 3, 1, 'flat', 82, 2, 1, 1.25, 61, 5, true, 'en', 'open'],
  ['BH-1347', 1, 1, 'house', 190, 4, 2, 1.07, 40, 2, true, 'es', 'exclusive'],
];

// The rest of the portfolio (up to PORTFOLIO_SIZE), generated with its own seed so the hand-written cases above
// keep their figures. None of them lands on a sweep day, so the daily run stays the one documented in the README.
const PORTFOLIO_SIZE = 120;
{
  let s2 = 990011;
  const r2n = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; };
  const AGENTS_BY_TOWN = [[0, 1], [2, 3], [4], [5, 7], [6]];
  const isSweepDay = d => d === 20 || (d > 20 && (d - 1) % 30 === 0);
  const usedAreas = new Set(SPEC.map(s => s[3] + s[4]));
  for (let k = 0; SPEC.length < PORTFOLIO_SIZE; k++) {
    const ti = Math.floor(r2n() * TOWNS.length), di = Math.floor(r2n() * TOWNS[ti].districts.length);
    const type = r2n() < 0.68 ? 'flat' : r2n() < 0.8 ? 'house' : 'country';
    let area = Math.round(type === 'flat' ? 50 + r2n() * 105 : type === 'house' ? 120 + r2n() * 220 : 180 + r2n() * 300);
    // No two generated homes of the same type with the same size: real portfolios rarely repeat a floor area exactly
    while (usedAreas.has(type + area)) area += 1 + (k % 3);
    usedAreas.add(type + area);
    // Bedrooms as Spanish flats usually have them: about one per 35 m² (a 114 m² flat has 3, not 4)
    const rooms = Math.min(BED_CAP[type], Math.max(1, Math.round(area / (type === 'flat' ? 35 : 48))));
    const baths = bathsFor(rooms, 0);
    // How owners price in real life: a few slightly below the market, more than a third in line, just over half above it
    const u = r2n();
    // (at most ~21 % above: beyond that a listing is a hand-written case, not the typical portfolio)
    const over = Math.round((u < 0.08 ? 0.93 + r2n() * 0.05 : u < 0.45 ? 0.98 + r2n() * 0.08 : 1.05 + r2n() * 0.16) * 100) / 100;
    let quiet = Math.floor(r2n() * 140); if (isSweepDay(quiet)) quiet++;
    const agents = AGENTS_BY_TOWN[ti];
    SPEC.push(['BH-' + (1400 + k * 7), ti, di, type, area, rooms, baths, over, quiet, agents[Math.floor(r2n() * agents.length)],
      r2n() > 0.08, r2n() < 0.55 ? 'es' : 'en', r2n() < 0.35 ? 'exclusive' : 'open']);
  }
}

// Hand-written cases that are not in good condition
const CONDITION_OF = { 'BH-1166': 'renovate', 'BH-1253': 'new', 'BH-1334': 'renovate' };
const properties = [], leads = [], positioning = [], weekly = [];
for (const [id, ti, di, type, area, rooms, baths, over, quietDays, ai, published, lang, mandate] of SPEC) {
  // A listing not yet on the portal is a recent one: its last contact (website, phone) is a few days old at most
  const daysNoLead = published ? quietDays : Math.min(quietDays, 2 + quietDays % 7);
  const t = TOWNS[ti], [district, factor] = t.districts[di];
  const [clat, clon] = districtCentre(t, di);
  const [lat, lon] = offset(clat, clon, SPREAD[type] * 0.8);
  const fair = BASE[type] * factor * Math.pow(area / ({ flat: 95, house: 240, country: 330 }[type]), -0.16);
  // Asking prices in the feed sit a few % above fair value (part of the market is overpriced): "over" is measured against that level
  // Not every home of a portfolio is "good": some are new, some need work, and they are priced for it (same grid as the engine)
  const cond = CONDITION_OF[id] || (+id.slice(3) < 1400 ? 'good' : ['good', 'good', 'good', 'good', 'good', 'renovate', 'renovate', 'new'][hashInt('cond' + id) % 8]);
  const price = askingPrice(fair * 1.04 * over * area * { new: 1.10, good: 1, renovate: 0.85 }[cond], id);
  const [agent, user, , team] = AGENTS[ai];
  const publishedDays = published ? Math.max(daysNoLead + 40 + Math.round(rnd() * 120), 60) : daysNoLead + 4 + Math.round(rnd() * 6);
  const p = {
    property_id: id, address: pick(STREETS[ti]) + ', ' + (2 + Math.floor(rnd() * 60)), town: t.town, district, neighbourhood: district,
    type, subtype: type === 'flat' ? 'apartment' : type === 'house' ? 'detached' : 'country house', condition: cond,
    area, rooms, baths, parking: rnd() < 0.5 ? 1 : 0, terrace: 1, garden: type === 'flat' ? 0 : 1, pool: type === 'flat' ? 0 : (rnd() < 0.5 ? 1 : 0), lift: type === 'flat' ? 1 : 0,
    asking_price: price, unit_price: r2(price / area), lat: +lat.toFixed(6), lon: +lon.toFixed(6),
    portal_ad_id: published ? String(90000000 + Math.floor(rnd() * 999999)) : null, portal_state: published ? 'active' : null,
    published_at: iso(T0 - publishedDays * DAY), operation: 'sale', mandate, lang,
    agent_name: agent, agent_email: MAIL(user), agent_phone: PHONE(ai), team, office: t.town, team_lead_email: MAIL(LEADS[team]),
  };
  // Leads: spread over the listing's life, the last one exactly daysNoLead days ago. Without a portal listing they can
  // only come from our website or other channels (phone, signage, referrals).
  const nLeads = published ? Math.round(2 + rnd() * 10) : 1 + Math.floor(rnd() * 3);
  const leadSources = published ? ['PORTAL_A', 'PORTAL_A', 'PORTAL_A', 'PORTAL_B', 'PORTAL_C', 'WEBSITE', 'OTHER'] : ['WEBSITE', 'WEBSITE', 'OTHER'];
  const mine = [];
  for (let k = 0; k < nLeads; k++) {
    const ago = k === 0 ? daysNoLead : daysNoLead + Math.round(rnd() * (publishedDays - daysNoLead));
    // The minute comes from a hash of the property and the lead (not from rnd(), so the rest of the dataset keeps its figures)
    const source = pick(leadSources), hour = iso(T0 - ago * DAY) + ' ' + String(9 + Math.floor(rnd() * 9)).padStart(2, '0') + ':';
    let minute = hashInt(id + '#' + k) % 60;
    while (mine.some(x => x.created_at === hour + String(minute).padStart(2, '0'))) minute = (minute + 7) % 60;   // never two identical leads
    const l = { property_id: id, source, created_at: hour + String(minute).padStart(2, '0') };
    leads.push(l); mine.push({ ...l, ms: T0 - ago * DAY });
  }
  // The agent's work follows the enquiries: some become viewings, each one gets a brochure (plus matching buyers from our database)
  p.viewings = Math.round(nLeads * (0.3 + rnd() * 0.4));
  p.exposes = Math.round(nLeads * (1 + rnd() * 2));
  if (published) {
    const agencies = mandate === 'exclusive' ? 1 : 1 + Math.floor(rnd() * 5);
    positioning.push({ property_id: id, rank: Math.floor(rnd() * agencies), package: pick(['regular', 'featured', 'top', 'top_plus']), agencies, file_date: iso(T0 - 3 * DAY) });
    const weeks = Math.floor(publishedDays / 7);
    // Views over time: overpriced listings fade after the first weeks, well-priced ones mostly hold steady, and a few pick
    // up again (a refreshed listing) only when enquiries came back too: a silent listing does not get a sudden rush of views
    const shape0 = rnd(), base = 40 + rnd() * 70;
    const fadeShare = over >= 1.08 ? 0.6 : over >= 1.02 ? 0.4 : 0.2;
    const shape = shape0 < fadeShare ? 0 : (shape0 < 0.85 || daysNoLead > 21) ? 0.7 : 0.9;
    for (let w = weeks; w >= 1; w--) {
      const ws = T0 - w * 7 * DAY - ((new Date(T0).getUTCDay() + 6) % 7) * DAY, age = weeks - w;
      const fade = shape < 0.55 ? Math.max(0.25, 1 - age / (weeks * 1.4)) : shape < 0.85 ? 0.8 + 0.1 * Math.sin(age) : Math.max(0.35, 1 - age / (weeks * 1.2)) + (w <= 5 ? 0.12 * (6 - w) : 0);
      // E-mail contacts on the portal are exactly the Portal A enquiries of that week
      const contacts = mine.filter(l => l.source === 'PORTAL_A' && l.ms >= ws && l.ms < ws + 7 * DAY).length;
      weekly.push({ property_id: id, week_start: iso(ws), views: Math.round(base * fade * (0.85 + rnd() * 0.3) / over) + 6 * contacts, favourites: Math.round(rnd() * 5 * fade), email_contacts: contacts });
    }
  }
  properties.push(p);
}

// ---------------- Closings: listing price vs deed price, per zone ----------------
const closings = [];
for (const t of TOWNS) for (const [district] of t.districts) {
  const n = 2 + Math.floor(rnd() * 14);
  for (let i = 0; i < n; i++) {
    // Prices of the district's own homes (type, size and price level); overpriced listings close further below their last asking price
    const factor = t.districts.find(d => d[0] === district)[1], type = pick(['flat', 'flat', 'flat', 'house', 'country']);
    const area = Math.round(AREA[type][0] + rnd() * (AREA[type][1] - AREA[type][0]));
    const fairUnit = BASE[type] * factor * Math.pow(area / ({ flat: 95, house: 240, country: 330 }[type]), -0.16);
    const over = rnd() < 0.3 ? rnd() * 0.12 : 0, lp = Math.round(fairUnit * area * (1.03 + over) * (1 + gauss() * 0.05) / 1000) * 1000;
    closings.push({ town: t.town, district, listing_price: lp, deed_price: Math.round(lp * (1 - 0.02 - over - rnd() * 0.05) / 1000) * 1000 });
  }
}

// ---------------- Pending requests in the request form ----------------
const requests = [
  { timestamp: '2026-12-05 10:42', status: 'Done', agent_email: MAIL('hugo.serrano'), office: 'Puerto Lirio', team: 'Coast', property_id: 'BH-1001', language: 'English', reason: 'Price review with the owner' },
  { timestamp: '2026-12-06 17:05', status: 'Pending', agent_email: MAIL('noa.ferrer'), office: 'Altamar', team: 'Hills', property_id: 'BH-1078', language: 'English', reason: 'Monthly owner meeting' },
  { timestamp: '2026-12-06 18:30', status: 'Pending', agent_email: MAIL('irene.campos'), office: 'Altamar', team: 'Hills', property_id: 'BH-1120', language: 'Español', reason: 'Exclusive mandate renewal' },
  { timestamp: '2026-12-07 08:12', status: 'Pending', agent_email: MAIL('diego.molina'), office: 'Vallesol', team: 'Inland', property_id: 'BH-1135', language: 'Español', reason: 'Owner asks for market data' },
  { timestamp: '2026-12-07 08:47', status: 'Pending', agent_email: MAIL('noa.ferrer'), office: 'Altamar', team: 'Hills', property_id: 'BH-1150', language: 'English', reason: 'New listing' },
  { timestamp: '2026-12-07 08:51', status: 'Pending', agent_email: MAIL('elena.soto'), office: 'Cala Serena', team: 'Coast', property_id: 'BH-1204', language: 'English', reason: 'Owner meeting on Friday' },
  { timestamp: '2026-12-07 08:55', status: 'Pending', agent_email: MAIL('pablo.ruiz'), office: 'Monteluz', team: 'Inland', property_id: 'BH-1249', language: 'Español', reason: 'Price review with the owner' },
  { timestamp: '2026-12-07 08:58', status: 'Pending', agent_email: MAIL('sara.gil'), office: 'Cala Serena', team: 'Coast', property_id: 'BH-1217', language: 'English', reason: 'Owner asks whether to raise the price' },
];

const data = { generated_for: TODAY, properties, leads, positioning, weekly, market, closings, requests };
const body = '/**\n * GENERATED by tools/generate-sample-data.mjs: do not edit by hand.\n * Fictitious dataset for the demo and the tests (every company, person, street and figure is invented).\n */\nvar SAMPLE_DATA = ' + JSON.stringify(data) + ';\n';
writeFileSync(join(ROOT, 'src', 'SampleData.gs'), body);
console.log(`SampleData.gs: ${properties.length} properties, ${market.length} market listings, ${leads.length} leads, ${weekly.length} weekly rows, ${closings.length} closings, ${requests.length} requests (${(body.length / 1024).toFixed(0)} KB)`);
