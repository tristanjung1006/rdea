import fs from 'node:fs';
import path from 'node:path';

export const CONTENT_MIN_RATIO = 0.95;

const J = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const hostOf = (u) => { try { return new URL(u).host; } catch { return null; } };

// jobs: [{bp, slug}] ; runDir: local-capture/<run> ; hdDir: hydrated-dom ; cfg: target config
export function checkCaptureRun({ runDir, hdDir, cfg, jobs }) {
  const exceptions = (((cfg || {}).local_capture || {}).external_exceptions) || [];
  if (!Array.isArray(exceptions) || exceptions.some((h) => typeof h !== 'string')) throw new Error('설정 local_capture.external_exceptions는 호스트 문자열 목록이어야 합니다 (예: ["maps.example.com"]).');
  const out = { external_exceptions: exceptions, content_min_ratio: CONTENT_MIN_RATIO, jobs_checked: 0, external_fails: [], external_excepted: 0, content_fails: [], content_not_measured: [], reasons: [] };
  for (const { bp, slug } of jobs) {
    const ld = path.join(runDir, bp, slug); const meta = J(path.join(ld, 'job-meta.json'));
    if (!meta) continue; // a job that never wrote job-meta is already an error/not_run in capture-local
    out.jobs_checked++;
    for (const a of meta.external_requests_aborted || []) {
      const h = hostOf(a.url);
      if (h && exceptions.includes(h)) { out.external_excepted++; continue; }
      out.external_fails.push({ job: `${bp}/${slug}`, url: a.url, type: a.type || null });
    }
    const rt = J(path.join(hdDir, bp, slug, 'text-content.json')), lt = J(path.join(ld, 'text-content.json'));
    if (!rt || !lt) { out.content_not_measured.push(`${bp}/${slug}: ${!rt ? '참조 캡처 text-content.json 없음' : '로컬 text-content.json 없음'}`); continue; }
    const rT = String(rt.inner_text_dom_order || '').trim().length, lT = String(lt.inner_text_dom_order || '').trim().length;
    const rH = +rt.document_height || 0, lH = +lt.document_height || 0;
    const tr = rT ? lT / rT : 1, hr = rH ? lH / rH : 1;
    if (tr < CONTENT_MIN_RATIO || hr < CONTENT_MIN_RATIO) out.content_fails.push({ job: `${bp}/${slug}`, text: { ref: rT, local: lT, ratio: +tr.toFixed(4) }, height: { ref: rH, local: lH, ratio: +hr.toFixed(4) } });
  }
  if (out.external_fails.length) {
    const hosts = [...new Set(out.external_fails.map((f) => hostOf(f.url) || f.url))];
    out.reasons.push(`외부 요청 ${out.external_fails.length}건 (예외 목록 밖, 호스트 ${hosts.slice(0, 5).join(', ')}) — 클론이 로컬 밖을 요청합니다. 의도된 임베드라면 설정 local_capture.external_exceptions에 호스트를 넣으세요. 예: ${out.external_fails[0].job} → ${out.external_fails[0].url}`);
  }
  if (out.content_fails.length) {
    const f = out.content_fails[0];
    out.reasons.push(`콘텐츠 축소 ${out.content_fails.length}개 작업 (참조 캡처 대비 텍스트 길이 또는 문서 높이 < ${CONTENT_MIN_RATIO}) — 예: ${f.job} 텍스트 ${f.text.local}/${f.text.ref} (${f.text.ratio}), 높이 ${f.height.local}/${f.height.ref} (${f.height.ratio})`);
  }
  out.ok = !out.reasons.length;
  return out;
}

// merge the result into <runDir>/run.json (creating it if absent); returns the written object
export function recordInRunJson(runDir, res, by) {
  const p = path.join(runDir, 'run.json'); const j = J(p) || {};
  j.capture_asserts = { by, ok: res.ok, jobs_checked: res.jobs_checked, external_exceptions: res.external_exceptions, external_excepted: res.external_excepted, external_fails: res.external_fails.slice(0, 50), external_fail_count: res.external_fails.length, content_min_ratio: res.content_min_ratio, content_fails: res.content_fails, content_not_measured: res.content_not_measured };
  if (!res.ok) { j.usable = false; j.reasons = [...new Set([...(j.reasons || []), ...res.reasons])]; }
  fs.writeFileSync(p, JSON.stringify(j, null, 1));
  return j;
}
