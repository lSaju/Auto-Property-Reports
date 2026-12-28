/**
 * ANALYSIS: one property -> report model
 * ---------------------------------------------------------------------------
 * The model holds the figures once and the texts in every language, so the HTML report can switch
 * language without a new request and the e-mail reuses exactly the same numbers.
 */

var LOW_CONFIDENCE_REASONS = {
  large: { en: 'very large homes are priced by total budget, not per m²', es: 'las viviendas muy grandes se valoran por presupuesto total, no por m²' },
  low: { en: 'the comparable homes are too few, too far or too different', es: 'las viviendas comparables son pocas, están lejos o son muy distintas' }
};

/** Whole percentages that always add up to 100 (largest remainder), so the chart never shows 101 %. */
function roundedShares_(counts) {
  var tot = sum_(counts); if (!tot) return counts.map(function () { return 0; });
  var raw = counts.map(function (c) { return 100 * c / tot; }), out = raw.map(Math.floor);
  var left = 100 - sum_(out);
  raw.map(function (r, i) { return [r - out[i], i]; }).sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; })
    .slice(0, left).forEach(function (x) { out[x[1]]++; });
  return out;
}

/** Proactive sweep criterion: day 20 without enquiries, then days 31, 61, 91... */
function sweepDue_(days) {
  var c = getConfig_();
  if (!isNum_(days)) return false;
  return days === c.SWEEP_FIRST_DAY || (days > c.SWEEP_FIRST_DAY && (days - 1) % c.SWEEP_EVERY === 0);
}

/** Days since the last enquiry (or since publication when there is none). */
function daysWithoutLead_(p, leads) {
  var today = todayMs_();
  var last = Math.max.apply(null, [parseDate_(p.published_at)].concat((leads || []).map(function (l) { return parseDate_(l.created_at); }))
    .filter(isNum_));
  return isNum_(last) ? daysBetween_(Date.UTC(new Date(last).getUTCFullYear(), new Date(last).getUTCMonth(), new Date(last).getUTCDate()), today) : null;
}

