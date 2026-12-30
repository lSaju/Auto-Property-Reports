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

/**
 * Shares that add up to 100 and keep equal counts equal: whole percentages when plain rounding already adds up
 * (1 of 3 is 33 %, never 34 %, and 3 × 33 is accepted as the only honest whole split), otherwise one decimal
 * (2, 1, 0.5, 0.5 of 4 -> 50, 25, 12.5, 12.5).
 */
function roundedShares_(counts) {
  var tot = sum_(counts); if (!tot) return counts.map(function () { return 0; });
  var whole = counts.map(function (c) { return Math.round(100 * c / tot); }), s = sum_(whole);
  var allEqual = counts.every(function (c) { return c === counts[0]; });
  if (s === 100 || allEqual) return whole;
  var one = counts.map(function (c) { return Math.round(1000 * c / tot) / 10; });
  return Math.abs(sum_(one) - 100) < 0.05 ? one : whole;
}

/** 12 -> '12', 12.5 -> '12.5' / '12,5'. */
function fmtShare_(x, lang) { return x === Math.round(x) ? String(x) : fmtPct_(x, lang, 1); }

/** Where the proposed price lands: 'inLine' (at the market price), 'upper' (from above the range into its upper part) or 'closer'. */
function targetWhere_(Pr, area) {
  if (!Pr.target) return 'closer';
  var tu = Pr.target / area;
  if (tu <= Pr.referenceExact * 1.02) return 'inLine';
  return Pr.unitExact > Pr.p75 ? 'upper' : 'closer';
}

/** English typography: 12% and €310,000 / €3,250/m² (Spanish keeps 12 % and 310.000 €). */
function enTypo_(s) {
  return String(s).replace(/(\d) %/g, '$1%').replace(/(\d[\d,.]*)( and | to |–)(\d[\d,.]*) €/g, '€$1$2$3 €').replace(/([−-]?)(\d[\d,.]*) €\/m²/g, '$1€$2/m²').replace(/([−-]?)(\d[\d,.]*) €/g, '$1€$2');
}
function typoTexts_(o) {
  if (typeof o === 'string') return enTypo_(o);
  if (Array.isArray(o)) return o.map(typoTexts_);
  if (o && typeof o === 'object') { var r = {}; Object.keys(o).forEach(function (k) { r[k] = typoTexts_(o[k]); }); return r; }
  return o;
}

