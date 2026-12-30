// Browser check of the built demo (run tools/build-demo.mjs first): opens every page in headless Edge or Chrome and
// fails on any exception, console error or Content-Security-Policy violation, leftover {placeholder}/NaN/undefined,
// or horizontal overflow, after exercising the interactions of the reports (map by mouse and by touch, checkboxes,
// sorting, filters, simulator, clear/select all, language switch, #edit added to an open page).
// On a real 390 px phone emulation it also checks the layout viewport is 390 px wide (not widened by any element),
// chart text is at least 10.5 px on screen, the scale labels do not overlap and the scenarios table shows every row.
// At 320, 390, 768, 834, 1024 and 1440 px and as printed on A4 (both languages) it measures where the labels and tables really are:
// scale labels inside their scale, content inside its box, tables inside their card.
// No dependencies: Node 22+ (native WebSocket). Usage: node tools/check-demo.mjs [demoDir]
import { mkdtempSync, existsSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path'; import { tmpdir } from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process';
const DEMO = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', 'demo'), SHOTS = process.argv[3];
const BROWSER = [process.env.BROWSER_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean).find(existsSync);
if (!BROWSER) throw new Error('Edge or Chrome not found.');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'qa-')); const PORT = 9600 + Math.floor(Math.random() * 300);
const proc = spawn(BROWSER, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--allow-file-access-from-files','--remote-debugging-port='+PORT,'--user-data-dir='+join(tmp,'p'), ...(process.env.CI ? ['--no-sandbox'] : []),'about:blank'], { stdio: 'ignore' });
async function connect(){ for(let i=0;i<60;i++){ try{ const p=await (await fetch('http://127.0.0.1:'+PORT+'/json/list')).json(); const pg=p.find(x=>x.type==='page'); if(pg) return pg.webSocketDebuggerUrl; }catch(e){} await sleep(200);} throw new Error('no browser'); }
let events=[]; const ws=new WebSocket(await connect()), wait=new Map(); let id=0;
ws.onmessage=msg=>{const m=JSON.parse(msg.data); if(m.id&&wait.has(m.id)){const w=wait.get(m.id);wait.delete(m.id); m.error?w.no(new Error(m.error.message)):w.ok(m.result);} else if(m.method) events.push(m);};
await new Promise(r=>ws.onopen=r);
const send=(method,params={})=>new Promise((ok,no)=>{const i=++id; wait.set(i,{ok,no}); ws.send(JSON.stringify({id:i,method,params}));});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0,400)); return r.result.value;};
// Where things really are on screen, at every width and as printed: a label or a table can leave its box without widening the page
const GEOMETRY = `(()=>{const out=[],box=e=>e.getBoundingClientRect(),shown=r=>r.width>0&&r.height>0;
 if(document.documentElement.scrollWidth>window.innerWidth+1) out.push('page overflow '+document.documentElement.scrollWidth);
 for(const s of document.querySelectorAll('.scale')){ const b=box(s), l=[...s.querySelectorAll('.ends > span')];
   for(const x of l){ const r=box(x); if(!shown(r)) out.push('scale label with no size: '+x.className); if(r.left<b.left-.5||r.right>b.right+.5) out.push('scale label outside its scale: '+x.className);
     for(const t of x.querySelectorAll('span')){ const q=box(t); if(shown(q)&&(q.left<b.left-.5||q.right>b.right+.5)) out.push('scale text outside its scale: '+t.textContent); } }
   const e=l.map(box); for(let i=1;i<e.length;i++) if(e[i].left<e[i-1].right-1) out.push('scale labels overlap');
   const m=box(s.querySelector('.mk')), c=box(s.closest('.scalebox')); if(m.left<c.left||m.right>c.right) out.push('scale marker outside its box'); }
 for(const w of document.querySelectorAll('.tile,.point,.chartbox,.recalc,.verdict,.plan li')) if(w.scrollWidth>w.clientWidth+1) out.push('content wider than its box: '+w.className+' '+w.textContent.slice(0,40));
 for(const c of document.querySelectorAll('.tbl td[data-c=subject]')) if(box(c).width<220) { out.push('outbox subject column too narrow'); break; }
 const paper=matchMedia('print').matches;
 for(const w of document.querySelectorAll('.tbl-wrap,.tbl:not(.wide)')) if((paper||innerWidth>=834)&&w.scrollWidth>w.clientWidth+1) out.push('table '+(w.scrollWidth-w.clientWidth)+' px wider than its card: '+(w.getAttribute('aria-label')||''));
 if(paper) for(const t of document.querySelectorAll('.tbl-wrap table')) if(box(t).width>box(t.parentNode).width+1) out.push('printed table wider than its card');
 return [...new Set(out)];})()`;
