#!/usr/bin/env node
// rdea M4.5 — scroll-probe, now SCORED and CEILINGED (lane proposal P3, approved): the skill's scroll-probe.mjs
// (M4 port: N fractions of scrollHeight, 1.1 s wait, screenshots only, "diff with PIL offline") is replaced by one
// earlier target's scroll-checkpoint contract: scrollpair-lib.mjs + capture-scroll-pairs.mjs + ceiling-scroll-pairs.mjs
// + score-scroll-pairs.mjs. normalized = pair / ceiling is only meaningful when numerator and denominator come from the
// IDENTICAL measurement, so the checkpoint definition, set, stepped approach and per-checkpoint wait live once, below,
// and capture (live vs local) and ceiling (live vs live) both use them.
//
// The contract (unchanged from the base):
//   - checkpoints = fractions [0, .15, .30, .45, .60, .75, .90, 1] of the SCROLLABLE RANGE (scrollHeight - innerHeight);
//     a page with range 0 contributes cp000 only (the other keys are not_applicable in the ceiling);
//   - stepped approach (400 px, 60 ms pause, behavior "instant"), ascending, identical on both sides;
//   - 1500 ms wait per checkpoint, scrollY re-read after the wait, VIEWPORT screenshot (not fullPage);
//   - settle() with the clock freeze installed and then NEUTRALISED on both sides (a frozen clock kills scroll-linked
//     springs on both sides, so the lane could never fail);
//   - geometry asserted: different scrollHeight/innerHeight on the two sides, or a different settled scrollY at a
//     checkpoint, is a MEASURE FAILURE (range_mismatch), never scored;
//   - wipe-before-write per (route, breakpoint, side); a failed job leaves no PNGs;
//   - ceiling = two live runs per (route, bp), pairscore per checkpoint; accounting over the FULL expected key set
//     (measured / failed / not_applicable / missing; complete only when nothing failed or is missing);
//   - score: pairscore per checkpoint (threshold 99, sizes must match), normalized against the ceiling only when every
//     scored pair has one; passed = every pair >= 99, no measure failure, complete.
//
// Changes from the base, nothing else:
//   - routes from --route/--routes (default "/"), breakpoints from config (--bp name[,name] or "all"; default the
//     desktop one); the base read its own route-scope + extraction manifest;
//   - contexts: lane launcher + newGuardedContext (live) / newLocalContext (local); every load through nav() (4xx/5xx
//     -> exit 6 + HTTP-FAIL.scroll-probe.json in the mode's folder); the base used plain contexts + its own block list.
//     --block <regex> (this lane's M4 option) aborts matching requests on BOTH sides (symmetric, as the base's list);
//   - settle = rdea lib/settle.mjs (a superset of the base's, same freeze hooks) with { variantPins: [], moverExclude: '' }
//     (capture-local's full tier); warmContext is not used (rdea removed it: it bypassed the guard's load ledger);
//   - output under <target>/verification/scroll-pairs/: live/, local/ (<slug>__<bp>__cpNNN.png + <slug>__<bp>.meta.json),
//     ceiling/ (…__run0/1.png), ceiling-scroll.json, scorecard-scroll.json. One folder per mode, so one mode's run never
//     clears another mode's HTTP-FAIL marker; --score refuses (exit 6) when any of them holds one;
//   - the ceiling file is rewritten per run (the base merged chunked runs into one file);
//   - capture/ceiling exit 2 when a job failed (the base exited 1); score prints VERDICT PASS | GAP | INCOMPLETE.
//   - "reps": the ceiling's two live runs are made in one process (bound by construction); the live and local
//     captures are separate runs, and the scorecard records each side's captured_at and the ceiling's measured_at.
//   - the old --n option is gone (the checkpoint set is fixed by the contract): --n exits 2 with a reason.
//   - (M4.6, approved) GEOMETRY at every checkpoint, alongside the pixel pair (score-local lane B's approach: rects of
//     MATCHED elements, max(|dx|,|dy|,|dw|,|dh|)). Collected AFTER the checkpoint's screenshot, so the pixel contract
//     above is unchanged. Elements (visible, non-zero box, not inside an <svg>):
//       text   an element with its own non-empty text node(s)  -> key "t:" + that text (lane B matches rows by text)
//       media  img/video/canvas/svg/iframe/picture              -> key "m:" + tag + src
//       box    no text inside, painted (background image/colour, border, box-shadow) -> key "b:" + tag + sorted classes
//     + "#n" = occurrence of that key in document order. Rects are viewport coordinates (getBoundingClientRect: includes
//     transforms, so parallax / sticky / scroll-linked translation is measured). Only elements within GEO_MARGIN_PX of
//     the viewport are stored (<base>.geo.json). Per checkpoint: an element intersecting the viewport on one side that
//     the other side lacks (within the margin) is missing/extra; a matched one moved if its delta > tolerance.
//     TOLERANCE (provisional, validated on 1 local test site): per checkpoint, max(1 px, the largest live-vs-live delta
//     the ceiling measured at that checkpoint, rounded up to 0.5 px); keys present in only one ceiling run (the reference
//     itself is not stable there) are excluded from missing/extra. No ceiling -> 1 px (lane B's) and the card says so.
//     Geometry verdict per checkpoint = moved 0, missing 0, extra 0. VERDICT GAP if a pixel pair < 99 OR a geometry
//     checkpoint fails; pixel_verdict and geometry_verdict are reported separately.
//
// usage: rdea scroll-probe --side live|local [--route / | --routes /,/a] [--bp desktop | --bp all] [--block <re>]
//        rdea scroll-probe --ceiling [...]     (two live runs)
//        rdea scroll-probe --score [...]       (offline)
//        rdea scroll-probe [...]               (= --side live, --side local, --score)
import fs from 'node:fs';
import path from 'node:path';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';
import { FREEZE_CLOCK_INIT, settle } from '../settle.mjs';
import { scorePair } from '../pairscore.mjs';

