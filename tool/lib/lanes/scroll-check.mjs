#!/usr/bin/env node
// rdea M4.7 — scroll-check lane (lane proposal P5-1, approved): one earlier target's scroll-check.mjs (wheel-scroll
// dynamics, reference vs clone), made target-agnostic.
//
// What is measured (unchanged from the base): each side is loaded, waited 2.5 s, the pointer is put at the viewport
// centre, a start offset is reached with 100 px wheel notches 30 ms apart, then 1.5 s settle; then
//   A) ONE wheel notch (deltaY 100): scrollY recorded IN THE PAGE every animation frame, timed from the wheel event's own
//      timeStamp (no polling latency), relative to the offset before the notch; read at 40, 80, 120, 160, 200, 300, 500,
//      800 ms by linear interpolation between the two frames around the probe time;
//   B) three notches 60 ms apart: the final position (target accumulation and clamping).
// The reference is run TWICE (its own repeat distance); the clone once. Per (route, breakpoint):
//   - "why" list against a reference run: smooth flag differs; (smooth pages) single-notch curve max deviation > 8 px;
//     single-notch final > 2 px; three-notch final > 2 px;
//   - the reference's second run against its first = ref_self; the clone is compared to the closer reference run;
//   - verdict PASS | FAIL | PASS_ONE_OF_UNSTABLE_REF (reference unstable, clone within it) | REF_UNSTABLE (both fail).
//
// Changes from the base, nothing else:
//   - "smooth" was the base site's smooth-scroll library class on <html> (site-specific). Here it is MEASURED from curve A:
//     smooth = at least 3 frames whose offset lies strictly between 0 and the final offset (a native instant jump has
//     none). The rest of the rule is the base's: curve compared only when the reference is smooth.
//   - the base waited for its reference runtime's framework to hydrate (a site-specific check): dropped; the 2.5 s wait
//     stays.
//   - start offset: the base used 1200 px. A page with a smaller scrollable range would clamp there and B would measure
//     the bottom edge, so here start = min(1200, range - 800) rounded down to 100 px (>= 0); recorded per run.
//   - routes from --route/--routes, else config scroll_check.routes, else --from-crawl (the interaction-crawler's live
//     ledger routes for that breakpoint); breakpoints from config (--bp name[,name] | all; default desktop).
//   - contexts: lane launcher + newGuardedContext (reference, guard + self-test) / newLocalContext (clone); every load via
//     nav() (HTTP 4xx/5xx -> exit 6 + HTTP-FAIL.scroll-check.json in the output folder). The base's own route handler
//     (a hook replacing its clone's runtime file) is not ported.
//   - reps: the two reference runs and the clone run are made in ONE process, back to back (bound by construction); each
//     run records its own measured_at.
//   - output <target>/verification/scroll-check/scroll-check-<bp>.json (+ VERDICT: GAP if any FAIL, else NOT_MEASURED
//     if any REF_UNSTABLE, else PASS). A run that threw is an ERROR row and exit 2.
//
// usage: rdea scroll-check [--route / | --routes /a,/b | --from-crawl] [--bp desktop | --bp all]
import fs from 'node:fs';
import path from 'node:path';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';

const { opt, has } = args();
const BPS = (() => { const v = opt('bp'); if (v === 'all') return T.cfg.breakpoints || []; if (!v) return [breakpoint()]; return v.split(',').map((n) => breakpoint(n.trim())); })();
export function routesFor(lane, bp) {
  if (opt('routes') || opt('route')) return (opt('routes') || opt('route')).split(',').map((r) => r.trim()).filter(Boolean);
  const c = T.cfg[lane.replace('-', '_')]; if (c && Array.isArray(c.routes) && c.routes.length) return c.routes;
  if (has('from-crawl')) {
    const f = path.join(ROOT, `source/public-artifacts/interaction-crawl/live-${bp.name}/interaction-ledger.json`);
    if (!fs.existsSync(f)) die(`--from-crawl: ${f} 가 없습니다. 먼저 rdea interaction-crawler --side live --bp ${bp.name}`);
    const L = JSON.parse(fs.readFileSync(f, 'utf8'));
    return [...new Set((L.routes || []).map((u) => { try { return new URL(u).pathname || '/'; } catch { return null; } }).filter(Boolean))];
  }
  die(`측정할 경로가 없습니다: --route/--routes, 설정 ${lane.replace('-', '_')}.routes, 또는 --from-crawl`);
}
const START_MAX = 1200, PROBES = [40, 80, 120, 160, 200, 300, 500, 800];
const OUT = outDir(opt('out'), 'verification/scroll-check');

