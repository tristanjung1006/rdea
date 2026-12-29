import { createRequire } from 'node:module';
const PW_VERSION = createRequire(import.meta.url)('playwright/package.json').version;
const PW_SHELL_REV = (() => { try { const req = createRequire(import.meta.url); const dir = path.dirname(req.resolve('playwright-core/package.json')); return (JSON.parse(fs.readFileSync(path.join(dir, 'browsers.json'), 'utf8')).browsers.find((b) => b.name === 'chromium-headless-shell') || {}).revision || null; } catch (e) { return 'unreadable: ' + String(e).slice(0, 80); } })();
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { FREEZE_CLOCK_INIT, INIT_PINS, settle } from './settle.mjs';
import { referenceToken } from './reference-token.mjs';
import { shootAuto } from './shoot.mjs';
import { newGuardedContext, assertGuardFires, gotoLive, guardStats, trapNetworkFailures, isNetworkError, ROOT, ORIGIN, launchBrowser, ALLOW_HOSTS, guardWouldAllow } from './guard.mjs';
import { getTarget } from './target.mjs';
import { loadRoutes, resolveControls } from './config.mjs';
import { assertNetworkUp, liveFetch } from './net.mjs';
import { CORE_SRC, MODEL_VERSION } from './section-model-core.mjs';

const PA = path.join(ROOT, 'source/public-artifacts');
const HD = process.env.HD_DIR ? path.resolve(process.env.HD_DIR) : path.join(PA, 'hydrated-dom');
const cfg = getTarget().cfg;
const ROUTES = loadRoutes(getTarget());
const CONTROLS = resolveControls(cfg);
const VP = Object.fromEntries(cfg.breakpoints.map((b) => [b.name, b]));
const VP_NAMES = cfg.breakpoints.map((b) => b.name);
const BPS = process.env.BPS ? process.env.BPS.split(',') : VP_NAMES;
const TIER = process.env.TIER || null;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const EXCLUDE = process.env.EXCLUDE ? new Set(process.env.EXCLUDE.split(',')) : null;
const JOBS_ONLY = process.env.JOBS_FILE ? new Set(fs.readFileSync(process.env.JOBS_FILE, 'utf8').split('\n').map((x) => x.trim()).filter(Boolean)) : null;
const WORKERS = Math.min(2, +(process.env.WORKERS || 2));
const HOST = new URL(ORIGIN).hostname;

export const ARTIFACTS = {
  full: ['dom.html', 'dom-light.html', 'summary.json', 'assets.json', 'inline-svgs.json', 'framer-animations.json', 'computed-styles-tree.json', 'inline-transforms.json', 'text-content.json', 'box-table.json', 'shadow-pierce-proof.json', 'fonts.json', 'classifier.json', 'canvas-detail.json', 'interactions.json', 'head.json', 'links.json', 'side-effects.json', 'viewport-evidence.json', 'stylesheets.json', 'cssom.css', 'hover-rules.json', 'time-dependent.json', 'network.json', 'settled-state.json', 'fullpage.png', 'job-meta.json'],
  cheap: ['dom.html', 'dom-light.html', 'text-content.json', 'box-table.json', 'shadow-pierce-proof.json', 'assets.json', 'head.json', 'links.json', 'time-dependent.json', 'network.json', 'viewport-evidence.json', 'job-meta.json'],
};

const JOBS = [];
for (const n of BPS) for (const r of ROUTES) {
  if (ONLY && !ONLY.includes(r.slug)) continue;
  if (EXCLUDE && EXCLUDE.has(r.slug)) continue;
  if (JOBS_ONLY && !JOBS_ONLY.has(`${n}/${r.slug}`)) continue;
  if (TIER && r.tier !== TIER) continue;
  if (r.bps && !r.bps.includes(n)) continue;
  JOBS.push({ route: r, vp: VP[n] });
}
// rdea 2026-12-14 (approved): a run with 0 full-tier jobs takes no fullpage.png, so nothing can be scored (lane A) and the
// ceiling has no expected jobs. Say so loudly at the start and at the end; the exit code is unchanged.
const NO_FULL_WARNING = JOBS.some((j) => j.route.tier === 'full') ? null
  : `WARNING: 이번 캡처 실행의 작업 ${JOBS.length}개 중 full 티어가 0개입니다 — 원본 스크린샷(fullpage.png)을 찍지 않으므로 rdea score 의 픽셀 채점(레인 A)과 rdea ceiling 에 쓸 원본 PNG가 없습니다.` +
    `\n  확인: source/route-scope.json 의 tier (분류 규칙 route_graph.full_classes / full_if_discoverable_apps, tool/README.md "설정"), 또는 --tier/--only/--bps/JOBS_FILE 제한. 종료 코드는 바뀌지 않습니다.`;

const NEUTRAL_URL = (cfg.network_guard && cfg.network_guard.connectivity_probe_url) || 'https://www.google.com/generate_204'; // rdea: configurable
const isTimeoutFail = (why) => /JOB TIMEOUT|Timeout \d+ms exceeded/.test(String(why || ''));
async function classifyTimeout() {
  const within = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('probe timeout 10000 ms')), 10000))]);
  const rec = { at: new Date().toISOString() };
  const probeHost = (() => { try { return new URL(NEUTRAL_URL).hostname; } catch { return ''; } })();
  const probeSkip = !ALLOW_HOSTS.includes(probeHost) ? 'host not allowlisted' : !guardWouldAllow('GET', NEUTRAL_URL) ? 'guard refuses the probe URL' : null;
  if (probeSkip) { rec.neutral_ok = null; rec.neutral = 'skipped: ' + probeSkip + ' (' + NEUTRAL_URL + ')'; }
  else { try { const r = await within(liveFetch(NEUTRAL_URL, { method: 'GET', label: 'timeout-classifier:neutral' })); rec.neutral = r.status; rec.neutral_ok = r.status > 0 && r.status < 500; } catch (e) { rec.neutral_ok = false; rec.neutral = String(e).slice(0, 120); } }
  try { const r = await within(liveFetch(ORIGIN + '/', { method: 'HEAD', label: 'timeout-classifier' })); rec.origin = r.status; rec.origin_ok = r.status >= 200 && r.status < 500; } catch (e) { rec.origin_ok = false; rec.origin = String(e).slice(0, 120); }
  rec.class = probeSkip ? `unknown (probe skipped: ${probeSkip})` : !rec.neutral_ok ? 'LOCAL_NET' : !rec.origin_ok ? 'ORIGIN_DOWN' : 'PAGE_STALL';
  if (process.env.CLASSIFY_FORCE) { rec.measured_class = rec.class; rec.class = process.env.CLASSIFY_FORCE; rec.forced = true; }
  return rec;
}
const STALL_TEST_SLUGS = new Set((process.env.STALL_TEST_SLUGS || '').split(',').filter(Boolean));
fs.mkdirSync(HD, { recursive: true });
const RUN_STATE_PATH = path.join(HD, 'capture-run.json');
if (!fs.existsSync(RUN_STATE_PATH)) fs.writeFileSync(RUN_STATE_PATH, JSON.stringify({ capture_run_id: crypto.randomUUID(), started_at: new Date().toISOString(), trial: !!process.env.HD_DIR, invocations: [] }, null, 2));
const CAPTURE_RUN_ID = JSON.parse(fs.readFileSync(RUN_STATE_PATH, 'utf8')).capture_run_id;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const writeJson = (p, o) => { fs.writeFileSync(p, JSON.stringify(o, null, 1));
  if (path.basename(p) === 'job-meta.json') { try { const d = path.dirname(p); const att = path.join(path.dirname(path.dirname(d)), '.attempts'); fs.mkdirSync(att, { recursive: true }); fs.appendFileSync(path.join(att, `${path.basename(path.dirname(d))}__${path.basename(d)}.jsonl`), JSON.stringify({ written_at: new Date().toISOString(), meta: o }) + '\n'); } catch {} } };
