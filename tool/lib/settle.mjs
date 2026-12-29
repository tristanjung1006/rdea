
export const INIT_PINS = () => {
  let a = 0x6d2b79f5 ^ 67;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try { Math.random = rnd; window.__randomPin = 'mulberry32(seed 0x6d2b79f5^67)'; } catch {}
};
export const DATE_PIN_MS = Date.UTC(2026, 10, 16, 3, 0, 0);

/** Injected before any page script. Must be installed via context.addInitScript. */
export const FREEZE_CLOCK_INIT = () => {
  const T0 = 1000;
  const origNow = performance.now.bind(performance);
  let frozen = false;
  window.__freezeClock = () => { frozen = true; };
  performance.now = () => (frozen ? T0 : origNow());
  const PIN = 1794798000000; // = DATE_PIN_MS (2026-11-16T03:00:00Z); asserted equal in probe-r11.mjs
  const origDateNow = Date.now.bind(Date);
  const realStart = origDateNow();
  const pinnedNow = () => (frozen ? PIN : PIN + (origDateNow() - realStart));
  try {
    const OrigDate = Date;
    const PDate = new Proxy(OrigDate, {
      construct(t, args, nt) { return Reflect.construct(t, args.length ? args : [pinnedNow()], nt); },
      apply() { return new OrigDate(pinnedNow()).toString(); },
      get(t, p, r) { if (p === 'now') return pinnedNow; return Reflect.get(t, p, r); },
    });
    window.Date = PDate;
    window.__datePin = { pin_ms: PIN, real_start: realStart };
  } catch { Date.now = pinnedNow; }

  window.__allRoots = () => { const out = [document]; const walk = (r) => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { out.push(el.shadowRoot); walk(el.shadowRoot); } }; walk(document); return out; };
  window.__deepAll = (sel = '*') => window.__allRoots().flatMap((r) => { try { return [...r.querySelectorAll(sel)]; } catch { return []; } });
  window.__allAnimations = () => { const set = new Set(); for (const r of window.__allRoots()) { try { for (const a of r.getAnimations()) set.add(a); } catch {} } return [...set]; };
  window.__scrollRoot = () => {
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight > innerHeight + 50) return se;
    let best = null; for (const e of window.__deepAll ? window.__deepAll() : []) { const cs = getComputedStyle(e); if (!/(auto|scroll|overlay)/.test(cs.overflowY)) continue; if (e.clientHeight < 0.85 * innerHeight || e.scrollHeight <= e.clientHeight + 50) continue; if (!best || e.scrollHeight > best.scrollHeight) best = e; }
    return best || se;
  };
  window.__scrollH = () => { const r = window.__scrollRoot(); return Math.max(r.scrollHeight, document.documentElement.scrollHeight); };
  window.__scrollToY = (y) => { const r = window.__scrollRoot(); if (r === document.scrollingElement || r === document.documentElement) window.scrollTo({ top: y, left: 0, behavior: 'instant' }); else r.scrollTo({ top: y, left: 0, behavior: 'instant' }); };
  window.__injectStyleAll = (id, css) => { let n = 0; for (const r of window.__allRoots()) { const host = r === document ? document.head : r; if (!host) continue; let st = host.querySelector ? host.querySelector('style#' + id) : null; if (!st) { st = document.createElement('style'); st.id = id; host.appendChild(st); } st.textContent = css; n++; } return n; };
  const origRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => origRAF((t) => cb(frozen ? T0 : t));

  // Timer freeze — separate from the clock freeze on purpose. A setTimeout chain
  // (Framer's variant rotator) advances on wall-clock scheduling the page never reads,
  // so it survives a performance.now/Date.now freeze. Stopping new scheduling after the
  // page has settled holds the rendered variant still for the capture window.
  const origSetTimeout = window.setTimeout.bind(window);
  const origSetInterval = window.setInterval.bind(window);
  const origClearTimeout = window.clearTimeout.bind(window);
  const origClearInterval = window.clearInterval.bind(window);
  let timersFrozen = false;
  // Blocking NEW scheduling is not enough: a timeout already PENDING when the freeze
  // lands still fires, and one more rotator tick swaps the variant we just aligned to.
  // (Measured: `aligned: true` followed by a post-freeze re-read showing the other
  // slide.) Outstanding ids are tracked so the freeze can cancel them.
  const pendingT = new Set(), pendingI = new Set();
  window.__freezeTimers = () => {
    timersFrozen = true;
    for (const id of pendingT) { try { origClearTimeout(id); } catch {} }
    for (const id of pendingI) { try { origClearInterval(id); } catch {} }
    pendingT.clear(); pendingI.clear();
  };
  window.setTimeout = (fn, ms, ...rest) => {
    if (timersFrozen) return 0;
    const id = origSetTimeout((...a) => { pendingT.delete(id); return typeof fn === 'function' ? fn(...a) : undefined; }, ms, ...rest);
    pendingT.add(id);
    return id;
  };
  window.setInterval = (fn, ms, ...rest) => {
    if (timersFrozen) return 0;
    const id = origSetInterval(fn, ms, ...rest);
    pendingI.add(id);
    return id;
  };
  window.clearTimeout = (id) => { pendingT.delete(id); return origClearTimeout(id); };
  window.clearInterval = (id) => { pendingI.delete(id); return origClearInterval(id); };
  // The harness's own in-page waits must survive the freeze. Without this, any
  // `await new Promise(r => setTimeout(r, n))` executed after __freezeTimers() never
  // resolves, the evaluate hangs, and the first same-document navigation kills it —
  // which surfaces misleadingly as "Execution context was destroyed".
  window.__rawSetTimeout = origSetTimeout;

  // 064: record which context type each canvas requested (WebGL vs 2D), WITHOUT creating one.
  // Calling getContext() from a probe would CREATE a context on a canvas the page has not drawn
  // to yet (and pins its type forever), so the type is observed at the page's own call instead.
  try {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) {
      try { if (!this.__ctxTypes) this.__ctxTypes = []; if (!this.__ctxTypes.includes(type)) this.__ctxTypes.push(type); } catch {}
      return origGetContext.call(this, type, ...a);
    };
    if (window.OffscreenCanvas) {
      const origOff = HTMLCanvasElement.prototype.transferControlToOffscreen;
      if (origOff) HTMLCanvasElement.prototype.transferControlToOffscreen = function () { try { this.__ctxTypes = (this.__ctxTypes || []).concat('offscreen-transfer'); } catch {} return origOff.call(this); };
    }
  } catch {}

  // ---- Resize suppression: the fullPage-capture breakpoint hazard ----
  //
  // A fullPage screenshot makes Chromium expand the viewport to the whole document, and
  // that fires a `resize` event. On a compiled-output platform that picks its DOM variant
  // in JS (Framer), the handler re-evaluates the breakpoint DURING the capture — so the
  // PNG can be the MOBILE variant even though the viewport was set to desktop and the DOM
  // reads back as desktop both before and after. Measured on an EARLIER target: two of six otherwise
  // identical desktop runs came back as the hamburger/stacked mobile render, a 52.88%
  // self-pair difference with a byte-identical DOM. It is bimodal, so it looks like a
  // wild intermittent build defect rather than a capture artifact.
  //
  // Suppressing propagation is the fix rather than a retry: the page must not re-render
  // at all while it is being photographed. Registered here (before any page script) so
  // the site's own handlers go through the wrapper.
  let resizeSuppressed = false;
  window.__suppressResize = () => { resizeSuppressed = true; };
  window.__resumeResize = () => { resizeSuppressed = false; };

  const origAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, opts) {
    if ((type === 'resize' || type === 'orientationchange') && typeof listener === 'function') {
      const wrapped = function (...a) { if (!resizeSuppressed) return listener.apply(this, a); };
      listener.__settleWrapped = wrapped;
      return origAdd.call(this, type, wrapped, opts);
    }
    return origAdd.call(this, type, listener, opts);
  };

  // matchMedia change listeners select the variant on many compiled-output platforms.
  if (window.matchMedia) {
    const origMM = window.matchMedia.bind(window);
    window.matchMedia = (q) => {
      const mql = origMM(q);
      const wrap = (fn) => function (...a) { if (!resizeSuppressed) return fn.apply(this, a); };
      const origMMAdd = mql.addEventListener?.bind(mql);
      if (origMMAdd) mql.addEventListener = (t, fn, o) => origMMAdd(t, typeof fn === 'function' ? wrap(fn) : fn, o);
      const origMMAddL = mql.addListener?.bind(mql);
      if (origMMAddL) mql.addListener = (fn) => origMMAddL(typeof fn === 'function' ? wrap(fn) : fn);
      return mql;
    };
  }

  // ResizeObserver is the third route to the same re-render.
  if (window.ResizeObserver) {
    const OrigRO = window.ResizeObserver;
    window.ResizeObserver = class extends OrigRO {
      constructor(cb) { super((...a) => { if (!resizeSuppressed) return cb(...a); }); }
    };
  }
};


