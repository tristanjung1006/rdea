#!/usr/bin/env node
// rdea M4.4 — state-harvest lane (lane proposal P2, approved): one earlier target's state-lib + state-discover +
// state-harvest + state-linkhover + state-parity, made target-agnostic, as ONE lane with two modes.
//
// What is measured (unchanged from the base):
//   discover   every non-link pointer control (computed cursor:pointer whose parent is not, plus <button>/role=button;
//              anything inside an <a> is excluded: links are never clicked) in document order: real-mouse hover, then
//              click; per event the mutation set, its lowest common ancestor (structural child-index path from the
//              root), overlay change, scroll lock. Sequential, no reload.
//   harvest    regions = the click/hover mutation LCAs of the REFERENCE's discovery (nested ones collapse to the outer;
//              "portal" region when an overlay is configured and a click fills it). Per region the logical state graph
//              is closed with no reload where possible: at state L, per control: hover (if it changes the region) and
//              click -> L'. State identity = in-page signature (tag + sorted attributes without style + text). Return
//              to L walks known click edges; otherwise reload + replay. One screenshot per state and per hover state.
//              State ids = discovery order, so the reference and the clone graphs compare as TABLES.
//   linkhover  every visible link is hovered (never pressed); a link whose hover MUTATES the DOM becomes a one-state
//              region with a hover entry (CSS :hover needs none: it is in the shipped CSSOM — see the base's note).
//   parity     (offline) region/state/edge/hover tables compared, every reference edge the clone lacks is listed;
//              pairscore per state screenshot (size must match, >= 99).
//
// Changes from the base, nothing else:
//   - roots come from config `state_roots` (the base hardcoded one build's wrapper classes and #main / #overlay):
//       { "live": "<css>", "local": "<css>", "overlay_live"?: "<css>", "overlay_local"?: "<css>",
//         "ignore_attr_prefixes"?: ["data-x-"] }
//     root = the first match whose computed display is not none. No overlay selector -> no portal region.
//     ignore_attr_prefixes replaces the base's hardcoded prefix (its clone's own bookkeeping attributes) in the state
//     signature; default none. The base's descriptor also printed one framework's name attribute: dropped.
//   - route from --route (default "/", the base measured "/" only); breakpoint from config (--bp).
//   - one lane, one process per side: discover, harvest, linkhover each on their own fresh page load (the base: three
//     processes). Lane launcher + newGuardedContext/newLocalContext; every load through nav() (HTTP 4xx/5xx -> exit 6
//     and HTTP-FAIL.state-harvest.json in the side folder). Popups are closed unread (as the base).
//   - output <target>/source/state-space/<side>/<bp>/{discover,harvest,linkhover}/ (the base's folders, one level
//     regrouped by side); the side folder is wiped before a run writes. Parity -> verification/state-space/
//     state-parity-<bp>.json (the base: verification/<loop>/state-parity.json).
//   - the local harvest records which reference discovery its regions came from; parity refuses (exit 2) when the
//     clone harvest was walked over a different (older) reference discovery or another route.
//   - SAFETY (generic sites): form submit controls (<button> in a <form> with type submit, input[type=submit|image])
//     are not candidates, like links. A click that navigates the page is recorded as edge "nav" and the page is
//     reloaded (counts against --max-loads). The base's site had neither.
//   - CAPS (BFS with timers/autoplay): per region --max-states (default 40, as the base), --max-loads (default 3, as
//     the base; the base threw and ended the whole run, here the region stops with capped:"loads"), and a wall-clock
//     --region-max-s (default 180, new). A capped region on either side is a parity gap (incomplete graph).
//   - a region state with a zero-area root gets no screenshot (shot.file null, empty:true); the base passed the zero
//     clip to page.screenshot, which throws. Parity then compares emptiness (one side empty = gap), not pixels.
//   - (M4.5, approved) STABILITY PRE-CHECK: before a region is explored it is read twice --stability-ms (1500) apart
//     with no input; if its logical signature changed, the region is "unstable": a visible line, counted in the
//     summary, not explored. Parity: unstable on both sides = NOT_MEASURED item; on one side only = gap. Blind spot:
//     a timer whose cycle period divides the gap reads identical twice.
//   - (M4.5, approved) REGION = nearest common ancestor of the trigger and the changed nodes (the base: the changed
//     nodes' LCA alone), bounded by the state root; a region that would be the whole state root is listed
//     (whole_root) and not walked, as the base dropped an LCA equal to the root. Hover regions likewise.
//   - (M4.6, approved) NON-GET TAINT: every request whose method is not GET/HEAD that the page attempts is recorded
//     (method, url path, side), whether the reference guard aborts it or the local server answers it (local POST stays
//     allowed). From the first such request on, the PAGE LOAD is tainted: every state first recorded, every click edge
//     and every hover entry taken on that load is marked after_non_get. Parity excludes them from PASS/GAP (no pair
//     score, no edge comparison) and lists them as NOT_MEASURED with the requests that caused it; the state-count
//     comparison then counts untainted states only. Scope = one page load (a reload starts clean; discovery runs on
//     its own load). Blind spot: a server-side effect that survives a reload (the clone's server stored the POST) is
//     not tracked; sendBeacon is a shim on the reference (records, sends nothing) so it fires no request there.
//   - VERDICT (rdea addition): GAP when there is a gap or a failing state pair; else NOT_MEASURED when a region was
//     unstable on both sides or anything was excluded as after_non_get; else PASS.
//
// usage: rdea state-harvest --side live|local [--route /] [--bp <name>] [--max-states 40] [--max-loads 3] [--region-max-s 180] [--stability-ms 1500]
//        rdea state-harvest --parity [--route /] [--bp <name>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser, T, ROOT } from './common.mjs';
import { guardStats } from '../guard.mjs';
import { scorePair } from '../pairscore.mjs';

const { opt, has } = args();
const BP = breakpoint(opt('bp'));
const ROUTE = opt('route', '/');
if (!ROUTE.startsWith('/')) die('--route 는 / 로 시작해야 합니다');
const BASE = path.join(ROOT, 'source/state-space');
const sideDir = (side) => path.join(BASE, side, BP.name);
const MARK = 'HTTP-FAIL.state-harvest.json';
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const within = (p, root) => p === root || root === '' || p.startsWith(root + '.');
// M4.5: nearest common ancestor of two structural paths (both relative to the state root; '' = the state root itself)
const commonPath = (a, b) => { const x = a === '' ? [] : a.split('.'), y = b === '' ? [] : b.split('.'); const o = []; for (let i = 0; i < Math.min(x.length, y.length) && x[i] === y[i]; i++) o.push(x[i]); return o.join('.'); };
const relTo = (f) => path.relative(ROOT, f);