/** Signed percentage for texts: +3.4 / −2.0; a deviation that rounds to 0.0 has no sign. */
function signOf_(dev) { return Math.abs(100 * dev) < 0.05 ? '' : dev >= 0 ? '+' : '−'; }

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
      unit: Math.round(num_(p.asking_price) / num_(p.area)), daysOnMarket: daysBetween_(parseDate_(p.published_at), today), mandate: p.mandate || "",
      agent: p.agent_name, agentEmail: p.agent_email, agentPhone: p.agent_phone || '', teamLeadEmail: p.team_lead_email, team: p.team, office: p.office,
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
  // Very large homes are priced by total budget: that is the honest reason, whatever else went wrong.
  // One reason per report: every text that explains the missing analysis (summary, section 4, recommendation, next step, FAQ, e-mail) uses it.
  var large = subject.area > ENGINE.AREA_LIMIT_PUBLISH && subject.price > 0;
  m.price = { published: false };
  if (!a.ok) { m.price.reasonKey = large ? 'large' : NO_ANALYSIS_REASONS[a.reason] ? a.reason : 'no_reference'; m.price.reason = large ? LOW_CONFIDENCE_REASONS.large : NO_ANALYSIS_REASONS[m.price.reasonKey]; }
  else if (!a.confidence.publish) {
    // Withheld: no figure that the analysis does not stand behind leaves the server (no market price, range, deviation or target)
    m.price = { published: false, reasonKey: large ? 'large' : 'low', reason: large ? LOW_CONFIDENCE_REASONS.large : LOW_CONFIDENCE_REASONS.low, confidence: a.confidence.level };
  } else {
    var ref = a.reference, refExact = round_(ref.m2Median, 2), unitExact = round_(subject.unitPrice, 2);
    // The tier follows the deviation as shown (rounded), so a "+2.0 %" is never labelled "in line"
    var dev = round_(unitExact / refExact - 1, 4), t = priceTier_(round_(dev, 3));
    m.price = {
      published: true, reason: null,
      reference: Math.round(refExact), p25: Math.round(ref.m2P25), p75: Math.round(ref.m2P75),
      referenceTotal: roundTo_(ref.total, 3), // A price is proposed only from "above market" on: below that the advice is to keep it
      target: t.index >= 6 ? priceTarget_(subject.price, Math.min(ref.m2P75, ref.m2Median * (1 + ENGINE_OWNER.TARGET_MAX_DEV)) * subject.area, ref.m2Median * subject.area, c.SEARCH_PRICE_STEPS,
        m.leads.daysSinceLast !== null && m.leads.daysSinceLast >= c.LONG_SILENCE_DAYS) : null,
      // Unrounded figures: the page recomputes the deviation exactly as here, so report, simulator and e-mail agree
      referenceExact: refExact, unitExact: unitExact,
      deviation: dev, tier: t.index, tierKey: t.tier.key, color: t.tier.color,
      confidence: a.confidence.level
    };
    m.price.where = targetWhere_(m.price, subject.area);
    // Overpriced against the market price but still inside the market range: the texts say so instead of implying the opposite
    m.price.insideRange = t.index >= 6 && unitExact <= ref.m2P75;
  }
  if (a.ok) {
    // Price withheld: the rows are sorted by distance, not by weight (the weight order would hint at the withheld price)
    var rows = a.sample.filter(function (s) { return s.weight > 0; })
      .sort(m.price.published ? function (x, y) { return y.weight - x.weight; } : function (x, y) { return x.dist - y.dist; }).slice(0, 120);
    var maxW = Math.max.apply(null, rows.map(function (r) { return r.weight; }));
    var kmLat = 111320, kmLon = 111320 * Math.cos(subject.lat * Math.PI / 180);
    m.comparables = {
      stats: comparableStats_(a.sample),
      rows: rows.map(function (r) {
        // Position relative to the property, in metres east (x) and north (y), and distance: to 10 m for homes for sale
        // (public listings), to 100 m for withdrawn ones (no longer advertised: an approximate position is enough)
        var hasXY = isNum_(r.lat) && isNum_(r.lon) && isNum_(subject.lat) && isNum_(subject.lon), g = r.active ? 1 : 2;
        var row = { d: Math.max(roundTo_(r.dist, g), r.active ? 10 : 100), a: r.area, r: r.rooms, p: r.price, u: Math.round(r.unitPrice),
                 // Adjusted €/m² to one decimal: the page sorts ties exactly as the server does, so its recalculation matches
                 j: round_(r.adjustedUnitPrice, 1), w: round_(r.weight / maxW, 3), s: r.active ? 1 : 0, l: r.url || '', dom: isNum_(r.daysOnMarket) ? r.daysOnMarket : null, c: /^(new|good|renovate)$/.test(String(r.condition).toLowerCase()) ? String(r.condition).toLowerCase() : '',
                 x: hasXY ? roundTo_((r.lon - subject.lon) * kmLon, g) : null, y: hasXY ? roundTo_((r.lat - subject.lat) * kmLat, g) : null };
        // Price withheld: no adjusted price or weight, or the withheld market price could be rebuilt from the page
        if (!m.price.published) { row.j = null; row.w = null; }
        return row;
      })
    };
    // "Within X m": rounded UP to 100 m from the distances the table shows, so no home in the table is farther than the text says
    m.comparables.radiusM = Math.ceil(Math.max.apply(null, m.comparables.rows.map(function (r) { return r.d; })) / 100) * 100;
    if (m.price.published) m.absorption = absorption_(subject, a);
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

  m.portal.contactWeeks = weeks.length;

  // 8. Agent activity
  m.agent = { viewings: num_(p.viewings) || 0, exposes: num_(p.exposes) || 0, leads: leads.length };

  // Settings the page needs to agree with the server
  m.settings = { silentDay: c.SWEEP_FIRST_DAY, searchSteps: c.SEARCH_PRICE_STEPS, reviewDays: c.NEXT_REVIEW_DAYS,
                 absorptionAbove: ENGINE_OWNER.ABOVE_MARKET, targetMaxDev: ENGINE_OWNER.TARGET_MAX_DEV,
                 minComparables: ENGINE.MIN_COMPARABLES, minCut: ENGINE_OWNER.MIN_CUT, longSilence: c.LONG_SILENCE_DAYS };
  m.nextReview = isoDate_(nextWorkingDay_(today + c.NEXT_REVIEW_DAYS * DAY_MS, c.HOLIDAYS));
  m.strengths = strengths_(m);
  m.plan = actionPlan_(m);

  m.texts = {};
  getConfig_().LANGS.forEach(function (lang) { var t = sectionTexts_(m, lang); m.texts[lang] = lang === 'en' ? typoTexts_(t) : t; });
  return m;
}

