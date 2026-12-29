// rdea P11 `rdea live-run` (W1-W4): every stop path fires with its trigger and stays silent without it. No network: the
// reference and the clone are local servers; every W1 case runs in rehearsal mode (DNS sinkhole); the live-mode cases use
// a page with no third-party request. Test vendors: domain vendor.test, host one.other.test (test config only).
// Run: node tool/test/p11-live-run-test.mjs
import { startServer, tempDir, makeTarget, run, reporter, RDEA } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';

const R = reporter('p11-live-run-test');
let version = 1, buildVersion = 1;
const tall = (body, script = '') => `<!doctype html><html><head><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px sans-serif}.s{height:2400px;background:linear-gradient(#fff,#ccd)}</style></head><body><main><h1>${body}</h1><div class="s"></div></main>${script ? `<script>setTimeout(()=>{${script}},300)</script>` : ''}</body></html>`;
const post = (u) => `fetch(${JSON.stringify(u)},{method:'POST',body:'x'}).catch(()=>{})`;
const pages = {
  '/plain': (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(tall('plain v' + version).replace('</body>', `<script id="__NEXT_DATA__" type="application/json">{"buildId":"bid-${buildVersion}"}</script></body>`)); },
  '/netfail': tall('netfail').replace('</main>', '<img src="/reset.png" width="4" height="4"></main>'),
  '/reset.png': (q, r) => { q.socket.destroy(); },
  '/vendor': tall('vendor', post('https://x.vendor.test/m')),
  '/hostvendor': tall('hostvendor', post('https://one.other.test/m')),
  '/evil': tall('evil', post('https://evilvendor.test/m')),
  '/unknown': tall('unknown', post('https://other.test/m')),
  '/originpost': tall('originpost', post('/api/collect')),
  '/legurl': tall('legurl', post('https://api.example.test/orientation')),
  '/p429': (q, r) => { r.writeHead(429, { 'content-type': 'text/html' }); r.end('<p>slow down</p>'); },
  '/missing': (q, r) => { r.writeHead(404, { 'content-type': 'text/html' }); r.end('<p>404</p>'); },
  // P12: images whose allowlisted URL redirects to a foreign host over HTTPS (CONNECT) and plain HTTP; the guard proxy refuses
  // both hops (in rehearsal the proxy's DNS sinkhole), writing type "proxy-hop" records
  '/hops': tall('hops').replace('</main>', '<img src="/r-https" width="4" height="4"><img src="/r-http" width="4" height="4"></main>'),
  '/hopsevil': tall('hopsevil', post('https://evilvendor.test/m')).replace('</main>', '<img src="/r-https" width="4" height="4"></main>'),
  '/r-https': (q, r) => { r.writeHead(302, { location: 'https://hop.other.test/x.png' }); r.end(); },
  '/r-http': (q, r) => { r.writeHead(302, { location: 'http://hop.other.test/y.png' }); r.end(); },
};
const REF = await startServer(pages);
const CLONE = await startServer(pages);
const routes = Object.keys(pages);
const VENDORS = [
  { domain: 'vendor.test', methods: ['POST'], evidence: 'test fixture', approved: 'test' },
  { host: 'one.other.test', evidence: 'test fixture', approved: 'test' },
];
const EXTRA = [{ name: 'x_patch', url: 'https://api.example.test/rest/v1/posts?id=eq.0', init: { method: 'PATCH', body: '{}', mode: 'cors' } }, { name: 'x_post', url: 'https://api.example.test/orientation', init: { method: 'POST', body: '{}' } }];
// every test target also has a default overlay file (as frozen targets do): a rehearsal must still run with its own overlay
const withOverlay = (T) => { fs.writeFileSync(path.join(T, 'verification', 'rdea-overlay.json'), JSON.stringify({ _note: 'test default overlay' })); return T; };
const newTarget = (extra = {}) => withOverlay(makeTarget(tempDir('p11r'), { reference: REF.url + '/', local: `http://localhost:${CLONE.port}/`, routes, extra: { network_guard: { allow_hosts: [{ host: '127.0.0.1', why: 'local test reference' }], selftest_extra_urls: EXTRA }, live: { analytics_vendors: VENDORS }, ...extra } }));
const writePlan = (T, name, plan) => { const f = path.join(T, name + '.plan.json'); fs.writeFileSync(f, JSON.stringify(plan, null, 1)); return f; };
const sc = (route, name = 'SC-' + route.slice(1)) => ({ name, args: ['scroll-check', '--route', route, '--bp', 'desktop'] });
const plan = (steps, budget = 60) => ({ budget, bracket: { routes: ['/plain'], bps: ['desktop'] }, steps });
// newest run folder by run.json started_at (folder names start with the mode, so a name sort is not a time sort)
const runIds = (T) => { const d = path.join(T, 'verification', 'live-run'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };
const readRun = (T, id) => { const dir = path.join(T, 'verification', 'live-run', id); try { return { id, dir, ...JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')) }; } catch { return { id, dir, started_at: '' }; } };
const lastRun = (T, notIn = null) => { const all = runIds(T).filter((id) => !notIn || !notIn.has(id)).map((id) => readRun(T, id)).sort((a, b) => String(a.started_at).localeCompare(String(b.started_at))); return all.length ? all[all.length - 1] : null; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function liveRun(name, T, planFile, { rehearsal = true, want, check, during } = {}) {
  const before = new Set(runIds(T));
  let iv = null; if (during) iv = setInterval(() => during(T, before), 300);
  const r = await run([RDEA, 'live-run', '--target', T, '--plan', planFile, ...(rehearsal ? ['--rehearsal', REF.url + '/'] : [])], { timeout: 900000 });
  if (iv) clearInterval(iv);
  const L = lastRun(T, before); // only a run folder made by THIS invocation
  const pidsDead = L && L.steps ? L.steps.every((s) => !alive(s.child_pid)) : true;
  const extra = check ? check(L, r) : true;
  R.check(`${name.padEnd(46)} exit ${r.code} (want ${want})`, r.code === want && extra === true && pidsDead,
    [L && L.stop ? `stop: ${L.stop.rule} in ${L.stop.step}` : '', L ? `loads ${L.loads_total}` : '', typeof extra === 'string' ? extra : '', pidsDead ? '' : 'CHILD PROCESS STILL ALIVE', r.code !== want ? r.out.slice(-300) : ''].filter(Boolean).join(' | '));
  return { r, L };
}
const abortsOf = (L, step) => { try { return JSON.parse(fs.readFileSync(path.join(L.dir, 'aborts', step + '.json'), 'utf8')); } catch { return {}; } };

// ---- config refusals (check-config, exit 2) -------------------------------------------------------------------------
for (const [label, v, needle] of [
  ['vendor without evidence', { domain: 'vendor.test', approved: 'x' }, 'evidence'],
  ['vendor without approved', { domain: 'vendor.test', evidence: 'x' }, 'approved'],
  ['domain without a dot', { domain: 'test', evidence: 'x', approved: 'x' }, '점'],
  ['entry matching the origin host', { host: '127.0.0.1', evidence: 'x', approved: 'x' }, '원본 호스트'],
  ['GET in methods', { domain: 'vendor.test', methods: ['GET', 'POST'], evidence: 'x', approved: 'x' }, 'GET/HEAD'],
  ['both host and domain', { host: 'a.vendor.test', domain: 'vendor.test', evidence: 'x', approved: 'x' }, '정확히 하나'],
]) {
  const T = newTarget({ live: { analytics_vendors: [v] } });
  const r = await run([RDEA, 'check-config', '--target', T]);
  R.check(`config refuses ${label}: exit ${r.code} (want 2)`, r.code === 2 && r.out.includes(needle), r.out.split('\n').filter((l) => l.includes('analytics_vendors')).join(' ').slice(0, 160));
  fs.rmSync(T, { recursive: true, force: true });
}
{ const T = newTarget(); const r = await run([RDEA, 'check-config', '--target', T]); R.check(`config accepts the test vendor list: exit ${r.code} (want 0)`, r.code === 0, r.out.slice(-160)); fs.rmSync(T, { recursive: true, force: true }); }

// ---- W1 / W2 / W4 in rehearsal mode --------------------------------------------------------------------------------
const T = newTarget();
const okPlan = writePlan(T, 'ok', plan([sc('/vendor'), sc('/hostvendor'), { name: 'local-step', args: ['check-config'], live: false }]));
await liveRun('W1 vendor domain + vendor host recorded only', T, okPlan, { want: 0, check: (L) => {
  const a = abortsOf(L, 'SC-vendor'), b = abortsOf(L, 'SC-hostvendor');
  const ok = (a.vendor_recorded_by_host || {})['x.vendor.test'] > 0 && (b.vendor_recorded_by_host || {})['one.other.test'] > 0 && L.pass === true && L.build.equal === true && Object.keys(a.selftest_exempt_by_host_method || {}).some((k) => k.startsWith('api.example.test|'));
  return ok || JSON.stringify([a, b, L.pass]).slice(0, 300);
} });
for (const [route, rule] of [['/evil', 'W1 unexpected blocked non-GET'], ['/unknown', 'W1 unexpected blocked non-GET'], ['/originpost', 'W1 non-GET to the reference origin'], ['/legurl', 'W1 self-test URL without a self-test record within 5 s']]) {
  await liveRun(`W1 ${route} stops`, T, writePlan(T, route.slice(1), plan([sc(route)])), { want: 78, check: (L) => (L.stop && L.stop.rule === rule) || (L.stop && L.stop.rule) });
}
// P12 (approved 2026-12-13): a proxy-hop record is counted, never a W1 stop; a route-aborted non-GET still stops
await liveRun('W1 proxy-hop (https + http redirect) counted', T, writePlan(T, 'hops', plan([sc('/hops')])), { want: 0, check: (L) => {
  const st = L.steps.find((x) => x.name === 'SC-hops'), pr = abortsOf(L, 'SC-hops').proxy_refused_by_host_method_reason || {};
  return (!L.stop && L.pass === true && st.proxy_refused.count >= 2 && st.proxy_refused.hosts.includes('hop.other.test') && pr['hop.other.test|CONNECT|dns-sinkhole'] >= 1 && pr['hop.other.test|GET|dns-sinkhole'] >= 1 && L.proxy_refused_total === st.proxy_refused.count) || JSON.stringify([L.stop, st && st.proxy_refused]).slice(0, 300);
} });
await liveRun('W1 can-fail: proxy-hop + route-aborted POST stops', T, writePlan(T, 'hopsevil', plan([sc('/hopsevil')])), { want: 78, check: (L) => (L.stop && L.stop.rule === 'W1 unexpected blocked non-GET' && L.stop.record.host === 'evilvendor.test') || JSON.stringify(L.stop).slice(0, 200) });
// a route-style record (resource type, not "proxy-hop") with method CONNECT is not reclassified: the match is on the type.
// Appended once the step's log file exists (live-run opens it after it reads the aborts offset for that step).
await liveRun('W1 can-fail: CONNECT on a non-proxy record stops', T, writePlan(T, 'fakeconnect', plan([sc('/plain', 'SC-fake')])), { want: 78,
  during: (() => { let done = false; return (t, before) => { const L = lastRun(t, before); if (!done && L && L.dir && fs.existsSync(path.join(L.dir, 'logs', 'SC-fake.txt'))) { done = true; fs.appendFileSync(path.join(t, 'verification', 'guard-aborts.jsonl'), JSON.stringify({ at: new Date().toISOString(), label: 'test', host: 'spoof.test', method: 'CONNECT', type: 'fetch', reason: 'host-not-allowlisted', url: 'https://spoof.test/' }) + '\n'); } }; })(),
  check: (L) => (L.stop && L.stop.rule === 'W1 unexpected blocked non-GET' && L.stop.record.host === 'spoof.test') || JSON.stringify(L.stop).slice(0, 200) });
await liveRun('W2 budget 2 (bracket 1 + scroll-check)', T, writePlan(T, 'budget', plan([sc('/plain')], 2)), { want: 77, check: (L) => (L.stop && L.stop.step === 'SC-plain') || JSON.stringify(L.stop) });
await liveRun('W2 live step without guard-stats file', T, writePlan(T, 'nostats', plan([{ name: 'cfg-as-live', args: ['check-config'] }])), { want: 78, check: (L) => (L.stop && /^no-stats/.test(L.stop.rule)) || JSON.stringify(L.stop) });
await liveRun('child exit 75 (reference answers 429)', T, writePlan(T, 'p429', plan([sc('/p429')])), { want: 75, check: (L) => (L.stop && L.stop.rule === 'rate breaker') || JSON.stringify(L.stop) });
fs.rmSync(path.join(T, 'verification', 'RATE-BREAKER-TRIPPED.json'), { force: true }); // the test reads the incident above
await liveRun('two consecutive exit 6 (404 route)', T, writePlan(T, 'e6', plan([sc('/missing', 'M1'), sc('/missing', 'M2')])), { want: 6 });
// P11.1 나: an HTML-only difference is a warning, a build-identity difference voids
const flipAfterStart = (set) => { let done = false; return (t, before) => { const L = lastRun(t, before); if (!done && L && L.steps && L.steps.length >= 1) { set(); done = true; } }; };
await liveRun('W4 served HTML changes only -> warning, not void', T, writePlan(T, 'htmlonly', plan([sc('/plain', 'SC-h')])), { want: 0,
  during: flipAfterStart(() => { version = 2; }),
  check: (L) => (L.void === false && L.build.equal === true && (L.warnings || []).length === 1 && L.pass === true && !fs.existsSync(path.join(L.dir, 'VOID.json'))) || JSON.stringify([L.build, L.warnings]).slice(0, 300) });
version = 1;
await liveRun('W4 buildId changes -> void', T, writePlan(T, 'void', plan([sc('/plain', 'SC-b')])), { want: 79,
  during: flipAfterStart(() => { buildVersion = 2; }),
  check: (L) => (L.void === true && fs.existsSync(path.join(L.dir, 'VOID.json')) && L.build.rows.some((r) => r.build_diffs.some((d) => /next_build_id/.test(d)))) || JSON.stringify(L.build).slice(0, 300) });
buildVersion = 1;
await liveRun('W4 unchanged reference -> not void', T, writePlan(T, 'novoid', plan([sc('/plain')])), { want: 0, check: (L) => (L.void === false && L.build.equal === true) || JSON.stringify(L.build) });

// ---- P11.1 다: rehearsal pass rule (every step exit 0 or 1) ---------------------------------------------------------
{
  const p1 = writePlan(T, 'exit1', plan([sc('/plain', 'SC-e1'), { name: 'audit-exit1', args: ['audit'], live: false }]));
  await liveRun('rehearsal with a step exit 1 -> passes', T, p1, { want: 1, check: (L) => (L.pass === true && L.steps.some((s) => s.name === 'audit-exit1' && s.rc === 1)) || JSON.stringify([L.pass, L.bad_step_exits]) });
  await liveRun('  ... and unlocks live', T, p1, { rehearsal: false, want: 1, check: (L) => (L.mode === 'live' && L.pass === true) || JSON.stringify([L.mode, L.pass]) });
  const p2 = writePlan(T, 'exit2', plan([sc('/plain', 'SC-e2'), { name: 'score-exit2', args: ['score', '/nonexistent-run-folder'], live: false }]));
  await liveRun('rehearsal with a step exit 2 -> fails', T, p2, { want: 2, check: (L) => (L.pass === false && !L.stop && L.build.equal === true && L.bad_step_exits.includes('score-exit2:2')) || JSON.stringify([L.pass, L.stop, L.bad_step_exits]) });
  await liveRun('  ... and does not unlock live', T, p2, { rehearsal: false, want: 2, check: (L) => !L || 'a run folder was made' });
  const p4 = writePlan(T, 'exit4', plan([{ name: 'capture-exit4', args: ['capture', '--steps', 'extract', '--only', 'netfail', '--bps', 'desktop'] }]));
  await liveRun('rehearsal with a step exit 4 -> fails', T, p4, { want: 4, check: (L) => (L.pass === false && L.bad_step_exits.includes('capture-exit4:4')) || JSON.stringify([L.pass, L.stop, L.bad_step_exits]) });
  await liveRun('  ... and does not unlock live', T, p4, { rehearsal: false, want: 2, check: (L) => !L || 'a run folder was made' });
}

// ---- flags present before the run ---------------------------------------------------------------------------------------
for (const [f, want] of [['GUARD-LEAK.json', 76], ['RATE-BREAKER-TRIPPED.json', 75]]) {
  fs.writeFileSync(path.join(T, 'verification', f), '{"preseeded":true}');
  const n = fs.existsSync(path.join(T, 'verification', 'live-run')) ? fs.readdirSync(path.join(T, 'verification', 'live-run')).length : 0;
  const r = await run([RDEA, 'live-run', '--target', T, '--plan', okPlan, '--rehearsal', REF.url + '/']);
  const n2 = fs.readdirSync(path.join(T, 'verification', 'live-run')).length;
  R.check(`${f} present -> refused before any step: exit ${r.code} (want ${want})`, r.code === want && n2 === n, `new run folders ${n2 - n}`);
  fs.rmSync(path.join(T, 'verification', f));
}

// ---- W3: live needs a passing rehearsal of the same plan ----------------------------------------------------------------
const livePlan = writePlan(T, 'live', plan([sc('/plain', 'SC-live')])); // distinct bytes: the plan hash is content-based
await liveRun('live without a rehearsal -> refused', T, livePlan, { rehearsal: false, want: 2, check: (L) => !L || 'a run folder was made' });
await liveRun('rehearsal of the live plan', T, livePlan, { want: 0, check: (L) => L.pass === true || 'not pass' });
await liveRun('live with that rehearsal -> runs', T, livePlan, { rehearsal: false, want: 0, check: (L) => (L.mode === 'live' && L.rehearsal_used && L.pass === true) || JSON.stringify(L.rehearsal_used) });
{
  fs.appendFileSync(livePlan, ' '); // same steps, different bytes -> different plan hash
  await liveRun('live after the plan changed -> refused', T, livePlan, { rehearsal: false, want: 2 });
  const p2 = writePlan(T, 'stale', plan([sc('/plain', 'SC-stale')]));
  const { L } = await liveRun('rehearsal (to be aged)', T, p2, { want: 0 });
  const rj = path.join(L.dir, 'run.json'); const j = JSON.parse(fs.readFileSync(rj, 'utf8')); j.ended_at = new Date(Date.now() - 25 * 3600e3).toISOString(); fs.writeFileSync(rj, JSON.stringify(j));
  await liveRun('live with a 25 h old rehearsal -> refused', T, p2, { rehearsal: false, want: 2 });
}
R.check('no leak flag left in the target', !fs.existsSync(path.join(T, 'verification', 'GUARD-LEAK.json')));
await REF.close(); await CLONE.close();
fs.rmSync(T, { recursive: true, force: true });
R.done();
