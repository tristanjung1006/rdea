#!/usr/bin/env node
import { writeFileSync } from 'fs';
import { args, die, breakpoint, viewportOf, baseOf, join, outDir, openContext, nav, finish, launchBrowser } from './common.mjs';
import { attach, armPage, requireConsent, attachStats } from './attach.mjs';
const routeSlug=(r)=>r==='/'?'home':r.replace(/\W+/g,'_').replace(/^_|_$/g,'');

const { opt, has } = args();
const SIDE = opt('side', 'live'), ROUTE = opt('route', '/'), BP = breakpoint(opt('bp'));
const MAX_HOVER = parseInt(opt('max-hover', '60'), 10), DO_HOVER = !has('no-hover'), DO_SCROLL = !has('no-scroll');
const URL_T = join(baseOf(SIDE), ROUTE); const OUT = outDir(opt('out'), `source/public-artifacts/state-space/${SIDE}-${BP.name}-${routeSlug(ROUTE)}`); const CDP = opt('cdp', null); const MAX = parseInt(opt('max', '40'), 10);
if (CDP) { if (SIDE !== 'live') die('--cdp 는 --side live 에서만 씁니다.'); requireConsent(has, 'extract-state-space --cdp'); }
const ORIGIN = new URL(URL_T).origin;
// rdea M4.13 (approved): Korean skip words, matched as substrings (no \b: it is ASCII-only); English list unchanged
const ACTION_RE = /\b(create|delete|remove|send|submit|save|pay|buy|checkout|upgrade|subscribe|invite|logout|sign\s?out|disconnect|revoke|archive|publish|deploy|confirm|cancel|approve|reject|trash|leave|reset|clear|import|export)\b|(?:신청|가입|구독|알림|결제|구매|삭제|탈퇴|제출)/i;

let browser, ctx;
if (CDP) { ({ browser, ctx } = await attach(CDP)); }
else { browser = await launchBrowser(); ctx = await openContext(browser, SIDE, { label: `state-space:${BP.name}:${ROUTE}`, viewport: viewportOf(BP), deviceScaleFactor: 1 }); }

const page = await ctx.newPage();
if (CDP) await armPage(page);
await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 60000, purpose: 'extract-state-space' });
await page.waitForTimeout(1500);

// inventory interactive candidates (visible), classify text+type, flag action/nav
const candidates = await page.evaluate((ACTION_SRC) => {
  const ACT = new RegExp(ACTION_SRC, 'i');
  const vis = (el) => { const c = getComputedStyle(el); if (c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)===0) return false; const r = el.getBoundingClientRect(); return r.width>2&&r.height>2; };
  const sel = 'button,[role="button"],[role="tab"],[aria-expanded],[data-state],[onclick],summary,[class*="tab"],[class*="accordion"],[class*="toggle"],[class*="filter"],[role="switch"],[role="menuitem"]';
  const seen = new Set(); const out = [];
  document.querySelectorAll(sel).forEach((el, i) => {
    if (!vis(el)) return;
    const text = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 50);
    const isLink = el.closest('a[href]') && el.closest('a[href]').getAttribute('href') && !el.closest('a[href]').getAttribute('href').startsWith('#');
    const key = el.tagName + '|' + text + '|' + (el.className || '').toString().slice(0, 40);
    if (seen.has(key)) return; seen.add(key); // dedupe identical
    out.push({ idx: i, tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), text,
      cls: (el.className || '').toString().slice(0, 80),
      ariaExpanded: el.getAttribute('aria-expanded'), dataState: el.getAttribute('data-state'),
      isNavLink: !!isLink, isAction: ACT.test(text), selector: null });
  });
  return out;
}, ACTION_RE.source);

const domHash = () => page.evaluate(() => { const b = document.body.innerHTML; let h = 0; for (let i=0;i<b.length;i++){h=(h*31+b.charCodeAt(i))|0;} return h + '|' + b.length; });

