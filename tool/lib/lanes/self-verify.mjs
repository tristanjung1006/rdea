#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script self-verify.mjs. Changes, nothing else:
//   live/local = config reference origin / local_url (was --live/--local); --bp <config breakpoint> (was --viewport
//   desktop|mobile with hardcoded 1440x900 / 390x844); contexts via launchBrowser + newGuardedContext/newLocalContext
//   (guard UA instead of 'Mozilla/5.0 Chrome/126'); live navigation via gotoLive (90 s timeout, was 40 s);
//   default out = <target>/source/public-artifacts/self-verify-<bp> (was ./self-verify); live network failure
//   invalidates gap-report.json (exit 4).
// rdea M4.10 (approved methodology change, M4.9 candidate C3): SUSTAINED MOTION is decided by
//   the ENERGY SPAN, not by counting frames whose rounded energy exceeds 8. Per-frame E is a displacement between consecutive
//   frames, so it grows with that frame's dt; a 250 ms dropdown whose E plateaus at 9.2-9.5 had 2-5 frames over the cutoff and
//   split identical pages 12/140 (M4.9). Span = time between 5 % and 95 % of the cumulative UNROUNDED energy (cumulative
//   energy is path length, independent of frame timing); total < 10 -> span 0 (no motion). MOTION gap = duration rule
//   (last frame with E > 8 differs > 120 ms; M4.12: only when both spans > 0) OR |span live - span local| > max(40 ms, 0.25 x the larger span).
//   TOLERANCE PROVISIONAL, from M4.9's recorded curves on the local test site: identical pairs |Δspan| max 9.8 ms (Products,
//   140 pairs), 6.7 (Yearly), 1.1 (FAQ), 0 (Monthly, Save draft); planted Yearly (300 vs 120 ms pill) min 116.6 ms against
//   its threshold 54. BLIND SPOT: same timing, different distance (span and duration equal, only total energy differs) is
//   not a MOTION gap; no total-energy check (not approved this round). The old 3-frame verdict is recorded next to the new
//   one (rec.motion.old_rule_gap / checked[].motion) for comparison.
// rdea M4.8 (approved methodology change): EFFECT "state" is decided from the DOM CHANGES the click caused (attributes,
//   classes, child list, text; MutationObserver over the whole document during the 700 ms click window) instead of
//   "body.innerHTML length changed by > 30 characters", which missed class/attribute-only toggles (an accordion that only
//   flips a class + aria-expanded then rested on the motion-energy peak alone and flipped at random, M4.7). The energy
//   rule (any frame E > 8) is unchanged and still makes a click "state" on its own.
//   EXCLUDED (not caused by the click): (a) self-verify's own data-sv-id marker; (b) CHURN = every (node, attribute name)
//   / (node, text) / (node, child list) key that changed by itself during the existing 1600 ms wait after the page load,
//   with no input (state-harvest's stability idea): timers, autoplay, animation loops writing style attributes, the
//   end of load settling. A key that churned there is ignored in the click window even if the click also changed it
//   (blind spot, documented). No extra wait was added. Changes caused by the trigger's own scrollIntoView (e.g. a
//   reveal-on-scroll class) count, as the old length rule also counted them; both sides get the same scroll.
//   The record keeps dom_mutations / dom_churn_excluded / dom_len_changed (the old rule's value) for A/B.
// rdea M4.7 (approved, lane proposal P5-2): HOVER gets a second, PROPERTY-LEVEL field next to the pixel boolean (which
//   is unchanged, same shots at the same moments). One earlier target's hover-check comparison: computed style of the
//   element and its descendants (document order, first 300 nodes) for 14 visual properties, read at rest (right after the
//   rest shot) and on hover (420 ms after the hover shot, i.e. ~700 ms after the pointer move, the base's wait). Per
//   element: every property equal at rest on both sides (numbers within 1 px, or 0.02 for values <= 1) must also be equal
//   on hover; a property already different at rest is counted (rest_diffs), not a hover gap. Gap -> rec.hover_props_gap,
//   summary.hover_prop_mismatch, a "HOVER-PROPS:" item on the GAPS line. The extra wait is the only timing change and it
//   happens after the pixel shot; the trigger/motion measurements run on fresh pages and are not affected.
// R18 — AUTONOMOUS interaction-fidelity sweep ("the user's eye, automated").
// For every interactive element on every given route: apply the SAME trigger to live
// and local, and machine-compare three dimensions WITHOUT knowing what to look for:
//   1. EFFECT CLASS  — route / state / noop must match (R13 presence)
//   2. END-STATE     — after-trigger viewport region pixel diff local-vs-live
//   3. MOTION ENERGY — E(t): rAF-sampled sum of |Δrect|+|Δopacity| over all elements
//                      in the trigger's section for 700ms. Catches slide-vs-teleport,
//                      missing tweens, wrong durations — generically (R14-4), without
//                      identifying which element animates.
//   4. HOVER         — real-mouse hover element-region diff (both change or neither)
// NOTE: run once per BREAKPOINT (--bp desktop AND mobile) — mobile-only controls
// (hamburger menus) are invisible at desktop width and never get inventoried.
// Element identity across sites: same INVENTORY run on both DOMs (local is a clone of
// live's DOM, so index+tag+label matching is reliable — unlike cross-layout matching).
// Output: gap-report.json — every mismatch is an actionable build target.
//
// Usage: rdea self-verify [--routes "/,/pricing,/blog"] [--bp desktop|mobile|<name>] [--maxEls 25] [--out DIR]
import { writeFileSync } from 'fs';
import { args, breakpoint, viewportOf, baseOf, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';

const { opt } = args();
const LIVE = baseOf('live'), LOCAL = baseOf('local');
const ROUTES = (opt('routes', '/')).split(',');
const MAX_ELS = +opt('maxEls', '25');
const BP = breakpoint(opt('bp', opt('viewport')));
const VIEWPORT = viewportOf(BP);
const OUT = outDir(opt('out'), `source/public-artifacts/self-verify-${BP.name}`);

// rdea M4.13 (approved): Korean skip words, matched as substrings (no \b: it is ASCII-only); English list unchanged
const ACTION=/\b(delete|remove|send|submit|pay|buy|checkout|logout|sign\s?out|disconnect|revoke|trash|unsubscribe|deactivate)\b|(?:신청|가입|구독|알림|결제|구매|삭제|탈퇴|제출)/i;

// identical inventory on both sides → index-aligned element identity
const INVENTORY=()=>{
  const vis=el=>{const c=getComputedStyle(el);if(c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)===0)return false;const r=el.getBoundingClientRect();return r.width>2&&r.height>2;};
  const sel='a[href],button,[role="button"],[role="tab"],[role="switch"],[onclick],[tabindex],summary,[aria-expanded],select,[class*="cursor-pointer"]';
  const out=[];const seen=new Set();
  document.querySelectorAll(sel).forEach(el=>{
    if(!vis(el))return;
    const cs=getComputedStyle(el);
    const ok=el.tagName==='A'||el.tagName==='BUTTON'||el.tagName==='SELECT'||el.hasAttribute('role')||el.hasAttribute('onclick')||el.hasAttribute('aria-expanded')||cs.cursor==='pointer';
    if(!ok)return;
    const text=(el.textContent||el.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,40);
    const key=el.tagName+'|'+text;
    if(seen.has(key))return; seen.add(key);            // dedup repeats (cards etc.)
    el.setAttribute('data-sv-id',String(out.length));
    const a=el.closest('a[href]');
    out.push({id:out.length,tag:el.tagName.toLowerCase(),label:text||'(icon)',href:a?a.getAttribute('href'):null});
  });
  return out;
};

