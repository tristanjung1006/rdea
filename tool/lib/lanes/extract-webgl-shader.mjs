#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script extract-webgl-shader.mjs. Captures GLSL sources + uniform names (shaderSource / getUniformLocation hooks, unchanged).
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
// intercept shaderSource + getUniformLocation to capture GLSL + uniform names
await p.addInitScript(()=>{
  window.__shaders=[];window.__uniforms=new Set();
  for(const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]){
    const orig=proto.shaderSource;
    proto.shaderSource=function(sh,src){try{window.__shaders.push(src);}catch(e){} return orig.call(this,sh,src);};
    const ou=proto.getUniformLocation;
    proto.getUniformLocation=function(prog,name){try{window.__uniforms.add(name);}catch(e){} return ou.call(this,prog,name);};
  }
});
await nav(p,join(baseOf(SIDE),ROUTE),{waitUntil:'domcontentloaded',timeout:40000,purpose:'webgl'});await p.waitForTimeout(5000);
const sh=await p.evaluate(()=>window.__shaders||[]);
const un=await p.evaluate(()=>[...(window.__uniforms||[])]);
console.log('shaders captured:',sh.length,'| uniforms:',un.length);
sh.forEach((s,i)=>{const kind=/gl_FragColor|gl_FragData|out\s+vec4|texture2D|texture\(/.test(s)&&!/gl_Position/.test(s)?'FRAG':/gl_Position/.test(s)?'VERT':'?';writeFileSync(`${OUT}/shader_${i}_${kind}.glsl`,s);console.log(`  [${i}] ${kind} ${s.length} chars`);});
writeFileSync(`${OUT}/uniforms.json`,JSON.stringify(un,null,2));
console.log('uniforms:',un.slice(0,40).join(', '));
await b.close();
console.log('→', OUT);
finish([`${OUT}/uniforms.json`, ...sh.map((s,i)=>`${OUT}/shader_${i}_${/gl_FragColor|gl_FragData|out\s+vec4|texture2D|texture\(/.test(s)&&!/gl_Position/.test(s)?'FRAG':/gl_Position/.test(s)?'VERT':'?'}.glsl`)]);