// An earlier target fired a same-document navigation on almost every scroll step, which races
// page.evaluate and surfaces as "Execution context was destroyed". Retrying is safe ONLY
// while it is the SAME document: a real reload would silently reset the settle and hand
// back a capture of an unsettled page. `ev` therefore stamps a document marker and fails
// loudly if the marker is gone, rather than returning a plausible-looking wrong result.
const DOC_MARK = '__settle_doc_mark';
async function ev(page, fn, arg, { retries = 4 } = {}) {
  for (let i = 0; ; i++) {
    try { return await page.evaluate(fn, arg); }
    catch (e) {
      const transient = /Execution context was destroyed|Target closed|Cannot find context/.test(String(e));
      if (!transient || i >= retries) throw e;
      await page.waitForTimeout(300);
      const alive = await page.evaluate(m => !!window[m], DOC_MARK).catch(() => false);
      if (!alive) throw new Error('settle: document was replaced mid-settle (real navigation, not a same-document event) — recapture required');
    }
  }
}

/**
 * Settle a loaded page for capture.
 * @param {import('playwright').Page} page
 * @param {object} opts
 * @param {Array<{selector:string, canonical:string, label:string}>} opts.variantPins
 *        Rotating components to align before freezing. `canonical` is a substring the
 *        component's innerText must contain in the slide both sides are scored on
 *        (R11-3: score ref and local on the SAME variant).
 * @returns {Promise<object>} post-settle state record for loop-NNN/capture-settled-state.json
 */
