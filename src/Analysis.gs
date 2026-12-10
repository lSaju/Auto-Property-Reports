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
  m.leads = {
    total: leads.length, daysSinceLast: daysWithoutLead_(p, leads),
    bySource: Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a]; })
      .map(function (k) { return { key: k, n: bySource[k], pct: round_(100 * bySource[k] / leads.length, 0) }; })
  };

  // 4-5. Price and comparables
  var subject = toSubject_(p);
  var cands = marketToComparables_(candidatesFor_(p, idx.raw.market));
  var a = analyseProperty_(subject, cands);
  m.price = { published: false };
  if (!a.ok) m.price.reason = NO_ANALYSIS_REASONS[a.reason] || NO_ANALYSIS_REASONS.no_reference;
  else {
    var ref = a.reference, dev = subject.unitPrice / ref.m2Median - 1, t = priceTier_(dev);
    m.price = {
      published: a.confidence.publish,
      reason: a.confidence.publish ? null : (subject.area > ENGINE.AREA_LIMIT_PUBLISH ? LOW_CONFIDENCE_REASONS.large : LOW_CONFIDENCE_REASONS.low),
      reference: Math.round(ref.m2Median), p25: Math.round(ref.m2P25), p75: Math.round(ref.m2P75),
      referenceTotal: roundTo_(ref.total, 3), target: roundTo_(ref.m2P75 * subject.area, 4),
      deviation: round_(dev, 4), tier: t.index, tierKey: t.tier.key, color: t.tier.color,
      confidence: a.confidence.level, confidenceScore: a.confidence.score, nEffective: a.confidence.nEffective,
      elasticity: round_(ref.elasticity, 3), scaleM: a.scaleM
    };
    var rows = a.sample.filter(function (s) { return s.weight > 0; })
      .sort(function (x, y) { return y.weight - x.weight; }).slice(0, 120);
    var maxW = Math.max.apply(null, rows.map(function (r) { return r.weight; }));
    m.comparables = {
      stats: comparableStats_(a.sample),
      radiusM: Math.max.apply(null, rows.map(function (r) { return r.dist; })),
      rows: rows.map(function (r) {
        return { d: Math.round(r.dist), a: r.area, r: r.rooms, p: r.price, u: Math.round(r.unitPrice), j: Math.round(r.adjustedUnitPrice),
                 w: round_(r.weight / maxW, 3), s: r.active ? 1 : 0, l: r.url || '', dom: r.daysOnMarket };
      })
    };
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

  m.texts = {};
  getConfig_().LANGS.forEach(function (lang) { m.texts[lang] = sectionTexts_(m, lang); });
  return m;
}

/** The criteria that pick each paragraph. */
function sectionTexts_(m, lang) {
  var P = m.property, S = SECTION_TEXTS, n = function (x) { return fmtInt_(x, lang); }, out = {};
  out.intro = fill_(tr_(S.intro, lang), { type: capital_(tr_(TYPES[P.type], lang)), area: n(P.area), district: P.district, town: P.town,
    price: n(P.price), unit: n(P.unit), days: n(P.daysOnMarket), leads: n(m.leads.total) });

  var V = m.visibility, pkg = V.package ? tr_(PACKAGES[V.package], lang) : '';
  out.visibility = !V.published ? tr_(S.visibility.unpublished, lang)
    : fill_(tr_(V.agencies <= 1 ? S.visibility.exclusive : V.rank === 1 ? S.visibility.first : S.visibility.behind, lang),
            { agencies: V.agencies, rank: V.rank, package: pkg });

  var L = m.leads;
  out.leads = !L.total ? tr_(S.leads.none, lang)
    : fill_(tr_(S.leads.some, lang), { leads: L.total, top: L.bySource[0].pct, source: tr_(LEAD_SOURCES[L.bySource[0].key], lang), last: L.daysSinceLast });
  if (L.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY) out.leads += fill_(tr_(S.leads.silent, lang), { last: L.daysSinceLast });

  var Pr = m.price;
  if (Pr.published) {
    var t = PRICE_TIERS[Pr.tier - 1];
    out.priceLabel = tr_(t.label, lang);
    out.price = fill_(tr_(t.advice, lang), { pct: fmtPct_(100 * Pr.deviation, lang, 1), target: n(Pr.target) + ' €' });
  } else out.price = fill_(tr_(REPORT_UI[lang].notPublished, lang), { reason: tr_(Pr.reason, lang) });

  if (m.comparables) {
    var st = m.comparables.stats, r = m.comparables.radiusM;
    out.comparables = fill_(tr_(S.comparables, lang), { n: st.n, active: st.active, withdrawn: st.withdrawn, dup: st.duplicates,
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
  return out;
}

/** Criteria of the summary's recommendation, in order. */
function recommendation_(m, lang) {
  var R = RECOMMENDATIONS, Pr = m.price, n = function (x) { return fmtInt_(x, lang); };
  if (!Pr.published) return tr_(R.noPrice, lang);
  if (Pr.tier >= 7) return fill_(tr_(R.reviewPrice, lang), { target: n(Pr.target) + ' €' });
  if (Pr.tier >= 6) return fill_(tr_(R.watchPrice, lang), { target: n(Pr.target) + ' €' });
  if (m.visibility.published && m.visibility.agencies > 1 && m.visibility.rank > 1) return tr_(R.visibility, lang);
  if (m.leads.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY) return fill_(tr_(R.presentation, lang), { days: m.leads.daysSinceLast });
  return tr_(R.keep, lang);
}

function capital_(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
