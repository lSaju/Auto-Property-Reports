/**
 * COMPARABLES ENGINE
 * ---------------------------------------------------------------------------
 * Estimates the market price per m² of a property from the listings around it.
 *
 *   1. Market feed -> one record per home. The feed aggregates every portal, so the same
 *      home can appear several times (re-published, listed by several agencies): those
 *      records are merged first (mergeDuplicates_).
 *   2. Each candidate gets a weight = attribute similarity (weighted Gower distance)
 *      x geographic proximity (Gaussian kernel whose bandwidth adapts to how dense the
 *      area is) x freshness (withdrawn listings lose weight with age).
 *   3. Prices per m² are adjusted to the subject's surface with a size elasticity
 *      estimated from the sample itself (bigger homes cost less per m²).
 *   4. Reference price = weighted median of the adjusted prices; P25-P75 give the range.
 *   5. A confidence index (effective sample size, dispersion, distance, extrapolation)
 *      decides whether the price sections are published at all.
 *
 * Records are plain objects; see SampleData.gs for the fields.
 */

var ENGINE = {
  WEIGHTS: { area: 0.33, rooms: 0.16, baths: 0.10, subtype: 0.12, condition: 0.10,
             parking: 0.06, terrace: 0.04, garden: 0.03, pool: 0.03, lift: 0.03 },
  DIST_SCALE_M: { flat: 700, house: 1800, country: 2500 },
  DIST_SCALE_DEFAULT: 1000, DIST_SCALE_MIN: 250, DIST_SCALE_MAX: 4000,
  AREA_BAND: [0.5, 1.7],
  ELASTICITY_DEFAULT: -0.18, ELASTICITY_FLOOR: -0.35, ELASTICITY_CEILING: 0.05,
  MAX_EXTRAPOLATION_RATIO: 1.8,
  SIMILARITY_THRESHOLD: 0.55, RELAXED_THRESHOLDS: [0.45, 0.35, 0.25],
  TARGET_EFFECTIVE_N: 25, MIN_COMPARABLES: 8, MIN_SAMPLE_ELASTICITY: 25,
  K_NEIGHBOURS: 20, TAIL_CUT: 0.10, OUTLIER_Z: 3.5,
  // Hard limit on top of the statistical one: a home asking 35 % more (or 26 % less) per m² than the typical one around
  // is a different product (new build, luxury finish, ruin) or a typo, and an appraiser would set it aside too.
  MAX_LOG_DEV: 0.30,
  // No single home may carry more than this share of the total weight: it limits how far unticking one comparable can move the price (a home near a tier limit can still change tier)
  MAX_WEIGHT_SHARE: 0.15,
  // Condition adjustment, as an appraiser's grid: a home to renovate asks about 15 % less per m² than one in good condition,
  // a new one about 10 % more. Each comparable is brought to the subject's condition before the median is taken.
  CONDITION_FACTOR: { 'new': 1.10, good: 1, renovate: 0.85 },
  AREA_LIMIT_PUBLISH: 500, AREA_LIMIT_HOUSE: 300,
  // Duplicate detection in the market feed
  MERGE_DIST_M: 40, MERGE_AREA_TOL: 0.03, MERGE_OVERLAP_DAYS: 15, MERGE_SAME_PRICE_DIST_M: 150,
  PORTAL_ACTIVE_DIST_M: 50
};

var NO_ANALYSIS_REASONS = {
  no_candidates: { en: 'there are no comparable homes in the area', es: 'no hay viviendas comparables en la zona' },
  no_area: { en: 'the property has no surface area', es: 'la propiedad no tiene superficie informada' },
  no_candidates_area: { en: 'no homes of a similar size', es: 'no hay viviendas de superficie parecida' },
  small_sample: { en: 'too few comparable homes', es: 'muy pocas viviendas comparables' },
  no_weights: { en: 'no home is similar enough', es: 'ninguna vivienda es suficientemente parecida' },
  small_after_outliers: { en: 'too few homes after removing outlier prices', es: 'muy pocas viviendas tras descartar precios atípicos' },
  no_reference: { en: 'the reference price could not be computed', es: 'no se pudo calcular el precio de referencia' },
  no_price: { en: 'the listing has no asking price or surface area', es: 'el anuncio no tiene precio o superficie informados' }
};

// ---------------------------------------------------------------------------
// 1. Market feed -> engine records, with duplicates merged
// ---------------------------------------------------------------------------