const { opt, has } = args();
if (has('n')) die('--n 은 더 이상 쓰지 않습니다: 체크포인트는 계약으로 고정 (스크롤 가능 범위의 0, 15, 30, 45, 60, 75, 90, 100%).');

// ---- the ONE checkpoint contract (the base's scrollpair-lib, verbatim values) ------------------------------------------
export const CHECKPOINTS = [0.0, 0.15, 0.30, 0.45, 0.60, 0.75, 0.90, 1.0];
export const CHECKPOINT_DEFINITION =
  'fraction of the SCROLLABLE RANGE: target_y = round(fraction * (document.documentElement.scrollHeight - window.innerHeight)). ' +
  'NOT a fraction of scrollHeight — that definition is unreachable at 1.0 (the browser clamps), collapses the bottom ' +
  'checkpoints onto one another, and puts the same nominal fraction at a different content offset on pages of different viewport height.';
export const cpLabel = (f) => 'cp' + String(Math.round(f * 100)).padStart(3, '0');
export const CHECKPOINT_SETTLE_MS = 1500;
export const SCROLL_STEP_PX = 400;
export const SCROLL_STEP_PAUSE_MS = 60;
export const NEUTRALISE_FREEZE_INIT = () => { window.__freezeClock = () => {}; window.__freezeTimers = () => {}; window.__scrollpairFreezeNeutralised = true; };
const DOC_MARK = '__scrollpair_doc_mark';
async function markDoc(page) { await page.evaluate((m) => { window[m] = 1; }, DOC_MARK); }
async function ev(page, fn, arg, { retries = 4 } = {}) {
  let last = null;
  for (let a = 0; a <= retries; a++) {
    try { return await page.evaluate(fn, arg); } catch (e) {
      last = e; const msg = String(e);
      if (!/Execution context was destroyed|Cannot find context|Target closed|context was destroyed/i.test(msg)) throw e;
      let same = false; try { same = (await page.evaluate((m) => window[m], DOC_MARK)) === 1; } catch {}
      if (!same) throw new Error(`document was replaced mid-capture (settle invalidated): ${msg.split('\n')[0].slice(0, 140)}`);
      await page.waitForTimeout(250);
    }
  }
  throw last;
}
const readGeometry = (page) => ev(page, () => ({ scroll_height: document.documentElement.scrollHeight, inner_height: window.innerHeight, scroll_range: Math.max(0, document.documentElement.scrollHeight - window.innerHeight), scroll_y: Math.round(window.scrollY) }));
function checkpointTargets(range) {
  if (range <= 0) return [{ fraction: 0.0, label: cpLabel(0.0), target_y: 0 }];
  return CHECKPOINTS.map((f) => ({ fraction: f, label: cpLabel(f), target_y: Math.round(f * range) }));
}
const gotoCheckpoint = (page, targetY) => ev(page, async ({ target, step, pause }) => {
  const sleep = (ms) => new Promise((r) => (window.__rawSetTimeout || setTimeout)(r, ms));
  for (let y = window.scrollY + step; y < target; y += step) { window.scrollTo({ top: y, behavior: 'instant' }); await sleep(pause); }
  window.scrollTo({ top: target, behavior: 'instant' }); await sleep(pause);
  return { actual_y: Math.round(window.scrollY) };
}, { target: targetY, step: SCROLL_STEP_PX, pause: SCROLL_STEP_PAUSE_MS });
// ---- M4.6 geometry (score-local lane B's approach, per checkpoint) -----------------------------------------------------
export const GEO_MARGIN_PX = 200;
const GEO_COLLECT = (margin) => {
  const vh = innerHeight, vw = innerWidth; const out = []; const occ = new Map(); const norm = (x) => String(x || '').replace(/\s+/g, ' ').trim();
  const SKIP = /^(script|style|noscript|template|link|meta|title|head)$/;
  for (const el of document.body.querySelectorAll('*')) {
    const tag = el.tagName.toLowerCase(); if (SKIP.test(tag) || (tag !== 'svg' && el.closest('svg'))) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.display === 'contents') continue;
    const r = el.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) continue;
    let own = ''; for (const n of el.childNodes) if (n.nodeType === 3) own += n.nodeValue; own = norm(own);
    let kind = null, k = null;
    if (own) { kind = 'text'; k = 't:' + own.slice(0, 160); }
    else if (/^(img|video|canvas|svg|iframe|picture)$/.test(tag)) { kind = 'media'; k = 'm:' + tag + '|' + String(el.currentSrc || el.getAttribute('src') || '').slice(0, 160); }
    else if (!norm(el.textContent) && (cs.backgroundImage !== 'none' || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) > 0 || cs.boxShadow !== 'none')) {
      kind = 'box'; k = 'b:' + tag + '.' + [...el.classList].sort().join('.'); }
    if (!k) continue;
    const n = occ.get(k) || 0; occ.set(k, n + 1);
    if (r.bottom < -margin || r.top > vh + margin || r.right < -margin || r.left > vw + margin) continue;
    out.push({ k: k + '#' + n, kind, x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), v: r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw ? 1 : 0 });
  }
  return out;
};
const geoDelta = (a, b) => +Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)).toFixed(1);
/** compare two element lists of ONE checkpoint: matched-in-view deltas, missing (in view on A, absent on B), extra */
function geoCompare(A, B, tol, ignoreKeys = new Set()) {
  const mb = new Map(B.map((e) => [e.k, e])), ma = new Map(A.map((e) => [e.k, e]));
  const moved = [], missing = [], extra = []; let matched = 0, maxDelta = 0;
  for (const a of A) { const b = mb.get(a.k);
    if (!b) { if (a.v && !ignoreKeys.has(a.k)) missing.push(a.k.slice(0, 80)); continue; }
    if (!a.v && !b.v) continue;
    matched++; const d = geoDelta(a, b); if (d > maxDelta) maxDelta = d;
    if (d > tol) moved.push({ k: a.k.slice(0, 80), delta: d, a: [a.x, a.y, a.w, a.h], b: [b.x, b.y, b.w, b.h] }); }
  for (const b of B) if (b.v && !ma.has(b.k) && !ignoreKeys.has(b.k)) extra.push(b.k.slice(0, 80));
  return { matched, max_delta_px: maxDelta, tolerance_px: tol, moved: moved.length, missing: missing.length, extra: extra.length, passed: moved.length === 0 && missing.length === 0 && extra.length === 0,
    moved_sample: moved.sort((x, y) => y.delta - x.delta).slice(0, 6), missing_sample: missing.slice(0, 6), extra_sample: extra.slice(0, 6) };
}

