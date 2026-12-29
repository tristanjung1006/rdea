#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script trajectory-probe.mjs.
// The original was a one-off: hardcoded live + localhost-clone /pricing URLs, the <button> matching /Yearly/i, output
// /tmp/traj. Parameterised, same capture loop (clip = trigger's parent bbox + 4 px, 14 back-to-back screenshots,
// wall-clock stamps):
//   --route <path>  --trigger <regex>  [--bp <config breakpoint>] [--name <stem>] [--shots 14]
// Output: <target>/verification/trajectory/<name>/{live,local}_<i>.png + {live,local}_stamps.json
// R14 upgrade: TRAJECTORY probe — track the moving element's POSITION per frame,
// not just change magnitude. Distinguishes slide (smooth x(t)) from teleport+fade.
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';

const { opt } = args();
const ROUTE = opt('route'), TRIG = opt('trigger'), SHOTS = +opt('shots', '14');
if (!ROUTE || !TRIG) die('--route 와 --trigger 가 필요합니다. 예: rdea trajectory-probe --route /pricing --trigger Yearly');
const BP = breakpoint(opt('bp'));
const NAME = opt('name', TRIG.replace(/\W+/g, '-').toLowerCase() + '-' + BP.name);
const OUT = outDir(opt('out'), `verification/trajectory/${NAME}`);
const b=await launchBrowser();
async function capture(side,tag){
  const p=await (await openContext(b,side,{label:`trajectory:${NAME}`,viewport:viewportOf(BP)})).newPage();
  await nav(p,join(baseOf(side),ROUTE),{waitUntil:'domcontentloaded',timeout:30000,purpose:'trajectory-probe'});await p.waitForTimeout(1800);
  const bb=await p.evaluate((t)=>{const y=[...document.querySelectorAll('button')].find(e=>new RegExp(t,'i').test(e.textContent||''));if(!y)return null;const g=y.parentElement;g.scrollIntoView({block:'center'});const r=g.getBoundingClientRect();return {x:r.x-4,y:r.y-4,width:r.width+8,height:r.height+8};},TRIG);
  if(!bb){console.log(`${tag}: trigger /${TRIG}/i not found`);await p.close();return;}
  await p.waitForTimeout(400);
  const bb2=await p.evaluate((t)=>{const y=[...document.querySelectorAll('button')].find(e=>new RegExp(t,'i').test(e.textContent||''));const g=y.parentElement;const r=g.getBoundingClientRect();return {x:r.x-4,y:r.y-4,width:r.width+8,height:r.height+8};},TRIG);
  await p.evaluate((t)=>{const b=[...document.querySelectorAll('button')].find(e=>new RegExp(t,'i').test(e.textContent||''));if(b)b.click();},TRIG);
  const t0=Date.now();const stamps=[];
  for(let i=0;i<SHOTS;i++){
    stamps.push(Date.now()-t0);
    await p.screenshot({path:`${OUT}/${tag}_${i}.png`,clip:bb2});
  }
  writeFileSync(`${OUT}/${tag}_stamps.json`,JSON.stringify(stamps));
  console.log(`${tag}: ${SHOTS} frames, stamps ${JSON.stringify(stamps)}`);
  await p.close();
}
await capture('live','live');
await capture('local','local');
console.log('ok');await b.close();
console.log('→', OUT);
finish([OUT]);
