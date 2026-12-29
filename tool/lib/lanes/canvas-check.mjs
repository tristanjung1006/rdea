#!/usr/bin/env node
// rdea M4.7 — canvas-check lane (lane proposal P5-1, approved): one earlier target's canvas-check.mjs (painted canvas
// pixels at rest and on hover, reference vs clone), made target-agnostic.
//
// What is measured (unchanged from the base): every visible <canvas> (>= 20 px both ways, not visibility:hidden) of the
// page. Per canvas, each side: pointer parked at the bottom-right corner, canvas scrolled to the viewport centre, wait
// 1.5 s, box re-measured (an in-view reveal can change it) -> REST shot of the canvas box; pointer to the canvas centre,
// wait 1.2 s -> HOVER shot. Each shot is reduced to an 8x8 grid of mean RGB; distance = mean absolute channel difference
// over the grid (0..255). The reference is shot TWICE: tolerance = max(10, 1.5 x the reference's own distance + 5) for
// rest and hover separately; the clone is compared to the closer reference shot. Hover RESPONSE = per-pixel mean change
// rest -> hover on each side; the clone's must lie within the two reference values +/- max(0.4, 1.5 x their spread +
// 30 % of the larger). PASS per canvas: rest, hover and response all within tolerance; a canvas the clone does not render
// is FAIL. scroll-behavior is forced to auto on both sides (as the base).
//
// Changes from the base, nothing else:
//   - canvas identity: the base keyed a canvas by its nearest platform container class (site builder specific) inside its
//     own page wrapper. Here: key = "canvas#<id>" when the canvas has an id, else "canvas", plus ":<n>" = occurrence of
//     that key in document order, over the whole document (or --selector / config canvas_check.selector, default
//     "canvas"). A canvas present only on the clone is listed (local_only), not a verdict, as the base ignored it.
//   - the base waited for its reference runtime's framework to hydrate (site-specific): dropped; the 2.5 s wait stays.
//   - routes from --route/--routes, else config canvas_check.routes, else --from-crawl (interaction-crawler live ledger);
//     breakpoints from config (--bp name[,name] | all); isMobile/hasTouch from the breakpoint's context_options (as the base).
//   - contexts: lane launcher + newGuardedContext (reference) / newLocalContext (clone); loads via nav() (HTTP 4xx/5xx ->
//     exit 6 + HTTP-FAIL.canvas-check.json). The base's route hook replacing its clone runtime file is not ported.
//   - reps: two reference shots + one clone shot per page in ONE process (bound by construction), measured_at recorded.
//   - output <target>/verification/canvas-check/canvas-check-<bp>.json, crops under shots/ (the base: only with CC_SHOTS);
//     VERDICT: GAP if any FAIL, else NOT_MEASURED when no canvas was found on the reference, else PASS.
//
// usage: rdea canvas-check [--route / | --routes /a,/b | --from-crawl] [--bp desktop | --bp all] [--selector canvas]
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';

const { opt, has } = args();
const BPS = (() => { const v = opt('bp'); if (v === 'all') return T.cfg.breakpoints || []; if (!v) return [breakpoint()]; return v.split(',').map((n) => breakpoint(n.trim())); })();
function routesFor(bp) {
  if (opt('routes') || opt('route')) return (opt('routes') || opt('route')).split(',').map((r) => r.trim()).filter(Boolean);
  const c = T.cfg.canvas_check; if (c && Array.isArray(c.routes) && c.routes.length) return c.routes;
  if (has('from-crawl')) {
    const f = path.join(ROOT, `source/public-artifacts/interaction-crawl/live-${bp.name}/interaction-ledger.json`);
    if (!fs.existsSync(f)) die(`--from-crawl: ${f} 가 없습니다. 먼저 rdea interaction-crawler --side live --bp ${bp.name}`);
    const L = JSON.parse(fs.readFileSync(f, 'utf8'));
    return [...new Set((L.routes || []).map((u) => { try { return new URL(u).pathname || '/'; } catch { return null; } }).filter(Boolean))];
  }
  die('측정할 경로가 없습니다: --route/--routes, 설정 canvas_check.routes, 또는 --from-crawl');
}
const SEL = opt('selector') || (T.cfg.canvas_check && T.cfg.canvas_check.selector) || 'canvas';
const OUT = outDir(opt('out'), 'verification/canvas-check');
const SHOTS = path.join(OUT, 'shots');

