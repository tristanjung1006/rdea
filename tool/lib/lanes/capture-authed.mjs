#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script capture-authed.mjs.
// RUNS WITH THE USER'S LOGGED-IN SESSION — per-use consent required (--consent). Changes, nothing else:
//   - attach through lanes/attach.mjs: the endpoint must be a loopback debug port (127.0.0.1/localhost/[::1] with an
//     explicit port; anything else is refused before connecting); every page this lane opens is armed: non-GET/HEAD
//     aborted, requests to hosts not on the target allowlist aborted (M4.1, exact hostname, counted as aborted_host),
//     websockets closed, keepalive/sendBeacon shim, service workers bypassed, popups closed. The user's other
//     tabs are not touched (page-level arming).
//   - the URL is the target's reference origin + --route (the original took any URL as argv[2]); navigation is refused
//     off that origin.
//   - breakpoints = every config breakpoint (the original hardcoded desktop 1440x900 + mobile 390x844).
//   - default out = <target>/.auth/capture-authed (the original took argv[3]; its closing note already said the output
//     holds personal/account data and belongs in a gitignored .auth/ dir).
// Usage: rdea capture-authed --consent [--route /] [--cdp 9222] [--out DIR]
// Reusable authenticated-clone capture helper.
// Connects (over CDP) to the dedicated debug Chrome started by launch-chrome.sh,
// where the USER has already logged in, and captures a login-gated page exactly
// like the public-route extractor: full screenshot + post-hydration DOM +
// computed styles + R9-1 body-wide visible text + assets + svgs + canvases,
// at desktop + mobile. Also saves storageState for reuse.
//
// The original skill script (now removed) took: <url> <outDir> [port=9222]; the flags in Usage above replace them.
//
// Output:  <outDir>/<bp>/{shot.png,dom.html,text-content.json,computed-styles-tree.json,
//                          inline-svgs.json,assets.json,fonts.json,canvases.json,sections.json}
//          <outDir>/storageState.json   (reusable session — gitignored .auth/ dir recommended)
import { mkdirSync, writeFileSync } from 'fs';
import { args, T, ORIGIN, join, outDir, nav } from './common.mjs';
import { attach, newArmedPage, requireConsent, attachStats } from './attach.mjs';

const { opt, has } = args();
requireConsent(has, 'capture-authed');
const URL_TARGET = join(ORIGIN, opt('route', '/'));
const PORT = opt('cdp', '9222');
const OUT = outDir(opt('out'), '.auth/capture-authed');

const BREAKPOINTS = T.cfg.breakpoints.map((b) => ({ name: b.name, width: b.width, height: b.height }));

const extractInPage = () => {
  const vis = (el) => { const cs = getComputedStyle(el); if (cs.display==='none'||cs.visibility==='hidden'||parseFloat(cs.opacity)===0) return false; const r=el.getBoundingClientRect(); return r.width>0&&r.height>0; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const textNodes=[]; let n;
  while ((n = walker.nextNode())) { const t=n.textContent.trim(); if(!t) continue; const p=n.parentElement; if(!p||!vis(p)) continue; const r=p.getBoundingClientRect(); textNodes.push({text:t.slice(0,240),y_abs:Math.round(r.top+scrollY),tag:p.tagName.toLowerCase(),cls:(p.className||'').toString().slice(0,120)}); }
  const props=['display','flexDirection','justifyContent','alignItems','gap','padding','margin','width','height','maxWidth','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color','backgroundColor','backgroundImage','borderRadius','border','boxShadow','transform','opacity','position','gridTemplateColumns','textAlign'];
  const computed=[...document.querySelectorAll('header,nav,section,footer,h1,h2,h3,h4,[class*="card"],button,a[class]')].slice(0,160).map((el,i)=>{const cs=getComputedStyle(el);const o={idx:i,tag:el.tagName.toLowerCase(),cls:(el.className||'').toString().slice(0,200),text:(el.innerText||'').trim().slice(0,60),rect:(()=>{const r=el.getBoundingClientRect();return{w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.x),y:Math.round(r.top+scrollY)};})()};for(const p of props)o[p]=cs[p];return o;});
  const svgs=[...document.querySelectorAll('svg')].map((s,i)=>({idx:i,viewBox:s.getAttribute('viewBox'),cls:(s.getAttribute('class')||'').slice(0,80),markup:s.outerHTML.slice(0,6000)}));
  const assets=[]; document.querySelectorAll('img[src]').forEach(e=>assets.push({type:'img',url:e.src,srcset:e.srcset||null,alt:e.alt||null,w:e.naturalWidth,h:e.naturalHeight}));
  document.querySelectorAll('source[srcset]').forEach(e=>assets.push({type:'srcset',url:e.srcset}));
  document.querySelectorAll('video').forEach(e=>{assets.push({type:'video',url:e.src||null,poster:e.poster||null});e.querySelectorAll('source').forEach(s=>assets.push({type:'video-source',url:s.src}));});
  document.querySelectorAll('link[href]').forEach(e=>assets.push({type:'link:'+(e.rel||''),url:e.href}));
  document.querySelectorAll('script[src]').forEach(e=>assets.push({type:'script',url:e.src}));
  [...document.querySelectorAll('*')].forEach(el=>{const bg=getComputedStyle(el).backgroundImage;if(bg&&bg!=='none'&&bg.includes('url(')){const m=bg.match(/url\(["']?([^"')]+)["']?\)/);if(m)assets.push({type:'bg',url:m[1]});}});
  const fonts=[...document.fonts].map(f=>({family:f.family,weight:f.weight,style:f.style,status:f.status}));
  const classifier={img:document.querySelectorAll('img').length,video:document.querySelectorAll('video').length,canvas:document.querySelectorAll('canvas').length,svg:document.querySelectorAll('svg').length,iframe:document.querySelectorAll('iframe').length};
  const canvases=[...document.querySelectorAll('canvas')].map((c,i)=>{const r=c.getBoundingClientRect();return{idx:i,w:c.width,h:c.height,cssW:Math.round(r.width),cssH:Math.round(r.height),y:Math.round(r.top+scrollY)};});
  const sections=[...document.querySelectorAll('body section, main > *, main > section')].map((el,i)=>{const r=el.getBoundingClientRect();return{idx:i,tag:el.tagName.toLowerCase(),cls:(el.className||'').toString().slice(0,160),h:Math.round(r.height),y:Math.round(r.top+scrollY),innerBlocks:el.querySelectorAll('img,svg,button,a,p,h1,h2,h3,h4,li,canvas').length};});
  return {title:document.title,pageHeight:document.body.scrollHeight,textNodes,computed,svgs,assets,fonts,classifier,canvases,sections,url:location.href};
};

