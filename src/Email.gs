/**
 * E-MAILS
 * ---------------------------------------------------------------------------
 * Apps Script does not send anything: it writes the e-mail (recipients, subject, HTML body and the
 * report's Drive file) as a row of the outbox, and n8n sends it with Gmail. Keeping the sender in
 * n8n gives one place for quotas, retries and the "sent" audit trail.
 *
 * Recipients
 *   form request -> to: whoever asked in the form; cc: the listing agent (if someone else) and the team lead
 *   sweep        -> to: the listing agent; cc: the team lead
 *   CC_EXCLUDED removes addresses from cc; BCC_BY_RECIPIENT adds a bcc for a given "to".
 *   TEST_MODE sends everything to TEST_EMAIL only, tagged [TEST], with the real recipients in a banner.
 */

function recipients_(model, job) {
  var c = getConfig_(), P = model.property;
  var to = job.kind === 'form' && job.requester ? job.requester : P.agentEmail;
  var cc = [];
  if (job.kind === 'form' && P.agentEmail && P.agentEmail !== to) cc.push(P.agentEmail);
  if (c.CC_TEAM_LEAD && P.teamLeadEmail) cc.push(P.teamLeadEmail);
  var excluded = (c.CC_EXCLUDED || []).map(function (e) { return String(e).toLowerCase(); });
  cc = unique_(cc.map(function (e) { return String(e).trim(); }))
    .filter(function (e) { return e && e.toLowerCase() !== String(to).toLowerCase() && excluded.indexOf(e.toLowerCase()) < 0; });
  var bcc = splitEmails_((c.BCC_BY_RECIPIENT || {})[String(to).toLowerCase()] || '');
  var r = { to: to, cc: cc, bcc: bcc, original: null };
  if (c.TEST_MODE) r = { to: c.TEST_EMAIL, cc: [], bcc: [], original: { to: to, cc: cc } };
  return r;
}

