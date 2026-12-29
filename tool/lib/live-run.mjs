// rdea P11 (approved 2026-12-12): `rdea live-run --target <t> --plan <file> [--rehearsal <local-url>] [--overlay <f>]`
// Runs a planned live run step by step, each step a child `rdea <args> --target <t>` in its own process group, and stops
// the run on the rules below. Rules: tool/README.md "계획된 라이브 실행". Port of the M4.13-M4.19 scratch hook/watcher/driver.
//
// Plan (JSON): { "budget": <page loads>, "bracket": { "routes": ["/", ...], "bps": ["desktop", ...] },
//               "steps": [ { "name": "SV-1", "args": ["self-verify", "--routes", "/", "--bp", "desktop"], "live": true }, ... ],
//               "fresh": ["<target-relative path>", ...] }   (optional: deleted before the run, both modes)
//   "live": false marks a step that opens no live (guarded) context (e.g. a --side local run or a scoring pass).
// W1 blocked non-GET (tails <step target>/verification/guard-aborts.jsonl), in this order:
//   0. (P12, approved 2026-12-13) a record of type exactly "proxy-hop" (the guard proxy refused a request or CONNECT
//      tunnel; nothing left the machine): counted per step (run.json proxy_refused, aborts/<step>.json), never a stop.
//      Matched on the record type, which only the proxy writes (route aborts carry a Playwright resource type), never on
//      the method name, so a route-aborted request cannot be reclassified.
//   1. guard self-test leg: exact (method, url) in selfTestLegs() of that target, or the guard's keepalive sink
//      POST http://127.0.0.1:<port>/keepalive; held until a guard-selftest-runs.jsonl record of the same label appears
//      within 5 s (exempt), else a stop
//   2. the reference origin's host: always a stop
//   3. config live.analytics_vendors (host = exact, domain = itself or *.domain on a dot boundary; methods default POST):
//      recorded, not a stop
//   4. anything else: a stop
// W2 budget: each child gets RDEA_LIVE_LOAD_BUDGET = budget - loads so far (guard G4 exits 77 in-process); loads are read
//    from the child's guard-stats file. A live step without an exited guard-stats file stops the run (78, no-stats).
// W3 rehearsal: --rehearsal <localhost url> runs the same plan with that URL as the reference (overlay written to the
//    run folder, the URL's host allowlisted, RDEA_DNS_SINKHOLE=1). A live run REQUIRES a passing rehearsal of the same
//    plan (sha256 of the plan file) that ended at most REHEARSAL_MAX_AGE_H hours ago. No skip flag.
// W4 bracket: `capture --steps extract --only <slugs> --bps <bps>` into fresh bracket-start/ and bracket-end/ folders
//    (config + allow-hosts + overlay + route file copied); tokenDiff of every job's reference_token. A build-identity
//    difference or a missing token = void (VOID.json, exit 79); an HTML-hash-only difference = run.json warning (P11.1).
//    A run stopped before the end bracket is incomplete, not void.
// Pass (P11.1): no stop, builds equal, every step exit 0 or 1. Only a passing rehearsal unlocks live.
// Exit codes: 0 complete (every step 0, builds equal); 1-5 first failing lane code (run completed, builds equal);
//   6 two consecutive exit-6 steps; 75 breaker; 76 guard leak (or leak flag present); 77 budget; 78 watcher stop;
//   79 void; 2 refused (plan/config/rehearsal requirement); 130 interrupted.
// Files: verification/live-run/<id>/ run.json, logs/<step>.txt, stats/<step>/guard-stats.*.json, aborts/<step>.json,
//   bracket-start/, bracket-end/, rehearsal-overlay.json (rehearsal), VOID.json (void).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig, ConfigError, deepMerge, routesFileOf, LOCAL_HOSTS, DEFAULT_OVERLAY, vendorMatches } from './config.mjs';
import { slugOf } from './slug.mjs';
import { tokenDiff } from './reference-token.mjs';

