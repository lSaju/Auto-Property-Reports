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
    priceHtml = '<span style="display:inline-block;width:10px;height:10px;background:' + t.color + ';margin-right:8px"></span>' +
      fill_(tr_(E.priceLine, lang), { tier: esc_(tr_(t.label, lang)), sign: Pr.deviation >= 0 ? '+' : '−', pct: fmtPct_(100 * Pr.deviation, lang, 1),
        ref: fmtInt_(Pr.reference, lang), conf: tr_(REPORT_UI[lang]['conf_' + Pr.confidence], lang) });
  } else priceHtml = '<div style="border-left:2px solid #a07a45;padding-left:14px">' + fill_(tr_(E.notPublished, lang), { reason: esc_(tr_(Pr.reason, lang)) }) + '</div>';

  // Table-based layout with inline styles: renders the same in Gmail, Outlook and mobile clients
  var ui = REPORT_UI[lang], SERIF = "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";
  var words = String(c.COMPANY_NAME).split(' ');
  var fig = function (l, v, first) {
    return '<td style="padding:14px 16px 14px ' + (first ? '0' : '16px') + ';' + (first ? '' : 'border-left:1px solid #e3ddd3;') + 'vertical-align:top">' +
      '<div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#6c737a">' + esc_(l) + '</div>' +
      '<div style="font-family:' + SERIF + ';font-size:21px;color:#1b232a;margin-top:4px;white-space:nowrap">' + v + '</div></td>';
  };
  var html =
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f6f2"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e3ddd3;font-family:\'Segoe UI\',Helvetica,Arial,sans-serif;color:#1b232a">' +
    (rc.original ? '<tr><td style="padding:10px 36px;background:#fbf7f0;border-bottom:1px solid #e3ddd3;font-size:12px;color:#6c737a">' +
      esc_(fill_(tr_(E.testBanner, lang), { to: rc.original.to, cc: rc.original.cc.join(', ') || '—' })) + '</td></tr>' : '') +
    '<tr><td style="padding:28px 36px 18px;border-bottom:1px solid #1b232a">' +
      '<span style="font-family:' + SERIF + ';font-size:17px;letter-spacing:.32em;text-transform:uppercase">' + esc_(words[0]) + '</span>' +
      '<span style="font-size:9px;letter-spacing:.34em;text-transform:uppercase;color:#6c737a;margin-left:10px">' + esc_(words.slice(1).join(' ')) + '</span></td></tr>' +
    '<tr><td style="padding:30px 36px 6px">' +
      '<div style="font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:#a07a45">' + esc_(ui.title) + ' · ' + esc_(P.id) + '</div>' +
      '<div style="font-family:' + SERIF + ';font-size:28px;line-height:1.2;margin-top:10px">' + esc_(P.address) + '</div>' +
      '<div style="font-size:13px;color:#6c737a;margin-top:6px">' + esc_(P.district + ', ' + P.town) + '</div></td></tr>' +
    '<tr><td style="padding:18px 36px 0;font-size:15px;line-height:1.65">' +
      '<p style="margin:0 0 14px">' + esc_(fill_(tr_(E.greeting, lang), vars)) + '</p>' +
      '<p style="margin:0 0 20px">' + fill_(tr_(E.intro[kind], lang), { id: esc_(vars.id), address: esc_(vars.address), days: vars.days }) + '</p></td></tr>' +
    '<tr><td style="padding:0 36px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e3ddd3;border-bottom:1px solid #e3ddd3"><tr>' +
      fig(ui.kAsking, fmtInt_(P.price, lang) + ' €', true) + fig(ui.kLeads, fmtInt_(model.leads.total, lang)) +
      fig(ui.kLastLead, fmtInt_(model.leads.daysSinceLast, lang)) + '</tr></table></td></tr>' +
    '<tr><td style="padding:22px 36px 8px;font-size:15px;line-height:1.65">' + priceHtml + '</td></tr>' +
    '<tr><td style="padding:14px 36px 30px;font-size:13px;line-height:1.6;color:#6c737a">' +
      fill_(tr_(E.closing, lang), { support: esc_(c.SUPPORT_EMAIL), team: esc_(tr_(c.TEAM_NAME, lang)) }) + '</td></tr>' +
    '<tr><td style="padding:16px 36px;border-top:1px solid #e3ddd3;font-size:11px;color:#9aa0a5">' + esc_(c.COMPANY_NAME) + ' · ' + esc_(tr_(c.TEAM_NAME, lang)) + '</td></tr>' +
    '</table></td></tr></table>';
  return { to: rc.to, cc: rc.cc.join(', '), bcc: rc.bcc.join(', '), subject: subject, html: html };
}
