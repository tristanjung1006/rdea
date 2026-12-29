#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';

const { opt, has } = args();
const SIDE = opt('side', 'live'); if (!['live', 'local'].includes(SIDE)) die('--side 는 live 또는 local 입니다.');
const BP = breakpoint(opt('bp'));
const MOVER_MS = parseInt(opt('mover-ms', '2500'), 10), MAX_HOVER = parseInt(opt('max-hover', '40'), 10), DO_HOVER = !has('no-hover');
function routes() {
  if (opt('routes') || opt('route')) return (opt('routes') || opt('route')).split(',').map((r) => r.trim()).filter(Boolean);
  const c = T.cfg.extract_animations; if (c && Array.isArray(c.routes) && c.routes.length) return c.routes;
  if (has('from-crawl')) {
    const f = path.join(ROOT, `source/public-artifacts/interaction-crawl/live-${BP.name}/interaction-ledger.json`);
    if (!fs.existsSync(f)) die(`--from-crawl: ${f} 가 없습니다. 먼저 rdea interaction-crawler --side live --bp ${BP.name}`);
    const L = JSON.parse(fs.readFileSync(f, 'utf8'));
    return [...new Set((L.routes || []).map((u) => { try { return new URL(u).pathname || '/'; } catch { return null; } }).filter(Boolean))];
  }
  return ['/'];
}
const ROUTES = routes();
const OUT = outDir(opt('out'), 'source/public-artifacts/specs');
const FILE = path.join(OUT, 'entrance-anims.json');