export const REHEARSAL_MAX_AGE_H = 24;
const LIB = path.dirname(fileURLToPath(import.meta.url));
const RDEA = path.join(LIB, '..', 'bin', 'rdea.mjs');
const PAIR_MS = 5000;
const SINK_RE = /^http:\/\/127\.0\.0\.1:\d+\/keepalive$/;

const argv = process.argv.slice(2);
const flag = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
const die = (msg, code = 2) => { console.error('rdea live-run: ' + msg); process.exit(code); };
for (let i = 0; i < argv.length; i++) { if (!['--target', '--plan', '--rehearsal', '--overlay'].includes(argv[i])) die(`알 수 없는 인수: ${argv[i]}`); if (argv[i + 1] == null) die(`옵션 ${argv[i]}에 값이 없습니다.`); i++; }
const TARGET = path.resolve(flag('target') || process.cwd());
const PLAN_FILE = flag('plan') ? path.resolve(flag('plan')) : die('--plan <파일>이 필요합니다.');
const REH_URL = flag('rehearsal');
const MODE = REH_URL ? 'rehearsal' : 'live';

let T;
try { T = loadConfig(TARGET, { overlay: flag('overlay') ? path.resolve(flag('overlay')) : null }); }
catch (e) { if (e instanceof ConfigError) die(e.message); throw e; }
const VER = path.join(T.ROOT, 'verification');

// ---- plan ---------------------------------------------------------------------------------------------------------
let planBytes, plan;
try { planBytes = fs.readFileSync(PLAN_FILE); plan = JSON.parse(planBytes.toString('utf8')); } catch (e) { die(`plan을 읽을 수 없습니다: ${String(e.message).slice(0, 200)}`); }
const PLAN_SHA = crypto.createHash('sha256').update(planBytes).digest('hex');
{
  const P = [];
  if (!(Number.isInteger(plan.budget) && plan.budget > 0)) P.push('"budget"은 양의 정수(페이지 로드 수)여야 합니다.');
  const b = plan.bracket;
  if (!(b && Array.isArray(b.routes) && b.routes.length && b.routes.every((r) => typeof r === 'string' && r.startsWith('/')))) P.push('"bracket.routes"는 "/"로 시작하는 경로 배열이어야 합니다.');
  const bpNames = new Set((T.cfg.breakpoints || []).map((x) => x.name));
  if (!(b && Array.isArray(b.bps) && b.bps.length && b.bps.every((x) => bpNames.has(x)))) P.push(`"bracket.bps"는 설정의 breakpoint 이름 배열이어야 합니다 (${[...bpNames].join(', ')}).`);
  if (!(Array.isArray(plan.steps) && plan.steps.length)) P.push('"steps" 배열이 비어 있습니다.');
  const names = new Set(['bracket-start', 'bracket-end']);
  for (const [i, s] of (plan.steps || []).entries()) {
    if (!(s && typeof s.name === 'string' && /^[A-Za-z0-9._-]+$/.test(s.name))) { P.push(`steps[${i}].name은 [A-Za-z0-9._-] 문자열이어야 합니다.`); continue; }
    if (names.has(s.name)) P.push(`steps 이름 중복(또는 예약어): ${s.name}`); names.add(s.name);
    if (!(Array.isArray(s.args) && s.args.length && s.args.every((a) => typeof a === 'string'))) P.push(`steps[${i}].args는 문자열 배열이어야 합니다 (첫 값 = rdea 명령).`);
    else if (s.args.some((a) => a === '--target' || a === '--overlay')) P.push(`steps[${i}].args에 --target/--overlay를 쓰지 않습니다 (live-run이 정함).`);
    else if (['live-run', 'init', 'setup', 'get', 'gallery', 'save'].includes(s.args[0])) P.push(`steps[${i}]: ${s.args[0]}는 live-run 단계로 실행할 수 없습니다.`);
    if (s.live != null && typeof s.live !== 'boolean') P.push(`steps[${i}].live는 true/false여야 합니다.`);
  }
  for (const f of plan.fresh || []) {
    const abs = path.resolve(T.ROOT, String(f)); const rel = path.relative(T.ROOT, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.startsWith(path.join('verification', 'live-run')) || abs === T.file) P.push(`"fresh" 경로가 대상 폴더 안이 아니거나 지울 수 없는 경로입니다: ${f}`);
  }
  if (P.length) die('plan 오류 (' + PLAN_FILE + '):\n' + P.map((m) => '  - ' + m).join('\n'));
}

