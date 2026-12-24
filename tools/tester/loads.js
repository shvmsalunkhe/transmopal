// Load-check tester: for every gearbox, prints the step-3 load lines at the default design and after "Size it for this load";
// checks formulas, restart persistence and the worm diameter limit. No internet.  node loads.js
const path=require('path'),{chromium}=require('playwright-core');
const PAGE='file:///'+path.resolve(__dirname,'../../page/app.html').replace(/\\/g,'/').replace(/ /g,'%20');
const MECHS=['spur','helical','bevel','worm','compound','planetary','cycloidal','harmonic'];let bad=0;const say=(ok,t)=>{if(!ok)bad++;console.log((ok?'ok   ':'FAIL ')+t);};
(async()=>{const b=await chromium.launch({channel:'msedge',headless:true});
const open=async()=>{const c=await b.newContext({viewport:{width:1500,height:950}}),p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(String(e)));p.ready=()=>p.waitForFunction(()=>window.Journey&&window.MTD_LOADS,null,{timeout:20000});await p.goto(PAGE);await p.ready();return p;};
const start=(p,m)=>p.evaluate(m=>{Journey.choose(m);Journey.go(2);Journey.applyReq();Journey.go(3);},m);
const type=async(p,k,v)=>{const l=p.locator('#'+k);if(await l.evaluate(e=>e.tagName==='SELECT'))await l.selectOption(v);else{await l.fill(v);await l.press('Tab');}await p.waitForTimeout(450);};
const val=(p,k)=>p.evaluate(k=>document.getElementById(k).value,k);
const out=await Promise.all(MECHS.map(async m=>{const p=await open();await start(p,m);await p.waitForTimeout(600);const o=[];
 const L=()=>p.evaluate(()=>{const t=Journey.designTab();return Journey.reqChecks(t).concat(Journey.designNotices(t)).filter(x=>x[0]!=='info').map(x=>x[0]+': '+x[1].slice(0,230));});
 o.push('== '+m,...(await L()).map(x=>'   '+x));
 if(await p.locator('#sizeLoad').count()){const t=Date.now();await p.locator('#sizeLoad').click();await p.waitForTimeout(700);o.push('   -- sized in '+(Date.now()-t-700)+' ms: '+await p.evaluate(()=>Journey.configText()),...(await L()).map(x=>'   '+x));}
 o.push('   errors: '+JSON.stringify(p.errs)+' log: '+JSON.stringify(await p.evaluate(()=>window.MTD_LOG)));await p.close();return o.join('\n');}));
console.log(out.join('\n'));
{const p=await open();const r=await p.evaluate(()=>runValidation().filter(x=>!x.ok).map(x=>x.name+' got '+x.got+' exp '+x.exp));say(!r.length,'formula tests '+r.join('; '));await p.close();}
await Promise.all([['spur',{m:'2',face:'12',backlash:'0.2'}],['worm',{m:'2.5',q:'12',wormLube:'dry'}],['compound',{trainM:'1.5',trainFace:'11'}],['planetary',{planetM:'1.5',planetFace:'14'}],['cycloidal',{cyT:'9'}],['harmonic',{wall:'1.1'}]].map(async([m,ed])=>{const p=await open();await start(p,m);await p.waitForTimeout(400);for(const[k,v]of Object.entries(ed))await type(p,k,v);await p.waitForTimeout(700);await p.reload();await p.ready();await p.waitForTimeout(700);const got={};for(const k of Object.keys(ed))got[k]=await val(p,k);say(Object.keys(ed).every(k=>+got[k]===+ed[k]||got[k]===ed[k]),`${m} sizes after restart ${JSON.stringify(got)}`);await p.close();}));
{const p=await open();await start(p,'worm');await type(p,'targetRatio','5');await type(p,'wheelOdMax','90');const g=async()=>({m:+await val(p,'m'),z2:+await val(p,'z2'),s:+await val(p,'starts')});let r=await g();say(r.m*(r.z2+2)<=90&&r.m*(r.z2+2)>85&&r.z2/r.s===5,'worm 5:1 in 90 mm '+JSON.stringify(r));
 await type(p,'z2','65');r=await g();const t=await p.evaluate(()=>document.getElementById('dChecks').innerText);say(r.z2===65&&/65 teeth can only give/.test(t)&&r.m*67<=90,'65 teeth: explained '+JSON.stringify(r));await type(p,'m','2');say(await val(p,'wheelOdMax')===''&&await val(p,'m')==='2','typing a module switches the limit off');say(!p.errs.length,'no script errors');await p.close();}
await b.close();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0);})();