const readJSON = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

// ---- scope -------------------------------------------------------------------------------------------------------------
const ROUTES = (opt('routes') || opt('route', '/')).split(',').map((r) => r.trim()).filter(Boolean);
if (!ROUTES.length || ROUTES.some((r) => !r.startsWith('/'))) die('--route/--routes 는 / 로 시작하는 경로');
const slugOf = (r) => (r === '/' ? 'home' : r.replace(/\W+/g, '_').replace(/^_|_$/g, ''));
const BPS = (() => { const v = opt('bp'); if (v === 'all') return T.cfg.breakpoints || []; if (!v) return [breakpoint()]; return v.split(',').map((n) => breakpoint(n.trim())); })();
const BASE = opt('out') ? path.resolve(opt('out')) : path.join(ROOT, 'verification/scroll-pairs');
const DIR = { live: path.join(BASE, 'live'), local: path.join(BASE, 'local'), ceiling: path.join(BASE, 'ceiling') };
const CEIL_FILE = path.join(BASE, 'ceiling-scroll.json'), CARD_FILE = path.join(BASE, 'scorecard-scroll.json');
const MARK = 'HTTP-FAIL.scroll-probe.json';
const BLOCK = opt('block') ? new RegExp(opt('block'), 'i') : null;
const EXPECTED = ROUTES.flatMap((r) => BPS.flatMap((bp) => CHECKPOINTS.map((f) => `${slugOf(r)}__${bp.name}__${cpLabel(f)}`)));

