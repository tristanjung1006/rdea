import fs from 'node:fs';
import path from 'node:path';
import { scorePair, applyHeightCap } from './pairscore.mjs';
import pngjs from 'pngjs';
import { getTarget } from './target.mjs';
import { loadRoutes } from './config.mjs';
import { DATE_PIN_MS } from './settle.mjs';
import { checkCaptureRun, recordInRunJson } from './capture-asserts.mjs';
const { PNG } = pngjs;

// rdea: ROOT was the script's parent dir; pngjs came from an absolute createRequire; now both from the package/target
const ROOT = getTarget().ROOT;
const DATE_PIN_ISO = new Date(DATE_PIN_MS).toISOString();
const HD = path.join(ROOT, 'source/public-artifacts/hydrated-dom');
const RUN = path.resolve(process.argv[2]);
const NO_DIFF = process.argv.includes('--no-diff');
const ONLY = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? new Set(process.argv[i + 1].split(',')) : null; })();
// rdea: extraction-manifest.json comes from finalize-manifest.mjs (not ported in M1); absent -> capture_run_id from capture-run.json
const XMAN = fs.existsSync(path.join(HD, 'extraction-manifest.json')) ? JSON.parse(fs.readFileSync(path.join(HD, 'extraction-manifest.json'), 'utf8')) : { capture_run_id: (() => { try { return JSON.parse(fs.readFileSync(path.join(HD, 'capture-run.json'), 'utf8')).capture_run_id; } catch { return null; } })() };
const ROUTES = loadRoutes(getTarget()).map((r) => (r.bps ? r : { ...r, bps: getTarget().cfg.breakpoints.map((b) => b.name) }));
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ex = (p) => fs.existsSync(p);

// ---- lane B -------------------------------------------------------------------------------------------------------
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
function textGeometry(ref, loc) {
  const byText = new Map();
  for (const r of loc.rows) { const k = norm(r.text); if (!byText.has(k)) byText.set(k, []); byText.get(k).push(r); }
  let matched = 0, geoOk = 0; const missing = [], moved = [];
  for (const r of ref.rows) {
    const k = norm(r.text); const q = byText.get(k);
    if (!q || !q.length) { missing.push({ text: k.slice(0, 60), y: r.y_abs, section: r.section }); continue; }
    const l = q.shift(); matched++;
    // rows from form-control values carry x/w/h null on BOTH sides: a null pair is equal, a null vs number is not
    const dd = (a, b) => (a == null && b == null ? 0 : a == null || b == null ? Infinity : Math.abs(a - b));
    const d = Math.max(dd(l.y_exact, r.y_exact), dd(l.x, r.x), dd(l.w, r.w), dd(l.h, r.h));
    if (d <= 1) geoOk++; else moved.push({ text: k.slice(0, 50), ref: [r.x, r.y_exact, r.w, r.h], local: [l.x, l.y_exact, l.w, l.h], section: r.section });
  }
  const extra = [...byText.values()].flat().map((r) => norm(r.text).slice(0, 60));
  return { ref_rows: ref.rows.length, local_rows: loc.rows.length, matched, geometry_within_1px: geoOk, missing: missing.length, extra: extra.length, missing_sample: missing.slice(0, 8), extra_sample: extra.slice(0, 8), moved_sample: moved.slice(0, 8), moved: moved.length };
}
function sectionsCompare(ref, loc) {
  const a = (ref.sections || []).map((s) => `${s.name}|${Math.round(s.top)}|${Math.round(s.bottom)}`), b = (loc.sections || []).map((s) => `${s.name}|${Math.round(s.top)}|${Math.round(s.bottom)}`);
  const names = (x) => (x.sections || []).map((s) => s.name);
  const nb = new Set(names(loc));
  return { ref: a.length, local: b.length, equal: JSON.stringify(a) === JSON.stringify(b), names_equal: JSON.stringify(names(ref)) === JSON.stringify(names(loc)), names_present: names(ref).filter((n) => nb.has(n)).length, first_diff: (() => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return { i, ref: a[i] || null, local: b[i] || null }; return null; })() };
}

