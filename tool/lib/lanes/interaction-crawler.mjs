#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script interaction-crawler.mjs. Changes, nothing else:
//   --side live|local [--route /] replaces --seed (seed = config reference origin or local_url + route);
//   --bp <config breakpoint> replaces the hardcoded 1440x900; contexts via launchBrowser + newGuardedContext/
//   newLocalContext (guard UA); live navigation via gotoLive (domcontentloaded 90 s; no 'commit' retry on live, local
//   keeps the original domcontentloaded 40 s -> commit 30 s retry); --cdp attaches through lanes/attach.mjs (loopback
//   debug port only, reference side only, --consent required, pages armed GET/HEAD-only); default out =
//   <target>/source/public-artifacts/interaction-crawl/<side>-<bp> (was ./interaction-crawl); a live network failure
//   invalidates interaction-ledger.json + route-graph.json (exit 4). M4.3: only the START page answering 4xx/5xx fails
//   the run (exit 6 + HTTP-FAIL marker); other pages that do are listed in http_findings (url, status, found_from).
// Unified interaction crawler (R12) — fuses route discovery (§4') + in-page state
// exploration (§3d) into ONE BFS over a combined (route + in-page-state) graph.
//
// Node = { url, statePath:[clickText,...] }.  Edge = any interaction.
// For each node: reach it (goto url + replay statePath), inventory every interactive
// element, and TRIGGER each by its affordance:
//   - hover  → capture if it changes the view (hover state)
//   - focus  → capture if it changes the view (focus ring)
//   - click  → observe effect: URL change → ROUTE edge (enqueue new route)
//                              same URL + DOM change → STATE edge (enqueue new state)
//                              no change → no-op
//   - destructive (denylist) → recorded, NOT triggered
//   - external origin → recorded, NOT followed
// Everything is counted in interaction-ledger.json (coverage). visited-set dedups by
// url (routes) and signature (states). BFS via explicit queue (shift = FIFO).
//
// Usage:
//   rdea interaction-crawler [--side live|local] [--route /] [--bp desktop] [--out DIR]
//        [--cdp 9222 --consent | --storageState f.json] [--maxNodes 120] [--maxEls 50]
//        [--stateDepth 2] [--sampleClass] [--pixelDiff]   ([--keyboard] probes Cmd/Ctrl+K, "/")
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, statusAllowed } from './common.mjs';
import { attach, armPage, requireConsent, attachStats } from './attach.mjs';

const { opt, has } = args();
const SIDE = opt('side','live'); const BP = breakpoint(opt('bp'));
const SEED = join(baseOf(SIDE), opt('route','/')); const OUT = outDir(opt('out'), `source/public-artifacts/interaction-crawl/${SIDE}-${BP.name}`);
const CDP = opt('cdp',null); const STORAGE = opt('storageState',null);
const MAX_NODES = +opt('maxNodes','120'); const MAX_ELS = +opt('maxEls','50');
const STATE_DEPTH = +opt('stateDepth','2'); const SAMPLE_CLASS = has('sampleClass'); const KEYBOARD = has('keyboard'); const PIXELDIFF = has('pixelDiff');
if(CDP){ if(SIDE!=='live') die('--cdp 는 --side live 에서만 씁니다.'); requireConsent(has,'interaction-crawler --cdp'); }
const ORIGIN = new URL(SEED).origin;
// rdea M4.13 (approved): Korean skip words, matched as substrings (no \b: it is ASCII-only); English list unchanged
const ACTION=/\b(delete|remove|send|submit|pay|buy|checkout|logout|sign\s?out|disconnect|revoke|trash|unsubscribe|deactivate|delete account)\b|(?:신청|가입|구독|알림|결제|구매|삭제|탈퇴|제출)/i;
const norm=(u)=>{try{const x=new URL(u,ORIGIN);x.hash='';let s=x.href.replace(/\/$/,'');return s||x.origin;}catch{return null;}};

let browser,ctx,owns=false;
if(CDP){({browser,ctx}=await attach(CDP));}
else{browser=await launchBrowser();owns=true;ctx=await openContext(browser,SIDE,{label:`crawler:${BP.name}`,viewport:viewportOf(BP),deviceScaleFactor:1,...(STORAGE?{storageState:STORAGE}:{})});}