/** Link of an active listing: the main portal's page (LISTING_URL_PATTERN) when it is live there, else the feed's URL. */
function listingUrl_(r, portalActive) {
  var pattern = String(getConfig_().LISTING_URL_PATTERN || '');
  if (r.portal_ad_id && portalActive && pattern.indexOf('{id}') >= 0) return safeUrl_(pattern.replace('{id}', encodeURIComponent(r.portal_ad_id)));
  return safeUrl_(r.listing_url);
}

/** Rows from the market feed (one per listing) -> one record per home. */
function marketToComparables_(rows) {
  if (!rows || !rows.length) return [];
  var recs = rows.map(function (r) {
    var portalActive = r.portal_state === 'active' && num_(r.portal_dist_m) <= ENGINE.PORTAL_ACTIVE_DIST_M;
    var active = String(r.status).toLowerCase() === 'active' || portalActive;
    var plot = num_(r.plot_area), area = num_(r.total_area), terr = num_(r.terrace_area);
    var isHouse = r.type === 'house' || r.type === 'country';
    return {
      id: String(r.market_id), forSubject: String(r.subject_id),
      portalAdId: isBlank_(r.portal_ad_id) ? '' : String(r.portal_ad_id),
      url: active ? listingUrl_(r, portalActive) : '',
      type: r.type, subtype: r.subtype || '', condition: r.condition || '',
      area: area, price: num_(r.price), unitPrice: num_(r.price_per_sqm),
      lat: num_(r.lat), lon: num_(r.lon), rooms: num_(r.bedrooms), baths: num_(r.bathrooms),
      terrace: isNaN(terr) ? NaN : (terr > 0 ? 1 : 0),
      garden: (isHouse && !isNaN(plot) && !isNaN(area)) ? (plot > area ? 1 : 0) : NaN,
      parking: NaN, pool: NaN, lift: NaN,
      active: active, endDate: active ? NaN : parseDate_(r.end_date),
      dist: num_(r.dist_m), daysOnMarket: num_(r.days_on_market),
      listings: Math.max(num_(r.listings) || 1, 1), sources: String(r.sources || ''),
      operation: String(r.operation || 'sale').toLowerCase()
    };
  });
  return mergeDuplicates_(recs);
}

/**
 * Merges records that are the same home: same type, area within 3 % and same rooms, and either
 * re-published at the same spot (<= 40 m, almost no overlap in time) or the same price (<= 150 m, 1 %).
 * The kept record is the most informative: active first, then the most recently withdrawn.
 */
function mergeDuplicates_(recs) {
  var today = todayMs_();
  var groups = {}, order = [];
  recs.forEach(function (r) {
    var end = isNaN(r.endDate) ? today : r.endDate;
    r._end = end; r._start = end - (isNaN(r.daysOnMarket) ? 0 : r.daysOnMarket) * DAY_MS;
    if (!groups[r.forSubject]) { groups[r.forSubject] = []; order.push(r.forSubject); }
    groups[r.forSubject].push(r);
  });
  var out = [], merged = 0;
  order.forEach(function (sid) {
    var g = stableSort_(groups[sid], function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      var an = isNaN(a.endDate), bn = isNaN(b.endDate);
      if (an !== bn) return an ? 1 : -1;
      if (!an && a.endDate !== b.endDate) return b.endDate - a.endDate;
      if (!!a.portalAdId !== !!b.portalAdId) return a.portalAdId ? -1 : 1;
      return 0;
    });
    var owner = g.map(function () { return -1; });
    for (var i = 0; i < g.length; i++) {
      if (owner[i] >= 0) continue;
      owner[i] = i;
      for (var j = i + 1; j < g.length; j++) {
        if (owner[j] >= 0) continue;
        var a = g[i], b = g[j];
        var sameHome = a.type === b.type && Math.abs(b.area - a.area) <= ENGINE.MERGE_AREA_TOL * a.area &&
          (a.rooms === b.rooms || isNaN(a.rooms) || isNaN(b.rooms));
        if (!sameHome) continue;
        var d = distanceM_(a.lat, a.lon, b.lat, b.lon);
        var overlap = Math.min(a._end, b._end) - Math.max(a._start, b._start);
        var republished = d <= ENGINE.MERGE_DIST_M && overlap <= ENGINE.MERGE_OVERLAP_DAYS * DAY_MS;
        var samePrice = d <= ENGINE.MERGE_SAME_PRICE_DIST_M && Math.abs(b.price - a.price) <= 0.01 * a.price;
        if (republished || samePrice) owner[j] = i;
      }
    }
    var byOwner = {}, ownerOrder = [];
    g.forEach(function (r, k) { var o = owner[k]; if (!byOwner[o]) { byOwner[o] = []; ownerOrder.push(o); } byOwner[o].push(r); });
    ownerOrder.forEach(function (o) {
      var members = byOwner[o], r = copy_(members[0]);
      if (members.length > 1) {
        merged += members.length - 1;
        r.listings = sum_(members.map(function (m) { return m.listings; }));
        r.sources = unique_([].concat.apply([], members.map(function (m) {
          return m.sources.split(',').map(function (s) { return s.trim(); });
        })).filter(Boolean)).join(', ');
        if (r.active && !r.url) r.url = (members.filter(function (m) { return m.url; })[0] || {}).url || '';
      }
      delete r._end; delete r._start;
      out.push(r);
    });
  });
  var subj = recs.length ? recs[0].forSubject : '';
  if (merged && typeof log_ === 'function') log_('INFO  Market feed' + (subj && subj !== 'undefined' ? ' around ' + subj : '') + ': ' + merged + ' duplicate listings merged in the wider area (the report counts only the ones among its similar homes)');
  return out;
}

