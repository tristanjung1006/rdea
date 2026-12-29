#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script transition-probe.mjs.
// The original was a one-off: four hardcoded jobs (one site's /pricing toggle + FAQ, home theme toggle, /blog filter)
// against hardcoded live + localhost-clone URLs, frames written to /tmp/tframes. Parameterised, same capture loop:
//   --route <path>  --trigger <regex>   the <button> whose textContent matches (case-insensitive) is clicked
//   --selector <css>                    alternative to --trigger (the original's theme job used a selector fallback)
//   --scroll start|center|none          setup before the trigger: "start" = scrollIntoView({block:'start'}) then
//                                       scrollBy(0,-100) (original pricing job), "center" (original FAQ job), default none
//   --clip-h 760                        clip height (clip width = viewport width; the original hardcoded 1440)
//   --bp <config breakpoint>  --name <job name>
// STAMPS [0,80,160,240,320,480,700] ms after the trigger, wall clock (as the original).
// Output: <target>/verification/trajectory/transition-<name>/{live,local}_<t>.png
import { mkdirSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';

const { opt } = args();
const ROUTE = opt('route'), TRIG = opt('trigger', null), SELECTOR = opt('selector', null), SCROLL = opt('scroll', 'none'), CLIPH = +opt('clip-h', '760');
if (!ROUTE || (!TRIG && !SELECTOR)) die('--route 와 --trigger(또는 --selector) 가 필요합니다. 예: rdea transition-probe --route /pricing --trigger Yearly --scroll start');
if (!['start', 'center', 'none'].includes(SCROLL)) die('--scroll 은 start|center|none');
const BP = breakpoint(opt('bp'));
const NAME = opt('name', (TRIG || SELECTOR).replace(/\W+/g, '-').toLowerCase() + '-' + BP.name);
const OUT = outDir(opt('out'), `verification/trajectory/transition-${NAME}`);
const b=await launchBrowser();
const STAMPS=[0,80,160,240,320,480,700];
// in-page finder: same rule as the original jobs (button by text regex), or the selector
const setup=SCROLL==='none'?null:([trig,sel,mode])=>{const el=(([t,s])=>{ if(s) return document.querySelector(s); const re=new RegExp(t,'i'); return [...document.querySelectorAll('button')].find(e=>re.test(e.textContent||''))||null; })([trig,sel]);if(el){el.scrollIntoView({block:mode});if(mode==='start')scrollBy(0,-100);}};
const trigger=([trig,sel])=>{const el=(([t,s])=>{ if(s) return document.querySelector(s); const re=new RegExp(t,'i'); return [...document.querySelectorAll('button')].find(e=>re.test(e.textContent||''))||null; })([trig,sel]);if(el)el.click();return !!el;};
async function frames(side,tag,cliph){
  const vp=viewportOf(BP);
  const p=await (await openContext(b,side,{label:`transition:${NAME}`,viewport:vp})).newPage();
  await nav(p,join(baseOf(side),ROUTE),{waitUntil:'domcontentloaded',timeout:30000,purpose:'transition-probe'});await p.waitForTimeout(1500);
  if(setup){await p.evaluate(setup,[TRIG,SELECTOR,SCROLL]);await p.waitForTimeout(400);}
  const found=await p.evaluate(trigger,[TRIG,SELECTOR]);
  const t0=Date.now();
  for(const t of STAMPS){
    const wait=t-(Date.now()-t0);if(wait>0)await p.waitForTimeout(wait);
    await p.screenshot({path:`${OUT}/${tag}_${t}.png`,clip:{x:0,y:0,width:vp.width,height:cliph||760}});
  }
  await p.close();
  return found;
}
const fl=await frames('live','live',CLIPH);
const fc=await frames('local','local',CLIPH);
console.log(NAME,'captured', `(trigger found: live=${fl} local=${fc})`);
await b.close();
console.log('→', OUT);
finish([OUT]);