// M4.8: baseline observer, started right after the load (before the existing 1600 ms wait): keys that change with no input = churn
const DOM_BASELINE=()=>{const W=window;W.__svChurn=new Set();const ids=new WeakMap();let n=0;const id=x=>{let v=ids.get(x);if(v===undefined){v=++n;ids.set(x,v);}return v;};
  W.__svKey=m=>{if(m.type==='attributes'&&m.attributeName==='data-sv-id')return null;const t=m.target.nodeType===1?m.target:m.target.parentElement;if(!t)return null;return id(t)+'|'+(m.type==='attributes'?'a:'+m.attributeName:m.type==='characterData'?'text':'child');};
  W.__svBase=new MutationObserver(ms=>{for(const m of ms){const k=W.__svKey(m);if(k)W.__svChurn.add(k);}});
  W.__svBase.observe(document.documentElement,{subtree:true,attributes:true,childList:true,characterData:true});};
// in-page: trigger element by id and record motion-energy curve E(t) + effect class
const TRIGGER_AND_SAMPLE=(id)=>new Promise(res=>{
  const el=document.querySelector(`[data-sv-id="${id}"]`);
  if(!el){res({err:'gone'});return;}
  el.scrollIntoView({block:'center'});
  // section container = nearest section/main ancestor (bounded tracking scope)
  let sec=el.closest('section,main,nav,footer,[class*="grid"]')||el.parentElement||document.body;
  const tracked=[...sec.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>4&&r.height>4;}).slice(0,120);
  const snap=()=>tracked.map(e=>{const r=e.getBoundingClientRect();const o=+getComputedStyle(e).opacity;return [r.x,r.y,r.width,r.height,o];});
  const url0=location.href; const html0=document.body.innerHTML.length;
  // M4.8: end the baseline (its pending records are churn too), then observe the click window
  const W=window;let domN=0,domEx=0;const kinds={};
  if(W.__svBase){for(const m of W.__svBase.takeRecords()){const k=W.__svKey(m);if(k)W.__svChurn.add(k);}W.__svBase.disconnect();}
  const keyOf=W.__svKey||(m=>(m.type==='attributes'&&m.attributeName==='data-sv-id')?null:'x');
  const mo=new MutationObserver(ms=>{for(const m of ms){const k=keyOf(m);if(!k)continue;if(W.__svChurn&&W.__svChurn.has(k)){domEx++;continue;}domN++;const kd=m.type+(m.attributeName?':'+m.attributeName:'');kinds[kd]=(kinds[kd]||0)+1;}});
  mo.observe(document.documentElement,{subtree:true,attributes:true,childList:true,characterData:true});
  let prev=snap();
  const curve=[];const raw=[];const t0=performance.now();
  try{el.click();}catch(e){res({err:'click'});return;}
  const loop=()=>{
    const now=snap();let E=0;
    for(let i=0;i<now.length;i++){const a=prev[i],b=now[i];if(!a||!b)continue;E+=Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])+Math.abs(a[3]-b[3])+100*Math.abs(a[4]-b[4]);}
    curve.push([Math.round(performance.now()-t0),Math.round(E)]);raw.push([+(performance.now()-t0).toFixed(2),+E.toFixed(3)]);
    prev=now;
    if(performance.now()-t0<700)requestAnimationFrame(loop);
    else{
      const urlChanged=location.href!==url0;
      const domLenChanged=Math.abs(document.body.innerHTML.length-html0)>30;   // the pre-M4.8 rule, kept for A/B only
      for(const m of mo.takeRecords()){const k=keyOf(m);if(!k)continue;if(W.__svChurn&&W.__svChurn.has(k)){domEx++;continue;}domN++;const kd=m.type+(m.attributeName?':'+m.attributeName:'');kinds[kd]=(kinds[kd]||0)+1;}
      mo.disconnect();
      const domChanged=domN>0;
      res({curve,raw,effect:urlChanged?'route':(domChanged||curve.some(([,e])=>e>8)?'state':'noop'),to:urlChanged?location.pathname:null,dom:{mutations:domN,kinds,churn_excluded:domEx,churn_keys:W.__svChurn?W.__svChurn.size:null,len_changed:domLenChanged}});
    }
  };
  requestAnimationFrame(loop);
});