const results = [];
let clicked = 0;
for (const c of candidates) {
  const verdict = { ...c };
  if (clicked >= MAX) { verdict.handled = 'skip:cap(--max)'; results.push(verdict); continue; }
  if (c.isNavLink) { verdict.handled = 'skip:navigation(§4)'; results.push(verdict); continue; }
  if (c.isAction) { verdict.handled = 'skip:action(denylist)'; results.push(verdict); continue; }
  // re-locate fresh each time (reload to reset state)
  try {
    await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 45000, purpose: 'extract-state-space' });
    await page.waitForTimeout(800);
    const before = await domHash();
    const beforeUrl = page.url();
    // click by best-effort: role=tab/text
    const loc = c.text ? page.getByText(c.text, { exact: true }).first() : null;
    if (!loc) { verdict.handled = 'skip:no-locator'; results.push(verdict); continue; }
    await loc.scrollIntoViewIfNeeded({ timeout: 2500 });
    await loc.click({ timeout: 3500 });
    await page.waitForTimeout(700);
    const afterUrl = page.url();
    const after = await domHash();
    if (afterUrl !== beforeUrl) { verdict.handled = 'navigation(url-change)'; verdict.to = new URL(afterUrl).pathname; }
    else if (after !== before) {
      verdict.handled = 'STATE-VARIANT'; clicked++;
      const slug = (c.text || 'el').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 30) + '-' + clicked;
      try { await page.screenshot({ path: `${OUT}/variant-${slug}.png` }); } catch {}
      const html = await page.content();
      writeFileSync(`${OUT}/variant-${slug}.html`, html);
      verdict.variant_files = [`variant-${slug}.png`, `variant-${slug}.html`];
    } else { verdict.handled = 'no-op(no dom change)'; }
  } catch (e) { verdict.handled = 'err:' + String(e).slice(0, 40); }
  results.push(verdict);
}

// Hover/scroll passes compare a NORMALISED hash: empty class="" / style="" attributes dropped. Measured need (M4.8): the
// lane's own clip screenshots leave style="" on <input> (Playwright hides the caret and restores), and classList.toggle(x,false)
// leaves class=""; both made every hover / every scroll reset read as a DOM change. The click pass keeps domHash unchanged.
const normHash = () => page.evaluate(() => { const b = document.body.innerHTML.replace(/ (class|style)=""/g, ''); let h = 0; for (let i=0;i<b.length;i++){h=(h*31+b.charCodeAt(i))|0;} return h + '|' + b.length; });
// ---- (2) real-pointer hover pass ----
const slugOf = (t, n) => (t || 'el').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 30) + '-' + n;
const hovers = []; let hoverCands = [];
const SCROLL_BASE = () => page.evaluate(() => { const o = []; document.querySelectorAll('*').forEach((el) => { if (el.scrollTop || el.scrollLeft) o.push([el, el.scrollTop, el.scrollLeft]); }); window.__rdeaScrollBase = o; return [window.scrollX, window.scrollY]; });
const SCROLL_RESET = (xy) => page.evaluate((xy) => { document.querySelectorAll('*').forEach((el) => { if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } }); for (const [el, t, l] of (window.__rdeaScrollBase || [])) { el.scrollTop = t; el.scrollLeft = l; } window.scrollTo(xy[0], xy[1]); }, xy);
if (DO_HOVER) {
  await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 45000, purpose: 'extract-state-space' });
  await page.waitForTimeout(800);
  await page.mouse.move(0, 0);
  hoverCands = await page.evaluate(() => {
    const vis = (el) => { const c = getComputedStyle(el); if (c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)===0) return false; const r = el.getBoundingClientRect(); return r.width>2&&r.height>2; };
    const sel = 'a[href],button,[role="button"],[role="tab"],[aria-expanded],[data-state],[onclick],summary,[role="switch"],[role="menuitem"],[class*="card"],[class*="btn"]';
    const set = new Set(document.querySelectorAll(sel));
    document.querySelectorAll('body *').forEach((el) => { if (getComputedStyle(el).cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer')) set.add(el); });
    const seen = new Set(); const out = []; let n = 0;
    for (const el of [...document.querySelectorAll('body *')].filter((e) => set.has(e))) {
      if (!vis(el)) continue;
      const text = (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
      const key = el.tagName + '|' + text + '|' + (el.className || '').toString().slice(0, 40);
      if (seen.has(key)) continue; seen.add(key);
      el.setAttribute('data-rdea-h', String(n));
      out.push({ h: n++, tag: el.tagName.toLowerCase(), text, cls: (el.className || '').toString().slice(0, 80) });
    }
    return out;
  });
  const base0 = await normHash(); const xy0 = await SCROLL_BASE();
  let hn = 0;
  for (const c of hoverCands) {
    const v = { ...c };
    if (hn >= MAX_HOVER) { v.handled = 'skip:cap(--max-hover)'; hovers.push(v); continue; }
    try {
      const loc = page.locator(`[data-rdea-h="${c.h}"]`);
      await loc.scrollIntoViewIfNeeded({ timeout: 2500 });
      const box = await loc.boundingBox(); if (!box) throw new Error('no box');
      const vp = page.viewportSize(); const pad = 24;
      const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad) }; clip.width = Math.max(1, Math.min(vp.width, box.x + box.width + pad) - clip.x); clip.height = Math.max(1, Math.min(vp.height, box.y + box.height + pad) - clip.y);
      const h0 = await normHash(); const p0 = await page.screenshot({ clip }); await page.waitForTimeout(200); const p0b = await page.screenshot({ clip });
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(420);
      const h1 = await normHash(); const p1 = await page.screenshot({ clip });
      hn++;
      const pix = !p1.equals(p0), dom = h1 !== h0;
      if (!p0.equals(p0b) && !dom) v.handled = 'hover:unstable(region changes with no input)';
      else if (pix || dom) {
        v.handled = 'HOVER-VARIANT'; v.changed = { pixels: pix, dom };
        const slug = slugOf(c.text, hn);
        try { await page.screenshot({ path: `${OUT}/hover-${slug}.png` }); } catch {}
        if (dom) writeFileSync(`${OUT}/hover-${slug}.html`, await page.content());
        v.variant_files = [`hover-${slug}.png`].concat(dom ? [`hover-${slug}.html`] : []);
      } else v.handled = 'hover:no-change';
      // reset to baseline: pointer away, scroll offsets back; DOM still different -> reload (re-stamps the handles)
      await page.mouse.move(0, 0); await SCROLL_RESET(xy0); await page.waitForTimeout(260);
      if ((await normHash()) !== base0) { v.reset = 'reload'; await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 45000, purpose: 'extract-state-space' }); await page.waitForTimeout(800); await page.mouse.move(0, 0);
        await page.evaluate((list) => { const vis = (el) => { const r = el.getBoundingClientRect(); return r.width>2&&r.height>2; }; const seen = new Set(); let n = 0; const want = new Map(list.map((x) => [x.tag + '|' + x.text + '|' + x.cls.slice(0, 40), x.h]));
          document.querySelectorAll('body *').forEach((el) => { const text = (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50); const k = el.tagName.toLowerCase() + '|' + text + '|' + (el.className || '').toString().slice(0, 40); if (want.has(k) && !seen.has(k) && vis(el)) { seen.add(k); el.setAttribute('data-rdea-h', String(want.get(k))); } }); }, hoverCands);
        await SCROLL_BASE(); }
    } catch (e) { v.handled = 'err:' + String(e).slice(0, 40); try { await page.mouse.move(0, 0); await SCROLL_RESET(xy0); } catch {} }
    hovers.push(v);
  }
}

