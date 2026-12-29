// rdea M4 — shared plumbing for the lanes ported from the former clone-site skill scripts.
// Every lane gets from here, instead of its own hardcoded values:
//   - the target (RDEA_TARGET): reference = config reference_url origin, clone = config local_url origin
//     (the originals took --live / --local URLs)
//   - viewports from config breakpoints (the originals hardcoded 1440x900 / 390x844)
//   - output dirs relative to the target (the originals wrote to ./<name> or /tmp/<name>)
//   - browser contexts: launchBrowser() + newGuardedContext() (+ assertGuardFires, network-failure trap) for the
//     reference, newLocalContext() for the clone. No lane calls chromium.launch / browser.newContext itself.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getTarget } from '../target.mjs';
import { launchBrowser as _launchBrowser, newGuardedContext, newLocalContext, assertGuardFires, gotoLive, gotoLocal, trapNetworkFailures, ORIGIN, ROOT } from '../guard.mjs';

export { ORIGIN, ROOT };

// ---- browser launch -------------------------------------------------------------------------------------------------
// guard.mjs LAUNCH_ARGS pass --disable-features=Reporting,NetworkErrorLogging. Chromium keeps only the LAST
// --disable-features switch, so that arg REPLACES Playwright's own default list (AvoidUnnecessaryBeforeUnloadCheckSync,
// PaintHolding, RenderDocument, HttpsUpgrades, ...). Measured in M4: with it, page.close() issued while a click-started
// navigation is in flight never resolves (8/8, both context types); with the merged list it closes in 12-19 ms.
// The skill scripts ran with Playwright's defaults (plain chromium.launch), so the lanes launch with
//   --disable-features=<Playwright's list, read from the installed playwright-core>,Reporting,NetworkErrorLogging
// through launchBrowser({ extraArgs }) — the guard's two features stay disabled. guard.mjs itself is unchanged.
function playwrightDisabledFeatures() {
  const req = createRequire(import.meta.url);
  const pkg = req.resolve('playwright-core/package.json');
  const src = fs.readFileSync(path.join(path.dirname(pkg), 'lib', 'coreBundle.js'), 'utf8');
  const m = src.match(/disabledFeatures = \[([\s\S]*?)\]\.filter\(Boolean\)/);
  const list = m ? [...m[1].replace(/\/\/[^\n]*/g, '').matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
  if (!list.length) throw new Error('rdea lane: playwright-core의 기본 disabledFeatures 목록을 읽지 못했습니다 (playwright 버전 변경?). 레인을 실행하지 않습니다.');
  return list;
}
export const LANE_DISABLE_FEATURES = [...playwrightDisabledFeatures(), 'Reporting', 'NetworkErrorLogging'];
export const launchBrowser = () => _launchBrowser({ extraArgs: ['--disable-features=' + LANE_DISABLE_FEATURES.join(',')] });
export const T = getTarget();
// guard.mjs appends its self-test / load ledgers to <target>/verification/ (rdea init creates it; a hand-made target may not)
fs.mkdirSync(path.join(ROOT, 'verification'), { recursive: true });
export const LOCAL_BASE = new URL(T.cfg.local_url || `http://localhost:${T.LOCAL_PORT}/`).origin;

/** The originals' argv helpers, unchanged: --k v, --flag. */
export function args(argv = process.argv.slice(2)) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  const has = (k) => argv.includes('--' + k);
  return { opt, has, argv };
}
export function die(msg, code = 2) { console.error('rdea lane: ' + msg); process.exit(code); }

/** A config breakpoint by name; default = the one named "desktop", else the widest (the originals' 1440x900 role). */
export function breakpoint(name) {
  const bps = T.cfg.breakpoints || [];
  if (!bps.length) die('설정에 breakpoints가 없습니다.');
  if (name) { const b = bps.find((x) => x.name === name); if (!b) die(`breakpoint "${name}"가 설정에 없습니다 (있는 것: ${bps.map((x) => x.name).join(', ')})`); return b; }
  return bps.find((x) => x.name === 'desktop') || [...bps].sort((a, b) => b.width - a.width)[0];
}
/** The narrowest breakpoint (the originals' 390x844 role). */
export function narrowest() { return [...(T.cfg.breakpoints || [])].sort((a, b) => a.width - b.width)[0] || breakpoint(); }
export const viewportOf = (b) => ({ width: b.width, height: b.height });

/** side "live" = the reference origin (guarded), side "local" = the clone (localhost-only context). */
export function baseOf(side) { if (side === 'live') return ORIGIN; if (side === 'local') return LOCAL_BASE; die(`--side는 live 또는 local 입니다 (${side})`); }
export const join = (base, route) => base.replace(/\/$/, '') + route;

/** Output dir: --out (relative to the cwd) or <target>/<defaultRel>. Created. */
export function outDir(flag, defaultRel) {
  const d = flag ? path.resolve(flag) : path.join(ROOT, defaultRel);
  fs.mkdirSync(d, { recursive: true });
  fs.rmSync(path.join(d, HTTP_FAIL_FILE), { force: true }); // M4.2: a new run of this lane replaces its old verdict
  LAST_OUT = d;
  return d;
}

