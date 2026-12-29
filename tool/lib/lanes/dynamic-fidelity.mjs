#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script dynamic-fidelity.mjs. Changes, nothing else:
//   live/local = config reference origin / local_url + --route (was --live/--local URLs); --bp <config breakpoint>
//   replaces 1440x900; each side still gets its own browser, via launchBrowser + newGuardedContext/newLocalContext
//   (guard UA); live navigation via gotoLive; default out = <target>/source/public-artifacts/dyn-fidelity-<bp>
//   (was ./dyn-fidelity); only --probe tilt exists in the original (intro/shader are described but were never
//   implemented and the original exited 0 doing nothing): the port says so and exits 2; a live network failure
//   invalidates tilt-fidelity.json (exit 4).
// Dynamic-fidelity scorer (R14 — PROVISIONAL). Verifies that a dynamic interaction is
// reproduced with the SAME MAGNITUDE/CURVE, not merely PRESENT (R13 is boolean; this is
// quantitative). Three probes — run whichever fit the element:
//   --probe tilt    : pointer-follow rotateX/rotateY sampled across a grid → curve error
//   --probe intro   : transition frames at fixed timestamps after load → frame-pair pixel diff
//   --probe shader  : animated region over a time window → color-histogram similarity
//                     (shaders aren't phase-locked across sites, so compare statistics not frames)
//
// Usage:
//   rdea dynamic-fidelity --find "TEXT" [--route /] [--probe tilt] [--bp desktop] [--storageState f.json] [--out DIR]
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';

const { opt } = args();
const ROUTE=opt('route','/'), BP=breakpoint(opt('bp'));
const LIVE=join(baseOf('live'),ROUTE), LOCAL=join(baseOf('local'),ROUTE), FIND=opt('find'), PROBE=opt('probe','tilt');
if(!FIND) die('--find 가 필요합니다 (기울어지는 카드 안의 텍스트)');
if(PROBE!=='tilt') die(`--probe ${PROBE}: 원본 스크립트에는 tilt 만 구현되어 있습니다 (intro/shader 는 머리말 설명뿐).`);
const STORAGE=opt('storageState',null), OUT=outDir(opt('out'),`source/public-artifacts/dyn-fidelity-${BP.name}`);

// find the element matching FIND text + the nearest ancestor that carries a CSS transform,
// return its bbox (of the perspective wrapper if present) + a handle for reading transform.
const FINDER = (txt)=>{
  const cand=[...document.querySelectorAll('div,article,a,section')].filter(el=>{
    const r=el.getBoundingClientRect();
    return (el.textContent||'').includes(txt) && r.width>=150 && r.width<=560 && r.height>=80 && r.height<=360 && r.top>20;
  });
  if(!cand.length) return null;
  // The element that actually ROTATES is the direct child of the perspective wrapper.
  // Find it (walk up from a text match to the element whose parent has perspective),
  // and probe pointer over ITS full bbox — not the text sub-block (wrong py mapping)
  // nor the padded wrapper (edge samples land off the card).
  for(const start of cand){
    let el=start;
    for(let i=0;i<6&&el&&el.parentElement;i++){
      if(getComputedStyle(el.parentElement).perspective!=='none'){
        const r=el.getBoundingClientRect();
        return {x:r.x,y:r.y,w:r.width,h:r.height};
      }
      el=el.parentElement;
    }
  }
  // fallback: smallest matching element
  cand.sort((a,b)=>a.getBoundingClientRect().width*a.getBoundingClientRect().height - b.getBoundingClientRect().width*b.getBoundingClientRect().height);
  const r=cand[0].getBoundingClientRect();
  return {x:r.x,y:r.y,w:r.width,h:r.height};
};
// read rotateX / rotateY of the transform-carrying element near FIND (decompose matrix if needed)
const READ_ROT = (txt)=>{
  const cand=[...document.querySelectorAll('div,article,a')].filter(el=>(el.textContent||'').includes(txt));
  for(const start of cand){
    let el=start;
    for(let i=0;i<5&&el;i++){
      const t=getComputedStyle(el).transform;
      if(t&&t!=='none'){
        // prefer inline style (has explicit rotateX/Y)
        const s=el.style.transform||'';
        const mx=s.match(/rotateX\(([-\d.]+)deg\)/), my=s.match(/rotateY\(([-\d.]+)deg\)/);
        if(mx||my) return {rx:mx?+mx[1]:0, ry:my?+my[1]:0, src:'inline'};
        // decompose matrix3d → approx euler
        const m=t.match(/matrix3d\(([^)]+)\)/);
        if(m){ const v=m[1].split(',').map(Number);
          // rotateY = asin(-m20)*... use standard extraction
          const ry=Math.asin(Math.max(-1,Math.min(1,v[2])))*180/Math.PI;
          const rx=Math.atan2(-v[6],v[10])*180/Math.PI;
          return {rx:+rx.toFixed(2), ry:+ry.toFixed(2), src:'matrix'};
        }
        return {rx:0,ry:0,src:'2d'};
      }
      el=el.parentElement;
    }
  }
  return null;
};

