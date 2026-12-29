#!/usr/bin/env node
// rdea M4 port of the former clone-site skill script interaction-parity.py, Python -> Node (one runtime, as gate-audit). Offline.
// Same matching, effects, counts, report fields and console lines. Port details:
//   - Python round() is round-half-even on the exact binary value; pyRound() reproduces it (positions are x + w/2, so
//     .5 ties are common).
//   - json.dump(indent=2) is reproduced: ensure_ascii escapes, floats keep ".0" (interaction_parity_pct).
//   - Python iterated each element's effect SET in hash order (PYTHONHASHSEED-randomised, so gap_detail order varied
//     run to run); the port iterates in sorted order (deterministic). Counts are unaffected.
//   - default inputs/outputs are target-relative (the .py needed both ledger paths and wrote to ".").
// R13 — Interaction parity (POSITION-MATCHED). Diff a LIVE interaction-ledger against
// a LOCAL one to verify the clone reproduces the same interactions.
// Visual clones place elements at the SAME page positions, so we match LIVE↔LOCAL elements by (route, tag,
// bounding-box proximity) and fall back to a normalized-text key. Then compare the effect set of each matched pair.
// Effects: click:route, click:state, hover, pointer-follow, focus, animated.
// interaction_parity = reproduced_live_effects / total_live_effects.
//
// Usage: rdea interaction-parity [--bp desktop] [--live <ledger>] [--local <ledger>] [--out DIR] [--posTol 40]
//   defaults: source/public-artifacts/interaction-crawl/{live,local}-<bp>/interaction-ledger.json,
//             out source/public-artifacts/interaction-parity-<bp>/parity-report.json
import fs from 'node:fs';
import path from 'node:path';

const A = process.argv.slice(2); const opt = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const ROOT = path.resolve(process.env.RDEA_TARGET || process.cwd());
const BPN = opt('bp', 'desktop');
const LIVE_F = opt('live') ? path.resolve(opt('live')) : path.join(ROOT, `source/public-artifacts/interaction-crawl/live-${BPN}/interaction-ledger.json`);
const LOCAL_F = opt('local') ? path.resolve(opt('local')) : path.join(ROOT, `source/public-artifacts/interaction-crawl/local-${BPN}/interaction-ledger.json`);
const OUT = opt('out') ? path.resolve(opt('out')) : path.join(ROOT, `source/public-artifacts/interaction-parity-${BPN}`);
const POS_TOL = parseInt(opt('posTol', '40'), 10); // px center-distance tolerance
for (const f of [LIVE_F, LOCAL_F]) if (!fs.existsSync(f)) { console.error(`rdea interaction-parity: 레저 파일이 없습니다: ${f} (rdea interaction-crawler --side live|local 로 만든다)`); process.exit(2); }
// rdea M4.2: a ledger whose crawl hit an HTTP 4xx/5xx page is unusable (marker written by lanes/common.mjs)
for (const f of [LIVE_F, LOCAL_F]) { const m = path.join(path.dirname(f), 'HTTP-FAIL.interaction-crawler.json'); if (fs.existsSync(m)) {
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'HTTP-FAIL.interaction-parity.json'), JSON.stringify({ lane: 'interaction-parity', usable: false, reason: 'input ledger from a crawl that hit HTTP 4xx/5xx', marker: m, at: new Date().toISOString() }, null, 1));
  console.error(`rdea interaction-parity: 입력 레저의 크롤이 HTTP 4xx/5xx 페이지를 만나 쓸 수 없습니다 (${m}).\n크롤을 고쳐 다시 실행한 뒤 비교하세요. 결과를 만들지 않았습니다 (FAIL, 종료 코드 6).`); process.exit(6); } }
if (fs.existsSync(path.join(OUT, 'HTTP-FAIL.interaction-parity.json'))) fs.rmSync(path.join(OUT, 'HTTP-FAIL.interaction-parity.json'));
fs.mkdirSync(OUT, { recursive: true });
const live = JSON.parse(fs.readFileSync(LIVE_F, 'utf8'));
const local = JSON.parse(fs.readFileSync(LOCAL_F, 'utf8'));