// ---------------------------------------------------------------------------
// 2. Weights
// ---------------------------------------------------------------------------

/**
 * Attribute similarity in [0, 1] for every candidate: 1 - weighted Gower distance, renormalised
 * over the attributes both sides have. Candidates with little information are pulled towards 0.5.
 */
function attributeSimilarity_(subject, cands) {
  var n = cands.length, dist = new Array(n), weight = new Array(n), W = ENGINE.WEIGHTS;
  for (var i = 0; i < n; i++) { dist[i] = 0; weight[i] = 0; }
  function add(k, d, valid, w) { if (valid) { dist[k] += w * clamp_(isNaN(d) ? 0 : d, 0, 1); weight[k] += w; } }
  function numeric(field, scale, w, useLog) {
    var b = num_(subject[field]);
    if (!isNum_(b)) return;
    cands.forEach(function (c, k) {
      var a = num_(c[field]);
      var d = useLog ? Math.abs(Math.log(Math.max(a, 1)) - Math.log(Math.max(b, 1))) / scale : Math.abs(a - b) / scale;
      add(k, d, isNum_(a), w);
    });
  }
  function categorical(field, w) {
    var b = String(subject[field] || '').toLowerCase();
    if (!b) return;
    cands.forEach(function (c, k) { var a = String(c[field] || '').toLowerCase(); add(k, a !== b ? 1 : 0, !!a, w); });
  }
  function binary(field, w) {
    var b = num_(subject[field]);
    if (isNaN(b)) return;
    cands.forEach(function (c, k) { var a = num_(c[field]); add(k, (a > 0) !== (b > 0) ? 1 : 0, !isNaN(a), w); });
  }
  numeric('area', 0.80, W.area, true);
  numeric('rooms', 3, W.rooms, false);
  numeric('baths', 2, W.baths, false);
  categorical('subtype', W.subtype);
  categorical('condition', W.condition);
  binary('parking', W.parking); binary('terrace', W.terrace); binary('garden', W.garden);
  binary('pool', W.pool); binary('lift', W.lift);
  var total = sum_(Object.keys(W).map(function (k) { return W[k]; }));
  return weight.map(function (w, k) {
    var s = w > 0 ? 1 - dist[k] / w : 1;
    return w / total < 0.35 ? 0.5 + 0.5 * (s - 0.5) : s;
  });
}

function normaliseSimilarity_(sim, threshold) {
  return sim.map(function (s) { return clamp_((s - threshold) / (1 - threshold), 0, 1); });
}

/** Geographic bandwidth: distance of the k-th useful candidate / 1.5, bounded. Dense areas get a tight kernel. */
function adaptiveScale_(dist, simW, maxScale) {
  var useful = [];
  for (var i = 0; i < dist.length; i++) if (isNum_(dist[i]) && simW[i] > 0) useful.push(dist[i]);
  if (!useful.length) return ENGINE.DIST_SCALE_MIN;
  useful.sort(function (a, b) { return a - b; });
  var k = Math.min(ENGINE.K_NEIGHBOURS, useful.length);
  return clamp_(Math.min(useful[k - 1] / 1.5, maxScale), ENGINE.DIST_SCALE_MIN, ENGINE.DIST_SCALE_MAX);
}

