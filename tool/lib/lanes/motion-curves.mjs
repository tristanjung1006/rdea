#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';

const { opt, has } = args();
const BP = breakpoint(opt('bp'));
const BASE_OUT = opt('out') ? path.resolve(opt('out')) : path.join(ROOT, 'verification/trajectory/motion-curves');
const ACTIONS = { load: null, click: 'pointerup', enter: 'pointermove', leave: 'pointermove', escape: 'keydown', wheel: 'wheel' };

function loadFamilies() {
  const src = opt('families') ? path.resolve(opt('families')) : null;
  let fams;
  if (src) { try { fams = JSON.parse(fs.readFileSync(src, 'utf8')); fams = fams.families || fams; } catch (e) { die(`--families 파일을 읽을 수 없습니다: ${src} (${e.message})`); } }
  else fams = (T.cfg.motion_curves || {}).families;
  if (!Array.isArray(fams) || !fams.length) die('측정할 패밀리가 없습니다. 설정 motion_curves.families 또는 --families <json> 에 [{ name, route, action, trigger, roots }] 를 둡니다.');
  const seen = new Set();
  for (const f of fams) {
    const bad = (m) => die(`패밀리 ${JSON.stringify(f.name || f)}: ${m}`);
    if (!f.name || !/^[\w:.-]+$/.test(f.name) || seen.has(f.name)) bad('name 이 없거나 중복이거나 [A-Za-z0-9_:.-] 밖의 글자가 있습니다'); seen.add(f.name);
    if (typeof f.route !== 'string' || !f.route.startsWith('/')) bad('route 는 / 로 시작해야 합니다');
    if (!(f.action in ACTIONS)) bad(`action 은 ${Object.keys(ACTIONS).join('|')} 중 하나`);
    if (['click', 'enter', 'leave'].includes(f.action) && !f.trigger) bad(`action ${f.action} 에는 trigger(CSS 선택자)가 필요합니다`);
    if (!Array.isArray(f.roots) || !f.roots.length || f.roots.some((r) => typeof r !== 'string' || !r)) bad('roots 는 CSS 선택자 배열이어야 합니다');
  }
  return fams;
}

