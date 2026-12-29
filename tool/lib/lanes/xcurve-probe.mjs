#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script xcurve-probe.mjs.
// The original was a one-off with two hardcoded URLs (one site's /pricing + a localhost clone port), a hardcoded trigger
// (the <button> whose text matches /Yearly/i) and window (450 ms). Parameterised; the in-page sampler is the same:
//   --route <path>        route on both sides (reference origin / config local_url)
//   --trigger <regex>     text of the <button> to click (case-insensitive). The original's value was "Yearly".
//   --track <css>         element to track, queried inside the button's parent (default = the original rule:
//                         span[aria-hidden='true'], else the first absolutely-positioned span)
//   --ms 450  --bp <config breakpoint, default desktop>  --name <file stem>
// Output: the original's two console lines (every other sample) + <target>/verification/trajectory/xcurve-<name>.json
// (all samples). Contexts via launchBrowser + newGuardedContext/newLocalContext.
// exact pill x(t) via rAF — no screenshot latency
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';

const { opt } = args();
const ROUTE = opt('route'), TRIGGER = opt('trigger'), TRACK = opt('track', null), MS = +opt('ms', '450');
if (!ROUTE || !TRIGGER) die('--route 와 --trigger 가 필요합니다. 예: rdea xcurve-probe --route /pricing --trigger Yearly');
const BP = breakpoint(opt('bp'));
const NAME = opt('name', TRIGGER.replace(/\W+/g, '-').toLowerCase() + '-' + BP.name);
const OUT = outDir(opt('out'), 'verification/trajectory');

const b=await launchBrowser();
async function curve(side,tag){
  const p=await (await openContext(b,side,{label:`xcurve:${NAME}`,viewport:viewportOf(BP)})).newPage();
  await nav(p,join(baseOf(side),ROUTE),{timeout:30000,purpose:'xcurve-probe'});await p.waitForTimeout(1800);
  const xs=await p.evaluate(([trig,trackSel,ms])=>new Promise(res=>{
    const re=new RegExp(trig,'i');
    const y=[...document.querySelectorAll('button')].find(e=>re.test(e.textContent||''));
    if(!y){res(null);return;}
    const g=y.parentElement;
    const pill=()=>trackSel?g.querySelector(trackSel):(g.querySelector("span[aria-hidden='true']")||[...g.querySelectorAll('span')].find(s=>getComputedStyle(s).position==='absolute'));
    const g0=g.getBoundingClientRect().x;
    const samples=[];const t0=performance.now();
    y.click();
    const loop=()=>{const pl=pill();if(pl){const r=pl.getBoundingClientRect();samples.push([Math.round(performance.now()-t0),Math.round(r.x-g0)]);}
      if(performance.now()-t0<ms)requestAnimationFrame(loop);else res(samples);};
    requestAnimationFrame(loop);
  }),[TRIGGER,TRACK,MS]);
  if(!xs){console.log(`${tag} trigger /${TRIGGER}/i not found`);await p.close();return null;}
  // compress: print every other sample
  const sel=xs.filter((_,i)=>i%2===0).map(([t,x])=>`${t}:${x}`).join(' ');
  console.log(`${tag} pill x(t): ${sel}`);
  await p.close();
  return xs;
}
const live=await curve('live','live ');
const local=await curve('local','local');
await b.close();
const file=`${OUT}/xcurve-${NAME}.json`;
writeFileSync(file,JSON.stringify({route:ROUTE,trigger:TRIGGER,track:TRACK,ms:MS,bp:BP.name,viewport:viewportOf(BP),columns:['t_ms','x_px_rel_parent'],live,local},null,1));
console.log('→',file);
finish([file]);