function typeScale_(type) { return (ENGINE.DIST_SCALE_M[type] || ENGINE.DIST_SCALE_DEFAULT) * 2; }

/** weight = proximity x similarity x freshness; the long tail and the subject itself get 0. */
function computeWeights_(subject, cands, threshold) {
  var dist = cands.map(function (c) { return isNum_(c.dist) ? c.dist : distanceM_(subject.lat, subject.lon, c.lat, c.lon); });
  var simW = normaliseSimilarity_(attributeSimilarity_(subject, cands), threshold);
  var scale = adaptiveScale_(dist, simW, typeScale_(subject.type));
  var today = todayMs_();
  var w = cands.map(function (c, k) {
    var t = (isNum_(dist[k]) ? dist[k] : scale * 5) / scale;
    var fresh = isNaN(c.endDate) ? 1 : clamp_(1 - daysBetween_(c.endDate, today) / 120, 0.5, 1);
    return Math.exp(-t * t) * simW[k] * fresh;
  });
  var mx = Math.max.apply(null, w);
  if (mx > 0) w = w.map(function (x) { return x < ENGINE.TAIL_CUT * mx ? 0 : x; });
  return {
    weights: w.map(function (x, k) {
      var c = cands[k];
      if ((subject.portalAdId && c.portalAdId === subject.portalAdId) || c.id === subject.id) return 0;
      return x;
    }),
    scale: scale
  };
}

/** Outliers: robust z-score (MAD) of log price per m² inside the weighted neighbourhood, plus a hard band (MAX_LOG_DEV). */
function dropOutliers_(cands, w) {
  var idx = [], logs = [];
  cands.forEach(function (c, i) { if (w[i] > 0 && c.unitPrice > 0) { idx.push(i); logs.push(Math.log(c.unitPrice)); } });
  if (logs.length < 5) return w;
  var med = median_(logs), mad = median_(logs.map(function (x) { return Math.abs(x - med); }));
  if (!isNum_(mad) || mad === 0) mad = 1e-9;
  var out = w.slice();
  idx.forEach(function (i, j) {
    var d = Math.abs(logs[j] - med);
    if (d > ENGINE.MAX_LOG_DEV || 0.6745 * d / mad > ENGINE.OUTLIER_Z) out[i] = 0;
  });
  return out;
}

// ---------------------------------------------------------------------------
// 3-5. Elasticity, reference price, confidence
// ---------------------------------------------------------------------------

/** Weighted regression of log(price per m²) on log(area). Falls back to a sensible default. */
function estimateElasticity_(cands, w) {
  var x = [], y = [], ww = [];
  cands.forEach(function (c, i) {
    if (c.unitPrice > 0 && c.area > 0 && w[i] > 0) { x.push(Math.log(c.area)); y.push(Math.log(c.unitPrice)); ww.push(w[i]); }
  });
  if (x.length < ENGINE.MIN_SAMPLE_ELASTICITY) return { beta: ENGINE.ELASTICITY_DEFAULT, estimated: false };
  var xm = weightedMean_(x, ww), ym = weightedMean_(y, ww);
  var vx = weightedMean_(x.map(function (v) { return (v - xm) * (v - xm); }), ww);
  if (vx <= 1e-9) return { beta: ENGINE.ELASTICITY_DEFAULT, estimated: false };
  var beta = weightedMean_(x.map(function (v, k) { return (v - xm) * (y[k] - ym); }), ww) / vx;
  if (beta < ENGINE.ELASTICITY_FLOOR || beta > ENGINE.ELASTICITY_CEILING) return { beta: ENGINE.ELASTICITY_DEFAULT, estimated: false };
  return { beta: beta, estimated: true };
}

/** Effective elasticity: dampened when the subject is far bigger or smaller than the sample. */
function effectiveElasticity_(beta, subjectArea, sampleArea) {
  var ratio = Math.max(subjectArea / sampleArea, sampleArea / subjectArea), b = beta;
  if (ratio > ENGINE.MAX_EXTRAPOLATION_RATIO) b = beta * (0.5 + 0.5 * ENGINE.MAX_EXTRAPOLATION_RATIO / ratio);
  return { beta: Math.max(b, ENGINE.ELASTICITY_FLOOR), ratio: ratio };
}