/**
 * Price to propose when the asking price is above the market: the upper market price (top of the
 * market range, but never more than TARGET_MAX_DEV over the market price, so the proposal is at worst
 * "slightly above"), rounded DOWN to 5,000 €; if that is not clearly below the asking price (wide range), the market price
 * (to the nearest 5,000 €, as everywhere else in the report). After LONG_SILENCE_DAYS without an enquiry a small step from an
 * upper price is not credible: the market price itself is proposed (atMarket).
 * Never a figure equal to or above the asking price: the report must not suggest raising it.
 */
function priceTarget_(price, p75Total, medianTotal, steps, atMarket) {
  var down = function (x) { return Math.floor(x / 5000) * 5000; }, marketP = round5k_(medianTotal);
  // A proposal worth a conversation: at least MIN_CUT below the asking price (a 1 % "review" is not a review)
  var ok = function (t) { return t <= price - 5000 && (price - t) / price >= ENGINE_OWNER.MIN_CUT; };
  var t = atMarket ? marketP : Math.max(down(p75Total), marketP);
  // Upper price too close to the asking price: the smallest cut worth proposing, as long as it stays at or above the market price
  if (!ok(t)) { var minCut = down(price * (1 - ENGINE_OWNER.MIN_CUT)); t = minCut >= marketP && minCut < t ? minCut : marketP; }
  if (!ok(t)) return null;
  return snapToSearch_(t, medianTotal, steps);
}

/** Market price of the whole home as every text and table shows it: to the nearest 5,000 €. */
function round5k_(x) { return Math.round(x / 5000) * 5000; }

/** The day itself, or the next one that is not a weekend or a holiday (HOLIDAYS: 'MM-DD' every year or 'YYYY-MM-DD'). */
function nextWorkingDay_(ms, holidays) {
  for (var i = 0; i < 30; i++, ms += DAY_MS) {
    var iso = isoDate_(ms), wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6 && (holidays || []).indexOf(iso) < 0 && (holidays || []).indexOf(iso.slice(5)) < 0) return ms;
  }
  return ms;
}

/**
 * A proposal just above a usual "up to" search filter (405,000 € when buyers filter by "up to 400,000 €") gains no buyer
 * searches: it moves down to that filter when the step is small (at most 2 %) and stays close to the market price.
 * The report's script applies the same rule (targetValue).
 */
function snapToSearch_(t, medianTotal, steps) {
  var sb = steps ? searchBands_(t, steps) : null;
  if (sb && sb.below && t > sb.below && (t - sb.below) / t <= 0.02 && sb.below >= medianTotal * 0.98) return sb.below;
  return t;
}

/** Thresholds of the owner-facing evidence. */
var ENGINE_OWNER = {
  IN_LINE: 0.05,          // a comparable asking up to +5 % over the market price counts as "priced in line"
  ABOVE_MARKET: 0.10,     // more than +10 % counts as "priced above the market"
  MIN_SOLD: 8,            // fewer withdrawn homes in a group than this: the evidence is not shown
  TARGET_MAX_DEV: 0.065,  // the proposed price is at most this much over the market price (inside "slightly above")
  MIN_CUT: 0.03           // a proposed price is at least 3 % below the asking price (report and e-mail alike)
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
    // "Priced in line" is within ±5 % of the market price: homes well below it sell faster for another reason and are left out
    if (Math.abs(dev) <= ENGINE_OWNER.IN_LINE) inLine.push(c); else if (dev > ENGINE_OWNER.ABOVE_MARKET) above.push(c);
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
  // Only in line or slightly below: further below, the report asks to confirm the price is intentional, so it is not "a strength"
  if (Pr.published && Pr.tier >= 3 && Pr.tier <= 4) out.push('priceCompetitive');
  if (recentLead_(m)) out.push('recentInterest');
  if (m.portal.trend !== null && m.portal.trend >= 10 && !(L.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY)) out.push('viewsUp');
  if (m.agent.viewings >= 3) out.push('viewings');
  if (m.agent.exposes >= 20) out.push('brochures');
  return out.slice(0, 3);
}

