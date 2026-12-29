#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script extract-webgl-uniforms.mjs. Captures the last value set per uniform (uniform*f / *fv hooks, unchanged).
//   --side live|local [--route /] [--bp desktop] [--storageState f.json] [--out DIR]
// Changes, nothing else: the URL comes from the config (the original hardcoded one site's settings page and took the
// storageState path as argv[2]); --bp <config breakpoint> replaces 1440x900; contexts via launchBrowser +
// newGuardedContext/newLocalContext (guard UA); live navigation via gotoLive; output dir = <target>/source/
// public-artifacts/shader (side live; the original wrote ../source/public-artifacts/shader relative to verification/,
// i.e. the same place) or shader-local (side local); a live network failure invalidates the written files (exit 4).
import { writeFileSync } from 'fs';
import { args, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';
const { opt } = args();
const SIDE=opt('side','live'), ROUTE=opt('route','/'), BP=breakpoint(opt('bp')), STORAGE=opt('storageState',null);
const OUT=outDir(opt('out'), SIDE==='live'?'source/public-artifacts/shader':'source/public-artifacts/shader-local');
const b=await launchBrowser();
const c=await openContext(b,SIDE,{label:`webgl:${BP.name}:${ROUTE}`,viewport:viewportOf(BP),...(STORAGE?{storageState:STORAGE}:{})});
const p=await c.newPage();
await p.addInitScript(()=>{
  window.__uvals={};
  const locName=new Map();
  for(const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]){
    const ogul=proto.getUniformLocation;
    proto.getUniformLocation=function(prog,name){const loc=ogul.call(this,prog,name);if(loc)locName.set(loc,name);return loc;};
    for(const fn of ['uniform1f','uniform1i','uniform2f','uniform3f','uniform4f']){
      const o=proto[fn];proto[fn]=function(loc,...a){const n=locName.get(loc);if(n)window.__uvals[n]=a.length===1?a[0]:a;return o.call(this,loc,...a);};
    }
    for(const fn of ['uniform2fv','uniform3fv','uniform4fv','uniform1fv']){
      const o=proto[fn];proto[fn]=function(loc,v){const n=locName.get(loc);if(n)window.__uvals[n]=Array.from(v);return o.call(this,loc,v);};
    }
  }
});
await nav(p,join(baseOf(SIDE),ROUTE),{waitUntil:'domcontentloaded',timeout:40000,purpose:'webgl'});await p.waitForTimeout(5000);
const uv=await p.evaluate(()=>window.__uvals||{});
writeFileSync(`${OUT}/uniform-values.json`,JSON.stringify(uv,null,2));
console.log(JSON.stringify(uv,null,1));
await b.close();
console.log('→', OUT);
finish([`${OUT}/uniform-values.json`]);