// ---- in-page recorder (the base's, with the targets = family roots) -------------------------------------------------
const RECORDER = ({ roots, load }) => {
  const C = (window.__mc = { on: false, series: {}, last: {}, lastT: {}, prevFrame: 0, frames: 0, t0: 0, armed: null, targets: null });
  const fx = new WeakMap(); const fixed = (el) => { let v = fx.get(el); if (v === undefined) { v = false; for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') { v = true; break; } fx.set(el, v); } return v; };
  const val = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const f = fixed(el); return [+(r.left + (f ? 0 : scrollX)).toFixed(2), +(r.top + (f ? 0 : scrollY)).toFixed(2), +r.width.toFixed(2), +r.height.toFixed(2), +(+cs.opacity).toFixed(4), cs.backgroundColor, cs.color]; };
  C.treeTargets = () => { const out = []; roots.forEach((sel, ri) => { const root = document.querySelector(sel); if (!root) return; const walk = (e, k) => { out.push([k, e]); for (let i = 0; i < e.children.length; i++) walk(e.children[i], k + '.' + i); }; walk(root, 'r' + ri); }); return out; };
  C.sample = (t) => {
    const seen = new Set();
    for (const [k, el] of C.targets()) { seen.add(k); const v = val(el); const s = JSON.stringify(v); if (C.last[k] === s) continue;
      const a = (C.series[k] = C.series[k] || []);
      if (C.last[k] !== undefined && C.lastT[k] < C.prevFrame) a.push([+(C.prevFrame - C.t0).toFixed(1), ...JSON.parse(C.last[k] || 'null') || [null]]);
      a.push([+(t - C.t0).toFixed(1), ...v]); C.last[k] = s; C.lastT[k] = t; }
    for (const k in C.last) if (!seen.has(k) && C.last[k] !== '') { (C.series[k] = C.series[k] || []).push([+(t - C.t0).toFixed(1), null]); C.last[k] = ''; C.lastT[k] = t; }
    C.prevFrame = t; C.frames++;
  };
  const ch = new MessageChannel(); let stamp = 0;
  ch.port1.onmessage = () => { if (C.on && C.targets) { try { C.sample(stamp); } catch (e) { C.error = String(e); } } };
  const loop = (now) => { stamp = now; if (C.on) ch.port2.postMessage(0); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  for (const type of ['pointerup', 'keydown', 'pointermove', 'wheel']) addEventListener(type, (e) => { if (C.armed === type) { C.armed = null; C.t0 = e.timeStamp; C.trigger = { type, timeStamp: +e.timeStamp.toFixed(1) }; } }, { capture: true, passive: true });
  C.begin = (armed) => { C.series = {}; C.last = {}; C.lastT = {}; C.frames = 0; C.error = null; C.trigger = null; C.targets = C.treeTargets; C.t0 = armed ? Infinity : performance.now(); C.armed = armed || null; C.on = true; };
  C.end = () => { C.on = false; const out = {}; for (const k in C.series) { const a = C.series[k]; const pre = a.filter((p) => !isFinite(p[0]) || p[0] < 0), post = a.filter((p) => isFinite(p[0]) && p[0] >= 0); const init = pre.length ? [[-1, ...pre[pre.length - 1].slice(1)]] : []; out[k] = init.concat(post); } return { trigger: C.trigger, frames: C.frames, error: C.error, series: out }; };
  if (load) { C.series = {}; C.targets = C.treeTargets; C.t0 = 0; C.on = true; }
};

// M4.6 P4b: inline style + computed will-change of every element of the roots, structural keys (as treeTargets)
const REST_READ = (roots) => { const out = {}; roots.forEach((sel, ri) => { const root = document.querySelector(sel); if (!root) return;
  const walk = (e, k) => { out[k] = { tag: e.tagName.toLowerCase(), css: e.style ? e.style.cssText : '', will_change: getComputedStyle(e).willChange }; for (let i = 0; i < e.children.length; i++) walk(e.children[i], k + '.' + i); }; walk(root, 'r' + ri); });
  const running = document.getAnimations().filter((a) => a.playState === 'running').length; return { elements: out, running_animations: running, read_at_ms: +performance.now().toFixed(0) }; };

async function sample() {
  const SIDE = opt('side'); if (SIDE !== 'live' && SIDE !== 'local') die('--side live|local 이 필요합니다 (채점은 --score)');
  const REP = String(parseInt(opt('rep', '0'), 10)); if (REP === 'NaN') die('--rep 은 숫자');
  const FAMS = loadFamilies(); const vp = viewportOf(BP);
  const SIDE_DIR = path.join(BASE_OUT, `${SIDE}-${BP.name}`);
  // M4.4 session rule, checked BEFORE outDir() (which clears the side's HTTP-FAIL marker): a refused rep > 0 changes nothing
  let SESSION;
  if (REP !== '0') {
    const r0f = path.join(SIDE_DIR, 'rep0.json'); const MAXMIN = +opt('session-max-min', 60);
    const refuse = (m) => die(`rep${REP} 기록 거부: ${m}\n같은 세션에서 먼저 rdea motion-curves --side ${SIDE} --rep 0 을 기록하세요 (rep0 기록이 이 쪽의 다른 rep 을 지웁니다).`);
    if (!fs.existsSync(r0f)) refuse(`${r0f} 가 없습니다`);
    if (fs.existsSync(path.join(SIDE_DIR, 'HTTP-FAIL.motion-curves.json'))) refuse(`${SIDE} rep0 이 HTTP 4xx/5xx 표시 파일과 함께 있습니다`);
    let r0; try { r0 = JSON.parse(fs.readFileSync(r0f, 'utf8')); } catch (e) { refuse(`rep0.json 을 읽을 수 없습니다 (${e.message})`); }
    if (!r0.session) refuse('rep0.json 에 session 이 없습니다 (M4.4 이전 기록)');
    const ageMin = (Date.now() - Date.parse(r0.at)) / 60000;
    if (!(ageMin >= 0 && ageMin < MAXMIN)) refuse(`rep0 이 ${ageMin.toFixed(1)}분 전 기록입니다 (한도 --session-max-min ${MAXMIN}분)`);
    const a = Object.keys(r0.families || {}).sort().join(','), b = FAMS.map((f) => f.name).sort().join(',');
    if (a !== b) refuse(`rep0 의 패밀리(${a})와 이번 패밀리(${b})가 다릅니다`);
    SESSION = r0.session;
  }
  const OUT = outDir(SIDE_DIR); // own folder per side: its HTTP-FAIL marker is not cleared by the other side
  if (REP === '0') { // wipe-before-write: this side's other reps belong to an older session
    const gone = fs.readdirSync(OUT).filter((n) => /^rep\d+\.json(\.network-invalid)?$/.test(n));
    for (const n of gone) fs.rmSync(path.join(OUT, n), { force: true });
    fs.rmSync(path.join(BASE_OUT, `score-${BP.name}.json`), { force: true });
    if (gone.length) console.log(`rep0: 이전 세션 기록 ${gone.length}개 삭제 (${gone.join(', ')})`);
    SESSION = `${Date.now().toString(36)}-${process.pid}`;
  }
  const FILE = path.join(OUT, `rep${REP}.json`); fs.rmSync(FILE, { force: true });
  const b = await launchBrowser();
  const ctx = await openContext(b, SIDE, { label: `motion-curves:${BP.name}:rep${REP}`, viewport: vp });
  const out = { side: SIDE, bp: BP.name, rep: REP, session: SESSION, at: new Date().toISOString(), families: {} };
  for (const f of FAMS) {
    const page = await ctx.newPage();
    const extra = new Set();
    const onPopup = (p) => { if (p !== page) { extra.add(p); p.close().catch(() => {}); } }; ctx.on('page', onPopup);
    await page.addInitScript(RECORDER, { roots: f.roots, load: f.action === 'load' });
    await nav(page, join(baseOf(SIDE), f.route), { purpose: 'motion-curves' });
    const wait = f.wait_ms ?? (f.action === 'load' ? 3500 : 1900);
    try {
      if (f.action === 'load') { await page.waitForTimeout(wait); out.families[f.name] = await page.evaluate(() => window.__mc.end()); }
      else {
        await page.waitForTimeout(f.settle_ms ?? 2500);
        const boxOf = async (sel) => page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return r.width || r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null; }, sel);
        const place = async (sel) => { await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - 140)); }, sel); await page.waitForTimeout(500); };
        let pt = null;
        if (f.trigger) { await place(f.trigger); const bx = await boxOf(f.trigger); if (!bx) throw new Error('trigger not visible: ' + f.trigger); pt = { x: bx.x + bx.w / 2, y: bx.y + Math.min(bx.h / 2, 20), left: bx.x }; }
        if (f.action === 'click' || f.action === 'leave') { await page.mouse.move(pt.x, pt.y, { steps: 2 }); await page.waitForTimeout(900); }
        if (f.action === 'enter') { await page.mouse.move(Math.max(1, pt.left - 200), pt.y); await page.waitForTimeout(500); }
        if (f.action === 'escape' && pt) { await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(900); }
        if (f.action === 'wheel') { await page.mouse.move(vp.width / 2, vp.height / 2); }
        await page.evaluate((ev) => window.__mc.begin(ev), ACTIONS[f.action]);
        await page.waitForTimeout(120); // a few pre-trigger frames: the rest state before the input
        if (f.action === 'click') { await page.mouse.down(); await page.mouse.up(); }
        else if (f.action === 'enter') await page.mouse.move(pt.x, pt.y, { steps: 1 });
        else if (f.action === 'leave') await page.mouse.move(2, 2, { steps: 1 });
        else if (f.action === 'escape') await page.keyboard.press('Escape');
        else if (f.action === 'wheel') await page.mouse.wheel(0, vp.height);
        await page.waitForTimeout(wait);
        out.families[f.name] = await page.evaluate(() => window.__mc.end());
      }
      Object.assign(out.families[f.name], { route: f.route, action: f.action, roots: f.roots });
      if (has('rest-state') || f.rest_state === true) out.families[f.name].rest = await page.evaluate(REST_READ, f.roots);
    } catch (e) { out.families[f.name] = { error: String(e.message || e).split('\n')[0].slice(0, 200), route: f.route, action: f.action }; }
    ctx.off('page', onPopup);
    await page.close();
  }
  fs.writeFileSync(FILE, JSON.stringify(out));
  console.log(Object.entries(out.families).map(([k, v]) => `${k}:${v.error ? 'ERR ' + v.error : Object.keys(v.series).length + 'el/' + v.frames + 'fr' + (v.trigger || v.action === 'load' ? '' : '/NO-TRIGGER') + (v.rest ? `/rest ${Object.keys(v.rest.elements).length}el running ${v.rest.running_animations}` : '')}`).join(' '));
  console.log('→', FILE);
  await b.close();
  finish([FILE]);
}

