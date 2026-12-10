// Builds the static demo in demo/: runs the real pipeline (src/*.gs) in Node with simulated Google services
// and the fictitious data, then writes what Apps Script would leave behind:
//   demo/reports/*.html  the interactive reports saved to Drive
//   demo/index.html      a control panel: request form, outbox (with e-mail previews), run log and execution log
// Open demo/index.html with a double click or publish the folder on GitHub Pages.
// Usage: node tools/build-demo.mjs
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadGas, runDaily, tabObjects } from './load-gas.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'demo');
rmSync(join(OUT, 'reports'), { recursive: true, force: true });
mkdirSync(join(OUT, 'reports'), { recursive: true });

// Snapshot of the form before the run, to show the status change
const ctx = loadGas();
const before = tabObjects(ctx, 'sheet-requests', 'Requests');
runDaily(ctx);
const after = tabObjects(ctx, 'sheet-requests', 'Requests');
const outbox = tabObjects(ctx, 'sheet-outbox', 'Outbox');
const runLog = tabObjects(ctx, 'sheet-outbox', 'Run log');
const files = Object.values(ctx.__SHIM.drive).filter(f => !f.folder && f.mime === 'text/html');
for (const f of files) writeFileSync(join(OUT, 'reports', f.name), f.content);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const table = (rows, cols, render = {}) => '<table><thead><tr>' + cols.map(c => `<th>${esc(c)}</th>`).join('') + '</tr></thead><tbody>' +
  rows.map((r, i) => '<tr>' + cols.map(c => `<td>${render[c] ? render[c](r[c], r, i) : esc(r[c])}</td>`).join('') + '</tr>').join('') + '</tbody></table>';

const STATUS = { pending: '#a07a45', 'in queue': '#17324a', done: '#4f6b57', 'not found': '#8f3b2e', sent: '#4f6b57', error: '#8f3b2e', yes: '#4f6b57', no: '#8f3b2e' };
const badge = s => `<span class="st"><i style="background:${STATUS[String(s).toLowerCase()] || '#9aa0a5'}"></i>${esc(s)}</span>`;
const kindLabel = k => (k === 'sweep' ? 'Proactive sweep' : 'Form request');
const LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x=".5" y=".5" width="39" height="39" fill="none" stroke="#1b232a"/><path d="M9 24c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0" fill="none" stroke="#a07a45" stroke-width="1.4"/><path d="M9 18c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0" fill="none" stroke="#1b232a" stroke-width="1.4"/></svg>';
const run = runLog[0] || {};
const sent = outbox.length, withheld = outbox.filter(r => r.price_published === 'no').length;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Brisa Homes · Market report automation</title>
<style>
:root{--ink:#1b232a;--navy:#17324a;--brass:#a07a45;--brass-soft:#d9c6a5;--paper:#f8f6f2;--muted:#6c737a;--faint:#9aa0a5;--line:#e3ddd3;--line-soft:#efeae2;
  --serif:"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;--sans:"Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif}
