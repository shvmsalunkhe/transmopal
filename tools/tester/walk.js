// Walks every gearbox through steps 1-8 with the Next button; prints each step that is not green and every freeze over 200 ms.  node walk.js
const path=require('path'),{chromium}=require('playwright-core');
const PAGE='file:///'+path.resolve(__dirname,'../../page/app.html').replace(/\\/g,'/').replace(/ /g,'%20');
const MECHS=['spur','helical','bevel','worm','compound','planetary','cycloidal','harmonic'];
(async()=>{const b=await chromium.launch({channel:'msedge',headless:true});const q=MECHS.slice(),res=[];
await Promise.all([0,1,2].map(async()=>{while(q.length){const m=q.shift(),p=await(await b.newContext({viewport:{width:1500,height:950}})).newPage(),er=[];p.on('pageerror',e=>er.push(String(e)));
 await p.addInitScript(()=>{window.__lt=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({entryTypes:['longtask']});});
 await p.goto(PAGE);await p.waitForFunction(()=>window.Journey&&window.MTD_LOADS,null,{timeout:20000});await p.waitForTimeout(800);
 await p.evaluate(m=>Journey.choose(m),m);await p.waitForTimeout(500);const o=['== '+m];
 for(let k=2;k<=8;k++){const t=await p.evaluate(()=>performance.now());await p.locator('#stepNext').click();await p.waitForTimeout(k===6?2500:1100);
  const r=await p.evaluate(([k,t])=>({s:Journey.J.status[k],lt:window.__lt.filter(x=>x[0]>=t-5&&x[1]>200).map(x=>x[1]),x:[...document.querySelectorAll('#stepHost .chk')].filter(e=>e.querySelector('.b.warn,.b.fail')).map(e=>e.innerText.replace(/\s+/g,' ').slice(0,260)),pp:k===7?[...document.querySelectorAll('#pparts .prow')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,110)):[]}),[k,t]);
  o.push(`   step ${k}: ${r.s}${r.lt.length?' freeze ms '+r.lt.join(','):''}`,...r.x.map(x=>'      '+x),...r.pp.filter(x=>/utilisation|fail|warn/i.test(x)).map(x=>'      '+x));}
 if(m==='cycloidal'){await p.evaluate(()=>{Journey.go(3);});await p.waitForTimeout(900);const t=await p.evaluate(()=>performance.now());await p.locator('#cyT').fill('12');await p.locator('#cyT').press('Tab');await p.waitForTimeout(2500);o.push('   edit thickness, freezes: '+await p.evaluate(t=>window.__lt.filter(x=>x[0]>=t-5).map(x=>x[1]).join(','),t));}
 o.push('   errors '+JSON.stringify(er)+' '+JSON.stringify(await p.evaluate(()=>window.MTD_LOG)));res.push(o.join('\n'));await p.close();}}));
console.log(res.join('\n'));await b.close();})();
