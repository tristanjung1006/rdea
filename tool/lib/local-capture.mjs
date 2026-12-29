import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { FREEZE_CLOCK_INIT, INIT_PINS, settle } from './settle.mjs';
import { shootAuto } from './shoot.mjs';
import { CORE_SRC, MODEL_VERSION } from './section-model-core.mjs';
import { ROOT, launchBrowser, newLocalContext } from './guard.mjs';
import { getTarget } from './target.mjs';
import { loadRoutes, resolveControls } from './config.mjs';
import { checkCaptureRun, recordInRunJson } from './capture-asserts.mjs';

const PW_VERSION = createRequire(import.meta.url)('playwright/package.json').version;
const PORT = +(process.env.PORT || getTarget().LOCAL_PORT); // rdea: default from config local_port/local_url (069: 4069)
const BASE = `http://localhost:${PORT}`;
const OUT = path.resolve(process.env.OUT || path.join(ROOT, 'verification/local-capture/run'));
const SHOT = process.env.SHOT || 'full';
const cfg = getTarget().cfg;
const ROUTES = loadRoutes(getTarget());
const LBC = { stamp_file: 'BUILD_STAMP', generated_manifest: 'generated/manifest.json', build_meta: 'rdea-clone-build', generated_meta: 'rdea-generated-at', ...(cfg.local_build_check || {}) };
const SITE_DIR = process.env.SITE_DIR || LBC.site_dir || 'site';
for (const f of [path.join(SITE_DIR, LBC.stamp_file), path.join(SITE_DIR, LBC.generated_manifest)]) if (!fs.existsSync(path.join(ROOT, f))) { console.error(`R29 빌드 식별 파일이 없습니다: ${f} (대상 폴더 기준). 로컬 빌드가 ${LBC.stamp_file}와 ${LBC.generated_manifest}(generated_at 키)를 써야 하고, 문서에 <meta name="${LBC.build_meta}">, <meta name="${LBC.generated_meta}">를 넣어야 합니다. 경로/이름은 설정 local_build_check로 바꿀 수 있습니다.`); process.exit(1); }
const VP = Object.fromEntries(cfg.breakpoints.map((b) => [b.name, b]));
const BPS = process.env.BPS ? process.env.BPS.split(',') : cfg.breakpoints.map((b) => b.name);
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const JOBS_ONLY = process.env.JOBS_FILE ? new Set(fs.readFileSync(process.env.JOBS_FILE, 'utf8').split('\n').map((x) => x.trim()).filter(Boolean)) : null;
const TIER = process.env.TIER || null;
const BUILD_STAMP = fs.readFileSync(path.join(ROOT, SITE_DIR, LBC.stamp_file), 'utf8').trim();
const GENERATED_AT = JSON.parse(fs.readFileSync(path.join(ROOT, SITE_DIR, LBC.generated_manifest), 'utf8')).generated_at;

// ---- walkers: evaluated from extract-dom.mjs's own source (lines from `const DEEP =` to just before `function dumpDom`)
const XSRC = fs.readFileSync(new URL('./extract-dom.mjs', import.meta.url), 'utf8'); // rdea: the package's own extract-dom.mjs
const a = XSRC.indexOf('const DEEP = `'), b = XSRC.indexOf('function dumpDom(page)');
if (a < 0 || b < 0) throw new Error('walker block not found in extract-dom.mjs');
const WALKERS = new Function('CORE_SRC', 'MODEL_VERSION', 'cfg', 'CONTROLS', XSRC.slice(a, b) + '\nreturn { TEXT_WALK, HEAD_WALK, LINK_WALK, ASSET_WALK, CLASSIFIER };')(CORE_SRC, MODEL_VERSION, cfg, resolveControls(cfg));
const WALKER_SHA = crypto.createHash('sha256').update(XSRC.slice(a, b)).digest('hex').slice(0, 16);

const JOBS = [];
for (const n of BPS) for (const r of ROUTES) {
  if (ONLY && !ONLY.has(r.slug)) continue;
  if (JOBS_ONLY && !JOBS_ONLY.has(`${n}/${r.slug}`)) continue;
  if (TIER && r.tier !== TIER) continue;
  if (r.bps && !r.bps.includes(n)) continue;
  JOBS.push({ route: r, vp: VP[n] });
}
const writeJson = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 1));