/** One settled page of (side, route, bp), ready at the top. The caller closes the returned context. */
async function openSettled(b, side, route, bp, label) {
  const ctx = await openContext(b, side, { label: `scroll-probe:${label}:${bp.name}:${route}`, viewport: viewportOf(bp) });
  await ctx.addInitScript(FREEZE_CLOCK_INIT);
  await ctx.addInitScript(NEUTRALISE_FREEZE_INIT);   // identical on every side and run (base header §4)
  const page = await ctx.newPage();
  if (BLOCK) await page.route('**/*', (r) => (BLOCK.test(r.request().url()) ? r.abort() : r.fallback()));
  await nav(page, join(baseOf(side), route), { waitUntil: 'domcontentloaded', timeout: 60000, purpose: 'scroll-probe' });
  const st = await settle(page, { variantPins: [], moverExclude: '' });
  await markDoc(page);
  return { ctx, page, st };
}
async function shootCheckpoints(page, file) {
  const geo = await readGeometry(page); const cps = [];
  for (const t of checkpointTargets(geo.scroll_range)) {
    const png = file(t.label);
    const reached = await gotoCheckpoint(page, t.target_y);
    await page.waitForTimeout(CHECKPOINT_SETTLE_MS);
    const settled_y = (await readGeometry(page)).scroll_y;   // re-read AFTER the wait
    await page.screenshot({ path: png, fullPage: false });
    const elements = await ev(page, GEO_COLLECT, GEO_MARGIN_PX);   // M4.6: after the screenshot (pixel contract unchanged)
    cps.push({ fraction: t.fraction, label: t.label, target_y: t.target_y, reached_y: reached.actual_y, settled_y, png: path.basename(png), elements });
  }
  return { geo, cps };
}

// ---- capture (live vs local) -------------------------------------------------------------------------------------------
async function capture(side, b) {
  const D = outDir(DIR[side]);
  let fails = 0;
  for (const route of ROUTES) for (const bp of BPS) {
    const base = `${slugOf(route)}__${bp.name}`; const metaPath = path.join(D, `${base}.meta.json`);
    const wipe = () => { for (const f of fs.readdirSync(D)) if (f.startsWith(`${base}__cp`) && f.endsWith('.png')) fs.rmSync(path.join(D, f), { force: true }); };
    const geoPath = path.join(D, `${base}.geo.json`);
    wipe(); fs.rmSync(metaPath, { force: true }); fs.rmSync(geoPath, { force: true });   // wipe before write: no stale checkpoint survives
    let ctx = null; const rec = { base, side, route, viewport: bp.name, ok: false, error: null };
    try {
      const o = await openSettled(b, side, route, bp, side); ctx = o.ctx;
      const { geo, cps: cpsAll } = await shootCheckpoints(o.page, (l) => path.join(D, `${base}__${l}.png`));
      fs.writeFileSync(geoPath, JSON.stringify({ base, side, margin_px: GEO_MARGIN_PX, checkpoints: Object.fromEntries(cpsAll.map((c) => [c.label, c.elements])) }));
      const cps = cpsAll.map(({ elements, ...c }) => ({ ...c, geo_elements: elements.length }));
      fs.writeFileSync(metaPath, JSON.stringify({ base, side, route, viewport: bp.name, captured_at: new Date().toISOString(),
        checkpoint_definition: CHECKPOINT_DEFINITION, checkpoint_fractions: CHECKPOINTS, checkpoint_settle_ms: CHECKPOINT_SETTLE_MS,
        scroll_step_px: SCROLL_STEP_PX, scroll_step_pause_ms: SCROLL_STEP_PAUSE_MS, capture_primitive: 'page.screenshot({ fullPage: false }) — VIEWPORT',
        clock_freeze: 'NEUTRALISED — identical on both sides', ...geo, settle: { movers: o.st?.pinned?.movers?.length ?? null, running_animations: o.st?.runningAnimations ?? null }, checkpoints: cps }, null, 1));
      rec.ok = true; rec.range = geo.scroll_range; rec.cps = cps.length;
    } catch (e) { rec.error = String(e).split('\n')[0].slice(0, 180); wipe(); fails++; }
    if (ctx) await ctx.close().catch(() => {});
    console.log(`${side} ${base}: ${rec.ok ? `ok range=${rec.range} cps=${rec.cps}` : 'FAIL ' + rec.error}`);
  }
  return fails;
}