function motionStats(curve,raw){
  if(!curve||!curve.length)return {dur:0,total:0,frames:0,span:0,total_raw:0};
  const active=curve.filter(([,e])=>e>8);
  const dur=active.length?active[active.length-1][0]:0;
  // M4.10: energy span from the unrounded per-frame energy (5 %..95 % of cumulative energy)
  let span=0,tot=0;
  if(raw&&raw.length){tot=raw.reduce((s,[,e])=>s+e,0);
    if(tot>=10){let c=0,t5=null,t95=null;for(const [t,e] of raw){c+=e;if(t5===null&&c>=0.05*tot)t5=t;if(t95===null&&c>=0.95*tot)t95=t;}span=+((t95??0)-(t5??0)).toFixed(1);}}
  // evidence only (no verdict uses it yet): largest gap between sampled frames; a main-thread stall delivers the remaining
  // motion in one late frame and moves both span and duration (M4.10: one identical-page Yearly false gap)
  let maxGap=0;if(raw)for(let i=1;i<raw.length;i++)maxGap=Math.max(maxGap,raw[i][0]-raw[i-1][0]);
  return {dur, total:Math.round(curve.reduce((s,[,e])=>s+e,0)), frames:active.length, span, total_raw:+tot.toFixed(2), max_frame_gap_ms:+maxGap.toFixed(1)};
}
const SPAN_TOL_MS=40, SPAN_TOL_REL=0.25;   // M4.10 provisional, see header
// rdea M4.11 (approved methodology change): STALL RETRY. A main-thread stall inside the 700 ms click window delivers the rest
// of the motion in one late frame and moves span and duration while the distance is equal (M4.10: idle run 22, and a planted
// 180 ms stall reproduced it 2/2). When both sides are `state` and either side's largest frame interval exceeds
// STALL_GAP_MS, both sides are clicked once more, each on a fresh page (the same procedure), and the retry's measurement is
// used. If the retry stalls again on a side that stalled the first time, the control gets a visible STALL finding
// (summary.stall_findings) and its motion verdict is STALL. A stall on the other side only, or none, uses the retry normally.
// STALL_GAP_MS PROVISIONAL: non-stall frame intervals measured <= 25.8 ms (M4.9 harness), idle p99 20 ms with hiccups to 58 ms (M4.11);
// stalls measured 157.4 ms (M4.9) and 180-189 ms (planted).
const STALL_GAP_MS=100;   // M4.12: 50 -> 100 (50 fired on back-to-back 51/58 ms hiccups on identical pages; stalls measured 157-189 ms)
const maxFrameGap=(r)=>{let g=0;const raw=(r&&r.raw)||[];for(let i=1;i<raw.length;i++)g=Math.max(g,raw[i][0]-raw[i-1][0]);return +g.toFixed(1);};