/**
 * `light: true` skips the two expensive stages — per-viewport mover detection and
 * rotator-variant alignment — keeping the load wait, the lazy/IO scroll pass, the clock
 * and timer freeze, and the WAAPI pin. ~6 s instead of ~25 s.
 *
 * WHEN IT IS VALID. Mover pinning and variant alignment exist so that two PIXEL captures
 * of the same state agree. An interaction sweep classifies effects from DOM signatures
 * (html length, visible text, open-element count) and keeps screenshots as evidence for a
 * human/vision read — a marquee one pixel further along changes neither. Anything that is
 * SCORED (static pairs, state pairs, the ceiling lane) must use the full settle.
 *
 * This is a real trade, so it is recorded rather than assumed: at full settle the click
 * sweep cost 2.2 min per control (a reload+settle fires on nearly every base-state reset),
 * i.e. ~2.5 h for one strategy on one route — which is not a budget decision but a
 * coverage one, since a sweep that cannot finish measures nothing.
 */
export async function settle(page, {
  scrollStep = 400, scrollPause = 90, preSettle = 3000, postScroll = 2000, postPin = 1000,
  variantPins = [], variantTimeout = 20000, detectWindow = 700, light = false,
  stylePins = [], entranceWait = 1600, moverMinPx = 1, moverWindows = 4,
  cssRestartGuard = true,   // v6 (pass-003). false = v5.1 behaviour (the stored live set was shot without it)
  pinPaused = true,
  moverExclude = '',
  canvasPass = true,
  latePins = [],            // pass-005b: attribute pins aligned IMMEDIATELY before the clock freeze (step rotators with a long period)
} = {}) {
  if (light) { preSettle = 1200; postScroll = 700; postPin = 300; variantPins = []; }
  await page.evaluate(m => { window[m] = 1; }, DOC_MARK);
  await page.waitForTimeout(preSettle);

  // 1. fire IntersectionObserver / lazy thresholds over the full document, then return
  await ev(page, async ({ step, pause }) => {
    const h = window.__scrollH ? window.__scrollH() : document.documentElement.scrollHeight;
    for (let y = 0; y < h; y += step) { window.__scrollToY(y); await new Promise(r => setTimeout(r, pause)); }
    window.__scrollToY(0);
  }, { step: scrollStep, pause: scrollPause });
  await page.waitForTimeout(postScroll);


  const detected = light ? { found: [], transients: [], skipped: "light settle — mover detection not run" } : await ev(page, async ({ vh, win, entranceWait, moverMinPx, moverWindows, moverExclude, tickerItems }) => {
    const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const found = [], transients = [];
    const h = window.__scrollH ? window.__scrollH() : document.documentElement.scrollHeight;
    const step = vh || window.innerHeight;
    for (let y = 0; y < h; y += step) {
      window.__scrollToY(y);
      await wait(entranceWait);
      const vis = (window.__deepAll ? window.__deepAll() : [...document.querySelectorAll('*')]).filter(e => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > -50 && r.top < window.innerHeight + 50 && !(moverExclude && e.closest(moverExclude));
      });
      const read = () => vis.map(e => getComputedStyle(e).transform);
      const reads = [read()];
      for (let k = 1; k < moverWindows; k++) { await nextFrame(); await wait(win); await nextFrame(); reads.push(read()); }
      const a0 = reads[0], a1 = reads[1], a2 = reads[reads.length - 1];
      const tr = (m) => { const mm = /^matrix\(([^)]+)\)$/.exec(m || ''); if (!mm) return null; const v = mm[1].split(',').map(Number); return [v[4], v[5], v[0], v[1], v[2], v[3]]; };
      const moved = (p, q) => { if (p === q) return 0; const A = tr(p), B = tr(q); if (!A || !B) return Infinity; const lin = Math.abs(A[2]-B[2]) + Math.abs(A[3]-B[3]) + Math.abs(A[4]-B[4]) + Math.abs(A[5]-B[5]); return lin > 0.01 ? Infinity : Math.abs(A[0]-B[0]) + Math.abs(A[1]-B[1]); };
      for (let i = 0; i < vis.length; i++) {
        if (a0[i] === a1[i] || vis[i].hasAttribute('data-settle-pin')) continue;
        const rec = { tag: vis[i].tagName, cls: (vis[i].className || '').toString().slice(0, 80), y, from: a0[i], to: a1[i], then: a2[i] };
        let every = true; for (let k = 1; k < reads.length; k++) if (!(moved(reads[k - 1][i], reads[k][i]) > moverMinPx)) { every = false; break; }
        if (every) {
          vis[i].setAttribute('data-settle-pin', '1'); found.push(rec);
          if (tickerItems) for (const c of vis[i].children) if (c.classList && c.classList.contains('ticker-item')) { c.setAttribute('data-settle-pin', '1'); rec.ticker_items_pinned = (rec.ticker_items_pinned || 0) + 1; }
        }
        else transients.push({ ...rec, settledAt: a2[i] });
      }
    }
    window.__scrollToY(0);
    return { found, transients };
  }, { vh: null, win: detectWindow, entranceWait, moverMinPx, moverWindows, moverExclude, tickerItems: process.env.SETTLE_NO_TICKER_ITEMS !== '1' });
  await page.waitForTimeout(500);

  const videoDetail = await ev(page, async () => {
    const PIN_T = 1.0;
    const wait = (ms) => new Promise(r => (window.__rawSetTimeout || setTimeout)(r, ms));
    const vids = window.__deepAll ? window.__deepAll('video') : [...document.querySelectorAll('video')];
    const one = async (v) => {
      const rec = { forced_load: false, presented: false, reached_playing: null };
      // v5 HYPOTHESIS UNDER TEST: the page reveals a video only after it has PLAYED (component
      // state on 'playing'); a cold first load can be paused by this stage before autoplay started,
      // leaving the placeholder up. So: make it reach 'playing' (bounded), THEN pause + seek.
      if (v.paused && v.currentTime === 0) {
        rec.reached_playing = await new Promise((res) => { try { v.muted = true; v.addEventListener('playing', () => res(true), { once: true }); const pr = v.play(); if (pr && pr.catch) pr.catch(() => res(false)); } catch { res(false); } (window.__rawSetTimeout || setTimeout)(() => res(false), 8000); });
        await wait(300);
      } else rec.reached_playing = 'already-progressed';
      try { v.pause(); } catch {}
      if (v.readyState === 0) { try { v.preload = 'auto'; v.load(); rec.forced_load = true; } catch {} }
      const t0 = performance.now();
      while (v.readyState < 1 && performance.now() - t0 < 8000) await wait(100);
      const target = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(PIN_T, Math.max(0, v.duration - 0.05)) : PIN_T;
      rec.pin_t = target;
      const presented = new Promise((res) => { try { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => res(true)); else v.addEventListener('seeked', () => res(true), { once: true }); } catch { res(false); } (window.__rawSetTimeout || setTimeout)(() => res(false), 8000); });
      try { v.currentTime = target; } catch {}
      rec.presented = await presented;
      // v3.1 (MEASURED: run 0 of every probe left 2-3 videos at readyState 1 = metadata only and
      // painted them BLANK, while warm runs painted a frame): a frame is only guaranteed at
      // readyState >= 2 (HAVE_CURRENT_DATA), so wait for it, bounded, and record the outcome.
      const t1 = performance.now();
      while ((v.readyState < 2 || v.seeking) && performance.now() - t1 < 10000) await wait(100);
      rec.readyState_after_seek = v.readyState; rec.wait_ms = Math.round(performance.now() - t1);
      if (v.readyState >= 2 && v.requestVideoFrameCallback) {
        // one more presented frame after data arrived, so the compositor holds THIS frame
        rec.presented_after_data = await new Promise((res) => { try { v.requestVideoFrameCallback(() => res(true)); v.currentTime = target; } catch { res(false); } (window.__rawSetTimeout || setTimeout)(() => res(false), 3000); });
      }
      try { v.pause(); } catch {}
      return rec;
    };
    const recs = await Promise.all(vids.map(one));
    return vids.map((v, i) => { const r = v.getBoundingClientRect(); return { ...recs[i],
      src: (v.currentSrc || v.src || '').slice(0, 160), readyState: v.readyState, seeking: v.seeking,
      currentTime: v.currentTime, paused: v.paused, autoplay: v.autoplay, loop: v.loop,
      poster: !!v.getAttribute('poster'), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top + scrollY) }; });
  });
  const videos = videoDetail.length;

  // 4. ALIGN rotating variants BEFORE the freeze (R11-3). Poll rather than force: the
  //    swap is owned by the framework and there is no external handle to set it.
  //
  //    Matching the TEXT is not enough. The swap is a slide transition: the new slide's
  //    text is in the DOM while the track is still travelling, so freezing on first text
  //    match pins the component mid-flight at a different offset every run (measured:
  //    same canonical slide, pill x differing by ~265 px between two runs). The gate is
  //    therefore text match AND transform+rect stability across consecutive reads.
  const variants = [];
  for (const vp of variantPins) {
    const t0 = Date.now();
    const variantTimeoutHere = vp.timeoutMs || variantTimeout;
    // a rotator may pause while off-screen (IntersectionObserver), so a 'centered' pin first
    // brings its target into view and lets scroll-triggered entrances there finish
    if (vp.kind === 'centered') {
      // v5.1 (pass-002, MEASURED): scrollIntoView() also scrolls every scrollable ANCESTOR on the
      // inline axis — including overflow:hidden ones. When the slide was mid-step (translated right,
      // partly clipped) it scrolled the cover-flow's overflow:hidden stage by ~104 px; the stage kept
      // that scrollLeft after the slide reached the centre, so the reference photographed the centred
      // slide at x=416 instead of 520 (hydrated-dom/desktop/home/settled-state.json sig "none|416x400"
      // vs the static clone's "none|520x400"; identical DOM+CSS). A visitor never sees that offset.
      // Only the WINDOW is scrolled now.
      await ev(page, ({ sel, ascend }) => { let el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length) || document.querySelector(sel); for (let k = 0; el && k < (ascend || 0) && el.parentElement; k++) el = el.parentElement; if (el) { const r = el.getBoundingClientRect(); window.scrollTo(0, Math.max(0, r.top + window.scrollY - (window.innerHeight - r.height) / 2)); } }, { sel: vp.selector, ascend: vp.ascend || 0 });
      await page.waitForTimeout(entranceWait);
    }
    let ok = false, seen = null, stable = 0, prev = null;
    while (Date.now() - t0 < variantTimeoutHere) {
      const s = await ev(page, ({ sel, ascend }) => {
        let el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length) || document.querySelector(sel);
        if (!el) return null;
        for (let k = 0; k < (ascend || 0) && el.parentElement; k++) el = el.parentElement;
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const t = cs.transform;
        return { text: el.innerText || '', transform: t, opacity: cs.opacity, sig: t + '|' + cs.opacity + '|' + Math.round(r.x) + 'x' + Math.round(r.width) };
      }, { sel: vp.selector, ascend: vp.ascend || 0 });
      seen = vp.kind === 'centered' || vp.kind === 'shown' ? (s ? s.transform + ' op=' + s.opacity : null) : (s?.text ?? null);
      // kind 'shown' (pass-003): the target (e.g. one SVG of a self-running demo card) must be present at full opacity and
      // identity transform = the step the stored live photo shows (R11-3 alignment of a time-driven component)
      const ident = (t) => t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
      const hit = s && (vp.kind === 'centered' ? ident(s.transform) : vp.kind === 'shown' ? (s.opacity === '1' && ident(s.transform)) : s.text.includes(vp.canonical));
      if (hit) {
        stable = s.sig === prev ? stable + 1 : 0;
        prev = s.sig;
        if (stable >= 2) { ok = true; break; }   // 3 identical reads, 200 ms apart
      } else { stable = 0; prev = null; }
      await page.waitForTimeout(200);
    }
    if (vp.kind === 'centered') { await ev(page, () => window.__scrollToY(0)); await page.waitForTimeout(150); }
    variants.push({
      label: vp.label, kind: vp.kind || 'text', selector: vp.selector, aligned: ok,
      waited_ms: Date.now() - t0, sig: prev, seen: (seen || '').slice(0, 60),
    });
  }

  const revealWait = await ev(page, async () => {
    const raw = window.__rawSetTimeout || setTimeout;
    const t0 = performance.now();
    const pending = () => (window.__deepAll ? window.__deepAll('canvas') : [...document.querySelectorAll('canvas')]).map((c) => c.previousElementSibling).filter((h) => h && h.tagName === 'H2' && h.style.opacity !== '' && h.style.opacity !== '1');
    let p = pending();
    while (p.length && performance.now() - t0 < 12000) { await new Promise((r) => raw(r, 150)); p = pending(); }
    const all = (window.__deepAll ? window.__deepAll('canvas') : [...document.querySelectorAll('canvas')]).map((c) => c.previousElementSibling).filter((h) => h && h.tagName === 'H2');
    return { headings_with_reveal_canvas: all.length, finished: all.filter((h) => h.style.opacity === '1').length, never_triggered: all.filter((h) => h.style.opacity === '').length, still_pending: p.map((h) => (h.innerText || '').slice(0, 40) + ' @op=' + h.style.opacity), waited_ms: Math.round(performance.now() - t0) };
  });

  // pass-005b LATE PINS (orchestrator decision: the /-page signals rotator auto-advances every 7 s; its tab at capture time
  // was timing-dependent on BOTH sides — tab 1 once, tab 2 once). Aligned right before the freeze so the 7 s period cannot
  // elapse in between: the target must read attr==value on 3 consecutive reads 200 ms apart (enter animation done), then
  // the window returns to top and the clock + timers freeze at once. Re-read after the freeze (lateHeld); a flip
  // invalidates the capture exactly like a variant pin. What it hides: the auto-advance (period, order) -> motion lane.
  const late = [];
  for (const lp of latePins) {
    const t0 = Date.now(); let ok = false, stable = 0, seen = null;
    await ev(page, ({ sel }) => { const el = document.querySelector(sel); const sec = el && (el.closest('section') || el); if (sec) { const r = sec.getBoundingClientRect(); window.scrollTo(0, Math.max(0, r.top + window.scrollY - 80)); } }, { sel: lp.selector });
    while (Date.now() - t0 < (lp.timeoutMs || 40000)) {
      seen = await ev(page, ({ sel, nth, attr }) => { const el = document.querySelectorAll(sel)[nth || 0]; return el ? el.getAttribute(attr) : null; }, { sel: lp.selector, nth: lp.nth || 0, attr: lp.attr });
      if (seen === lp.value) { stable++; if (stable >= 3) { ok = true; break; } } else stable = 0;
      await page.waitForTimeout(200);
    }
    await ev(page, () => window.__scrollToY(0));
    late.push({ label: lp.label, selector: lp.selector, nth: lp.nth || 0, attr: lp.attr, value: lp.value, aligned: ok, waited_ms: Date.now() - t0, seen });
  }
  // 5. FREEZE the time sources
  await ev(page, () => {
    if (window.__freezeClock) window.__freezeClock();
    if (window.__freezeTimers) window.__freezeTimers();
  });
  const frameFreeze = [];
  for (const f of page.frames()) { if (f === page.mainFrame()) continue; try { frameFreeze.push(await f.evaluate(() => { const had = typeof window.__freezeClock === 'function'; if (had) window.__freezeClock(); if (window.__freezeTimers) window.__freezeTimers(); let n = 0; for (const a of document.getAnimations()) { try { a.currentTime = 0; a.pause(); n++; } catch {} } return { url: location.href.slice(0, 120), clock_frozen: had, animations_pinned: n }; })); } catch (e) { frameFreeze.push({ url: f.url().slice(0, 120), error: String(e).slice(0, 100) }); } }
  const scrollPhase = await ev(page, () => { const out = []; for (const e of (window.__deepAll ? window.__deepAll() : [...document.querySelectorAll('*')])) { if (e === document.documentElement || e === document.body) continue; if (e.scrollLeft !== 0 && e.scrollWidth > e.clientWidth) { out.push({ tag: e.tagName, cls: String(e.className).slice(0, 60), was: Math.round(e.scrollLeft) }); e.scrollLeft = 0; } } return out; });
  const canvasRedraw = canvasPass ? await ev(page, async () => {
    const raw = window.__rawSetTimeout || setTimeout;
    const wait = (ms) => new Promise(r => raw(r, ms));
    const frames = (n) => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const n = (window.__deepAll ? window.__deepAll('canvas') : [...document.querySelectorAll('canvas')]).length;
    if (!n) return { canvases: 0, steps: 0 };
    const h = window.__scrollH ? window.__scrollH() : document.documentElement.scrollHeight; let steps = 0;
    for (let y = 0; y < h; y += window.innerHeight) { window.__scrollToY(y); await frames(4); await wait(60); steps++; }
    window.__scrollToY(0); await frames(4); await wait(60);
    return { canvases: n, steps };
  }) : { skipped: true };

  const waapi = await ev(page, (pinPaused) => {
    let pinnedToStart = 0, finished = 0;
    let pausedSeen = 0; const byPriorState = {};
    const anims = window.__allAnimations ? window.__allAnimations() : document.getAnimations();
    for (const a of anims) {
      try {
        const ps = a.playState;
        if (ps === 'paused') pausedSeen++;
        if (ps === 'finished' || ps === 'idle') continue;
        if (ps === 'paused' && !pinPaused) continue;
        if (ps !== 'running' && ps !== 'paused') continue;
        byPriorState[ps] = (byPriorState[ps] || 0) + 1;
      } catch { continue; }
      // Read the timing defensively. Unreadable timing is treated as LOOPING, i.e. the
      // previous behaviour, so an unknown animation can never get NEW handling.
      let iterations = null;
      try { iterations = a.effect?.getTiming?.()?.iterations ?? null; } catch {}
      if (typeof iterations === 'number' && Number.isFinite(iterations)) {
        // finish() throws on an effect with no resolved end time (infinite duration).
        // Its own try/catch, so one throw cannot abort the loop and leave the rest of
        // the page's animations unpinned; on throw we fall through to the start-pin.
        let ok = false;
        try { a.finish(); ok = true; } catch {}
        if (ok) {
          finished++;
          // finish() should leave playState 'finished'. Verified, not assumed, so the
          // runningAnimations telemetry below can still be read as "nothing is moving".
          try { if (a.playState === 'running') a.pause(); } catch {}
          continue;
        }
      }
      try { a.currentTime = 0; a.pause(); pinnedToStart++; } catch {}
    }
    // `total` keeps the old single `waapi` number comparable across capture runs.
    return { total: pinnedToStart + finished, pinnedToStart, finished, pausedSeen, byPriorState };
  }, pinPaused);

  // 6. PIN the continuous movers to transform identity. The rule MUST come from an author
  //    stylesheet, not el.style: a ticker's rAF loop rewrites el.style.transform every
  //    frame and that write replaces an inline !important declaration outright, whereas
  //    an author-stylesheet !important rule outranks a normal inline style. Applied
  //    identically on live and local, so both render the SAME synthetic phase of an
  //    animation that never rests on either side.
  await ev(page, () => {
    const css = '[data-settle-pin]{transform:none !important;animation-play-state:paused !important;}';
    if (window.__injectStyleAll) window.__injectStyleAll('__settle_pin_style', css);
    else if (!document.getElementById('__settle_pin_style')) { const st = document.createElement('style'); st.id = '__settle_pin_style'; st.textContent = css; document.head.appendChild(st); }
  });

  // 6c. v6 (pass-003, MEASURED root cause of the local run-to-run variance): CSS-ANIMATION RESTART GUARD.
  //     Chromium's fullPage capture (Page.captureScreenshot captureBeyondViewport) transiently re-evaluates
  //     the viewport media queries: at desktop the `(min-width:1200px)` query goes false and
  //     `(max-width:809.98px)` true, then both flip back (instrumented via un-wrapped matchMedia onchange,
  //     verification/pass-003/a1/*.json). The breakpoint subtree the page is photographed at is display:none
  //     for that instant, which CANCELS every CSS animation inside it; on restore every CSS animation
  //     RESTARTS from its first keyframe (measured: 158 animationcancel + 175 animationstart during one
  //     /llm desktop fullPage; 0 at mobile, where no query flips). The stage-5 pin (finish()/pause) lives on
  //     the cancelled Animation objects, so it is lost: finite entrances (opacity:0 base + fill:both, e.g.
  //     staggered CMS-slider card appears) replay and are photographed mid-fade depending on how long the
  //     capture takes, and paused loops come back `running`.
  //     The guard moves the pin from the Animation object into the CASCADE, which survives a restart: every
  //     element whose computed animation-name is not `none` is tagged; finite-only elements get a huge
  //     negative animation-delay (a restarted animation is born in its after-phase = the same end state
  //     finish() produced), elements with any infinite animation get animation-play-state:paused (a restarted
  //     loop is born paused at t=0 = the stage-5 start pin; the element's own delays are left untouched).
  //     Pseudo-element animations cannot be tagged and are COUNTED.
  const cssGuard = cssRestartGuard ? await ev(page, () => {
    let end = 0, start = 0, mixed = 0, pseudo = 0;
    for (const el of (window.__deepAll ? window.__deepAll() : document.querySelectorAll('*'))) {
      const cs = getComputedStyle(el);
      if (cs.animationName && cs.animationName !== 'none') {
        const counts = cs.animationIterationCount.split(',').map(s => s.trim());
        const inf = counts.some(c => c === 'infinite'), fin = counts.some(c => c !== 'infinite');
        if (inf && fin) mixed++;
        if (inf) { el.setAttribute('data-settle-css', 'start'); start++; } else { el.setAttribute('data-settle-css', 'end'); end++; }
      }
      for (const ps of ['::before', '::after']) { const p = getComputedStyle(el, ps); if (p.animationName && p.animationName !== 'none') pseudo++; }
    }
    const css = '[data-settle-css="end"]{animation-delay:-100000s !important;animation-play-state:paused !important}\n[data-settle-css="start"]{animation-play-state:paused !important}';
    const roots = window.__injectStyleAll ? window.__injectStyleAll('__settle_css_guard', css) : (() => { let st = document.getElementById('__settle_css_guard'); if (!st) { st = document.createElement('style'); st.id = '__settle_css_guard'; document.head.appendChild(st); } st.textContent = css; return 1; })();
    return { end, start, mixed, pseudo, injected_into_roots: roots };
  }) : null;

  const stylePinResult = await ev(page, (pins) => {
    const out = [];
    const css = pins.map(p => `${p.selector}{${p.css}}`).join('\n');
    if (window.__injectStyleAll) window.__injectStyleAll('__settle_style_pins', css);
    for (const p of pins) out.push({ label: p.label, selector: p.selector, matched: (window.__deepAll ? window.__deepAll(p.selector) : [...document.querySelectorAll(p.selector)]).length });
    return out;
  }, stylePins);

  let lazyWait = { skipped: true };
  if (process.env.SETTLE_NO_LAZY_WAIT !== '1') {
    const t0 = Date.now();
    const before = await ev(page, () => { let n = 0; for (const i of (window.__deepAll ? window.__deepAll('img[loading="lazy"]') : document.querySelectorAll('img[loading="lazy"]'))) { const r = i.getBoundingClientRect(); if (!i.complete && r.width > 0 && r.height > 0) { i.setAttribute('data-settle-eager', '1'); i.loading = 'eager'; n++; } } return n; });
    let left = before;
    while (left > 0 && Date.now() - t0 < 20000) { await page.waitForTimeout(250); left = await ev(page, () => (window.__deepAll ? window.__deepAll('img[data-settle-eager]') : [...document.querySelectorAll('img[data-settle-eager]')]).filter((i) => !i.complete).length); }
    await ev(page, () => { for (const i of (window.__deepAll ? window.__deepAll('img[data-settle-eager]') : document.querySelectorAll('img[data-settle-eager]'))) { i.setAttribute('loading', 'lazy'); i.removeAttribute('data-settle-eager'); } });
    lazyWait = { forced_eager: before, still_incomplete: left, ms: Date.now() - t0 };
  }

  // Photograph-time freeze: no re-render may happen while the capture is running
  // (see the resize-suppression note in FREEZE_CLOCK_INIT). Every capture script calls
  // settle() immediately before screenshotting, so this is the right place to arm it.
  await ev(page, () => { if (window.__suppressResize) window.__suppressResize(); });

  await page.waitForTimeout(postPin);

  const state = await ev(page, ({ pins }) => ({
    // v5.1: inner scroll offsets are STATE the DOM serialisation cannot carry (a lift loses them);
    // recorded on both sides so a pair that differs only by an inner scroll position is diagnosable.
    shadowRoots: window.__allRoots ? window.__allRoots().length - 1 : null,
    datePin: window.__datePin || null, dateNowAtSettle: Date.now(), newDateAtSettle: new Date().toISOString(),
    innerScrolled: (window.__deepAll ? window.__deepAll() : [...document.querySelectorAll('*')]).filter(e => e !== document.documentElement && e !== document.body && (e.scrollLeft !== 0 || e.scrollTop !== 0)).slice(0, 20).map(e => ({ tag: e.tagName, name: e.getAttribute('data-framer-name'), cls: (e.className || '').toString().slice(0, 60), scrollLeft: Math.round(e.scrollLeft), scrollTop: Math.round(e.scrollTop), y: Math.round(e.getBoundingClientRect().top + scrollY) })),
    scrollHeight: document.documentElement.scrollHeight, scrollRootHeight: window.__scrollH ? window.__scrollH() : null, scrollRoot: window.__scrollRoot ? (window.__scrollRoot() === (document.scrollingElement || document.documentElement) ? 'document' : window.__scrollRoot().tagName) : null,
    runningAnimations: (window.__allAnimations ? window.__allAnimations() : document.getAnimations()).filter(a => a.playState === 'running').length,
    runningAnimations_documentOnly: document.getAnimations().filter(a => a.playState === 'running').length,
    lowOpacityElements: (window.__deepAll ? window.__deepAll() : [...document.querySelectorAll('*')]).filter(e => parseFloat(getComputedStyle(e).opacity) < 0.05).length,
    lazyPendingRendered: (window.__deepAll ? window.__deepAll('img[loading="lazy"]') : [...document.querySelectorAll('img[loading="lazy"]')]).filter(i => { const r = i.getBoundingClientRect(); return !i.complete && r.width > 0 && r.height > 0; }).length,
    lazyPending: (window.__deepAll ? window.__deepAll('img[loading="lazy"]') : [...document.querySelectorAll('img[loading="lazy"]')]).filter(i => !i.complete).length,
    playingVideos: (window.__deepAll ? window.__deepAll('video') : [...document.querySelectorAll('video')]).filter(v => !v.paused).length,
    resizeSuppressed: typeof window.__suppressResize === 'function',
    innerWidth: window.innerWidth,
    pinnedNow: (window.__deepAll ? window.__deepAll('[data-settle-pin]') : [...document.querySelectorAll('[data-settle-pin]')]).length,
    unfreezable: {
      animated_images_visible: (window.__deepAll ? window.__deepAll('img') : [...document.querySelectorAll('img')]).filter(i => /\.(gif|apng)(\?|$)/i.test(i.currentSrc || i.src) && i.getBoundingClientRect().width > 0).map(i => (i.currentSrc || i.src).slice(0, 160)),
      canvases: (window.__deepAll ? window.__deepAll('canvas') : [...document.querySelectorAll('canvas')]).map(c => { const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); return { ctx: c.__ctxTypes || [], w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top + scrollY), opacity: cs.opacity, display: cs.display }; }),
      iframes: (window.__deepAll ? window.__deepAll('iframe') : [...document.querySelectorAll('iframe')]).map(f => { const r = f.getBoundingClientRect(); const cs = getComputedStyle(f); return { src: (f.getAttribute('src') || '').slice(0, 100), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top + scrollY), display: cs.display, visibility: cs.visibility }; }),
    },
    // post-freeze re-read: proves the aligned variant did not flip during the pin window
    variantsNow: pins.map(p => { let el = [...document.querySelectorAll(p.selector)].find((e) => e.getClientRects().length) || document.querySelector(p.selector); for (let k = 0; el && k < (p.ascend || 0) && el.parentElement; k++) el = el.parentElement;
      return { label: p.label, kind: p.kind || 'text', text: (el?.innerText || '').slice(0, 60), transform: el ? getComputedStyle(el).transform : null, opacity: el ? getComputedStyle(el).opacity : null }; }),
  }), { pins: variantPins });

  // The aligned variant must still be showing AFTER the pin window, or the pair is not
  // variant-matched and the capture is invalid (R11-3). Reported, never assumed.
  for (const lp of late) lp.now = await ev(page, ({ sel, nth, attr }) => { const el = document.querySelectorAll(sel)[nth || 0]; return el ? el.getAttribute(attr) : null; }, { sel: lp.selector, nth: lp.nth, attr: lp.attr });
  const lateHeld = late.every((lp) => lp.aligned && lp.now === lp.value);
  const variantsHeld = lateHeld && variantPins.every((vp, i) => vp.kind === 'centered' || vp.kind === 'shown'
    ? ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(state.variantsNow[i]?.transform) && (vp.kind !== 'shown' || state.variantsNow[i]?.opacity === '1')
    : (state.variantsNow[i]?.text || '').includes(vp.canonical));

  return {
    variantsHeld, ...state,
    pinned: {
      videos, video_detail: videoDetail,
      waapi: waapi.total,
      // Which CLASS fired is the evidence, so the two are never folded into one number:
      // a non-zero animationsFinished means entrance animations were caught mid-flight
      // (this capture raced the entrance window), a non-zero animationsPinnedToStart
      // means ambient motion was held at its canonical phase.
      animationsPinnedToStart: waapi.pinnedToStart,
      animationsFinished: waapi.finished, animationsPausedBeforePin: waapi.pausedSeen, pinnedByPriorState: waapi.byPriorState,
      movers: detected.found, transients: detected.transients,
    },
    lazy_wait: lazyWait, variants, latePins: late, stylePins: stylePinResult, frame_freeze: frameFreeze, scroll_phase_pin: scrollPhase, random_pin: await ev(page, () => window.__randomPin || null), settle_version: (process.env.SETTLE_NO_TICKER_ITEMS === '1' ? '069-v1-CANFAIL(ticker items NOT pinned)' : '069-v3(+tickerItemPin+lazyWait)') + '(=068-v1=067-v3: randomPin+frameFreeze+scrollPhasePin;scrollRoot;066-v1+shadow+instantScroll+datePin;065-v6' + (pinPaused ? '+pinPaused' : '') + (canvasPass ? '+canvasPass' : '') + ')', css_restart_guard: cssGuard, canvas_redraw: canvasRedraw, reveal_wait: revealWait,
  };
}


export async function warmVideoDecoder(browser, newGuardedContext, url) {
  const ctx = await newGuardedContext(browser, { label: 'video-decoder-warmup', viewport: { width: 400, height: 400 } });
  const p = await ctx.newPage();
  const rec = await p.evaluate(async (u) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = u; v.style.width = '320px'; document.body.appendChild(v);
    const t0 = performance.now();
    const presented = await new Promise((res) => { v.requestVideoFrameCallback(() => res(true)); v.play().catch(() => res(false)); setTimeout(() => res(false), 15000); });
    await new Promise((r) => setTimeout(r, 300));
    return { presented, readyState: v.readyState, ms: Math.round(performance.now() - t0) };
  }, url);
  await ctx.close();
  return rec;
}
