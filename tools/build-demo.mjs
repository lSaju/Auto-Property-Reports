// Builds the static demo in demo/: runs the real pipeline (src/*.gs) in Node with simulated Google services
// and the fictitious data, then writes what Apps Script would leave behind:
//   demo/reports/*.html  the interactive reports saved to Drive
//   demo/index.html      the entry page: what this is, where to look, the reports, the e-mails and the daily run
// Open demo/index.html with a double click or publish the folder on GitHub Pages.
// Usage: node tools/build-demo.mjs
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadGas, runDaily, tabObjects } from './load-gas.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'demo');
rmSync(join(OUT, 'reports'), { recursive: true, force: true });
mkdirSync(join(OUT, 'reports'), { recursive: true });

// Snapshot of the form before the run, to show the status change
// The demo's listing URLs are fictitious: no "View" links that lead nowhere
const ctx = loadGas({ config: { LISTING_LINKS: false } });
const before = tabObjects(ctx, 'sheet-requests', 'Requests');
runDaily(ctx);
// The execution log of the run itself (what follows only reads data for the gallery)
const LOG = ctx.LOG_LINES_.slice();
const after = tabObjects(ctx, 'sheet-requests', 'Requests');
const outbox = tabObjects(ctx, 'sheet-outbox', 'Outbox');
const runLog = tabObjects(ctx, 'sheet-outbox', 'Run log');
const files = Object.values(ctx.__SHIM.drive).filter(f => !f.folder && f.mime === 'text/html');
for (const f of files) writeFileSync(join(OUT, 'reports', f.name), f.content);

// What each report shows, in plain words, for the gallery
const idx = ctx.indexData_(ctx.loadDailyData_());
const reports = outbox.map((r, i) => {
  const m = ctx.buildReportModel_(r.property_id, idx, { lang: r.lang });
  // A withheld price shows the report's own reason (the same one the report and the e-mail give)
  const tier = m.price.published ? ctx.PRICE_TIERS[m.price.tier - 1].label.en : 'No automatic price analysis';
  const dev = m.price.published ? ctx.signOf_(m.price.deviation) + Math.abs(100 * m.price.deviation).toFixed(1) + '% vs market' : ctx.capital_(ctx.tr_(m.price.reason, 'en'));
  return { ...r, i, m, tier, dev, color: m.price.published ? ctx.PRICE_TIERS[m.price.tier - 1].color : '#9aa0a5',
    rec: m.texts.en.recommendation, why: r.kind === 'sweep' ? `Sent automatically: ${m.leads.daysSinceLast} days without enquiries` : 'Requested by the agent through the form' };
});