const wipeJobDir = (dir) => {
  const parts = path.relative(HD, dir).split(path.sep);
  if (parts.length !== 2 || parts[0] === '..' || !VP_NAMES.includes(parts[0]) || !ROUTES.some((r) => r.slug === parts[1])) throw new Error(`refusing to wipe ${dir}`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
};

// ---------------- in-page walkers (strings, evaluated in the page) ----------------
// DEEP prelude: shadow-including tree helpers. %PIERCE% is substituted (true for every artifact; false only for the
// can-fail control in shadow-pierce-proof.json).
const DEEP = `
  const __PIERCE = %PIERCE%;
  const __roots = () => { const out = [document]; if (!__PIERCE) return out; const walk = (r) => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { out.push(el.shadowRoot); walk(el.shadowRoot); } }; walk(document); return out; };
  const $$ = (sel) => __roots().flatMap((r) => { try { return [...r.querySelectorAll(sel)]; } catch (e) { return []; } });
  const __parent = (el) => el.parentElement || (__PIERCE && el.parentNode && el.parentNode.host) || null;
  const __closest = (el, sel) => { for (let e = el; e; e = __parent(e)) { try { if (e.matches && e.matches(sel)) return e; } catch (x) { return null; } } return null; };
  const __kids = (el) => (__PIERCE && el.shadowRoot) ? [...el.shadowRoot.children] : [...el.children];
  const __rootName = (r) => r === document ? 'document' : 'shadow:' + r.host.tagName.toLowerCase() + (r.host.id ? '#' + r.host.id : '') + (r.host.className ? '.' + String(r.host.className).trim().split(/\\s+/)[0] : '');
  const __rootOf = (el) => { const r = el.getRootNode(); return r === document ? 'document' : (r.host ? __rootName(r) : 'detached'); };
  const __sheets = () => __roots().flatMap((r) => { const a = []; try { a.push(...r.styleSheets); } catch (e) {} try { a.push(...(r.adoptedStyleSheets || [])); } catch (e) {} return a.map((sh) => ({ sh, root: __rootName(r) })); });
  const __anims = () => { const s = new Set(); for (const r of __roots()) { try { for (const a of r.getAnimations()) s.add(a); } catch (e) {} } return [...s]; };
`;
const W = (body, pierce = true) => `() => {${DEEP.replace('%PIERCE%', String(pierce))}${body}}`;

const CSSOM_WALK = W(`
  const out = []; const linked = [];
  function ser(rules, buf) { for (const r of rules) { try {
    const cn = r.constructor.name;
    if (r.cssRules && (cn === 'CSSMediaRule' || cn === 'CSSSupportsRule' || cn === 'CSSContainerRule' || cn === 'CSSLayerBlockRule')) {
      const head = cn === 'CSSMediaRule' ? '@media ' + r.media.mediaText : cn === 'CSSSupportsRule' ? '@supports ' + (r.conditionText||'') : cn === 'CSSContainerRule' ? '@container ' + (r.containerName||'') + ' ' + (r.containerQuery||r.conditionText||'') : '@layer ' + (r.name||'');
      const inner = []; ser(r.cssRules, inner); buf.push(head + '{' + inner.join('') + '}');
    } else { buf.push(r.cssText); }
  } catch(e){} } }
  for (const { sh, root } of __sheets()) {
    let href = null; try { href = sh.href; } catch(e){}
    let rules = null; try { rules = sh.cssRules; } catch(e){ rules = null; }
    if (href) linked.push(href);
    if (!rules) continue;
    const buf = []; ser(rules, buf);
    const node = sh.ownerNode;
    out.push('/* root: ' + root + ' | sheet: ' + (href || ('inline#'+((node&&node.id)||''))) + ' */\\n' + buf.join('\\n'));
  }
  return { css: out.join('\\n\\n'), linked: [...new Set(linked)] };`);

const ASSET_WALK = W(`
  const urls = new Set(); const typed = [];
  const push = (u, kind, root) => { if (!u) return; try { u = new URL(u, location.href).href; } catch(e){ return; }
    if (u.startsWith('data:') || u.startsWith('blob:')) return; if (!urls.has(u)) { urls.add(u); typed.push({ url: u, kind, root }); } };
  $$('img[src]').forEach(el => push(el.getAttribute('src'),'img', __rootOf(el)));
  $$('img').forEach(el => push(el.currentSrc,'img-current', __rootOf(el)));
  $$('img[srcset], source[srcset]').forEach(el => (el.getAttribute('srcset')||'').split(',').forEach(p => push(p.trim().split(/\\s+/)[0],'img-srcset', __rootOf(el))));
  $$('video[src], source[src], video[poster], audio[src]').forEach(el => { push(el.getAttribute('src'),'media', __rootOf(el)); push(el.getAttribute('poster'),'poster', __rootOf(el)); });
  $$('link[href]').forEach(el => { const rel=(el.getAttribute('rel')||''); if (/stylesheet|preload|icon|manifest|modulepreload|apple-touch/.test(rel)) push(el.getAttribute('href'),'link:'+rel, __rootOf(el)); });
  $$('script[src]').forEach(el => push(el.getAttribute('src'),'script', __rootOf(el)));
  $$('iframe[src]').forEach(el => push(el.getAttribute('src'),'iframe', __rootOf(el)));
  $$('object[data], embed[src]').forEach(el => push(el.getAttribute('data') || el.getAttribute('src'),'object', __rootOf(el)));
  $$('meta[property="og:image"],meta[name="twitter:image"]').forEach(el => push(el.getAttribute('content'),'meta-image', 'document'));
  $$('[style*="url("]').forEach(el => { const s=el.getAttribute('style')||''; const re=/url\\((['"]?)([^)'"]+)\\1\\)/g; let m; while((m=re.exec(s))) push(m[2],'bg-inline', __rootOf(el)); });
  $$('svg use').forEach(el => push(el.getAttribute('href')||el.getAttribute('xlink:href'),'svg-use', __rootOf(el)));
  $$('svg image').forEach(el => push(el.getAttribute('href')||el.getAttribute('xlink:href'),'svg-image', __rootOf(el)));
  for (const { sh, root } of __sheets()) { let rules; try { rules = sh.cssRules; } catch(e){ continue; } if (!rules) continue;
    const base = sh.href || location.href;
    const scan = (rs) => { for (const r of rs) { if (r.cssRules){ scan(r.cssRules); continue; } const t=r.cssText||''; const re=/url\\((['"]?)([^)'"]+)\\1\\)/g; let m; while ((m = re.exec(t))) { let u=m[2]; if (u.startsWith('data:')) continue; try { u = new URL(u, base).href; } catch (e) {} push(u, /\\.woff2?|\\.ttf|\\.otf/.test(u)?'font':'css-url', root); } } }; scan(rules); }
  return { typed };`);

const SVG_WALK = W(`const svgs = []; $$('svg').forEach((s,i)=>{ if (s.parentElement && __closest(__parent(s), 'svg')) return; const o=s.outerHTML; const r=s.getBoundingClientRect(); svgs.push({ idx:i, root: __rootOf(s), viewBox:s.getAttribute('viewBox'), w:Math.round(r.width), h:Math.round(r.height), y:Math.round(r.top+scrollY), markup:o.slice(0, 40000), truncated:o.length>40000 }); }); return svgs;`);

const SECTION_MODEL = `
  const __vis = (el) => { const st=getComputedStyle(el); const r=el.getBoundingClientRect(); return st.display!=='none' && st.visibility!=='hidden' && parseFloat(st.opacity)>0 && r.width>0 && r.height>0; };
  const __fixed = (el) => getComputedStyle(el).position === 'fixed';
  const __skip = (el) => /^(STYLE|SCRIPT|LINK|TEMPLATE|META|NOSCRIPT)$/.test(el.tagName);
  // SECTION_MODEL v4: the model itself is CORE_SRC (verification/section-model-core.mjs), shared with the
  // offline re-deriver (verification/derive-sections.mjs) that runs it over box-table.json. History of v2-v4 is in that file.
  const __ownText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true; return false; };
  const __nameBase = (el) => el.id ? '#' + el.id : el.getAttribute('data-section') ? '[data-section=' + el.getAttribute('data-section') + ']' : el.getAttribute('aria-label') ? '[aria-label=' + el.getAttribute('aria-label').slice(0, 30) + ']' : el.tagName.toLowerCase() + '.' + ((el.className||'').toString().trim().split(/\\s+/)[0] || '');
  const __flatName = (c) => c.tagName.toLowerCase() + (c.id ? '#' + c.id : '') + (c.className ? '.' + String(c.className).trim().split(/\\s+/)[0] : '') + (c.shadowRoot ? '[shadow-host]' : '');
  const __rectDoc = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left + scrollX, width: r.width, height: r.height }; };
  const __liveApi = { body: document.body, kids: __kids, skip: __skip, display: (c) => getComputedStyle(c).display, vis: __vis, fixed: __fixed, rect: __rectDoc, scrollH: (c) => c.scrollHeight, tag: (c) => c.tagName, shadow: (c) => !!c.shadowRoot, ownText: __ownText, nameBase: __nameBase, flatName: __flatName, parent: __parent, overlayCands: () => $$('body *'), innerHeight, pierce: __PIERCE };
  ${CORE_SRC}
  const __sectionModel = () => { const m = __modelCore(__liveApi); return { sections: m.sections.map((s) => ({ ...s, root: __rootOf(s.el) })), overlays: m.overlays.map((s) => ({ ...s, root: __rootOf(s.el) })), flattened: m.flattened }; };
  // BOX TABLE (condition a): every element reachable from <body> (light children AND shadow children, display:contents
  // included with their 0x0 box), unrounded document rect, the fields the model reads, parent index, light-DOM order.
  const __boxTable = (sel) => { const idx = new Map(), T = []; const lo = new Map(); [...document.body.querySelectorAll('*')].forEach((e, i) => lo.set(e, i));
    const add = (el, p, via) => { const i = T.length; idx.set(el, i); const s = getComputedStyle(el); const r = el.getBoundingClientRect();
      T.push({ i, p, via, tag: el.tagName, sel: el === document.body ? 'body' : sel(el), lo: lo.has(el) ? lo.get(el) : null, disp: s.display, pos: s.position, visi: s.visibility, op: s.opacity, top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left + scrollX, w: r.width, h: r.height, sh: el.scrollHeight, own: __ownText(el), shadow: !!el.shadowRoot, nb: __nameBase(el), fn: __flatName(el) });
      for (const c of el.children) add(c, i, 'l'); if (el.shadowRoot) for (const c of el.shadowRoot.children) add(c, i, 's'); };
    add(document.body, -1, 'l'); return { idx, table: { innerHeight, scrollY, pierce: __PIERCE, nodes: T } }; };`;

// R9-1 body-wide visible-text walk + R9-3 visibility contract, over the shadow-including tree.
const TEXT_BODY = `${SECTION_MODEL}
  const vis = (el) => { const st=getComputedStyle(el); const r=el.getBoundingClientRect(); return st.display!=='none' && st.visibility!=='hidden' && parseFloat(st.opacity)>0 && r.width>0 && r.height>0; };
  const visChain = (el) => { for (let e = el; e && e !== document.documentElement; e = __parent(e)) { const st = getComputedStyle(e); if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false; } return true; };
  const __m = __sectionModel();
  const sections = __m.sections.map((s,i)=>{ const r=s.el.getBoundingClientRect(); return { idx:i, top:r.top+window.scrollY, bottom:r.bottom+window.scrollY, name: s.name, root: s.root }; });
  // rows whose WHOLE box lies outside the document box stay extracted and are ALSO
  // listed with a selector path, so a build can re-create them (e.g. an authored top:-280px block).
  const __docH = document.documentElement.scrollHeight; const off_document = [];
  const __sel = (e) => { const p = []; for (let x = e; x && x.nodeType === 1 && x !== document.body && p.length < 8; x = x.parentElement) { const c = [...x.classList].slice(0, 2).map((k) => '.' + CSS.escape(k)).join(''); p.unshift(x.tagName.toLowerCase() + (x.id ? '#' + CSS.escape(x.id) : c)); } return p.join(' > '); };
  const __offDoc = (el, r, t) => { const top = r.top + window.scrollY; if (top + r.height <= 0 || top >= __docH) off_document.push({ text: String(t).slice(0, 200), x: Math.round(r.left), y_abs: Math.round(top), w: Math.round(r.width), h: Math.round(r.height), selector: __sel(el) }); };
  const __bt = __boxTable(__sel);
  const attrib = (y, el) => { if (el) for (const o of __m.overlays) { let e = el; while (e) { if (e === o.el) return o.name; e = __parent(e); } } for (const s of sections) if (y>=s.top && y<s.bottom) return s.name; return 'orphan'; };
  const named = (el) => { const a = __closest(el, '[id],[data-section],section,header,footer,nav,main,article,aside,dialog'); if (!a) return null; return a.id ? '#'+a.id : a.getAttribute('data-section') ? '[data-section='+a.getAttribute('data-section')+']' : a.tagName.toLowerCase(); };
  const BLOCK_TAGS = 'h1,h2,h3,h4,h5,h6,p,li,a,button,label,summary,blockquote,figcaption,td,th,dt,dd,option,pre';
  const blockOf = (el) => { const sem = __closest(el, BLOCK_TAGS); if (sem) return sem; let c = el;
    while (c && c !== document.body) { const d = getComputedStyle(c).display; if (d === 'block' || d === 'flex' || d === 'grid' || d === 'list-item' || d === 'table-cell') return c; c = __parent(c); } return el; };
  const seen = new Map(); const order = [];
  for (const r of __roots()) {
    const start = r === document ? document.body : r;
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT, null); let n;
    while ((n = walker.nextNode())) { const t=(n.textContent||'').trim(); if (t.length<1) continue;
      const el=n.parentElement; if (!el || __closest(el, 'script,style,noscript,template') || !vis(el) || !visChain(el)) continue;
      const b = blockOf(el); if (seen.has(b)) continue; seen.set(b, true); order.push(b); }
  }
  const out = [];
  for (const b of order) {
    const t = (b.innerText || b.textContent || '').replace(/\\s+/g, ' ').trim();
    if (!t) continue;
    const r = b.getBoundingClientRect(); const y = Math.round(r.top + window.scrollY);
    __offDoc(b, r, t);
    out.push({ text: t.slice(0,400), tag: b.tagName.toLowerCase(), root: __rootOf(b), nearest_framer_ancestor: named(b), el_idx: __bt.idx.has(b) ? __bt.idx.get(b) : null, y_exact: r.top + window.scrollY, y_abs: y, x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), section: attrib(r.top + window.scrollY, b) });
  }
  for (const el of $$('input, textarea, select')) {
    if (!vis(el) || !visChain(el)) continue;
    const r = el.getBoundingClientRect(); const y = Math.round(r.top + window.scrollY);
    const base = { tag: el.tagName.toLowerCase(), root: __rootOf(el), el_idx: __bt.idx.has(el) ? __bt.idx.get(el) : null, y_exact: r.top + window.scrollY, y_abs: y, section: attrib(r.top + window.scrollY, el), nearest_framer_ancestor: named(el) };
    const ph = (el.getAttribute('placeholder') || '').trim(); if (ph) out.push({ ...base, text: ph.slice(0,300), from_attribute: 'placeholder' });
    const ty = (el.getAttribute('type') || '').toLowerCase(); const val = (el.getAttribute('value') || '').trim();
    if (val && (ty === 'submit' || ty === 'button' || ty === 'reset')) out.push({ ...base, text: val.slice(0,300), from_attribute: 'value' });
  }
  out.sort((a,b)=>a.y_abs-b.y_abs || a.x-b.x);
  // visible text in DOM order (innerText), whitespace-normalised by the comparer
  return { box_table: __bt.table, off_document, document_height: __docH, inner_text_dom_order: (document.body.innerText || ''), pierce: __PIERCE, shadow_roots: __roots().length - 1, section_model: 'SECTION_MODEL ${MODEL_VERSION} (core: verification/section-model-core.mjs)', flattened_wrappers: __m.flattened, contract: 'R9-1 body-wide TreeWalker over the shadow-including tree; R9-3 visible = display!=none && visibility!=hidden && opacity>0 && rect w,h>0 (element + every composed ancestor for display/visibility/opacity)', sections, rows: out, chars: out.reduce((a, r) => a + r.text.length, 0) };`;
const TEXT_WALK = W(TEXT_BODY, true);
const TEXT_WALK_UNPIERCED = W(TEXT_BODY, false);

const TREE_WALK = W(`${SECTION_MODEL}
  const vis = (el) => { const st=getComputedStyle(el); const r=el.getBoundingClientRect();
    return st.display!=='none' && st.visibility!=='hidden' && parseFloat(st.opacity)>0 && r.width>0 && r.height>0; };
  const __m = __sectionModel();
  const grab = (el) => { const s=getComputedStyle(el); const r=el.getBoundingClientRect();
    return { background:s.backgroundColor, background_image:(s.backgroundImage||'').slice(0,300), color:s.color, font_family:s.fontFamily, font_size:s.fontSize,
      font_weight:s.fontWeight, line_height:s.lineHeight, letter_spacing:s.letterSpacing, padding:s.padding, margin:s.margin, gap:s.gap, display:s.display,
      flex_direction:s.flexDirection, justify_content:s.justifyContent, align_items:s.alignItems, grid_template_columns:s.gridTemplateColumns, border_radius:s.borderRadius,
      border:s.border, box_shadow:s.boxShadow, position:s.position, z_index:s.zIndex, max_width:s.maxWidth, opacity:s.opacity, transform:s.transform, width:Math.round(r.width), height:Math.round(r.height), left:Math.round(r.left), top:Math.round(r.top+window.scrollY) }; };
  const kidsOf = (el, depth) => depth <= 0 ? [] : __kids(el).filter((c) => !/^(STYLE|SCRIPT|LINK|TEMPLATE)$/.test(c.tagName) && vis(c)).slice(0, 40).map(c => ({ tag:c.tagName.toLowerCase(), id:c.id||null, cls:(c.className&&c.className.toString?c.className.toString():'').slice(0,160), shadow_host: !!c.shadowRoot, styles:grab(c), children: kidsOf(c, depth-1) }));
  const tree = __m.sections.map((s,i) => ({ idx:i, name: s.name, root: s.root, tag:s.el.tagName.toLowerCase(), id: s.el.getAttribute('id')||null,
    cls: (s.el.className&&s.el.className.toString?s.el.className.toString():'').slice(0,200), styles: grab(s.el), children: kidsOf(s.el, 3) }));
  const colorCount = {}; const fontSet = {}; const radiusSet = {}; const gapSet = {}; const fsSet = {};
  $$('body *').forEach(el => { if(!vis(el)) return; const s=getComputedStyle(el);
    [s.color, s.backgroundColor].forEach(c=>{ if(c&&c!=='rgba(0, 0, 0, 0)') colorCount[c]=(colorCount[c]||0)+1; });
    if (s.fontFamily) fontSet[s.fontFamily]=(fontSet[s.fontFamily]||0)+1; fsSet[s.fontSize]=(fsSet[s.fontSize]||0)+1;
    if (s.borderRadius && s.borderRadius!=='0px') radiusSet[s.borderRadius]=(radiusSet[s.borderRadius]||0)+1;
    if (s.gap && s.gap!=='normal') gapSet[s.gap]=(gapSet[s.gap]||0)+1; });
  const top = (o,n) => Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([v,c])=>({value:v,count:c}));
  const vars = {};
  for (const { sh, root } of __sheets()) { let rr; try { rr = sh.cssRules; } catch (e) { continue; } const scan = (rules) => { for (const r of rules) { if (r.cssRules) { scan(r.cssRules); continue; } if (r.style && /^(:root|html|:host|\\.ondevice-original)/.test(r.selectorText||'')) for (const p of r.style) if (p.startsWith('--')) (vars[root] ||= {})[p] = r.style.getPropertyValue(p).trim(); } }; if (rr) scan(rr); }
  const overlays = __m.overlays.map((o) => ({ name: o.name, root: o.root, tag: o.el.tagName.toLowerCase(), cls: (o.el.className||'').toString().slice(0,160), styles: grab(o.el), text: (o.el.innerText||'').replace(/\\s+/g,' ').slice(0,160) }));
  return { tree, overlays, flattened_wrappers: __m.flattened, tokens: { colors_top: top(colorCount,16), fonts_used: top(fontSet,8), font_sizes: top(fsSet,16), radius_scale: top(radiusSet,12), spacing_scale: top(gapSet,12), custom_properties_by_root: vars },
    doc_height: window.__scrollH ? window.__scrollH() : document.documentElement.scrollHeight, document_scroll_height: document.documentElement.scrollHeight, shadow_roots: __roots().length - 1 };`);

const INLINE_TRANSFORMS = W(`const out=[]; $$('[style]').forEach((el,i)=>{ const st=el.getAttribute('style')||''; if (!/transform|scale|translate|rotate|opacity|filter|clip|mask/.test(st)) return; const r=el.getBoundingClientRect();
  out.push({ idx:i, root: __rootOf(el), tag:el.tagName.toLowerCase(), cls:(el.className&&el.className.toString?el.className.toString():'').slice(0,100), style: st.slice(0,400), computed_transform: getComputedStyle(el).transform, computed_opacity: getComputedStyle(el).opacity, y: Math.round(r.top+scrollY), w: Math.round(r.width), h: Math.round(r.height) }); }); return out;`);

const ANIM_SNAPSHOT = W(`const docOnly = document.getAnimations().length; return { document_getAnimations: docOnly, shadow_including: __anims().length, animations: __anims().map((a) => { let t = {}; try { t = a.effect.getTiming(); } catch (e) {} let kf = null; try { kf = a.effect.getKeyframes().slice(0, 6); } catch (e) {} const el = a.effect && a.effect.target;
  return { kind: a.constructor.name, animationName: a.animationName || null, transitionProperty: a.transitionProperty || null, id: a.id || null, playState: a.playState, currentTime: a.currentTime, iterations: t.iterations, duration: t.duration, delay: t.delay, easing: t.easing, fill: t.fill, direction: t.direction, keyframes: kf,
    target: el ? { tag: el.tagName, root: __rootOf(el), cls: (el.className || '').toString().slice(0, 100), y: Math.round(el.getBoundingClientRect().top + scrollY) } : null }; }) };`);

const APPEAR_CENSUS = W(`const out = []; let i = 0;
  for (const el of $$('[style]')) { const st = el.getAttribute('style') || ''; if (!/opacity:\\s*0(?![.\\d])|translate|scale\\(|rotate\\(/.test(st)) continue;
    if (!/opacity:\\s*0(?![.\\d])/.test(st) && !/will-change/.test(st)) continue;
    el.setAttribute('data-x-appear-idx', String(i));
    const r = el.getBoundingClientRect(); out.push({ idx: i++, tag: el.tagName.toLowerCase(), cls: (el.className||'').toString().slice(0, 80), name: el.getAttribute('data-framer-name'), style: st.slice(0, 200), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }); }
  return { at: 'load+0 (before scroll/settle)', count: out.length, elements: out.slice(0, 600) };`);
const APPEAR_AFTER = W(`return $$('[data-x-appear-idx]').map((el) => { const cs = getComputedStyle(el); return { idx: +el.getAttribute('data-x-appear-idx'), opacity: cs.opacity, transform: cs.transform, inline: (el.getAttribute('style')||'').slice(0, 160) }; });`);
const VARIANT_EVIDENCE = W(`const cls = {}; for (const el of $$('[class*="hidden-"]')) for (const c of el.classList) if (/^hidden-[a-z0-9]+$/.test(c)) { const k = (cls[c] ||= { elements: 0, display_none: 0 }); k.elements++; if (getComputedStyle(el).display === 'none') k.display_none++; }
  const ssr = $$('.ssr-variant'); return { hidden_classes: cls, ssr_variant_wrappers: ssr.length, ssr_variant_visible: ssr.filter((e) => getComputedStyle(e).display !== 'none').length, framer_root: !!document.querySelector('[data-framer-root],#main'), next_app: !!(window.self && window.self.__next_f) };`);

const CANVAS_DETAIL = W(`return $$('canvas').map((c,i) => {
  const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
  const ancestorHidden = (() => { let a = __parent(c), d = 0; while (a && d < 12) { const s = getComputedStyle(a); if (s.display === 'none' || s.visibility === 'hidden') return { tag: a.tagName, cls: (a.className||'').toString().slice(0,60) }; a = __parent(a); d++; } return null; })();
  return { idx: i, root: __rootOf(c), ctxTypes: c.__ctxTypes || [], buffer: { w: c.width, h: c.height }, css: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y + scrollY) },
    display: cs.display, visibility: cs.visibility, opacity: cs.opacity, zIndex: cs.zIndex, cls: (c.className||'').toString().slice(0,120), id: c.id || null, parentCls: (__parent(c) && __parent(c).className || '').toString().slice(0,160), hiddenByAncestor: ancestorHidden };
});`);

const CLASSIFIER = W(`return {
  shadow_roots: __roots().slice(1).map((r) => ({ host: __rootName(r), mode: r.mode, children: r.children.length, delegatesFocus: r.delegatesFocus })),
  canvases: $$('canvas').map(c => ({ root: __rootOf(c), w:c.width, h:c.height, cssW:c.clientWidth, cssH:c.clientHeight, ctxTypes: c.__ctxTypes || [] })),
  webgl_canvases: $$('canvas').filter(c => (c.__ctxTypes||[]).some(t => /webgl/.test(t))).length,
  iframes: $$('iframe').map(f => ({ root: __rootOf(f), src: f.getAttribute('src'), srcdoc_bytes: (f.getAttribute('srcdoc') || '').length, w: f.clientWidth, h: f.clientHeight })),
  videos: $$('video').map(v => ({ root: __rootOf(v), src: v.currentSrc || v.src, poster: v.poster, autoplay: v.autoplay, loop: v.loop, muted: v.muted })),
  audio: $$('audio').length, dialogs: $$('dialog').map((d) => ({ root: __rootOf(d), open: d.open, cls: (d.className||'').toString().slice(0,80), id: d.id || null })),
  lottie: $$('lottie-player, dotlottie-player, [data-lottie]').length,
  animated_images: $$('img').filter(i => /\\.(gif|apng)(\\?|$)/i.test(i.currentSrc || i.src)).map(i => i.currentSrc || i.src),
  libraries: { framer_root: !!document.querySelector('#main [data-framer-root], [data-framer-hydrate-v2]'), next_flight: !!window.__next_f, channelio: typeof window.ChannelIO === 'function', kakao: typeof window.Kakao === 'object', cpl: typeof window.CPL === 'object', jquery: typeof window.jQuery === 'function' ? (window.jQuery.fn && window.jQuery.fn.jquery) : null, swiper: typeof window.Swiper === 'function', three: !!window.THREE || !!window.__THREE__, fullcalendar: typeof window.FullCalendar === 'object', gtag: typeof window.gtag === 'function', fbq: typeof window.fbq === 'function', lenis: !!window.Lenis || document.documentElement.classList.contains('lenis') },
  html_attrs: [...document.documentElement.attributes].map(a => a.name + '=' + a.value.slice(0,120)), body_class: document.body.className,
  scroll_behavior: getComputedStyle(document.documentElement).scrollBehavior,
};`);

const INTERACTION_WALK = W(`
  const vis = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display!=='none' && cs.visibility!=='hidden' && r.width>0 && r.height>0; };
  const fp = (el) => { const r = el.getBoundingClientRect(); return { root: __rootOf(el), tag:el.tagName.toLowerCase(), id: el.id || null, cls:(el.className&&el.className.toString?el.className.toString():'').trim().slice(0,100), text:(el.innerText||el.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,60), visible: vis(el), x: Math.round(r.left), y: Math.round(r.top+scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const items=[];
  $$('button, [role="button"]').forEach(el=>items.push({kind:'button', type: el.getAttribute('type'), disabled: !!el.disabled, aria_expanded: el.getAttribute('aria-expanded'), aria_controls: el.getAttribute('aria-controls'), aria_haspopup: el.getAttribute('aria-haspopup'), in_form: !!__closest(el, 'form'), ...fp(el)}));
  $$('input, textarea, select').forEach(el=>items.push({kind:'form-field', type:el.getAttribute('type')||el.tagName.toLowerCase(), name:el.getAttribute('name'), placeholder:el.getAttribute('placeholder'), in_form: !!__closest(el, 'form'), ...fp(el)}));
  $$('form').forEach(el=>items.push({kind:'form', action: el.getAttribute('action'), method: el.getAttribute('method'), ...fp(el)}));
  $$('[aria-expanded]').forEach(el=>items.push({kind:'disclosure', aria_expanded:el.getAttribute('aria-expanded'), ...fp(el)}));
  $$('[role="tab"],[role="tablist"],[role="tabpanel"]').forEach(el=>items.push({kind:'tab:'+el.getAttribute('role'), selected: el.getAttribute('aria-selected'), ...fp(el)}));
  $$('dialog,[role="dialog"],[role="menu"],[role="listbox"],[role="tooltip"],[role="switch"],[role="checkbox"],[role="radio"],[role="slider"],[role="combobox"],[aria-modal]').forEach(el=>items.push({kind:'role:'+(el.getAttribute('role')||el.tagName.toLowerCase()), open: el.open ?? null, ...fp(el)}));
  $$('details, summary').forEach(el=>items.push({kind:el.tagName.toLowerCase(), open: el.hasAttribute('open'), ...fp(el)}));
  $$('.swiper, .swiper-container, [class*="carousel"], [class*="slider"]').forEach(el => items.push({ kind: 'carousel-candidate', ...fp(el) }));
  $$('a[href^="#"], a[href^="javascript:"]').forEach(el => items.push({ kind: 'in-page-or-js-link', href: el.getAttribute('href'), ...fp(el) }));
  const handlerDivs = $$('body *').filter(e => { if (__closest(e, 'a,button,input,select,textarea,label,[role=button]')) return false; const cs = getComputedStyle(e); if (cs.cursor !== 'pointer') return false; const p = __parent(e); return !(p && getComputedStyle(p).cursor === 'pointer'); });
  handlerDivs.forEach(el => items.push({ kind: 'pointer-cursor-non-control', ...fp(el) }));
  $$('[onclick]').forEach(el => items.push({ kind: 'inline-onclick', onclick: el.getAttribute('onclick').slice(0, 160), ...fp(el) }));
  $$('canvas').forEach((el,i)=>items.push({kind:'canvas', canvas_idx:i, ...fp(el)}));
  const seen=new Set(); const uniq=[]; for(const it of items){ const k=JSON.stringify(it); if(!seen.has(k)){seen.add(k); uniq.push(it);} } return uniq;`);

const HEAD_WALK = `() => {
  const m = (sel, attr='content') => [...document.querySelectorAll(sel)].map(e => e.getAttribute(attr));
  return {
    lang: document.documentElement.getAttribute('lang'), html_attrs: [...document.documentElement.attributes].map(a => a.name + '=' + a.value.slice(0,120)), title: document.title,
    description: m('meta[name="description"]')[0] ?? null, canonical: m('link[rel="canonical"]','href'), robots: m('meta[name="robots"]'),
    og: [...document.head.querySelectorAll('meta[property^="og:"]')].map(e => [e.getAttribute('property'), e.getAttribute('content')]),
    twitter: [...document.head.querySelectorAll('meta[name^="twitter:"]')].map(e => [e.getAttribute('name'), e.getAttribute('content')]),
    icons: [...document.head.querySelectorAll('link[rel*="icon"],link[rel="manifest"],link[rel="apple-touch-icon"]')].map(e => ({ rel: e.getAttribute('rel'), href: e.getAttribute('href'), sizes: e.getAttribute('sizes'), type: e.getAttribute('type') })),
    viewport: m('meta[name="viewport"]'), theme_color: m('meta[name="theme-color"]'),
    jsonld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => { try { return JSON.parse(s.textContent); } catch { return { unparsable: s.textContent.slice(0, 200) }; } }),
    metas: [...document.head.querySelectorAll('meta')].map(e => Object.fromEntries([...e.attributes].map(a => [a.name, a.value.slice(0, 300)]))),
    links: [...document.head.querySelectorAll('link')].map(e => Object.fromEntries([...e.attributes].map(a => [a.name, a.value.slice(0, 300)]))),
    head_child_order: [...document.head.children].map(e => e.tagName.toLowerCase() + (e.getAttribute('rel') ? '[rel=' + e.getAttribute('rel') + ']' : e.getAttribute('name') ? '[name=' + e.getAttribute('name') + ']' : e.getAttribute('property') ? '[property=' + e.getAttribute('property') + ']' : e.getAttribute('src') ? '[src=' + e.getAttribute('src').slice(0, 80) + ']' : '')),
  };
}`;

const LINK_WALK = W(`
  const abs = (u) => { try { return new URL(u, location.href).href; } catch (e) { return null; } };
  const links = $$('a[href], area[href]').map(a => { const r = a.getBoundingClientRect(); const cs = getComputedStyle(a);
    return { root: __rootOf(a), href: a.getAttribute('href'), abs: abs(a.getAttribute('href')), target: a.getAttribute('target'), rel: a.getAttribute('rel'),
      text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\\s+/g,' ').trim().slice(0,80),
      visible: cs.display!=='none' && cs.visibility!=='hidden' && r.width>0 && r.height>0, x: Math.round(r.left), y: Math.round(r.top+scrollY), w: Math.round(r.width), h: Math.round(r.height) }; });
  const attrSignals = $$('[onclick],[data-href],[data-url],[data-redirect],[data-link],[formaction]').map(e => ({ root: __rootOf(e), tag: e.tagName.toLowerCase(), text: (e.innerText||'').trim().slice(0,60), attrs: [...e.attributes].filter(a => /^(onclick|data-href|data-url|data-redirect|data-link|formaction)$/.test(a.name)).map(a => a.name + '=' + a.value.slice(0,160)) }));
  const routerLinksNoHref = $$('a:not([href])').map(a => ({ root: __rootOf(a), text: (a.innerText||'').trim().slice(0,60), cls: (a.className||'').toString().slice(0,60) }));
  return { links, attrSignals, routerLinksNoHref };`);

const SIDE_EFFECT_WALK = W(`
  const vis = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display!=='none' && cs.visibility!=='hidden' && parseFloat(cs.opacity)>0 && r.width>0 && r.height>0; };
  const role = (host, href) => {
    if (!host) return /^mailto:/.test(href||'') ? 'mailto (RECORD-ONLY)' : /^tel:/.test(href||'') ? 'tel (RECORD-ONLY)' : /^#/.test(href||'') ? 'in-page-anchor' : /^javascript:/.test(href||'') ? 'javascript-void' : 'non-http';
    if (host === location.hostname) return /^\\/admin/i.test(new URL(href, location.href).pathname) ? 'same-origin:/admin (OUT OF SCOPE)' : 'same-origin';
    for (const [re, label] of ${JSON.stringify(CONTROLS.record_only_hosts)}) if (new RegExp(re).test(host)) return label;
    return 'external';
  };
  const out = { links: [], inputs: [], buttons: [], forms: $$('form').map(f => ({ root: __rootOf(f), action: f.getAttribute('action'), method: f.getAttribute('method') })), iframes: [], third_party_scripts: [], apply_controls: [] };
  for (const a of $$('a[href]')) { let host = null; try { const u = new URL(a.getAttribute('href'), location.href); host = /^https?:$/.test(u.protocol) ? u.hostname : null; } catch (e) {}
    out.links.push({ root: __rootOf(a), role: role(host, a.getAttribute('href')), host, href: (a.getAttribute('href')||'').slice(0,200), text: (a.innerText||'').replace(/\\s+/g,' ').trim().slice(0,60), visible: vis(a) }); }
  for (const i of $$('input, textarea, select')) out.inputs.push({ root: __rootOf(i), tag: i.tagName.toLowerCase(), type: i.getAttribute('type'), name: i.getAttribute('name'), placeholder: i.getAttribute('placeholder'), in_form: !!__closest(i, 'form'), visible: vis(i), policy: 'RECORD-ONLY (never typed into or submitted)' });
  for (const b of $$('button, [role="button"], input[type=submit]')) out.buttons.push({ root: __rootOf(b), text: (b.innerText||b.getAttribute('value')||b.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,60), type: b.getAttribute('type'), cls: (b.className||'').toString().slice(0,80), in_form: !!__closest(b, 'form'), visible: vis(b) });
  for (const f of $$('iframe')) { let host = null; try { host = new URL(f.getAttribute('src'), location.href).hostname; } catch (e) {} out.iframes.push({ root: __rootOf(f), host, src: (f.getAttribute('src')||'').slice(0,160), srcdoc: !!f.getAttribute('srcdoc'), visible: vis(f) }); }
  for (const s of document.querySelectorAll('script[src]')) { try { const h = new URL(s.src).hostname; if (h !== location.hostname) out.third_party_scripts.push(s.src.slice(0,160)); } catch (e) {} }
  for (const el of $$('a, button, [role=button]')) { const t = (el.innerText||'').replace(/\\s+/g,' ').trim(); if (new RegExp(${JSON.stringify(CONTROLS.apply_text_re)}, 'i').test(t) || new RegExp(${JSON.stringify(CONTROLS.apply_class_re)}, 'i').test(el.className||'')) { const r = el.getBoundingClientRect(); out.apply_controls.push({ root: __rootOf(el), tag: el.tagName.toLowerCase(), text: t.slice(0,60), href: el.getAttribute('href'), cls: (el.className||'').toString().slice(0,80), visible: vis(el), x: Math.round(r.left), y: Math.round(r.top+scrollY), w: Math.round(r.width), h: Math.round(r.height), outer: el.outerHTML.slice(0, 400), policy: 'RECORD-ONLY: never clicked (apply/login/inquiry/notify); click targets are hit-tested against this list in later passes' }); } }
  return out;`);

const VIEWPORT_EVIDENCE = `() => ({ innerWidth, innerHeight, document_client_width: document.documentElement.clientWidth, dpr: devicePixelRatio,
  media_matches: Object.fromEntries(${JSON.stringify(cfg.breakpoints.map((b) => [b.name, b.media]))}.map(([n,q]) => [n, matchMedia(q).matches])),
  hover_hover: matchMedia('(hover: hover)').matches, pointer_fine: matchMedia('(pointer: fine)').matches, pointer_coarse: matchMedia('(pointer: coarse)').matches, touch_points: navigator.maxTouchPoints,
  prefers_color_scheme_dark: matchMedia('(prefers-color-scheme: dark)').matches, reduced_motion: matchMedia('(prefers-reduced-motion: reduce)').matches })`;

const FONT_WALK = W(`
  const faces = [];
  const scan = (rules, sheetHref, root) => { for (const r of rules) { try {
    if (r.constructor.name === 'CSSFontFaceRule') { const st = r.style;
      faces.push({ root, family: st.getPropertyValue('font-family').replace(/["']/g,'').trim(), weight: st.getPropertyValue('font-weight'), style: st.getPropertyValue('font-style'),
        display: st.getPropertyValue('font-display'), unicode_range: st.getPropertyValue('unicode-range'), src: st.getPropertyValue('src'), sheet: sheetHref }); continue; }
    if (r.cssRules) scan(r.cssRules, sheetHref, root);
  } catch (e) {} } };
  for (const { sh, root } of __sheets()) { let rr; try { rr = sh.cssRules; } catch (e) { continue; } if (rr) scan(rr, sh.href || 'inline', root); }
  const loaded = []; try { document.fonts.forEach(f => loaded.push({ family: f.family.replace(/["']/g,''), weight: f.weight, style: f.style, status: f.status, unicodeRange: (f.unicodeRange||'').slice(0,80) })); } catch (e) {}
  const used = {}; $$('body *').forEach(e => { if ([...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim())) { const cs = getComputedStyle(e); const k = cs.fontFamily + '|' + cs.fontWeight + '|' + cs.fontStyle; used[k] = (used[k]||0)+1; } });
  return { font_face_rules: faces, document_fonts: loaded, used_by_text_nodes: used };`);

const STYLESHEET_WALK = W(`return {
  links: $$('link[rel~="stylesheet"], link[rel="preload"][as="style"]').map(l => ({ root: __rootOf(l), href: l.href, rel: l.getAttribute('rel'), media: l.getAttribute('media') })),
  inline_styles: $$('style').map((s, i) => ({ idx: i, root: __rootOf(s), id: s.id || null, attrs: [...s.attributes].map(a => a.name + '=' + a.value.slice(0,60)), bytes: (s.textContent||'').length, in_head: s.parentElement === document.head, text: s.textContent.slice(0, 200000) })),
  adopted_by_root: __roots().map((r) => ({ root: __rootName(r), adopted: (r.adoptedStyleSheets || []).length })),
};`);

// hover-capable elements: every rule whose selector contains :hover (incl. nested & rules and rules inside shadow
// stylesheets, matched within that same root). Static evidence only — nothing is hovered.
const HOVER_RULES = W(`
  const rules = [];
  const resolve = (sel, parent) => !parent ? sel : sel.includes('&') ? sel.split(',').map((x) => x.replace(/&/g, parent)).join(',') : parent + ' ' + sel;
  const scan = (rs, media, parent, root) => { for (const r of rs) { try {
    const isStyle = r.constructor.name === 'CSSStyleRule';
    const full = isStyle ? resolve(r.selectorText, parent) : parent;
    if (isStyle && full.includes(':hover') && r.style && r.style.length) rules.push({ root, selector: full.slice(0, 200), media, decl: r.style.cssText.slice(0, 200) });
    if (r.cssRules && r.cssRules.length) scan(r.cssRules, r.media ? r.media.mediaText : (r.conditionText || media), full, root);
  } catch (e) {} } };
  for (const { sh, root } of __sheets()) { let rr; try { rr = sh.cssRules; } catch (e) { continue; } if (rr) scan(rr, null, null, root); }
  const rootByName = Object.fromEntries(__roots().map((r) => [__rootName(r), r]));
  const matched = new Map();
  for (const r of rules) { const base = r.selector.replace(/:hover/g, '').replace(/:host\\(([^)]*)\\)/g, '$1').replace(/:host/g, '').replace(/:where\\(\\)|:is\\(\\)/g, '').replace(/::?(before|after|placeholder|marker)/g, '').trim() || '*'; let els = []; try { els = [...(rootByName[r.root] || document).querySelectorAll(base)]; } catch (e) { continue; }
    for (const e of els) { const b = e.getBoundingClientRect(); if (!b.width || !b.height) continue; if (!matched.has(e)) matched.set(e, []); if (matched.get(e).length < 4) matched.get(e).push(r.selector.slice(0, 120)); } }
  const elems = [...matched.entries()].slice(0, 400).map(([e, sels]) => { const b = e.getBoundingClientRect(); return { root: __rootOf(e), tag: e.tagName.toLowerCase(), cls: (e.className||'').toString().slice(0,100), text: (e.innerText||e.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,50), y: Math.round(b.top+scrollY), x: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height), selectors: sels }; });
  return { hover_rule_count: rules.length, hover_rules_by_root: rules.reduce((a, r) => { a[r.root] = (a[r.root] || 0) + 1; return a; }, {}), hover_rules_sample: rules.slice(0, 120), hover_capable_elements: elems, hover_capable_count: matched.size };`);

// time-dependent surfaces: countdown text (D-N / D-DAY / 마감), dates near "today", disabled apply controls
const TIME_DEP = W(`
  const hits = [];
  for (const el of $$('body *')) { if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue; const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim(); if (!own) continue;
    if (/\\bD-(\\d+|DAY)\\b|접수\\s*마감|마감\\s*임박|모집\\s*(중|마감)|남음|days? left/i.test(own)) { const r = el.getBoundingClientRect(); hits.push({ root: __rootOf(el), tag: el.tagName.toLowerCase(), cls: (el.className||'').toString().slice(0,80), text: own.slice(0, 80), visible: r.width > 0 && r.height > 0, y: Math.round(r.top + scrollY) }); } }
  return { date_pin: window.__datePin || null, page_now: new Date().toISOString(), countdown_like: hits.slice(0, 60), disabled_buttons: $$('button[disabled]').map((b) => ({ root: __rootOf(b), text: (b.innerText||'').trim().slice(0,40), cls: (b.className||'').toString().slice(0,60) })) };`);

function dumpDom(page) {
  return page.evaluate(() => {
    const roots = []; const walk = (r) => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } }; walk(document);
    const attrs = [...document.documentElement.attributes].map((a) => ` ${a.name}="${a.value.replace(/"/g, '&quot;')}"`).join('');
    let inner = null, method = 'getHTML+shadowRoots';
    try { inner = document.documentElement.getHTML({ shadowRoots: roots }); } catch (e) { method = 'outerHTML (getHTML unavailable: ' + String(e).slice(0, 80) + ')'; }
    const full = inner == null ? document.documentElement.outerHTML : `<html${attrs}>${inner}</html>`;
    return { full: '<!DOCTYPE html>\n' + full, light: '<!DOCTYPE html>\n' + document.documentElement.outerHTML, method, shadow_roots: roots.length };
  });
}