const STATUS_FAILS = []; // rdea M4.2: clone document answered another status than expected
async function runJob(browser, { route, vp }) {
  const outDir = path.join(OUT, vp.name, route.slug);
  fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  // rdea: the local-only route + beacon shim moved into guard.mjs#newLocalContext (same rule, same order; base must be localhost)
  const ctx = await newLocalContext(browser, { base: BASE, viewport: { width: vp.width, height: vp.height }, ...cfg.context_options, ...(vp.context_options || {}) });
  const external = ctx.__externalAborts;
  await ctx.addInitScript(FREEZE_CLOCK_INIT); await ctx.addInitScript(INIT_PINS);
  const page = await ctx.newPage();
  const consoleErrors = [], pageErrors = [], localFails = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 240)));
  const imgInflight = new Set(); // image requests the page has issued and not finished (network truth, node side)
  page.on('request', (r) => { if (r.resourceType() === 'image') imgInflight.add(r); });
  page.on('requestfinished', (r) => imgInflight.delete(r));
  page.on('requestfailed', (r) => imgInflight.delete(r));
  page.on('requestfailed', (r) => { const u = r.url(); if (u.startsWith(BASE)) localFails.push({ url: u.slice(0, 200), err: (r.failure() || {}).errorText }); });
  const bodyHashes = {}; const hashJobs = [];
  page.on('response', (r) => { const u = r.url(); if (!u.startsWith(BASE) || r.status() >= 300) return; hashJobs.push(r.body().then((b) => { let buf = b; if (r.request().resourceType() === 'document') buf = Buffer.from(b.toString('utf8').replace(new RegExp(`<meta name="${LBC.build_meta}" content="[^"]*">`, 'g'), '').replace(new RegExp(`<meta name="${LBC.generated_meta}" content="[^"]*">`, 'g'), '')); bodyHashes[u.slice(BASE.length)] = { type: r.request().resourceType(), status: r.status(), sha256: crypto.createHash('sha256').update(buf).digest('hex') }; }).catch(() => { bodyHashes[u.slice(BASE.length)] = { type: r.request().resourceType(), status: r.status(), sha256: null }; })); });
  page.on('response', (r) => { const u = r.url(); if (u.startsWith(BASE) && r.status() >= 400 && r.request().resourceType() !== 'document') localFails.push({ url: u.slice(0, 200), status: r.status() }); });
  const t0 = Date.now(); const errors = [];
  const step = (n) => { if (process.env.DEBUG_STEPS) console.log(`    ${((Date.now() - t0) / 1000).toFixed(1)}s ${n}`); };
  const expect = route.kind === '404-document' ? (route.expect_status || 404) : 200;
  let resp = null;
  try { resp = await page.goto(BASE + route.path, { waitUntil: 'load', timeout: 90000 }); } catch (e) { errors.push({ step: 'goto', error: String(e).slice(0, 200) }); }
  const status = resp ? resp.status() : null;
  if (status !== expect) { errors.push({ step: 'status', error: `document status ${status} (expected ${expect})` }); if (status !== null) STATUS_FAILS.push(`${vp.name}/${route.slug} HTTP ${status}`); } // rdea M4.2
  const servedBuild = await page.evaluate((n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || null, LBC.build_meta).catch(() => null);
  if (servedBuild !== BUILD_STAMP) errors.push({ step: 'R29', error: `served build ${servedBuild} != site/BUILD_STAMP ${BUILD_STAMP}` });
  // R29 (2): the server caches generated fragments in RAM; the generated tree it serves must be the one on disk
  const servedGen = await page.evaluate((n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || null, LBC.generated_meta).catch(() => null);
  if (servedGen !== GENERATED_AT) errors.push({ step: 'R29', error: `served generated_at ${servedGen} != ${GENERATED_AT} on disk (stale server cache: restart)` });
  step('loaded');
  let settled = null;
  try {
    if (route.kind === '404-document') settled = await settle(page, { light: true, moverExclude: '' });
    else settled = await settle(page, route.tier === 'full' ? { variantPins: [], moverExclude: '' } : { light: true, moverExclude: '' });
  } catch (e) { errors.push({ step: 'settle', error: String(e).slice(0, 200) }); }
  step('settled');
  let inflight = null;
  // The deadline is kept in NODE time: after settle, FREEZE_CLOCK_INIT pins Date.now and performance.now in the page, so an
  // in-page deadline never expires (2026-11-22: every job hung to the 300 s job timeout on the first loop-002 batch).
  try {
    // 2026-11-22 (MEASURED on loop-002's first jobs): "currentSrc set and not complete" also matches loading=lazy images
    // far below the fold that never start loading (mobile/home 31 left after 15 s), so every job paid the full 15 s. The
    // wait now counts image REQUESTS in flight on the network.
    const w0 = Date.now(); const n0 = imgInflight.size; let left = n0;
    while (left && Date.now() - w0 < 15000) { await new Promise((r) => setTimeout(r, 200)); left = imgInflight.size; }
    inflight = { at_start: n0, left, ms: Date.now() - w0 };
  } catch {}
  step('inflight-wait');
  let text = null;
  try { text = await page.evaluate(eval(WALKERS.TEXT_WALK)); writeJson(path.join(outDir, 'box-table.json'), text.box_table); delete text.box_table; writeJson(path.join(outDir, 'text-content.json'), text); } catch (e) { errors.push({ step: 'text-content', error: String(e).slice(0, 200) }); }
  try { writeJson(path.join(outDir, 'links.json'), await page.evaluate(eval(WALKERS.LINK_WALK))); } catch (e) { errors.push({ step: 'links', error: String(e).slice(0, 200) }); }
  step('walkers');
  let shot = null;
  if (SHOT === 'all' || (SHOT === 'full' && route.tier === 'full')) {
    try { const s = await shootAuto(page, { path: path.join(outDir, 'fullpage.png') }); shot = { w: s.width, h: s.height, attempts: s.attempts, mode: s.mode, chunks: s.chunks || 1, capture_transform: s.capture_transform || null }; } catch (e) { errors.push({ step: 'fullpage.png', error: String(e).slice(0, 300) }); }
  }
  const brokenImages = await page.evaluate(() => [...document.images].filter((i) => i.getClientRects().length && i.complete && i.naturalWidth === 0 && (i.currentSrc || i.src)).map((i) => (i.currentSrc || i.src).slice(0, 160))).catch(() => null);
  writeJson(path.join(outDir, 'job-meta.json'), {
    side: 'local', base: BASE, route: route.path, slug: route.slug, app: route.app, tier: route.tier, kind: route.kind, viewport: vp.name, viewport_px: vp.width,
    captured_at: new Date().toISOString(), ms: Date.now() - t0, browser_version: browser.version(), playwright_version: PW_VERSION, walker_sha: WALKER_SHA,
    document_status: status, expected_status: expect, served_build: servedBuild, build_stamp: BUILD_STAMP, generated_at: GENERATED_AT,
    external_requests_aborted: external, local_request_failures: localFails, console_errors: consoleErrors, page_errors: pageErrors, broken_images: brokenImages,
    settle_summary: settled ? { version: settled.settle_version, light: route.tier !== 'full' || route.kind === '404-document', scrollHeight: settled.scrollHeight, runningAnimations: settled.runningAnimations, lowOpacityElements: settled.lowOpacityElements, lazyPending: settled.lazyPending, lazyPendingRendered: settled.lazyPendingRendered, lazy_wait: settled.lazy_wait, newDateAtSettle: settled.newDateAtSettle, movers: (settled.pinned && settled.pinned.movers || []).length } : null,
    text_rows: text ? text.rows.length : null, sections: text ? (text.sections || []).length : null, document_height: text ? text.document_height : null,
    inflight_image_wait: inflight, fullpage: shot, errors,
    provenance: await (async () => { await Promise.race([Promise.allSettled(hashJobs), new Promise((r) => setTimeout(r, 10000))]); const keys = Object.keys(bodyHashes).sort(); const doc = keys.find((k) => bodyHashes[k].type === 'document'); return { document_sha256: doc ? bodyHashes[doc].sha256 : null, resources: keys.length, unhashed: keys.filter((k) => !bodyHashes[k].sha256).length, combined_sha256: crypto.createHash('sha256').update(keys.map((k) => k + ' ' + bodyHashes[k].sha256).join('\n')).digest('hex'), bodies: bodyHashes }; })(),
  });
  await ctx.close();
  return errors.length ? 'error' : 'ok';
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  console.log(`local capture ${BASE} build=${BUILD_STAMP} jobs=${JOBS.length} out=${path.relative(ROOT, OUT)} shot=${SHOT} walker=${WALKER_SHA}`);
  let browser = await launchBrowser();
  const tally = { ok: 0, error: 0 }; const fails = [];
  const MAX_MS = +(process.env.MAX_MS || 18 * 60 * 1000); const T0 = Date.now(); const notRun = [];
  for (let i = 0; i < JOBS.length; i++) {
    if (Date.now() - T0 > MAX_MS) { for (let k = i; k < JOBS.length; k++) notRun.push(`${JOBS[k].vp.name}/${JOBS[k].route.slug}`); break; }
    if (i && i % 30 === 0) { try { await browser.close(); } catch {} browser = await launchBrowser(); }
    const job = JOBS[i];
    let res;
    const LIMIT = +process.env.JOB_LIMIT || (((cfg.local_capture || {}).job_limit_ms_by_slug || {})[job.route.slug] || (job.route.tier === 'full' ? 300000 : 150000)); let to;
    try { res = await Promise.race([runJob(browser, job), new Promise((_, rej) => { to = setTimeout(() => rej(new Error('JOB TIMEOUT ' + LIMIT)), LIMIT); })]); }
    catch (e) { res = 'error'; fails.push(`${job.vp.name}/${job.route.slug}: ${String(e).slice(0, 160)}`); try { await browser.close(); } catch {} browser = await launchBrowser(); }
    clearTimeout(to);
    tally[res]++;
    if (res === 'error') { let m = null; try { m = JSON.parse(fs.readFileSync(path.join(OUT, job.vp.name, job.route.slug, 'job-meta.json'), 'utf8')); } catch {} fails.push(`${job.vp.name}/${job.route.slug} ${m ? JSON.stringify(m.errors).slice(0, 200) : ''}`); }
    console.log(`[${i + 1}/${JOBS.length}] ${res} ${job.vp.name} ${job.route.slug} ${new Date().toISOString().slice(11, 19)}`);
  }
  await browser.close();
  writeJson(path.join(OUT, 'run.json'), { base: BASE, build_stamp: BUILD_STAMP, walker_sha: WALKER_SHA, jobs: JOBS.length, tally, fails, not_run: notRun, ...(STATUS_FAILS.length ? { http_status_fails: STATUS_FAILS, usable: false, reasons: [`로컬 클론 문서가 기대와 다른 HTTP 상태로 응답한 작업 ${STATUS_FAILS.length}개`] } : {}), finished_at: new Date().toISOString() });
  // rdea M4.10 (approved P8): self-containment + content-must-not-shrink on the jobs this run captured (lib/capture-asserts.mjs)
  const ran = JOBS.filter((j) => !notRun.includes(`${j.vp.name}/${j.route.slug}`)).map((j) => ({ bp: j.vp.name, slug: j.route.slug }));
  const ca = checkCaptureRun({ runDir: OUT, hdDir: path.join(ROOT, 'source/public-artifacts/hydrated-dom'), cfg, jobs: ran });
  recordInRunJson(OUT, ca, 'capture-local');
  console.log(`capture-asserts ${ca.ok ? 'PASS' : 'FAIL'} jobs=${ca.jobs_checked} external_fail=${ca.external_fails.length} excepted=${ca.external_excepted} content_fail=${ca.content_fails.length} content_not_measured=${ca.content_not_measured.length}`);
  console.log(`NOT_RUN ${notRun.length}`); if (notRun.length) fs.writeFileSync(path.join(OUT, 'not-run.txt'), notRun.join('\n') + '\n'); else fs.rmSync(path.join(OUT, 'not-run.txt'), { force: true });
  console.log(`DONE ${JSON.stringify(tally)} fails=${fails.length} ${fails.slice(0, 8).join(' | ')}`);
  if (STATUS_FAILS.length) { // rdea M4.2 (approved)
    console.error(`rdea capture-local: 로컬 클론 문서가 기대와 다른 HTTP 상태로 응답한 작업 ${STATUS_FAILS.length}개 — 이 실행은 채점에 쓸 수 없습니다 (run.json usable:false). 예: ${STATUS_FAILS.slice(0, 5).join(' | ')}\n로컬 서버의 루트·포트·빌드를 확인하세요. 종료 코드 6.`);
    process.exit(6);
  }
  if (!ca.ok) { console.error(`rdea capture-local: 이 실행은 채점에 쓸 수 없습니다 (run.json usable:false).\n${ca.reasons.map((r) => '  - ' + r).join('\n')}\n종료 코드 6.`); process.exit(6); }
  process.exit(tally.error ? 2 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(1); });
