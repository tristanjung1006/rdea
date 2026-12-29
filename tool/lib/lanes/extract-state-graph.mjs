#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script extract-state-graph.mjs. Changes, nothing else:
//   --side live|local --route <path> replaces --url; --bp <config breakpoint> replaces 1440x900; contexts via
//   launchBrowser + newGuardedContext/newLocalContext (guard UA); live navigation via gotoLive then
//   waitForLoadState('networkidle'); --cdp through lanes/attach.mjs (loopback only, --side live only, --consent
//   required, armed page); default out = <target>/source/public-artifacts/state-graph/<side>-<bp>-<route slug>
//   (was ./state-graph); a live network failure invalidates state-graph.json (exit 4).
// §3d + R10-7 recursive in-page state-GRAPH explorer.
// DFS over interaction states: from a state, click each NEW safe clickable; if it
// reveals a new state (DOM signature change, same URL), recurse (bounded depth).
// Reaches deep states by REPLAYING the click-path from a fresh load. Records
// back/close edges (Escape returns to parent?). Respects action denylist + origin.
//
// Usage: rdea extract-state-graph [--side live|local] [--route /] [--bp desktop] [--out DIR] [--cdp 9222 --consent] [--depth 3] [--max 60]
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';
import { attach, armPage, requireConsent, attachStats } from './attach.mjs';
const routeSlug=(r)=>r==='/'?'home':r.replace(/\W+/g,'_').replace(/^_|_$/g,'');

const { opt, has } = args();
const SIDE=opt('side','live'), ROUTE=opt('route','/'), BP=breakpoint(opt('bp'));
const URL_T=join(baseOf(SIDE),ROUTE); const OUT=outDir(opt('out'),`source/public-artifacts/state-graph/${SIDE}-${BP.name}-${routeSlug(ROUTE)}`); const CDP=opt('cdp',null);
const DEPTH=parseInt(opt('depth','3'),10); const MAXCLICKS=parseInt(opt('max','60'),10);
if(CDP){ if(SIDE!=='live') die('--cdp 는 --side live 에서만 씁니다.'); requireConsent(has,'extract-state-graph --cdp'); }
// Narrowed: only TRULY destructive / session-ending / mutating verbs are click-blocked.
// Navigation-y labels (upgrade, subscribe, settings, workspace, account, plan) are NOT
// blocked — clicking them just navigates to a viewable page (a route edge to discover).
// We only refuse to click things that mutate state or end the session WITHOUT navigating.
// rdea M4.13 (approved): Korean skip words, matched as substrings (no \b: it is ASCII-only); English list unchanged
const ACTION=/\b(delete|remove|send|submit|pay|buy|checkout|logout|sign\s?out|disconnect|revoke|trash|unsubscribe|deactivate|delete account)\b|(?:신청|가입|구독|알림|결제|구매|삭제|탈퇴|제출)/i;

let browser,ctx;
if(CDP){({browser,ctx}=await attach(CDP));}
else{browser=await launchBrowser();ctx=await openContext(browser,SIDE,{label:`state-graph:${BP.name}:${ROUTE}`,viewport:viewportOf(BP)});}
const page=await ctx.newPage();
if(CDP) await armPage(page);

const INVENTORY=`(${(()=>{
  const vis=(el)=>{const c=getComputedStyle(el);if(c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)===0)return false;const r=el.getBoundingClientRect();return r.width>2&&r.height>2;};
  const selector='button,[role="button"],[role="tab"],[role="menuitem"],[role="switch"],[aria-expanded],[data-state],summary,[onclick]';
  const out=[];const seen=new Set();
  document.querySelectorAll(selector).forEach(el=>{
    if(!vis(el))return;
    const a=el.closest('a[href]');const href=a&&a.getAttribute('href');
    const text=(el.textContent||el.getAttribute('aria-label')||'').trim().slice(0,50);
    const key=el.tagName+'|'+text+'|'+(el.className||'').toString().slice(0,40);
    if(seen.has(key))return;seen.add(key);
    out.push({text,key,tag:el.tagName.toLowerCase(),href:href||null});
  });
  return out;
}).toString()})()`;

const sig=()=>page.evaluate(`(()=>{const els=${INVENTORY};const b=document.body.innerText.length;return els.map(e=>e.key).sort().join(';')+'#'+b;})()`);
const inv=()=>page.evaluate(INVENTORY);