// ---- scorer (the base's metrics, verbatim) ---------------------------------------------------------------------------
const STEP = 8, rgba = (s) => { const m = s && s.match(/^rgba?\(([^)]+)\)$/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); const al = p[3] ?? 1; return [p[0] * al, p[1] * al, p[2] * al, al * 255]; };
function at(series, t) {
  if (!series || !series.length || t < series[0][0]) return undefined;
  let i = 0; while (i + 1 < series.length && series[i + 1][0] <= t) i++;
  const a = series[i], b = series[i + 1];
  if (a[1] === null) return null;
  if (!b || b[1] === null) return a.slice(1);
  const u = (t - a[0]) / (b[0] - a[0] || 1);
  return [1, 2, 3, 4, 5].map((k) => a[k] + (b[k] - a[k]) * u).concat([a[6], a[7]]);
}
const startOf = (fam, opacityOnly) => { let s = Infinity; const pick = (p) => (opacityOnly ? p[5] : JSON.stringify(p.slice(1))); for (const a of Object.values(fam.series)) for (let i = 1; i < a.length; i++) if (a[i][0] > 0 && a[i][1] !== null && a[i - 1][1] !== null && pick(a[i]) !== pick(a[i - 1])) { s = Math.min(s, a[i][0]); break; } return isFinite(s) ? s : null; };
const endOf = (fam) => Math.max(0, ...Object.values(fam.series).map((a) => a[a.length - 1][0]));
function compare(A, B, shiftB = 0, tol = 0) {
  const TAU = tol ? [-16, -8, 0, 8, 16] : [0];
  const keys = new Set([...Object.keys(A.series), ...Object.keys(B.series)]); const T = Math.max(endOf(A), endOf(B) + shiftB) + 50;
  const m = { pos: 0, size: 0, opacity: 0, colour: 0, presence_ms: 0 }; const worst = {}; const only = { a: 0, b: 0 };
  const sq = { pos: 0, opacity: 0, n: 0 };
  for (const k of keys) {
    const sa = A.series[k], sb = B.series[k]; if (!sa) { only.b++; } if (!sb) { only.a++; }
    let pres = 0;
    for (let t = 0; t <= T; t += STEP) {
      const a = at(sa, t); const bs = TAU.map((tau) => at(sb, t - shiftB + tau));
      if (a === undefined && bs.every((b) => b === undefined)) continue;
      if (bs.every((b) => !!b !== !!a)) { pres += STEP; continue; } if (!a) continue;
      const d = { pos: Infinity, size: Infinity, opacity: Infinity, colour: Infinity };
      for (const b of bs) { if (!b) continue;
        d.pos = Math.min(d.pos, Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))); d.size = Math.min(d.size, Math.max(Math.abs(a[2] - b[2]), Math.abs(a[3] - b[3]))); d.opacity = Math.min(d.opacity, Math.abs(a[4] - b[4]));
        d.colour = Math.min(d.colour, Math.max(...rgba(a[5]).map((v, i) => Math.abs(v - rgba(b[5])[i])), ...rgba(a[6]).map((v, i) => Math.abs(v - rgba(b[6])[i]))) / 255); }
      for (const q of ['pos', 'size', 'opacity', 'colour']) if (d[q] > m[q]) { m[q] = d[q]; worst[q] = { key: k, t }; }
      sq.pos += d.pos * d.pos; sq.opacity += d.opacity * d.opacity; sq.n++;
    }
    if (pres > m.presence_ms) { m.presence_ms = pres; worst.presence_ms = { key: k }; }
  }
  return { pos_px: +m.pos.toFixed(2), size_px: +m.size.toFixed(2), opacity: +m.opacity.toFixed(4), colour: +m.colour.toFixed(4), presence_ms: m.presence_ms, rms_pos_px: +Math.sqrt(sq.pos / (sq.n || 1)).toFixed(3), rms_opacity: +Math.sqrt(sq.opacity / (sq.n || 1)).toFixed(4), keys: keys.size, only_a: only.a, only_b: only.b, worst };
}
const anchorOf = (fam) => { let s = Infinity; for (const a of Object.values(fam.series)) { if (a[0][0] > 0 && a[0][0] < 150) s = Math.min(s, a[0][0]); const g = a.find((p) => p[1] === null && p[0] > 0 && p[0] < 150); if (g) s = Math.min(s, g[0]); } return isFinite(s) ? s : startOf(fam, false); };
const shifted = (fam, ms) => ({ ...fam, series: Object.fromEntries(Object.entries(fam.series).map(([k, a]) => [k, a.map((p) => [p[0] < 0 ? p[0] : p[0] + ms, ...p.slice(1)])])) });