async function settle(page){ const h=await page.evaluate(()=>document.body.scrollHeight); for(let y=0;y<h;y+=250){await page.evaluate(yy=>scrollTo(0,yy),y);await page.waitForTimeout(110);} await page.evaluate(()=>scrollTo(0,0)); await page.waitForTimeout(700); }

let browser, ctx;
try { ({ browser, ctx } = await attach(PORT)); } catch (e) { console.error(String(e.message || e)); process.exit(2); }
// save reusable session
mkdirSync(OUT, { recursive: true });
try { await ctx.storageState({ path: `${OUT}/storageState.json` }); console.log('saved storageState.json'); } catch(e){ console.log('storageState save skipped:', e.message); }

for (const bp of BREAKPOINTS) {
  const page = await newArmedPage(ctx);
  await page.setViewportSize({ width: bp.width, height: bp.height });
  let ok=true,err=null;
  try { await nav(page, URL_TARGET, { waitUntil: 'networkidle', timeout: 70000 }); await settle(page); }
  catch(e){ ok=false; err=String(e); }
  const data = await page.evaluate(extractInPage);
  const html = await page.content();
  const dir = `${OUT}/${bp.name}/`; mkdirSync(dir,{recursive:true});
  writeFileSync(dir+'dom.html', html);
  for (const [k,v] of Object.entries({ 'text-content':data.textNodes,'computed-styles-tree':data.computed,'inline-svgs':data.svgs,'assets':data.assets,'fonts':data.fonts,'canvases':data.canvases,'sections':data.sections }))
    writeFileSync(dir+k+'.json', JSON.stringify(v,null,2));
  try { await page.screenshot({ path: dir+'shot.png', fullPage: true }); } catch {}
  console.log(`[${bp.name}] ${ok?'ok':'ERR '+err} url=${data.url} h=${data.pageHeight} text=${data.textNodes.length} sec=${data.sections.length} canvas=${data.classifier.canvas} assets=${data.assets.length}`);
  await page.close();
}
await browser.close();
console.log(`attached-session guard: aborted_method=${attachStats.aborted.length} aborted_host=${attachStats.aborted_host.length} websockets_closed=${attachStats.websockets_closed.length} popups_closed=${attachStats.popups_closed.length}`);
console.log('attached-session guard:', JSON.stringify({ aborted: attachStats.aborted, aborted_host: attachStats.aborted_host, websockets_closed: attachStats.websockets_closed, popups_closed: attachStats.popups_closed }));
console.log('→', OUT);
console.log('done. NOTE: storageState.json + DOM may contain personal/account data — keep in a gitignored .auth/ dir, genericize before building, never commit.');