// ---- preconditions --------------------------------------------------------------------------------------------------
if (fs.existsSync(path.join(VER, 'GUARD-LEAK.json'))) die(`GUARD-LEAK.json이 있습니다 (${VER}). 사고 기록을 읽고 사람이 지운 뒤에 실행하세요.`, 76);
if (fs.existsSync(path.join(VER, 'RATE-BREAKER-TRIPPED.json'))) die(`RATE-BREAKER-TRIPPED.json이 있습니다 (${VER}). 사고 기록을 읽고 사람이 지운 뒤에 실행하세요.`, 75);
let REH_HOST = null;
if (MODE === 'rehearsal') {
  let U; try { U = new URL(REH_URL); } catch { die(`--rehearsal URL이 올바르지 않습니다: ${REH_URL}`); }
  if (!/^https?:$/.test(U.protocol) || !LOCAL_HOSTS.has(U.hostname)) die(`--rehearsal은 localhost 주소(로컬 클론)여야 합니다: ${REH_URL}`);
  REH_HOST = U.hostname;
}
const RUNS_DIR = path.join(VER, 'live-run');
function passingRehearsal() {
  let best = null;
  for (const d of fs.existsSync(RUNS_DIR) ? fs.readdirSync(RUNS_DIR) : []) {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(RUNS_DIR, d, 'run.json'), 'utf8')); } catch { continue; }
    if (r.mode !== 'rehearsal' || r.pass !== true || r.plan_sha256 !== PLAN_SHA || !r.ended_at) continue;
    const ageH = (Date.now() - Date.parse(r.ended_at)) / 3600e3;
    if (ageH >= 0 && ageH <= REHEARSAL_MAX_AGE_H && (!best || r.ended_at > best.ended_at)) best = { id: d, ended_at: r.ended_at, age_h: +ageH.toFixed(2) };
  }
  return best;
}
const REHEARSAL_REF = MODE === 'live' ? passingRehearsal() : null;
if (MODE === 'live' && !REHEARSAL_REF) die(`이 plan(sha256 ${PLAN_SHA.slice(0, 12)})으로 ${REHEARSAL_MAX_AGE_H}시간 안에 통과한 리허설이 없습니다. 먼저 \`rdea live-run --target ${TARGET} --plan ${PLAN_FILE} --rehearsal <로컬 클론 URL>\`을 실행하세요.`);

// ---- run folder, overlay ------------------------------------------------------------------------------------------------
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const RUN_ID = `${MODE}-${stamp}`;
const RUN = path.join(RUNS_DIR, RUN_ID);
if (fs.existsSync(RUN)) die(`실행 폴더가 이미 있습니다: ${RUN}`);
for (const d of ['logs', 'stats', 'aborts']) fs.mkdirSync(path.join(RUN, d), { recursive: true });
let OVERLAY = T.overlayFile; // live: the target's own overlay (or none)
if (MODE === 'rehearsal') {
  const base = T.overlayFile ? JSON.parse(fs.readFileSync(T.overlayFile, 'utf8')) : {};
  const U = new URL(REH_URL);
  const over = { reference_url: U.origin + '/', network_guard: { allow_hosts: [...T.allowDef.filter((h) => h.host !== REH_HOST), { host: REH_HOST, why: 'rdea live-run rehearsal: the local clone stands in for the reference' }] } };
  if (T.cfg.entry_url) { const E = new URL(T.cfg.entry_url); over.entry_url = U.origin + E.pathname + E.search; }
  OVERLAY = path.join(RUN, 'rehearsal-overlay.json');
  fs.writeFileSync(OVERLAY, JSON.stringify(deepMerge(base, over), null, 1));
}
const EFF = loadConfig(T.ROOT, { overlay: OVERLAY }); // effective config of the children (rehearsal: local origin)
const ORIGIN_HOST = new URL(EFF.ORIGIN).hostname;
const VENDORS = (T.cfg.live && T.cfg.live.analytics_vendors) || [];
const childEnv = { ...process.env };
delete childEnv.RDEA_GUARD_CANFAIL; delete childEnv.RDEA_LIVE_LOAD_BUDGET; delete childEnv.RDEA_OVERLAY;
if (MODE === 'rehearsal') childEnv.RDEA_DNS_SINKHOLE = '1'; else delete childEnv.RDEA_DNS_SINKHOLE;