function buildReportModel_(propertyId, idx, opts) {
  opts = opts || {};
  var c = getConfig_(), p = idx.properties[String(propertyId)];
  if (!p) return null;
  var today = todayMs_(), leads = idx.leads[p.property_id] || [];
  var published = !!p.portal_ad_id && p.portal_state === 'active';
  var m = {
    id: String(p.property_id), lang: opts.lang || parseLang_(p.lang), kind: opts.kind || 'manual',
    generatedOn: isoDate_(today), company: c.COMPANY_NAME, team: c.TEAM_NAME,
    property: {
      id: String(p.property_id), address: p.address, town: p.town, district: p.district, type: p.type,
      area: num_(p.area), rooms: num_(p.rooms), baths: num_(p.baths), price: num_(p.asking_price),
      unit: Math.round(num_(p.asking_price) / num_(p.area)), daysOnMarket: daysBetween_(parseDate_(p.published_at), today),
      agent: p.agent_name, agentEmail: p.agent_email, teamLeadEmail: p.team_lead_email, team: p.team, office: p.office,
      published: published
    }
  };

  // 2. Visibility on the main portal
  var pos = (idx.positioning[p.property_id] || [])[0];
  m.visibility = published && pos ? { published: true, rank: num_(pos.rank) + 1, agencies: num_(pos.agencies), package: pos.package }
                                  : { published: false };

  // 3. Enquiries by source
  var bySource = {};
  leads.forEach(function (l) { bySource[l.source] = (bySource[l.source] || 0) + 1; });
  var srcKeys = Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a] || (a < b ? -1 : 1); });
  var pcts = roundedShares_(srcKeys.map(function (k) { return bySource[k]; }));
  m.leads = {
    total: leads.length, daysSinceLast: daysWithoutLead_(p, leads),
    bySource: srcKeys.map(function (k, i) { return { key: k, n: bySource[k], pct: pcts[i] }; })
  };

  // 4-5. Price and comparables
  var subject = toSubject_(p);
  var cands = marketToComparables_(candidatesFor_(p, idx.raw.market));
  // Without an asking price there is nothing to compare: never publish a verdict on NaN or 0
  var a = subject.price > 0 && subject.area > 0 ? analyseProperty_(subject, cands) : { ok: false, reason: 'no_price' };
  m.price = { published: false };
  if (!a.ok) m.price.reason = NO_ANALYSIS_REASONS[a.reason] || NO_ANALYSIS_REASONS.no_reference;
  else {
    var ref = a.reference, dev = subject.unitPrice / ref.m2Median - 1, t = priceTier_(dev);
    m.price = {
      published: a.confidence.publish,
      reason: a.confidence.publish ? null : (subject.area > ENGINE.AREA_LIMIT_PUBLISH ? LOW_CONFIDENCE_REASONS.large : LOW_CONFIDENCE_REASONS.low),
      reference: Math.round(ref.m2Median), p25: Math.round(ref.m2P25), p75: Math.round(ref.m2P75),
      referenceTotal: roundTo_(ref.total, 3), target: priceTarget_(subject.price, Math.min(ref.m2P75, ref.m2Median * (1 + ENGINE_OWNER.TARGET_MAX_DEV)) * subject.area, ref.m2Median * subject.area),
      // Unrounded figures: the page recomputes the deviation exactly as here, so report, simulator and e-mail agree
      referenceExact: round_(ref.m2Median, 2), unitExact: round_(subject.unitPrice, 2),
      deviation: round_(dev, 4), tier: t.index, tierKey: t.tier.key, color: t.tier.color,
      confidence: a.confidence.level, confidenceScore: a.confidence.score, nEffective: a.confidence.nEffective,
      elasticity: round_(ref.elasticity, 3), scaleM: a.scaleM
    };
    var rows = a.sample.filter(function (s) { return s.weight > 0; })
      .sort(function (x, y) { return y.weight - x.weight; }).slice(0, 120);
    var maxW = Math.max.apply(null, rows.map(function (r) { return r.weight; }));
    var kmLat = 111320, kmLon = 111320 * Math.cos(subject.lat * Math.PI / 180);
    m.comparables = {
      stats: comparableStats_(a.sample),
      radiusM: Math.max.apply(null, rows.map(function (r) { return r.dist; })),
      rows: rows.map(function (r) {
        // Position relative to the property, in metres east (x) and north (y), rounded to 10 m: enough for the map
        var hasXY = isNum_(r.lat) && isNum_(r.lon) && isNum_(subject.lat) && isNum_(subject.lon);
        return { d: Math.round(r.dist), a: r.area, r: r.rooms, p: r.price, u: Math.round(r.unitPrice), j: Math.round(r.adjustedUnitPrice),
                 w: round_(r.weight / maxW, 3), s: r.active ? 1 : 0, l: r.url || '', dom: isNum_(r.daysOnMarket) ? r.daysOnMarket : null,
                 x: hasXY ? roundTo_((r.lon - subject.lon) * kmLon, 1) : null, y: hasXY ? roundTo_((r.lat - subject.lat) * kmLat, 1) : null };
      })
    };
    m.absorption = absorption_(subject, a);
  }

  // 6. Withdrawn homes and closings in the district
  var cl = idx.raw.closings.filter(function (x) { return x.town === p.town && x.district === p.district; });
  m.closings = { n: cl.length,
    margin: cl.length >= 3 ? round_(100 * median_(cl.map(function (x) { return 1 - x.deed_price / x.listing_price; })), 1) : null };

  // 7. Portal activity, last 26 weeks
  var weeks = (idx.weekly[p.property_id] || []).slice().sort(function (x, y) { return x.week_start < y.week_start ? -1 : 1; }).slice(-26);
  var last4 = weeks.slice(-4), prev4 = weeks.slice(-8, -4);
  var v = function (arr, f) { return sum_(arr.map(function (w) { return num_(w[f]) || 0; })); };
  m.portal = { weeks: weeks.map(function (w) { return { w: w.week_start, v: w.views, f: w.favourites, c: w.email_contacts }; }),
               views4: v(last4, 'views'), contacts4: v(last4, 'email_contacts'),
               trend: prev4.length && v(prev4, 'views') > 0 ? round_(100 * (v(last4, 'views') / v(prev4, 'views') - 1), 0) : null };

  // 8. Agent activity
  m.agent = { viewings: num_(p.viewings) || 0, exposes: num_(p.exposes) || 0, leads: leads.length };

  // Settings the page needs to agree with the server
  m.settings = { silentDay: c.SWEEP_FIRST_DAY, searchSteps: c.SEARCH_PRICE_STEPS, reviewDays: c.NEXT_REVIEW_DAYS,
                 absorptionAbove: ENGINE_OWNER.ABOVE_MARKET, targetMaxDev: ENGINE_OWNER.TARGET_MAX_DEV };
  m.nextReview = isoDate_(today + c.NEXT_REVIEW_DAYS * DAY_MS);
  m.strengths = strengths_(m);
  m.plan = actionPlan_(m);

  m.texts = {};
  getConfig_().LANGS.forEach(function (lang) { m.texts[lang] = sectionTexts_(m, lang); });
  return m;
}

