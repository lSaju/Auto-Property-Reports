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
  var c = getConfig_(), lang = model.lang, E = EMAIL_TEXTS, P = model.property, Pr = model.price;
  var kind = job.kind === 'sweep' ? 'sweep' : 'form';
  var vars = { id: P.id, address: P.address + ', ' + P.town, days: model.leads.daysSinceLast, name: String(P.agent || '').split(' ')[0] };
  if (kind === 'form' && job.requesterName) vars.name = job.requesterName;
  var rc = recipients_(model, job);
  var subject = (c.TEST_MODE ? '[TEST] ' : '') + fill_(tr_(E.subject[kind], lang), vars);

  var priceHtml;
  if (Pr.published) {
    var t = PRICE_TIERS[Pr.tier - 1];
    priceHtml = '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + t.color + ';margin-right:6px"></span>' +
      fill_(tr_(E.priceLine, lang), { tier: esc_(tr_(t.label, lang)), sign: Pr.deviation >= 0 ? '+' : '−', pct: fmtPct_(100 * Pr.deviation, lang, 1),
        ref: fmtInt_(Pr.reference, lang), conf: tr_(REPORT_UI[lang]['conf_' + Pr.confidence], lang) });
  } else priceHtml = fill_(tr_(E.notPublished, lang), { reason: esc_(tr_(Pr.reason, lang)) });

  var ui = REPORT_UI[lang], kpi = function (l, v) {
    return '<td style="padding:10px 12px;border:1px solid #e3e9ec;border-radius:10px;background:#fff"><div style="font-size:11px;color:#5f6f78;text-transform:uppercase">' +
      esc_(l) + '</div><div style="font-size:18px;font-weight:700;color:#24323a">' + v + '</div></td>';
  };
  var html =
    '<div style="font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#24323a;max-width:620px;margin:0 auto">' +
    (rc.original ? '<div style="background:#fff7ec;border:1px dashed #f2994a;padding:8px 12px;border-radius:8px;font-size:12px;margin-bottom:12px">' +
      esc_(fill_(tr_(E.testBanner, lang), { to: rc.original.to, cc: rc.original.cc.join(', ') || '—' })) + '</div>' : '') +
    '<div style="background:#0e7c86;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><div style="font-size:12px;opacity:.85">' + esc_(c.COMPANY_NAME) +
      '</div><div style="font-size:18px;font-weight:700">' + esc_(ui.title + ' ' + P.id) + '</div></div>' +
    '<div style="background:#f5f8f9;padding:18px 20px;border-radius:0 0 12px 12px">' +
    '<p>' + esc_(fill_(tr_(E.greeting, lang), vars)) + '</p>' +
    '<p>' + fill_(tr_(E.intro[kind], lang), { id: esc_(vars.id), address: esc_(vars.address), days: vars.days }) + '</p>' +
    '<table role="presentation" style="border-collapse:separate;border-spacing:8px 0;margin:6px -8px 12px"><tr>' +
      kpi(ui.kAsking, fmtInt_(P.price, lang) + ' €') + kpi(ui.kLeads, fmtInt_(model.leads.total, lang)) +
      kpi(ui.kLastLead, fmtInt_(model.leads.daysSinceLast, lang)) + '</tr></table>' +
    '<p>' + priceHtml + '</p>' +
    '<p style="font-size:13px;color:#5f6f78">' + fill_(tr_(E.closing, lang), { support: esc_(c.SUPPORT_EMAIL), team: esc_(tr_(c.TEAM_NAME, lang)) }) + '</p>' +
    '</div></div>';
  return { to: rc.to, cc: rc.cc.join(', '), bcc: rc.bcc.join(', '), subject: subject, html: html };
}