// ---- (3) tallest inner scroller ----
const scrollStates = []; let scroller = null; const FRACS = [0.25, 0.5, 0.75, 1];
if (DO_SCROLL) {
  await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 45000, purpose: 'extract-state-space' });
  await page.waitForTimeout(800);
  await page.mouse.move(0, 0);
  scroller = await page.evaluate(() => {
    let best = null;
    document.querySelectorAll('body *').forEach((el) => {
      if (el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 120 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
        if (!best || el.scrollHeight > best.scrollHeight) best = el;
      }
    });
    if (!best) return null;
    best.setAttribute('data-rdea-scroller', '1');
    return { tag: best.tagName.toLowerCase(), cls: (best.className || '').toString().slice(0, 80), id: best.id || null, scrollHeight: best.scrollHeight, clientHeight: best.clientHeight, baseline: best.scrollTop };
  });
  if (scroller) {
    const base = await normHash();
    for (const f of FRACS) {
      const v = { fraction: f };
      try {
        const top = await page.evaluate((f) => { const el = document.querySelector('[data-rdea-scroller]'); el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * f); return el.scrollTop; }, f);
        await page.waitForTimeout(900);
        v.scrollTop = top; v.dom_changed = (await normHash()) !== base;
        const slug = `scroll-${String(Math.round(f * 100)).padStart(3, '0')}`;
        await page.screenshot({ path: `${OUT}/${slug}.png` }); writeFileSync(`${OUT}/${slug}.html`, await page.content());
        v.variant_files = [`${slug}.png`, `${slug}.html`];
        // reset to baseline after EACH checkpoint, asserted
        const back = await page.evaluate((b) => { const el = document.querySelector('[data-rdea-scroller]'); el.scrollTop = b; return el.scrollTop; }, scroller.baseline);
        await page.waitForTimeout(500);
        const hb = await normHash();
        v.handled = 'SCROLL-STATE';
        if (back !== scroller.baseline || hb !== base) { v.reset = `not-restored(scrollTop ${back}, dom ${hb === base ? 'same' : 'different'}) -> reload`; await nav(page, URL_T, { waitUntil: 'networkidle', timeout: 45000, purpose: 'extract-state-space' }); await page.waitForTimeout(800); await page.evaluate(() => { let best = null; document.querySelectorAll('body *').forEach((el) => { if (el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 120 && /(auto|scroll)/.test(getComputedStyle(el).overflowY) && (!best || el.scrollHeight > best.scrollHeight)) best = el; }); if (best) best.setAttribute('data-rdea-scroller', '1'); }); }
      } catch (e) { v.handled = 'err:' + String(e).slice(0, 40); }
      scrollStates.push(v);
    }
  }
}