// ---- ceiling (live vs live, same contract) -----------------------------------------------------------------------------
async function ceiling(b) {
  const D = outDir(DIR.ceiling);
  for (const f of fs.readdirSync(D)) if (f.endsWith('.png')) fs.rmSync(path.join(D, f), { force: true });
  fs.rmSync(CEIL_FILE, { force: true });
  const pairs = {};
  for (const route of ROUTES) for (const bp of BPS) {
    const base = `${slugOf(route)}__${bp.name}`; const runs = [], geos = [], els = []; let err = null;
    for (let r = 0; r < 2; r++) {
      let ctx = null;
      try { const o = await openSettled(b, 'live', route, bp, `ceiling-run${r}`); ctx = o.ctx; const { geo, cps } = await shootCheckpoints(o.page, (l) => path.join(D, `${base}__${l}__run${r}.png`)); geos.push(geo); els.push(Object.fromEntries(cps.map((c) => [c.label, c.elements]))); runs.push(Object.fromEntries(cps.map((c) => [c.label, path.join(D, c.png)]))); }
      catch (e) { err = String(e).split('\n')[0].slice(0, 160); }
      if (ctx) await ctx.close().catch(() => {});
    }
    const labels = runs.length >= 2 ? Object.keys(runs[0]).filter((l) => l in runs[1]) : [];
    const geoStable = geos.length >= 2 && geos[0].scroll_height === geos[1].scroll_height && geos[0].inner_height === geos[1].inner_height;
    for (const f of CHECKPOINTS) {
      const label = cpLabel(f), key = `${base}__${label}`;
      if (runs.length < 2 || !labels.includes(label)) {
        if (runs.length >= 2 && geos[0].scroll_range <= 0 && label !== cpLabel(0)) { pairs[key] = { self_pair_score: null, not_applicable: true, reason: 'page is not scrollable (scroll_range 0) — only cp000 exists', route, viewport: bp.name }; continue; }
        pairs[key] = { self_pair_score: null, failure: err || 'fewer than 2 successful captures' }; continue;
      }
      if (!geoStable) { pairs[key] = { self_pair_score: null, failure: `reference geometry changed between runs: ${JSON.stringify(geos.slice(0, 2))}` }; continue; }
      const s = scorePair(runs[0][label], runs[1][label]);
      // M4.6 geometry floor: live-vs-live deltas of matched elements (tolerance 0: every delta counts) + keys in one run only
      const g = geoCompare(els[0][label] || [], els[1][label] || [], 0);
      const k0 = new Set((els[0][label] || []).map((e) => e.k)), k1 = new Set((els[1][label] || []).map((e) => e.k));
      const unstableKeys = [...k0].filter((k) => !k1.has(k)).concat([...k1].filter((k) => !k0.has(k)));
      pairs[key] = { self_pair_score: s.pair_score, geometry_floor: { matched: g.matched, max_delta_px: g.max_delta_px, elements_over_0px: g.moved, unstable_keys: unstableKeys }, mae: s.mae, rms: s.rms, dims: s.live_dims, route, viewport: bp.name, checkpoint: label, checkpoint_fraction: f, scroll_range: geos[0].scroll_range, surface: 'scroll-checkpoint' };
    }
    console.log(`ceiling ${base}: ${CHECKPOINTS.map((f) => { const v = pairs[`${base}__${cpLabel(f)}`]; return v.self_pair_score ?? (v.not_applicable ? 'n/a' : 'FAIL'); }).join(' ')}`);
    console.log(`ceiling ${base} geometry floor (max live-vs-live delta px): ${CHECKPOINTS.map((f) => { const v = pairs[`${base}__${cpLabel(f)}`]; return v.geometry_floor ? v.geometry_floor.max_delta_px + (v.geometry_floor.unstable_keys.length ? `(+${v.geometry_floor.unstable_keys.length} unstable)` : '') : '-'; }).join(' ')}`);
  }
  // accounting over the FULL expected key set (the base's summarize)
  const noScore = (r) => r.self_pair_score === null || r.self_pair_score === undefined;
  const keys = Object.keys(pairs), expSet = new Set(EXPECTED);
  const measured = EXPECTED.filter((k) => pairs[k] && !noScore(pairs[k]));
  const na = keys.filter((k) => pairs[k].not_applicable), failed = keys.filter((k) => noScore(pairs[k]) && !pairs[k].not_applicable);
  const missing = EXPECTED.filter((k) => !(k in pairs));
  const scored = measured.map((k) => pairs[k]);
  const worst = scored.slice().sort((a, b2) => a.self_pair_score - b2.self_pair_score)[0] || null;
  const out = { measured_at: new Date().toISOString(), runs: 2, surface: 'scroll-checkpoint (viewport raster at a scroll offset)', checkpoint_definition: CHECKPOINT_DEFINITION, checkpoint_fractions: CHECKPOINTS, checkpoint_settle_ms: CHECKPOINT_SETTLE_MS,
    complete: missing.length === 0 && failed.length === 0, expected_pair_count: EXPECTED.length, pair_count: EXPECTED.length, measured_pair_count: measured.length,
    failed_pairs: failed.length, failed_keys: failed, not_applicable_pairs: na.length, missing_keys: missing,
    expected_set_accounted_for: measured.length + failed.filter((k) => expSet.has(k)).length + na.filter((k) => expSet.has(k)).length + missing.length === EXPECTED.length,
    mean_self_pair_score: scored.length ? +(scored.reduce((a, r) => a + r.self_pair_score, 0) / scored.length).toFixed(4) : null,
    min_self_pair_score: worst ? worst.self_pair_score : null, worst_pair: worst ? `${worst.route} @ ${worst.viewport} ${worst.checkpoint} = ${worst.self_pair_score}` : null, pairs };
  fs.writeFileSync(CEIL_FILE, JSON.stringify(out, null, 1));
  console.log(`ceiling: complete=${out.complete} measured ${out.measured_pair_count}/${out.expected_pair_count} failed ${out.failed_pairs} n/a ${out.not_applicable_pairs} mean ${out.mean_self_pair_score} min ${out.min_self_pair_score} → ${CEIL_FILE}`);
  return failed.length;
}