const WIDTHS=[320,390,768,834,1024,1440], A4=703;   // A4 with the 12 mm side margins of the print style, in CSS pixels
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
const problems=[]; const files=[join(DEMO,'index.html'), ...readdirSync(join(DEMO,'reports')).map(f=>join(DEMO,'reports',f))];
const INTERACT = `(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); const log=[];
 const txt=()=>document.body.innerText; const bad=t=>/\\{\\w+\\}|NaN|undefined|Infinity/.test(t);
 if(bad(txt())) log.push('bad text initial: '+(txt().match(/.{0,40}(\\{\\w+\\}|NaN|undefined|Infinity).{0,40}/)||[])[0]);
 const dot=document.querySelector('circle.dot'); if(dot){dot.dispatchEvent(new MouseEvent('click',{bubbles:true})); await s(30);}
 const cb=document.querySelectorAll('input[data-i]'); if(cb[1]){cb[1].click(); await s(30);}
 const sb=document.querySelector('[data-sort="j"]'); if(sb){sb.click(); await s(20); document.querySelector('[data-sort="j"]').click();}
 const f=document.querySelector('[data-filter="withdrawn"]'); if(f){f.click(); await s(20); document.querySelector('[data-filter="all"]').click();}
 const r=document.getElementById('simr'); if(r){r.value=r.min; r.dispatchEvent(new Event('input',{bubbles:true})); await s(20); if(!document.querySelector('.sim-row')&&document.getElementById('scen')) log.push('no sim row');}
 const none=document.querySelector('[data-act="none"]'); if(none){none.click(); await s(20); if(bad(txt())) log.push('bad text after none'); if(/\d+[,.]\d % (above|below|por encima|por debajo)/.test(document.querySelector('.advice').innerText)) log.push('verdict shown with nothing selected'); document.querySelector('[data-act="all"]').click(); await s(20);}
 const d2=document.querySelector('circle.dot'); if(d2){const n0=document.querySelectorAll('input[data-i]:checked').length; d2.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'})); d2.dispatchEvent(new MouseEvent('click',{bubbles:true})); await s(20);
   if(document.querySelectorAll('input[data-i]:checked').length!==n0) log.push('first tap on a dot excluded it'); const d3=document.querySelector('circle.dot[data-i="'+d2.getAttribute('data-i')+'"]'); d3.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'})); d3.dispatchEvent(new MouseEvent('click',{bubbles:true})); await s(20);
   if(document.querySelectorAll('input[data-i]:checked').length!==n0-1) log.push('second tap on a dot did not toggle it'); document.querySelector('[data-act="all"]').click(); await s(20);}
 if(!document.querySelector('[data-act="edit"]')){ location.hash='edit'; await s(60); if(!document.querySelector('[data-act="edit"]')) log.push('#edit added to the open page shows no Edit button'); history.replaceState(null,'',location.pathname); }
 for(const l of ['es','en']){const b=document.querySelector('[data-lang="'+l+'"]'); if(b){b.click(); await s(30); if(bad(txt())) log.push('bad text '+l+': '+(txt().match(/.{0,50}(\\{\\w+\\}|NaN|undefined|Infinity).{0,50}/)||[])[0]);}}
 const ow=document.documentElement.scrollWidth>window.innerWidth+1; if(ow) log.push('horizontal overflow');
 return log;})()`;
