// rdea (M3.2, new): `rdea gallery --refresh [--only id,...] [--list]` — ONE live page load per target with a known original
// URL, at 1440x900, through the `gallery` guard mode (gallery-guard.mjs: any host, GET/HEAD only). Sequential, >= GAP_MS
// between sites. Settle: load event, document.fonts.ready (<= 5 s), network idle (<= 4 s), 1 s. Nothing is clicked or
// dismissed. Output per target in <cache>/thumbs/: <id>.png (the first screen) + <id>.json sidecar
//   { id, url, final_url, captured_at, status, ok, stale, reason, blank_stddev, requests: {...} }
// A failure (non-2xx, timeout/network error, near-uniform pixels = blank, redirect to a different site) keeps the previous
// <id>.png (if any) and writes ok:false, stale:true with the reason. Prints a Korean summary of failures at the end.
// --settle-animations: longer settle (see settleAnimations). --include-gone: also load targets marked gone in gallery/url-overrides.json.
// Test-only inputs: --cache <dir> (default ~/.cache/rdea/gallery), --urls-file <json [{id,url}]> instead of the repo list.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { launchGalleryBrowser, newGalleryContext, initBreaker, assertNotTripped } from './gallery-guard.mjs';
import { resolveHome, assertRepo } from './repo.mjs';
import { loadTargets, CACHE, siteOf } from './gallery-data.mjs';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
const CDIR = path.resolve(opt('cache') || CACHE);
const TH = path.join(CDIR, 'thumbs');
const GAP_MS = 2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let list;
if (opt('urls-file')) list = JSON.parse(fs.readFileSync(opt('urls-file'), 'utf8'));
else {
  const HOME = resolveHome(opt('home'));
  try { assertRepo(HOME); } catch (e) { console.error('rdea gallery: ' + e.message); process.exit(2); }
  const all = loadTargets(HOME);
  const gone = all.filter((t) => t.gone);
  list = all.filter((t) => t.url).map((t) => ({ id: t.id, url: t.url.url }));
  // gallery/url-overrides.json status "gone": skipped (no live load) unless --include-gone, which loads previous_url once
  if (argv.includes('--include-gone')) list.push(...gone.filter((t) => t.gone.previous_url).map((t) => ({ id: t.id, url: t.gone.previous_url })));
  else if (gone.length) console.log(`건너뜀 (원본 사이트 없음, gallery/url-overrides.json): ${gone.map((t) => t.id).join(', ')}  (다시 확인하려면 --include-gone)`);
  list.sort((a, b) => (a.id < b.id ? -1 : 1));
}
if (opt('only')) { const want = opt('only').split(',').map((s) => s.trim()).filter(Boolean); list = list.filter((t) => want.some((w) => t.id === w || t.id.startsWith(w + '-') || t.id.slice(0, 3) === w)); }
console.log(`불러올 URL ${list.length}개 (사이트마다 페이지 1번, 1440x900, 사이 간격 ${GAP_MS / 1000} s 이상):`);
list.forEach((t, i) => console.log(`  ${String(i + 1).padStart(2)}. ${t.id.padEnd(28)} ${t.url}`));
if (argv.includes('--list')) process.exit(0);
if (!list.length) process.exit(0);

fs.mkdirSync(TH, { recursive: true });
initBreaker(CDIR);
try { assertNotTripped(); } catch (e) { console.error(e.message); process.exit(75); }
const runId = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
const LOG = path.join(CDIR, `refresh-${runId}.jsonl`);
const log = (o) => { try { fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n'); } catch {} };

/** stddev of luminance over a 1-in-8 pixel sample: a near-uniform (blank) first screen has a tiny stddev */
function lumaStd(buf) {
  const p = PNG.sync.read(buf); let n = 0, s = 0, s2 = 0;
  for (let y = 0; y < p.height; y += 8) for (let x = 0; x < p.width; x += 8) { const i = (p.width * y + x) << 2; const l = 0.2126 * p.data[i] + 0.7152 * p.data[i + 1] + 0.0722 * p.data[i + 2]; n++; s += l; s2 += l * l; }
  return Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
}
const BLANK_STD = 2.0;
// --settle-animations (M3.4): wait until no FINITE CSS/WAAPI animation is running AND two consecutive first-screen frames
// 500 ms apart are byte-identical (catches JS/canvas intros that getAnimations() cannot see), at most SETTLE_MAX_MS extra.
// Screenshots are local (no requests). Infinite (ambient) animations are ignored by the first test; the cap ends the wait.
const SETTLE_ANIM = argv.includes('--settle-animations');
const SETTLE_MAX_MS = 6000;
async function settleAnimations(page) {
  const t0 = Date.now(); let prev = null, frames = 0, finite = null, stable = false;
  while (Date.now() - t0 < SETTLE_MAX_MS) {
    finite = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming().endTime : Infinity)).length).catch(() => null);
    const cur = await page.screenshot({ type: 'png' }); frames++;
    if (prev && finite === 0 && cur.equals(prev)) { stable = true; break; }
    prev = cur; await sleep(500);
  }
  return { waited_ms: Date.now() - t0, frames, finite_running: finite, stable };
}