// ---- in-page helpers (the base's state-lib; roots from config) ------------------------------------------------------
function inPageLib(CFG) {
  const S = (window.__ss = {});
  S.root = () => [...document.querySelectorAll(CFG.root)].find((e) => getComputedStyle(e).display !== 'none') || null;
  S.overlay = () => { if (!CFG.overlay) return null; const r = S.root(); return (r && r.querySelector(CFG.overlay)) || document.querySelector(CFG.overlay); };
  S.pathOf = (el, root = S.root()) => { const p = []; let n = el; while (n && n !== root) { const par = n.parentElement; if (!par) return null; p.unshift([...par.children].indexOf(n)); n = par; } return n === root ? p.join('.') : null; };
  S.at = (path, root = S.root()) => { let n = root; if (path === '') return n; for (const i of path.split('.')) { n = n && n.children[+i]; } return n || null; };
  S.desc = (el) => !el ? null : el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).split(/\s+/).filter(Boolean).slice(0, 3).join('.');
  S.visible = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0 && r.width > 0 && r.height > 0; };
  S.boxOf = (path) => { const el = S.at(path); if (!el || !S.visible(el)) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, docY: Math.round(r.y + scrollY) }; };
  // rdea SAFETY: a form submit control is a link-like action (it sends the form): never a candidate
  S.isSubmit = (el) => (el.tagName === 'BUTTON' && !!el.form && (el.getAttribute('type') || 'submit').toLowerCase() === 'submit') || (el.tagName === 'INPUT' && /^(submit|image)$/i.test(el.type));
  S.candidates = () => {
    const root = S.root(); const out = [];
    for (const el of root.querySelectorAll('*')) {
      if (el.closest('a')) continue;
      if (S.isSubmit(el) || (el.closest('button') && S.isSubmit(el.closest('button')))) continue;
      const cs = getComputedStyle(el);
      const isBtn = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
      const ptr = cs.cursor === 'pointer' && getComputedStyle(el.parentElement).cursor !== 'pointer';
      if (!isBtn && !ptr) continue;
      if (!S.visible(el)) continue;
      if (isBtn && el.parentElement.closest('button,[role=button]')) continue;
      const r = el.getBoundingClientRect();
      out.push({ path: S.pathOf(el), tag: el.tagName.toLowerCase(), desc: S.desc(el), text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80), w: Math.round(r.width), h: Math.round(r.height), docY: Math.round(r.y + scrollY) });
    }
    // a pointer element that CONTAINS a listed button is the same control; keep the outer one only
    return out.filter((c) => !out.some((o) => o !== c && c.path.startsWith(o.path + '.')));
  };
  let recs = [], mo = null, last = 0;
  S.watch = () => { recs = []; last = performance.now(); if (mo) mo.disconnect(); mo = new MutationObserver((ms) => { last = performance.now(); for (const m of ms) recs.push(m); }); mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); };
  S.quiet = (ms, max) => new Promise((res) => { const t0 = performance.now(); const tick = () => { const now = performance.now(); if (now - last >= ms || now - t0 >= max) res(now - t0); else setTimeout(tick, 50); }; setTimeout(tick, 50); });
  S.report = () => {
    if (mo) { for (const m of mo.takeRecords()) recs.push(m); }
    const root = S.root(); const ov = S.overlay();
    const targets = new Set(); let inRoot = 0, inOverlay = 0, elsewhere = 0; const kinds = {};
    for (const m of recs) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (!t) continue;
      kinds[m.type + (m.attributeName ? ':' + m.attributeName : '')] = (kinds[m.type + (m.attributeName ? ':' + m.attributeName : '')] || 0) + 1;
      if (ov && ov.contains(t)) inOverlay++; else if (root.contains(t)) { inRoot++; targets.add(t); } else elsewhere++;
    }
    let lca = null;
    for (const t of targets) { if (!t.isConnected) continue; if (!lca) { lca = t; continue; } while (lca && !lca.contains(t)) lca = lca.parentElement; }
    const b = getComputedStyle(document.body), h = getComputedStyle(document.documentElement);
    return { n: recs.length, in_root: inRoot, in_overlay: inOverlay, elsewhere, kinds, lca_path: lca ? S.pathOf(lca) : null, lca_desc: S.desc(lca), lca_html_bytes: lca ? lca.outerHTML.length : 0,
      overlay_children: ov ? ov.children.length : 0, scroll_locked: b.overflow === 'hidden' || h.overflow === 'hidden', scrollY: Math.round(scrollY), url: location.href };
  };
  // LOGICAL signature of a subtree: tag + attributes SORTED by name (style excluded; configured prefixes excluded) + text
  const IGN = CFG.ignore || [];
  S.sig = (el, inner) => { const out = []; const walk = (n, top) => { if (n.nodeType === 3) { const t = n.nodeValue.trim(); if (t) out.push('#' + t); return; } if (n.nodeType !== 1) return; if (!(top && inner)) out.push('<' + n.tagName + [...n.attributes].filter((a) => a.name !== 'style' && !IGN.some((p) => a.name.startsWith(p))).map((a) => ' ' + a.name + '=' + a.value).sort().join('') + '>'); for (const c of n.childNodes) walk(c, false); if (!(top && inner)) out.push('</>'); }; walk(el, true); return out.join(''); };
  S.html = (path) => { const el = S.at(path); return el ? el.outerHTML : null; };
}

function rootsCfg(side) {
  const sr = T.cfg.state_roots;
  if (!sr || typeof sr !== 'object' || typeof sr.live !== 'string' || typeof sr.local !== 'string' || !sr.live || !sr.local)
    die('설정에 state_roots 가 없습니다. 예: "state_roots": { "live": "main", "local": "main" } (원본·클론 각각 상태를 찾을 페이지 루트의 CSS 선택자; 선택: overlay_live, overlay_local, ignore_attr_prefixes)');
  const ign = sr.ignore_attr_prefixes || [];
  if (!Array.isArray(ign) || ign.some((x) => typeof x !== 'string' || !x)) die('state_roots.ignore_attr_prefixes 는 문자열 배열이어야 합니다');
  return { root: sr[side], overlay: sr['overlay_' + side] || null, ignore: ign };
}