// In-page inventory of interactive elements (returns serializable list).
const INVENTORY = () => {
  const vis=(el)=>{const c=getComputedStyle(el);if(c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)===0)return false;const r=el.getBoundingClientRect();return r.width>2&&r.height>2;};
  const sel='a[href],button,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="switch"],[role="checkbox"],[onclick],[tabindex],summary,[aria-expanded],[data-state],input,select,textarea,[class*="cursor-pointer"],.react-flow__node,[class*="react-flow__node"],[data-id]';
  const out=[];
  document.querySelectorAll(sel).forEach((el)=>{
    if(!vis(el))return;
    const cs=getComputedStyle(el);
    const cls0=(el.className||'').toString();
    const handlerish = el.tagName==='A'||el.tagName==='BUTTON'||el.tagName==='INPUT'||el.tagName==='SELECT'||el.tagName==='TEXTAREA'||el.hasAttribute('role')||el.hasAttribute('onclick')||el.hasAttribute('tabindex')||el.hasAttribute('aria-expanded')||cs.cursor==='pointer'||/react-flow__node/.test(cls0)||(el.hasAttribute('data-id')&&cs.cursor!=='default');
    if(!handlerish)return;
    const a=el.closest('a[href]');const href=a?a.getAttribute('href'):null;
    const svg=el.querySelector('svg');
    const text=(el.textContent||el.getAttribute('aria-label')||el.getAttribute('title')||el.getAttribute('placeholder')||'').trim().slice(0,50);
    const cls=(el.className||'').toString().slice(0,60);
    const id=out.length;
    // STAMP a stable handle on EVERY interactive element (text or icon-only) so we
    // can trigger it by id regardless of text — fixes icon-button misses.
    el.setAttribute('data-crawl-id', String(id));
    const isIcon=!text && (!!svg || el.tagName==='BUTTON' || el.getAttribute('role')==='button');
    const label=text || (el.getAttribute('aria-label')||'') || (isIcon?('(icon'+(svg&&svg.getAttribute('class')?':'+svg.getAttribute('class').split(' ')[0]:'')+')'):('('+el.tagName.toLowerCase()+')'));
    const r=el.getBoundingClientRect();
    // page-coords bbox — stable element identity for cross-site parity matching
    // (visual clones place elements at the same positions; far more robust than text).
    const pos={x:Math.round(r.left+scrollX),y:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height)};
    out.push({id,tag:el.tagName.toLowerCase(),role:el.getAttribute('role'),text,label,isIcon,cls,href,pos,key:el.tagName+'|'+(text||label)+'|'+cls});
  });
  return out;
};
async function pageSig(page){const els=await page.evaluate(INVENTORY);const blen=await page.evaluate(()=>document.body.innerText.length);return {els, sig: els.map(e=>e.key).sort().join(';')+'#'+blen};}
async function reach(node){
  // Use 'domcontentloaded' (+ settle), NOT 'networkidle': animated/streaming sites
  // (WebGL shaders, RSC streaming, polling) never reach networkidle → false unreached.
  // rdea M4.3: the START page answering 4xx/5xx fails the run (nav default: exit 6 + marker); any other page that does
  // is recorded in http_findings (url, status, found-from) and skipped: reach() returns 'http'.
  const bs=node.url===START?'fail':'return'; let resp=null;
  try{resp=await nav(page,node.url,{waitUntil:'domcontentloaded',timeout:40000,purpose:'interaction-crawler',badStatus:bs});}catch{if(page.context().__guardArmed)return false;try{resp=await nav(page,node.url,{waitUntil:'commit',timeout:30000,badStatus:bs});}catch{return false;}}
  if(resp&&resp.status()>=400&&!statusAllowed(resp.status())){ if(!httpFindings.some(f=>f.url===node.url)) httpFindings.push({url:node.url,status:resp.status(),found_from:node.from||null}); return 'http'; }
  await page.waitForTimeout(1500);  // hydration/render settle (no networkidle dependency)
  // Replay the state-path by stable id (re-stamp the DOM at each step, then click by
  // data-crawl-id) — works for icon-only state-openers that getByText cannot locate.
  for(const step of node.statePath){
    try{ await page.evaluate(INVENTORY); await page.locator(`[data-crawl-id="${step}"]`).first().click({timeout:2500,force:true}); await page.waitForTimeout(450); }catch{return false;}
  }
  try{ await page.evaluate(INVENTORY); }catch{}  // stamp final state so locById(id) works
  return true;
}
const locById=(id)=>page.locator(`[data-crawl-id="${id}"]`).first();
async function viewHash(page){return page.evaluate(()=>{const b=document.body.innerHTML;let h=0;for(let i=0;i<b.length;i+=7){h=(h*31+b.charCodeAt(i))|0;}return h+'|'+b.length;});}

