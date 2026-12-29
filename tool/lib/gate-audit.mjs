import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const T = path.resolve(process.argv[2] || process.cwd());
const LIB = path.dirname(fileURLToPath(import.meta.url));
const V = path.join(T, 'verification'), PA = path.join(T, 'source/public-artifacts');
const rel = (p) => path.relative(T, p) || '.';
const anyGlob = (...pats) => { for (const p of pats) { const m = fs.globSync(p).sort(); if (m.length) return m[0]; } return null; };
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
if (!fs.existsSync(T) || !fs.statSync(T).isDirectory()) { console.error(`rdea audit: 대상 폴더가 없습니다: ${T}`); process.exit(2); }

const toolFile = (name) => [path.join(LIB, 'lanes', name), path.join(LIB, name)].find((p) => fs.existsSync(p)) || path.join(LIB, 'lanes', name);
const SV = toolFile('self-verify.mjs');
const checklist = path.join(V, 'gate-checklist.json');
// [name, tool file name in tool/lib or null, artifact patterns, optional custom check]
const DIMS = [
  ['D1 route-space', 'discover-routes.mjs', [`${PA}/route-graph.json`, `${PA}/route-discovery*/route-graph.json`]],
  ['D2 static-pairs', 'score-local.mjs', [`${V}/local-capture/*/scorecard.json`, `${V}/loop-*/static-pairs.json`]],
  ['D3 asset-integrity', null, [`${PA}/resource-manifest.json`, `${V}/r15*.mjs`, `${V}/*asset*`, `${V}/diag-images*`]],
  ['D4 link-integrity', null, [checklist], () => ((read(checklist) || '').includes('broken_links') ? checklist : null), `${rel(checklist)} containing "broken_links"`],
  ['D5 effect-presence', 'self-verify.mjs', [`${PA}/self-verify*/gap-report.json`]],
  ['D6 end-state', null, [`${PA}/self-verify*/es_*.png`, `${PA}/self-verify*/endstate_*.png`]],
  ['D7 motion-curves', 'xcurve-probe.mjs', [`${V}/xcurve*.mjs`, `${V}/*trajectory*`]],
  ['D8 hover-pointer', 'interaction-crawler.mjs', [`${PA}/self-verify*/gap-report.json`]],
  ['D9 time-animation', null, [`${PA}/specs/entrance-anims.json`, `${PA}/shader/*.json`, `${V}/float-check*`]],
  ['D10 per-breakpoint', 'self-verify.mjs', [`${PA}/self-verify-mobile*/gap-report.json`]],
  ['D11 input-modality', null, [`${V}/*mobile*`, `${V}/*hittest*`]],
  ['D12 global-state', null, [`${V}/*theme*`, `${V}/final-verify*`, `${V}/verify-*.mjs`]],
  ['D13 content-drift', 'self-verify.mjs', [SV], () => ((read(SV) || '').includes('EXTERNAL-HREF') ? SV : null), `the EXTERNAL-HREF rule inside ${path.relative(path.dirname(LIB), SV)}`],
  ['D14 measurement', null, [`${V}/r11*.mjs`, `${V}/scorer-self-test.mjs`, `${V}/scorer-self-test.json`, `${V}/scorer-self-test.py`]],
];