// M4.9 (approved): NO VERDICT WITHOUT A FLOOR. Without a live rep1 of the same session there is no reference-vs-reference
//   floor, so a tolerance alone decides on measurement noise (M4.8: identical faq_open 0.36..2.7 px against 2, load presence
//   0..112 ms against 50, single-rep runs). Then every family's verdict is NOT_MEASURED with the reason, metrics still
//   printed; the overall VERDICT is NOT_MEASURED (exit 0, like the other lanes' NOT_MEASURED). A missing local rep1
//   (self-pair) is recorded (self_missing) and printed; the verdict then uses the floor alone, as before.
// M4.4: the verdict tolerances are PROVISIONAL (values unchanged, chosen in M4.3 and checked on one local test site only)
const TOL_STATUS = 'provisional, validated on 1 local test site';
function score() {
  const dir = (side) => path.join(BASE_OUT, `${side}-${BP.name}`);
  for (const side of ['live', 'local']) { const m = path.join(dir(side), 'HTTP-FAIL.motion-curves.json'); if (fs.existsSync(m)) { console.error(`rdea motion-curves: ${side} 기록이 HTTP 4xx/5xx 페이지에서 나와 쓸 수 없습니다 (${m}). 다시 기록한 뒤 채점하세요. 종료 코드 6.`); process.exit(6); } }
  const J = (side, rep) => { const f = path.join(dir(side), `rep${rep}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const L0 = J('live', 0), C0 = J('local', 0);
  // M4.4: a rep1 counts only when it belongs to its side's rep0 session
  const ignored = {};
  const sameSession = (r0, r1, k) => { if (!r1) return null; if (r0 && r0.session && r1.session === r0.session) return r1; ignored[k] = { at: r1.at, session: r1.session || null, rep0_session: (r0 && r0.session) || null }; return null; };
  const L1 = sameSession(L0, J('live', 1), 'live_rep1'), C1 = sameSession(C0, J('local', 1), 'local_rep1');
  if (!L0 || !C0) die(`live rep0 과 local rep0 기록이 필요합니다 (${dir('live')}/rep0.json, ${dir('local')}/rep0.json). rdea motion-curves --side live|local --rep 0`);
  const TOL = { pos_px: +opt('tol-pos', 2), size_px: +opt('tol-size', 2), opacity: +opt('tol-opacity', 0.05), colour: +opt('tol-colour', 0.05), presence_ms: +opt('tol-presence', 50) };
  // which recordings were scored (rep1 only from the same session as rep0, see header)
  const recordings = Object.fromEntries([['live_rep0', L0], ['live_rep1', L1], ['local_rep0', C0], ['local_rep1', C1]].filter(([, r]) => r).map(([k, r]) => [k, r.at]));
  const NO_FLOOR = L1 ? null : 'live rep1 (같은 세션) 없음: 원본끼리의 바닥값이 없어 판정하지 않음 — rdea motion-curves --side live --rep 1';
  const NO_SELF = C1 ? null : 'local rep1 (같은 세션) 없음: 클론 자기 쌍 없이 바닥값만으로 허용치를 정함';
  const out = { bp: BP.name, generated_at: new Date().toISOString(), has_live_floor: !!L1, has_local_self: !!C1, floor_missing: NO_FLOOR, self_missing: NO_SELF, recordings, ignored_recordings: ignored, tolerance: TOL, tolerance_status: TOL_STATUS, families: {} };
  for (const [name, lf] of Object.entries(L0.families)) {
    const cf = C0.families[name]; if (lf.error || !cf || cf.error) { out.families[name] = { error: lf.error || (cf && cf.error) || 'missing on local', verdict: 'ERROR' }; continue; }
    const O = lf.action === 'load' || (lf.action === undefined && name === 'load'); const sl = startOf(lf, O), sc = startOf(cf, O); const l1 = L1 && L1.families[name] && !L1.families[name].error ? L1.families[name] : null, c1 = C1 && C1.families[name] && !C1.families[name].error ? C1.families[name] : null;
    const sl1 = l1 ? startOf(l1, O) : null, sc1 = c1 ? startOf(c1, O) : null;
    const sh = (a, b) => (O && a !== null && b !== null ? a - b : 0);
    const row = { clock: O ? 'entrance start (aligned)' : 'trigger event', start_live_ms: sl, start_live_rep1_ms: sl1, start_local_ms: sc, start_local_rep1_ms: sc1, start_delta_ms: sl !== null && sc !== null ? +(sc - sl).toFixed(1) : null, frames_live: lf.frames, frames_local: cf.frames,
      strict: compare(lf, cf, sh(sl, sc)), pair: compare(lf, cf, sh(sl, sc), 17),
      swap_live_ms: O ? null : anchorOf(lf), swap_live_rep1_ms: O || !l1 ? null : anchorOf(l1), swap_local_ms: O ? null : anchorOf(cf), swap_local_rep1_ms: O || !c1 ? null : anchorOf(c1),
      aligned: O ? compare(lf, cf, sh(sl, sc), 17) : anchorOf(lf) !== null && anchorOf(cf) !== null ? compare(lf, cf, anchorOf(lf) - anchorOf(cf), 17) : null,
      floor_aligned: !l1 ? null : O ? compare(lf, l1, sh(sl, sl1), 17) : anchorOf(lf) !== null && anchorOf(l1) !== null ? compare(lf, l1, anchorOf(lf) - anchorOf(l1), 17) : null,
      floor: l1 ? compare(lf, l1, sh(sl, sl1), 17) : null, self: c1 ? compare(cf, c1, sh(sc, sc1), 17) : null };
    // rdea verdict: pair over max(floor, self) + tolerance, per metric
    const over = {};
    for (const q of Object.keys(TOL)) { const allow = Math.max(row.floor ? row.floor[q] : 0, row.self ? row.self[q] : 0) + TOL[q]; if (row.pair[q] > allow) over[q] = { pair: row.pair[q], allowed: +allow.toFixed(4) }; }
    row.over = over;
    // M4.6 P4b rest-state: byte comparison, no tolerance; only when both rep0 recorded it
    if (lf.rest || cf.rest) {
      if (!lf.rest || !cf.rest) row.rest = { verdict: 'NOT_RECORDED', reason: `rest state recorded on ${lf.rest ? 'live' : 'local'} only (record both sides with --rest-state)` };
      else {
        const lr = lf.rest.elements, cr2 = cf.rest.elements, l1r = l1 && l1.rest ? l1.rest.elements : null;
        const diffs = [], unstable = [];
        for (const k of new Set([...Object.keys(lr), ...Object.keys(cr2)])) {
          const a = lr[k], b = cr2[k];
          if (!a || !b) { diffs.push({ key: k, kind: 'presence', live: a ? a.tag : null, local: b ? b.tag : null }); continue; }
          const dd = [];
          if (a.tag !== b.tag) dd.push({ key: k, kind: 'identity', live: a.tag, local: b.tag });
          else { if (a.css !== b.css) dd.push({ key: k, kind: 'cssText', tag: a.tag, live: a.css, local: b.css }); if (a.will_change !== b.will_change) dd.push({ key: k, kind: 'computed_will_change', tag: a.tag, live: a.will_change, local: b.will_change }); }
          if (dd.length && l1r && l1r[k] && (l1r[k].css !== a.css || l1r[k].will_change !== a.will_change)) { unstable.push(k); continue; }
          diffs.push(...dd);
        }
        row.rest = { verdict: diffs.length ? 'GAP' : 'PASS', elements: Object.keys(lr).length, diff_count: diffs.length, diffs: diffs.slice(0, 12), unstable_on_reference: unstable, live_running_animations: lf.rest.running_animations, local_running_animations: cf.rest.running_animations, floor_from_live_rep1: !!l1r };
      }
    }
    row.verdict = NO_FLOOR ? 'NOT_MEASURED' : Object.keys(over).length || row.rest?.verdict === 'GAP' ? 'GAP' : 'PASS';
    if (NO_FLOOR) { row.verdict_reason = NO_FLOOR; row.would_be = Object.keys(over).length || row.rest?.verdict === 'GAP' ? 'GAP' : 'PASS'; }
    out.families[name] = row;
  }
  // self-test (a lane must be able to fail): the clone's own recording shifted by 50 ms must NOT read as identical
  const moving = (f) => f && !f.error && startOf(f, false) !== null;
  const stName = moving(C0.families.load) ? 'load' : Object.keys(C0.families).find((k) => moving(C0.families[k]));
  if (!stName) { out.self_test = { pass: false, reason: 'no family with motion in local rep0' }; }
  else { const f = C0.families[stName]; const z = compare(f, f, 0, 17), s = compare(f, shifted(f, 50), 0, 17); out.self_test = { family: stName, identical: { pos_px: z.pos_px, opacity: z.opacity }, shifted_50ms: { pos_px: s.pos_px, opacity: s.opacity }, pass: z.pos_px === 0 && z.opacity === 0 && (s.pos_px > 1 || s.opacity > 0.02) }; }
  const gaps = Object.entries(out.families).filter(([, v]) => v.verdict === 'GAP' || v.verdict === 'ERROR').map(([k]) => k);
  const notMeasured = Object.entries(out.families).filter(([, v]) => v.verdict === 'NOT_MEASURED').map(([k]) => k);
  out.gaps = gaps; out.not_measured = notMeasured;
  out.verdict = !out.self_test.pass ? 'SELF-TEST-FAILED' : gaps.length ? 'GAP' : notMeasured.length ? 'NOT_MEASURED' : 'PASS';
  fs.mkdirSync(BASE_OUT, { recursive: true });
  const FILE = path.join(BASE_OUT, `score-${BP.name}.json`); fs.writeFileSync(FILE, JSON.stringify(out, null, 1));
  const fm = (c) => (c ? `pos ${c.pos_px} size ${c.size_px} op ${c.opacity} col ${c.colour} pres ${c.presence_ms}` : '-');
  console.log('recordings', JSON.stringify(out.recordings));
  if (Object.keys(ignored).length) console.log('ignored (다른 세션의 rep1, 채점에 안 씀)', JSON.stringify(ignored));
  console.log(`tolerances: ${TOL_STATUS} ${JSON.stringify(TOL)}`);
  console.log('self-test', JSON.stringify(out.self_test));
  for (const [k, v] of Object.entries(out.families)) { console.log(k.padEnd(20), v.error ? 'ERR ' + v.error : `${v.verdict.padEnd(4)} | start L ${v.start_live_ms}${v.start_live_rep1_ms != null ? '/' + v.start_live_rep1_ms : ''} C ${v.start_local_ms}${v.start_local_rep1_ms != null ? '/' + v.start_local_rep1_ms : ''} | PAIR ${fm(v.pair)} | FLOOR ${fm(v.floor)} | SELF ${fm(v.self)} | ALIGNED ${fm(v.aligned)}${Object.keys(v.over).length ? ' | OVER ' + JSON.stringify(v.over) : ''}${v.rest ? ` | REST ${v.rest.verdict}${v.rest.diff_count !== undefined ? ` ${v.rest.diff_count} diff / ${v.rest.elements} el, running L${v.rest.live_running_animations} C${v.rest.local_running_animations}${v.rest.unstable_on_reference.length ? `, unstable ${v.rest.unstable_on_reference.length}` : ''}` : ' ' + v.rest.reason}` : ''}`);
    if (v.rest && v.rest.diffs) for (const d of v.rest.diffs.slice(0, 6)) console.log(`    REST-DIFF ${d.key} <${d.tag || ''}> ${d.kind}: live ${JSON.stringify(d.live)} local ${JSON.stringify(d.local)}`); }
  if (NO_FLOOR) console.log(`NOT_MEASURED: ${NO_FLOOR} (판정 없이 보면: ${Object.entries(out.families).map(([k, v]) => k + '=' + (v.would_be || v.verdict)).join(' ')})`);
  if (NO_SELF) console.log(`참고: ${NO_SELF}`);
  console.log(`VERDICT: ${out.verdict}${gaps.length ? ' (' + gaps.join(', ') + ')' : notMeasured.length ? ' (' + notMeasured.join(', ') + ')' : ''}${L1 ? '' : ' [floor 없음: live rep1 없음]'}${C1 ? '' : ' [self 없음: local rep1 없음]'}`);
  console.log('→', FILE);
  if (!out.self_test.pass) { console.error(`rdea motion-curves: 자가 시험 실패 — ${out.self_test.reason ? '움직임이 있는 패밀리가 없어 50 ms 이동 시험을 할 수 없습니다' : '50 ms 어긋난 기록을 구별하지 못했습니다'}. 이 채점은 쓸 수 없습니다.`); process.exit(1); }
}

if (has('score')) score(); else await sample();
