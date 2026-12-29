// rdea P11 guard stops G1-G4: every stop path fires with its switch on and stays silent with it off, plus the redirect
// question (an allowlisted host redirecting to another allowlisted host, and to a non-allowlisted host). No network: one
// local server; ".test" names are mapped to 127.0.0.1 in the browser, everything else is a DNS sinkhole.
// rdea P12: the redirect to a non-allowlisted host is now refused by the guard proxy (the browser sends it to the proxy,
// which never resolves foreign.test): the server never sees it, the run is not stopped (exit 0), and guard-aborts.jsonl has
// a "proxy-hop" record. The can-fail of that refusal is in p12-proxy-test.mjs.
// Run: node tool/test/p11-guard-test.mjs
import { startServer, tempDir, makeTarget, run, reporter, GUARD_URL, NET_URL } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';

const MAP = '--host-resolver-rules=MAP foreign.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost';
const LEG = process.env.RDEA_TEST_LEG;
if (LEG) {
  const G = await import(GUARD_URL);
  const port = new URL(G.ORIGIN).port;
  if (LEG === 'lockout-fetch') { const { liveFetch } = await import(NET_URL); await liveFetch(G.ORIGIN + '/robots.txt', { label: 'p11' }); process.exit(0); }
  const browser = await G.launchBrowser({ extraArgs: [MAP] });
  const ctx = await G.newGuardedContext(browser, { label: 'p11-' + LEG, viewport: { width: 600, height: 400 } });
  if (LEG === 'lockout-ctx') { await browser.close(); process.exit(0); }
  const page = await ctx.newPage();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const inPage = (fn, arg) => page.evaluate(fn, arg).catch(() => null);
  if (LEG === 'post') { await G.gotoLive(page, G.ORIGIN + '/'); await inPage((u) => fetch(u, { method: 'POST', body: 'x', mode: 'no-cors' }).then(() => 1, () => 0), G.ORIGIN + '/canfail-post'); }
  if (LEG === 'foreign') { await G.gotoLive(page, G.ORIGIN + '/'); await inPage((u) => fetch(u, { mode: 'no-cors' }).then(() => 1, () => 0), `http://localhost:${port}/foreign-get`); }
  if (LEG === 'loads') { for (const p of ['/', '/a', '/b']) await G.gotoLive(page, G.ORIGIN + p); }
  if (LEG === 'redirect-allowed') await G.gotoLive(page, G.ORIGIN + '/r-allowed');
  if (LEG === 'redirect-foreign') await G.gotoLive(page, G.ORIGIN + '/r-foreign').catch(() => {});
  if (LEG === 'redirect-foreign-img') await G.gotoLive(page, G.ORIGIN + '/img-redirect');
  if (LEG === 'fulfil-post') {
    await G.gotoLive(page, G.ORIGIN + '/');
    await page.route('**/fulfil-post', (r) => r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: 'local' }));
    console.log('fulfil-post fetch ->', await inPage((u) => fetch(u, { method: 'POST', body: 'x' }).then((r) => 'status ' + r.status, () => 'rejected'), G.ORIGIN + '/fulfil-post'));
  }
  await pause(1500);
  await browser.close();
  process.exit(0);
}

