// rdea (M2, new; M3 split into pages): a self-contained HTML report per score run, written next to the scorecard in
// <run>/report/: index.html (every scored job: scores, lane B summary, region count, link) + one page per job
// (<bp>__<slug>.html: reference vs local full-page PNG in a before/after slider, the pair score (lane A), the
// geometry/text results (lane B, scorecard.jobs) and the visual-diff-inspection regions (boxes on the image + a table)).
// Self-contained: every PNG is a data: URI, CSS/JS are inline, and a Content-Security-Policy meta tag
// (default-src 'none'; img-src data:) makes the browser refuse any other request; pages link to each other by relative
// file name only. Old pages in <run>/report/ are removed first, so the index never links a stale page.
// --only <bp/slug,...>: job pages only for those jobs (the index still lists every job; the others have no link).
// --serve: starts lib/static-server.mjs (via serve.mjs) on 127.0.0.1 port 0 in the run dir (detached), reads the port it printed,
// confirms with lsof that THIS pid listens on 127.0.0.1:<port>, then prints the URL. It never opens a browser.
// usage: node report.mjs <run-dir> [--only bp/slug,...] [--serve]
import fs from 'node:fs';
import path from 'node:path';
import { serveDir } from './serve.mjs';
import { getTarget } from './target.mjs';

const args = process.argv.slice(2);
const SERVE = args.includes('--serve');
const oi = args.indexOf('--only');
const ONLY = oi >= 0 ? new Set(String(args[oi + 1] || '').split(',').map((x) => x.trim()).filter(Boolean)) : null;
const RUN = path.resolve(args.find((a, i) => !a.startsWith('--') && !(oi >= 0 && i === oi + 1)) || '.');
const T = getTarget();
const ROOT = T.ROOT;
const die = (m, c = 2) => { console.error('rdea report: ' + m); process.exit(c); };
const SC = path.join(RUN, 'scorecard.json');
if (!fs.existsSync(SC)) die(`scorecard.json이 없습니다: ${SC} (먼저 rdea score <실행 폴더>)`);
const card = JSON.parse(fs.readFileSync(SC, 'utf8'));
const VDI = path.join(RUN, 'visual-diff-inspection.json');
const inspection = fs.existsSync(VDI) ? JSON.parse(fs.readFileSync(VDI, 'utf8')) : null;
const regionsOf = Object.fromEntries((inspection || []).map((r) => [r.job, r]));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 2) => (v == null || Number.isNaN(v) ? '-' : typeof v === 'number' ? (+v.toFixed(d)).toString() : esc(v));
const pngDims = (buf) => (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null);
const imgData = (p) => { if (!p || !fs.existsSync(p)) return null; const b = fs.readFileSync(p); return { uri: 'data:image/png;base64,' + b.toString('base64'), dims: pngDims(b), bytes: b.length }; };

const pairsBy = Object.fromEntries((card.pairs || []).map((p) => [p.name, p]));
const jobs = card.jobs || [];
const names = [...new Set([...(card.pairs || []).map((p) => p.name), ...jobs.map((j) => j.job)])];
const jobBy = Object.fromEntries(jobs.map((j) => [j.job, j]));
if (ONLY) { const unknown = [...ONLY].filter((n) => !names.includes(n)); if (unknown.length) die(`--only에 이 실행에 없는 작업이 있습니다: ${unknown.join(', ')} (작업 이름 예: ${names.slice(0, 3).join(', ')})`); }
const pageOf = (n) => n.replace(/[^A-Za-z0-9._-]/g, '__') + '.html';
const PAGED = names.filter((n) => !ONLY || ONLY.has(n));
let embedded = 0, embeddedBytes = 0; const missingImgs = [];