// rdea M4.3 (approved): a lane that met an HTTP 4xx/5xx page leaves <out>/HTTP-FAIL.<lane>.json (lanes/common.mjs).
// A present marker in a folder a dimension reads its artifacts from makes that dimension FAIL, even if older
// artifacts are still there. Patterns = the artifact folders of each dimension above (D13 is a code check: none).
const MARKERS = {
  'D5 effect-presence': [`${PA}/self-verify*/HTTP-FAIL.*.json`],
  'D6 end-state': [`${PA}/self-verify*/HTTP-FAIL.*.json`],
  'D7 motion-curves': [`${V}/*trajectory*/HTTP-FAIL.*.json`, `${V}/*trajectory*/*/HTTP-FAIL.*.json`, `${V}/*trajectory*/*/*/HTTP-FAIL.*.json`], // last: motion-curves/<side>-<bp>/
  'D8 hover-pointer': [`${PA}/self-verify*/HTTP-FAIL.*.json`],
  'D9 time-animation': [`${PA}/specs/HTTP-FAIL.*.json`, `${PA}/shader/HTTP-FAIL.*.json`],
  'D10 per-breakpoint': [`${PA}/self-verify-mobile*/HTTP-FAIL.*.json`],
};
// rdea M4.4 (approved): capture-local writes run.json with usable:false when a clone document answered an unexpected
// HTTP status (lib/local-capture.mjs). Such a run.json among a dimension's artifact folders makes it FAIL, like a marker.
const UNUSABLE_RUNS = {
  'D2 static-pairs': [`${V}/local-capture/*/run.json`],
};
const unusableRun = (name) => {
  for (const p of UNUSABLE_RUNS[name] || []) for (const f of fs.globSync(p).sort()) { let j; try { j = JSON.parse(read(f)); } catch { continue; } if (j && j.usable === false) return { f, j }; }
  return null;
};
const counts = { PASS: 0, FAIL: 0, NOT_RUN: 0 };
console.log(`GATE INTEGRITY AUDIT — ${T}`);
for (const [name, tool, pats, custom, lookedText] of DIMS) {
  const toolPath = tool ? toolFile(tool) : null;
  const toolOk = !toolPath || fs.existsSync(toolPath);
  const found = custom ? custom() : anyGlob(...pats);
  const marker = anyGlob(...(MARKERS[name] || []));
  const unusable = unusableRun(name);
  const status = marker || unusable ? 'FAIL' : found ? 'PASS' : !toolOk ? 'NOT_RUN' : 'FAIL';
  counts[status]++;
  const toolTxt = !tool ? '-' : toolOk ? `${path.relative(path.dirname(LIB), toolPath)} ok` : `lib/lanes/${tool} NOT IN PACKAGE`;
  console.log(`  ${status.padEnd(7)} ${name.padEnd(19)} tool=${toolTxt}`);
  console.log(`          looked for: ${lookedText || pats.map(rel).join(' | ')}`);
  console.log(`          found: ${found ? rel(found) : '-'}`);
  if (marker) { let m = {}; try { m = JSON.parse(read(marker)); } catch {} console.log(`          HTTP-FAIL: ${rel(marker)} (${m.lane || '?'}: HTTP ${m.status ?? '?'} ${m.side || ''} ${m.url || m.reason || ''}) — 이 차원의 산출물을 쓸 수 없음`); }
  if (unusable) { const sf = unusable.j.http_status_fails || []; console.log(`          UNUSABLE: ${rel(unusable.f)} usable:false${sf.length ? ` (HTTP 상태 실패 ${sf.length}건, 예: ${sf.slice(0, 2).join(' | ')})` : ''} — 이 차원의 산출물을 쓸 수 없음`);  for (const r of (unusable.j.reasons || []).slice(0, 4)) console.log(`          사유: ${r}`); }
}
// header-vs-code integrity for self-verify (the flaw class that triggered R19)
const sv = read(SV);
if (sv == null) {
  counts.NOT_RUN++;
  console.log(`  NOT_RUN header-vs-code (self-verify): lib/lanes/self-verify.mjs NOT IN PACKAGE (looked for: ${path.relative(path.dirname(LIB), SV)})`);
} else {
  const implemented = { EFFECT: sv.includes('effect_mismatch'), 'END-STATE': sv.includes('endstate') || sv.includes('endState'), MOTION: sv.includes('motion_mismatch'), HOVER: sv.includes('hover_mismatch') };
  const bad = Object.values(implemented).filter((v) => !v).length;
  counts[bad ? 'FAIL' : 'PASS']++;
  console.log(`  ${bad ? 'FAIL   ' : 'PASS   '} header-vs-code (self-verify): ${JSON.stringify(Object.fromEntries(Object.entries(implemented).map(([k, v]) => [k, v ? 'ok' : 'PROSE-ONLY!'])))}`);
}
console.log('EXCLUDED (recorded): D15 a11y, D16 network/error states');
const all = counts.PASS + counts.FAIL + counts.NOT_RUN;
console.log(`RESULT: ${counts.PASS === all ? 'PASS' : `NOT PASSED (PASS ${counts.PASS}, FAIL ${counts.FAIL}, NOT_RUN ${counts.NOT_RUN} of ${all})`}`);
process.exit(counts.PASS === all ? 0 : 1);