// ---- the base's metrics, verbatim -------------------------------------------------------------------------------------
const grid = (buf) => {
  const p = PNG.sync.read(buf), G = 8, cells = [];
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    const x0 = Math.floor(gx * p.width / G), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * p.width / G)), y0 = Math.floor(gy * p.height / G), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * p.height / G));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < Math.min(y1, p.height); y++) for (let x = x0; x < Math.min(x1, p.width); x++) { const i = (y * p.width + x) * 4; r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++; }
    cells.push([r / n, g / n, b / n]);
  }
  return cells;
};
const delta = (a, b) => { const A = PNG.sync.read(a), B = PNG.sync.read(b); const n = Math.min(A.data.length, B.data.length); let s = 0, k = 0; for (let i = 0; i < n; i += 4) { s += Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]); k += 3; } return +(s / Math.max(1, k)).toFixed(3); };
const dist = (A, B) => { let s = 0; for (let i = 0; i < A.length; i++) for (let c = 0; c < 3; c++) s += Math.abs(A[i][c] - B[i][c]); return +(s / (A.length * 3)).toFixed(2); };

async function shoot(b, side, route, bp, tag) {
  const co = bp.context_options || {};
  const ctx = await openContext(b, side, { label: `canvas-check:${bp.name}:${route}`, viewport: viewportOf(bp), isMobile: !!co.isMobile, hasTouch: !!co.hasTouch });
  try {
    await ctx.addInitScript(() => { document.documentElement.style.scrollBehavior = 'auto'; });
    const page = await ctx.newPage();
    await nav(page, join(baseOf(side), route), { waitUntil: 'load', timeout: 60000, purpose: 'canvas-check' });
    await page.waitForTimeout(2500);
    const list = await page.evaluate((sel) => {
      const seen = {}, out = [];
      for (const c of document.querySelectorAll(sel)) {
        if (c.tagName !== 'CANVAS') continue;
        const r = c.getBoundingClientRect(); if (r.width < 20 || r.height < 20 || getComputedStyle(c).visibility === 'hidden') continue;
        const k = c.id ? 'canvas#' + c.id : 'canvas'; const id = k + ':' + (seen[k] = (seen[k] || 0) + 1);
        c.setAttribute('data-cvc', id); out.push(id);
      }
      return out;
    }, SEL);
    const res = {};
    for (const id of list) {
      await page.mouse.move(bp.width - 2, bp.height - 2);
      const boxOf = () => page.evaluate((id) => { const r = document.querySelector(`[data-cvc="${id}"]`).getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(innerWidth, r.right) - Math.max(0, r.left), height: Math.min(innerHeight, r.bottom) - Math.max(0, r.top) }; }, id);
      await page.evaluate((id) => { const c = document.querySelector(`[data-cvc="${id}"]`); const r0 = c.getBoundingClientRect(); window.scrollTo({ top: Math.max(0, r0.top + scrollY - innerHeight / 2 + r0.height / 2), behavior: 'instant' }); }, id);
      let box = await boxOf();
      if (box.width < 4 || box.height < 4) continue;
      await page.waitForTimeout(1500);
      box = await boxOf();   // re-measure after the wait (the base's note: an in-view reveal changes the box)
      if (box.width < 4 || box.height < 4) continue;
      const rest = await page.screenshot({ clip: box });
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(1200);
      const hover = await page.screenshot({ clip: box });
      fs.mkdirSync(SHOTS, { recursive: true });
      const f = `${tag}__${route.replace(/[^a-zA-Z0-9]+/g, '_')}__${bp.name}__${id.replace(/[^a-zA-Z0-9]+/g, '_')}`;
      fs.writeFileSync(path.join(SHOTS, f + '__rest.png'), rest); fs.writeFileSync(path.join(SHOTS, f + '__hover.png'), hover);
      res[id] = { box, rest: grid(rest), hover: grid(hover), hover_delta: delta(rest, hover) };
    }
    return { measured_at: new Date().toISOString(), canvases: res };
  } finally { await ctx.close().catch(() => {}); }
}