// ---- Python compatibility -----------------------------------------------------------------------------------------
const cp = (s) => Array.from(s); // code points (Python str indexing)
const pslice = (s, n) => cp(s).slice(0, n).join('');
const pad = (s, n) => { s = String(s); const l = cp(s).length; return l >= n ? s : s + ' '.repeat(n - l); };
/** Python round(x, nd): round-half-even on the exact decimal expansion of the double. nd=0 returns an int. */
function pyRound(x, nd = 0) {
  if (!Number.isFinite(x)) return x;
  const neg = x < 0; const s = Math.abs(x).toFixed(100); // exact for doubles of this magnitude
  const [ip, fp] = s.split('.');
  const keep = (ip + fp.slice(0, nd)).split('').map(Number); const rest = fp.slice(nd);
  const first = +rest[0], tail = /[1-9]/.test(rest.slice(1));
  const last = keep[keep.length - 1];
  const up = first > 5 || (first === 5 && (tail || last % 2 === 1));
  if (up) { let i = keep.length - 1; while (i >= 0) { if (keep[i] === 9) { keep[i] = 0; i--; } else { keep[i]++; break; } } if (i < 0) keep.unshift(1); }
  const digits = keep.join(''); const il = digits.length - nd;
  const v = Number(nd ? digits.slice(0, il) + '.' + digits.slice(il) : digits);
  return neg ? -v : v;
}
const pyListRepr = (a) => '[' + a.map((x) => (typeof x === 'string' ? `'${x}'` : String(x))).join(', ') + ']';
const FLOAT_KEYS = new Set(['interaction_parity_pct']);
function pyJson(obj) {
  const s = JSON.stringify(obj, (k, v) => (FLOAT_KEYS.has(k) && Number.isInteger(v) ? `__PYFLOAT__${v}.0` : v), 2);
  return s.replace(/"__PYFLOAT__([-\d.]+)"/g, '$1').replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

// ---- the .py logic -------------------------------------------------------------------------------------------------
function route_of(nodekey) {
  let s = (nodekey || '');
  { const i = s.indexOf('://'); if (i >= 0) s = s.slice(i + 3); }
  if (s.includes('/')) s = '/' + s.slice(s.indexOf('/') + 1); else s = '/';
  return s.split('§')[0].replace(/\/+$/, '') || '/';
}
const ntext = (e) => pslice((e.el || '').replace(/\s+/g, ' ').trim().toLowerCase(), 60);
function effects(e) {
  const s = new Set();
  if (e.click === 'route' || e.click === 'state') s.add('click:' + e.click);
  if (e.hover) s.add('hover');
  if (e.pointerFollow) s.add('pointer-follow');
  if (e.animated) s.add('animated');
  if (e.focus) s.add('focus');
  return s;
}
function rows(ledger) {
  const out = [];
  for (const e of ledger.ledger || []) {
    if (e.unreached || e.sampledDup) continue;
    const p = e.pos || {};
    const g = (k, d) => (k in p ? p[k] : d);
    out.push({
      route: route_of(e.node), tag: e.tag ?? null, ntext: ntext(e),
      cx: g('x', -1e9) + g('w', 0) / 2, cy: g('y', -1e9) + g('h', 0) / 2,
      haspos: 'pos' in e && e.pos != null,
      eff: effects(e), label: e.el ?? null,
    });
  }
  return out;
}
const L = rows(live);
const C = rows(local);
const by_route = new Map(); const by_text = new Map();
for (const c of C) { if (!by_route.has(c.route)) by_route.set(c.route, []); by_route.get(c.route).push(c); by_text.set(c.route + '\u0000' + c.ntext, c); }
const used = new Set();
function match(lv) {
  let best = null, bestd = POS_TOL + 1;
  if (lv.haspos) {
    for (const c of by_route.get(lv.route) || []) {
      if (used.has(c) || c.tag !== lv.tag || !c.haspos) continue;
      const d = Math.abs(c.cx - lv.cx) + Math.abs(c.cy - lv.cy);
      if (d < bestd) { best = c; bestd = d; }
    }
  }
  if (best !== null) { used.add(best); return best; }
  const c = by_text.get(lv.route + '\u0000' + lv.ntext);
  if (c && !used.has(c) && lv.ntext) { used.add(c); return c; }
  return null;
}
const gaps = [], absent = [];
let live_eff = 0, matched_eff = 0;
for (const lv of L) {
  if (!lv.eff.size) continue;
  const m = match(lv);
  if (m === null) {
    absent.push({ route: lv.route, tag: lv.tag, label: pslice(lv.label || '', 50), live_effects: [...lv.eff].sort(), pos: [pyRound(lv.cx), pyRound(lv.cy)] });
    live_eff += lv.eff.size; continue;
  }
  for (const eff of [...lv.eff].sort()) {
    live_eff += 1;
    if (m.eff.has(eff)) matched_eff += 1;
    else gaps.push({ route: lv.route, label: pslice(lv.label || '', 46), live_effect: eff, local_has: m.eff.size ? [...m.eff].sort() : '(none)' });
  }
}
const parity = live_eff ? pyRound(matched_eff / live_eff * 100, 1) : 100.0;
const report = { interaction_parity_pct: parity, match_mode: 'position+normtext', pos_tol_px: POS_TOL,
  live_effects: live_eff, reproduced: matched_eff, effect_gaps: gaps.length,
  elements_absent_locally: absent.length, gap_detail: gaps.slice(0, 200), absent_detail: absent.slice(0, 120) };
fs.writeFileSync(path.join(OUT, 'parity-report.json'), pyJson(report));
const pyNum = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
console.log(`interaction_parity: ${pyNum(parity)}%  (reproduced ${matched_eff}/${live_eff} live effects)`);
console.log(`effect gaps (matched element, missing effect): ${gaps.length}`);
for (const g of gaps.slice(0, 18)) console.log(`  [${pad(g.live_effect, 13)}] ${pad(g.route, 22)} «${g.label}»  local=${Array.isArray(g.local_has) ? pyListRepr(g.local_has) : g.local_has}`);
if (gaps.length > 18) console.log(`  ... +${gaps.length - 18} more`);
console.log(`elements ABSENT locally (no positional/text match): ${absent.length}`);
for (const a of absent.slice(0, 18)) console.log(`  ${pad(a.tag, 7)} @${pyListRepr(a.pos)} «${a.label}» live=${pyListRepr(a.live_effects)}`);
if (absent.length > 18) console.log(`  ... +${absent.length - 18} more`);
console.log('→', path.join(OUT, 'parity-report.json'));