// ---- in-page functions -------------------------------------------------------------------------------------------
const CSS_HARVEST = () => {
  const keyframes = [], rules = [], unreadable = []; let read = 0;
  const L = (st, p) => st.getPropertyValue(p).trim();
  const scan = (rs, media) => {
    for (const r of rs) {
      if (r.type === 7 || r.constructor.name === 'CSSKeyframesRule') { keyframes.push({ name: r.name, media, steps: [...r.cssRules].map((k) => ({ offset: k.keyText, style: k.style.cssText })) }); continue; }
      if (r.type === 4 || r.constructor.name === 'CSSMediaRule') { scan(r.cssRules, r.conditionText || r.media.mediaText); continue; }
      if (r.cssRules && r.cssRules.length && !r.style) { scan(r.cssRules, media); continue; }
      if (!r.style || !r.selectorText) continue;
      const td = L(r.style, 'transition-duration'), an = L(r.style, 'animation-name'), tp = L(r.style, 'transition-property');
      const hasT = (td && !/^0m?s(,\s*0m?s)*$/.test(td)) || (r.style.transition && r.style.transition !== 'none' && r.style.transition !== '');
      const hasA = an && an !== 'none';
      if (!hasT && !hasA) continue;
      const rec = { selector: r.selectorText, media };
      if (hasT) rec.transition = { property: tp || 'all', duration: td, timing: L(r.style, 'transition-timing-function'), delay: L(r.style, 'transition-delay') };
      if (hasA) rec.animation = { name: an, duration: L(r.style, 'animation-duration'), timing: L(r.style, 'animation-timing-function'), delay: L(r.style, 'animation-delay'), iterations: L(r.style, 'animation-iteration-count'), direction: L(r.style, 'animation-direction'), fill: L(r.style, 'animation-fill-mode') };
      rules.push(rec);
    }
  };
  for (const s of document.styleSheets) { let rs; try { rs = s.cssRules; } catch { unreadable.push(s.href); continue; } if (!rs) { unreadable.push(s.href); continue; } read++; scan(rs, null); }
  return { sheets_read: read, sheets_unreadable: unreadable, keyframes, rules };
};
const SNAP = (only) => {
  const W = window; W.__rdeaBase = W.__rdeaBase || new WeakSet();
  const key = (t) => !t ? null : (t.tagName || '').toLowerCase() + (t.id ? '#' + t.id : '') + ((t.className && t.className.toString ? '.' + t.className.toString().trim().split(/\s+/).slice(0, 3).join('.') : ''));
  return document.getAnimations().filter((a) => only !== 'new' || !W.__rdeaBase.has(a)).map((a) => {
    let kf = null, timing = null; try { kf = a.effect.getKeyframes().slice(0, 8); } catch {} try { timing = a.effect.getTiming(); } catch {}
    const t = a.effect && a.effect.target; const r = t && t.getBoundingClientRect ? t.getBoundingClientRect() : null;
    return { type: a.constructor.name, name: a.animationName || null, property: a.transitionProperty || null, id: a.id || null, playState: a.playState,
      target: t ? { key: key(t), text: (t.textContent || '').trim().slice(0, 40), y_abs: r ? Math.round(r.top + scrollY) : null } : null,
      timing: timing ? { duration: timing.duration, delay: timing.delay, easing: timing.easing, iterations: timing.iterations === Infinity ? 'Infinity' : timing.iterations, direction: timing.direction, fill: timing.fill } : null, keyframes: kf };
  });
};
const MARK_BASE = () => { const W = window; W.__rdeaBase = W.__rdeaBase || new WeakSet(); for (const a of document.getAnimations()) W.__rdeaBase.add(a); return document.getAnimations().length; };
const SAMPLE_MOVERS = async (ms) => {
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.01 && r.width > 0 && r.height > 0; };
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.bottom > -50 && r.top < innerHeight + 50; };
  const els = [...document.querySelectorAll('body *')].filter((e) => vis(e) && inView(e)).slice(0, 2000);
  const frames = []; const t0 = performance.now(); const step = () => new Promise((r) => requestAnimationFrame(r));
  while (performance.now() - t0 < ms) { frames.push({ t: performance.now() - t0, v: els.map((e) => getComputedStyle(e).transform) }); await step(); }
  const parse = (m) => { if (!m || m === 'none') return { x: 0, y: 0, rot: 0 }; const n = (m.match(/matrix\(([^)]+)\)/) || [])[1]; if (!n) return null; const p = n.split(',').map(Number); return { x: p[4], y: p[5], rot: Math.atan2(p[1], p[0]) * 180 / Math.PI }; };
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
  const axis = (ts, vs, unwrapAngle) => {
    const v = [...vs]; if (unwrapAngle) for (let i = 1; i < v.length; i++) { while (v[i] - v[i - 1] > 180) v[i] -= 360; while (v[i] - v[i - 1] < -180) v[i] += 360; }
    const d = []; for (let i = 1; i < v.length; i++) d.push({ dv: v[i] - v[i - 1], dt: ts[i] - ts[i - 1], t: ts[i] });
    if (!d.length || Math.max(...v) - Math.min(...v) < 0.5) return null;
    const mstep = med(d.map((x) => Math.abs(x.dv))); const sign = Math.sign(med(d.map((x) => x.dv)));
    const resets = d.filter((x) => sign !== 0 && Math.sign(x.dv) === -sign && Math.abs(x.dv) > 10 * Math.max(mstep, 0.01)).map((x) => +x.t.toFixed(1));
    const normal = d.filter((x) => !(sign !== 0 && Math.sign(x.dv) === -sign && Math.abs(x.dv) > 10 * Math.max(mstep, 0.01)) && x.dt > 0);
    const vel = med(normal.map((x) => x.dv / x.dt * 1000));
    // turning points (oscillation): sign changes of the per-frame step, ignoring tiny steps
    const turns = []; let last = 0; for (const x of normal) { const s = Math.abs(x.dv) < mstep * 0.05 ? 0 : Math.sign(x.dv); if (s && last && s !== last) turns.push(x.t); if (s) last = s; }
    let kind, period = null, amplitude = null;
    let periodFrom = null;
    if (resets.length) { kind = 'linear-wrap'; if (resets.length >= 2) { period = +((resets[resets.length - 1] - resets[0]) / (resets.length - 1)).toFixed(1); periodFrom = 'resets'; } else if (Math.abs(vel) > 0) { period = +(((Math.max(...v) - Math.min(...v)) / Math.abs(vel)) * 1000).toFixed(1); periodFrom = 'range/velocity (one wrap in the window)'; } }
    else if (turns.length >= 2) { kind = 'oscillate'; periodFrom = 'turning points'; period = +(2 * (turns[turns.length - 1] - turns[0]) / (turns.length - 1)).toFixed(1); amplitude = +((Math.max(...v) - Math.min(...v)) / 2).toFixed(2); }
    else { kind = 'linear'; if (unwrapAngle && Math.abs(vel) > 0) { period = +(360 / Math.abs(vel) * 1000).toFixed(1); periodFrom = '360 deg / velocity'; } }
    return { kind, velocity_per_s: kind === 'oscillate' ? null : +vel.toFixed(2), resets: resets.length, reset_at_ms: resets.slice(0, 8), turning_points: turns.length, period_ms: period, period_from: periodFrom, amplitude, range: [+Math.min(...v).toFixed(2), +Math.max(...v).toFixed(2)] };
  };
  const out = [];
  for (let i = 0; i < els.length; i++) {
    const series = frames.map((f) => f.v[i]); const distinct = new Set(series); if (distinct.size < 3) continue;
    // continuous = still changing in the last third of the window (an entrance/reveal transition that ends inside the window is not R30)
    if (new Set(series.slice(Math.floor(series.length * 2 / 3))).size < 2) { (window.__rdeaTransient = window.__rdeaTransient || []).push(els[i].tagName.toLowerCase() + (els[i].className && els[i].className.toString ? '.' + els[i].className.toString().trim().split(/\s+/).slice(0, 3).join('.') : '')); continue; }
    const el = els[i]; const r = el.getBoundingClientRect();
    const pts = frames.map((f, k) => ({ t: f.t, p: parse(series[k]) })).filter((z) => z.p); const ts = pts.map((z) => z.t);
    const ax = { x: axis(ts, pts.map((z) => z.p.x)), y: axis(ts, pts.map((z) => z.p.y)), rotate: axis(ts, pts.map((z) => z.p.rot), true) };
    const dir = (k, a) => !a || a.kind === 'oscillate' || !a.velocity_per_s ? null : k === 'x' ? (a.velocity_per_s < 0 ? 'left' : 'right') : k === 'y' ? (a.velocity_per_s < 0 ? 'up' : 'down') : (a.velocity_per_s < 0 ? 'ccw' : 'cw');
    for (const k of Object.keys(ax)) if (ax[k]) ax[k].direction = dir(k, ax[k]); else delete ax[k];
    out.push({ key: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ((el.className && el.className.toString && el.className.toString().trim()) ? '.' + el.className.toString().trim().split(/\s+/).slice(0, 3).join('.') : ''),
      box: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y + scrollY) }, opacity: getComputedStyle(el).opacity,
      waapi_driven: el.getAnimations().length > 0, distinct_frames: distinct.size, samples: series.length, axes: ax, first: series[0], last: series[series.length - 1], text: (el.textContent || '').trim().slice(0, 40) });
  }
  return out;
};
const HOVER_TARGETS = (max) => {
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.01 && r.width > 2 && r.height > 2; };
  const set = new Set(document.querySelectorAll('a[href],button,[role="button"]'));
  document.querySelectorAll('body *').forEach((el) => { if (getComputedStyle(el).cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer')) set.add(el); });
  const seen = new Set(), out = []; let n = 0;
  for (const el of [...document.querySelectorAll('body *')].filter((e) => set.has(e))) {
    if (!vis(el)) continue; const text = (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const k = el.tagName + '|' + text + '|' + (el.className || '').toString().slice(0, 40); if (seen.has(k)) continue; seen.add(k);
    if (out.length >= max) { out.push({ h: null, capped: true }); break; }
    el.setAttribute('data-rdea-anim-h', String(n)); out.push({ h: n++, tag: el.tagName.toLowerCase(), text });
  }
  return out;
};
const classify = (a) => {
  if (a.timing && a.timing.iterations === 'Infinity') return 'loop';
  const last = a.keyframes && a.keyframes[a.keyframes.length - 1];
  if (last && last.transform && last.transform !== 'none' && !/matrix\(1, 0, 0, 1, 0, 0\)/.test(last.transform)) return 'loop-transform';
  return 'entrance';
};
const ident = (a) => JSON.stringify([a.type, a.name, a.property, a.target && a.target.key, a.timing && a.timing.duration, a.keyframes && a.keyframes[0]]);

// ---- run ---------------------------------------------------------------------------------------------------------
const browser = await launchBrowser();
const ctx = await openContext(browser, SIDE, { label: `extract-animations:${BP.name}`, viewport: viewportOf(BP), deviceScaleFactor: 1 });
const run = { side: SIDE, bp: BP.name, viewport: viewportOf(BP), origin: baseOf(SIDE), measured_at: new Date().toISOString(), mover_ms: MOVER_MS, routes: {} };
for (const route of ROUTES) {
  const page = await ctx.newPage();
  await nav(page, join(baseOf(SIDE), route), { waitUntil: 'load', timeout: 60000, purpose: 'extract-animations' });
  const t0 = Date.now();
  const load = new Map();
  for (const at of [150, 400, 800, 1500, 2500]) {
    const w = at - (Date.now() - t0); if (w > 0) await page.waitForTimeout(w);
    for (const a of await page.evaluate(SNAP, 'all')) { const k = ident(a); if (!load.has(k)) load.set(k, { ...a, first_seen_ms: at, kind: classify(a) }); }
  }
  const css = await page.evaluate(CSS_HARVEST);
  // SCROLL steps (before the mover sweep: the sweep scrolls the whole page and would fire in-view reveals first): running animations that were not running before the step
  const scroll = [];
  for (const f of [0.25, 0.5, 0.75, 1]) {
    await page.evaluate(MARK_BASE);
    await page.evaluate((ff) => window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) * ff)), f);
    await page.waitForTimeout(400);
    const s = (await page.evaluate(SNAP, 'new')).filter((a) => a.playState === 'running' || a.playState === 'finished');
    scroll.push({ fraction: f, started: s.length, animations: s.map((a) => ({ ...a, kind: classify(a) })) });
  }
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
  // movers, per viewport step (after the scroll census, before hover)
  await page.waitForTimeout(500);
  const docH = await page.evaluate(() => document.documentElement.scrollHeight); const vh = viewportOf(BP).height;
  const movers = new Map();
  for (let y = 0; y < docH; y += vh) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(350);
    for (const m of await page.evaluate(SAMPLE_MOVERS, MOVER_MS)) { const k = `${m.key}|${m.box.y}|${m.box.w}x${m.box.h}`; if (!movers.has(k)) movers.set(k, { ...m, found_at_scroll: y }); }
  }
  const transient = await page.evaluate(() => [...new Set(window.__rdeaTransient || [])]);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
  // HOVER: real pointer
  const hover = [];
  if (DO_HOVER) {
    await page.mouse.move(0, 0);
    const targets = await page.evaluate(HOVER_TARGETS, MAX_HOVER);
    for (const t of targets) {
      if (t.capped) { hover.push({ handled: 'skip:cap(--max-hover)' }); continue; }
      const rec = { tag: t.tag, text: t.text };
      try {
        const loc = page.locator(`[data-rdea-anim-h="${t.h}"]`);
        await loc.scrollIntoViewIfNeeded({ timeout: 2500 }); await page.waitForTimeout(150);
        const box = await loc.boundingBox(); if (!box) throw new Error('no box');
        await page.evaluate(MARK_BASE);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(60);
        const s = await page.evaluate(SNAP, 'new');
        rec.started = s.length; rec.animations = s.map((a) => ({ ...a, kind: classify(a) }));
      } catch (e) { rec.err = String(e).slice(0, 60); }
      await page.mouse.move(0, 0); await page.waitForTimeout(400);
      hover.push(rec);
    }
  }
  const loadList = [...load.values()];
  run.routes[route] = {
    doc_height: docH,
    css,
    waapi: { load: loadList, scroll, hover: hover.filter((h) => h.err || h.handled || h.started) , hover_targets: hover.length, hover_no_animation: hover.filter((h) => !h.err && !h.handled && !h.started).map((h) => h.text || h.tag) },
    movers: [...movers.values()], movers_transient_excluded: transient,
    summary: { css_keyframes: css.keyframes.length, css_transition_rules: css.rules.filter((r) => r.transition).length, css_animation_rules: css.rules.filter((r) => r.animation).length,
      waapi_load: loadList.length, waapi_entrance: loadList.filter((a) => a.kind === 'entrance').length, waapi_loop: loadList.filter((a) => a.kind !== 'entrance').length,
      scroll_started: scroll.reduce((s, x) => s + x.started, 0), hover_with_animation: hover.filter((h) => h.started).length, movers: movers.size, movers_not_in_census: [...movers.values()].filter((m) => !m.waapi_driven).length },
  };
  const sm = run.routes[route].summary;
  console.log(`${route}: keyframes ${sm.css_keyframes} | transition rules ${sm.css_transition_rules} | animation rules ${sm.css_animation_rules} | load ${sm.waapi_load} (entrance ${sm.waapi_entrance}, loop ${sm.waapi_loop}) | scroll-started ${sm.scroll_started} | hover ${sm.hover_with_animation}/${hover.length} | movers ${sm.movers} (rAF/JS ${sm.movers_not_in_census})`);
  if (transient.length) console.log(`   (transient, not R30: ${transient.join(', ')})`);
  for (const m of run.routes[route].movers) console.log(`   mover ${m.key} ${Object.entries(m.axes).map(([k, a]) => `${k}:${a.kind}${a.velocity_per_s != null ? ' ' + a.velocity_per_s + '/s' : ''}${a.direction ? ' ' + a.direction : ''}${a.period_ms != null ? ' period ' + a.period_ms + 'ms' : ''}${a.amplitude != null ? ' amp ' + a.amplitude : ''}`).join(' | ')}${m.waapi_driven ? ' (waapi)' : ' (js)'}`);
  await page.close();
}
await browser.close();
let doc = { producer: 'rdea extract-animations', schema: 1, runs: {} };
if (fs.existsSync(FILE)) { try { const o = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (o && o.producer === 'rdea extract-animations' && o.runs) doc = o; } catch {} }
doc.runs[`${SIDE}:${BP.name}`] = run; doc.written_at = new Date().toISOString();
fs.writeFileSync(FILE, JSON.stringify(doc, null, 1));
console.log('→', FILE, `(runs: ${Object.keys(doc.runs).join(', ')})`);
finish([FILE]);