// ======================================================================================================================
async function runSide() {
  const SIDE = opt('side'); if (SIDE !== 'live' && SIDE !== 'local') die('--side live|local 이 필요합니다 (비교는 --parity)');
  const LIB = rootsCfg(SIDE);
  const vp = viewportOf(BP);
  const MAX_STATES = +opt('max-states', 40), MAX_LOADS = +opt('max-loads', 3), REGION_MS = 1000 * +opt('region-max-s', 180), STABLE_MS = +opt('stability-ms', 1500);
  if (!(MAX_STATES > 0 && MAX_LOADS > 0 && REGION_MS > 0 && STABLE_MS > 0)) die('--max-states / --max-loads / --region-max-s / --stability-ms 는 양수');
  // the clone is walked over the REFERENCE's regions: its discovery must exist (and be usable) first
  let liveDisc = null;
  if (SIDE === 'local') {
    const f = path.join(sideDir('live'), 'discover/discover.json');
    if (fs.existsSync(path.join(sideDir('live'), MARK))) die(`원본 쪽 기록이 HTTP 4xx/5xx 표시와 함께 있습니다 (${path.join(sideDir('live'), MARK)}). 먼저 --side live 를 다시 실행하세요.`, 6);
    if (!fs.existsSync(f)) die(`원본 발견 기록이 없습니다: ${f}. 먼저 rdea state-harvest --side live${ROUTE !== '/' ? ' --route ' + ROUTE : ''}`);
    liveDisc = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (liveDisc.route !== ROUTE) die(`원본 발견 기록의 경로(${liveDisc.route})와 이번 경로(${ROUTE})가 다릅니다. 같은 --route 로 --side live 를 먼저 실행하세요.`);
  }
  const SD = sideDir(SIDE);
  fs.rmSync(SD, { recursive: true, force: true }); // wipe-before-write: this side's older discovery/harvest/linkhover
  outDir(SD);
  const URL_ = join(baseOf(SIDE), ROUTE);
  const b = await launchBrowser();
  const written = [];

  async function openPage(label, settleMs = 800) {
    const ctx = await openContext(b, SIDE, { label: `state-harvest:${label}:${BP.name}`, viewport: vp });
    const page = await ctx.newPage();
    ctx.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });   // any popup is closed unread
    // M4.6: every non-GET this load attempts (aborted by the guard on the reference, answered on the clone)
    const net = [];
    ctx.on('request', (r) => { const m = r.method(); if (m !== 'GET' && m !== 'HEAD') { let pth; try { pth = new URL(r.url()).pathname; } catch { pth = r.url().slice(0, 120); } net.push({ method: m, path: pth, side: SIDE }); } });
    await nav(page, URL_, { waitUntil: 'load', timeout: 60000, purpose: 'state-harvest' });
    await page.waitForTimeout(2500);
    // trigger lazy content once, return to top
    await page.evaluate(async () => { const H = document.documentElement.scrollHeight; for (let y = 0; y < H; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); });
    await page.waitForTimeout(settleMs);
    await page.evaluate(inPageLib, LIB);
    if (!(await page.evaluate(() => !!window.__ss.root()))) die(`state_roots.${SIDE} "${LIB.root}" 에 맞는 (표시된) 요소가 ${URL_} 에 없습니다.`);
    return { ctx, page, net };
  }

  // ---- discover (the base's state-discover) ---------------------------------------------------------------------------
  let disc;
  {
    const OUT = path.join(SD, 'discover'); fs.mkdirSync(OUT, { recursive: true });
    const { ctx, page, net } = await openPage('discover');
    const cands = await page.evaluate(() => window.__ss.candidates());
    const rows = [];
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const row = { i, ...c, events: {} };
      const box = await page.evaluate((p) => window.__ss.boxOf(p), c.path);
      if (!box) { row.skipped = 'path no longer resolves (replaced by an earlier click)'; rows.push(row); continue; }
      await page.evaluate((y) => scrollTo(0, Math.max(0, y - innerHeight / 2)), box.docY);
      await page.waitForTimeout(250);
      const bb = await page.evaluate((p) => window.__ss.boxOf(p), c.path);
      if (!bb) { row.skipped = 'not visible after scrolling'; rows.push(row); continue; }
      const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
      await page.mouse.move(2, 2); await page.waitForTimeout(150);
      await page.evaluate(() => window.__ss.watch());
      await page.mouse.move(cx, cy, { steps: 4 }); await page.waitForTimeout(700);
      row.events.hover = await page.evaluate(() => window.__ss.report());
      await page.screenshot({ path: path.join(OUT, `${String(i).padStart(2, '0')}-hover.png`) });
      const urlBefore = page.url();
      await page.evaluate(() => window.__ss.watch());
      await page.mouse.down(); await page.mouse.up();
      await page.evaluate(() => window.__ss.quiet(500, 4000)).catch(() => {});
      if (page.url() !== urlBefore) { // rdea SAFETY: the click navigated; record it and come back
        row.navigated_to = page.url(); rows.push(row);
        console.log(`${String(i).padStart(2)} ${c.tag} "${c.text.slice(0, 28)}" NAVIGATED -> ${row.navigated_to}`);
        await nav(page, URL_, { waitUntil: 'load', timeout: 60000, purpose: 'state-harvest' }); await page.waitForTimeout(1500); await page.evaluate(inPageLib, LIB);
        continue;
      }
      row.events.click = await page.evaluate(() => window.__ss.report());
      if (net.length) row.non_get_so_far = net.length;
      await page.screenshot({ path: path.join(OUT, `${String(i).padStart(2, '0')}-click.png`) });
      await page.evaluate(() => window.__ss.watch());
      await page.mouse.move(2, 2, { steps: 3 }); await page.waitForTimeout(500);
      row.events.leave = await page.evaluate(() => window.__ss.report());
      // Escape closes any overlay so later candidates stay reachable; its effect is recorded too
      if (row.events.click.overlay_children > 0 || row.events.click.scroll_locked) {
        await page.evaluate(() => window.__ss.watch());
        await page.keyboard.press('Escape'); await page.evaluate(() => window.__ss.quiet(400, 3000));
        row.events.escape = await page.evaluate(() => window.__ss.report());
        await page.screenshot({ path: path.join(OUT, `${String(i).padStart(2, '0')}-escape.png`) });
      }
      rows.push(row);
      console.log(`${String(i).padStart(2)} ${c.tag} "${c.text.slice(0, 28)}" y=${c.docY} hover=${row.events.hover.n} click=${row.events.click.n} lca=${row.events.click.lca_desc || '-'} overlay=${row.events.click.overlay_children} lock=${row.events.click.scroll_locked}`);
    }
    disc = { side: SIDE, bp: BP.name, route: ROUTE, at: new Date().toISOString(), roots: LIB, candidates: cands.length, rows, guard: SIDE === 'live' ? guardStats() : null };
    const F = path.join(OUT, 'discover.json'); fs.writeFileSync(F, JSON.stringify(disc, null, 1)); written.push(F);
    console.log(`discover: candidates=${cands.length} → ${F}`);
    await ctx.close();
  }

  // ---- harvest (the base's state-harvest) -----------------------------------------------------------------------------
  {
    const src = SIDE === 'live' ? disc : liveDisc;   // regions are ALWAYS derived from the reference's discovery
    const OUT = path.join(SD, 'harvest'); fs.mkdirSync(OUT, { recursive: true });
    const regions = []; const wholeRoot = [];
    {
      const inlineRoots = new Set(); const portalTriggers = []; const hoverRoots = [];
      for (const r of src.rows) {
        const c = r.events?.click; if (!c) continue;
        if (c.overlay_children > 0) portalTriggers.push(r.path);
        else if (c.n > 0 && c.lca_path !== null) {
          // M4.5 (approved): region = nearest common ancestor of the TRIGGER and the changed nodes, bounded by the state
          // root (the base used the changed nodes' LCA alone, so a button that changes only a sibling got a region
          // that does not contain it: 0 edges). A region that would be the whole state root is not walked (as the
          // base, which dropped lca '') but is listed in whole_root.
          const root = commonPath(c.lca_path, r.path);
          if (root !== '') inlineRoots.add(root); else wholeRoot.push({ control: r.path, text: r.text, lca: c.lca_path });
        }
        const h = r.events.hover;
        // a hover counts only if it mutated the control itself or something around it (scroll-triggered noise elsewhere is ignored)
        if (h.n > 0 && h.lca_path !== null && (within(h.lca_path, r.path) || within(r.path, h.lca_path))) hoverRoots.push(commonPath(h.lca_path, r.path));
      }
      for (const h of hoverRoots) if (![...inlineRoots].some((x) => within(h, x))) inlineRoots.add(h);
      const roots = [...inlineRoots].filter((x) => ![...inlineRoots].some((y) => y !== x && within(x, y)));
      for (const root of roots.sort((a, b2) => a.localeCompare(b2, 'en', { numeric: true }))) regions.push({ kind: 'inline', root, hover: hoverRoots.some((h) => within(h, root)) });
      if (portalTriggers.length && LIB.overlay) regions.push({ kind: 'portal', triggers: portalTriggers, hover: false });
    }
    let ctx = null, page = null, loads = 0, net = [];
    let baseCss = null;
    const allRules = () => page.evaluate(() => { const out = []; for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) out.push(r.cssText); } return out; });
    async function open() {
      if (ctx) await ctx.close();
      ({ ctx, page, net } = await openPage('harvest'));
      loads++;
      if (!baseCss) baseCss = new Set(await allRules());
      await page.mouse.move(2, 2);
    }
    await open();
    const PARK = async () => { await page.mouse.move(2, 2, { steps: 2 }); };
    const quiet = () => page.evaluate(async () => { window.__ss.watch(); return window.__ss.quiet(400, 4000); });
    const taint = () => (net.length ? net.slice(0, 5).map((x) => ({ ...x })) : null);   // M4.6: this load attempted a non-GET
    class Cap extends Error { constructor(r) { super('cap ' + r); this.reason = r; } }

    async function walk(region, ri) {
      const dir = path.join(OUT, `region-${ri}`); fs.mkdirSync(dir, { recursive: true });
      const portal = region.kind === 'portal';
      const deadline = Date.now() + REGION_MS;
      const rootPath = portal ? await page.evaluate(() => window.__ss.pathOf(window.__ss.overlay())) : region.root;
      const read = () => page.evaluate(({ rootPath, portal }) => {
        const S = window.__ss; const el = S.at(rootPath); if (!el) return null;
        const lock = getComputedStyle(document.body).overflow === 'hidden' || getComputedStyle(document.documentElement).overflow === 'hidden';
        return { html: portal ? el.innerHTML : el.outerHTML, sig: S.sig(el, portal), lock };
      }, { rootPath, portal });
      const key = (s) => sha(s.sig + '|' + (portal ? s.lock : ''));
      const rawKey = (s) => sha(s.html);
      const controls = () => page.evaluate(({ rootPath, portal, triggers }) => {
        const S = window.__ss; const all = S.candidates(); const out = [];
        const rel = (p) => (p === rootPath ? '' : p.slice(rootPath.length + 1));
        for (const c of all) {
          if (c.path === rootPath || c.path.startsWith(rootPath + '.')) out.push({ rel: rel(c.path), abs: c.path, text: c.text, where: 'root' });
          else if (portal && triggers.includes(c.path)) out.push({ rel: '@' + c.path, abs: c.path, text: c.text, where: 'trigger' });
        }
        if (portal) { const ov = S.at(rootPath); if (ov && ov.children.length) out.push({ rel: 'key:Escape', abs: null, text: 'Escape', where: 'key' }); }
        return out;
      }, { rootPath, portal, triggers: region.triggers || [] });
      const boxOf = (abs) => page.evaluate((p) => window.__ss.boxOf(p), abs);
      let lastPoint = null;
      async function pointAt(abs) {
        let bx = await boxOf(abs); if (!bx) return false;
        if (bx.y < 80 || bx.y + bx.h > vp.height - 120) {
          await page.evaluate((p) => window.__ss.at(p).scrollIntoView({ block: 'center', behavior: 'instant' }), abs); await page.waitForTimeout(250); bx = await boxOf(abs); if (!bx) return false;
        }
        const cx = Math.min(Math.max(bx.x + bx.w / 2, 1), vp.width - 2), cy = Math.min(Math.max(bx.y + Math.min(bx.h / 2, 20), 1), vp.height - 2);
        await page.mouse.move(cx, cy, { steps: 3 }); lastPoint = { cx, cy }; return true;
      }
      const hitRel = () => page.evaluate(({ x, y, rootPath }) => { const S = window.__ss; const el = document.elementFromPoint(x, y); if (!el) return null; const root = S.at(rootPath); if (root && root.contains(el)) return S.pathOf(el, root); const abs = S.pathOf(el); return abs === null ? null : '@' + abs; }, { x: lastPoint.cx, y: lastPoint.cy, rootPath });
      async function shoot(id) {
        const file = path.join(dir, `state-${String(id).padStart(2, '0')}.png`);
        if (portal) { await page.screenshot({ path: file }); return { file: relTo(file), clip: 'viewport' }; }
        await page.evaluate((p) => { const root = window.__ss.at(p); for (const el of document.querySelectorAll('body *')) { const pos = getComputedStyle(el).position; if ((pos === 'fixed' || pos === 'sticky') && !el.contains(root) && !root.contains(el)) el.setAttribute('data-ss-mask', el.style.visibility || ''), el.style.setProperty('visibility', 'hidden', 'important'); } }, rootPath);
        const r = await page.evaluate((p) => { const bb = window.__ss.at(p).getBoundingClientRect(); return { x: Math.max(0, Math.floor(bb.x)), y: Math.floor(bb.y + scrollY), width: Math.ceil(bb.width), height: Math.ceil(bb.height) }; }, rootPath);
        // rdea: a zero-area region state (e.g. an empty status span before its button is pressed) has nothing to shoot
        // (the base passed the zero clip to page.screenshot, which throws); parity compares emptiness instead
        if (!(r.width > 0 && r.height > 0)) { await page.evaluate(() => { for (const el of document.querySelectorAll('[data-ss-mask]')) { const v = el.getAttribute('data-ss-mask'); el.style.removeProperty('visibility'); if (v) el.style.visibility = v; el.removeAttribute('data-ss-mask'); } }); return { file: null, clip: r, empty: true }; }
        await page.screenshot({ path: file, fullPage: true, clip: r });
        await page.evaluate(() => { for (const el of document.querySelectorAll('[data-ss-mask]')) { const v = el.getAttribute('data-ss-mask'); el.style.removeProperty('visibility'); if (v) el.style.visibility = v; el.removeAttribute('data-ss-mask'); } });
        return { file: relTo(file), clip: r };
      }
      const states = []; const byKey = new Map(); const click = {}; const hover = {}; const tainted = { click: {}, hover: {} }; const log = []; const opensPortal = new Set(); const clickHit = {}; let lastHit = null; let capped = false;
      async function add(s, via) { if (!s) throw new Cap('root-gone'); const k = key(s); if (byKey.has(k)) return byKey.get(k); const id = states.length; byKey.set(k, id); states.push({ id, key: k, html: s.html, lock: s.lock, via, shot: null, after_non_get: taint() }); click[id] = {}; hover[id] = {}; states[id].shot = await shoot(id); fs.writeFileSync(path.join(dir, `state-${String(id).padStart(2, '0')}.html`), s.html); return id; }
      const curId = async () => { const s = await read(); return s && byKey.has(key(s)) ? byKey.get(key(s)) : -1; };
      async function doClick(c) {
        if (c.where === 'key') { await page.keyboard.press('Escape'); await quiet(); return true; }
        if (!(await pointAt(c.abs))) return false;
        const urlBefore = page.url();
        await quiet(); lastHit = await hitRel(); await page.mouse.down(); await page.mouse.up();
        if (page.url() !== urlBefore) return 'nav';
        await quiet().catch(() => {}); if (page.url() !== urlBefore) return 'nav';
        await PARK(); await quiet();
        if (!portal && (await page.evaluate(() => { const o = window.__ss.overlay(); return !!o && o.children.length > 0; }))) { opensPortal.add(c.rel); await page.keyboard.press('Escape'); await quiet(); }
        return true;
      }
      const reload = async () => { if (loads >= MAX_LOADS) throw new Cap('loads'); await open(); };
      async function goTo(target) {
        const cur = await curId(); if (cur === target) return true;
        if (cur >= 0) {   // BFS over known click edges
          const prev = new Map([[cur, null]]); const q = [cur];
          while (q.length) { const n = q.shift(); if (n === target) break; for (const [rel, to] of Object.entries(click[n] || {})) if (typeof to === 'number' && !prev.has(to)) { prev.set(to, { from: n, rel }); q.push(to); } }
          if (prev.has(target)) {
            const steps = []; for (let n = target; prev.get(n); n = prev.get(n).from) steps.unshift(prev.get(n));
            for (const st of steps) { const cs = await controls(); const c = cs.find((x) => x.rel === st.rel); if (!c || (await doClick(c)) !== true) break; }
            if ((await curId()) === target) return true;
          }
        }
        // reload + replay (budgeted: a walker that cannot find its way back must stop, not hammer the reference)
        await reload(); log.push({ reload_for_state: target });
        for (const st of states[target].via) { const cs = await controls(); const c = cs.find((x) => x.rel === st); if (!c || (await doClick(c)) !== true) return false; }
        return (await curId()) === target;
      }
      const todo = new Map();
      const enumerate = async (id) => { const cs = await controls(); states[id].controls = cs.map((c) => ({ rel: c.rel, text: c.text, where: c.where })); todo.set(id, cs.map((c) => c.rel)); };
      const nearestWithWork = (from) => { const seen = new Set([from]); const q = [from]; while (q.length) { const n = q.shift(); if ((todo.get(n) || []).length) return n; for (const to of Object.values(click[n] || {})) if (typeof to === 'number' && !seen.has(to)) { seen.add(to); q.push(to); } } return -1; };
      try {
        await page.keyboard.press('Escape'); await PARK(); await quiet();   // every region starts with the portal closed
        // M4.5 (approved) stability pre-check: read the region twice STABLE_MS apart with no input. If its logical
        // signature changed (a timer / autoplay), the BFS cannot return to a known state: the region is recorded as
        // unstable (visible line, counted, NOT_MEASURED in parity) and not explored.
        { const t0 = Date.now(); const s1 = await read(); await page.waitForTimeout(STABLE_MS); const s2 = await read();
          if (!s1 || !s2 || key(s1) !== key(s2)) {
            const info = { checked_after_ms: Date.now() - t0, gap_ms: STABLE_MS, first_sig: s1 ? key(s1) : null, second_sig: s2 ? key(s2) : null };
            console.log(`region ${ri} ${region.kind} root=${rootPath} UNSTABLE: 입력 없이 ${STABLE_MS} ms 사이에 바뀜 (${info.first_sig} -> ${info.second_sig}) — 탐색하지 않음, 비교에서 NOT_MEASURED`);
            return { index: ri, kind: region.kind, root: rootPath, hover_enabled: region.hover, triggers: region.triggers || null, capped: false, unstable: info, opens_portal: [], states: [], click: {}, click_hit: {}, hover: {}, log: [{ unstable: info }] };
          } }
        await add(await read(), []);
        await enumerate(0);
        for (let step = 0; ; step++) {
          if (step >= 2000) throw new Cap('steps');
          if (states.length > MAX_STATES) throw new Cap('states');
          if (Date.now() > deadline) throw new Cap('time');
          let cur = await curId();
          if (cur < 0) { log.push({ lost: true, at_step: step }); if (!(await goTo(0))) break; cur = 0; }
          let target = nearestWithWork(cur);
          if (target < 0) { target = [...todo.entries()].find(([, l]) => l.length)?.[0] ?? -1; if (target < 0) break; }
          if (target !== cur && !(await goTo(target))) { log.push({ unreachable_state: target }); todo.set(target, []); continue; }
          const qi = target; const rel = todo.get(qi).shift();
          const c = (await controls()).find((x) => x.rel === rel);
          if (!c) { log.push({ state: qi, control: rel, error: 'control vanished' }); continue; }
          if (region.hover && c.where === 'root') {
            if (await pointAt(c.abs)) { await quiet(); const h = await read(); const base = await (async () => { await PARK(); await quiet(); const b0 = await read(); await pointAt(c.abs); await quiet(); return b0; })(); if (h && base && rawKey(h) !== rawKey(base)) { const file = path.join(dir, `state-${String(qi).padStart(2, '0')}-hover-${c.rel.replace(/\./g, '_') || 'root'}.png`); const clip = states[qi].shot.clip; if (states[qi].shot.empty) hover[qi][c.rel] = { html: h.html, shot: null, after_non_get: taint() }; else { if (clip === 'viewport') await page.screenshot({ path: file }); else await page.screenshot({ path: file, fullPage: true, clip }); hover[qi][c.rel] = { html: h.html, shot: relTo(file), after_non_get: taint() }; } } }
          }
          const r = await doClick(c);
          if (r === 'nav') { click[qi][c.rel] = 'nav'; if (net.length) (tainted.click[qi] ||= {})[c.rel] = taint(); log.push({ state: qi, control: c.rel, navigated_to: page.url() }); await reload(); continue; }
          if (!r) { log.push({ state: qi, control: c.rel, error: 'not clickable' }); continue; }
          const before = states.length;
          const to = await add(await read(), [...states[qi].via, c.rel]);
          click[qi][c.rel] = to;
          if (net.length) { (tainted.click[qi] ||= {})[c.rel] = taint(); }
          if (c.where !== 'key' && lastHit !== null && lastHit !== c.rel && !(c.where === 'root' && (c.rel === '' || lastHit.startsWith(c.rel + '.'))) && !(c.where === 'trigger' && (lastHit === '@' + c.abs || lastHit.startsWith('@' + c.abs + '.'))) && !(lastHit.startsWith('@') && !portal)) { (clickHit[qi] ||= {})[lastHit] = to; }
          if (states.length > before) await enumerate(to);
        }
        await goTo(0);
      } catch (e) {
        if (!(e instanceof Cap)) throw e;
        capped = e.reason; log.push({ capped: e.reason, states: states.length, elapsed_s: +((REGION_MS - (deadline - Date.now())) / 1000).toFixed(1), loads });
        if (e.reason !== 'loads') { try { if (loads < MAX_LOADS) await open(); } catch {} }
      }
      const n_edges = Object.values(click).reduce((a, m) => a + Object.keys(m).length, 0);
      const n_change = Object.entries(click).reduce((a, [f, m]) => a + Object.values(m).filter((t) => t !== +f).length, 0);
      const n_hover = Object.values(hover).reduce((a, m) => a + Object.keys(m).length, 0);
      const t_states = states.filter((x) => x.after_non_get).length, t_edges = Object.values(tainted.click).reduce((a, m) => a + Object.keys(m).length, 0);
      console.log(`region ${ri} ${region.kind} root=${rootPath} states=${states.length} click_edges=${n_edges} (state-changing ${n_change}) hover_states=${n_hover} capped=${capped}`);
      if (t_states || t_edges) { const first = states.find((x) => x.after_non_get)?.after_non_get || Object.values(Object.values(tainted.click)[0] || {})[0]; console.log(`region ${ri} AFTER-NON-GET: ${first.map((x) => `${x.method} ${x.path} (${x.side})`).join(', ')} -> states ${t_states}, click edges ${t_edges} 이후 기록, 비교에서 NOT_MEASURED`); }
      return { index: ri, kind: region.kind, root: rootPath, hover_enabled: region.hover, triggers: region.triggers || null, capped, opens_portal: [...opensPortal], states, click, click_hit: clickHit, hover, after_non_get_edges: tainted.click, log };
    }

    const result = { side: SIDE, bp: BP.name, route: ROUTE, at: new Date().toISOString(), viewport: vp, regions_from: { discover_at: src.at, route: src.route }, caps: { max_states: MAX_STATES, max_loads: MAX_LOADS, region_max_s: REGION_MS / 1000, stability_ms: STABLE_MS }, whole_root: wholeRoot, regions: [] };
    for (const w of wholeRoot) console.log(`whole-root: 컨트롤 ${w.control} "${(w.text || '').slice(0, 28)}" 의 변경 영역이 state_root 전체 (lca ${w.lca || "''"}) — 영역으로 걷지 않음`);
    for (let i = 0; i < regions.length; i++) {
      if (loads > MAX_LOADS || !page) { result.regions.push({ index: i, kind: regions[i].kind, root: regions[i].root, capped: 'loads', states: [], click: {}, click_hit: {}, hover: {}, log: [{ skipped: 'load budget used up by an earlier region' }] }); continue; }
      result.regions.push(await walk(regions[i], i));
    }
    if (page) { const after = await allRules(); const extra = after.filter((r) => !baseCss.has(r)); fs.writeFileSync(path.join(OUT, 'css-extra.json'), JSON.stringify({ bp: BP.name, base_rules: baseCss.size, after_rules: after.length, extra }, null, 1)); console.log(`css: ${baseCss.size} rules at load, ${after.length} after the walk, ${extra.length} new`); }
    result.non_get_states = result.regions.reduce((a, r) => a + r.states.filter((x) => x.after_non_get).length, 0);
    result.non_get_edges = result.regions.reduce((a, r) => a + Object.values(r.after_non_get_edges || {}).reduce((b2, m) => b2 + Object.keys(m).length, 0), 0);
    result.loads = loads; result.guard = SIDE === 'live' ? guardStats() : null;
    const F = path.join(OUT, 'harvest.json'); fs.writeFileSync(F, JSON.stringify(result)); written.push(F);
    fs.writeFileSync(path.join(OUT, 'graph.json'), JSON.stringify({ side: SIDE, bp: BP.name, route: ROUTE, regions: result.regions.map((r) => ({ index: r.index, kind: r.kind, root: r.root, states: r.states.length, capped: r.capped, unstable: !!r.unstable, lock: r.states.map((s) => s.lock), controls: r.states.map((s) => (s.controls || []).map((c) => c.rel)), click: r.click, click_hit: r.click_hit, hover: Object.fromEntries(Object.entries(r.hover).map(([k, m]) => [k, Object.keys(m)])), log: r.log })) }, null, 1));
    console.log(`harvest: regions=${regions.length} unstable=${result.regions.filter((r) => r.unstable).length} capped=${result.regions.filter((r) => r.capped).length} whole_root=${wholeRoot.length} after_non_get(states=${result.non_get_states} edges=${result.non_get_edges}) loads=${loads} → ${F}`);
    if (ctx) await ctx.close();
  }

  // ---- linkhover (the base's state-linkhover) -------------------------------------------------------------------------
  {
    const OUT = path.join(SD, 'linkhover'); fs.mkdirSync(OUT, { recursive: true });
    const { ctx, page } = await openPage('linkhover', 2500);   // let the scroll-triggered entrances finish: they are not hover mutations
    const allRules = () => page.evaluate(() => { const out = []; for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) out.push(r.cssText); } return out; });
    const baseCss = new Set(await allRules());
    const quiet = () => page.evaluate(async () => { window.__ss.watch(); return window.__ss.quiet(500, 4000); });
    const links = await page.evaluate(() => { const S = window.__ss; return [...S.root().querySelectorAll('a')].filter((a) => S.visible(a) && !a.parentElement.closest('a')).map((a) => ({ path: S.pathOf(a), href: a.getAttribute('href'), text: (a.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) })); });
    const regions = []; const rows = [];
    for (const l of links) {
      let bx = await page.evaluate((p) => window.__ss.boxOf(p), l.path); if (!bx) { rows.push({ ...l, skipped: 'not visible' }); continue; }
      if (bx.y < 0 || bx.y + bx.h > vp.height) { await page.evaluate((p) => window.__ss.at(p).scrollIntoView({ block: 'center', behavior: 'instant' }), l.path); await page.waitForTimeout(300); bx = await page.evaluate((p) => window.__ss.boxOf(p), l.path); if (!bx) { rows.push({ ...l, skipped: 'not visible after scrolling' }); continue; } }
      await page.mouse.move(2, 2); await quiet();
      await page.evaluate(() => window.__ss.watch());
      await page.mouse.move(bx.x + bx.w / 2, bx.y + bx.h / 2, { steps: 3 });
      await page.evaluate(() => window.__ss.quiet(500, 4000));
      const rep = await page.evaluate(() => window.__ss.report());
      const row = { ...l, hover_mutations: rep.n, lca: rep.lca_path, lca_desc: rep.lca_desc };
      if (rep.n > 0 && rep.lca_path !== null && (within(rep.lca_path, l.path) || within(l.path, rep.lca_path))) {
        const root = within(rep.lca_path, l.path) ? l.path : rep.lca_path;
        const rel = root === l.path ? '' : l.path.slice(root.length + 1);
        const hoverHtml = await page.evaluate((p) => window.__ss.at(p).outerHTML, root);
        const clip = await page.evaluate((p) => { const r = window.__ss.at(p).getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.x) - 8), y: Math.max(0, Math.floor(r.y) - 8), width: Math.ceil(r.width) + 16, height: Math.ceil(r.height) + 16 }; }, root);
        const i = regions.length; const hs = path.join(OUT, `region-${i}-hover.png`), rs = path.join(OUT, `region-${i}-rest.png`);
        await page.screenshot({ path: hs, clip });
        await page.mouse.move(2, 2); await quiet();
        const restHtml = await page.evaluate((p) => window.__ss.at(p).outerHTML, root);
        await page.screenshot({ path: rs, clip });
        if (restHtml !== hoverHtml) {
          regions.push({ index: i, kind: 'inline', root, hover_enabled: true, link_href: l.href, capped: false, states: [{ id: 0, html: restHtml, lock: false, via: [], shot: { file: relTo(rs), clip }, controls: [{ rel, text: l.text, where: 'root' }] }], click: { 0: {} }, click_hit: {}, hover: { 0: { [rel]: { html: hoverHtml, shot: relTo(hs) } } }, log: [] });
          row.region = i;
        }
      } else { await page.mouse.move(2, 2); }
      rows.push(row);
      console.log(`${(l.text || l.href || '').padEnd(24)} mutations=${rep.n} lca=${rep.lca_desc || '-'} region=${row.region ?? '-'}`);
    }
    const after = await allRules(); const extra = after.filter((r) => !baseCss.has(r));
    fs.writeFileSync(path.join(OUT, 'css-extra.json'), JSON.stringify({ bp: BP.name, base_rules: baseCss.size, after_rules: after.length, extra }, null, 1));
    const F = path.join(OUT, 'harvest.json');
    fs.writeFileSync(F, JSON.stringify({ side: SIDE, bp: BP.name, route: ROUTE, at: new Date().toISOString(), viewport: vp, links: rows, regions, loads: 1, guard: SIDE === 'live' ? guardStats() : null })); written.push(F);
    console.log(`linkhover: links=${links.length} hover-regions=${regions.length} css_new=${extra.length} → ${F}`);
    await ctx.close();
  }
  await b.close();
  finish(written);
}