function conditionFactor_(cond) { var f = ENGINE.CONDITION_FACTOR[String(cond || '').toLowerCase()]; return isNum_(f) ? f : 1; }
/** €/m² of a comparable brought to the subject's size (elasticity) and condition. */
function adjustedUnitPrice_(c, subjectArea, beta, subjectCond) {
  return c.unitPrice * Math.pow(subjectArea / Math.max(c.area, 1), beta) * conditionFactor_(subjectCond || 'good') / conditionFactor_(c.condition || 'good');
}

function referencePrice_(subject, cands, w) {
  if (w.filter(function (x) { return x > 0; }).length < ENGINE.MIN_COMPARABLES) return null;
  var area = num_(subject.area);
  if (!isNum_(area) || area <= 0) return null;
  var el = estimateElasticity_(cands, w);
  var sampleArea = median_(cands.filter(function (c, i) { return w[i] > 0.1 * maxOf_(w); }).map(function (c) { return c.area; }));
  if (!isNum_(sampleArea) || sampleArea <= 0) sampleArea = median_(cands.map(function (c) { return c.area; }));
  var eff = effectiveElasticity_(el.beta, area, sampleArea);
  var adj = cands.map(function (c) { return adjustedUnitPrice_(c, area, eff.beta, subject.condition); });
  var q = weightedQuantiles_(adj, w, [0.25, 0.5, 0.75]);
  if (!isNum_(q[1]) || q[1] <= 0) return null;
  return { m2Median: q[1], m2P25: q[0], m2P75: q[2], total: q[1] * area,
           elasticity: eff.beta, elasticityRaw: el.beta, elasticityEstimated: el.estimated,
           sampleArea: sampleArea, areaRatio: round_(eff.ratio, 2), extrapolated: eff.ratio > ENGINE.MAX_EXTRAPOLATION_RATIO };
}

function maxOf_(w) { return Math.max.apply(null, w); }

/** Confidence in [0, 1] -> 'high' | 'medium' | 'low'. Low means the price sections are not published. */
function confidence_(subject, cands, w, ref) {
  var pos = w.filter(function (x) { return x > 0; });
  var nEff = pos.length ? Math.pow(sum_(pos), 2) / sum_(pos.map(function (x) { return x * x; })) : 0;
  var dispersion = (ref.m2P75 - ref.m2P25) / ref.m2Median;
  var dMed = median_(cands.filter(function (c, i) { return w[i] > 0.1 * maxOf_(w); }).map(function (c) { return c.dist; }));
  var score = Math.min(nEff / ENGINE.TARGET_EFFECTIVE_N, 1) * 0.45 +
              Math.max(0, 1 - dispersion / 0.6) * 0.35 +
              (isNum_(dMed) ? Math.max(0, 1 - dMed / 2500) : 0.5) * 0.20;
  if (ref.extrapolated) score *= Math.max(0.3, ENGINE.MAX_EXTRAPOLATION_RATIO / ref.areaRatio);
  var level = score >= 0.65 ? 'high' : score >= 0.40 ? 'medium' : 'low';
  // Very large homes are priced by total budget, not per m²: cap the confidence
  var area = num_(subject.area);
  if (area > ENGINE.AREA_LIMIT_PUBLISH) level = 'low';
  else if (subject.type === 'house' && area > ENGINE.AREA_LIMIT_HOUSE && level === 'high') level = 'medium';
  return { score: round_(score, 3), level: level, nEffective: round_(nEff, 1), dispersion: round_(dispersion, 3),
           medianDistM: isNum_(dMed) ? Math.round(dMed) : null, publish: level !== 'low' };
}