/** Next steps, most important first. Keys of OWNER_TEXTS.plan; "who" says whether it is the owner's decision or our work. */
function actionPlan_(m) {
  var out = [], Pr = m.price, V = m.visibility, L = m.leads, silent = isSilent_(m);
  if (!Pr.published) out.push({ k: 'valuation', who: 'agency' });
  else if (Pr.tier >= 6) out.push({ k: silent ? 'priceAdjust' : Pr.tier >= 7 ? 'priceReview' : 'priceWatch', who: 'owner' });
  else if (Pr.tier === 5) out.push({ k: holdKey_(m), who: 'owner' });
  else if (Pr.tier <= 2) out.push({ k: weakInterest_(m) ? 'priceConfirmQuiet' : 'priceConfirm', who: 'owner' });
  var behind = V.published && V.agencies > 1 && V.rank > 1;
  if (!V.published) out.push({ k: 'publish', who: 'agency' });
  else if (behind) out.push({ k: 'visibility', who: 'agency' });
  // A new presentation when the listing has gone quiet, when its views fall clearly with no recent enquiry, or when a price
  // below the market still brings little interest
  if (V.published && (silent || fading_(m) || (Pr.published && Pr.tier <= 2 && weakInterest_(m)))) {
    // Never "a more visible listing" for a premium one, nor a second visibility step when the one above already covers it
    var premium = V.package === 'top' || V.package === 'top_plus';
    out.push({ k: premium ? 'presentationTop' : V.package === 'regular' && !behind ? 'presentation' : 'presentationOnly', who: 'agency' });
  }
  if (L.total) out.push({ k: 'followUp', who: 'agency' });
  out.push({ k: 'review', who: 'both' });
  return out;
}

function isSilent_(m) { return m.leads.daysSinceLast !== null && m.leads.daysSinceLast >= getConfig_().SWEEP_FIRST_DAY; }

/** An enquiry in the last two weeks: the report calls it "recent interest". */
function recentLead_(m) { return m.leads.total > 0 && m.leads.daysSinceLast !== null && m.leads.daysSinceLast < 14; }

/** Views fall clearly (15 % or more in four weeks) and there is no recent enquiry. */
function fading_(m) { return m.visibility.published && m.portal.trend !== null && m.portal.trend <= -15 && !recentLead_(m); }

/**
 * Little interest: no enquiry for SWEEP_FIRST_DAY days, or after two months on sale at most one enquiry a month and none
 * recent (a report cannot say "recent interest" and "low interest" at once). The page has the same rule.
 */
function weakInterest_(m) {
  var d = m.property.daysOnMarket;
  return isSilent_(m) || (isNum_(d) && d >= 60 && m.leads.total * 30 / d <= 1 && !recentLead_(m));
}

/** Sole agency or first listing: the listing's visibility is not the problem. */
function visibilityOk_(m) { var V = m.visibility; return !!(V.published && (V.agencies <= 1 || V.rank === 1)); }

/** Slightly above the market, but by more than the usual closing discount of the district: "within the negotiation margin" would not be true. */
function wideOfMargin_(m) {
  return !!(m.price.published && m.price.tier === 5 && m.closings && m.closings.margin !== null && 100 * m.price.deviation > m.closings.margin);
}

/** Slightly above with no recent sales to know the district's negotiation margin: the texts do not claim one. */
function noMargin_(m) { return !!(m.price.published && m.price.tier === 5 && !(m.closings && m.closings.margin !== null)); }

/** Which "keep the price" step fits a home slightly above the market. */
function holdKey_(m) { return isSilent_(m) ? 'priceHoldSilent' : wideOfMargin_(m) ? 'priceHoldWide' : noMargin_(m) ? 'priceHoldNoMargin' : 'priceHold'; }

/** "8 currently for sale and 3 withdrawn recently", without "and 0 withdrawn". */
function splitText_(active, withdrawn, lang) {
  var S = SECTION_TEXTS.split;
  return fill_(tr_(!withdrawn ? S.allActive : !active ? S.allWithdrawn : S.both, lang), { active: active, withdrawn: withdrawn });
}