function section(name, idx) {
  const p = pairsBy[name], j = jobBy[name], ins = regionsOf[name];
  let slider = '<p class="muted">픽셀 쌍 없음 (참조 PNG가 없는 작업: 레인 B만 채점됨)</p>';
  if (p) {
    const ref = imgData(path.resolve(ROOT, p.ref)), loc = imgData(path.resolve(ROOT, p.local));
    if (!ref) missingImgs.push(p.ref); if (!loc) missingImgs.push(p.local);
    if (ref && loc) {
      embedded += 2; embeddedBytes += ref.bytes + loc.bytes;
      const W = Math.max(ref.dims[0], loc.dims[0]), H = Math.max(ref.dims[1], loc.dims[1]);
      const boxes = (ins ? ins.regions : []).map((r, k) => `<div class="rg" style="left:${(100 * r.x / W).toFixed(4)}%;top:${(100 * r.y / H).toFixed(4)}%;width:${(100 * r.w / W).toFixed(4)}%;height:${(100 * r.h / H).toFixed(4)}%"><span>${k + 1}</span></div>`).join('');
      slider = `<div class="ctl"><span>기준(원본) ${ref.dims.join('x')}</span><input type="range" min="0" max="100" value="50" data-for="cmp${idx}" aria-label="기준/로컬 비교 위치"><span>로컬 ${loc.dims.join('x')}</span>
        <label><input type="checkbox" data-boxes="cmp${idx}" checked> 차이 영역 표시</label></div>
        <div class="cmp" id="cmp${idx}" style="max-width:${W}px;aspect-ratio:${W}/${H}">
          <img class="ref" alt="기준 ${esc(name)}" src="${ref.uri}" style="width:${(100 * ref.dims[0] / W).toFixed(4)}%">
          <img class="loc" alt="로컬 ${esc(name)}" src="${loc.uri}" style="width:${(100 * loc.dims[0] / W).toFixed(4)}%;clip-path:inset(0 0 0 50%)">
          <div class="bar" style="left:50%"></div>${boxes}</div>`;
    } else slider = `<p class="bad">PNG를 찾을 수 없음: ${esc([!ref && p.ref, !loc && p.local].filter(Boolean).join(', '))}</p>`;
  }
  const laneA = p ? `<table><tr><th>pair_score</th><td class="${p.passed ? 'ok' : 'bad'}">${num(p.pair_score)}${p.pair_score_uncapped !== p.pair_score ? ` (높이 상한 전 ${num(p.pair_score_uncapped)})` : ''}</td><th>기준</th><td>${num(p.threshold, 0)} → ${p.passed ? '통과' : '미달'}</td></tr>
    <tr><th>mae_score</th><td>${num(p.mae_score)}</td><th>score_approx (rms)</th><td>${num(p.score_approx)}</td></tr>
    <tr><th>within 5/10/20/35</th><td colspan="3">${['within_5', 'within_10', 'within_20', 'within_35'].map((k) => num(p.pixel_tolerance && p.pixel_tolerance[k], 4)).join(' / ')}</td></tr>
    <tr><th>크기 기준/로컬</th><td>${esc((p.live_dims || []).join('x'))} / ${esc((p.local_dims || []).join('x'))}</td><th>height_ratio</th><td>${num(p.height_ratio, 4)}</td></tr></table>` : '';
  let laneB = '<p class="muted">레인 B 결과 없음</p>';
  if (j) {
    const t = j.text || {}, s = j.sections || {}, h = j.height || {};
    const samples = (label, arr, f) => (arr && arr.length ? `<details><summary>${label} (${arr.length})</summary><ul>${arr.map((x) => `<li>${f(x)}</li>`).join('')}</ul></details>` : '');
    laneB = `<table><tr><th>문서 높이</th><td>기준 ${num(h.ref, 0)} / 로컬 ${num(h.local, 0)} (차이 ${num(h.delta, 0)})</td></tr>
      <tr><th>섹션</th><td>기준 ${num(s.ref, 0)} / 로컬 ${num(s.local, 0)} · 개수 같음 ${s.equal ? '예' : '아니오'} · 이름 같음 ${s.names_equal ? '예' : '아니오'}${s.first_diff ? ` · 첫 차이 ${esc(JSON.stringify(s.first_diff))}` : ''}</td></tr>
      <tr><th>텍스트 행</th><td>기준 ${num(t.ref_rows, 0)} / 로컬 ${num(t.local_rows, 0)} · 일치 ${num(t.matched, 0)} · 1px 이내 ${num(t.geometry_within_1px, 0)} · 누락 ${num(t.missing, 0)} · 추가 ${num(t.extra, 0)} · 이동 ${num(t.moved, 0)} · innerText 같음 ${j.inner_text_equal ? '예' : '아니오'}</td></tr>
      <tr><th>content_fidelity</th><td>${num(j.content_fidelity, 4)}</td></tr>
      <tr><th>로컬 오류</th><td>요청 실패 ${num(j.local_failures, 0)} · 외부 요청 ${num(j.external_requests, 0)} · 페이지 오류 ${num(j.page_errors, 0)} · 콘솔 오류 ${num(j.console_errors, 0)} · 깨진 이미지 ${num(j.broken_images, 0)}</td></tr></table>
      ${samples('누락 행 예시', t.missing_sample, (x) => `${esc(x.text)} <span class="muted">y=${esc(x.y)} ${esc(x.section)}</span>`)}
      ${samples('추가 행 예시', t.extra_sample, (x) => `${esc(x.text)} <span class="muted">y=${esc(x.y)} ${esc(x.section)}</span>`)}
      ${samples('이동 행 예시', t.moved_sample, (x) => `${esc(x.text)} <span class="muted">기준 ${esc(JSON.stringify(x.ref))} → 로컬 ${esc(JSON.stringify(x.local))}</span>`)}`;
  }
  const regs = ins ? (ins.regions.length ? `<table class="rgt"><tr><th>#</th><th>분류</th><th>bbox x,y,w,h</th><th>diff_px</th><th>기준/로컬 채움</th><th>근접 셀렉터</th></tr>${ins.regions.map((r, k) => `<tr><td>${k + 1}</td><td>${esc(r.category)}</td><td>${[r.x, r.y, r.w, r.h].join(',')}</td><td>${esc(r.diff_px)}</td><td>${num(r.ref_populated, 3)} / ${num(r.local_populated, 3)}</td><td><code>${esc(r.selector)}</code></td></tr>`).join('')}</table>` : '<p class="muted">차이 영역 0개</p>') : `<p class="muted">${inspection ? '이 작업은 visual-diff-inspection에 없음' : 'visual-diff-inspection.json 없음'}</p>`;
  const verdict = p ? (p.passed ? 'ok' : 'bad') : 'muted';
  return `<section id="j${idx}"><h2><span class="${verdict}">${esc(name)}</span>${p ? ` · ${num(p.pair_score)}` : ''}</h2>${slider}
    <div class="cols"><div><h3>레인 A (픽셀)</h3>${laneA || '<p class="muted">-</p>'}</div><div><h3>레인 B (기하/텍스트)</h3>${laneB}</div></div>
    <h3>visual-diff-inspection 영역</h3>${regs}</section>`;
}