// Sheets hands back real dates for date-looking cells (the form's Timestamp): shown in office time, as the sheet shows them
const isDate = v => Object.prototype.toString.call(v) === '[object Date]';
const MADRID = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const cell = v => isDate(v) ? MADRID.format(v) : v;
const esc = s => String(cell(s) ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// A labelled, focusable region: a wide table scrolls inside it, also with the keyboard
const table = (rows, cols, render = {}, num = [], label = '', cls = '') => '<p class="swipe">Swipe sideways to see every column.</p><div class="tbl ' + cls + '" tabindex="0" role="region" aria-label="' + label + '"><table><thead><tr>' + cols.map(c => `<th scope="col" class="${num.includes(c) ? 'num' : ''}">${esc(c)}</th>`).join('') + '</tr></thead><tbody>' +
  rows.map((r, i) => '<tr>' + cols.map(c => `<td class="${num.includes(c) ? 'num' : ''}" data-c="${esc(c)}">${render[c] ? render[c](r[c], r, i) : esc(r[c])}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
const STATUS = { pending: '#a07a45', 'in queue': '#17324a', done: '#4f6b57', 'not found': '#8f3b2e', sent: '#4f6b57', error: '#8f3b2e' };
const badge = s => `<span class="st"><i style="background:${STATUS[String(s).toLowerCase()] || '#9aa0a5'}"></i>${esc(s)}</span>`;
const LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x=".5" y=".5" width="39" height="39" fill="none" stroke="#fff" stroke-opacity=".7"/><path d="M9 24c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0" fill="none" stroke="#d9c6a5" stroke-width="1.4"/><path d="M9 18c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0" fill="none" stroke="#fff" stroke-width="1.4"/></svg>';
const run = runLog[0] || {};
// The page is in English: the first card opens an English report of a flat clearly above the market (what the card describes)
const featured = reports.find(r => r.lang === 'en' && r.m.property.type === 'flat' && r.m.price.published && r.m.price.tier >= 7) || reports.find(r => r.lang === 'en') || reports[0];
// Links to GitHub (GitHub Pages would download .gs files and has no folder listings)
const GH = 'https://github.com/lSaju/Auto-Property-Reports/';
const TESTS = (readFileSync(join(ROOT, 'tests', 'run.mjs'), 'utf8').match(/^\s*test\(/gm) || []).length;
const REPO = [
  ['README.md', GH + '#readme', 'Overview, impact and how it works'],
  ['docs/ARCHITECTURE.md', GH + 'blob/main/docs/ARCHITECTURE.md', 'Daily run, criteria, data schema, deployment'],
  ['src/Comparables.gs', GH + 'blob/main/src/Comparables.gs', 'Comparables engine (market price per m² and reliability)'],
  ['src/Analysis.gs', GH + 'blob/main/src/Analysis.gs', 'Rules that write each paragraph, the evidence and the next steps'],
  ['src/Pipeline.gs', GH + 'blob/main/src/Pipeline.gs', 'Daily run: requests, sweep, batches, recovery, outbox, run log'],
  ['src/Email.gs', GH + 'blob/main/src/Email.gs', 'Recipients, e-mail body and talking points for the agent'],
  ['src/ReportClient.html', GH + 'blob/main/src/ReportClient.html', 'Interactive report: scenarios, simulator, map, recalculation'],
  ['n8n/', GH + 'tree/main/n8n', 'Workflows that send the e-mails and import portal data'],
  ['tests/run.mjs', GH + 'blob/main/tests/run.mjs', TESTS + ' automated tests'],
];

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="only light">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' fill='%2317324a'/%3E%3Cpath d='M9 24c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0' fill='none' stroke='%23d9c6a5' stroke-width='2'/%3E%3Cpath d='M9 18c3.7-3.6 7.3-3.6 11 0s7.3 3.6 11 0' fill='none' stroke='%23fff' stroke-width='2'/%3E%3C/svg%3E">
<title>Brisa Homes · Automated market reports · Demo</title>
<meta name="description" content="Interactive demo of an automated market-report system for a real-estate agency: open a sample owner report, the e-mails agents receive and the daily run that produces them. Fictitious data.">
<link rel="canonical" href="https://lsaju.github.io/Auto-Property-Reports/demo/">
<meta property="og:type" content="website"><meta property="og:site_name" content="Auto-Property-Reports"><meta property="og:locale" content="en_GB"><meta property="og:title" content="Automated market reports for a real-estate agency · Demo">
<meta property="og:description" content="Owner-ready market reports produced every morning from the agency's own data: price against similar homes, buyer interest, visibility and next steps. Fictitious data.">
<meta property="og:url" content="https://lsaju.github.io/Auto-Property-Reports/demo/"><meta property="og:image" content="https://lsaju.github.io/Auto-Property-Reports/assets/og-image.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="First page of a sample market report: price against similar homes, enquiries and next steps">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="https://lsaju.github.io/Auto-Property-Reports/assets/og-image.png"><meta name="twitter:image:alt" content="First page of a sample market report: price against similar homes, enquiries and next steps">
<style>
:root{color-scheme:only light;--ink:#1b232a;--navy:#17324a;--navy-soft:#e8edf2;--brass:#a07a45;--brass-soft:#e9dcc6;--brass-bg:#f7f1e7;--paper:#f3f0ea;--tile:#faf8f4;--muted:#5f676e;--faint:#6b7177;--brass-ink:#7f5f33;--line:#e2dcd2;--line-soft:#eee9e1;--r:6px;
  --serif:"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;--sans:"Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
.skip{position:absolute;left:-9999px;top:8px;background:#fff;color:var(--navy);padding:8px 14px;border-radius:3px;z-index:10}.skip:focus{left:12px}
body{margin:0;font:15px/1.6 var(--sans);color:var(--ink);background:var(--paper);-webkit-font-smoothing:antialiased}
a{color:var(--navy)}
.top{background:var(--navy);color:#fff}
.top .in{max-width:1160px;margin:0 auto;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;gap:20px}
.brand{display:flex;align-items:center;gap:14px}.brand svg{width:36px;height:36px}
.wm{font-family:var(--serif);font-size:18px;letter-spacing:.32em;text-transform:uppercase;line-height:1}
.wm small{display:block;font-family:var(--sans);font-size:9px;letter-spacing:.34em;color:rgba(255,255,255,.65);margin-top:6px}
nav{display:flex;gap:6px;flex-wrap:wrap}
nav a{color:#fff;text-decoration:none;font-size:12px;letter-spacing:.08em;text-transform:uppercase;padding:7px 12px;border:1px solid rgba(255,255,255,.25);border-radius:3px}
nav a:hover{background:rgba(255,255,255,.1)}
.demo-note{background:var(--brass-bg);border-bottom:1px solid var(--brass-soft);font-size:13px;color:var(--ink)}
.demo-note .in{max-width:1160px;margin:0 auto;padding:9px 28px}
main{max-width:1160px;margin:0 auto;padding:30px 28px 60px}
.hero{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:38px 40px;display:grid;grid-template-columns:1.25fr 1fr;gap:40px;align-items:center}
.eyebrow{font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:var(--brass-ink);margin:0 0 10px}
h1{font-family:var(--serif);font-weight:400;font-size:38px;line-height:1.15;margin:0 0 14px}
.hero p{color:var(--muted);margin:0 0 12px;font-size:15.5px}
.facts{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fact{background:var(--tile);border:1px solid var(--line-soft);border-radius:var(--r);padding:14px;text-align:center}
.fact .v{font-family:var(--serif);font-size:26px;line-height:1.1}
.fact .l{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-top:6px}
h2{font-family:var(--serif);font-weight:400;font-size:26px;margin:44px 0 4px}
.sub{color:var(--muted);margin:0 0 18px}
.start{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.card{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:24px 24px 22px;display:flex;flex-direction:column;text-decoration:none;color:inherit;transition:border-color .15s,box-shadow .15s}
a.card:hover{border-color:var(--brass);box-shadow:0 6px 18px rgba(27,35,42,.07)}
.card .step{width:30px;height:30px;border-radius:50%;background:var(--navy);color:#fff;font-family:var(--serif);display:flex;align-items:center;justify-content:center;margin-bottom:14px}
.card h3{font-family:var(--serif);font-weight:400;font-size:20px;margin:0 0 6px}
.card p{color:var(--muted);font-size:14px;margin:0 0 14px;flex:1}
.card .go{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--brass-ink);font-weight:600}
.card .who{font-size:12px;color:var(--muted);margin-top:6px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr));gap:16px}
.rep{background:#fff;border:1px solid var(--line);border-radius:var(--r);overflow:hidden;display:flex;flex-direction:column}
.rep .head{background:var(--navy);color:#fff;padding:16px 20px}
.rep .head .id{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--brass-soft)}
.rep .head .addr{font-family:var(--serif);font-size:19px;font-weight:400;margin:2px 0 0;line-height:1.3}
.rep .head .loc{font-size:12.5px;color:rgba(255,255,255,.7)}
.rep .body{padding:16px 20px;flex:1}
.rep .tier{display:flex;align-items:center;gap:9px;font-family:var(--serif);font-size:18px}
.rep .tier i{width:11px;height:11px;border-radius:2px;flex:none}
.rep .dev{font-size:13px;color:var(--muted);margin:2px 0 10px}
.rep .why{font-size:12.5px;color:var(--muted);border-top:1px solid var(--line-soft);padding-top:10px}
.rep .rec{font-size:13.5px;margin:0 0 10px}
.rep .foot{display:flex;gap:8px;padding:0 20px 18px}
.btn{display:inline-block;white-space:nowrap;text-decoration:none;font-size:12px;letter-spacing:.08em;text-transform:uppercase;padding:8px 14px;border-radius:3px;border:1px solid var(--navy);color:var(--navy);background:#fff;cursor:pointer;font-family:inherit}
.btn.primary{background:var(--navy);color:#fff}
.btn:hover{opacity:.88}
.panel{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:24px 28px}
.mailbox{display:grid;grid-template-columns:360px 1fr;gap:0;border:1px solid var(--line);border-radius:var(--r);overflow:hidden;background:#fff}
.list{border-right:1px solid var(--line);max-height:780px;overflow:auto}
.list .more{position:sticky;bottom:0;background:linear-gradient(rgba(255,255,255,0),#fff 45%);padding:18px 18px 10px;font-size:12px;color:var(--muted);text-align:center}
.list button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line-soft);background:#fff;padding:14px 18px;cursor:pointer;font:inherit;color:inherit;border-left:3px solid transparent}
.list button:hover{background:var(--tile)}.list button.on{border-left-color:var(--brass);background:var(--tile)}
.list .k{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.list .s{font-family:var(--serif);font-size:15.5px;line-height:1.3;margin:4px 0 2px}
.list .t{font-size:12px;color:var(--muted)}
.viewer{background:var(--paper)}
.hdrs{background:#fff;border-bottom:1px solid var(--line);font-size:12.5px;padding:12px 20px;line-height:1.8;color:var(--muted)}
.hdrs div{display:grid;grid-template-columns:92px minmax(0,1fr)}.hdrs span{overflow-wrap:break-word}
.hdrs b{color:var(--ink);font-weight:600}
iframe{width:100%;height:720px;border:0;display:block}
@media(max-width:600px){.hero{padding:24px 20px;gap:24px}.hdrs div{grid-template-columns:82px minmax(0,1fr)}.fact{padding:14px 8px}.fact .l{letter-spacing:.04em}.tbl.log th,.tbl.log td{padding-left:9px;padding-right:9px}.tbl.log td{font-size:12px}}
.flow{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:18px}
.flow div{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:16px}
.flow .n{width:26px;height:26px;border-radius:50%;background:var(--brass-bg);border:1px solid var(--brass-soft);color:var(--brass-ink);font-family:var(--serif);display:flex;align-items:center;justify-content:center;font-size:13px}
.flow b{display:block;font-family:var(--serif);font-weight:400;font-size:17px;margin:8px 0 4px}
.flow span{font-size:13px;color:var(--muted);line-height:1.5;display:block}
.tiles{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:0 0 18px}
.tile{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:16px;text-align:center}
.tile .v{font-family:var(--serif);font-size:28px;line-height:1.1}.tile .l{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-top:6px}
.tbl{border:1px solid var(--line);border-radius:var(--r);overflow:auto;background:#fff;margin-bottom:18px}
table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}
th{background:#f4f1ec;font-weight:600;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);text-align:left;padding:11px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:10px 12px;border-bottom:1px solid var(--line-soft);vertical-align:top}
tbody tr:nth-child(even) td{background:#fcfbf9}
.num{text-align:right}
.st{display:inline-flex;align-items:center;gap:7px;white-space:nowrap}.st i{width:8px;height:8px;border-radius:50%}
.arrow{color:var(--muted);padding:0 8px}
.tbl.log td{white-space:nowrap}
.tbl td[data-c=subject]{min-width:240px}.tbl td[data-c=property_id],.tbl td[data-c=kind],.tbl td[data-c="Property ID"],.tbl td[data-c=Timestamp]{white-space:nowrap}
.tbl:focus-visible{outline:2px solid var(--brass);outline-offset:2px}
.swipe{display:none;font-size:12px;color:var(--muted);margin:0 0 6px}.swipe.on{display:block}
.fact .v{white-space:nowrap}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.list button:focus-visible,.btn:focus-visible,a:focus-visible{outline:2px solid var(--brass);outline-offset:2px}
h3.mini{font-family:var(--serif);font-weight:400;font-size:19px;margin:26px 0 4px}
p.mini{color:var(--muted);font-size:13.5px;margin:0 0 12px}
pre{margin:0;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;font:12px/1.7 Consolas,"SFMono-Regular",Menlo,monospace;overflow:auto}
.map{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.map a{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;text-decoration:none;color:inherit}
.map a:hover{border-color:var(--brass)}
.map code{font-size:12.5px;color:var(--navy);font-weight:600}.map span{display:block;font-size:13px;color:var(--muted);margin-top:2px}
footer{max-width:1160px;margin:0 auto;padding:0 28px 40px;display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}
@media(max-width:1040px){th,td{padding-left:8px;padding-right:8px}th{letter-spacing:.02em}.tbl td{font-size:12px}}
@media(max-width:900px){.hero,.start,.mailbox,.map{grid-template-columns:1fr}.flow,.tiles{grid-template-columns:1fr 1fr}.list{border-right:0;border-bottom:1px solid var(--line)}.top .in{flex-wrap:wrap}}
</style></head><body>
<a class="skip" href="#start">Skip to the demo</a>
<header class="top"><div class="in"><div class="brand">${LOGO}<div class="wm">Brisa<small>Homes</small></div></div>
<nav aria-label="Sections"><a href="#start">Start here</a><a href="#reports">Reports</a><a href="#emails">E-mails</a><a href="#run">Daily run</a><a href="#code">Code</a></nav></div></header>
<div class="demo-note"><div class="in"><b>Demo with fictitious data.</b> Brisa Homes, its people, addresses and figures are invented. Everything on this page was produced by running the real code of this repository: it is an example of the daily run of ${ctx.longDate_(ctx.isoDate_(ctx.todayMs_()), 'en')}. <a href="${GH}blob/main/README.es.md" hreflang="es" lang="es">README en español</a></div></div>
<main>

<section class="hero" aria-labelledby="what">
<div><p class="eyebrow">Automated market reports for a real-estate agency</p>
<h1 id="what">Every morning, each property that needs it gets a clear market report</h1>
<p>The system decides which properties need attention (an agent asked for it, or the listing has had no enquiries for 20, 31, 61… days), compares each one with similar homes nearby, and writes a report the owner can understand: is the price right, is there interest, is the listing visible, and what to do next.</p>
<p>Each report shows the owner, with evidence from their own area, what would happen at other prices: how many similar homes ask less, which buyer searches they appear in and, where the area has enough evidence, how long homes priced like theirs took to sell. The agent receives it by e-mail with talking points for the conversation.</p></div>
<div class="facts">
  <div class="fact"><div class="v">${reports.length}</div><div class="l">Reports in this run</div></div>
  <div class="fact"><div class="v">${run.form_jobs ?? 0} + ${run.sweep_jobs ?? 0}</div><div class="l">Requested + automatic</div></div>
  <div class="fact"><div class="v">${idx.raw.properties.length}</div><div class="l">Properties monitored</div></div>
  <div class="fact"><div class="v">EN · ES</div><div class="l">Languages</div></div>
</div></section>

<h2 id="start">Start here</h2><p class="sub">Three things to look at, in order. Each takes about a minute.</p>
<div class="start">
  <a class="card" href="reports/${esc(featured.file_name)}" target="_blank" aria-labelledby="c1" aria-describedby="c1d"><div class="step">1</div><h3 id="c1"><span class="sr">Opens in a new tab: </span>Read a report as the owner sees it</h3>
    <p id="c1d">A flat priced clearly above the market. Start with “At a glance”, then section 5, “What would happen at other prices?”. Move the price simulator, and click a home on the map to leave it out and see the market price recalculate. Agents can adjust the wording first: add <code>#edit</code> to the address (demo key: <code>change-me</code>).</p><span class="go">Open sample report ↗</span><span class="who">Best for everyone</span></a>
  <a class="card" href="#emails"><div class="step">2</div><h3>See the e-mail the agent receives</h3>
    <p>Each report arrives by e-mail with the key figures and the report attached. Some are requested by agents; others are sent automatically when a listing stalls.</p><span class="go">View e-mails ↓</span><span class="who">Best for business readers</span></a>
  <a class="card" href="#run"><div class="step">3</div><h3>See how the daily run works</h3>
    <p>The request form before and after, the outbox read by the mailer, the run log with its cost, and the execution log.</p><span class="go">View the daily run ↓</span><span class="who">Best for technical readers</span></a>
</div>

<h2 id="reports">All reports from this run</h2><p class="sub">Today ${reports.length} of the ${idx.raw.properties.length} properties in the portfolio got a report: ${run.form_jobs ?? 0} requested by agents and ${run.sweep_jobs ?? 0} sent automatically because the listing had stalled. Open any of them; they also work offline and print to PDF.</p>
<div class="gallery">${reports.map(r => `<article class="rep"><div class="head"><div class="id">${esc(r.property_id)} · ${esc(r.lang.toUpperCase())}</div><h3 class="addr">${esc(r.m.property.address)}</h3><div class="loc">${esc(r.m.property.district)}, ${esc(r.m.property.town)} · ${esc(r.m.property.area)} m²</div></div>
<div class="body"><div class="tier"><i style="background:${r.color}"></i>${esc(r.tier)}</div><div class="dev">${esc(r.dev)}</div><p class="rec">${esc(r.rec)}</p><div class="why">${esc(r.why)}</div></div>
<div class="foot"><a class="btn primary" href="reports/${esc(r.file_name)}" target="_blank" aria-label="Open report ${esc(r.property_id)} (${esc(r.lang.toUpperCase())}, opens in a new tab)">Open report</a><button class="btn" data-mail="${r.i}" aria-label="See e-mail for ${esc(r.property_id)}">See e-mail</button></div></article>`).join('')}</div>

<h2 id="emails">E-mails sent to agents</h2><p class="sub">One e-mail per report, written by Apps Script into an outbox and sent by n8n through Gmail. Select any of the ${outbox.length} to preview it.</p>
<div class="mailbox"><div class="list" role="group" aria-label="E-mails">${outbox.map((r, i) => `<button data-i="${i}" class="${i ? '' : 'on'}"${i ? '' : ' aria-current="true"'}><div class="k">${r.kind === 'sweep' ? 'Automatic · no enquiries' : 'Requested by agent'} · ${esc(r.lang.toUpperCase())}</div><div class="s">${esc(r.subject)}</div><div class="t">To ${esc(r.to)}</div></button>`).join('')}<div class="more" id="more" aria-hidden="true">${outbox.length} e-mails · scroll the list for more</div></div>
<div class="viewer"><div class="hdrs" id="hdr"></div><iframe id="mail" title="E-mail preview" sandbox="allow-same-origin"></iframe></div></div>

<h2 id="run">The daily run</h2><p class="sub">What happens every morning between 9 and 10 (office time), and what it leaves behind.</p>
<div class="flow">
  <div><span class="n">1</span><b>Choose</b><span>Agent requests from the form, plus listings reaching day 20, 31, 61… without enquiries.</span></div>
  <div><span class="n">2</span><b>Load data</b><span>One warehouse load a day (six queries): portfolio, enquiries, portal statistics, market listings, sales.</span></div>
  <div><span class="n">3</span><b>Compare</b><span>Similar homes found and weighted; duplicates across portals merged; reliability measured.</span></div>
  <div><span class="n">4</span><b>Write</b><span>One interactive report per property, in the agent’s language, saved to a dated folder.</span></div>
  <div><span class="n">5</span><b>Deliver</b><span>E-mail queued; n8n sends it, marks it sent and closes the request.</span></div>
</div>
<div class="tiles">
  <div class="tile"><div class="v">${run.form_jobs ?? 0}</div><div class="l">Agent requests</div></div>
  <div class="tile"><div class="v">${run.sweep_jobs ?? 0}</div><div class="l">Automatic</div></div>
  <div class="tile"><div class="v">${run.reports ?? 0}</div><div class="l">Reports queued</div></div>
  <div class="tile"><div class="v">${run.price_not_published ?? 0}</div><div class="l">Price withheld</div></div>
  <div class="tile"><div class="v">${run.errors ?? 0}</div><div class="l">Errors</div></div>
</div>
<h3 class="mini">Request form</h3><p class="mini">Status before and after the run. Requests move to “In queue”; the mailer marks them “Done” once the e-mail is sent.</p>
${table(after.map((r, i) => ({ ...r, Status: badge(before[i].Status) + (before[i].Status !== r.Status ? '<span class="arrow">→</span>' + badge(r.Status) : '') })),
  ['Timestamp', 'Email address', 'Property ID', 'Language', 'Reason', 'Status'], { Status: v => v }, [], 'Request form')}
<h3 class="mini">Outbox</h3><p class="mini">The sheet the mailer reads. Status changes to SENT once delivered.</p>
${table(outbox, ['kind', 'property_id', 'lang', 'to', 'cc', 'subject', 'price_published', 'status'], { status: badge }, [], 'Outbox', 'wide')}
<h3 class="mini">Run log</h3><p class="mini">One row per daily run (this run’s row is shown as a list), in office time, including the warehouse data processed and its cost. The demo reads sample data, so it processes 0 bytes, and it runs in a few seconds, so “started” and “finished” are almost the same. A real portfolio of a few hundred listings processes 2–3 GB a day: about 1–2 cents at on-demand prices, and $0 while the month stays inside BigQuery’s free 1 TB.</p>
${table(Object.keys(run).map(k => ({ Column: k, Value: run[k] })), ['Column', 'Value'], {}, ['Value'], 'Run log', 'log')}
<h3 class="mini">Execution log</h3><p class="mini">What Apps Script writes to its log during the run.</p>
<pre tabindex="0" role="region" aria-label="Execution log">${esc(LOG.join('\n'))}</pre>

<h2 id="code">Where things are in the code</h2><p class="sub">For technical reviewers and AI assistants. A plain-text map is also in <a href="${GH}blob/main/llms.txt">llms.txt</a>.</p>
<div class="map">${REPO.map(([name, href, what]) => `<a href="${href}"><code>${esc(name)}</code><span>${esc(what)}</span></a>`).join('')}</div>
</main>
<footer><span>Brisa Homes is a fictitious company. All names, addresses and figures are invented.</span><span>© 2026 Jon Ander Iglesias</span></footer>
<script>
const MAILS = ${JSON.stringify(outbox.map(r => ({ html: r.body_html, to: r.to, cc: r.cc, subject: r.subject, file: r.file_name }))).replace(/</g, '\\u003c')};
const e = s => String(s || '—').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const at=s=>s.replace(/@/g,'<wbr>@');
// The preview grows to the e-mail's height (the frame runs no scripts: same origin only lets this page measure it)
const fr=document.getElementById('mail');
const list=document.querySelector('.list'),more=document.getElementById('more'),wide=()=>!matchMedia('(max-width:900px)').matches;
// The list is as tall as the preview beside it, so no e-mail hides below a short preview; the hint goes at the end of the list
const fit=()=>{list.style.maxHeight=wide()?Math.max(480,document.querySelector('.viewer').offsetHeight)+'px':'420px';more.style.display=list.scrollHeight-list.scrollTop-list.clientHeight>4?'':'none';};
list.addEventListener('scroll',fit,{passive:true});addEventListener('resize',fit);
// The swipe hint only above a table that really scrolls
const swipe=()=>document.querySelectorAll('.swipe').forEach(p=>{const t=p.nextElementSibling;p.classList.toggle('on',t.scrollWidth>t.clientWidth+1);});
addEventListener('resize',swipe);swipe();
fr.addEventListener('load',()=>{try{const d=fr.contentDocument;if(d&&d.body)fr.style.height=Math.max(400,d.documentElement.scrollHeight)+'px';}catch(x){}fit();});
function show(i){const m=MAILS[i];fr.srcdoc='<body style="margin:0">'+m.html+'</body>';
  document.getElementById('hdr').innerHTML=[['To',at(e(m.to))],['Cc',at(e(m.cc))],['Subject',e(m.subject)],['Attachment',e(m.file).replace(/_/g,'_<wbr>')]].map(x=>'<div><b>'+x[0]+'</b><span>'+x[1]+'</span></div>').join('');
  document.querySelectorAll('.list button').forEach(b=>{const on=+b.dataset.i===i;b.classList.toggle('on',on);if(on)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});}
document.querySelector('.list').addEventListener('click',ev=>{const b=ev.target.closest('button');if(b)show(+b.dataset.i);});
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
// On a phone the list sits above the preview: go straight to the e-mail itself
document.querySelectorAll('[data-mail]').forEach(b=>b.addEventListener('click',()=>{const i=+b.dataset.mail,narrow=matchMedia('(max-width:900px)').matches;show(i);
  const sel=document.querySelector('.list button[data-i="'+i+'"]');if(sel){sel.focus({preventScroll:true});if(!narrow)sel.scrollIntoView({block:'nearest'});}
  document.getElementById(narrow?'hdr':'emails').scrollIntoView({behavior:still?'auto':'smooth'});}));
show(0);
</script></body></html>`;
// Content-Security-Policy: only the page's own inline script (by hash) may run; nothing is loaded from elsewhere
const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
const csp = "default-src 'none'; script-src 'sha256-" + createHash('sha256').update(script, 'utf8').digest('base64') + "'; style-src 'unsafe-inline'; img-src data:; frame-src 'self' about:; base-uri 'none'; form-action 'none'";
writeFileSync(join(OUT, 'index.html'), html.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">'));
console.log(`demo/index.html + ${files.length} reports in demo/reports/`);