/** "Portal A (main portal)" stays as it is; "Our website" / "Other channels" start in lower case inside a sentence. */
function sourceInText_(key, lang) {
  var s = tr_(LEAD_SOURCES[key] || LEAD_SOURCES.OTHER, lang);
  return /^Portal/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
}

/** The criteria that pick each paragraph. */
function sectionTexts_(m, lang) {
  var P = m.property, S = SECTION_TEXTS, n = function (x) { return fmtInt_(x, lang); }, out = {};
  var typ = tr_(TYPES[P.type], lang);
  out.intro = fill_(tr_(P.published ? S.intro : S.introUnpublished, lang), { type: lang === 'en' ? typ : capital_(typ), area: n(P.area), district: P.district, town: P.town,
    price: n(P.price), unit: n(P.unit), days: n(P.daysOnMarket), leads: leadsText_(m.leads.total, lang) });
  if (lang === 'en' && /^8/.test(String(P.area))) out.intro = out.intro.replace(/^A /, 'An ');

  var V = m.visibility, pkg = V.package ? tr_(PACKAGES[V.package], lang) : '';
  out.visibility = !V.published ? tr_(S.visibility.unpublished, lang)
    : fill_(tr_(V.agencies <= 1 ? S.visibility.exclusive : V.rank === 1 ? S.visibility.first : S.visibility.behind, lang),
            { agencies: V.agencies, rank: V.rank, package: pkg || tr_(PACKAGES.regular, lang) });
  if (V.published && V.agencies > 1 && V.rank > 2) out.visibility = fill_(tr_(S.visibility.behindMany, lang), { agencies: V.agencies, rank: V.rank, ahead: V.rank - 1, package: pkg || tr_(PACKAGES.regular, lang) });

  var L = m.leads;
  // One enquiry has no percentage; two sources that tie are both named; more than two are only counted
  var ties = L.bySource.filter(function (s) { return s.n === L.bySource[0].n; }).length;
  out.leads = !L.total ? tr_(S.leads.none, lang)
    : fill_(tr_(L.total === 1 ? S.leads.one : ties === 1 ? S.leads.some : ties === 2 ? S.leads.tie : S.leads.spread, lang), { leads: leadsText_(L.total, lang), top: fmtShare_(L.bySource[0].pct, lang), source: sourceInText_(L.bySource[0].key, lang),
        source2: ties > 1 ? sourceInText_(L.bySource[1].key, lang) : '', k: L.bySource.length, ago: agoText_(L.daysSinceLast, lang) });
  // Silent listing: "review the price" only when the price is part of the problem (the summary and next steps say the same)
  // Visibility already at its best (sole agency or first listing): it is not offered as something to review
  var priceOk = m.price.published && m.price.tier <= 5, priceLow = m.price.published && m.price.tier <= 2, visOk = visibilityOk_(m), SL = S.leads;
  if (isSilent_(m)) out.leads += fill_(tr_(!m.price.published ? (visOk ? SL.silentNoPriceVisOk : SL.silentNoPrice) : priceLow ? (visOk ? SL.silentPriceLowVisOk : SL.silentPriceLow)
    : priceOk ? (visOk ? SL.silentPriceOkVisOk : SL.silentPriceOk) : (visOk ? SL.silentVisOk : SL.silent), lang), { last: L.daysSinceLast });
  // Never an enquiry at all: "without new enquiries" would suggest there had been some
  if (!L.total) out.leads = out.leads.replace(' without new enquiries', ' without enquiries').replace(' sin contactos nuevos', ' sin contactos');

  var Pr = m.price, where = Pr.published ? tr_(RECOMMENDATIONS.where[Pr.where], lang) : '';
  var margin = m.closings && m.closings.margin !== null ? fmtPct_(m.closings.margin, lang, 1) : '';
  if (Pr.published) {
    var t = PRICE_TIERS[Pr.tier - 1];
    out.priceLabel = tr_(t.label, lang);
    var quietBelow = Pr.tier <= 2 && weakInterest_(m);
    out.price = fill_(tr_(wideOfMargin_(m) ? S.priceSlightlyWide : noMargin_(m) ? S.priceSlightlyNoMargin : quietBelow ? (visOk ? S.priceBelowQuietVisOk : S.priceBelowQuiet) : t.advice, lang), { pct: fmtPct_(100 * Pr.deviation, lang, 1), target: targetText_(Pr, lang), where: where, margin: margin });
    if (Pr.insideRange) out.price += fill_(tr_(S.insideRange, lang), { unit: n(P.unit), lo: n(Pr.p25), hi: n(Pr.p75), pct: fmtPct_(100 * Pr.deviation, lang, 1) });
    // Rounded to 0.0 %: "matches" says it better than "0.0 % below"
    if (!signOf_(Pr.deviation)) out.price = tr_(PRICE_TIERS[3].advice, lang);
  } else out.price = fill_(tr_(REPORT_UI[lang].notPublished, lang), { reason: tr_(Pr.reason, lang) });

  if (m.comparables) {
    var st = m.comparables.stats, r = m.comparables.radiusM;
    out.comparables = fill_(tr_(Pr.published ? S.comparables : Pr.reasonKey === 'large' ? S.comparablesWithheldLarge : S.comparablesWithheld, lang), { n: st.n, split: splitText_(st.active, st.withdrawn, lang), dup: st.duplicates,
      radius: r >= 1000 ? fmtPct_(r / 1000, lang, 1) + ' km' : n(r) + ' m' });
    // No duplicate found: no "(0 duplicate listings removed)"
    if (!st.duplicates) out.comparables = out.comparables.replace(/ When the same home[^.]*\.| Cuando una misma vivienda[^.]*\./, '').replace(/ \(0 [^)]*\)/, '');
  }
  var hasDays = !!(m.comparables && m.comparables.stats.medianDays !== null), hasMargin = m.closings.margin !== null;
  // The page chooses in the same way when homes are unticked (withdrawnText)
  out.withdrawn = fill_(tr_(hasDays ? (hasMargin ? S.withdrawn : S.withdrawn.noClosings) : (hasMargin ? S.withdrawn.noDays : S.withdrawn.nothing), lang),
    { days: hasDays ? m.comparables.stats.medianDays : '', district: P.district, margin: fmtPct_(m.closings.margin || 0, lang, 1), closings: m.closings.n });
  out.portal = !P.published || !m.portal.weeks.length ? tr_(S.portal.unpublished, lang)
    : fill_(tr_(m.portal.contacts4 ? S.portal.trend : S.portal.trendNone, lang), { views: n(m.portal.views4), contacts: m.portal.contacts4,
        trend: m.portal.trend === null || Math.abs(m.portal.trend) < 3 ? tr_(S.portal.same, lang)
          : fill_(tr_(m.portal.trend > 0 ? S.portal.more : S.portal.fewer, lang), { p: Math.abs(m.portal.trend) }) });
  out.recommendation = recommendation_(m, lang);
  // Only the work that actually happened: no "0 viewings organised"
  var A = S.agent, items = [['leads', m.agent.leads], ['exposes', m.agent.exposes], ['viewings', m.agent.viewings]]
    .filter(function (x) { return x[1] > 0; }).map(function (x) { return fill_(tr_(A[x[0]], lang), { n: n(x[1]) }); });
  var joined = items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + tr_(A.and, lang) + items[items.length - 1];
  out.agent = fill_(tr_(A, lang), { agent: P.agent }) + (items.length ? fill_(tr_(P.published ? A.since : A.sinceUnpublished, lang), { items: joined }) : '');

  var O = OWNER_TEXTS;
  var sv = { d: m.leads.daysSinceLast, ago: m.leads.daysSinceLast === null ? '' : agoText_(m.leads.daysSinceLast, lang), p: m.portal.trend, n: 0 };
  out.strengths = m.strengths.map(function (k) {
    if (k === 'viewings') sv.n = m.agent.viewings; else if (k === 'brochures') sv.n = m.agent.exposes;
    return fill_(tr_(O.strengths[k], lang), sv);
  });
  var target = Pr.published ? targetText_(Pr, lang) : '';
  out.plan = m.plan.map(function (s) {
    return fill_(tr_(O.plan[s.k], lang), { target: target, n: m.leads.total, d: m.leads.daysSinceLast, date: longDate_(m.nextReview, lang),
      reason: Pr.published ? '' : tr_(Pr.reason, lang), where: where, margin: margin });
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

/** Criteria of the summary's recommendation, in order (the page mirrors them in recommendation()). */
function recommendation_(m, lang) {
  var R = RECOMMENDATIONS, Pr = m.price, V = m.visibility, silent = isSilent_(m);
  // A size reason never changes from one month to the next: no "this time" for it
  var large = Pr.reasonKey === 'large';
  if (!Pr.published) return fill_(tr_(V.published ? (large ? R.noPriceLarge : R.noPrice) : (large ? R.noPriceUnpublishedLarge : R.noPriceUnpublished), lang), { reason: tr_(Pr.reason, lang) });
  // The proposal says how big the step is: "330.000 € (45.000 € menos, −12,0 %)"
  var cut = Pr.target ? 1 - Pr.target / m.property.price : 0;
  var targetCut = targetText_(Pr, lang) + (Pr.target ? ' (' + fill_(tr_(R.cut, lang), { diff: fmtInt_(m.property.price - Pr.target, lang), pct: fmtPct_(100 * cut, lang, 1) }) + ')' : '');
  var staged = Pr.target && cut >= 0.15 ? tr_(R.staged, lang) : '';
  var premium = V.package === 'top' || V.package === 'top_plus';
  var v = { sign: signOf_(Pr.deviation), p: Math.abs(m.portal.trend || 0), pct: fmtPct_(100 * Pr.deviation, lang, 1), target: targetText_(Pr, lang), days: m.leads.daysSinceLast,
            market: fmtInt_(round5k_(Pr.referenceExact * m.property.area), lang) + ' €',
            pos: tr_(Pr.tier <= 3 ? R.posBelow : Pr.tier === 4 ? R.posInLine : R.posAbove, lang),
            near: (R.near[lang] || R.near.en)[Math.min(Pr.tier, 5) - 1], where: tr_(R.where[Pr.where], lang),
            date: longDate_(m.nextReview, lang), margin: m.closings && m.closings.margin !== null ? fmtPct_(m.closings.margin, lang, 1) : '' };
  var vc = copy_(v); vc.target = targetCut;
  if (!V.published) return Pr.tier >= 6 && Pr.target ? fill_(tr_(R.publishReview, lang), vc) + staged : fill_(tr_(R.publish, lang), v);
  if (Pr.tier >= 7) return fill_(tr_(silent ? R.reviewSilent : R.reviewPrice, lang), vc) + staged;
  if (Pr.tier === 6) return fill_(tr_(silent ? R.reviewSilent : R.watchPrice, lang), vc) + staged;
  if (Pr.tier <= 2) return fill_(tr_(weakInterest_(m) ? (visibilityOk_(m) ? R.belowMarketQuietVisOk : R.belowMarketQuiet) : R.belowMarket, lang), v);
  // Views falling with no recent enquiry: the next steps refresh the presentation, so the recommendation says it too
  var refresh = fading_(m) && !silent ? fill_(tr_(R.refresh, lang), v) : '';
  if (V.agencies > 1 && V.rank > 1) return fill_(tr_(R.visibility, lang), v) + refresh;
  // A premium listing has nothing to change in "how it is promoted"
  if (silent) return fill_(tr_(premium ? R.presentationTop : R.presentation, lang), v);
  if (Pr.tier === 5) return fill_(tr_(wideOfMargin_(m) ? R.slightlyAboveWide : noMargin_(m) ? R.slightlyAboveNoMargin : R.slightlyAbove, lang), v) + refresh;
  return fill_(tr_(refresh ? R.keepRefresh : R.keep, lang), v);
}

/** The proposed price as text, or "the market range" when there is no figure clearly below the asking price. */
function targetText_(Pr, lang) {
  return Pr.target ? fmtInt_(Pr.target, lang) + ' €' : tr_({ en: 'the market range', es: 'el rango de mercado' }, lang);
}

/** "1 enquiry" / "3 enquiries" and "today" / "yesterday" / "5 days ago", in the report's language. */
function leadsText_(k, lang) { var U = REPORT_UI[lang] || REPORT_UI.en; return k === 1 ? U.kpEnquiry : fill_(U.kpEnquiries, { n: fmtInt_(k, lang) }); }
function agoText_(d, lang) { var U = REPORT_UI[lang] || REPORT_UI.en; return d === 0 ? U.agoToday : d === 1 ? U.agoYesterday : fill_(U.agoDays, { d: d }); }

function capital_(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