// ---- (1) accounting: captured + failures + not_triggered == discovered, per pass, from the records ----
const bucket = (h) => !h ? 'unaccounted' : h.startsWith('err:') ? 'failures' : h.startsWith('skip:') ? 'not_triggered'
  : (h === 'STATE-VARIANT' || h.startsWith('navigation') || h.startsWith('no-op') || h === 'HOVER-VARIANT' || h.startsWith('hover:') || h === 'SCROLL-STATE') ? 'captured' : 'unaccounted';
const account = (name, discoveredList, records, idOf) => {
  const b = { captured: 0, failures: 0, not_triggered: 0, unaccounted: 0 };
  for (const r of records) b[bucket(r.handled)]++;
  const want = discoveredList.map(idOf), got = records.map(idOf);
  const missing = want.filter((x) => !got.includes(x)), dup = got.filter((x, i) => got.indexOf(x) !== i);
  const ok = b.unaccounted === 0 && missing.length === 0 && dup.length === 0 && b.captured + b.failures + b.not_triggered === discoveredList.length;
  return { pass: name, discovered: discoveredList.length, ...b, missing, duplicated: dup, ok };
};
const accounting = [account('click', candidates, results, (r) => r.idx)];
if (DO_HOVER) accounting.push(account('hover', hoverCands, hovers, (r) => r.h));
if (DO_SCROLL && scroller) accounting.push(account('scroll', FRACS.map((f) => ({ fraction: f })), scrollStates, (r) => r.fraction));
const accountingOk = accounting.every((a) => a.ok);

const summary = { url: URL_T, candidates: candidates.length, state_variants: results.filter(r=>r.handled==='STATE-VARIANT').length,
  nav: results.filter(r=>r.handled && r.handled.includes('navigation')).length,
  actions_skipped: results.filter(r=>r.handled==='skip:action(denylist)').length,
  noop: results.filter(r=>r.handled && r.handled.includes('no-op')).length,
  hover_candidates: DO_HOVER ? hoverCands.length : null, hover_variants: DO_HOVER ? hovers.filter((r) => r.handled === 'HOVER-VARIANT').length : null,
  inner_scroller: DO_SCROLL ? (scroller ? `${scroller.tag}${scroller.id ? '#' + scroller.id : ''} ${scroller.scrollHeight}/${scroller.clientHeight}` : 'none') : null,
  scroll_states: DO_SCROLL ? scrollStates.filter((r) => r.handled === 'SCROLL-STATE').length : null,
  accounting_ok: accountingOk };
writeFileSync(`${OUT}/catalogue.json`, JSON.stringify({ summary, accounting, candidates: results, hovers, scroller, scroll_states: scrollStates }, null, 2));
console.log(JSON.stringify(summary));
console.log('ACCOUNTING:', accounting.map((a) => `${a.pass} ${a.captured}+${a.failures}+${a.not_triggered}=${a.captured + a.failures + a.not_triggered}/${a.discovered}${a.ok ? '' : ' VIOLATED'}`).join(' | '));
if (DO_HOVER) console.log('HOVER VARIANTS:', hovers.filter((r) => r.handled === 'HOVER-VARIANT').map((r) => r.text || r.tag).join(' | ') || '(none)');
console.log('STATE VARIANTS:', results.filter(r=>r.handled==='STATE-VARIANT').map(r=>r.text).join(' | ') || '(none)');
if (CDP) { await page.close(); console.log('attached-session guard:', JSON.stringify({ aborted: attachStats.aborted.length, aborted_host: attachStats.aborted_host.length, websockets_closed: attachStats.websockets_closed.length, popups_closed: attachStats.popups_closed.length })); }
await browser.close();
console.log('→', OUT);
finish([`${OUT}/catalogue.json`]);
if (!accountingOk) {
  for (const a of accounting.filter((x) => !x.ok)) console.error(`rdea lane: 회계 불일치 (${a.pass}): 발견 ${a.discovered}개 중 기록된 결과 captured ${a.captured} + failures ${a.failures} + not_triggered ${a.not_triggered} = ${a.captured + a.failures + a.not_triggered}` + (a.unaccounted ? `, 분류 안 된 결과 ${a.unaccounted}` : '') + (a.missing.length ? `, 결과가 없는 후보 ${JSON.stringify(a.missing.slice(0, 10))}` : '') + (a.duplicated.length ? `, 두 번 기록된 후보 ${JSON.stringify(a.duplicated.slice(0, 10))}` : '') + '. 누락된 트리거가 있으니 이 목록을 완전하다고 쓰지 마십시오.');
  process.exit(1);
}