// ---- §8 content coverage (symmetric: the same function over both sides' box table + text rows) --------------------
const MEDIA = new Set(['IMG', 'VIDEO', 'BUTTON', 'A', 'SVG']);
const visN = (n) => n.disp !== 'none' && n.visi !== 'hidden' && parseFloat(n.op) > 0 && n.w > 0 && n.h > 0;
function coverage(rt, rb, lt, lb) {
  const blocks = (t, b, sec) => { if (!sec) return 0; const media = b.nodes.filter((n) => MEDIA.has(n.tag) && visN(n) && (n.top + n.bottom) / 2 >= sec.top && (n.top + n.bottom) / 2 < sec.bottom).length; const rows = t.rows.filter((r) => r.section === sec.name && r.text.replace(/\s/g, '').length >= 5).length; return media + rows; };
  const ls = new Map((lt.sections || []).map((x) => [x.name, x]));
  const dens = [];
  for (const sec of rt.sections || []) { const a = blocks(rt, rb, sec); if (!a) continue; const b = blocks(lt, lb, ls.get(sec.name)); dens.push(Math.min(b / a, 1)); }
  const assets = (b) => b.nodes.filter((n) => (n.tag === 'IMG' || n.tag === 'VIDEO') && visN(n)).length;
  const ra = assets(rb), la = assets(lb);
  return { section_count_parity: +((lt.sections || []).length / Math.max(1, (rt.sections || []).length)).toFixed(4), section_density_avg: dens.length ? +(dens.reduce((x, y) => x + y, 0) / dens.length).toFixed(4) : 1,
    asset_count_parity: ra ? +(la / ra).toFixed(4) : (la ? 0 : 1), ref_assets: ra, local_assets: la, height_ratio: +(Math.min(rt.document_height, lt.document_height) / Math.max(rt.document_height, lt.document_height)).toFixed(4) };
}

// ---- lane A: diff + §1' regions -----------------------------------------------------------------------------------
const BLK = 8;
function inspect(refPng, locPng, refBox, diffOut) {
  const A = PNG.sync.read(fs.readFileSync(refPng)), B = PNG.sync.read(fs.readFileSync(locPng));
  const w = Math.min(A.width, B.width), h = Math.min(A.height, B.height);
  const bw = Math.ceil(w / BLK), bh = Math.ceil(h / BLK);
  const cnt = new Uint16Array(bw * bh);
  const D = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ia = (A.width * y + x) << 2, ib = (B.width * y + x) << 2, id = (w * y + x) << 2;
    const m = (Math.abs(A.data[ia] - B.data[ib]) + Math.abs(A.data[ia + 1] - B.data[ib + 1]) + Math.abs(A.data[ia + 2] - B.data[ib + 2])) / 3;
    const g = (A.data[ia] + A.data[ia + 1] + A.data[ia + 2]) / 3;
    if (m > 8) { cnt[(y / BLK | 0) * bw + (x / BLK | 0)]++; D.data[id] = 255; D.data[id + 1] = 0; D.data[id + 2] = 0; D.data[id + 3] = 255; }
    else { const v = 255 - (255 - g) * 0.25; D.data[id] = v; D.data[id + 1] = v; D.data[id + 2] = v; D.data[id + 3] = 255; }
  }
  if (diffOut) fs.writeFileSync(diffOut, PNG.sync.write(D));
  // connected regions over flagged blocks (>= 4 differing px of 64), 8-neighbourhood
  const flag = new Uint8Array(bw * bh); for (let i = 0; i < flag.length; i++) flag[i] = cnt[i] >= 4 ? 1 : 0;
  const seen = new Uint8Array(bw * bh); const regions = [];
  for (let i = 0; i < flag.length; i++) {
    if (!flag[i] || seen[i]) continue;
    const st = [i]; seen[i] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, px = 0;
    while (st.length) { const k = st.pop(); const bx = k % bw, by = k / bw | 0; px += cnt[k]; if (bx < x0) x0 = bx; if (bx > x1) x1 = bx; if (by < y0) y0 = by; if (by > y1) y1 = by;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = bx + dx, ny = by + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue; const n = ny * bw + nx; if (flag[n] && !seen[n]) { seen[n] = 1; st.push(n); } } }
    regions.push({ x: x0 * BLK, y: y0 * BLK, w: Math.min(w, (x1 + 1) * BLK) - x0 * BLK, h: Math.min(h, (y1 + 1) * BLK) - y0 * BLK, diff_px: px });
  }
  const populated = (img, r) => { // share of pixels away from the crop's dominant (quantised) colour
    const hist = new Map(); let n = 0;
    for (let y = r.y; y < r.y + r.h; y += 2) for (let x = r.x; x < r.x + r.w; x += 2) { const i = (img.width * y + x) << 2; const k = (img.data[i] >> 4) << 8 | (img.data[i + 1] >> 4) << 4 | (img.data[i + 2] >> 4); hist.set(k, (hist.get(k) || 0) + 1); n++; }
    let top = 0; for (const v of hist.values()) if (v > top) top = v; return n ? 1 - top / n : 0;
  };
  const nodes = refBox ? refBox.nodes.filter((n) => n.w > 0 && n.h > 0 && n.disp !== 'none') : [];
  const selectorAt = (r) => { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; let best = null; for (const n of nodes) if (cx >= n.left && cx <= n.left + n.w && cy >= n.top && cy <= n.bottom && (!best || n.w * n.h < best.w * best.h)) best = n; return best ? best.sel : null; };
  for (const r of regions) {
    const pr = populated(A, r), pl = populated(B, r);
    r.ref_populated = +pr.toFixed(3); r.local_populated = +pl.toFixed(3);
    r.category = pr > 0.02 && pl <= 0.02 ? 'MISSING_LOCAL' : pr <= 0.02 && pl > 0.02 ? 'EXTRA_LOCAL' : 'MISMATCH';
    r.selector = selectorAt(r);
  }
  regions.sort((p, q) => q.diff_px - p.diff_px);
  return { w, h, regions };
}

