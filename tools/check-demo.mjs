// Browser check of the built demo (run tools/build-demo.mjs first): opens every page in headless Edge or Chrome and
// fails on any exception, console error or Content-Security-Policy violation, leftover {placeholder}/NaN/undefined,
// or horizontal overflow (desktop and 390 px mobile), after exercising every interaction of the reports
// (map, checkboxes, sorting, filters, simulator, clear/select all, language switch).
// No dependencies: Node 22+ (native WebSocket). Usage: node tools/check-demo.mjs [demoDir]
import { mkdtempSync, existsSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path'; import { tmpdir } from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process';
const DEMO = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', 'demo'), SHOTS = process.argv[3];
const BROWSER = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
if (!BROWSER) throw new Error('Edge or Chrome not found.');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'qa-')); const PORT = 9600 + Math.floor(Math.random() * 300);
const proc = spawn(BROWSER, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--allow-file-access-from-files','--remote-debugging-port='+PORT,'--user-data-dir='+join(tmp,'p'),'about:blank'], { stdio: 'ignore' });
async function connect(){ for(let i=0;i<60;i++){ try{ const p=await (await fetch('http://127.0.0.1:'+PORT+'/json/list')).json(); const pg=p.find(x=>x.type==='page'); if(pg) return pg.webSocketDebuggerUrl; }catch(e){} await sleep(200);} throw new Error('no browser'); }
let events=[]; const ws=new WebSocket(await connect()), wait=new Map(); let id=0;
ws.onmessage=msg=>{const m=JSON.parse(msg.data); if(m.id&&wait.has(m.id)){const w=wait.get(m.id);wait.delete(m.id); m.error?w.no(new Error(m.error.message)):w.ok(m.result);} else if(m.method) events.push(m);};
await new Promise(r=>ws.onopen=r);
const send=(method,params={})=>new Promise((ok,no)=>{const i=++id; wait.set(i,{ok,no}); ws.send(JSON.stringify({id:i,method,params}));});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0,400)); return r.result.value;};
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
 const none=document.querySelector('[data-act="none"]'); if(none){none.click(); await s(20); if(bad(txt())) log.push('bad text after none'); document.querySelector('[data-act="all"]').click(); await s(20);}
 for(const l of ['es','en']){const b=document.querySelector('[data-lang="'+l+'"]'); if(b){b.click(); await s(30); if(bad(txt())) log.push('bad text '+l+': '+(txt().match(/.{0,50}(\\{\\w+\\}|NaN|undefined|Infinity).{0,50}/)||[])[0]);}}
 const ow=document.documentElement.scrollWidth>window.innerWidth+1; if(ow) log.push('horizontal overflow');
 return log;})()`;
for(const f of files){ events=[]; await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:pathToFileURL(f).href}); await sleep(700);
  let log=[]; if(f.includes('reports')) { try { log=await ev(INTERACT); } catch(e){ log=['EVAL '+e.message]; } }
  await sleep(100);
  const errs=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&['error','warning'].includes(e.params.entry.level))||(e.method==='Runtime.consoleAPICalled'&&e.params.type==='error'))
    .map(e=>e.method==='Runtime.exceptionThrown'?'EXC '+e.params.exceptionDetails.exception?.description?.slice(0,200):e.method==='Log.entryAdded'?'LOG '+e.params.entry.text.slice(0,200):'CON '+JSON.stringify(e.params.args).slice(0,200));
  if(f.includes('reports')){ await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true}); await sleep(200);
    const ow=await ev('document.documentElement.scrollWidth>window.innerWidth+1'); if(ow) log.push('mobile overflow '+await ev('document.documentElement.scrollWidth')); }
  const all=[...errs,...log]; if(all.length) problems.push([f.split(/[\\/]/).pop(),all]);
}
console.log(problems.length ? JSON.stringify(problems, null, 1) : 'All clean: ' + files.length + ' pages, no errors.'); process.exitCode = problems.length ? 1 : 0;
if(SHOTS){ mkdirSync(SHOTS,{recursive:true}); const shot=async(name,file,js,w=1200,h=900,full=false)=>{ await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<500}); await send('Page.navigate',{url:pathToFileURL(file).href}); await sleep(600); if(js) await ev(js); await sleep(250);
  let clip; if(full){ const H=await ev('document.documentElement.scrollHeight'); clip={x:0,y:0,width:w,height:Math.min(H,16000),scale:1}; }
  const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:!!full,clip}); writeFileSync(join(SHOTS,name+'.png'),Buffer.from(r.data,'base64')); };
  global.__shot=shot; const list=JSON.parse(process.env.SHOTLIST||'[]'); for(const s of list) await shot(s.n, join(DEMO, s.f), s.js, s.w, s.h, s.full);
}
ws.close(); proc.kill();