// M4.7 P5-2: the base's property list and comparison, verbatim
const HPROPS=['background-color','color','opacity','transform','border-top-color','box-shadow','filter','text-decoration-color','fill','stroke','visibility','display','width','height'];
const HSTYLE=([id,props])=>{const el=document.querySelector(`[data-sv-id="${id}"]`);if(!el)return null;return [el,...el.querySelectorAll('*')].slice(0,300).map(n=>{const cs=getComputedStyle(n);return props.map(p=>cs.getPropertyValue(p));});};
const near=(a,b)=>{if(a===b)return true;const na=(a.match(/-?[\d.]+/g)||[]).map(Number),nb=(b.match(/-?[\d.]+/g)||[]).map(Number);if(na.length!==nb.length||a.replace(/-?[\d.]+/g,'#')!==b.replace(/-?[\d.]+/g,'#'))return false;return na.every((x,k)=>Math.abs(x-nb[k])<=(Math.abs(x)<=1&&Math.abs(nb[k])<=1?0.02:1));};
function hoverProps(R,L){ // R = live {rest,hover}, L = local
  const why=[],restDiffs=[];let refChanges=0;const n=Math.min(R.rest.length,L.rest.length);
  for(let e=0;e<n;e++)for(let q=0;q<HPROPS.length;q++){
    if(R.rest[e][q]!==R.hover[e][q])refChanges++;
    if(!near(R.rest[e][q],L.rest[e][q])){restDiffs.push(`#${e} ${HPROPS[q]}`);continue;}
    if(!near(R.hover[e][q],L.hover[e][q]))why.push(`#${e} ${HPROPS[q]} hover live ${R.hover[e][q]} local ${L.hover[e][q]}`);}
  if(R.rest.length!==L.rest.length)restDiffs.push(`node count live ${R.rest.length} local ${L.rest.length}`);
  return {verdict:why.length?'FAIL':refChanges?'PASS':'NO_HOVER_CHANGE_ON_REF',live_hover_changes:refChanges,why:why.slice(0,8),rest_diffs:restDiffs.slice(0,8)};
}