// ======================================================================================================================
function parity() {
  for (const side of ['live', 'local']) { const m = path.join(sideDir(side), MARK); if (fs.existsSync(m)) { console.error(`rdea state-harvest: ${side} 기록이 HTTP 4xx/5xx 페이지에서 나와 쓸 수 없습니다 (${m}). 다시 기록한 뒤 비교하세요. 종료 코드 6.`); process.exit(6); } }
  const rd = (side, sub) => { const f = path.join(sideDir(side), sub, 'harvest.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const L = rd('live', 'harvest'), C = rd('local', 'harvest');
  if (!L || !C) die(`두 쪽 기록이 필요합니다: ${path.join(sideDir('live'), 'harvest/harvest.json')}${L ? ' (있음)' : ' (없음)'}, ${path.join(sideDir('local'), 'harvest/harvest.json')}${C ? ' (있음)' : ' (없음)'}`);
  if (L.route !== ROUTE || C.route !== ROUTE) die(`기록의 경로(live ${L.route}, local ${C.route})가 --route ${ROUTE} 와 다릅니다`);
  if (C.regions_from.discover_at !== L.regions_from.discover_at) die(`클론 기록은 다른(이전) 원본 발견 기록(${C.regions_from.discover_at})으로 걸었습니다. 지금 원본 발견 기록은 ${L.regions_from.discover_at}. rdea state-harvest --side local 을 다시 실행하세요.`);
  const LH = rd('live', 'linkhover'), CH = rd('local', 'linkhover');
  const slug = ROUTE === '/' ? 'home' : ROUTE.replace(/^\/|\/$/g, '').replace(/[^\w-]+/g, '_');
  const out = { route: ROUTE, bp: BP.name, generated_at: new Date().toISOString(), inputs: { live_harvest_at: L.at, local_harvest_at: C.at, regions_from: L.regions_from }, breakpoints: {}, pairs: [], gaps: [], not_measured: [] };
  let totalEdges = 0, okEdges = 0; const bp = BP.name;
  // link-hover regions join the same comparison, re-indexed after the click-walk regions, matched by ROOT PATH
  if (LH) { const base = L.regions.length; const A = LH.regions, B = CH ? CH.regions : [];
    A.forEach((r, i) => { const m = B.find((x) => x.root === r.root); L.regions.push({ ...r, index: base + i, linkhover: true }); if (m) C.regions.push({ ...m, index: base + i, linkhover: true }); });
    for (const x of B) if (!A.some((r) => r.root === x.root)) out.gaps.push({ bp, gap: `link hover region exists on local only: ${x.root}` }); }
  const row = { regions_live: L.regions.length, regions_local: C.regions.length, regions: [] };
  if (L.regions.length !== C.regions.length) out.gaps.push({ bp, gap: `region count live ${L.regions.length} local ${C.regions.length}` });
  for (const lr of L.regions) {
    const cr = C.regions.find((r) => r.index === lr.index);
    const rr = { index: lr.index, kind: lr.kind, root: lr.root, states_live: lr.states.length, states_local: cr ? cr.states.length : 0, edges: 0, edges_ok: 0, hover_live: 0, hover_ok: 0 };
    if (!cr) { out.gaps.push({ bp, region: lr.index, gap: 'region missing on local' }); row.regions.push(rr); continue; }
    if (lr.root !== cr.root) out.gaps.push({ bp, region: lr.index, gap: `root path live ${lr.root} local ${cr.root}` });
    // M4.5: an unstable region (changes with no input) was not explored. Both sides unstable = NOT_MEASURED (visible,
    // never PASS); one side only = a gap (the clone lacks, or adds, the timer).
    if (lr.unstable || cr.unstable) {
      if (lr.unstable && cr.unstable) out.not_measured.push({ bp, region: lr.index, root: lr.root, reason: 'unstable on both sides (changes without input): not explored, not compared' });
      else out.gaps.push({ bp, region: lr.index, gap: `unstable (changes without input) on ${lr.unstable ? 'live' : 'local'} only` });
      row.regions.push(rr); continue;
    }
    // M4.6: what either side recorded after its page load attempted a non-GET is excluded (NOT_MEASURED, not PASS/GAP)
    const tS = (st) => st?.after_non_get || null;
    const tE = (r, sid, rel) => r.after_non_get_edges?.[sid]?.[rel] || null;
    const ex = { states: new Set(), edges: 0, hovers: 0, requests: [] };
    const note = (...ts) => { for (const t of ts) for (const q of t || []) if (!ex.requests.some((x) => x.method === q.method && x.path === q.path && x.side === q.side)) ex.requests.push(q); };
    const stTaint = (id) => { const a = tS(lr.states[id]), b3 = tS(cr.states[id]); if (a || b3) { note(a, b3); return true; } return false; };
    if (lr.capped || cr.capped) out.gaps.push({ bp, region: lr.index, gap: `walk capped (live ${lr.capped || '-'}, local ${cr.capped || '-'}): graph incomplete, not comparable` });
    for (const s of lr.states) {
      const cs = cr.states[s.id];
      const srcT = stTaint(s.id); if (srcT) ex.states.add(s.id);
      for (const [rel, to] of Object.entries(lr.click[s.id] || {})) {
        const got = cr.click[s.id]?.[rel];
        const eT = tE(lr, s.id, rel) || tE(cr, s.id, rel);
        if (srcT || eT || (typeof to === 'number' && stTaint(to)) || (typeof got === 'number' && stTaint(got))) { note(tE(lr, s.id, rel), tE(cr, s.id, rel)); ex.edges++; continue; }
        rr.edges++; totalEdges++;
        if (got === to) { rr.edges_ok++; okEdges++; } else out.gaps.push({ bp, region: lr.index, state: s.id, control: rel, gap: `click -> live ${to}, local ${got === undefined ? 'no such control/edge' : got}` });
      }
      for (const rel of Object.keys(cr.click[s.id] || {})) if (!(rel in (lr.click[s.id] || {}))) if (srcT || tE(cr, s.id, rel)) { note(tE(cr, s.id, rel)); ex.edges++; } else out.gaps.push({ bp, region: lr.index, state: s.id, control: rel, gap: 'edge exists on local only' });
      if (!cs) continue;
      if (srcT) { ex.hovers += Object.keys(lr.hover[s.id] || {}).length; continue; }
      if (!!s.lock !== !!cs.lock) out.gaps.push({ bp, region: lr.index, state: s.id, gap: `scroll lock live ${s.lock} local ${cs.lock}` });
      if (!s.shot.file || !cs.shot.file) { // zero-area state on either side: no pixels to compare
        if (!!s.shot.file !== !!cs.shot.file) out.gaps.push({ bp, region: lr.index, state: s.id, gap: `state area: live ${s.shot.file ? 'visible' : 'empty (0 px)'}, local ${cs.shot.file ? 'visible' : 'empty (0 px)'}` });
      } else {
      const a = path.join(ROOT, s.shot.file), b2 = path.join(ROOT, cs.shot.file);
      const sc = scorePair(a, b2); const se = sc.live_dims.join('x') === sc.local_dims.join('x');
      out.pairs.push({ name: `${slug}__${bp}__r${lr.index}-s${s.id}`, viewport: bp, kind: 'state', region: lr.index, state: s.id, via: s.via, ...sc, size_equal: se, threshold: 99, passed: sc.pair_score >= 99 && se, ref: s.shot.file, local: cs.shot.file });
      }
      for (const [rel, hv] of Object.entries(lr.hover[s.id] || {})) {
        const ch = cr.hover[s.id]?.[rel];
        if (hv.after_non_get || ch?.after_non_get) { note(hv.after_non_get, ch?.after_non_get); ex.hovers++; continue; }
        rr.hover_live++; totalEdges++;
        if (!ch) { out.gaps.push({ bp, region: lr.index, state: s.id, control: rel, gap: 'hover state not reproduced on local' }); continue; }
        rr.hover_ok++; okEdges++;
        if (!hv.shot || !ch.shot) { if (!!hv.shot !== !!ch.shot) out.gaps.push({ bp, region: lr.index, state: s.id, control: rel, gap: 'hover state area: one side empty (0 px)' }); continue; }
        const hs = scorePair(path.join(ROOT, hv.shot), path.join(ROOT, ch.shot)); const hse = hs.live_dims.join('x') === hs.local_dims.join('x');
        out.pairs.push({ name: `${slug}__${bp}__r${lr.index}-s${s.id}-hover-${rel || 'root'}`, viewport: bp, kind: 'state', region: lr.index, state: s.id, hover: rel, ...hs, size_equal: hse, threshold: 99, passed: hs.pair_score >= 99 && hse, ref: hv.shot, local: ch.shot });
      }
      for (const rel of Object.keys(cr.hover[s.id] || {})) if (!(rel in (lr.hover[s.id] || {}))) if (cr.hover[s.id][rel].after_non_get) { note(cr.hover[s.id][rel].after_non_get); ex.hovers++; } else out.gaps.push({ bp, region: lr.index, state: s.id, control: rel, gap: 'hover state exists on local only' });
    }
    for (const st of cr.states) if (!lr.states[st.id] && st.after_non_get) { ex.states.add(st.id); note(st.after_non_get); }
    const nL = lr.states.filter((x) => !x.after_non_get).length, nC = cr.states.filter((x) => !x.after_non_get).length;
    if (nL !== nC) out.gaps.push({ bp, region: lr.index, gap: `state count live ${nL} local ${nC}${nL !== lr.states.length || nC !== cr.states.length ? ' (states recorded after a non-GET not counted)' : ''}` });
    if (ex.states.size || ex.edges || ex.hovers) out.not_measured.push({ bp, region: lr.index, root: lr.root, reason: 'recorded after the page attempted a non-GET request (reference: aborted by the guard; clone: answered): not compared', requests: ex.requests, states_excluded: [...ex.states].sort((a, b3) => a - b3), click_edges_excluded: ex.edges, hover_entries_excluded: ex.hovers });
    row.regions.push(rr);
  }
  out.breakpoints[bp] = row;
  out.interaction_parity = totalEdges ? +(okEdges / totalEdges).toFixed(4) : null;
  out.edges_total = totalEdges; out.edges_reproduced = okEdges;
  out.state_pairs = out.pairs.length; out.state_pairs_ge99 = out.pairs.filter((p) => p.passed).length;
  out.worst = [...out.pairs].sort((a, b2) => a.pair_score - b2.pair_score).slice(0, 8).map((p) => ({ name: p.name, pair_score: p.pair_score, size_equal: p.size_equal }));
  out.verdict = out.gaps.length || out.state_pairs_ge99 < out.state_pairs ? 'GAP' : out.not_measured.length ? 'NOT_MEASURED' : 'PASS';
  const D = path.join(ROOT, 'verification/state-space'); fs.mkdirSync(D, { recursive: true });
  const F = path.join(D, `state-parity-${slug}-${bp}.json`); fs.writeFileSync(F, JSON.stringify(out, null, 1));
  console.log(`${ROUTE} ${bp}: interaction_parity=${out.interaction_parity} (${okEdges}/${totalEdges}) state_pairs>=99 ${out.state_pairs_ge99}/${out.state_pairs} gaps=${out.gaps.length} not_measured=${out.not_measured.length}`);
  for (const g of out.gaps.slice(0, 20)) console.log('  GAP', JSON.stringify(g));
  for (const g of out.not_measured) console.log('  NOT_MEASURED', g.requests ? `region ${g.region} root=${g.root}: ${g.requests.map((x) => `${x.method} ${x.path} (${x.side})`).join(', ')} 이후 기록 — states ${JSON.stringify(g.states_excluded)}, click edges ${g.click_edges_excluded}, hover ${g.hover_entries_excluded} 비교 제외` : JSON.stringify(g));
  console.log('  worst', JSON.stringify(out.worst.slice(0, 4)));
  console.log(`VERDICT: ${out.verdict}`);
  console.log('→', F);
}

if (has('parity')) parity(); else await runSide();