/**
 * Price to propose when the asking price is above the market: the upper market price (top of the
 * market range, but never more than TARGET_MAX_DEV over the market price, so the proposal is at worst
 * "slightly above"), rounded DOWN to 5,000 €; if that is not clearly below the asking price (wide range), the market price.
 * Never a figure equal to or above the asking price: the report must not suggest raising it.
 */
function priceTarget_(price, p75Total, medianTotal) {
  var down = function (x) { return Math.floor(x / 5000) * 5000; };
  var t = down(p75Total);
  if (!(t <= price - 5000)) t = down(medianTotal);
  return t <= price - 5000 ? t : null;
}

/** Thresholds of the owner-facing evidence. */
var ENGINE_OWNER = {
  IN_LINE: 0.05,          // a comparable asking up to +5 % over the market price counts as "priced in line"
  ABOVE_MARKET: 0.10,     // more than +10 % counts as "priced above the market"
  MIN_SOLD: 4,            // fewer withdrawn homes in a group than this: the evidence is not shown
  TARGET_MAX_DEV: 0.065   // the proposed price is at most this much over the market price (inside "slightly above")
};

/**
 * How long similar homes in the area took to sell depending on how they were priced, and how many of
 * the overpriced ones are still for sale. Uses every candidate of the area (not only the closest
 * comparables) so the groups are large enough. Withdrawn homes stand for sold ones, as in the rest
 * of the report. Returns null when either group is too small to say anything honest.
 */
function absorption_(subject, a) {
  var ref = a.reference.m2Median, inLine = [], above = [];
  a.sample.forEach(function (c) {
    if (c.id === subject.id || (subject.portalAdId && c.portalAdId === subject.portalAdId)) return;
    if (!isNum_(c.adjustedUnitPrice) || !isNum_(c.daysOnMarket) || c.daysOnMarket <= 0) return;
    var dev = c.adjustedUnitPrice / ref - 1;
    if (dev <= ENGINE_OWNER.IN_LINE) inLine.push(c); else if (dev > ENGINE_OWNER.ABOVE_MARKET) above.push(c);
  });
  function group(g) {
    var sold = g.filter(function (c) { return !c.active; });
    return { n: g.length, sold: sold.length, medianDays: sold.length ? Math.round(median_(sold.map(function (c) { return c.daysOnMarket; }))) : null,
             stillForSale: g.length - sold.length, stillPct: g.length ? Math.round(100 * (g.length - sold.length) / g.length) : null };
  }
  var r = { inLine: group(inLine), above: group(above) };
  if (r.inLine.sold < ENGINE_OWNER.MIN_SOLD || r.above.sold < ENGINE_OWNER.MIN_SOLD) return null;
  // No clear penalty in this area (less than 15 % longer): say nothing rather than overstate it
  if (r.above.medianDays < r.inLine.medianDays * 1.15) return null;
  r.stillGap = r.above.stillPct - r.inLine.stillPct >= 8;   // only then is "still for sale" worth saying
  return r;
}