/** Entry point. Returns {ok:false, reason} or {ok:true, reference, confidence, sample[...with weight]}. */
function analyseProperty_(subject, candidates) {
  if (!candidates || !candidates.length) return { ok: false, reason: 'no_candidates' };
  var area = num_(subject.area);
  if (!isNum_(area) || area <= 0) return { ok: false, reason: 'no_area' };
  var cands = candidates.filter(function (c) {
    return c.area >= area * ENGINE.AREA_BAND[0] && c.area <= area * ENGINE.AREA_BAND[1];
  });
  if (!cands.length) return { ok: false, reason: 'no_candidates_area' };
  cands = cands.filter(function (c) { return c.unitPrice > 0; });
  if (cands.length < ENGINE.MIN_COMPARABLES) return { ok: false, reason: 'small_sample', n: cands.length };

  var threshold = ENGINE.SIMILARITY_THRESHOLD, res = computeWeights_(subject, cands, threshold);
  var positive = function (a) { return a.filter(function (x) { return x > 0; }).length; };
  for (var r = 0; r < ENGINE.RELAXED_THRESHOLDS.length && positive(res.weights) < ENGINE.MIN_COMPARABLES; r++) {
    threshold = ENGINE.RELAXED_THRESHOLDS[r];
    res = computeWeights_(subject, cands, threshold);
  }
  if (positive(res.weights) < ENGINE.MIN_COMPARABLES) return { ok: false, reason: 'no_weights' };
  var w = dropOutliers_(cands, res.weights);
  if (positive(w) < ENGINE.MIN_COMPARABLES) return { ok: false, reason: 'small_after_outliers' };

  w = capWeights_(w, ENGINE.MAX_WEIGHT_SHARE);
  var ref = referencePrice_(subject, cands, w);
  if (!ref) return { ok: false, reason: 'no_reference' };
  // Second look with the market price known: a comparable whose size-adjusted €/m² is outside the hard band around it
  // is set aside and the market price is computed again without it, until nothing else falls out (at most 5 rounds).
  for (var pass = 0; pass < 5; pass++) {
    var w2 = w.map(function (x, k) {
      return x > 0 && Math.abs(Math.log(adjustedUnitPrice_(cands[k], area, ref.elasticity, subject.condition) / ref.m2Median)) > ENGINE.MAX_LOG_DEV ? 0 : x;
    });
    if (positive(w2) === positive(w)) break;
    if (positive(w2) < ENGINE.MIN_COMPARABLES) return { ok: false, reason: 'small_after_outliers' };
    w = capWeights_(w2, ENGINE.MAX_WEIGHT_SHARE); ref = referencePrice_(subject, cands, w);
    if (!ref) return { ok: false, reason: 'no_reference' };
  }
  var conf = confidence_(subject, cands, w, ref);
  if (threshold < ENGINE.SIMILARITY_THRESHOLD) {   // relaxed similarity: be more cautious
    conf.relaxedThreshold = threshold;
    conf.score = round_(conf.score * 0.75, 3);
    if (conf.level === 'high') conf.level = 'medium';
    conf.publish = conf.level !== 'low';
  }
  var sample = cands.map(function (c, k) {
    var o = copy_(c); o.weight = w[k]; o.adjustedUnitPrice = adjustedUnitPrice_(c, area, ref.elasticity, subject.condition); return o;
  });
  return { ok: true, reference: ref, confidence: conf, nCandidates: cands.length,
           scaleM: Math.round(res.scale), threshold: threshold, sample: sample };
}

/**
 * Caps each weight at a share of the total (water-filling: the capped ones are fixed, the rest re-checked against the
 * new total). Needs more than 1/share positive weights; with fewer it returns the weights unchanged.
 */
function capWeights_(w, share) {
  var pos = w.filter(function (x) { return x > 0; }).length;
  if (!(share > 0) || pos * share <= 1) return w.slice();
  var out = w.slice(), capped = out.map(function () { return false; });
  for (var it = 0; it < 50; it++) {
    var fixedN = capped.filter(Boolean).length, free = 0;
    out.forEach(function (x, i) { if (!capped[i]) free += x; });
    // total T solves: T = free + fixedN * share * T
    var T = free / (1 - fixedN * share), cap = share * T, changed = false;
    out.forEach(function (x, i) { if (!capped[i] && x > cap + 1e-12) { capped[i] = true; changed = true; } });
    if (!changed) { out = out.map(function (x, i) { return capped[i] ? cap : x; }); break; }
  }
  return out;
}

/** Summary of the weighted sample for the comparables section. Time on the market: withdrawn homes only (finished listings). */
function comparableStats_(sample) {
  var d = sample.filter(function (c) { return c.weight > 0; });
  var active = d.filter(function (c) { return c.active; }).length;
  var dup = Math.max(sum_(d.map(function (c) { return c.listings; })) - d.length, 0);
  var gone = d.filter(function (c) { return !c.active && isNum_(c.daysOnMarket) && c.daysOnMarket > 0; });
  var dom = gone.length >= 3 ? median_(gone.map(function (c) { return c.daysOnMarket; })) : NaN;
  return { n: d.length, active: active, withdrawn: d.length - active, duplicates: dup, medianDays: isNum_(dom) ? Math.round(dom) : null, daysN: gone.length };
}