// ---- run ------------------------------------------------------------------------------------------------------------
const pairs = [], geo = [], missingLocal = [];
const vdi = [];
for (const r of ROUTES) for (const bp of r.bps) {
  const key = `${bp}/${r.slug}`;
  if (ONLY && !ONLY.has(key)) continue;
  const rd = path.join(HD, bp, r.slug), ld = path.join(RUN, bp, r.slug);
  if (!ex(path.join(ld, 'job-meta.json'))) { missingLocal.push(key); continue; }
  const lm = J(path.join(ld, 'job-meta.json'));
  const g = { job: key, app: r.app, tier: r.tier, kind: r.kind, local_errors: lm.errors, external_requests: lm.external_requests_aborted.length, local_failures: lm.local_request_failures.length, page_errors: lm.page_errors.length, console_errors: lm.console_errors.length, broken_images: (lm.broken_images || []).length };
  if (ex(path.join(ld, 'text-content.json')) && ex(path.join(rd, 'text-content.json'))) {
    const rt = J(path.join(rd, 'text-content.json')), lt = J(path.join(ld, 'text-content.json'));
    g.height = { ref: rt.document_height, local: lt.document_height, delta: lt.document_height - rt.document_height };
    g.sections = sectionsCompare(rt, lt);
    g.text = textGeometry(rt, lt);
    g.inner_text_equal = norm(rt.inner_text_dom_order) === norm(lt.inner_text_dom_order);
    if (ex(path.join(rd, 'box-table.json')) && ex(path.join(ld, 'box-table.json'))) g.coverage = coverage(rt, J(path.join(rd, 'box-table.json')), lt, J(path.join(ld, 'box-table.json')));
    g.content_fidelity = +(((g.text.matched / Math.max(1, g.text.ref_rows)) + (g.text.geometry_within_1px / Math.max(1, g.text.ref_rows)) + (g.sections.names_present / Math.max(1, g.sections.ref)) + Math.min(rt.document_height, lt.document_height) / Math.max(rt.document_height, lt.document_height)) / 4).toFixed(4);
  }
  geo.push(g);
  const rp = path.join(rd, 'fullpage.png'), lp = path.join(ld, 'fullpage.png');
  if (ex(rp) && ex(lp)) {
    const s = scorePair(rp, lp);
    const capped = applyHeightCap(s.pair_score, s.height_ratio, 'full-page');
    const diff = NO_DIFF ? null : path.join(ld, 'diff.png');
    let ins = null; if (!NO_DIFF) { ins = inspect(rp, lp, ex(path.join(rd, 'box-table.json')) ? J(path.join(rd, 'box-table.json')) : null, diff); vdi.push({ job: key, regions: ins.regions.slice(0, 40), region_count: ins.regions.length, counts: ins.regions.reduce((a, x) => { a[x.category] = (a[x.category] || 0) + 1; return a; }, {}) }); }
    pairs.push({ name: key, viewport: bp, kind: 'full-page', weight: 1, ...s, pair_score_uncapped: s.pair_score, pair_score: capped, threshold: 99, passed: capped >= 99, ref: path.relative(ROOT, rp), local: path.relative(ROOT, lp), diff: diff ? path.relative(ROOT, diff) : null });
    process.stdout.write(`${key.padEnd(58)} ${String(capped).padStart(6)} h ${s.live_dims[1]}/${s.local_dims[1]}${ins ? '  regions ' + ins.regions.length : ''}\n`);
  }
}
const mean = (xs) => xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3) : null;
const byRoute = {};
for (const g of geo) { const slug = g.job.split('/')[1]; (byRoute[slug] ||= []).push(+g.content_fidelity || 0); }
const perRoute = Object.fromEntries(Object.entries(byRoute).map(([k, v]) => [k, mean(v)]));
const lowest = [...pairs].sort((a, b) => a.pair_score - b.pair_score)[0] || null;
const card = {
  version: 'rdea-m3 (port of 069 score-local, version 069-pass-002; + null/incomplete ceiling refusal)', loop: path.basename(RUN), capture_run_id: XMAN.capture_run_id, local_run: path.relative(ROOT, RUN), scored_at: new Date().toISOString(),
  weighted_score: mean(pairs.map((p) => p.pair_score)),
  ...(() => { const cf = path.join(ROOT, 'verification/ceiling.json'); if (!ex(cf)) return { ceiling_score: null, normalized_score: null, normalized_score_reason: 'ceiling 없음 (verification/ceiling.json 없음)', ceiling_basis: 'ceiling.json missing' }; const c = J(cf); const w = mean(pairs.map((p) => p.pair_score));
    const base = { ceiling_score: c.ceiling_score ?? null, ceiling_basis: c.ceiling_basis };
    if (typeof c.ceiling_score !== 'number') return { ...base, normalized_score: null, normalized_score_reason: 'ceiling 없음 (ceiling_score가 null: 비교 가능한 쌍 0개)' };
    if (c.complete === undefined) return { ...base, normalized_score: null, normalized_score_reason: 'ceiling 불완전: 완전성 정보 없음 (이전 형식의 ceiling.json, rdea ceiling 재실행 필요)' };
    if (c.complete !== true) { const m = (c.missing_jobs || []).length, i = (c.incomparable_jobs || []).length; return { ...base, normalized_score: null, normalized_score_reason: `ceiling 불완전: ${m + i}개 누락 (기대 ${c.expected_jobs}개 중 빠짐 ${m}개, 비교 불가 ${i}개)` }; }
    return { ...base, normalized_score: w == null ? null : +Math.min(100, 100 * w / c.ceiling_score).toFixed(3), normalized_score_reason: null }; })(),
  pixel_lane_scope: `full-tier jobs only (${pairs.length}): the ${geo.length - pairs.length} other scored jobs have no reference PNG (Stage 1 tier rule) and get the geometry/text lane only; they are NOT pixel-verified`,
  passed: pairs.length > 0 && pairs.every((p) => p.passed), pairs_total: pairs.length, pairs_passed: pairs.filter((p) => p.passed).length,
  lowest_scoring_gap: lowest ? { name: lowest.name, pair_score: lowest.pair_score, height: lowest.live_dims[1] + '/' + lowest.local_dims[1] } : null,
  blocking_pairs: pairs.filter((p) => !p.passed).map((p) => p.name),
  geometry: {
    jobs: geo.length, missing_local_jobs: missingLocal,
    height_equal: geo.filter((g) => g.height && g.height.delta === 0).length,
    sections_equal: geo.filter((g) => g.sections && g.sections.equal).length,
    inner_text_equal: geo.filter((g) => g.inner_text_equal).length,
    text_rows_all_matched: geo.filter((g) => g.text && g.text.missing === 0 && g.text.extra === 0).length,
    text_rows_geometry_exact: geo.filter((g) => g.text && g.text.moved === 0 && g.text.missing === 0).length,
    jobs_with_external_requests: geo.filter((g) => g.external_requests).length, jobs_with_local_failures: geo.filter((g) => g.local_failures).length,
    jobs_with_page_errors: geo.filter((g) => g.page_errors).length, jobs_with_broken_images: geo.filter((g) => g.broken_images).length,
    jobs_with_local_errors: geo.filter((g) => g.local_errors && g.local_errors.length).map((g) => g.job),
  },
  multi_route_parity: mean(Object.values(perRoute)), per_route_content_fidelity: perRoute,
  pairs, jobs: geo,
};
// §0 Check 1 (capture-settled-state.json): BOTH sides of every job settled: no running animation, <= 5 elements at
// opacity < 0.05, no rendered lazy image pending; plus the date pin held (2026-11-16T03:00Z) on both sides.
{
  const rows = []; let bad = 0;
  for (const r of ROUTES) for (const bp of r.bps) {
    const key = `${bp}/${r.slug}`; if (ONLY && !ONLY.has(key)) continue;
    const lp = path.join(RUN, bp, r.slug, 'job-meta.json'); if (!ex(lp)) continue;
    const L = J(lp).settle_summary, R = J(path.join(HD, bp, r.slug, 'job-meta.json')).settle_summary;
    const okSide = (s) => !!s && s.runningAnimations === 0 && (typeof s.lowOpacityElements === 'number' ? s.lowOpacityElements : (s.lowOpacityElements || []).length) <= 5 && (s.lazyPendingRendered || 0) === 0 && s.newDateAtSettle === DATE_PIN_ISO;
    const row = { job: key, ref_ok: okSide(R), local_ok: okSide(L), ref: R && { run: R.runningAnimations, lowOp: R.lowOpacityElements, lazyR: R.lazyPendingRendered }, local: L && { run: L.runningAnimations, lowOp: L.lowOpacityElements, lazyR: L.lazyPendingRendered } };
    if (!row.ref_ok || !row.local_ok) bad++;
    rows.push(row);
  }
  fs.writeFileSync(path.join(RUN, 'capture-settled-state.json'), JSON.stringify({ produced_at: new Date().toISOString(), rule: `runningAnimations == 0, lowOpacityElements <= 5, lazyPendingRendered == 0, date pin ${DATE_PIN_ISO.slice(0, 16)}Z; both sides`, jobs: rows.length, failing: bad, pass: rows.length > 0 && bad === 0, summary: `${rows.length - bad}/${rows.length} jobs settled on both sides`, failing_rows: rows.filter((x) => !x.ref_ok || !x.local_ok).slice(0, 60) }, null, 1));
}
// content-coverage.json: nested breakpoints -> routes + rollup (R8-4)
const cc = { produced_at: card.scored_at, local_run: card.local_run, breakpoints: {}, rollup: {} };
for (const g of geo) if (g.coverage) { const [bp, slug] = g.job.split('/'); (cc.breakpoints[bp] ||= {})[slug] = { ...g.coverage, content_fidelity: +g.content_fidelity }; }
const all = geo.filter((g) => g.coverage).map((g) => g.coverage);
for (const k of ['section_count_parity', 'section_density_avg', 'asset_count_parity', 'height_ratio']) cc.rollup[k] = mean(all.map((c) => c[k]));
cc.rollup.multi_route_parity = card.multi_route_parity;
cc.rollup.content_coverage_score = +(0.3 * cc.rollup.section_count_parity + 0.3 * cc.rollup.section_density_avg + 0.2 * cc.rollup.asset_count_parity + 0.1 * cc.rollup.multi_route_parity + 0.1 * cc.rollup.height_ratio).toFixed(4);
fs.writeFileSync(path.join(RUN, 'content-coverage.json'), JSON.stringify(cc, null, 1));
card.content_coverage = cc.rollup;
fs.writeFileSync(path.join(RUN, 'scorecard.json'), JSON.stringify(card, null, 1));
// rdea 2026-12-14 (approved): once a scorecard exists, every exit of this process (0, 3 no ceiling, 6 capture assertions,
// 1 thrown) appends ONE row (scope column 범위: 전체 or the exact --only value) to <target>/verification/SCORES.md, a committed history (not gitignored; .md passes save's R2).
// Read-only use of the values computed above; the scoring and the scorecard JSON are unchanged.
process.on('exit', (code) => {
  try {
    const f = path.join(ROOT, 'verification', 'SCORES.md');
    const d = new Date(), pad = (n) => String(n).padStart(2, '0'), off = -d.getTimezoneOffset();
    const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
    const v = (x) => (x == null ? '없음' : String(x));
    const cell = (x) => String(x).replace(/\|/g, '\\|');
    // 범위: the only scope-narrowing flag score accepts is --only (--no-diff skips the diff images, not jobs)
    const scope = ONLY ? `--only ${process.argv[process.argv.indexOf('--only') + 1]}` : '전체';
    const row = `| ${when} | ${cell(path.relative(ROOT, RUN) || '.')} | ${cell(scope)} | ${v(card.weighted_score)} | ${v(card.ceiling_score)} | ${v(card.normalized_score)} | ${card.pairs_passed}/${card.pairs_total} | ${code} |\n`;
    if (!fs.existsSync(f)) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, '# 채점 기록\n\n`rdea score` 가 실행마다 한 줄씩 자동으로 추가한다. 쌍 = 원본과 클론 full-page 스크린샷 쌍, 통과 = pair score 99 이상.\n\n| 시각 | 실행 폴더 | 범위 | weighted_score | ceiling_score | normalized_score | 통과 쌍 (≥99) / 전체 | 종료 코드 |\n|-|-|-|-|-|-|-|-|\n');
    }
    fs.appendFileSync(f, row);
  } catch (e) { console.error(`rdea score: verification/SCORES.md 에 기록하지 못했습니다: ${String(e).slice(0, 200)}`); }
});
if (!NO_DIFF) {
  fs.writeFileSync(path.join(RUN, 'visual-diff-inspection.json'), JSON.stringify(vdi, null, 1));
  const tot = vdi.reduce((a, v) => { for (const [k, n] of Object.entries(v.counts)) a[k] = (a[k] || 0) + n; return a; }, {});
  const md = [`# visual-diff-inspection (§1') — ${path.relative(ROOT, RUN)}`, '', `pairs ${vdi.length}; regions by category: ${JSON.stringify(tot)}`, '', 'Per pair: up to 10 largest regions (bbox x,y,w,h in px of the full-page PNG; category; proximate selector from the reference box table).', ''];
  for (const v of vdi) { md.push(`## ${v.job} — ${v.region_count} regions ${JSON.stringify(v.counts)}`); for (const r of v.regions.slice(0, 10)) md.push(`- ${r.category} [${r.x},${r.y},${r.w},${r.h}] diff_px ${r.diff_px} ref_pop ${r.ref_populated} local_pop ${r.local_populated} \`${r.selector || '-'}\``); md.push(''); }
  fs.writeFileSync(path.join(RUN, 'visual-diff-inspection.md'), md.join('\n'));
}
console.log(JSON.stringify({ weighted_score: card.weighted_score, pairs: `${card.pairs_passed}/${card.pairs_total}`, multi_route_parity: card.multi_route_parity, geometry: { ...card.geometry, missing_local_jobs: card.geometry.missing_local_jobs.length } }, null, 1));
// rdea M3: a refused normalisation is a non-zero exit (3), so `rdea score` cannot look successful while normalized_score is null
if (card.normalized_score === null && card.normalized_score_reason) { console.error(`rdea score: normalized_score 없음 — ${card.normalized_score_reason} (weighted_score ${card.weighted_score}는 기록됨)`); process.exitCode = 3; }
// rdea M4.10 (approved P8): the run being scored must pass the capture assertions (lib/capture-asserts.mjs) — rechecked here
// so a run captured before M4.10, or edited after capture, cannot score as usable. On failure run.json gets usable:false +
// reasons (gate-audit D2 -> FAIL) and the exit is 6; the scorecard above is still written as evidence. A pass writes nothing.
{
  const jobs = []; for (const r of ROUTES) for (const bp of r.bps) { if (ONLY && !ONLY.has(`${bp}/${r.slug}`)) continue; jobs.push({ bp, slug: r.slug }); }
  const ca = checkCaptureRun({ runDir: RUN, hdDir: HD, cfg: getTarget().cfg, jobs });
  if (!ca.ok) { recordInRunJson(RUN, ca, 'score'); console.error(`rdea score: 이 로컬 캡처 실행은 채점에 쓸 수 없습니다 (run.json usable:false).\n${ca.reasons.map((x) => '  - ' + x).join('\n')}\n종료 코드 6.`); process.exitCode = 6; }
  else console.error(`rdea score: capture-asserts PASS (jobs ${ca.jobs_checked}, 외부 요청 0${ca.external_excepted ? `, 예외 ${ca.external_excepted}` : ''}, 콘텐츠 축소 0, 참조 없음 ${ca.content_not_measured.length})`);
}