/** What is going well, to open the conversation on a positive, factual note. Keys of OWNER_TEXTS.strengths. */
function strengths_(m) {
  var out = [], V = m.visibility, Pr = m.price, L = m.leads;
  if (V.published && V.agencies <= 1) out.push('exclusive');
  else if (V.published && V.rank === 1) out.push('firstPosition');
  if (Pr.published && Pr.tier <= 4) out.push('priceCompetitive');
  if (L.total && L.daysSinceLast !== null && L.daysSinceLast < 14) out.push('recentInterest');
  if (m.portal.trend !== null && m.portal.trend >= 10) out.push('viewsUp');
  if (m.agent.viewings >= 3) out.push('viewings');
  if (m.agent.exposes >= 20) out.push('brochures');
  return out.slice(0, 3);
}

/** Next steps, most important first. Keys of OWNER_TEXTS.plan; "who" says whether it is the owner's decision or our work. */
function actionPlan_(m) {
  var out = [], Pr = m.price, V = m.visibility, L = m.leads, silent = L.daysSinceLast !== null && L.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY;
  if (!Pr.published) out.push({ k: 'valuation', who: 'agency' });
  else if (Pr.tier >= 6) out.push({ k: 'priceReview', who: 'owner' });
  else if (Pr.tier === 5) out.push({ k: 'priceWatch', who: 'owner' });
  else if (Pr.tier <= 2) out.push({ k: 'priceConfirm', who: 'owner' });
  if (!V.published) out.push({ k: 'publish', who: 'agency' });
  else if (V.agencies > 1 && V.rank > 1) out.push({ k: 'visibility', who: 'agency' });
  if (silent || (m.portal.trend !== null && m.portal.trend <= -10)) out.push({ k: 'presentation', who: 'agency' });
  if (L.total) out.push({ k: 'followUp', who: 'agency' });
  out.push({ k: 'review', who: 'both' });
  return out;
}

/** The criteria that pick each paragraph. */
function sectionTexts_(m, lang) {
  var P = m.property, S = SECTION_TEXTS, n = function (x) { return fmtInt_(x, lang); }, out = {};
  out.intro = fill_(tr_(S.intro, lang), { type: capital_(tr_(TYPES[P.type], lang)), area: n(P.area), district: P.district, town: P.town,
    price: n(P.price), unit: n(P.unit), days: n(P.daysOnMarket), leads: leadsText_(m.leads.total, lang) });

  var V = m.visibility, pkg = V.package ? tr_(PACKAGES[V.package], lang) : '';
  out.visibility = !V.published ? tr_(S.visibility.unpublished, lang)
    : fill_(tr_(V.agencies <= 1 ? S.visibility.exclusive : V.rank === 1 ? S.visibility.first : S.visibility.behind, lang),
            { agencies: V.agencies, rank: V.rank, package: pkg });

  var L = m.leads;
  out.leads = !L.total ? tr_(S.leads.none, lang)
    : fill_(tr_(S.leads.some, lang), { leads: leadsText_(L.total, lang), top: L.bySource[0].pct, source: tr_(LEAD_SOURCES[L.bySource[0].key] || LEAD_SOURCES.OTHER, lang), ago: agoText_(L.daysSinceLast, lang) });
  if (L.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY) out.leads += fill_(tr_(S.leads.silent, lang), { last: L.daysSinceLast });

  var Pr = m.price;
  if (Pr.published) {
    var t = PRICE_TIERS[Pr.tier - 1];
    out.priceLabel = tr_(t.label, lang);
    out.price = fill_(tr_(t.advice, lang), { pct: fmtPct_(100 * Pr.deviation, lang, 1), target: targetText_(Pr, lang) });
  } else out.price = fill_(tr_(REPORT_UI[lang].notPublished, lang), { reason: tr_(Pr.reason, lang) });

  if (m.comparables) {
    var st = m.comparables.stats, r = m.comparables.radiusM;
    out.comparables = fill_(tr_(Pr.published ? S.comparables : S.comparablesWithheld, lang), { n: st.n, active: st.active, withdrawn: st.withdrawn, dup: st.duplicates,
      radius: r >= 1000 ? fmtPct_(r / 1000, lang, 1) + ' km' : n(r) + ' m' });
    out.withdrawn = fill_(m.closings.margin !== null ? tr_(S.withdrawn, lang) : tr_(S.withdrawn.noClosings, lang),
      { days: st.medianDays, district: P.district, margin: fmtPct_(m.closings.margin || 0, lang, 1), closings: m.closings.n });
  }
  out.portal = !P.published || !m.portal.weeks.length ? tr_(S.portal.unpublished, lang)
    : fill_(tr_(S.portal.trend, lang), { views: n(m.portal.views4), contacts: m.portal.contacts4,
        trend: m.portal.trend === null || Math.abs(m.portal.trend) < 3 ? tr_(S.portal.same, lang)
          : fill_(tr_(m.portal.trend > 0 ? S.portal.more : S.portal.fewer, lang), { p: Math.abs(m.portal.trend) }) });
  out.recommendation = recommendation_(m, lang);
  out.agent = fill_(tr_(S.agent, lang), { agent: P.agent, viewings: m.agent.viewings, exposes: m.agent.exposes, leads: m.agent.leads });

  var O = OWNER_TEXTS;
  var sv = { d: m.leads.daysSinceLast, p: m.portal.trend, n: 0 };
  out.strengths = m.strengths.map(function (k) {
    if (k === 'viewings') sv.n = m.agent.viewings; else if (k === 'brochures') sv.n = m.agent.exposes;
    return fill_(tr_(O.strengths[k], lang), sv);
  });
  var target = Pr.published ? targetText_(Pr, lang) : '';
  out.plan = m.plan.map(function (s) {
    return fill_(tr_(O.plan[s.k], lang), { target: target, n: m.leads.total, date: longDate_(m.nextReview, lang) });
  });
  if (m.absorption) {
    var ab = m.absorption, av = { inDays: ab.inLine.medianDays, abDays: ab.above.medianDays, still: ab.above.stillPct, inStill: ab.inLine.stillPct };
    out.absorption = fill_(tr_(O.absorption, lang), av) + (ab.stillGap ? fill_(tr_(O.absorptionStill, lang), av) : '');
  }
  return out;
}