// ---- M4.2 (approved methodology change): a measured page that answers HTTP 4xx/5xx makes the run unusable ------------
// Every lane page load goes through nav(); its main-document response is checked there. Status >= 400 on either side
// (reference or clone): write <out>/HTTP-FAIL.<lane>.json (usable:false), say so in Korean, exit 6. Measuring an
// error page on purpose (e.g. a 404-page lane) needs --allow-status <codes>, exact codes, comma-separated; default fails.
// Same rule as capture/capture-local, whose expected status comes from the route (kind '404-document' -> 404).
export const LANE_NAME = path.basename(process.argv[1] || 'lane', '.mjs');
export const HTTP_FAIL_FILE = `HTTP-FAIL.${LANE_NAME}.json`;
export const HTTP_FAIL_EXIT = 6;
let LAST_OUT = null;
const ALLOW_STATUS = (() => {
  const i = process.argv.indexOf('--allow-status');
  if (i < 0) return new Set();
  const codes = String(process.argv[i + 1] || '').split(',').map((x) => x.trim());
  if (!codes.length || codes.some((c) => !/^[45]\d\d$/.test(c))) { console.error(`rdea lane: --allow-status 에는 4xx/5xx 코드만, 쉼표로 (예: --allow-status 404). 받은 값: ${process.argv[i + 1]}`); process.exit(2); }
  return new Set(codes.map(Number));
})();
function checkDocStatus(resp, url, side) {
  if (!resp) return resp; // same-document navigation: no new document
  const st = resp.status();
  if (st < 400) return resp;
  if (ALLOW_STATUS.has(st)) { console.log(`rdea lane: ${url} 문서 응답 HTTP ${st} — --allow-status 로 허용된 측정`); return resp; }
  const dir = LAST_OUT || path.join(ROOT, 'verification');
  const mark = path.join(dir, HTTP_FAIL_FILE);
  fs.writeFileSync(mark, JSON.stringify({ lane: LANE_NAME, usable: false, reason: 'main document HTTP status', status: st, side, url, at: new Date().toISOString(), argv: process.argv.slice(2) }, null, 1));
  console.error(`rdea ${LANE_NAME}: 측정할 페이지가 HTTP ${st} 로 응답했습니다 (${side}: ${url}).\n이 실행의 측정은 쓸 수 없습니다 (FAIL, 표시 파일 ${mark}). 서버 루트·라우트·설정 URL을 확인하세요.\n오류 페이지 자체를 일부러 재는 경우에만 --allow-status ${st} 를 붙입니다.`);
  process.exit(HTTP_FAIL_EXIT);
}

const traps = [];
/** live: newGuardedContext + assertGuardFires (as extract-dom does); local: newLocalContext on the clone's base. */
export async function openContext(browser, side, { label, viewport, ...rest }) {
  if (side === 'live') {
    const ctx = await newGuardedContext(browser, { label: 'lane:' + label, viewport, ...rest });
    await assertGuardFires(ctx);
    return ctx;
  }
  if (side === 'local') return newLocalContext(browser, { base: LOCAL_BASE, viewport, ...rest });
  die(`side는 live 또는 local 입니다 (${side})`);
}
/** Navigation: live pages through gotoLive (domcontentloaded, 90 s, ledger, scope check) with the network-failure trap
 *  armed once per page; local pages through gotoLocal with the original's waitUntil/timeout. */
/** M4.3: true when --allow-status lists this code (the crawler uses it for pages it reaches while crawling). */
export const statusAllowed = (st) => ALLOW_STATUS.has(st);
// nav(..., { badStatus: 'return' }) skips the 4xx/5xx exit and hands the response back: ONLY for a caller that records
// the status itself (the crawler, for pages reached while crawling; its start page uses the default 'fail').
export async function nav(page, url, { waitUntil = 'domcontentloaded', timeout = 40000, purpose = 'lane', badStatus = 'fail' } = {}) {
  const check = (r, side) => (badStatus === 'return' ? r : checkDocStatus(r, url, side));
  const ctx = page.context();
  // pages armed by attach.mjs (user's debug Chrome over CDP): reference origin only, no other check is possible there
  if (page.__rdeaAttached) {
    if (new URL(url).origin !== ORIGIN) throw new Error(`attached navigation refused: ${url} is not on ${ORIGIN}`);
    return check(await page.goto(url, { waitUntil, timeout }), 'live(attached)');
  }
  if (ctx.__guardArmed) {
    if (!page.__rdeaTrap) { page.__rdeaTrap = trapNetworkFailures(page); traps.push(page.__rdeaTrap); }
    const r = await gotoLive(page, url, { purpose });
    check(r, 'live');
    if (waitUntil === 'networkidle' || waitUntil === 'load') await page.waitForLoadState(waitUntil, { timeout }).catch(() => {});
    return r;
  }
  return check(await gotoLocal(page, url, { waitUntil, timeout }), 'local');
}
export function finish(primaryFiles = []) {
  const fails = traps.flatMap((t) => t.fails);
  if (!fails.length) return;
  for (const f of primaryFiles) { try { if (fs.existsSync(f)) fs.renameSync(f, f + '.network-invalid'); } catch {} }
  console.error(`rdea lane: 라이브 네트워크 실패 ${fails.length}건 — 산출물을 무효 처리했습니다 (.network-invalid). 예: ${JSON.stringify(fails.slice(0, 3))}`);
  process.exit(4);
}