function buildEmail_(model, job) {
  var c = getConfig_(), lang = model.lang, E = EMAIL_TEXTS, P = model.property, Pr = model.price, ui = REPORT_UI[lang], X = model.texts[lang];
  var kind = job.kind === 'sweep' ? 'sweep' : 'form';
  var vars = { id: P.id, address: P.address + ', ' + P.town, days: model.leads.daysSinceLast, name: String(P.agent || '').split(' ')[0] };
  // Whoever asked in the form is greeted by name; if their name is unknown, a neutral greeting (never the agent's name)
  if (kind === 'form' && job.requester && job.requester !== P.agentEmail) vars.name = job.requesterName || '';
  var rc = recipients_(model, job);
  var subject = (c.TEST_MODE ? '[TEST] ' : '') + fill_(tr_(E.subject[kind], lang), vars);
  // One line whatever the address contains: a line break in a subject is how extra headers get injected
  subject = subject.replace(/[\r\n\t]+/g, ' ');
  var tier = Pr.published ? PRICE_TIERS[Pr.tier - 1] : null;
  var eur = function (v) { return fmtInt_(v, lang) + ' €'; };

  // Look and feel: table layout with inline styles (Gmail, Outlook, Apple Mail and phones render it the same)
  var SERIF = "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif", SANS = "'Segoe UI',Helvetica,Arial,sans-serif";
  var INK = '#1b232a', MUTED = '#5a6168', LINE = '#e3ddd3', BRASS = '#7f5f33', words = String(c.COMPANY_NAME).split(' ');
  // class "px": the side padding shrinks on phones (media query in the <style> block; clients without it keep 36 px)
  var row = function (inner, pad) { return '<tr><td class="px" style="padding:' + (pad || '0 36px') + '">' + inner + '</td></tr>'; };
  var label = function (txt) { return '<div style="font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:' + BRASS + ';font-weight:600;margin:0 0 8px">' + esc_(txt) + '</div>'; };
  // Two by two: four figures side by side do not fit a phone screen
  var kpi = function (l, v, sub, first) {
    return '<td width="50%" style="padding:14px 10px 14px ' + (first ? '0' : '14px') + ';' + (first ? '' : 'border-left:1px solid ' + LINE + ';') + 'vertical-align:top">' +
      '<div style="font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:' + MUTED + '">' + esc_(l) + '</div>' +
      '<div style="font-family:' + SERIF + ';font-size:20px;color:' + INK + ';margin-top:4px;white-space:nowrap">' + esc_(v) + '</div>' +
      (sub ? '<div style="font-size:11.5px;color:' + MUTED + ';margin-top:2px">' + esc_(sub) + '</div>' : '') + '</td>';
  };

  // Key figures
  var L = model.leads, ago = L.daysSinceLast === null ? '' : L.daysSinceLast === 0 ? ui.agoToday : L.daysSinceLast === 1 ? ui.agoYesterday : fill_(ui.agoDays, { d: L.daysSinceLast });
  var cells = [kpi(tr_(E.kpi.price, lang), eur(P.price), '', true), kpi(tr_(E.kpi.unit, lang), fmtInt_(P.unit, lang), '')];
  if (Pr.published) cells.push(kpi(tr_(E.kpi.market, lang), fmtInt_(Pr.reference, lang), fill_(tr_(E.kpi.range, lang), { lo: fmtInt_(Pr.p25, lang), hi: fmtInt_(Pr.p75, lang) }), true));
  cells.push(kpi(tr_(E.kpi.leads, lang), fmtInt_(L.total, lang), L.total ? fill_(tr_(E.kpi.last, lang), { ago: ago }) : tr_(E.kpi.none, lang), cells.length % 2 === 0));
  var kpis = '';
  for (var ki = 0; ki < cells.length; ki += 2) kpis += '<tr' + (ki ? ' style="border-top:1px solid ' + LINE + '"' : '') + '>' + cells[ki] + (cells[ki + 1] || '<td width="50%"></td>') + '</tr>';

  // Diagnosis (and the proposed price when the review is worth it: from "above market"; the target is always at least
  // ENGINE_OWNER.MIN_CUT below the asking price, so the report and the e-mail propose exactly the same figure)
  var diag;
  var cut = Pr.published && Pr.target ? 1 - Pr.target / P.price : 0;
  var propose = !!(Pr.published && Pr.tier >= 6 && Pr.target && cut >= ENGINE_OWNER.MIN_CUT);
  var where = Pr.published ? tr_(RECOMMENDATIONS.where[Pr.where], lang) : '';
  if (Pr.published) {
    var radius = model.comparables.radiusM >= 1000 ? fmtPct_(model.comparables.radiusM / 1000, lang, 1) + ' km' : fmtInt_(model.comparables.radiusM, lang) + ' m';
    diag = label(tr_(E.diagnosisTitle, lang)) +
      '<div><span style="display:inline-block;padding:5px 12px;background:' + tier.color + ';color:' + (Pr.tier >= 4 && Pr.tier <= 5 ? INK : '#ffffff') + ';font-size:12.5px;font-weight:600;letter-spacing:.04em">' + esc_(tr_(tier.label, lang)) + '</span></div>' +
      '<div style="font-size:12.5px;color:' + MUTED + ';margin:8px 0 10px">' + esc_(fill_(tr_(E.diagnosisMeta, lang), { sign: signOf_(Pr.deviation), pct: fmtPct_(100 * Pr.deviation, lang, 1),
        n: model.comparables.stats.n, radius: radius, conf: tr_(REPORT_UI[lang]['conf_' + Pr.confidence], lang) })) + '</div>' +
      '<p style="margin:0;font-size:15px;line-height:1.65">' + esc_(X.price) + '</p>';
    if (propose) diag += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border:1px solid ' + LINE + ';border-left:3px solid ' + BRASS + '"><tr><td style="padding:14px 18px">' +
      '<div style="font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:' + MUTED + '">' + esc_(tr_(E.proposalTitle, lang)) + '</div>' +
      '<div style="font-family:' + SERIF + ';font-size:26px;color:' + INK + ';margin-top:4px">' + esc_(eur(Pr.target)) + '</div>' +
      '<div style="font-size:12.5px;color:' + MUTED + ';margin-top:2px">' + esc_(fill_(tr_(E.proposalSub, lang), { diff: fmtInt_(P.price - Pr.target, lang), pct: fmtPct_(100 * cut, lang, 1), where: where })) + '</div></td></tr></table>';
  } else diag = label(tr_(E.diagnosisTitle, lang)) + '<p style="margin:0;font-size:15px;line-height:1.65">' + esc_(fill_(tr_(Pr.reasonKey === 'large' ? E.notPublishedLarge : E.notPublished, lang), { reason: tr_(Pr.reason, lang) })) + '</p>';

  // Talking points: only facts that are in the report
  var pts = [];
  if (Pr.published) {
    // Inside the range but well above its centre: the point says both, so the owner is not handed the counter-argument
    pts.push(fill_(tr_(Pr.insideRange ? E.points.rangeInside : E.points.range, lang), { lo: fmtInt_(Pr.p25, lang), hi: fmtInt_(Pr.p75, lang), unit: fmtInt_(P.unit, lang), pct: fmtPct_(100 * Pr.deviation, lang, 1) }));
    if (propose) pts.push(fill_(tr_(E.points.target, lang), { target: eur(Pr.target), where: where }));
    if (model.absorption && Pr.tier >= 5) pts.push(fill_(tr_(E.points.absorption, lang), { inDays: model.absorption.inLine.medianDays, abDays: model.absorption.above.medianDays }));
    if (model.closings && model.closings.margin !== null && model.closings.margin !== undefined && Pr.tier >= 5) pts.push(fill_(tr_(E.points.margin, lang), { district: P.district, margin: fmtPct_(model.closings.margin, lang, 1) }));
    // One price per briefing: with a proposal, the search argument is about the proposed price itself, never a second figure
    var sb = searchBands_(P.price, c.SEARCH_PRICE_STEPS), sbT = propose ? searchBands_(Pr.target, c.SEARCH_PRICE_STEPS) : null;
    if (propose) { if (sb && sbT && sbT.band < sb.band) pts.push(fill_(tr_(E.points.targetSearch, lang), { target: eur(Pr.target), band: fmtInt_(sbT.band, lang) })); }
    else if (Pr.tier >= 5 && sb && sb.below && (P.price - sb.below) / P.price <= 0.06) pts.push(fill_(tr_(E.points.search, lang), { below: fmtInt_(sb.below, lang) }));
  }
  if (!P.published) pts.unshift(tr_(E.points.unpublished, lang));
  if (L.daysSinceLast !== null && L.daysSinceLast >= c.SWEEP_FIRST_DAY) pts.push(fill_(tr_(E.points.silent, lang), { days: L.daysSinceLast }));
  if (X.strengths && X.strengths.length) pts.push(fill_(tr_(E.points.strength, lang), { s: X.strengths[0].charAt(0).toLowerCase() + X.strengths[0].slice(1) }));
  pts = pts.slice(0, 6);
  var numbered = function (items) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + items.map(function (it, i) {
      return '<tr><td width="26" style="vertical-align:top;padding:5px 0;font-family:' + SERIF + ';font-size:15px;color:' + BRASS + '">' + (i + 1) + '.</td>' +
        '<td style="vertical-align:top;padding:5px 0;font-size:14px;line-height:1.55">' + it + '</td></tr>';
    }).join('') + '</table>';
  };
  var pointsHtml = pts.length ? row('<div style="background:#f7f1e7;border:1px solid #e9dcc6;padding:16px 20px">' + label(tr_(E.pointsTitle, lang)) +
    numbered(pts.map(function (p) { return esc_(p); })) + '</div>', '18px 36px 0') : '';

  // Next steps with who takes care of each one
  var who = { owner: tr_(E.who.owner, lang), agency: tr_(E.who.agency, lang), both: tr_(E.who.both, lang) };
  var planHtml = (model.plan || []).length ? row(label(tr_(E.planTitle, lang)) + numbered(model.plan.map(function (s, i) {
    return esc_(X.plan[i]) + ' <span style="font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:' + MUTED + ';white-space:nowrap">· ' + esc_(who[s.who] || '') + '</span>';
  })), '24px 36px 0') : '';

  var html =
    '<style>@media only screen and (max-width:520px){.px{padding-left:18px!important;padding-right:18px!important}}</style>' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc_(fill_(tr_(tier ? E.preheader[kind] : E.preheader.none, lang), { tier: tier ? tr_(tier.label, lang) : '', days: vars.days })) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0ea"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border:1px solid ' + LINE + ';font-family:' + SANS + ';color:' + INK + '">' +
    (rc.original ? '<tr><td class="px" style="padding:10px 36px;background:#fbf7f0;border-bottom:1px solid ' + LINE + ';font-size:12px;color:' + MUTED + '">' +
      esc_(fill_(tr_(E.testBanner, lang), { to: rc.original.to, cc: rc.original.cc.join(', ') || '—' })) + '</td></tr>' : '') +
    '<tr><td class="px" style="padding:24px 36px 16px;border-bottom:2px solid ' + INK + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
      '<td><span style="font-family:' + SERIF + ';font-size:17px;letter-spacing:.32em;text-transform:uppercase">' + esc_(words[0]) + '</span>' +
      '<span style="font-size:9px;letter-spacing:.34em;text-transform:uppercase;color:' + MUTED + ';margin-left:10px">' + esc_(words.slice(1).join(' ')) + '</span></td>' +
      '<td align="right" style="font-size:11px;color:' + MUTED + ';padding-left:12px">' + esc_(longDate_(model.generatedOn, lang)) + '</td></tr></table></td></tr>' +
    row('<div style="font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:' + BRASS + '">' + esc_(ui.title) + ' · ' + esc_(P.id) + '</div>' +
      '<div style="font-family:' + SERIF + ';font-size:28px;line-height:1.2;margin-top:10px">' + esc_(P.address) + '</div>' +
      '<div style="font-size:13px;color:' + MUTED + ';margin-top:6px">' + esc_(P.district + ', ' + P.town) + ' · ' +
        esc_(fill_(tr_(P.published ? E.facts : E.factsUnpublished, lang), { type: tr_(TYPES[P.type], lang).replace(/^./, function (x) { return x.toUpperCase(); }), area: fmtInt_(P.area, lang), rooms: P.rooms, days: fmtInt_(P.daysOnMarket, lang) })) + '</div>', '28px 36px 0') +
    row('<p style="margin:0 0 12px">' + esc_(fill_(tr_(vars.name ? E.greeting : E.greetingAnon, lang), vars)) + '</p>' +
      '<p style="margin:0">' + fill_(tr_(E.intro[kind], lang), { id: esc_(vars.id), address: esc_(vars.address), days: vars.days }) + '</p>', '22px 36px 0;font-size:15px;line-height:1.65') +
    row('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ' + LINE + ';border-bottom:1px solid ' + LINE + '">' + kpis + '</table>', '20px 36px 0') +
    row(diag, '24px 36px 0') + pointsHtml + planHtml +
    row('<div style="border-top:1px solid ' + LINE + ';padding-top:18px">' + label(tr_(E.howTitle, lang)) +
      '<p style="margin:0;font-size:13.5px;line-height:1.6;color:' + MUTED + '">' + esc_(tr_(Pr.published ? E.how : E.howNoPrice, lang) + (c.EDIT_KEY ? tr_(E.howEdit, lang) : '')) + '</p></div>', '26px 36px 0') +
    row('<p style="margin:0 0 14px">' + fill_(esc_(tr_(E.closing, lang)), { support: '<a href="mailto:' + esc_(c.SUPPORT_EMAIL) + '" style="color:' + BRASS + '">' + esc_(c.SUPPORT_EMAIL) + '</a>' }) + '</p>' +
      '<p style="margin:0">' + esc_(tr_(E.signoff, lang)) + '<br><b>' + esc_(tr_(c.TEAM_NAME, lang)) + '</b><br><span style="color:' + MUTED + '">' + esc_(c.COMPANY_NAME) + '</span></p>', '22px 36px 28px;font-size:14px;line-height:1.6') +
    '<tr><td class="px" style="padding:14px 36px;border-top:1px solid ' + LINE + ';background:#faf8f4;font-size:11px;line-height:1.55;color:#6c737a">' +
      esc_(fill_(tr_(E.confidential, lang), { company: c.COMPANY_NAME, date: longDate_(model.generatedOn, lang) })) + '</td></tr>' +
    '</table></td></tr></table>';
  if (lang === 'en') { html = enTypo_(html); subject = enTypo_(subject); }
  return { to: rc.to, cc: rc.cc.join(', '), bcc: rc.bcc.join(', '), subject: subject, html: html };
}