const b=await launchBrowser();
const report=[];const checked=[];const summary={routes:ROUTES.length,elements:0,effect_mismatch:0,motion_mismatch:0,hover_mismatch:0,matched:0,hover_prop_mismatch:0,stall_retries:0,stall_findings:0};

for(const route of ROUTES){
  // inventory from LIVE (source of truth); apply same ids to local by re-running inventory
  const ctxL=await openContext(b,'live',{label:`self-verify:${BP.name}:${route}`,viewport:VIEWPORT});
  const ctxC=await openContext(b,'local',{viewport:VIEWPORT});
  const pl=await ctxL.newPage(), pc=await ctxC.newPage();
  const open=async(p,base)=>{await nav(p,base.replace(/\/$/,'')+route,{purpose:'self-verify'});await p.waitForTimeout(1800);};
  try{await open(pl,LIVE);await open(pc,LOCAL);}catch(e){report.push({route,err:String(e).slice(0,60)});continue;}
  const invL=await pl.evaluate(INVENTORY);
  const invC=await pc.evaluate(INVENTORY);
  // align by label+tag (clone DOMs ≈ identical inventories)
  const cMap=new Map(invC.map(e=>[e.tag+'|'+e.label,e.id]));
  const els=invL.slice(0,MAX_ELS);
  console.log(`[${route}] live inventory ${invL.length} (checking ${els.length}) | local ${invC.length}`);
  for(const el of els){
    if(ACTION.test(el.label))continue;
    const localId=cMap.get(el.tag+'|'+el.label);
    summary.elements++;
    const rec={route,el:el.label,tag:el.tag};
    if(localId===undefined){rec.gap='ELEMENT-MISSING-LOCALLY';report.push(rec);summary.effect_mismatch++;continue;}
    // EXTERNAL anchors (target=_blank): clicking measures popup/blocked-popup side
    // effects, not fidelity. If both sides carry the SAME external href → matched.
    if(el.href && /^https?:/.test(el.href)){
      const cEl=invC.find(e=>e.id===localId);
      if(cEl && cEl.href===el.href){summary.matched++;continue;}
      rec.gap=`EXTERNAL-HREF live=${el.href?.slice(0,60)} local=${invC.find(e=>e.id===localId)?.href?.slice(0,60)}`;summary.effect_mismatch++;report.push(rec);continue;
    }
    // HOVER check (element-region screenshot diff, real mouse)
    const hover=async(p,id)=>{try{
      const loc=p.locator(`[data-sv-id="${id}"]`).first();
      await loc.scrollIntoViewIfNeeded({timeout:1500});
      const bb=await loc.boundingBox();if(!bb)return null;
      await p.mouse.move(2,2);await p.waitForTimeout(120);
      const s0=await loc.screenshot({timeout:1500});
      const pr=await p.evaluate(HSTYLE,[id,HPROPS]).catch(()=>null);   // M4.7: rest properties, right after the rest shot
      await p.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2);await p.waitForTimeout(280);
      const s1=await loc.screenshot({timeout:1500});
      await p.waitForTimeout(420);const ph=await p.evaluate(HSTYLE,[id,HPROPS]).catch(()=>null);   // M4.7: hover properties
      return {px:!s0.equals(s1),props:pr&&ph?{rest:pr,hover:ph}:null};
    }catch{return null;}};
    const [HL,HC]=[await hover(pl,el.id),await hover(pc,localId)];
    const [hl,hc]=[HL?HL.px:null,HC?HC.px:null];
    if(hl!==null&&hc!==null&&hl!==hc){rec.hover_gap=`live=${hl} local=${hc}`;summary.hover_mismatch++;}
    if(HL&&HC&&HL.props&&HC.props){const hp=hoverProps(HL.props,HC.props);rec.hover_props=hp.verdict;if(hp.verdict==='FAIL'){rec.hover_props_gap=hp.why;summary.hover_prop_mismatch++;}if(hp.rest_diffs.length)rec.hover_props_rest_diffs=hp.rest_diffs;}
    // TRIGGER + motion-energy on both (fresh pages to avoid state pollution)
    const run=async(base,id)=>{const p=await (base===LIVE?ctxL:ctxC).newPage();try{await nav(p,base.replace(/\/$/,'')+route,{purpose:'self-verify'});await p.evaluate(DOM_BASELINE);await p.waitForTimeout(1600);await p.evaluate(INVENTORY);const r=await p.evaluate(TRIGGER_AND_SAMPLE,id);
      // END-STATE: full-viewport screenshot of the post-trigger state (dimension 2 —
      // "did it open" isn't enough; the OPENED state must LOOK the same).
      if(r&&!r.err&&r.effect==='state'){try{r.shot=await p.screenshot();}catch{}}
      await p.close();return r;}catch(e){try{await p.close();}catch{};return {err:String(e).slice(0,40)};}};
    let rl=await run(LIVE,el.id), rc=await run(LOCAL,localId);
    // M4.11 stall retry (see STALL_GAP_MS)
    let stallInfo=null;
    if(!rl.err&&!rc.err&&rl.effect==='state'&&rc.effect==='state'){
      const g1={live:maxFrameGap(rl),local:maxFrameGap(rc)};const s1=['live','local'].filter(k=>g1[k]>STALL_GAP_MS);
      if(s1.length){summary.stall_retries++;
        const rl2=await run(LIVE,el.id), rc2=await run(LOCAL,localId);
        const g2={live:maxFrameGap(rl2),local:maxFrameGap(rc2)};const s2=['live','local'].filter(k=>g2[k]>STALL_GAP_MS);
        const again=s1.filter(k=>s2.includes(k));
        stallInfo={first_max_frame_gap_ms:g1,first_stalled:s1,first_motion:{live:motionStats(rl.curve,rl.raw),local:motionStats(rc.curve,rc.raw)},retry_max_frame_gap_ms:g2,retry_stalled:s2,stall_again:again};
        rl=rl2;rc=rc2;}}
    // M4.8: per-control record of both rules on THIS run (old = innerHTML length > 30 or energy; new = DOM changes or energy)
    const oldEff=(r)=>!r||r.err?null:r.effect==='route'?'route':((r.dom&&r.dom.len_changed)||(r.curve||[]).some(([,e])=>e>8)?'state':'noop');
    const crow={route,el:el.label,tag:el.tag};checked.push(crow);if(stallInfo)crow.stall_retry=stallInfo;Object.assign(crow,{live:rl.err?{err:rl.err}:{effect:rl.effect,effect_old_rule:oldEff(rl),dom:rl.dom},local:rc.err?{err:rc.err}:{effect:rc.effect,effect_old_rule:oldEff(rc),dom:rc.dom}});
    if(!rl.err&&!rc.err&&rl.effect==='state'&&rc.effect==='state'){
      // M4.10: both motion rules on THIS run, for every state control (the verdict below uses the new one)
      const a=motionStats(rl.curve,rl.raw),c=motionStats(rc.curve,rc.raw);const durRaw=Math.abs(a.dur-c.dur)>120;
      // M4.12 (approved): the 120 ms duration rule applies only when BOTH sides show sustained motion (span > 0). A single-jump
      // control (span 0 on both sides, e.g. text written when a request returns) is not judged on duration: its "duration" is
      // the request latency (M4.11: Save draft 166 vs 14 ms on identical pages).
      const durApplies=a.span>0&&c.span>0;const durGap=durApplies&&durRaw;
      const spanAllowed=Math.max(SPAN_TOL_MS,SPAN_TOL_REL*Math.max(a.span,c.span));
      crow.motion={live:a,local:c,span_delta:+Math.abs(a.span-c.span).toFixed(1),span_allowed:+spanAllowed.toFixed(1),dur_gap:durGap,
        dur_rule:durApplies?'applied':'not_applied (single jump: span 0 on '+(a.span>0?'local':c.span>0?'live':'both sides')+')',
        new_rule_gap:durGap||Math.abs(a.span-c.span)>spanAllowed,old_rule_gap:durRaw||((a.frames>=3)!==(c.frames>=3))};}
    if(rl.err||rc.err){rec.skip=`${rl.err||''}/${rc.err||''}`;report.push(rec);continue;}
    if(rl.effect!==rc.effect){rec.gap=`EFFECT live=${rl.effect}${rl.to?'→'+rl.to:''} local=${rc.effect}${rc.to?'→'+rc.to:''}`;summary.effect_mismatch++;report.push(rec);continue;}
    rec.effect=rl.effect;
    if(rl.effect==='state'){
      // END-STATE pixel diff (coarse byte-sample is useless on PNG; do a cheap
      // dimension+sampled-decode check via sharpless approach: compare sizes + a
      // sparse raw-buffer sample after both shots exist — full PIL-grade diff is the
      // caller's job; here flag when shots differ massively in byte length ratio)
      if(rl.shot&&rc.shot){
        const ratio=Math.min(rl.shot.length,rc.shot.length)/Math.max(rl.shot.length,rc.shot.length);
        rec.endStateBytesRatio=+ratio.toFixed(2);
        if(ratio<0.55){rec.gap=`END-STATE differs (png size ratio ${ratio.toFixed(2)} — opened UI likely structurally different)`;summary.endstate_mismatch=(summary.endstate_mismatch||0)+1;
          // save both for human/PIL inspection
          try{writeFileSync(`${OUT}/endstate_${route.replace(/\W+/g,'_')}_${el.label.replace(/\W+/g,'_').slice(0,20)}_live.png`,rl.shot);writeFileSync(`${OUT}/endstate_${route.replace(/\W+/g,'_')}_${el.label.replace(/\W+/g,'_').slice(0,20)}_local.png`,rc.shot);}catch{}
          report.push(rec);continue;}
        // always save pairs for offline PIL diff when motion/effect matched (cheap evidence)
        try{writeFileSync(`${OUT}/es_${route.replace(/\W+/g,'_')}_${el.label.replace(/\W+/g,'_').slice(0,20)}_live.png`,rl.shot);writeFileSync(`${OUT}/es_${route.replace(/\W+/g,'_')}_${el.label.replace(/\W+/g,'_').slice(0,20)}_local.png`,rc.shot);}catch{}
      }
      const ml=crow.motion.live, mc=crow.motion.local;
      rec.motion={live:ml,local:mc,span_allowed:crow.motion.span_allowed,old_rule_gap:crow.motion.old_rule_gap};
      if(stallInfo){rec.stall_retry=stallInfo;
        if(stallInfo.stall_again.length){const k=stallInfo.stall_again;rec.motion.verdict='STALL';crow.motion.verdict='STALL';
          rec.gap=`STALL side=${k.join('+')} max_frame_gap_ms first live=${stallInfo.first_max_frame_gap_ms.live} local=${stallInfo.first_max_frame_gap_ms.local}, retry live=${stallInfo.retry_max_frame_gap_ms.live} local=${stallInfo.retry_max_frame_gap_ms.local} (> ${STALL_GAP_MS} ms both times; motion not judged)`;
          summary.stall_findings++;report.push(rec);continue;}}
      crow.motion.verdict=crow.motion.new_rule_gap?'GAP':'PASS';
      // M4.10 mismatch: duration differs > 120 ms (unchanged) OR energy span differs beyond max(40 ms, 25 % of the larger span)
      if(crow.motion.new_rule_gap){rec.gap=`MOTION live_span=${ml.span}ms local_span=${mc.span}ms (allowed Δ ${crow.motion.span_allowed}) live_dur=${ml.dur}ms(${ml.frames}f) local_dur=${mc.dur}ms(${mc.frames}f)`;summary.motion_mismatch++;report.push(rec);continue;}
    }
    if(rl.effect==='route' && rl.to!==rc.to){rec.gap=`DEST live→${rl.to} local→${rc.to}`;summary.effect_mismatch++;report.push(rec);continue;}
    summary.matched++;
    if(rec.hover_gap||rec.hover_props_gap)report.push(rec);
  }
  await ctxL.close();await ctxC.close();
}
writeFileSync(`${OUT}/gap-report.json`,JSON.stringify({summary,gaps:report,checked},null,2));
console.log('\nSUMMARY:',JSON.stringify(summary));
console.log('GAPS:');
report.filter(r=>r.gap||r.hover_gap||r.hover_props_gap).forEach(r=>console.log(`  [${r.route}] «${r.el}» ${r.gap||''} ${r.hover_gap?('HOVER:'+r.hover_gap):''}${r.hover_props_gap?(' HOVER-PROPS: '+r.hover_props_gap.slice(0,2).join(' | ')):''}`));
await b.close();
console.log('→', OUT);
finish([`${OUT}/gap-report.json`]);