async function ctxFor(url){
  const side=url===LIVE?'live':'local';
  const b=await launchBrowser();
  const c=await openContext(b,side,{label:`dyn-fidelity:${BP.name}:${ROUTE}`,viewport:viewportOf(BP),deviceScaleFactor:1,...(STORAGE?{storageState:STORAGE}:{})});
  const p=await c.newPage(); await nav(p,url,{waitUntil:'domcontentloaded',timeout:40000,purpose:'dynamic-fidelity'}); await p.waitForTimeout(2200);
  return {b,p};
}

async function probeTilt(p){
  // poll for the target element (async-loaded cards may appear after first paint)
  let bb=null;
  for(let i=0;i<16;i++){ bb=await p.evaluate(FINDER,FIND); if(bb) break; await p.waitForTimeout(500); }
  if(!bb) return null;
  const grid=[[0.5,0.5],[0.1,0.1],[0.9,0.1],[0.9,0.9],[0.1,0.9],[0.5,0.1],[0.5,0.9],[0.1,0.5],[0.9,0.5]];
  await p.mouse.move(5,5); await p.waitForTimeout(250);
  const out=[];
  for(const [fx,fy] of grid){
    try{ await p.mouse.move(Math.round(bb.x+bb.w*fx),Math.round(bb.y+bb.h*fy)); await p.waitForTimeout(260);
      const r=await p.evaluate(READ_ROT,FIND); out.push({pos:[fx,fy], rx:r?r.rx:null, ry:r?r.ry:null}); }
    catch{ out.push({pos:[fx,fy],rx:null,ry:null}); }
  }
  return out;
}

if(PROBE==='tilt'){
  const L=await ctxFor(LIVE); const liveCurve=await probeTilt(L.p); await L.b.close();
  const C=await ctxFor(LOCAL); const localCurve=await probeTilt(C.p); await C.b.close();
  if(!liveCurve||!localCurve){ console.log('tilt: element not found on', !liveCurve?'LIVE':'LOCAL'); process.exit(0); }
  let exSum=0,eySum=0,n=0; const rows=[];
  for(let i=0;i<liveCurve.length;i++){
    const l=liveCurve[i],c=localCurve[i];
    if(l.rx==null||c.rx==null){ rows.push({pos:l.pos,live:[l.rx,l.ry],local:[c.rx,c.ry],note:'missing'}); continue; }
    const ex=Math.abs(l.rx-c.rx), ey=Math.abs(l.ry-c.ry); exSum+=ex; eySum+=ey; n++;
    rows.push({pos:l.pos, live:[l.rx,l.ry], local:[c.rx,c.ry], errX:+ex.toFixed(2), errY:+ey.toFixed(2)});
  }
  const maeX=n?exSum/n:null, maeY=n?eySum/n:null;
  // fidelity: 100 minus scaled mean-abs-error (5° error ≈ -20 pts). clamp 0..100.
  const score=n? Math.max(0, +(100 - (maeX+maeY)/2 * 4).toFixed(1)) : 0;
  const rep={probe:'tilt', find:FIND, samples:n, mae_rotateX_deg:maeX&&+maeX.toFixed(2), mae_rotateY_deg:maeY&&+maeY.toFixed(2), tilt_fidelity:score, rows};
  writeFileSync(`${OUT}/tilt-fidelity.json`, JSON.stringify(rep,null,2));
  console.log(`tilt_fidelity: ${score}  (mae rotateX ${maeX?.toFixed(2)}°, rotateY ${maeY?.toFixed(2)}° over ${n} positions)`);
  for(const r of rows) console.log(`  pos[${r.pos}] live=${r.live} local=${r.local}${r.errX!=null?`  Δ=${r.errX}/${r.errY}°`:'  '+r.note}`);
  console.log('→', `${OUT}/tilt-fidelity.json`);
  finish([`${OUT}/tilt-fidelity.json`]);
}
