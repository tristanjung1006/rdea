// R33 — Functional verification (target-agnostic). Real-input sweep on a built clone route.
// Usage: node scripts/functional-verify.mjs <url> <outJson>
// Asserts: (a) real wheel scroll moves the page, (b) primary nav <a href> navigates,
//          (c) interactive controls (button/[aria-expanded]/[data-state]/summary) react to a real click.
// This catches the static-mirror "looks right but dead" failure that pixel pairs never detect.
import { chromium } from 'playwright';
import fs from 'fs';

const TARGET = process.argv[2];
const OUT = process.argv[3] || 'functional-verification.json';
if (!TARGET) { console.error('usage: functional-verify.mjs <url> <outJson>'); process.exit(2); }

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const pageErrors = [];
p.on('pageerror', e => pageErrors.push(e.message.slice(0, 100)));
await p.goto(TARGET, { waitUntil: 'load', timeout: 30000 });
await p.waitForTimeout(2500);

// (a) real wheel scroll (NOT window.scrollTo — that bypasses smooth-scroll libs)
const scrollable = await p.evaluate(() => document.body.scrollHeight > innerHeight + 200);
await p.mouse.move(720, 450);
const sy0 = await p.evaluate(() => window.scrollY);
await p.mouse.wheel(0, 1500);
await p.waitForTimeout(700);
const sy1 = await p.evaluate(() => window.scrollY);
const wheel_scroll_ok = !scrollable || sy1 > sy0 + 50;
await p.evaluate(() => window.scrollTo(0, 0));
await p.waitForTimeout(300);

// (b) primary nav: a visible internal <a href> must navigate
let nav_ok = null, nav_detail = '';
const navHref = await p.evaluate(() => {
  var here = location.pathname.replace(/\/$/, '');
  const a = [...document.querySelectorAll('a[href^="/"]')].find(el => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    const href = (el.getAttribute('href') || '').replace(/\/$/, '');
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
      && href !== '' && href !== here; // skip self-links (nav highlight of current page)
  });
  return a ? a.getAttribute('href') : null;
});
if (navHref) {
  try { const before = p.url(); await p.goto(new URL(navHref, TARGET).href, { waitUntil: 'load', timeout: 15000 }); nav_ok = p.url() !== before && !p.url().endsWith('/404'); nav_detail = navHref + ' -> ' + p.url(); }
  catch (e) { nav_ok = false; nav_detail = navHref + ' ERR ' + e.message.slice(0, 40); }
  await p.goto(TARGET, { waitUntil: 'load' }); await p.waitForTimeout(1500);
} else nav_detail = 'no internal nav link found';

// (c) interactive controls: sample visible ones, real-click, assert SOME visible DOM/state change
const controls = await p.evaluate(() => {
  const sel = 'button, [role="button"], [aria-expanded], [aria-haspopup], [data-state], summary, [class*="dropdown" i], [class*="accordion" i], [class*="toggle" i]';
  const els = [...document.querySelectorAll(sel)].filter(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; });
  els.slice(0, 10).forEach((el, i) => el.setAttribute('data-fv', i));
  return els.slice(0, 10).map((el, i) => ({ idx: i, tag: el.tagName, txt: el.textContent.trim().slice(0, 24), aria: el.getAttribute('aria-expanded'), dataState: el.getAttribute('data-state') }));
});
let reacted = 0;
const trials = [];
for (const c of controls) {
  try {
    const el = await p.$(`[data-fv="${c.idx}"]`);
    if (!el) continue;
    const sig = () => p.evaluate((i) => { const e = document.querySelector(`[data-fv="${i}"]`); const open = document.querySelectorAll('[aria-expanded="true"],[data-state="open"],[aria-hidden="false"]').length; return { html: document.body.innerHTML.length, aria: e?.getAttribute('aria-expanded'), ds: e?.getAttribute('data-state'), openCount: open }; }, c.idx);
    const before = await sig();
    await el.click({ timeout: 1500, force: true }).catch(() => {});
    await p.waitForTimeout(400);
    let after = await sig();
    let changed = after.aria !== before.aria || after.ds !== before.ds || after.openCount !== before.openCount || Math.abs(after.html - before.html) > 80;
    let via = 'click';
    // many nav menus are HOVER-triggered (and may be overlay-covered for click) — try hover on the trigger's wrapper
    if (!changed) {
      await p.evaluate((i) => { const e = document.querySelector(`[data-fv="${i}"]`); (e?.parentElement || e)?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })); }, c.idx).catch(() => {});
      await p.waitForTimeout(350);
      after = await sig();
      changed = after.aria !== before.aria || after.ds !== before.ds || after.openCount !== before.openCount || Math.abs(after.html - before.html) > 80;
      if (changed) via = 'hover';
    }
    if (changed) reacted++;
    trials.push({ ctrl: c.txt || c.tag, changed, via: changed ? via : null });
  } catch (e) { trials.push({ ctrl: c.txt || c.tag, err: e.message.slice(0, 30) }); }
}
const controls_react = controls.length === 0 ? null : reacted > 0;
const interactivity_ratio = controls.length ? +(reacted / controls.length).toFixed(2) : null;

await b.close();
const result = {
  url: TARGET,
  wheel_scroll: { scrollable, from: sy0, to: sy1, ok: wheel_scroll_ok },
  nav: { ok: nav_ok, detail: nav_detail },
  interactivity: { controls_tested: controls.length, reacted, ratio: interactivity_ratio, ok: controls_react, trials },
  page_errors: pageErrors.length,
  pass: wheel_scroll_ok && (nav_ok !== false) && (controls_react !== false) && pageErrors.length === 0,
};
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