*{box-sizing:border-box}
body{margin:0;font:14px/1.6 var(--sans);color:var(--ink);background:var(--paper);-webkit-font-smoothing:antialiased}
.note-bar{background:var(--ink);color:#d8d4cc;font-size:12px;letter-spacing:.02em;padding:8px 48px}
.note-bar b{color:#fff;font-weight:500;letter-spacing:.14em;text-transform:uppercase;font-size:10.5px;margin-right:12px}
.page{max-width:1240px;margin:0 auto;background:#fff;min-height:100vh;padding:0 48px 64px;box-shadow:0 0 0 1px var(--line-soft)}
.mast{display:flex;justify-content:space-between;align-items:center;padding:26px 0 18px;border-bottom:1px solid var(--ink)}
.brand{display:flex;align-items:center;gap:14px}.brand svg{width:38px;height:38px}
.wm{font-family:var(--serif);font-size:19px;letter-spacing:.32em;text-transform:uppercase;line-height:1}
.wm small{display:block;font-family:var(--sans);font-size:9.5px;letter-spacing:.34em;color:var(--muted);margin-top:6px}
.mast nav{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted);display:flex;gap:26px}
.mast nav a{color:inherit;text-decoration:none}.mast nav a:hover{color:var(--ink)}
.hero{display:grid;grid-template-columns:1fr auto;gap:30px;align-items:end;padding:46px 0 30px}
.eyebrow{font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:var(--brass);margin:0 0 12px}
h1{font-family:var(--serif);font-weight:400;font-size:40px;line-height:1.12;margin:0;max-width:28ch}
.hero p{color:var(--muted);max-width:66ch;margin:14px 0 0;font-size:15px}
.hero .when{text-align:right;font-size:12px;color:var(--muted)}.hero .when b{display:block;font-family:var(--serif);font-weight:400;font-size:17px;color:var(--ink)}
.strip{display:grid;grid-template-columns:repeat(5,1fr);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.fig{padding:18px 20px 18px 0}.fig+.fig{padding-left:20px;border-left:1px solid var(--line)}
.fig .l{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.fig .v{font-family:var(--serif);font-size:30px;margin-top:4px;font-variant-numeric:lining-nums}
.flow{display:grid;grid-template-columns:repeat(5,1fr);margin:34px 0 8px;border-top:1px solid var(--line)}
.flow div{padding:18px 22px 6px 0}.flow div+div{padding-left:22px;border-left:1px solid var(--line-soft)}
.flow .n{font-family:var(--serif);color:var(--brass);font-size:13px;letter-spacing:.1em}
.flow b{display:block;font-family:var(--serif);font-weight:400;font-size:18px;margin:4px 0 6px}
.flow span{font-size:13px;color:var(--muted);line-height:1.55;display:block}
section{display:grid;grid-template-columns:230px 1fr;gap:40px;padding:40px 0;border-bottom:1px solid var(--line)}
section>header .num{font-family:var(--serif);font-size:13px;color:var(--brass);letter-spacing:.1em}
section>header h2{font-family:var(--serif);font-weight:400;font-size:24px;line-height:1.2;margin:6px 0 0}
section>header p{font-size:12.5px;color:var(--muted);margin:10px 0 0}
table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums;border-top:1px solid var(--ink)}
th{font-weight:500;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);text-align:left;padding:10px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:10px;border-bottom:1px solid var(--line-soft);vertical-align:top}
td.num,th.num{text-align:right}
.st{display:inline-flex;align-items:center;gap:7px;white-space:nowrap}.st i{width:7px;height:7px;border-radius:50%}
.arrow{color:var(--faint);padding:0 8px}
.mailbox{display:grid;grid-template-columns:380px 1fr;border-top:1px solid var(--ink)}
.list{border-right:1px solid var(--line);max-height:760px;overflow:auto}
.list button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line-soft);background:#fff;padding:14px 18px 14px 0;cursor:pointer;font:inherit;color:inherit;border-left:2px solid transparent;padding-left:16px}
.list button:hover{background:var(--paper)}
.list button.on{border-left-color:var(--brass);background:var(--paper)}
.list .top{display:flex;justify-content:space-between;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.list .subj{font-family:var(--serif);font-size:16px;margin:4px 0 2px;line-height:1.3}
.list .to{font-size:12px;color:var(--muted)}
.list .meta{font-size:12px;color:var(--muted);margin-top:6px;display:flex;gap:14px;flex-wrap:wrap}
.list a{color:var(--navy);text-decoration:none;border-bottom:1px solid var(--brass-soft)}
.viewer{padding:0 0 0 28px}
.headers{font-size:12.5px;color:var(--muted);padding:14px 0;border-bottom:1px solid var(--line-soft);line-height:1.8}
.headers b{color:var(--ink);font-weight:500;display:inline-block;width:86px}
iframe{width:100%;height:700px;border:0;display:block;margin-top:14px}
pre{margin:0;background:var(--paper);border:1px solid var(--line);padding:16px 18px;font:12px/1.7 Consolas,"SFMono-Regular",Menlo,monospace;color:var(--ink);overflow:auto}
footer{display:flex;justify-content:space-between;padding-top:24px;font-size:11.5px;color:var(--muted)}
@media(max-width:900px){.page{padding:0 20px 40px}.note-bar{padding:8px 20px}.hero,section,.mailbox{grid-template-columns:1fr}.strip,.flow{grid-template-columns:1fr 1fr}.mast nav{display:none}.viewer{padding:0}.list{border-right:0}}
</style></head><body>
<div class="note-bar"><b>Demonstration</b>Fictitious company, people and data. Generated by running the production code in Node with simulated Google services.</div>
<div class="page">
<div class="mast"><div class="brand">${LOGO}<div class="wm">Brisa<small>Homes</small></div></div>
<nav><a href="#requests">Requests</a><a href="#outbox">Outbox</a><a href="#runlog">Run log</a><a href="#log">Execution log</a></nav></div>

<div class="hero"><div><p class="eyebrow">Market report automation · Operations</p><h1>Every listing, studied against its market every morning</h1>
<p>Form requests and listings without enquiries on day 20, 31, 61… are studied against comparable homes, turned into an interactive report and delivered to the agent and their team lead before the working day starts.</p></div>
<div class="when">Daily run<b>7 December 2026 · 09:00</b>Batch ${esc(run.run_id || '')}</div></div>

<div class="strip">
  <div class="fig"><div class="l">Form requests</div><div class="v">${run.form_jobs ?? 0}</div></div>
  <div class="fig"><div class="l">Proactive sweep</div><div class="v">${run.sweep_jobs ?? 0}</div></div>
  <div class="fig"><div class="l">Reports queued</div><div class="v">${sent}</div></div>
  <div class="fig"><div class="l">Price withheld</div><div class="v">${withheld}</div></div>
  <div class="fig"><div class="l">Errors</div><div class="v">${run.errors ?? 0}</div></div>
</div>

<div class="flow">
  <div><span class="n">01</span><b>Request</b><span>Agent form, or the daily sweep of listings without enquiries.</span></div>
  <div><span class="n">02</span><b>Data</b><span>One warehouse load a day: portfolio, enquiries, portal statistics, market feed, closings.</span></div>
  <div><span class="n">03</span><b>Study</b><span>Comparables engine: duplicates merged, weighted similarity, size elasticity, confidence.</span></div>
  <div><span class="n">04</span><b>Report</b><span>Interactive HTML in English or Spanish, saved to a dated Drive folder.</span></div>
  <div><span class="n">05</span><b>Delivery</b><span>Outbox row; n8n sends it with Gmail and closes the request.</span></div>
</div>

<section id="requests"><header><div class="num">01</div><h2>Request form</h2><p>Status before and after the run. Requests move to “In queue”; n8n marks them “Done” once the e-mail is delivered.</p></header>
<div>${table(after.map((r, i) => ({ ...r, Change: badge(before[i].Status) + (before[i].Status !== r.Status ? '<span class="arrow">→</span>' + badge(r.Status) : '') })),
  ['Timestamp', 'Agent email', 'Property ID', 'Language', 'Reason', 'Change'], { Change: v => v })}</div></section>

<section id="outbox"><header><div class="num">02</div><h2>Outbox</h2><p>One row per e-mail, read by n8n. Select a message to preview it exactly as the agent receives it; the report is attached.</p></header>
<div class="mailbox"><div class="list">${outbox.map((r, i) => `<button data-i="${i}" class="${i ? '' : 'on'}"><div class="top"><span>${kindLabel(r.kind)} · ${esc(r.lang.toUpperCase())}</span>${badge(r.status)}</div>
<div class="subj">${esc(r.subject)}</div><div class="to">${esc(r.to)}</div>
<div class="meta"><span>Price analysis: ${r.price_published === 'yes' ? 'published' : 'withheld'}</span><a href="reports/${esc(r.file_name)}" target="_blank">Open report</a></div></button>`).join('')}</div>
<div class="viewer"><div class="headers" id="hdr"></div><iframe id="mail" title="E-mail preview"></iframe></div></div></section>

<section id="runlog"><header><div class="num">03</div><h2>Run log</h2><p>One row per daily run, with the warehouse bytes processed and their cost.</p></header>
<div>${table(runLog, Object.keys(run))}</div></section>

<section id="log"><header><div class="num">04</div><h2>Execution log</h2><p>What Apps Script writes to its log during the run.</p></header>
<div><pre>${esc(ctx.LOG_LINES_.join('\n'))}</pre></div></section>

<footer><span>Brisa Homes is a fictitious company. All names, addresses and figures are invented.</span><span>© 2026 Jon Ander Iglesias</span></footer>
</div>
<script>
const MAILS = ${JSON.stringify(outbox.map(r => ({ html: r.body_html, to: r.to, cc: r.cc, subject: r.subject, file: r.file_name }))).replace(/</g, '\\u003c')};
const e = s => String(s || '—').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function show(i){const m=MAILS[i];document.getElementById('mail').srcdoc='<body style="margin:0">'+m.html+'</body>';
  document.getElementById('hdr').innerHTML='<div><b>To</b>'+e(m.to)+'</div><div><b>Cc</b>'+e(m.cc)+'</div><div><b>Subject</b>'+e(m.subject)+'</div><div><b>Attachment</b>'+e(m.file)+'</div>';
  document.querySelectorAll('.list button').forEach(b=>b.classList.toggle('on',+b.dataset.i===i));}
document.querySelector('.list').addEventListener('click',ev=>{if(ev.target.closest('a'))return;const b=ev.target.closest('button');if(b)show(+b.dataset.i);});
show(0);
</script></body></html>`;
writeFileSync(join(OUT, 'index.html'), html);
console.log(`demo/index.html + ${files.length} reports in demo/reports/`);