async function loadDefault(){ await nav(page,URL_T,{waitUntil:'networkidle',timeout:60000,purpose:'extract-state-graph'}); await page.waitForTimeout(900); }
async function replay(path){ await loadDefault(); for(const step of path){ try{await page.getByText(step,{exact:true}).first().click({timeout:3000});await page.waitForTimeout(500);}catch{return false;} } return true; }

const visited=new Set(); const states=[]; const navEdges=[]; let clicks=0;
const ORIGIN=new URL(URL_T).origin;
const BASE_PATH=new URL(URL_T).pathname;

async function explore(path, parentKeys, depth){
  if(depth>DEPTH||clicks>=MAXCLICKS) return;
  const ok=await replay(path); if(!ok) return;
  const s=await sig(); if(visited.has(s)) return; visited.add(s);
  const elems=await inv();
  // capture this state
  const slug=('s'+states.length)+(path.length?'-'+path[path.length-1].replace(/[^a-z0-9]+/gi,'-').toLowerCase().slice(0,20):'-default');
  try{await page.screenshot({path:`${OUT}/${slug}.png`});}catch{}
  // back/close edge test: does Escape return toward parent?
  let escCloses=null;
  if(path.length){ try{await page.keyboard.press('Escape');await page.waitForTimeout(300);const s2=await sig();escCloses=(s2!==s);}catch{} await replay(path); }
  states.push({slug,path:[...path],depth,escCloses,clickableCount:elems.length});
  // NEW clickables = not in parent
  const fresh=elems.filter(e=>!parentKeys.has(e.key));
  for(const e of fresh){
    if(clicks>=MAXCLICKS)break;
    if(ACTION.test(e.text)){ continue; } // truly-destructive denylist only (record-only)
    if(!e.text){ continue; }
    // click and CLASSIFY BY OBSERVED EFFECT (href-independent — JS-router nav included)
    const ok2=await replay(path); if(!ok2) continue;
    const before=await sig();
    const beforeUrl=page.url();
    try{ await page.getByText(e.text,{exact:true}).first().click({timeout:3000}); await page.waitForTimeout(600);}catch{continue;}
    clicks++;
    const nowUrl=page.url(); const nowPath=new URL(nowUrl).pathname; const nowOrigin=new URL(nowUrl).origin;
    if(nowOrigin!==ORIGIN){ navEdges.push({from:path.join(' > ')||'default', click:e.text, to:nowUrl, kind:'external'}); continue; }
    if(nowPath!==BASE_PATH){
      // ROUTE EDGE — a JS-router (or href) navigation to another same-origin page
      navEdges.push({from:path.join(' > ')||'default', click:e.text, to:nowPath, kind:'route', hadHref:!!e.href});
      continue; // it's a route (discovered); don't recurse as in-page state
    }
    const after=await sig();
    if(after!==before && !visited.has(after)){
      const pkeys=new Set(elems.map(x=>x.key));
      await explore([...path,e.text], pkeys, depth+1);
    }
  }
}

await loadDefault();
await explore([], new Set(), 0);
const routeDests=[...new Set(navEdges.filter(n=>n.kind==='route').map(n=>n.to))];
const summary={url:URL_T,depth_cap:DEPTH,total_clicks:clicks,states_found:states.length,
  route_destinations:routeDests, nav_edges:navEdges,
  states:states.map(s=>({slug:s.slug,depth:s.depth,path:s.path,escapeCloses:s.escCloses,clickables:s.clickableCount}))};
writeFileSync(`${OUT}/state-graph.json`,JSON.stringify(summary,null,2));
console.log(JSON.stringify({states:states.length,clicks,route_destinations:routeDests.length},null,0));
states.forEach(s=>console.log(`  STATE d${s.depth} [${s.path.join(' > ')||'default'}]  esc-closes=${s.escCloses}`));
console.log('ROUTE EDGES (click → navigates to):');
navEdges.filter(n=>n.kind==='route').forEach(n=>console.log(`  "${n.click}" [${n.from}] → ${n.to}${n.hadHref?'':'  (JS-router, no href)'}`));
console.log('EXTERNAL:', navEdges.filter(n=>n.kind==='external').map(n=>`"${n.click}"→${n.to}`).join(', ')||'(none)');
if(CDP){ await page.close(); console.log('attached-session guard:', JSON.stringify({aborted:attachStats.aborted.length,aborted_host:attachStats.aborted_host.length,websockets_closed:attachStats.websockets_closed.length,popups_closed:attachStats.popups_closed.length})); }
await browser.close();
console.log('→', OUT);
finish([`${OUT}/state-graph.json`]);