const CSS = `body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;color:#1d1d1f;background:#f5f5f7}
header{background:#fff;border-bottom:1px solid #ddd;padding:10px 20px}header nav{display:flex;flex-wrap:wrap;gap:10px;margin-top:6px;font-size:13px}
main{padding:20px;max-width:1600px;margin:0 auto}section{background:#fff;border-radius:10px;padding:16px 20px;margin:0 0 24px;box-shadow:0 1px 2px #0001}
h1{font-size:18px;margin:0}h2{font-size:16px;margin:0 0 10px}h3{font-size:13px;margin:14px 0 6px;color:#555}
table{border-collapse:collapse;font-size:12px;width:100%}th,td{border:1px solid #e3e3e3;padding:4px 6px;text-align:left;vertical-align:top}th{background:#fafafa;font-weight:600;white-space:nowrap}
.sum{margin-top:8px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:900px){.cols{grid-template-columns:1fr}}
.ok{color:#0a7d32}.bad{color:#c4161c}.muted{color:#888}code{font-size:11px;word-break:break-all}td.n{text-align:right;font-variant-numeric:tabular-nums}
.ctl{display:flex;align-items:center;gap:10px;font-size:12px;margin-bottom:6px;position:sticky;top:0;z-index:4;background:#fff;padding:4px 0}.ctl input[type=range]{flex:1}
.cmp{position:relative;width:100%;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px;overflow:hidden;border:1px solid #ccc}
.cmp img{position:absolute;top:0;left:0;display:block;height:auto}.cmp .bar{position:absolute;top:0;bottom:0;width:2px;background:#ff2d55;transform:translateX(-1px);pointer-events:none}
.rg{position:absolute;border:2px solid #ff9500;background:#ff950022;pointer-events:none}.rg span{position:absolute;top:-2px;left:-2px;background:#ff9500;color:#fff;font-size:11px;padding:0 4px}
.cmp.nobox .rg{display:none}details{font-size:12px;margin-top:4px}`;
const JS = `for (const r of document.querySelectorAll('input[type=range][data-for]')) r.addEventListener('input', () => { const c = document.getElementById(r.dataset.for); c.querySelector('img.loc').style.clipPath = 'inset(0 0 0 ' + r.value + '%)'; c.querySelector('.bar').style.left = r.value + '%'; });
for (const b of document.querySelectorAll('input[data-boxes]')) b.addEventListener('change', () => document.getElementById(b.dataset.boxes).classList.toggle('nobox', !b.checked));`;
const page = (title, head, main) => `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<header>${head}</header><main>${main}</main><script>${JS}</script></body></html>`;
const summary = `<table class="sum"><tr><th>weighted_score</th><td>${num(card.weighted_score, 3)}</td><th>ceiling_score</th><td>${num(card.ceiling_score, 3)}</td><th>normalized_score</th><td>${num(card.normalized_score, 3)}${card.normalized_score_reason ? ` <span class="bad">(${esc(card.normalized_score_reason)})</span>` : ''}</td></tr>
  <tr><th>통과</th><td class="${card.passed ? 'ok' : 'bad'}">${card.passed ? '예' : '아니오'}</td><th>픽셀 쌍 통과</th><td>${num(card.pairs_passed, 0)} / ${num(card.pairs_total, 0)}</td><th>최저 쌍</th><td>${esc(card.lowest_scoring_gap ? `${card.lowest_scoring_gap.name} ${card.lowest_scoring_gap.pair_score}` : '-')}</td></tr>
  <tr><th>ceiling_basis</th><td colspan="5">${esc(card.ceiling_basis)}</td></tr><tr><th>pixel_lane_scope</th><td colspan="5">${esc(card.pixel_lane_scope)}</td></tr>
  <tr><th>실행</th><td colspan="5">${esc(card.loop)} · capture_run_id ${esc(card.capture_run_id)} · scored_at ${esc(card.scored_at)} · ${esc(card.version)}</td></tr></table>`;