const run = {
  run_id: RUN_ID, mode: MODE, target: T.ROOT, plan_file: PLAN_FILE, plan_sha256: PLAN_SHA, budget: plan.budget, rehearsal_url: REH_URL || null,
  rehearsal_used: REHEARSAL_REF, rehearsal_max_age_h: REHEARSAL_MAX_AGE_H, reference_origin: EFF.ORIGIN, overlay: OVERLAY,
  vendors: VENDORS.map((v) => ({ host: v.host, domain: v.domain, methods: v.methods || ['POST'] })),
  started_at: new Date().toISOString(), ended_at: null, steps: [], loads_total: 0, stop: null, build: null, void: false, pass: false, exit_code: null,
};
const writeRun = () => fs.writeFileSync(path.join(RUN, 'run.json'), JSON.stringify(run, null, 1));
writeRun();

// ---- fresh ------------------------------------------------------------------------------------------------------------
for (const f of plan.fresh || []) fs.rmSync(path.resolve(T.ROOT, f), { recursive: true, force: true });

// ---- bracket folders ------------------------------------------------------------------------------------------------
function makeBracket(name) {
  const dir = path.join(RUN, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'verification'), { recursive: true });
  const cp = (rel) => { const src = path.join(T.ROOT, rel); if (fs.existsSync(src)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.copyFileSync(src, path.join(dir, rel)); } };
  cp(path.relative(T.ROOT, T.file));
  cp(path.join('verification', 'allow-hosts.json'));
  const rf = routesFileOf(T.cfg); if (rf) cp(rf);
  if (OVERLAY) fs.copyFileSync(OVERLAY, path.join(dir, DEFAULT_OVERLAY));
  return dir;
}

