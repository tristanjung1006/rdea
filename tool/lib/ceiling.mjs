import fs from 'node:fs';
import path from 'node:path';
import { scorePair } from './pairscore.mjs';
import { getTarget } from './target.mjs';
import { loadRoutes } from './config.mjs';
const T = getTarget();
const ROOT = T.ROOT;
const argv = process.argv.slice(2);
const RECHECK = argv[0] === '--recheck';
const CEILING_PATH = path.join(ROOT, 'verification/ceiling.json');

// ---- #3 ACCOUNTING: expected = full-tier jobs of the route scope x their bps -------------------------------------------
const ROUTES = loadRoutes(T);
const ALL_BPS = (T.cfg.breakpoints || []).map((b) => b.name);
const KIND = Object.fromEntries(ROUTES.map((r) => [r.slug, r.kind || null]));
const EXPECTED = ROUTES.filter((r) => r.tier === 'full').flatMap((r) => (r.bps || ALL_BPS).filter((b) => ALL_BPS.includes(b)).map((b) => `${b}/${r.slug}`));
function accounting(rows) {
  const by = {};
  for (const r of rows) (by[r.job] ||= []).push(r);
  const missing_jobs = EXPECTED.filter((j) => !by[j]);
  const incomparable_jobs = EXPECTED.filter((j) => by[j] && !by[j].some((r) => r.comparable && typeof r.pair_score === 'number')).map((j) => ({
    job: j, reason: by[j].some((r) => r.comparable && typeof r.pair_score !== 'number') ? 'null score (a failure, not a measurement)' : 'not comparable (settle version or browser differ)',
  }));
  const comparable = rows.filter((r) => r.comparable && typeof r.pair_score === 'number').length;
  return { expected_jobs: EXPECTED.length, missing_jobs, incomparable_jobs, complete: comparable > 0 && missing_jobs.length === 0 && incomparable_jobs.length === 0 };
}
const brief = (a, rowsN) => ({ expected_jobs: a.expected_jobs, rows: rowsN, missing: a.missing_jobs.length, incomparable: a.incomparable_jobs.length, complete: a.complete, missing_jobs_sample: a.missing_jobs.slice(0, 12), incomparable_jobs: a.incomparable_jobs.slice(0, 12) });

// ---- #5 --recheck: read-only ----------------------------------------------------------------------------------------
if (RECHECK) {
  const file = argv[1] ? path.resolve(argv[1]) : CEILING_PATH;
  let c; try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`rdea ceiling --recheck: 읽을 수 없습니다: ${file}: ${String(e).split('\n')[0]}`); process.exit(2); }
  const a = accounting(c.rows || []);
  console.log(JSON.stringify({ file, ceiling_score: c.ceiling_score ?? null, ...brief(a, (c.rows || []).length) }, null, 1));
  process.exit(a.complete ? 0 : 1);
}

const SECOND = (process.env.RDEA_CEILING_SECOND ? process.env.RDEA_CEILING_SECOND.split(',') : ((T.cfg.ceiling || {}).second_loads || [])).map((s) => s.trim()).filter(Boolean);
if (!SECOND.length) { console.error('rdea ceiling: 두 번째 라이브 로드 폴더가 지정되지 않았습니다. --second <폴더,...> 또는 설정 ceiling.second_loads (대상 폴더 기준 상대 경로, 예: verification/trial-v4).'); process.exit(2); }
for (const s of SECOND) if (!fs.existsSync(path.join(ROOT, s))) { console.error(`rdea ceiling: 두 번째 로드 폴더가 없습니다: ${path.join(ROOT, s)}`); process.exit(2); }
const HD = path.join(ROOT, 'source/public-artifacts/hydrated-dom');
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const rows = [];
for (const src of SECOND) {
  const base = path.join(ROOT, src);
  for (const bp of fs.readdirSync(base).filter((d) => fs.statSync(path.join(base, d)).isDirectory() && !d.startsWith('.'))) {
    for (const slug of fs.readdirSync(path.join(base, bp))) {
      const a = path.join(HD, bp, slug, 'fullpage.png'), b = path.join(base, bp, slug, 'fullpage.png');
      if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
      const ma = J(path.join(HD, bp, slug, 'job-meta.json')), mb = J(path.join(base, bp, slug, 'job-meta.json'));
      const same = (ma.settle_summary || {}).version === (mb.settle_summary || {}).version && (!mb.browser_version || mb.browser_version === ma.browser_version);
      const s = scorePair(a, b);
      rows.push({ job: `${bp}/${slug}`, second_load: src, settle: [(ma.settle_summary || {}).version, (mb.settle_summary || {}).version], browser: [ma.browser_version, mb.browser_version || null], comparable: same, pair_score: s.pair_score, dims: [s.live_dims, s.local_dims], within_5: s.pixel_tolerance.within_5,
        mae: s.mae, rms: s.rms, height_ratio: s.height_ratio, kind: KIND[slug] ?? null }); // #11
    }
  }
}
const ok = rows.filter((r) => r.comparable);
const mean = ok.length ? +(ok.reduce((x, r) => x + r.pair_score, 0) / ok.length).toFixed(3) : null;
const acc = accounting(rows);
const out = { produced_at: new Date().toISOString(), method: `live-vs-live: main capture run PNG vs a second guarded live load of the same job already on disk (${SECOND.join(', ')}), same pair formula`, pairs: rows.length, comparable: ok.length, ceiling_score: mean, min: ok.length ? Math.min(...ok.map((r) => r.pair_score)) : null, ceiling_basis: 'provisional: live-vs-live reproducibility of the reference capture on ' + ok.length + ' jobs (no exact mirror lane yet)',
  ...acc, accounting_note: 'expected = full-tier jobs of the route scope x their bps. complete = at least one comparable pair AND no expected job missing AND none incomparable. ceiling_score is the mean over ALL comparable rows (unchanged 069 rule); missing/incomparable jobs say how much of the expected surface that mean covers.',
  rows };
fs.writeFileSync(CEILING_PATH, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ pairs: rows.length, comparable: ok.length, ceiling_score: mean, min: out.min, worst: [...ok].sort((p, q) => p.pair_score - q.pair_score).slice(0, 5).map((r) => `${r.job} ${r.pair_score}`), accounting: brief(acc, rows.length) }, null, 1));
if (!acc.complete) { console.error(`rdea ceiling: 불완전 — 기대 ${acc.expected_jobs}개 중 누락 ${acc.missing_jobs.length}개, 비교 불가 ${acc.incomparable_jobs.length}개${ok.length ? '' : ', 비교 가능한 쌍 0개'} (#7: 종료 코드 1)`); process.exit(1); }
