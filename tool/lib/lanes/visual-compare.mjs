#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script visual-compare.mjs. Changes, nothing else:
//   live/local = config reference origin / local_url (was --live/--local); the two hardcoded viewports
//   d=1440x900 / m=390x844 become d = the config "desktop" (else widest) breakpoint, m = the narrowest breakpoint;
//   contexts via launchBrowser + newGuardedContext/newLocalContext (guard UA, deviceScaleFactor 2 kept); the --block
//   handler uses route.fallback() instead of route.continue() (continue() bypasses the guard — measured); navigation
//   waits for 'domcontentloaded' on BOTH sides (the original waited for 'commit'; gotoLive has no 'commit', and the
//   load-sequence snaps at 400/1000/2200 ms must start from the same event on both sides); default out =
//   <target>/source/public-artifacts/visual-compare (was ./visual-compare).
// R23 visual-compare harness: capture matched original-vs-clone states (route × scroll
// fraction × post-interaction) as paired screenshots for vision-agent judgment.
// The metric (MAE) is blind to animated/3D/scroll fidelity (R20) — a vision pass over
// these pairs catches what pixels miss. Usage:
//   rdea visual-compare [--routes "/,/about"] [--scroll 4] [--out DIR] [--block re]
import { args, breakpoint, narrowest, baseOf, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';
const { opt } = args();
const LIVE=baseOf('live'),LOCAL=baseOf('local'),routes=(opt('routes','/')).split(','),NS=+opt('scroll','4');
const OUT=outDir(opt('out'),'source/public-artifacts/visual-compare');
const BLOCK=opt('block','transcend-cdn|airgap|qualified');
const D=breakpoint(), M=narrowest();
const b=await launchBrowser();
async function cap(base,tag,route){
  const slug=(route==='/'?'home':route.replace(/\W+/g,'_').replace(/^_|_$/g,''));
  for(const[vp,w,h] of [['d',D.width,D.height],['m',M.width,M.height]]){
    const p=await (await openContext(b,base===LIVE?'live':'local',{label:`visual-compare:${vp}:${route}`,viewport:{width:w,height:h},deviceScaleFactor:2})).newPage();
    if(BLOCK)await p.route('**/*',r=>new RegExp(BLOCK,'i').test(r.request().url())?r.abort():r.fallback());
    try{await nav(p,base.replace(/\/$/,'')+route,{waitUntil:'domcontentloaded',timeout:45000,purpose:'visual-compare'});}catch{}
    // R23 LOAD-SEQUENCE: catch flash/hydration bugs (e.g. fallback→canvas swap, a
    // wrong post-hydration state) that settle-only capture misses. Snap at 0.4/1/2s.
    if(vp==='d'){let el=0;for(const t of [400,1000,2200]){await p.waitForTimeout(t-el);el=t;await p.screenshot({path:`${OUT}/${slug}_${vp}_load${t}_${tag}.png`});}}
    await p.waitForTimeout(2500); // then let it settle for the scroll states
    const H=await p.evaluate(()=>document.body.scrollHeight);
    for(let i=0;i<NS;i++){const frac=NS>1?i/(NS-1):0;await p.evaluate(y=>scrollTo(0,y),Math.round((H-h)*frac));await p.waitForTimeout(1100);
      await p.screenshot({path:`${OUT}/${slug}_${vp}_s${i}_${tag}.png`});}
    await p.close();
  }
}
for(const route of routes){await cap(LIVE,'live',route);await cap(LOCAL,'local',route);console.log('captured',route);}
console.log('matched pairs →',OUT,'(feed to vision agent for R23 judgment)');
await b.close();
finish([OUT]);