const page = await ctx.newPage();
if(CDP) await armPage(page);
const visitedUrl=new Set(), visitedState=new Set();
const routes=new Set(), external=new Map();
const ledger=[]; // per (node, element, affordance)
const tally={elements:0, hover_state:0, pointer_follow:0, animated:0, focus_state:0, click_route:0, click_state:0, visual_state:0, noop:0, destructive:0, external:0, unreached:0, nodes:0, captures:0};

// R13-3 — pointer probe: move the cursor across a grid over the element and screenshot
// at each position. Classifies: no effect / binary hover (all hover shots equal, ≠ baseline)
// / pointer-follow continuous (shots differ FROM EACH OTHER → tilt/parallax/magnetic,
// a JS pointermove effect CSS can't express). Returns {hover, pointerFollow}.
async function pointerProbe(loc){
  // scroll into view FIRST, then read bbox (viewport-relative, in-view) so mouse.move
  // targets the real on-screen position — and screenshot won't re-scroll mid-probe.
  try{ await loc.scrollIntoViewIfNeeded({timeout:1500}); }catch{ return {}; }
  let bb; try{ bb=await loc.boundingBox(); }catch{ return {}; }
  if(!bb || bb.width<4 || bb.height<4) return {};
  const vp=page.viewportSize()||viewportOf(BP);
  if(bb.y<0 || bb.y>vp.height-4) return {};  // still off-screen
  const cl=(v,max)=>Math.max(2,Math.min(max-2,Math.round(v)));
  const pts=[[0.12,0.12],[0.88,0.12],[0.5,0.5],[0.12,0.88],[0.88,0.88]].map(([fx,fy])=>[cl(bb.x+bb.width*fx,vp.width),cl(bb.y+bb.height*fy,vp.height)]);
  const away=[cl(bb.x-30,vp.width),cl(bb.y-30,vp.height)];
  try{ await page.mouse.move(away[0],away[1]); await page.waitForTimeout(160); }catch{}
  // TEMPORAL GUARD: two shots at the SAME (parked) position. If they differ, the
  // element animates over TIME (spinner/loop/clock) → cross-position diffs would be
  // confounded → mark 'animated', don't claim hover/pointer-follow (avoid false positives).
  let b1,b2; try{ b1=await loc.screenshot({timeout:1500}); await page.waitForTimeout(170); b2=await loc.screenshot({timeout:1500}); }catch{ return {}; }
  if(!b1.equals(b2)) return {animated:true};
  const SETTLE=320;  // let any hover transition finish so a shot reflects POSITION, not mid-transition
  const shots=[];
  for(const [x,y] of pts){ try{ await page.mouse.move(x,y); await page.waitForTimeout(SETTLE); shots.push(await loc.screenshot({timeout:1500})); }catch{ shots.push(null); } }
  const valid=shots.filter(Boolean); if(valid.length<2) return {hover: valid.length?!valid[0].equals(b1):false};
  const hover=valid.some(s=>!s.equals(b1));
  // candidate: shots vary BY position. Confirm DETERMINISM (A-B-A): re-shoot point[0];
  // if it matches its first shot, the appearance is a deterministic function of pointer
  // position = true pointer-follow (tilt/parallax). If it differs, it was transition noise.
  let varies=false; for(let i=1;i<valid.length;i++){ if(!valid[i].equals(valid[0])){ varies=true; break; } }
  let pointerFollow=false;
  if(varies){ try{ await page.mouse.move(pts[0][0],pts[0][1]); await page.waitForTimeout(SETTLE); const reA=await loc.screenshot({timeout:1500}); pointerFollow=reA.equals(shots[0]); }catch{} }
  try{ await page.mouse.move(2,2); }catch{}
  return {hover, pointerFollow};
}
const START=norm(SEED); const httpFindings=[]; // rdea M4.3
const frontier=[{url:START, statePath:[]}];
const sampledClasses=new Set();