for(const f of files){ events=[]; await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:pathToFileURL(f).href}); await sleep(700);
  let log=[]; if(f.includes('reports')) { try { log=await ev(INTERACT); } catch(e){ log=['EVAL '+e.message]; } }
  await sleep(100);
  const errs=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&['error','warning'].includes(e.params.entry.level))||(e.method==='Runtime.consoleAPICalled'&&e.params.type==='error'))
    .map(e=>e.method==='Runtime.exceptionThrown'?'EXC '+e.params.exceptionDetails.exception?.description?.slice(0,200):e.method==='Log.entryAdded'?'LOG '+e.params.entry.text.slice(0,200):'CON '+JSON.stringify(e.params.args).slice(0,200));
  if(f.includes('reports')){ await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true}); await send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await send('Page.navigate',{url:pathToFileURL(f).href}); await sleep(700);
    // innerWidth itself grows when an element is wider than the screen: compare with the device width that was set
    const lm=await send('Page.getLayoutMetrics'); const lw=Math.round((lm.cssLayoutViewport||lm.layoutViewport).clientWidth);
    if(lw!==390) log.push('mobile layout viewport '+lw+' px instead of 390');
    const sw=await ev('document.documentElement.scrollWidth'); if(sw>391) log.push('mobile overflow '+sw);
    const m=await ev(`(()=>{const out=[]; for(const svg of document.querySelectorAll('svg.chart,svg.map')){ const vb=svg.viewBox.baseVal; if(!vb||!vb.width) continue; const k=svg.getBoundingClientRect().width/vb.width;
        for(const t of svg.querySelectorAll('text')){ const px=parseFloat(getComputedStyle(t).fontSize)*k; if(px<10.5){ out.push('chart text '+px.toFixed(1)+' px: '+t.textContent.slice(0,30)); break; } } }
      const e=[...document.querySelectorAll('.scale .ends > span')].map(x=>x.getBoundingClientRect()).filter(r=>r.width); for(let i=1;i<e.length;i++) if(e[i].left<e[i-1].right-1) out.push('scale labels overlap');
      const sc=document.querySelector('.tbl-wrap.scen'); if(sc&&sc.scrollHeight>sc.clientHeight+1) out.push('scenarios table cut off');
      for(const d of document.querySelectorAll('svg.map circle.dot')){ const r=d.getBoundingClientRect(); if(r.width<31.5){ out.push('map tap target '+r.width.toFixed(1)+' px'); break; } }
      return out;})()`); log.push(...m);
    await send('Emulation.setTouchEmulationEnabled',{enabled:false}); }
  for(const w of WIDTHS){ await send('Emulation.setDeviceMetricsOverride',{width:w,height:900,deviceScaleFactor:1,mobile:w<800}); await sleep(230); log.push(...(await ev(GEOMETRY)).map(x=>w+' px: '+x)); }
  if(f.includes('reports')){ await send('Emulation.setEmulatedMedia',{media:'print'}); await send('Emulation.setDeviceMetricsOverride',{width:A4,height:1000,deviceScaleFactor:1,mobile:false}); await sleep(230);
    for(const l of ['es','en']){ await ev(`document.querySelector('[data-lang="${l}"]').click()`); await sleep(60); log.push(...(await ev(GEOMETRY)).map(x=>'print '+l+': '+x)); }
    await send('Emulation.setEmulatedMedia',{media:''}); }
  const all=[...errs,...log]; if(all.length) problems.push([f.split(/[\\/]/).pop(),all]);
}
console.log(problems.length ? JSON.stringify(problems, null, 1) : 'All clean: ' + files.length + ' pages, no errors.'); process.exitCode = problems.length ? 1 : 0;
if(SHOTS){ mkdirSync(SHOTS,{recursive:true}); const shot=async(name,file,js,w=1200,h=900,full=false)=>{ await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<500}); await send('Page.navigate',{url:pathToFileURL(file).href}); await sleep(600); if(js) await ev(js); await sleep(250);
  let clip; if(full){ const H=await ev('document.documentElement.scrollHeight'); clip={x:0,y:0,width:w,height:Math.min(H,16000),scale:1}; }
  const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:!!full,clip}); writeFileSync(join(SHOTS,name+'.png'),Buffer.from(r.data,'base64')); };
  global.__shot=shot; const list=JSON.parse(process.env.SHOTLIST||'[]'); for(const s of list) await shot(s.n, join(DEMO, s.f), s.js, s.w, s.h, s.full);
}
ws.close(); proc.kill();