// ---- self-test legs per target folder (computed in a child: guard.mjs reads its target at import) ---------------------
const legCache = new Map();
function legsOf(dir) {
  if (legCache.has(dir)) return legCache.get(dir);
  // the target itself runs with OVERLAY (rehearsal: the rehearsal overlay, NOT the target's default overlay); a bracket
  // folder runs with the overlay copied into it
  const ov = dir === T.ROOT ? OVERLAY : (fs.existsSync(path.join(dir, DEFAULT_OVERLAY)) ? path.join(dir, DEFAULT_OVERLAY) : null);
  const env = { ...childEnv, RDEA_TARGET: dir }; if (ov) env.RDEA_OVERLAY = ov; else delete env.RDEA_OVERLAY;
  const code = `const { selfTestLegs } = await import(${JSON.stringify(pathToFileURL(path.join(LIB, 'guard.mjs')).href)}); console.log(JSON.stringify(selfTestLegs().legs.map((l) => ((l.init && l.init.method) || 'GET') + ' ' + l.url.slice(0, 200))));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  if (r.status !== 0) die(`가드 자가 시험 목록을 읽을 수 없습니다 (${dir}): ${(r.stderr || '').slice(0, 300)}`, 1);
  const s = new Set(JSON.parse(r.stdout.trim().split('\n').pop()));
  legCache.set(dir, s); return s;
}

// ---- one watched step -----------------------------------------------------------------------------------------------
const readJsonl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
let current = null;
function classify(a, legs) {
  if (legs.has(`${a.method} ${a.url}`) || (a.method === 'POST' && SINK_RE.test(a.url || ''))) return 'selftest';
  if (a.host === ORIGIN_HOST) return 'origin';
  if (VENDORS.some((v) => (v.methods || ['POST']).includes(a.method) && vendorMatches(v, a.host))) return 'vendor';
  return 'other';
}
function runStep(name, dir, args, live) {
  return new Promise((resolve) => {
    const V = path.join(dir, 'verification'); fs.mkdirSync(V, { recursive: true });
    const ABORTS = path.join(V, 'guard-aborts.jsonl'), STR = path.join(V, 'guard-selftest-runs.jsonl');
    const legs = legsOf(dir);
    const remaining = plan.budget - run.loads_total;
    const t0 = Date.now(), startedIso = new Date(t0).toISOString();
    let off = 0; try { off = fs.statSync(ABORTS).size; } catch {}
    const ov = dir === T.ROOT && OVERLAY ? ['--overlay', OVERLAY] : [];
    const full = [RDEA, ...args, '--target', dir, ...ov];
    const log = fs.openSync(path.join(RUN, 'logs', name + '.txt'), 'w');
    const child = spawn(process.execPath, full, { cwd: dir, detached: true, stdio: ['ignore', log, log], env: { ...childEnv, RDEA_LIVE_LOAD_BUDGET: String(Math.max(0, remaining)) } });
    const rec = { name, args, live, target_dir: path.relative(T.ROOT, dir) || '.', child_pid: child.pid, started_at: startedIso, ended_at: null, rc: null, signal: null, secs: null, loads: 0, stats_files: [], watcher_stop: null };
    const ab = { vendor_recorded_by_host: {}, selftest_exempt_by_host_method: {}, page_phase_non_get_by_host_method: {}, proxy_refused_by_host_method_reason: {} };
    let pending = [], stopped = null;
    current = { child, stop: (why) => stopNow(why) };
    const stopNow = (why) => { if (stopped) return; stopped = why; rec.watcher_stop = why; try { process.kill(-child.pid, 'SIGTERM'); } catch {} setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 3000); };
    const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
    const tick = (final) => {
      let buf = ''; try { buf = fs.readFileSync(ABORTS, 'utf8'); } catch {}
      const fresh = buf.slice(off), nl = fresh.lastIndexOf('\n');
      if (nl >= 0) {
        off += Buffer.byteLength(fresh.slice(0, nl + 1));
        for (const l of fresh.slice(0, nl).split('\n').filter(Boolean)) {
          let a; try { a = JSON.parse(l); } catch { continue; }
          if (a.type === 'proxy-hop') { bump(ab.proxy_refused_by_host_method_reason, `${a.host}|${a.method}|${a.reason}`); continue; } // P12 rule 0
          if (a.method === 'GET' || a.method === 'HEAD') continue;
          const c = classify(a, legs);
          if (c === 'selftest') { pending.push(a); continue; }
          bump(ab.page_phase_non_get_by_host_method, `${a.host}|${a.method}`);
          if (c === 'vendor') { bump(ab.vendor_recorded_by_host, a.host); continue; }
          stopNow({ rule: c === 'origin' ? 'W1 non-GET to the reference origin' : 'W1 unexpected blocked non-GET', record: a });
        }
      }
      if (pending.length) {
        const recs = readJsonl(STR); const keep = [];
        for (const a of pending) {
          if (recs.some((r) => r.label === a.label && r.at >= a.at && Date.parse(r.at) - Date.parse(a.at) <= PAIR_MS)) { bump(ab.selftest_exempt_by_host_method, `${a.host}|${a.method}`); continue; }
          if (final || Date.now() - Date.parse(a.at) > PAIR_MS) stopNow({ rule: 'W1 self-test URL without a self-test record within 5 s', record: a });
          else keep.push(a);
        }
        pending = keep;
      }
    };
    const iv = setInterval(() => tick(false), 200);
    child.on('exit', (code, sig) => setTimeout(() => {
      tick(true); clearInterval(iv); fs.closeSync(log); current = null;
      rec.rc = code; rec.signal = sig; rec.ended_at = new Date().toISOString(); rec.secs = Math.round((Date.now() - t0) / 1000);
      // stats files written by this step (mtime at or after the step start)
      fs.mkdirSync(path.join(RUN, 'stats', name), { recursive: true });
      let exited = 0, nonGetResp = 0;
      for (const f of fs.readdirSync(V).filter((x) => /^guard-stats\..+\.json$/.test(x))) {
        const p = path.join(V, f); if (fs.statSync(p).mtimeMs < t0 - 1000) continue;
        let s; try { s = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { continue; }
        if (s.started_at && Date.parse(s.started_at) < t0 - 5000) continue;
        fs.copyFileSync(p, path.join(RUN, 'stats', name, f));
        rec.stats_files.push({ file: f, state: s.state, exit_code: s.exit_code, live_page_loads: s.live_page_loads, responses_total: s.responses_total });
        rec.loads += s.live_page_loads || 0; if (s.state === 'exited') exited++;
        for (const m of Object.values(s.responses_by_host_method || {})) for (const [k, v] of Object.entries(m)) if (k !== 'GET' && k !== 'HEAD') nonGetResp += v;
      }
      rec.non_get_responses = nonGetResp;
      const pr = ab.proxy_refused_by_host_method_reason; // P12: counted, not a stop
      rec.proxy_refused = { count: Object.values(pr).reduce((x, y) => x + y, 0), hosts: [...new Set(Object.keys(pr).map((k) => k.split('|')[0]))], by_host_method_reason: { ...pr } };
      fs.writeFileSync(path.join(RUN, 'aborts', name + '.json'), JSON.stringify(ab, null, 1));
      resolve({ rec, stopped, exited });
    }, 500));
  });
}

// ---- interrupt ----------------------------------------------------------------------------------------------------------
let interrupted = false;
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { interrupted = true; if (current) current.stop({ rule: 'interrupted (' + s + ')' }); else finish(130); });

function finish(code) {
  run.ended_at = new Date().toISOString(); run.exit_code = code;
  // P11.1 다 (approved): a run passes only if nothing stopped, the builds are equal and every step exited 0 or 1
  // (1 = the lane found gaps). Any other exit (2, 4, 6, 75, a signal, ...) fails it, so a rehearsal with one does not unlock live.
  const badExits = run.steps.filter((s) => !(s.rc === 0 || s.rc === 1)).map((s) => `${s.name}:${s.rc ?? s.signal}`);
  run.step_exits_ok = badExits.length === 0; run.bad_step_exits = badExits;
  run.pass = !run.stop && !run.void && !!run.build && run.build.equal === true && badExits.length === 0 && code !== 130;
  writeRun();
  const st = run.stop ? ` STOP ${run.stop.rule}${run.stop.step ? ' in ' + run.stop.step : ''}` : '';
  console.log(`rdea live-run: ${MODE} ${RUN_ID} exit ${code} loads ${run.loads_total}/${plan.budget}${st}${run.void ? ' VOID' : ''}${run.build ? ' builds_equal=' + run.build.equal : ''}\n  ${path.join(RUN, 'run.json')}`);
  process.exit(code);
}

// ---- main ---------------------------------------------------------------------------------------------------------------
const slugs = plan.bracket.routes.map(slugOf);
const bracketArgs = ['capture', '--steps', 'extract', '--only', slugs.join(','), '--bps', plan.bracket.bps.join(',')];
const steps = [
  { name: 'bracket-start', dirFn: () => makeBracket('bracket-start'), args: bracketArgs, live: true },
  ...plan.steps.map((s) => ({ name: s.name, dirFn: () => T.ROOT, args: s.args, live: s.live !== false })),
  { name: 'bracket-end', dirFn: () => makeBracket('bracket-end'), args: bracketArgs, live: true },
];
let last6 = 0, firstLaneFail = 0;
console.log(`rdea live-run: ${MODE} ${RUN_ID} plan ${PLAN_SHA.slice(0, 12)} budget ${plan.budget} steps ${steps.length}${REHEARSAL_REF ? ` (rehearsal ${REHEARSAL_REF.id}, ${REHEARSAL_REF.age_h} h old)` : ''}`);
for (const s of steps) {
  const dir = s.dirFn();
  const { rec, stopped, exited } = await runStep(s.name, dir, s.args, s.live);
  run.steps.push(rec); run.loads_total += rec.loads; run.proxy_refused_total = (run.proxy_refused_total || 0) + rec.proxy_refused.count; writeRun();
  console.log(`  ${s.name.padEnd(16)} rc=${rec.rc}${rec.signal ? '/' + rec.signal : ''} ${rec.secs}s loads=${rec.loads} total=${run.loads_total}/${plan.budget}${rec.proxy_refused.count ? ' proxy_refused=' + rec.proxy_refused.count : ''}${stopped ? ' STOP ' + stopped.rule : ''}`);
  const stop = (code, rule, extra = {}) => { run.stop = { step: s.name, rule, ...extra }; finish(code); };
  if (interrupted) stop(130, 'interrupted');
  if (stopped) stop(78, stopped.rule, { record: stopped.record || null });
  if (rec.rc === 76 || fs.existsSync(path.join(dir, 'verification', 'GUARD-LEAK.json'))) stop(76, 'guard leak (G1/G2) or leak flag', { flag: path.join(dir, 'verification', 'GUARD-LEAK.json') });
  if (rec.non_get_responses > 0) stop(76, 'non-GET response in guard-stats');
  if (rec.rc === 75 || fs.existsSync(path.join(dir, 'verification', 'RATE-BREAKER-TRIPPED.json'))) stop(75, 'rate breaker');
  if (rec.rc === 77) stop(77, 'live load budget (G4)', { remaining_before_step: plan.budget - (run.loads_total - rec.loads) });
  if (run.loads_total > plan.budget) stop(77, 'live load budget (stats)');
  if (s.live && !exited) stop(78, 'no-stats: a live step left no exited guard-stats file');
  if (rec.rc === 6) { last6++; if (last6 >= 2) stop(6, 'two consecutive exit-6 steps'); } else last6 = 0;
  if (rec.rc !== 0 && rec.rc !== 6 && !firstLaneFail && !s.name.startsWith('bracket-')) firstLaneFail = rec.rc ?? 1;
  if (s.name.startsWith('bracket-') && rec.rc !== 0) stop(rec.rc ?? 1, `${s.name} capture failed`);
}
// W4 build comparison. P11.1 나 (approved): VOID only on a build-identity difference (deploy id / buildId, generator,
// chunk/module lists, or a missing token). A difference in the normalised served-HTML hash (or a failed live-seat
// normalisation guard, which only affects that hash) is recorded as a WARNING and does not void.
const tok = (bdir, bp, slug) => { try { return JSON.parse(fs.readFileSync(path.join(bdir, 'source', 'public-artifacts', 'hydrated-dom', bp, slug, 'job-meta.json'), 'utf8')).reference_token || null; } catch { return null; } };
const HTML_ONLY = /^(html_sha256:|LIVE-SEAT GUARD )/;
const rows = []; let equal = true; const warnings = [];
for (const bp of plan.bracket.bps) for (const slug of slugs) {
  const a = tok(path.join(RUN, 'bracket-start'), bp, slug), b = tok(path.join(RUN, 'bracket-end'), bp, slug);
  const diffs = !a || !b ? [`token missing: start ${!!a}, end ${!!b}`] : tokenDiff(a, b);
  const build = diffs.filter((d) => !HTML_ONLY.test(d)), html = diffs.filter((d) => HTML_ONLY.test(d));
  if (build.length) equal = false;
  if (html.length) warnings.push({ job: `${bp}/${slug}`, warning: 'served HTML differs between the brackets (build identity equal)', diffs: html });
  rows.push({ job: `${bp}/${slug}`, build_diffs: build, html_diffs: html });
}
run.build = { equal, rows }; run.warnings = warnings;
if (warnings.length) console.log(`  WARNING: served HTML differs between the brackets on ${warnings.map((w) => w.job).join(', ')} (build identity equal; not void)`);
if (!equal) { run.void = true; fs.writeFileSync(path.join(RUN, 'VOID.json'), JSON.stringify({ at: new Date().toISOString(), reason: 'start and end build identity differs (deploy id / buildId, generator, chunk or module lists) or a token is missing', rows }, null, 1)); finish(79); }
finish(firstLaneFail || 0);