while(frontier.length && tally.nodes<MAX_NODES){
  const node=frontier.shift();
  const nodeKey=node.url+'§'+node.statePath.join('>');
  if(node.statePath.length===0){ if(visitedUrl.has(node.url))continue; visitedUrl.add(node.url); routes.add(node.url); }
  const rr=await reach(node); if(rr==='http'){ routes.delete(node.url); continue; } // rdea M4.3: recorded in http_findings, not crawled, not a route
  if(!rr){ tally.unreached++; ledger.push({node:nodeKey,unreached:true}); continue; }
  const reachedSig=(await pageSig(page)).sig;
  if(node.statePath.length>0){ if(visitedState.has(reachedSig))continue; visitedState.add(reachedSig); }
  tally.nodes++;
  const {els}=await pageSig(page);
  const slugBase=`n${tally.nodes}_${(new URL(node.url).pathname.replace(/\W+/g,'-')||'root')}${node.statePath.length?'__'+node.statePath.length:''}`;
  // PASS 1 — LINKS (uncapped: harvesting an href is cheap, and a distinct href is a
  // distinct route; never let MAX_ELS or sampling drop a route). Collect non-links for pass 2.
  const nonLinks=[];
  for(const el of els){
    if(!el.href){ nonLinks.push(el); continue; }
    tally.elements++;
    const rec={node:nodeKey, el:el.text||'('+el.tag+')', tag:el.tag, cls:el.cls, href:el.href, pos:el.pos};
    const n=norm(el.href);
    if(!n || el.href.startsWith('mailto:') || el.href.startsWith('tel:') || el.href.startsWith('#')){ rec.affordance=el.href.startsWith('#')?'anchor':'mailto/tel'; ledger.push(rec); continue; }
    const host=new URL(n).host;
    if(host!==new URL(ORIGIN).host){ if(!external.has(host))external.set(host,new Set()); external.get(host).add(n); rec.affordance='external'; tally.external++; ledger.push(rec); continue; }
    rec.click='route'; rec.to=new URL(n).pathname; tally.click_route++;
    if(!visitedUrl.has(n)) frontier.push({url:n,statePath:[],from:node.url});
    ledger.push(rec);
  }
  // PASS 2 — non-link interactive controls (capped, expensive triggers: hover/focus/click)
  let ei=0;
  for(const el of nonLinks){
    if(ei>=MAX_ELS)break; ei++;
    tally.elements++;
    const lbl=el.label||el.text||'('+el.tag+')';
    const rec={node:nodeKey, el:lbl, tag:el.tag, cls:el.cls, icon:!!el.isIcon, pos:el.pos};
    if(ACTION.test(el.text||el.label||'')){ rec.affordance='destructive-skip'; tally.destructive++; ledger.push(rec); continue; }
    if(SAMPLE_CLASS && el.cls){ if(sampledClasses.has(el.cls)){ rec.sampledDup=true; ledger.push(rec); continue; } sampledClasses.add(el.cls); }
    // locate by STABLE ID (works for text AND icon-only buttons)
    const locOf=()=>locById(el.id);
    // (2) HOVER + pointer-follow via grid probe (R13-3): catches CSS :hover AND
    // pointer-position-continuous effects (tilt/parallax/magnetic) that a single
    // center-hover misses (tilt ≈ 0 at center).
    try{ if(!(await reach(node)))throw 0; const pp=await pointerProbe(locOf()); if(pp.hover){ rec.hover=true; tally.hover_state++; } if(pp.pointerFollow){ rec.pointerFollow=true; tally.pointer_follow++; } if(pp.animated){ rec.animated=true; tally.animated++; } }catch{}
    // FOCUS via element-screenshot diff
    try{ if(!(await reach(node)))throw 0; const loc=locOf(); const b=await loc.screenshot({timeout:1500}); await loc.focus({timeout:1500}); await page.waitForTimeout(150); const a=await loc.screenshot({timeout:1500}); if(!b.equals(a)){ rec.focus=true; tally.focus_state++; } }catch{}
    // CLICK (effect-based). Primary = cheap DOM/URL detection. ADDITIVE pixel fallback
    // (--pixelDiff): when DOM says no-op, screenshot-diff catches VISUAL-ONLY changes
    // (canvas re-render, CSS transform, highlight, equal-length content swap) that the
    // innerHTML hash misses — e.g. react-flow node select, segmented-tab content swap.
    try{
      if(!(await reach(node)))throw 0;
      const before=await viewHash(page);
      const shotBefore = PIXELDIFF ? await page.screenshot().catch(()=>null) : null;
      await locOf().click({timeout:2500,force:true}); await page.waitForTimeout(550);
      const nowUrl=page.url(); const nowPath=norm(nowUrl); const after=await viewHash(page);
      if(new URL(nowUrl).origin!==ORIGIN){ rec.click='external'; tally.external++; }
      else if(nowPath!==node.url){ rec.click='route'; rec.to=new URL(nowUrl).pathname; tally.click_route++; if(!visitedUrl.has(nowPath)) frontier.push({url:nowPath,statePath:[],from:node.url}); }
      else if(after!==before){ rec.click='state'; tally.click_state++; if(node.statePath.length<STATE_DEPTH){ frontier.push({url:node.url,statePath:[...node.statePath,el.id]}); } try{await page.screenshot({path:`${OUT}/${slugBase}_${ei}.png`});tally.captures++;rec.capture=`${slugBase}_${ei}.png`;}catch{} }
      else if(PIXELDIFF && shotBefore){ const shotAfter=await page.screenshot().catch(()=>null); if(shotAfter && !shotBefore.equals(shotAfter)){ rec.click='state'; rec.visualOnly=true; tally.click_state++; tally.visual_state++; try{await page.screenshot({path:`${OUT}/${slugBase}_${ei}_vis.png`});rec.capture=`${slugBase}_${ei}_vis.png`;}catch{} } else { rec.click='noop'; tally.noop++; } }
      else { rec.click='noop'; tally.noop++; }
    }catch(e){ rec.click='err'; }
    ledger.push(rec);
  }
  if(KEYBOARD){ for(const combo of [['Meta','KeyK'],['Control','KeyK'],['/']]){ try{ if(!(await reach(node)))break; const before=await viewHash(page); await page.keyboard.press(combo.length>1?`${combo[0]}+${combo[1]}`:combo[0]); await page.waitForTimeout(400); const after=await viewHash(page); if(after!==before){ tally.click_state++; ledger.push({node:nodeKey,affordance:'keyboard',combo:combo.join('+'),effect:'state'}); try{await page.screenshot({path:`${OUT}/${slugBase}_kbd_${combo.join('')}.png`});}catch{} } }catch{} } }
}