const browser = await launchGalleryBrowser();
const results = [];
const totals = { allowed: 0, aborted: 0, non_get: [], ws: 0, s429: 0 };
for (const [i, t] of list.entries()) {
  const t0 = Date.now();
  let startHost = ''; try { startHost = new URL(t.url).hostname; } catch {}
  const side = { id: t.id, url: t.url, final_url: null, captured_at: new Date().toISOString(), status: null, ok: false, stale: false, reason: null, blank_stddev: null, requests: null };
  const { ctx, stats } = await newGalleryContext(browser, { siteHost: startHost, log: (o) => log({ id: t.id, ...o }) });
  let shot = null;
  try {
    const page = await ctx.newPage();
    const resp = await page.goto(t.url, { waitUntil: 'load', timeout: 30000 });
    side.status = resp ? resp.status() : null;
    side.final_url = page.url();
    await page.evaluate(() => Promise.race([document.fonts ? document.fonts.ready : null, new Promise((r) => setTimeout(r, 5000))])).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await sleep(1000);
    if (SETTLE_ANIM) side.settle = await settleAnimations(page);
    side.final_url = page.url();
    if (!(side.status >= 200 && side.status < 300)) side.reason = `HTTP ${side.status}`;
    else if (siteOf(new URL(side.final_url).hostname) !== siteOf(startHost)) side.reason = `다른 사이트로 이동: ${new URL(side.final_url).hostname}`;
    else {
      shot = await page.screenshot({ type: 'png' });   // viewport only = the 1440x900 first screen
      side.blank_stddev = +lumaStd(shot).toFixed(2);
      if (side.blank_stddev < BLANK_STD) { side.reason = `빈 화면 (밝기 표준편차 ${side.blank_stddev})`; shot = null; }
    }
  } catch (e) { side.reason = (/Timeout/i.test(e.message) ? '시간 초과: ' : '로드 실패: ') + String(e.message).split('\n')[0].slice(0, 140); }
  await ctx.close().catch(() => {});
  side.requests = { allowed: stats.allowed, aborted: stats.aborted, aborted_by_reason: stats.aborted_by_reason, non_get_attempts: stats.non_get_attempts.length, websockets_closed: stats.websockets_closed, hosts: Object.keys(stats.by_host).length };
  totals.allowed += stats.allowed; totals.aborted += stats.aborted; totals.ws += stats.websockets_closed; totals.s429 += stats.status_429;
  for (const a of stats.non_get_attempts) totals.non_get.push({ id: t.id, ...a });
  const png = path.join(TH, t.id + '.png'), js = path.join(TH, t.id + '.json');
  if (shot) { fs.writeFileSync(png + '.tmp', shot); fs.renameSync(png + '.tmp', png); side.ok = true; }
  else { side.stale = true; side.previous = fs.existsSync(png) ? '이전 썸네일 유지' : '이전 썸네일 없음 (갤러리는 저장소 썸네일 사용)'; }
  fs.writeFileSync(js, JSON.stringify(side, null, 1));
  log({ id: t.id, ev: 'site', ok: side.ok, reason: side.reason, status: side.status, ms: Date.now() - t0 });
  results.push(side);
  console.log(`[${String(i + 1).padStart(2)}/${list.length}] ${side.ok ? 'ok   ' : 'stale'} ${t.id.padEnd(28)} ${side.status ?? '-'}  요청 ${stats.allowed}+차단 ${stats.aborted}  ${((Date.now() - t0) / 1000).toFixed(1)} s${side.reason ? '  ' + side.reason : ''}`);
  const wait = GAP_MS - (Date.now() - t0); await sleep(Math.max(GAP_MS, wait));
}
await browser.close();

const bad = results.filter((r) => !r.ok);
const summary = { run: runId, sites: results.length, ok: results.length - bad.length, stale: bad.length, requests_allowed: totals.allowed, requests_aborted: totals.aborted, non_get_attempts_aborted: totals.non_get.length, websockets_closed: totals.ws, http_429: totals.s429, log: LOG };
fs.writeFileSync(path.join(CDIR, `refresh-${runId}.summary.json`), JSON.stringify({ ...summary, failures: bad.map((r) => ({ id: r.id, reason: r.reason })), non_get: totals.non_get }, null, 1));
console.log(`\n새로고침 결과: ${summary.ok}/${summary.sites} 성공, 실패(이전 썸네일 유지) ${summary.stale}개`);
for (const r of bad) console.log(`  실패 ${r.id}: ${r.reason}  (${r.previous})`);
console.log(`요청: 나간 것 ${totals.allowed}, 차단 ${totals.aborted} (그중 GET/HEAD 아닌 요청 ${totals.non_get.length}개 전부 차단), 웹소켓 닫음 ${totals.ws}, HTTP 429 ${totals.s429}회`);
console.log(`로그: ${LOG}`);