const PROG = path.join(HD, '.progress'); fs.mkdirSync(PROG, { recursive: true });
let CUR = {};
const mark = (job, stage) => { try { fs.appendFileSync(path.join(PROG, `${job.vp.name}__${job.route.slug}.txt`), `${new Date().toISOString()} ${stage}\n`); } catch {} };
async function runJob(browser, job, workerId) {
  const { route, vp } = job;
  mark(job, 'start');
  const tier = process.env.FORCE_TIER && process.env.HD_DIR ? process.env.FORCE_TIER : route.tier; // FORCE_TIER only for TRIAL dirs
  const outDir = path.join(HD, vp.name, route.slug);
  const want = ARTIFACTS[tier];
  try {
    const jm = JSON.parse(fs.readFileSync(path.join(outDir, 'job-meta.json'), 'utf8'));
    if (process.env.NO_RESUME !== '1' && jm.capture_run_id === CAPTURE_RUN_ID && (jm.capture_errors || []).length === 0 && !jm.invalidated && jm.tier === tier && want.every((a) => { try { return fs.statSync(path.join(outDir, a)).size > 0; } catch { return false; } })) return 'skipped';
  } catch {}
  const ctx = await newGuardedContext(browser, { label: `extract:${vp.name}:${route.slug}`, viewport: { width: vp.width, height: vp.height }, ...cfg.context_options, ...(vp.context_options || {}) });
  await ctx.addInitScript(FREEZE_CLOCK_INIT); await ctx.addInitScript(INIT_PINS);
  const gst = await assertGuardFires(ctx);
  const page = await ctx.newPage();
  const trap = trapNetworkFailures(page);
  const net = []; let docHeaders = null, docStatus = null; const bodyJobs = [];
  page.on('response', (res) => { try {
    const req = res.request(); const u = res.url(); if (!/^https?:/.test(u)) return; const h = res.headers();
    const isDoc = req.resourceType() === 'document' && req.frame() === page.mainFrame();
    if (isDoc && !docHeaders) { docHeaders = h; docStatus = res.status(); }
    const rec = { url: u, method: req.method(), status: res.status(), type: req.resourceType(), content_type: (h['content-type'] || '').split(';')[0], frame: req.frame() === page.mainFrame() ? 'main' : 'sub' };
    net.push(rec);
    let host = ''; try { host = new URL(u).hostname; } catch {}
    if ((host === HOST && /^(script|stylesheet|document|fetch|xhr)$/.test(req.resourceType())) || (host === 'inblog.ai' && /\/api\/public\/reader-css\//.test(u))) bodyJobs.push(res.body().then((b) => { rec.body_sha256 = sha256(b); rec.body_bytes = b.length; }).catch(() => { rec.body_sha256 = null; }));
  } catch {} });
  const t0 = Date.now(); const captureErrors = [];
  let resp = null;
  const invalidateJob = async (why) => { job.lastFail = String(why); wipeJobDir(outDir); writeJson(path.join(outDir, 'job-meta.json'), { capture_run_id: CAPTURE_RUN_ID, captured_at: new Date().toISOString(), route: route.path, slug: route.slug, tier, viewport: vp.name, invalidated: true, timeout_class: job.timeoutClass || null, capture_errors: [{ step: 'network', error: String(why).slice(0, 400) }], failed_requests: trap.fails.slice(0, 10) }); try { await ctx.close(); } catch {} return 'netfail'; };
  const expectStatus = route.expect_status || (route.kind === '404-document' ? 404 : 200);
  CUR[workerId] = { ctx, job }; mark(job, 'goto');
  if (STALL_TEST_SLUGS.has(route.slug)) { if (process.env.STALL_TEST === 'neterr') return invalidateJob('goto: Error: page.goto: net::ERR_NETWORK_CHANGED (STALL_TEST, no navigation made)'); if (process.env.STALL_TEST === 'hang') await new Promise(() => {}); return invalidateJob('goto: TimeoutError: page.goto: Timeout 90000ms exceeded. (STALL_TEST, no navigation made)'); }
  try { resp = await gotoLive(page, ORIGIN + route.path, { purpose: 'extract', bp: vp.name, tier, capture_run_id: CAPTURE_RUN_ID }); } catch (e) { return invalidateJob('goto: ' + String(e).slice(0, 300)); }
  if (!resp || resp.status() !== expectStatus) { if (resp) job.httpStatusFail = resp.status(); return invalidateJob(`document status ${resp && resp.status()} (expected ${expectStatus})`); } // rdea M4.2: remembered for the run's exit code
  let docBody = null; try { docBody = await resp.body(); } catch {}
  let animLoad = null, animScroll = null, appearAtLoad = null;
  if (tier === 'full') {
    try { appearAtLoad = await page.evaluate(eval(APPEAR_CENSUS)); } catch (e) { captureErrors.push({ step: 'appear-at-load', error: String(e).slice(0, 160) }); }
    try { await page.waitForTimeout(1500); animLoad = await page.evaluate(eval(ANIM_SNAPSHOT)); } catch (e) { captureErrors.push({ step: 'anim-load', error: String(e).slice(0, 160) }); }
    try { await page.evaluate(async () => { const h = window.__scrollH(); for (let y = 0; y < h; y += 300) { window.__scrollToY(y); await new Promise((r) => setTimeout(r, 110)); } }); await page.waitForTimeout(400); animScroll = await page.evaluate(eval(ANIM_SNAPSHOT)); await page.evaluate(() => window.__scrollToY(0)); } catch (e) { captureErrors.push({ step: 'anim-scroll', error: String(e).slice(0, 160) }); }
  }
  mark(job, 'settle');
  let settled = null;
  const rp = (cfg.settle_contract.route_pins || {})[route.path] || {};
  if (route.kind === '404-document') {
    try { settled = await settle(page, process.env.SETTLE_404 === 'full' ? { variantPins: [], moverExclude: '' } : { light: true, moverExclude: '' }); } catch (e) { captureErrors.push({ step: 'settle-404', error: String(e).slice(0, 200) }); }
  } else {
    try { settled = await settle(page, tier === 'full' ? { variantPins: rp.variantPins || [], moverExclude: rp.moverExclude || '' } : { light: true, moverExclude: rp.moverExclude || '' }); } catch (e) { captureErrors.push({ step: 'settle', error: String(e).slice(0, 200) }); }
    if (settled && settled.variantsHeld === false) captureErrors.push({ step: 'variants-held', error: 'R11-3 aligned variant did not hold through the freeze: ' + JSON.stringify(settled.variants) });
  }
  if (trap.fails.length) return invalidateJob(trap.fails.length + ' failed request(s) before write: ' + JSON.stringify(trap.fails.slice(0, 3)));
  if (captureErrors.some((c) => isNetworkError(c.error))) return invalidateJob('network error during load/settle: ' + JSON.stringify(captureErrors));
  wipeJobDir(outDir);
  let domInfo = null;
  try { const d = await dumpDom(page); const strip = (h) => h.replace(/ data-x-appear-idx="\d+"/g, ''); d.full = strip(d.full); d.light = strip(d.light); /* 068: harness marker removed from the serialized DOM */ fs.writeFileSync(path.join(outDir, 'dom.html'), d.full); fs.writeFileSync(path.join(outDir, 'dom-light.html'), d.light); domInfo = { method: d.method, shadow_roots: d.shadow_roots, full_bytes: d.full.length, light_bytes: d.light.length }; } catch (e) { captureErrors.push({ step: 'dom', error: String(e).slice(0, 200) }); }
  const step = async (name, src) => { mark(job, name); try { const v = await page.evaluate(eval(src)); if (name === 'text-content.json' && v && v.box_table) { writeJson(path.join(outDir, 'box-table.json'), v.box_table); delete v.box_table; } writeJson(path.join(outDir, name), v); return v; } catch (e) { captureErrors.push({ step: name, error: String(e).slice(0, 200) }); return null; } };
  const text = await step('text-content.json', TEXT_WALK);
  // CAN-FAIL CONTROL: same walker, piercing OFF
  try { const un = await page.evaluate(eval(TEXT_WALK_UNPIERCED)); writeJson(path.join(outDir, 'shadow-pierce-proof.json'), { shadow_roots: text ? text.shadow_roots : null, pierced: text ? { rows: text.rows.length, chars: text.chars, rows_in_shadow: text.rows.filter((r) => r.root !== 'document').length } : null, unpierced: { rows: un.rows.length, chars: un.chars }, unpierced_over_pierced_chars: text && text.chars ? +(un.chars / text.chars).toFixed(4) : null, note: 'the unpierced walk is the can-fail control: on a page whose content lives in a shadow root it must be near-empty' }); } catch (e) { captureErrors.push({ step: 'shadow-pierce-proof.json', error: String(e).slice(0, 200) }); }
  await step('assets.json', ASSET_WALK);
  await step('head.json', HEAD_WALK);
  await step('links.json', LINK_WALK);
  await step('time-dependent.json', TIME_DEP);
  let tree = null;
  if (tier === 'full') {
    try { const c = await page.evaluate(eval(CSSOM_WALK)); fs.writeFileSync(path.join(outDir, 'cssom.css'), c.css); } catch (e) { captureErrors.push({ step: 'cssom.css', error: String(e).slice(0, 120) }); }
    await step('inline-svgs.json', SVG_WALK);
    await step('inline-transforms.json', INLINE_TRANSFORMS);
    let appearAfter = null; try { appearAfter = await page.evaluate(eval(APPEAR_AFTER)); } catch (e) { captureErrors.push({ step: 'appear-after', error: String(e).slice(0, 160) }); }
    writeJson(path.join(outDir, 'framer-animations.json'), { platform_note: ((cfg.extract && cfg.extract.platform_notes) || {})[route.app] || (route.app === 'framer' ? 'Framer: appear_initial_at_load = elements whose inline style starts hidden/offset before any scroll; appear_after_settle = their computed state in the captured DOM (END state expected). WAAPI snapshots at load+1.5s and after an instant 300px/110ms scroll pass. (generic note; set extract.platform_notes.framer for measured detail)' : `${route.app || 'app'}: no Framer appear; WAAPI snapshots only.`),  appear_initial_at_load: appearAtLoad, appear_after_settle: appearAfter ? { count: appearAfter.length, still_opacity_0: appearAfter.filter((a) => parseFloat(a.opacity) < 0.05).length, elements: appearAfter.slice(0, 600) } : null, at_load: animLoad, after_scroll_pass: animScroll, after_settle_running: settled ? settled.runningAnimations : null });
    await step('classifier.json', CLASSIFIER);
    await step('canvas-detail.json', CANVAS_DETAIL);
    await step('interactions.json', INTERACTION_WALK);
    await step('side-effects.json', SIDE_EFFECT_WALK);
    { const ve = await page.evaluate(eval(VIEWPORT_EVIDENCE)).catch((e) => { captureErrors.push({ step: 'viewport-evidence.json', error: String(e).slice(0, 160) }); return null; }); const vv = await page.evaluate(eval(VARIANT_EVIDENCE)).catch(() => null); if (ve) writeJson(path.join(outDir, 'viewport-evidence.json'), { ...ve, framer_variants: vv }); }
    await step('fonts.json', FONT_WALK);
    await step('stylesheets.json', STYLESHEET_WALK);
    await step('hover-rules.json', HOVER_RULES);
    tree = await step('computed-styles-tree.json', TREE_WALK);
    if (settled) writeJson(path.join(outDir, 'settled-state.json'), settled);
    if (tree) {
      writeJson(path.join(outDir, 'summary.json'), {
        route: route.path, slug: route.slug, viewport: vp.name, viewport_px: vp.width, doc_height: tree.doc_height, shadow_roots: tree.shadow_roots, capture_run_id: CAPTURE_RUN_ID,
        section_order: tree.tree.map((t) => t.name),
        section_heights: Object.fromEntries(tree.tree.map((t, i) => [`${i}:${t.name}`, t.styles.height])),
        per_section: tree.tree.map((t) => ({ name: t.name, root: t.root, tag: t.tag, viewport_box: { w: t.styles.width, h: t.styles.height, top: t.styles.top, left: t.styles.left }, section_height_px: t.styles.height,
          background: t.styles.background, background_image: t.styles.background_image, padding_px: t.styles.padding, gap_px: t.styles.gap, display: t.styles.display, font_family: t.styles.font_family, font_size: t.styles.font_size, border_radius: t.styles.border_radius, box_shadow: t.styles.box_shadow,
          text_rows: text ? text.rows.filter((r) => r.y_abs >= t.styles.top && r.y_abs < t.styles.top + t.styles.height).length : null,
          headings: text ? text.rows.filter((r) => /^h[1-4]$/.test(r.tag) && r.y_abs >= t.styles.top && r.y_abs < t.styles.top + t.styles.height).map((r) => r.text.slice(0, 80)) : null })),
        flattened_wrappers: tree.flattened_wrappers, overlays: tree.overlays, design_tokens: tree.tokens,
      });
    }
  } else {
    { const ve = await page.evaluate(eval(VIEWPORT_EVIDENCE)).catch((e) => { captureErrors.push({ step: 'viewport-evidence.json', error: String(e).slice(0, 160) }); return null; }); const vv = await page.evaluate(eval(VARIANT_EVIDENCE)).catch(() => null); if (ve) writeJson(path.join(outDir, 'viewport-evidence.json'), { ...ve, framer_variants: vv }); }
  }
  let shot = null; mark(job, 'shot');
  if (tier === 'full') { try { const s = await shootAuto(page, { path: path.join(outDir, 'fullpage.png') }); shot = { w: s.width, h: s.height, attempts: s.attempts, mode: s.mode, chunks: s.chunks || 1, capture_transform: s.capture_transform || null }; } catch (e) { captureErrors.push({ step: 'fullpage.png', error: String(e).slice(0, 300) }); } }
  mark(job, 'bodies');
  await Promise.race([Promise.all(bodyJobs), new Promise((r) => setTimeout(r, 20000))]);
  for (const r of net) if (r.body_sha256 === undefined && ((() => { try { const h = new URL(r.url).hostname; return (h === HOST && /^(script|stylesheet|document|fetch|xhr)$/.test(r.type)) || (h === 'inblog.ai' && /\/api\/public\/reader-css\//.test(r.url)); } catch { return false; } })())) r.body_sha256 = 'pending';
  writeJson(path.join(outDir, 'network.json'), { document_status: docStatus, document_headers: docHeaders, document_body_sha256: docBody ? sha256(docBody) : null, responses: net, guard_beacons: await page.evaluate(() => window.__guardBeacons || []).catch(() => null) });
  if (trap.fails.length) return invalidateJob(trap.fails.length + ' failed request(s) during extraction: ' + JSON.stringify(trap.fails.slice(0, 3)));
  const jobMeta = { browser_version: browser.version(), browser_headless_shell_revision: PW_SHELL_REV, playwright_version: PW_VERSION, net_failed_requests: 0, net_aborted_benign: trap.aborted.length, capture_run_id: CAPTURE_RUN_ID, captured_at: new Date().toISOString(), route: route.path, slug: route.slug, kind: route.kind, family: route.family, tier, viewport: vp.name, viewport_px: vp.width,
    worker: workerId, ms: Date.now() - t0, guard_selftest_pass: gst.pass, document_status: docStatus ?? (resp ? resp.status() : null), document_body_sha256: docBody ? sha256(docBody) : null, reference_token: docBody ? referenceToken(docBody.toString('utf8')) : null,
    dom: domInfo, dom_sha256: domInfo ? sha256(fs.readFileSync(path.join(outDir, 'dom.html'))) : null,
    same_origin_asset_shas: Object.fromEntries(net.filter((r) => { try { return new URL(r.url).hostname === HOST && /^(script|stylesheet)$/.test(r.type); } catch { return false; } }).map((r) => [r.url, r.body_sha256 || null])),
    app: route.app, third_party_hosts_contacted: [...new Set(net.map((r) => { try { return new URL(r.url).hostname; } catch { return null; } }).filter((h) => h && h !== HOST))].sort(),
    settle_summary: settled ? { version: settled.settle_version, light: tier !== 'full', scrollHeight: settled.scrollHeight, shadowRoots: settled.shadowRoots, runningAnimations: settled.runningAnimations, runningAnimations_documentOnly: settled.runningAnimations_documentOnly, lowOpacityElements: settled.lowOpacityElements, lazyPending: settled.lazyPending, lazyPendingRendered: settled.lazyPendingRendered, lazy_wait: settled.lazy_wait, newDateAtSettle: settled.newDateAtSettle, canvas_redraw: settled.canvas_redraw, pinned: settled.pinned.pinnedByPriorState, movers: (settled.pinned.movers || []).length, css_guard: settled.css_restart_guard } : null,
    fullpage: shot, text_rows: text ? text.rows.length : null, capture_errors: captureErrors };
  writeJson(path.join(outDir, 'job-meta.json'), jobMeta);
  await ctx.close();
  return captureErrors.length ? 'error' : 'ok';
}

if (process.env.CHECK_ONLY === '1') {
  for (const [n, src] of Object.entries({ APPEAR_CENSUS, APPEAR_AFTER, VARIANT_EVIDENCE, CSSOM_WALK, ASSET_WALK, SVG_WALK, TEXT_WALK, TEXT_WALK_UNPIERCED, TREE_WALK, INLINE_TRANSFORMS, ANIM_SNAPSHOT, CANVAS_DETAIL, CLASSIFIER, INTERACTION_WALK, HEAD_WALK, LINK_WALK, SIDE_EFFECT_WALK, VIEWPORT_EVIDENCE, FONT_WALK, STYLESHEET_WALK, HOVER_RULES, TIME_DEP })) { try { eval(src); } catch (e) { console.error('SYNTAX', n, e.message); process.exitCode = 1; } }
  console.log('walkers parsed; jobs', JOBS.length); process.exit(process.exitCode || 0);
}
async function main() {
  const lock = path.join(HD, '.extract.lock');
  if (fs.existsSync(lock)) { const held = JSON.parse(fs.readFileSync(lock, 'utf8')); let alive = false; try { process.kill(held.pid, 0); alive = true; } catch {} if (alive) { console.error(`REFUSING: ${lock} held by ${held.pid}`); process.exit(3); } }
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, started_at: new Date().toISOString() }));
  const release = () => { try { fs.unlinkSync(lock); } catch {} };
  process.on('exit', release); for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { release(); process.exit(130); });
  { const rs = JSON.parse(fs.readFileSync(RUN_STATE_PATH, 'utf8')); rs.invocations.push({ started_at: new Date().toISOString(), pid: process.pid, jobs_queued: JOBS.length, bps: BPS, tier: TIER, only: ONLY, exclude: EXCLUDE ? [...EXCLUDE] : null, jobs_file: process.env.JOBS_FILE || null, no_resume: process.env.NO_RESUME === '1' }); fs.writeFileSync(RUN_STATE_PATH, JSON.stringify(rs, null, 2)); }
  await assertNetworkUp('extract-dom');
  console.log(`run ${CAPTURE_RUN_ID} jobs=${JOBS.length} workers=${WORKERS} out=${path.relative(ROOT, HD)}`);
  if (NO_FULL_WARNING) console.warn(NO_FULL_WARNING);
  let browser = await launchBrowser(); // rdea: guard-forcing launcher (same args)
  let sinceLaunch = 0, active = 0, idx = 0; const tally = { ok: 0, error: 0, skipped: 0, netfail: 0 }; const failures = []; const statusFails = new Map(); let consecNet = 0, abortRun = null, stallAbort = null; const consecStall = {};
  const relaunchIfNeeded = async () => { if (sinceLaunch >= 30 && active === 0) { try { await browser.close(); } catch {} browser = await launchBrowser(); sinceLaunch = 0; } };
  const worker = async (w) => {
    while (true) {
      if (idx >= JOBS.length || abortRun || stallAbort) break;
      const job = JOBS[idx++];
      while (sinceLaunch >= 30 && active > 0) await new Promise((r) => setTimeout(r, 200));
      await relaunchIfNeeded();
      active++; sinceLaunch++;
      // 067: per-job wall-clock limit (MEASURED: one cheap job hung > 4 min with no error, stalling both workers via the
      // relaunch barrier). On timeout the job's context is closed and the job is recorded as an error (resume redoes it).
      const LIMIT = +process.env.JOB_LIMIT_TEST || (job.route.tier === 'full' ? 420000 : 180000);
      let to; const timeout = new Promise((_, rej) => { to = setTimeout(() => rej(new Error('JOB TIMEOUT ' + LIMIT + ' ms')), LIMIT); });
      let res; try { res = await Promise.race([runJob(browser, job, w), timeout]); } catch (e) {
        if (/JOB TIMEOUT/.test(String(e))) { job.lastFail = String(e); try { await CUR[w] && CUR[w].ctx.close(); } catch {} mark(job, 'TIMEOUT'); try { const od = path.join(HD, job.vp.name, job.route.slug); fs.mkdirSync(od, { recursive: true }); writeJson(path.join(od, 'job-meta.json'), ({ capture_run_id: CAPTURE_RUN_ID, route: job.route.path, slug: job.route.slug, tier: job.route.tier, viewport: job.vp.name, capture_errors: [{ step: 'timeout', error: String(e) }], progress: fs.readFileSync(path.join(PROG, `${job.vp.name}__${job.route.slug}.txt`), 'utf8').split('\n').slice(-6) })); } catch {} } res = isNetworkError(e) ? 'netfail' : 'error'; failures.push(`${job.vp.name}/${job.route.slug}: ${String(e).slice(0, 160)}`);
        try { const att = path.join(HD, '.attempts'); fs.mkdirSync(att, { recursive: true }); fs.appendFileSync(path.join(att, `${job.vp.name}__${job.route.slug}.jsonl`), JSON.stringify({ written_at: new Date().toISOString(), thrown: true, meta: { capture_run_id: CAPTURE_RUN_ID, route: job.route.path, slug: job.route.slug, viewport: job.vp.name, capture_errors: [{ step: 'thrown', error: String(e).slice(0, 400) }] } }) + '\n'); } catch {} }
      clearTimeout(to);
      if ((res === 'netfail' || res === 'error') && isTimeoutFail(job.lastFail)) {
        const c = await classifyTimeout(); job.timeoutClass = c;
        const tpl = job.route.family || job.route.slug;
        try { const mp = path.join(HD, job.vp.name, job.route.slug, 'job-meta.json'); const jm = JSON.parse(fs.readFileSync(mp, 'utf8')); jm.timeout_class = c; writeJson(mp, jm); } catch {}
        fs.appendFileSync(path.join(HD, '.progress', 'timeout-classes.jsonl'), JSON.stringify({ job: `${job.vp.name}/${job.route.slug}`, template: tpl, fail: String(job.lastFail).slice(0, 160), ...c }) + '\n');
        console.log(`  timeout classified ${c.class} (neutral ${c.neutral}, origin ${c.origin}) template=${tpl}`);
        if (c.class === 'PAGE_STALL') { res = 'error'; consecStall[tpl] = (consecStall[tpl] || 0) + 1; if (consecStall[tpl] >= 3 && !stallAbort) { stallAbort = `3 consecutive PAGE_STALL on template ${tpl} (last ${job.vp.name}/${job.route.slug})`; console.error('ABORTING RUN: ' + stallAbort); } }
        else res = 'netfail';
      } else if (res === 'netfail' && /ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED/.test(String(job.lastFail || ''))) {
        const c = { at: new Date().toISOString(), class: 'LOCAL_NET', error_name: (String(job.lastFail).match(/ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED/) || [])[0], source: 'browser net error' };
        job.timeoutClass = c;
        try { const mp = path.join(HD, job.vp.name, job.route.slug, 'job-meta.json'); const jm = JSON.parse(fs.readFileSync(mp, 'utf8')); jm.timeout_class = c; writeJson(mp, jm); } catch {}
        fs.appendFileSync(path.join(HD, '.progress', 'timeout-classes.jsonl'), JSON.stringify({ job: `${job.vp.name}/${job.route.slug}`, template: job.route.family || job.route.slug, fail: String(job.lastFail).slice(0, 160), ...c }) + '\n');
        console.log(`  net error classified LOCAL_NET (${c.error_name})`);
      } else if (res === 'ok') consecStall[job.route.family || job.route.slug] = 0;
      // rdea M4.2: a job whose document answered another status than expected (route kind '404-document' -> 404, else 200)
      { const k = `${job.vp.name}/${job.route.slug}`; if (job.httpStatusFail) { statusFails.set(k, job.httpStatusFail); delete job.httpStatusFail; } else if (res === 'ok') statusFails.delete(k); }
      if (res === 'netfail') { consecNet++; failures.push(`${job.vp.name}/${job.route.slug} NETFAIL`); if (consecNet >= 3) { abortRun = `3 consecutive network failures (last ${job.vp.name}/${job.route.slug})`; console.error('ABORTING RUN: ' + abortRun); } } else if (res !== 'skipped') consecNet = 0;
      active--; tally[res]++;
      if (res === 'error') failures.push(`${job.vp.name}/${job.route.slug}`);
      const n = tally.ok + tally.error + tally.skipped + tally.netfail;
      if (res !== 'skipped' || n % 50 === 0) console.log(`[${n}/${JOBS.length}] w${w} ${res} ${job.vp.name} ${job.route.slug} ${new Date().toISOString().slice(11, 19)}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, (_, i) => worker(i)));
  await browser.close();
  if (statusFails.size) { // rdea M4.2 (approved): exit 6 takes precedence over the network abort, which 3 such jobs in a row also trigger
    const list = [...statusFails].map(([k, s]) => `${k} HTTP ${s}`);
    console.error(`rdea capture: 원본 문서가 기대와 다른 HTTP 상태로 응답한 작업 ${list.length}개 — 이 작업들의 캡처는 무효입니다 (job-meta.json invalidated:true). 예: ${list.slice(0, 5).join(' | ')}\n라우트·설정 URL을 확인하세요. 오류 페이지를 일부러 캡처하려면 그 라우트를 kind "404-document"(또는 expect_status)로 둡니다. 종료 코드 6.`);
    if (abortRun) console.error(`RUN ABORTED (network): ${abortRun}`);
    process.exit(6);
  }
  if (abortRun) { console.error(`RUN ABORTED (network): ${abortRun}`); process.exit(4); }
  if (stallAbort) { console.error(`RUN ABORTED (page stall): ${stallAbort}`); process.exit(5); }
  console.log(`DONE ${JSON.stringify(tally)} failures=${failures.length} ${failures.slice(0, 10).join(' | ')} guard=${JSON.stringify(guardStats().aborted_by_host_method_type)}`);
  if (NO_FULL_WARNING) console.warn(NO_FULL_WARNING);
  // rdea M4.3 (approved): a run with failed jobs is not a successful capture. netfail -> 4 (network, as the abort),
  // error -> 2 (as capture-local's failed jobs). The failed jobs' job-meta.json carry the reason; resume redoes them.
  if (tally.netfail) { console.error(`rdea capture: 네트워크 실패로 캡처하지 못한 작업 ${tally.netfail}개 — 다시 실행하면 그 작업만 다시 합니다. 종료 코드 4.`); process.exit(4); }
  if (tally.error) { console.error(`rdea capture: 실패한 작업 ${tally.error}개 (${failures.slice(0, 5).join(' | ')}) — 이유는 각 작업의 job-meta.json. 종료 코드 2.`); process.exit(2); }
}
main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(isNetworkError(e) ? 4 : 1); });
