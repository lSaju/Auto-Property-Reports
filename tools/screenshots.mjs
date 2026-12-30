// Generates the screenshots in assets/screenshots/ from the demo (run tools/build-demo.mjs first).
// Drives headless Edge or Chrome over the DevTools protocol (CDP). No dependencies: Node 22+ (native WebSocket).
// Usage: node tools/screenshots.mjs [path-to-browser]
import { writeFileSync, mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER = process.argv[2] || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync);
if (!BROWSER) throw new Error('Edge or Chrome not found: pass the browser path as an argument.');
if (typeof WebSocket !== 'function') throw new Error('Node 22 or later is required (native WebSocket).');

// file, page, viewport, element to scroll to, script to run first, full page
const R = 'demo/reports/';
const SHOTS = [
  { f: '01-demo-start', p: 'demo/index.html' },
  { f: '11-demo-reports', p: 'demo/index.html', at: '#reports' },
  { f: '12-demo-daily-run', p: 'demo/index.html', at: '#run' },
  { f: '02-report-overview', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en' },
  { f: '03-price-and-simulator', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en', at: '#s-price' },
  { f: '13-price-scenarios', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en', at: '#s-scenarios',
    js: 'var r=document.getElementById("simr");r.value=395000;r.dispatchEvent(new Event("input",{bubbles:true}))' },
  { f: '04-comparables', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en', at: '#s-comparables', h: 1000,
    js: 'document.querySelector("circle.dot").dispatchEvent(new MouseEvent("click",{bubbles:true}))' },
  { f: '14-time-to-sell', p: R + 'BH-1217_2026-12-07_en.html', lang: 'en', at: '#s-time' },
  { f: '15-next-steps', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en', at: '#s-plan', js: 'document.querySelector("#faq details").open=true' },
  { f: '05-enquiries-and-activity', p: R + 'BH-1078_2026-12-07_en.html', at: '#s-interest' },
  { f: '06-portal-activity', p: R + 'BH-1078_2026-12-07_en.html', at: '#s-online' },
  { f: '07-spanish', p: R + 'BH-1120_2026-12-07_es.html', lang: 'es' },
  { f: '08-price-not-published', p: R + 'BH-1135_2026-12-07_es.html', lang: 'en', at: '#s-price' },
  { f: '09-mobile', p: R + 'BH-1166_2026-12-07_en.html', w: 390, h: 844, mobile: true },
  { f: '10-email-sweep', p: 'demo/index.html', at: '#emails', h: 1400, js: 'show(' + 8 + ')' },
  // Link preview (Open Graph / social cards): 1200 × 630, the size every network expects
  { f: 'og-image', dir: 'assets', p: R + 'BH-1043_2026-12-07_es.html', lang: 'en', w: 1200, h: 630 },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'brisa-shots-'));
const PORT = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--remote-debugging-port=' + PORT, '--user-data-dir=' + join(tmp, 'profile'), 'about:blank'], { stdio: 'ignore' });

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = pages.find(p => p.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* still starting */ }
    await sleep(200);
  }
  throw new Error('The browser does not answer (debugging port ' + PORT + ')');
}

function client(url) {
  const ws = new WebSocket(url), wait = new Map(); let id = 0;
  ws.onmessage = msg => { const m = JSON.parse(msg.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const ready = new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const send = (method, params) => new Promise((ok, no) => { const i = ++id; wait.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  return { ready, send, close: () => ws.close() };
}

mkdirSync(join(root, 'assets/screenshots'), { recursive: true });
try {
  const cdp = client(await connect());
  await cdp.ready;
  await cdp.send('Page.enable');
  const run = async js => { const r = await cdp.send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); return r.result && r.result.value; };
  for (const s of SHOTS) {
    const w = s.w || 1200, h = s.h || 860;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!s.mobile });
    const url = pathToFileURL(join(root, s.p)).href;
    await cdp.send('Page.navigate', { url });
    await sleep(700);
    await run('localStorage.clear()' + (s.lang ? '; document.querySelector(\'button[data-lang="' + s.lang + '"]\').click()' : ''));
    await sleep(300);
    if (s.js) { await run(s.js); await sleep(300); }
    if (s.at) { await run('window.scrollTo(0, document.querySelector(' + JSON.stringify(s.at) + ').getBoundingClientRect().top + scrollY - 12)'); await sleep(300); }
    let params = { format: 'png' };
    if (s.full) {
      const H = Math.min(await run('document.documentElement.scrollHeight'), 2600);
      params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: H, scale: 1 } };
    }
    const shot = await cdp.send('Page.captureScreenshot', params);
    const dir = s.dir || 'assets/screenshots';
    writeFileSync(join(root, dir, s.f + '.png'), Buffer.from(shot.data, 'base64'));
    console.log('OK ' + dir + '/' + s.f + '.png');
  }
  cdp.close();
} finally {
  proc.kill();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the browser is still releasing the profile */ }
}