const b = await launchBrowser();
let errors = 0;
fs.rmSync(SHOTS, { recursive: true, force: true });
for (const bp of BPS) {
  const rows = [];
  for (const route of routesFor(bp)) {
    let S1, S2, SL;
    try { S1 = await shoot(b, 'live', route, bp, 'ref1'); S2 = await shoot(b, 'live', route, bp, 'ref2'); SL = await shoot(b, 'local', route, bp, 'loc'); }
    catch (e) { errors++; rows.push({ route, bp: bp.name, verdict: 'ERROR', error: String(e.message || e).split('\n')[0].slice(0, 200) }); console.log(`ERROR ${route}@${bp.name} ${rows[rows.length - 1].error}`); continue; }
    const r1 = S1.canvases, r2 = S2.canvases, loc = SL.canvases;
    if (!Object.keys(r1).length) { rows.push({ route, bp: bp.name, verdict: 'NO_CANVAS', local_only: Object.keys(loc) }); console.log(`NO_CANVAS ${route}@${bp.name} (reference has none)${Object.keys(loc).length ? ' local has ' + Object.keys(loc).join(',') : ''}`); continue; }
    for (const id of Object.keys(r1)) {
      const A = r1[id], B2 = r2[id], L = loc[id];
      if (!L) { rows.push({ route, bp: bp.name, id, verdict: 'FAIL', why: ['canvas not rendered on the clone'] }); console.log(`FAIL ${route}@${bp.name} ${id} not on clone`); continue; }
      const why = [], d = {};
      for (const s of ['rest', 'hover']) {
        const self = B2 ? dist(A[s], B2[s]) : 0, tol = Math.max(10, self * 1.5 + 5);
        const dl = Math.min(dist(L[s], A[s]), B2 ? dist(L[s], B2[s]) : Infinity);
        d[s] = { clone_vs_ref: dl, ref_self: self, tol: +tol.toFixed(1) };
        if (dl > tol) why.push(`${s}: clone vs ref ${dl} > tol ${tol.toFixed(1)} (ref self ${self})`);
      }
      const hd = [A.hover_delta, B2 ? B2.hover_delta : A.hover_delta], hlo = Math.min(...hd), hhi = Math.max(...hd), htol = Math.max(0.4, (hhi - hlo) * 1.5 + 0.3 * hhi);
      d.hover_delta = { ref: hd, local: L.hover_delta, tol: +htol.toFixed(3) };
      if (L.hover_delta < hlo - htol || L.hover_delta > hhi + htol) why.push(`hover response ${L.hover_delta} outside ref ${hlo}..${hhi} +/- ${htol.toFixed(2)}`);
      const verdict = why.length ? 'FAIL' : 'PASS';
      rows.push({ route, bp: bp.name, id, verdict, why, dist: d, box: A.box, measured_at: [S1.measured_at, S2.measured_at, SL.measured_at] });
      console.log(`${verdict} ${route}@${bp.name} ${id} ${Math.round(A.box.width)}x${Math.round(A.box.height)} rest ${d.rest.clone_vs_ref}/${d.rest.tol} hover ${d.hover.clone_vs_ref}/${d.hover.tol} resp ${d.hover_delta.local} vs ${d.hover_delta.ref.join('/')}${why.length ? ' | ' + why.join(' | ') : ''}`);
    }
    const lo = Object.keys(loc).filter((k) => !(k in r1)); if (lo.length) { rows.push({ route, bp: bp.name, verdict: 'LOCAL_ONLY', local_only: lo }); console.log(`LOCAL_ONLY ${route}@${bp.name} ${lo.join(',')}`); }
  }
  const cnt = (v) => rows.filter((r) => r.verdict === v).length;
  const summary = { PASS: cnt('PASS'), FAIL: cnt('FAIL'), NO_CANVAS: cnt('NO_CANVAS'), LOCAL_ONLY: cnt('LOCAL_ONLY'), ERROR: cnt('ERROR') };
  const verdict = summary.FAIL ? 'GAP' : summary.ERROR ? 'INCOMPLETE' : !summary.PASS ? 'NOT_MEASURED' : 'PASS';
  const F = path.join(OUT, `canvas-check-${bp.name}.json`);
  fs.writeFileSync(F, JSON.stringify({ at: new Date().toISOString(), bp: bp.name, selector: SEL, summary, verdict, rows }, null, 1));
  console.log(`PASS ${summary.PASS} FAIL ${summary.FAIL} no-canvas ${summary.NO_CANVAS} local-only ${summary.LOCAL_ONLY} error ${summary.ERROR}`);
  console.log(`VERDICT: ${verdict}`);
  console.log('→', F);
}
await b.close();
finish([OUT]);
if (errors) { console.error(`rdea canvas-check: 실패한 실행 ${errors}개 (ERROR 줄). 종료 코드 2.`); process.exit(2); }