var MONTH_NAMES_ = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
};

/** '2026-12-21' -> '21 December 2026' / '21 de diciembre de 2026' (same format as the report's script). */
function longDate_(iso, lang) {
  var p = String(iso).split('-'), names = MONTH_NAMES_[lang] || MONTH_NAMES_.en, m = names[+p[1] - 1];
  return lang === 'es' ? (+p[2]) + ' de ' + m + ' de ' + p[0] : (+p[2]) + ' ' + m + ' ' + p[0];
}

/** Criteria of the summary's recommendation, in order. */
function recommendation_(m, lang) {
  var R = RECOMMENDATIONS, Pr = m.price, n = function (x) { return fmtInt_(x, lang); };
  if (!Pr.published) return tr_(R.noPrice, lang);
  if (Pr.tier >= 7) return fill_(tr_(R.reviewPrice, lang), { target: targetText_(Pr, lang) });
  if (Pr.tier >= 6) return fill_(tr_(R.watchPrice, lang), { target: targetText_(Pr, lang) });
  if (m.visibility.published && m.visibility.agencies > 1 && m.visibility.rank > 1) return tr_(R.visibility, lang);
  if (m.leads.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY) return fill_(tr_(R.presentation, lang), { days: m.leads.daysSinceLast });
  return tr_(R.keep, lang);
}

/** The proposed price as text, or "the market range" when there is no figure clearly below the asking price. */
function targetText_(Pr, lang) {
  return Pr.target ? fmtInt_(Pr.target, lang) + ' €' : tr_({ en: 'the market range', es: 'el rango de mercado' }, lang);
}

/** "1 enquiry" / "3 enquiries" and "today" / "yesterday" / "5 days ago", in the report's language. */
function leadsText_(k, lang) { var U = REPORT_UI[lang] || REPORT_UI.en; return k === 1 ? U.kpEnquiry : fill_(U.kpEnquiries, { n: fmtInt_(k, lang) }); }
function agoText_(d, lang) { var U = REPORT_UI[lang] || REPORT_UI.en; return d === 0 ? U.agoToday : d === 1 ? U.agoYesterday : fill_(U.agoDays, { d: d }); }

function capital_(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