const OUTDIR = path.join(RUN, 'report');
fs.mkdirSync(OUTDIR, { recursive: true });
for (const f of fs.readdirSync(OUTDIR)) if (f.endsWith('.html')) fs.unlinkSync(path.join(OUTDIR, f)); // no stale pages
const written = [];
PAGED.forEach((n, i) => {
  const prev = PAGED[i - 1], next = PAGED[i + 1];
  const head = `<h1>${esc(n)} <span class="muted">— rdea report ${esc(card.loop)} (왼쪽 = 기준, 오른쪽 = 로컬)</span></h1>
    <nav><a href="index.html">← 목록</a>${prev ? `<a href="${pageOf(prev)}">이전: ${esc(prev)}</a>` : ''}${next ? `<a href="${pageOf(next)}">다음: ${esc(next)}</a>` : ''}</nav>`;
  const f = path.join(OUTDIR, pageOf(n));
  fs.writeFileSync(f, page(`${n} — rdea report`, head, section(n, i)));
  written.push(f);
});
const rows = names.map((n) => { const p = pairsBy[n], j = jobBy[n] || {}, ins = regionsOf[n], t = j.text || {}, h = j.height || {}, sct = j.sections || {};
  return `<tr><td>${PAGED.includes(n) ? `<a href="${pageOf(n)}">${esc(n)}</a>` : `${esc(n)} <span class="muted">(페이지 없음)</span>`}</td>
    <td class="n ${p ? (p.passed ? 'ok' : 'bad') : 'muted'}">${p ? num(p.pair_score) : '-'}</td><td class="n">${p ? num(p.mae_score) : '-'}</td>
    <td class="n">${h.delta == null ? '-' : num(h.delta, 0)}</td><td>${sct.ref == null ? '-' : `${num(sct.ref, 0)}/${num(sct.local, 0)} ${sct.names_equal ? '같음' : '<span class="bad">다름</span>'}`}</td>
    <td class="n">${t.ref_rows == null ? '-' : `${num(t.missing, 0)} / ${num(t.extra, 0)} / ${num(t.moved, 0)}`}</td><td class="n">${num(j.content_fidelity, 4)}</td><td class="n">${ins ? ins.region_count : '-'}</td></tr>`; }).join('\n');
const indexHead = `<h1>rdea report — ${esc(card.loop)} <span class="muted">(작업 ${names.length}개, 페이지 ${PAGED.length}개${ONLY ? `, --only ${esc([...ONLY].join(','))}` : ''})</span></h1>${summary}`;
const indexMain = `<section><table><tr><th>작업</th><th>pair_score</th><th>mae_score</th><th>높이 차이(px)</th><th>섹션 기준/로컬</th><th>텍스트 누락/추가/이동</th><th>content_fidelity</th><th>차이 영역</th></tr>${rows}</table></section>`;
const INDEX = path.join(OUTDIR, 'index.html');
fs.writeFileSync(INDEX, page(`rdea report — ${card.loop}`, indexHead, indexMain));
const sz = (f) => fs.statSync(f).size;
console.log(`report: ${INDEX}\n  작업 ${names.length}개 (픽셀 쌍 ${Object.keys(pairsBy).length}), 작업 페이지 ${written.length}개, 이미지 ${embedded}개 내장 (${(embeddedBytes / 1048576).toFixed(1)} MB PNG), 차이 영역 목록 ${inspection ? '있음' : '없음'}`);
console.log(`  index.html ${(sz(INDEX) / 1024).toFixed(1)} KB`);
for (const f of written) console.log(`  ${path.basename(f)} ${(sz(f) / 1048576).toFixed(1)} MB`);
if (missingImgs.length) console.log(`  PNG 없음 ${missingImgs.length}개: ${missingImgs.slice(0, 4).join(', ')}`);

if (SERVE) { try { serveDir(RUN, 'report', 'report/index.html'); } catch (e) { die(e.message, 1); } }