async function run(b, side, route, bp) {
  const ctx = await openContext(b, side, { label: `scroll-check:${bp.name}:${route}`, viewport: viewportOf(bp) });
  try {
    const page = await ctx.newPage();
    await nav(page, join(baseOf(side), route), { waitUntil: 'load', timeout: 60000, purpose: 'scroll-check' });
    await page.waitForTimeout(2500);
    await page.mouse.move(bp.width / 2, bp.height / 2);
    const range = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - innerHeight));
    const START = Math.max(0, Math.floor(Math.min(START_MAX, range - 800) / 100) * 100);
    for (let y = 0; y < START; y += 100) { await page.mouse.wheel(0, 100); await page.waitForTimeout(30); }
    await page.waitForTimeout(1500);
    const y_start = await page.evaluate(() => Math.round(scrollY));
    const arm = () => page.evaluate(() => { window.__r = []; window.__w = null; const y0 = scrollY; addEventListener('wheel', (e) => { if (window.__w === null) window.__w = e.timeStamp; }, { capture: true, once: true }); const f = (ts) => { if (window.__w !== null) window.__r.push([ts - window.__w, scrollY - y0]); if (window.__w === null || ts - window.__w < 1300) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await arm(); await page.mouse.wheel(0, 100); await page.waitForTimeout(1500);
    const A = await page.evaluate(() => window.__r);
    // value at t, linearly interpolated between the two frames around t (the base's)
    const at = (r, t) => { let p = [0, 0]; for (const q of r) { if (q[0] >= t) { const f = q[0] === p[0] ? 1 : (t - p[0]) / (q[0] - p[0]); return Math.round(p[1] + (q[1] - p[1]) * f); } p = q; } return Math.round(p[1]); };
    const a = PROBES.map((t) => at(A, t)), aFinal = Math.round(A.length ? A[A.length - 1][1] : 0);
    await arm(); for (let k = 0; k < 3; k++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60); } await page.waitForTimeout(1500);
    const B = await page.evaluate(() => window.__r);
    const bFinal = Math.round(B.length ? B[B.length - 1][1] : 0);
    const between = A.filter((q) => aFinal !== 0 && (aFinal > 0 ? q[1] > 0.5 && q[1] < aFinal - 0.5 : q[1] < -0.5 && q[1] > aFinal + 0.5)).length;
    return { side, measured_at: new Date().toISOString(), range, start: START, y_start, a, aFinal, bFinal, smooth: between >= 3, frames_between: between, frames: A.length };
  } finally { await ctx.close().catch(() => {}); }
}

const b = await launchBrowser();
let errors = 0;
for (const bp of BPS) {
  const rows = [];
  for (const route of routesFor('scroll-check', bp)) {
    let r1, r2, loc;
    try { r1 = await run(b, 'live', route, bp); r2 = await run(b, 'live', route, bp); loc = await run(b, 'local', route, bp); }
    catch (e) { errors++; rows.push({ route, bp: bp.name, verdict: 'ERROR', error: String(e.message || e).split('\n')[0].slice(0, 200) }); console.log(`ERROR ${route}@${bp.name} ${rows[rows.length - 1].error}`); continue; }
    const dev = (X, Y) => Math.max(...X.a.map((v, i) => Math.abs(v - Y.a[i])));
    const why = (X, R) => {
      const w = [];
      if (X.smooth !== R.smooth) w.push(`smooth scroll ref=${R.smooth} local=${X.smooth}`);
      if (R.smooth && dev(X, R) > 8) w.push(`single-notch curve max dev ${dev(X, R)} px`);
      if (Math.abs(X.aFinal - R.aFinal) > 2) w.push(`single-notch final ref ${R.aFinal} local ${X.aFinal}`);
      if (Math.abs(X.bFinal - R.bFinal) > 2) w.push(`three-notch final ref ${R.bFinal} local ${X.bFinal}`);
      return w;
    };
    const self = why(r2, r1), ref = dev(loc, r1) <= dev(loc, r2) ? r1 : r2, w = why(loc, ref);
    const verdict = self.length ? (w.length ? 'REF_UNSTABLE' : 'PASS_ONE_OF_UNSTABLE_REF') : (w.length ? 'FAIL' : 'PASS');
    rows.push({ route, bp: bp.name, verdict, why: w, ref_self: self, ref_self_dev_px: dev(r2, r1), clone_dev_px: dev(loc, ref), probes_ms: PROBES, ref1: r1, ref2: r2, local: loc });
    console.log(`${verdict} ${route}@${bp.name} ${w.join(' | ')} | ref ${r1.a.join(',')} (smooth ${r1.smooth}) | ref2 ${r2.a.join(',')} | loc ${loc.a.join(',')} (smooth ${loc.smooth}) | B ref ${r1.bFinal} loc ${loc.bFinal} | dev clone ${dev(loc, ref)} ref-self ${dev(r2, r1)} px`);
  }
  const cnt = (v) => rows.filter((r) => r.verdict === v).length;
  const summary = { PASS: cnt('PASS'), FAIL: cnt('FAIL'), PASS_ONE_OF_UNSTABLE_REF: cnt('PASS_ONE_OF_UNSTABLE_REF'), REF_UNSTABLE: cnt('REF_UNSTABLE'), ERROR: cnt('ERROR') };
  const verdict = summary.FAIL ? 'GAP' : summary.ERROR ? 'INCOMPLETE' : summary.REF_UNSTABLE ? 'NOT_MEASURED' : 'PASS';
  const F = path.join(OUT, `scroll-check-${bp.name}.json`);
  fs.writeFileSync(F, JSON.stringify({ at: new Date().toISOString(), bp: bp.name, thresholds: { curve_px: 8, final_px: 2, smooth_rule: '>= 3 frames strictly between 0 and the final offset of curve A' }, summary, verdict, rows }, null, 1));
  console.log(`PASS ${summary.PASS} FAIL ${summary.FAIL} unstable ${summary.REF_UNSTABLE} pass-of-unstable ${summary.PASS_ONE_OF_UNSTABLE_REF} error ${summary.ERROR}`);
  console.log(`VERDICT: ${verdict}`);
  console.log('→', F);
}
await b.close();
finish([OUT]);
if (errors) { console.error(`rdea scroll-check: 실패한 실행 ${errors}개 (ERROR 줄). 종료 코드 2.`); process.exit(2); }