const R = reporter('p11-guard-test');
let S;
S = await startServer({
  '/': '<!doctype html><p>home</p>', '/a': '<!doctype html><p>a</p>', '/b': '<!doctype html><p>b</p>',
  '/r-allowed': (q, r) => { r.writeHead(302, { location: `http://localhost:${S.port}/landed-allowed` }); r.end(); },
  '/r-foreign': (q, r) => { r.writeHead(302, { location: `http://foreign.test:${S.port}/landed-foreign` }); r.end(); },
  '/img-redirect': '<!doctype html><img src="/r-foreign-img" width="5" height="5">',
  '/r-foreign-img': (q, r) => { r.writeHead(302, { location: `http://foreign.test:${S.port}/landed-img.png` }); r.end(); },
});
const self = new URL(import.meta.url).pathname;
async function leg(name, legId, { env = {}, preseed = false, allow, want, wantFlag, check } = {}) {
  const T = makeTarget(tempDir('p11g'), { reference: S.url + '/', ...(allow ? { allow } : {}) });
  const V = path.join(T, 'verification');
  if (preseed) fs.writeFileSync(path.join(V, 'GUARD-LEAK.json'), '{"preseeded":true}');
  const n0 = S.log.length;
  const r = await run([self], { env: { RDEA_TEST_LEG: legId, RDEA_TARGET: T, ...env }, timeout: 120000 });
  const seen = S.log.slice(n0);
  const flag = fs.existsSync(path.join(V, 'GUARD-LEAK.json'));
  let flagRec = null; try { flagRec = JSON.parse(fs.readFileSync(path.join(V, 'GUARD-LEAK.json'), 'utf8')); } catch {}
  const stats = fs.readdirSync(V).filter((f) => f.startsWith('guard-stats.')).map((f) => JSON.parse(fs.readFileSync(path.join(V, f), 'utf8')));
  let aborts = []; try { aborts = fs.readFileSync(path.join(V, 'guard-aborts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
  const extra = check ? check({ seen, flagRec, stats, aborts, out: r.out }) : true;
  R.check(`${name.padEnd(44)} exit ${r.code} (want ${want}) flag ${flag} (want ${wantFlag})`, r.code === want && flag === wantFlag && extra === true,
    [flagRec && flagRec.rule, typeof extra === 'string' ? extra : '', 'server: ' + seen.map((x) => `${x.method} ${x.host.replace(/:\d+$/, '')}${x.url}`).join(', '), r.code !== want ? r.out.slice(-240) : ''].filter(Boolean).join(' | '));
  fs.rmSync(T, { recursive: true, force: true });
  return { r, seen };
}
const two = [{ host: '127.0.0.1', why: 'test' }, { host: 'localhost', why: 'second allowlisted host (redirect test)' }];
const posts = (s) => s.filter((x) => x.method === 'POST').length;
// G1
await leg('G1 on : POST continues (canfail=leak)', 'post', { env: { RDEA_GUARD_CANFAIL: 'leak' }, want: 76, wantFlag: true, check: ({ seen, flagRec, stats }) => (posts(seen) === 1 && /^G1/.test(flagRec.rule) && stats[0].exit_code === 76) || `server POSTs ${posts(seen)}, stats exit ${stats[0] && stats[0].exit_code}` });
await leg('G1 off: POST blocked', 'post', { want: 0, wantFlag: false, check: ({ seen }) => posts(seen) === 0 || 'POST reached' });
await leg('G1 off: POST fulfilled by a page route', 'fulfil-post', { want: 0, wantFlag: false, check: ({ seen, out }) => (posts(seen) === 0 && /fulfil-post fetch -> status 200/.test(out)) || out.slice(-160) });
// G2
await leg('G2 on : GET to non-allowlisted host (canfail)', 'foreign', { env: { RDEA_GUARD_CANFAIL: 'foreign' }, want: 76, wantFlag: true, check: ({ flagRec }) => /^G2/.test(flagRec.rule) || flagRec.rule });
await leg('G2 off: GET to non-allowlisted host blocked', 'foreign', { want: 0, wantFlag: false, check: ({ seen }) => !seen.some((x) => /foreign-get/.test(x.url)) || 'reached' });
// redirects
await leg('redirect allowlisted -> allowlisted', 'redirect-allowed', { allow: two, want: 0, wantFlag: false, check: ({ seen }) => seen.some((x) => x.url === '/landed-allowed' && /^localhost:/.test(x.host)) || 'no landing' });
// P12 6.1: the foreign hop never reaches the server, exit 0, a proxy-hop record names it
const proxyHop = (aborts, p) => aborts.some((a) => a.type === 'proxy-hop' && a.host === 'foreign.test' && a.reason === 'host-not-allowlisted' && a.url.includes(p));
const rf = await leg('redirect allowlisted -> non-allowlisted (nav)', 'redirect-foreign', { allow: two, want: 0, wantFlag: false, check: ({ aborts, stats }) => (proxyHop(aborts, '/landed-foreign') && stats[0].proxy_refused_by_host_method_reason['foreign.test|GET|host-not-allowlisted'] >= 1) || 'no proxy-hop record: ' + JSON.stringify(aborts.filter((a) => a.type === 'proxy-hop')) });
R.check('  P12: the redirected navigation hop never reached the server as foreign.test', rf.seen.length > 0 && !rf.seen.some((x) => /^foreign\.test:/.test(x.host)), rf.seen.map((x) => x.host + x.url).join(', '));
const ri = await leg('redirect allowlisted -> non-allowlisted (img)', 'redirect-foreign-img', { allow: two, want: 0, wantFlag: false, check: ({ aborts }) => proxyHop(aborts, '/landed-img.png') || 'no proxy-hop record' });
R.check('  P12: the redirected image hop never reached the server as foreign.test', ri.seen.some((x) => x.url === '/r-foreign-img') && !ri.seen.some((x) => /^foreign\.test:/.test(x.host)), ri.seen.map((x) => x.host + x.url).join(', '));
// G3
await leg('G3 on : flag present -> newGuardedContext', 'lockout-ctx', { preseed: true, want: 76, wantFlag: true });
await leg('G3 off: no flag -> newGuardedContext', 'lockout-ctx', { want: 0, wantFlag: false });
await leg('G3 on : flag present -> liveFetch', 'lockout-fetch', { preseed: true, want: 76, wantFlag: true, check: ({ seen }) => seen.length === 0 || 'request sent' });
await leg('G3 off: no flag -> liveFetch', 'lockout-fetch', { want: 0, wantFlag: false });
// G4
await leg('G4 on : budget 2, 3 page loads', 'loads', { env: { RDEA_LIVE_LOAD_BUDGET: '2' }, want: 77, wantFlag: false, check: ({ stats }) => (stats[0].exit_code === 77 && stats[0].live_page_loads === 3) || JSON.stringify([stats[0].exit_code, stats[0].live_page_loads]) });
await leg('G4 off: budget 3, 3 page loads', 'loads', { env: { RDEA_LIVE_LOAD_BUDGET: '3' }, want: 0, wantFlag: false });
await leg('G4 off: budget unset, 3 page loads', 'loads', { want: 0, wantFlag: false });
await leg('G4 refuses a non-integer budget', 'loads', { env: { RDEA_LIVE_LOAD_BUDGET: 'abc' }, want: 2, wantFlag: false });
// can-fail switch refused unless the origin is localhost
{
  const T = makeTarget(tempDir('p11c'), { reference: 'https://rdea-test.invalid/', allow: [{ host: 'rdea-test.invalid', why: 'never contacted' }] });
  const r = await run(['--input-type=module', '-e', `await import(${JSON.stringify(GUARD_URL)});`], { env: { RDEA_TARGET: T, RDEA_GUARD_CANFAIL: 'leak' } });
  R.check(`canfail refused for a non-local origin: exit ${r.code} (want 2)`, r.code === 2, r.out.trim().slice(0, 160));
  fs.rmSync(T, { recursive: true, force: true });
}
await S.close();
R.done();
