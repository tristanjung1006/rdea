// rdea M4.14 (approved): every process that opens a guarded (live) context writes
// <target>/verification/guard-stats.<lane>.json, so a live run's cost and safety can be read from disk afterwards.
//   - armed by guard.mjs on the first newGuardedContext() of the process; a process that never opens one writes nothing
//   - written once at arming (state "running") and again on process exit (state "exited", with the exit code). The exit
//     handler also runs on process.exit(6) (HTTP-FAIL), process.exit(75) (rate breaker) and an uncaught error (code 1).
//     A SIGKILL / SIGTERM cannot run it: the file then still says "running", which marks it as incomplete.
//   - a rerun of the same lane replaces the file (lane = the script's file name, as common.mjs LANE_NAME)
//   - (M4.15, approved) the name carries the lane's --side and --rep when given: guard-stats.<lane>[.<side>][.rep<N>].json,
//     so a rerun replaces only the file of the same lane, side and rep (motion-curves live rep0 and rep1 keep two files)
// Counts come from guard.mjs (guardStats()); this module only shapes and writes them. It changes no guard behaviour.
import fs from 'node:fs';
import path from 'node:path';

const TOOL_DIR = path.resolve(import.meta.dirname, '..');
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(TOOL_DIR, 'package.json'), 'utf8')).version; } catch { return null; } })();
export const STATS_LANE = path.basename(process.argv[1] || 'lane', '.mjs');
let armed = false;
const argOf = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? String(process.argv[i + 1] ?? '') : null; };
const SIDE = argOf('side'), REP = argOf('rep');
export const STATS_SUFFIX = (SIDE && /^[a-z]+$/.test(SIDE) ? '.' + SIDE : '') + (REP && /^\d+$/.test(REP) ? '.rep' + REP : '');

/** stats(): guardStats() of guard.mjs; root: target folder; flag: the rate-breaker flag file. */
export function armGuardStatsFile({ root, flag, stats }) {
  if (armed) return; armed = true;
  const file = path.join(root, 'verification', `guard-stats.${STATS_LANE}${STATS_SUFFIX}.json`);
  const started = new Date(Date.now() - process.uptime() * 1000).toISOString();
  const write = (state, code) => {
    const s = stats();
    const nonGet = {}, refused = {}, otherBlocks = {};
    for (const [k, n] of Object.entries(s.aborted_by_host_method_type)) {
      const [host, method, , reason] = k.split('|');
      if (method !== 'GET' && method !== 'HEAD') nonGet[host] = (nonGet[host] || 0) + n;
      else if (reason === 'host-not-allowlisted') refused[host] = (refused[host] || 0) + n;
      else otherBlocks[`${host}|${reason}`] = (otherBlocks[`${host}|${reason}`] || 0) + n;
    }
    let breaker = { tripped: false };
    try { if (fs.existsSync(flag)) breaker = { tripped: true, flag, record: JSON.parse(fs.readFileSync(flag, 'utf8')) }; } catch { breaker = { tripped: true, flag, record: null }; }
    const rec = {
      lane: STATS_LANE, side: SIDE, rep: REP == null ? null : +REP, state, exit_code: code ?? null, rdea_version: VERSION, pid: process.pid, argv: process.argv.slice(2),
      started_at: started, ended_at: state === 'exited' ? new Date().toISOString() : null,
      live_page_loads: s.page_loads, page_loads_by_status: s.page_loads_by_status,
      responses_total: Object.values(s.responses_by_host_method).reduce((a, m) => a + Object.values(m).reduce((x, y) => x + y, 0), 0),
      responses_by_host_method: s.responses_by_host_method,
      blocked_non_get_by_host: nonGet,
      refused_non_allowlisted_hosts: refused,
      other_blocked_get_by_host_reason: otherBlocks,
      allowed_requests_by_host: s.allowed_by_host,
      redirect_hops: s.redirect_hops ?? 0, proxy_refused_by_host_method_reason: s.proxy_refused_by_host_method_reason || {}, proxy_server: s.proxy_server ?? null, // rdea P12
      breaker,
      notes: 'page loads = main-frame document responses in guarded contexts (incl. click and redirect navigations); responses = every response a guarded context received (incl. the guard cache fulfils); blocked/refused = requests the guard aborted (incl. its own self-test legs); redirect_hops = redirect hops that passed the guard rule; proxy_refused = requests and CONNECT tunnels the guard proxy refused (P12)',
    };
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(rec, null, 1)); } catch {}
  };
  write('running', null);
  process.on('exit', (code) => write('exited', code));
}