const cov = tally.elements? +( (tally.elements - tally.unreached) / tally.elements *100).toFixed(1):0;
const out={ seed:SEED, origin:ORIGIN, converged: frontier.length===0, frontier_left:frontier.length,
  routes:[...routes].sort(), external_domains:[...external.keys()],
  http_findings:httpFindings, // rdea M4.3: pages reached while crawling that answered 4xx/5xx (url, status, found_from)
  coverage:{ interactive_elements_triggered: tally.elements, reach_coverage_pct: cov, nodes_visited: tally.nodes, ...tally,
    note:'every interactive element triggered by affordance (hover/focus/click/pointer-grid); effects classified; destructive & external recorded-not-triggered' },
  ledger };
writeFileSync(`${OUT}/interaction-ledger.json`, JSON.stringify(out,null,2));
writeFileSync(`${OUT}/route-graph.json`, JSON.stringify({routes:[...routes].sort(), external:[...external.entries()].map(([h,s])=>({host:h,urls:[...s].slice(0,15)}))},null,2));
console.log(JSON.stringify({nodes:tally.nodes, routes:routes.size, elements:tally.elements, click_route:tally.click_route, click_state:tally.click_state, hover_state:tally.hover_state, noop:tally.noop, destructive:tally.destructive, external:tally.external, unreached:tally.unreached, converged: frontier.length===0},null,2));
console.log('routes:', [...routes].map(r=>new URL(r).pathname).join(', '));
if(httpFindings.length) console.log(`HTTP 4xx/5xx 페이지 ${httpFindings.length}개 (발견만 기록, 실행 실패 아님): `+httpFindings.map(f=>`${new URL(f.url).pathname} HTTP ${f.status} ← ${f.found_from?new URL(f.found_from).pathname:'?'}`).join(' | '));
if(owns) await browser.close(); else await page.close();
if(CDP) console.log('attached-session guard:', JSON.stringify({aborted:attachStats.aborted.length,aborted_host:attachStats.aborted_host.length,websockets_closed:attachStats.websockets_closed.length,popups_closed:attachStats.popups_closed.length}));
console.log('→', OUT);
finish([`${OUT}/interaction-ledger.json`, `${OUT}/route-graph.json`]);