// ---- score (offline) ---------------------------------------------------------------------------------------------------
function score() {
  for (const d of Object.values(DIR)) { const m = path.join(d, MARK); if (fs.existsSync(m)) { console.error(`rdea scroll-probe: ${m} — 이 폴더의 기록은 HTTP 4xx/5xx 페이지에서 나와 쓸 수 없습니다. 다시 기록한 뒤 채점하세요. 종료 코드 6.`); process.exit(6); } }
  const CEIL = readJSON(CEIL_FILE);
  const pairs = [], missingLocal = [], missingMeta = [], rangeMismatch = [], dimMismatch = [], geoMissing = [];
  const sides = {};
  for (const route of ROUTES) for (const bp of BPS) {
    const base = `${slugOf(route)}__${bp.name}`;
    const lm = readJSON(path.join(DIR.live, `${base}.meta.json`)), om = readJSON(path.join(DIR.local, `${base}.meta.json`));
    if (!lm || !om) { missingMeta.push(`${base} (missing ${!lm ? 'live' : 'local'} meta)`); continue; }
    sides[base] = { live_captured_at: lm.captured_at, local_captured_at: om.captured_at };
    const lg = readJSON(path.join(DIR.live, `${base}.geo.json`)), og = readJSON(path.join(DIR.local, `${base}.geo.json`));
    if (lm.scroll_height !== om.scroll_height || lm.inner_height !== om.inner_height) { rangeMismatch.push({ base, live: { scroll_height: lm.scroll_height, inner_height: lm.inner_height }, local: { scroll_height: om.scroll_height, inner_height: om.inner_height } }); continue; }
    for (const lcp of lm.checkpoints) {
      const name = `${base}__${lcp.label}`; const ocp = om.checkpoints.find((c) => c.label === lcp.label);
      if (!ocp) { missingLocal.push(name); continue; }
      if (lcp.settled_y !== ocp.settled_y) { rangeMismatch.push({ name, reason: 'settled scroll offsets differ', live_settled_y: lcp.settled_y, local_settled_y: ocp.settled_y }); continue; }
      const s = scorePair(path.join(DIR.live, lcp.png), path.join(DIR.local, ocp.png));
      if (s.live_dims[0] !== s.local_dims[0] || s.live_dims[1] !== s.local_dims[1]) { dimMismatch.push({ name, live_dims: s.live_dims, local_dims: s.local_dims }); continue; }
      const ceil = CEIL && CEIL.pairs && CEIL.pairs[name] ? CEIL.pairs[name].self_pair_score : null;
      // M4.6 geometry: tolerance from the ceiling's live-vs-live floor at this checkpoint (provisional), 1 px without one
      const floor = CEIL && CEIL.pairs && CEIL.pairs[name] ? CEIL.pairs[name].geometry_floor : null;
      const tol = floor ? Math.max(1, Math.ceil(floor.max_delta_px * 2) / 2) : 1;
      let geometry = null;
      if (!lg || !og || !lg.checkpoints[lcp.label] || !og.checkpoints[lcp.label]) geoMissing.push(name);
      else geometry = { ...geoCompare(lg.checkpoints[lcp.label], og.checkpoints[lcp.label], tol, new Set(floor ? floor.unstable_keys : [])), tolerance_basis: floor ? `ceiling floor ${floor.max_delta_px} px (rounded up to 0.5, min 1)` : 'no ceiling geometry: 1 px (lane B)' };
      pairs.push({ name, route, viewport: bp.name, checkpoint: lcp.label, checkpoint_fraction: lcp.fraction, scroll_y: lcp.settled_y, scroll_range: lm.scroll_range, kind: 'scroll-checkpoint', threshold: 99, ...s,
        ceiling_score: ceil, normalized_score: ceil ? +(100 * s.pair_score / ceil).toFixed(2) : null, passed: s.pair_score >= 99, geometry, geometry_passed: geometry ? geometry.passed : null });
    }
  }
  // a page with range 0 has only cp000: its other keys are not expected of the score
  const naKeys = new Set(ROUTES.flatMap((r) => BPS.flatMap((bp) => { const m = readJSON(path.join(DIR.live, `${slugOf(r)}__${bp.name}.meta.json`)); return m && m.scroll_range <= 0 ? CHECKPOINTS.slice(1).map((f) => `${slugOf(r)}__${bp.name}__${cpLabel(f)}`) : []; })));
  const scoredNames = new Set(pairs.map((p) => p.name));
  const missingPairs = EXPECTED.filter((n) => !naKeys.has(n) && !scoredNames.has(n));
  const measureFailures = missingLocal.length + rangeMismatch.length + dimMismatch.length + missingMeta.length;
  const geoPassed = pairs.filter((p) => p.geometry_passed === true).length, geoFailed = pairs.filter((p) => p.geometry_passed === false).length;
  const passedPairs = pairs.filter((p) => p.passed);
  const withCeil = pairs.filter((p) => p.normalized_score !== null);
  const selfTest = pairs[0] ? (() => { const f = path.join(DIR.live, `${pairs[0].name}.png`); const st = scorePair(f, f); return { pair: pairs[0].name, pair_score: st.pair_score, passes: st.pair_score === 100 }; })() : null;
  const card = { surface: 'scroll-checkpoint (viewport raster at a scroll offset)', generated_at: new Date().toISOString(), checkpoint_definition: CHECKPOINT_DEFINITION, checkpoint_fractions: CHECKPOINTS,
    routes: ROUTES, breakpoints: BPS.map((b) => b.name), captures: sides,
    weighted_score: pairs.length ? +(pairs.reduce((a, p) => a + p.pair_score, 0) / pairs.length).toFixed(2) : null,
    ceiling_score: CEIL ? CEIL.mean_self_pair_score : null, ceiling_measured_at: CEIL ? CEIL.measured_at : null, ceiling_complete: CEIL ? CEIL.complete : null,
    ceiling_basis: CEIL ? `live-vs-live self-pair at the SAME checkpoint (${CEIL.measured_pair_count}/${CEIL.expected_pair_count} measured) — ${path.relative(ROOT, CEIL_FILE)}` : 'NOT YET MEASURED — rdea scroll-probe --ceiling. normalized_score stays null.',
    normalized_score: withCeil.length === pairs.length && pairs.length ? +(withCeil.reduce((a, p) => a + p.normalized_score, 0) / withCeil.length).toFixed(2) : null,
    complete: missingPairs.length === 0, expected_pair_count: EXPECTED.length, not_applicable_pairs: naKeys.size, missing_pairs: missingPairs,
    pair_count: pairs.length, passed_count: passedPairs.length, measure_failure_count: measureFailures,
    missing_local_captures: missingLocal, missing_meta: missingMeta, range_mismatch_pairs: rangeMismatch, dim_mismatch_pairs: dimMismatch,
    self_test: selfTest,
    geometry: { approach: 'rects of matched elements per checkpoint (score-local lane B); keys: own text / media src / painted box tag+classes, + occurrence', tolerance: 'per checkpoint max(1 px, ceiling live-vs-live max delta rounded up to 0.5 px) — PROVISIONAL, validated on 1 local test site', margin_px: GEO_MARGIN_PX,
      checkpoints: pairs.length, passed: geoPassed, failed: geoFailed, not_recorded: geoMissing },
    pairs };
  card.pixel_verdict = pairs.length > 0 && passedPairs.length === pairs.length && measureFailures === 0 && card.complete ? 'PASS' : pairs.some((p) => !p.passed) ? 'GAP' : 'INCOMPLETE';
  card.geometry_verdict = geoFailed ? 'GAP' : geoMissing.length || !pairs.length || measureFailures || !card.complete ? 'INCOMPLETE' : 'PASS';
  card.passed = card.pixel_verdict === 'PASS' && card.geometry_verdict === 'PASS';
  card.verdict = card.passed ? 'PASS' : card.pixel_verdict === 'GAP' || card.geometry_verdict === 'GAP' ? 'GAP' : 'INCOMPLETE';
  fs.mkdirSync(BASE, { recursive: true }); fs.writeFileSync(CARD_FILE, JSON.stringify(card, null, 1));
  for (const p of pairs) { const g = p.geometry; console.log(`${p.name.padEnd(28)} pair ${String(p.pair_score).padStart(6)}  ceiling ${p.ceiling_score ?? '-'}  normalized ${p.normalized_score ?? '-'}${p.passed ? '' : '  < 99'}  | geo ${g ? `max ${g.max_delta_px} px tol ${g.tolerance_px} moved ${g.moved} missing ${g.missing} extra ${g.extra}${g.passed ? '' : '  GEO-GAP'}` : 'not recorded'}`);
    if (g && !g.passed) for (const m of g.moved_sample.slice(0, 3)) console.log(`      moved ${m.delta} px  ${m.k}  live ${JSON.stringify(m.a)} local ${JSON.stringify(m.b)}`); }
  console.log(`pairs ${passedPairs.length}/${pairs.length} >= 99, weighted ${card.weighted_score}, ceiling ${card.ceiling_score ?? '없음'}, normalized ${card.normalized_score ?? '-'}, measure failures ${measureFailures}, missing ${missingPairs.length}`);
  console.log(`geometry ${geoPassed}/${pairs.length} checkpoints pass, ${geoFailed} fail, ${geoMissing.length} not recorded${CEIL ? '' : ' (ceiling 없음: 허용 1 px)'}`);
  console.log(`PIXEL: ${card.pixel_verdict}  GEOMETRY: ${card.geometry_verdict}`);
  for (const r of rangeMismatch) console.log('  MEASURE-FAIL', JSON.stringify(r));
  for (const m of missingMeta) console.log('  MISSING', m);
  console.log(`VERDICT: ${card.verdict}`);
  console.log('→', CARD_FILE);
}

// ---- main --------------------------------------------------------------------------------------------------------------
const SIDE = opt('side');
if (has('score')) score();
else if (has('ceiling') || SIDE) {
  if (SIDE && SIDE !== 'live' && SIDE !== 'local') die('--side live|local');
  const b = await launchBrowser();
  const fails = has('ceiling') ? await ceiling(b) : await capture(SIDE, b);
  await b.close();
  finish(has('ceiling') ? [CEIL_FILE] : [DIR[SIDE]]);
  if (fails) { console.error(`rdea scroll-probe: 실패한 작업/키 ${fails}개 — 위 FAIL 줄 참고. 종료 코드 2.`); process.exit(2); }
} else {
  const b = await launchBrowser();
  const f1 = await capture('live', b), f2 = await capture('local', b);
  await b.close();
  finish([DIR.live, DIR.local]);
  score();
  if (f1 + f2) { console.error(`rdea scroll-probe: 실패한 작업 ${f1 + f2}개. 종료 코드 2.`); process.exit(2); }
}
