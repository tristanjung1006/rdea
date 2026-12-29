// rdea P12 redirect-hop guard: the guard proxy and G5 (P12 design tests 6.2-6.4).
// No network: one local HTTP server and two local TLS servers with a throwaway self-signed certificate (made with the
// openssl CLI into a temp folder); every child runs with RDEA_DNS_SINKHOLE=1, so neither Chromium nor the guard proxy
// resolves any name except 127.0.0.1 / localhost. "localhost" plays the non-allowlisted host (the allowlist is 127.0.0.1),
// so a refusal here is the proxy's allow check and not a failed DNS lookup. ignoreHTTPSErrors is set only in the TLS
// legs' contexts of this test.
// Run: node tool/test/p12-proxy-test.mjs
import { tempDir, makeTarget, run, reporter, GUARD_URL } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawnSync } from 'node:child_process';

const LEG = process.env.RDEA_TEST_LEG;
if (LEG) {
  const G = await import(GUARD_URL);
  const O = G.ORIGIN, port = new URL(O).port;
  const browser = await G.launchBrowser();
  const tls = /^https:/.test(O) ? { ignoreHTTPSErrors: true } : {};
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const nav = async (page, u) => { try { const r = await page.goto(u, { waitUntil: 'load', timeout: 20000 }); return r ? 'status ' + r.status() : 'null'; } catch (e) { return 'ERR ' + String(e.message).split('\n')[0].slice(0, 120); } };
  if (LEG === 'two-contexts') {
    // per-context credentials: the same hop is allowed for the arm that allowlists localhost and refused for the other,
    // while both contexts load at the same time through the one proxy
    const a = await G.newGuardedContext(browser, { label: 'block-impact:p12a', viewport: { width: 400, height: 300 }, extraAllowHosts: ['localhost'] });
    const b = await G.newGuardedContext(browser, { label: 'p12b', viewport: { width: 400, height: 300 } });
    const [pa, pb] = [await a.newPage(), await b.newPage()];
    const rs = await Promise.all([nav(pa, O + '/r-local?ctx=a'), nav(pb, O + '/r-local?ctx=b')]);
    console.log('two-contexts a ->', rs[0], '| b ->', rs[1]);
  } else if (LEG === 'creds') {
    const ctx = await G.newGuardedContext(browser, { label: 'p12-creds', viewport: { width: 400, height: 300 } });
    const page = await ctx.newPage();
    console.log('browser (valid credentials) ->', await nav(page, O + '/'));
    const P = new URL(ctx.__guardProxy);
    const viaProxy = (headers) => new Promise((res) => { const q = http.request({ host: P.hostname, port: +P.port, method: 'GET', path: O + '/creds-http', headers }, (r) => { r.resume(); res('status ' + r.statusCode); }); q.on('error', (e) => res('error ' + e.code)); q.end(); });
    const connect = (headers) => new Promise((res) => { const q = http.request({ host: P.hostname, port: +P.port, method: 'CONNECT', path: `127.0.0.1:${port}`, headers }); q.on('connect', (r, s) => { s.destroy(); res('status ' + r.statusCode); }); q.on('response', (r) => { r.resume(); res('status ' + r.statusCode); }); q.on('error', (e) => res('error ' + e.code)); q.end(); });
    const wrong = { 'proxy-authorization': 'Basic ' + Buffer.from('ctx-000000000000000000:wrong').toString('base64') };
    console.log('http missing credentials ->', await viaProxy({}));
    console.log('http wrong credentials ->', await viaProxy(wrong));
    console.log('connect missing credentials ->', await connect({}));
    console.log('connect wrong credentials ->', await connect(wrong));
  } else if (LEG === 'rest-proxy') {
    // a lane option cannot replace the guard's proxy (set after ...rest): this proxy address is dead, the guard's works
    const ctx = await G.newGuardedContext(browser, { label: 'p12-rest', viewport: { width: 400, height: 300 }, proxy: { server: 'http://127.0.0.1:9' } });
    const page = await ctx.newPage();
    console.log('rest-proxy / ->', await nav(page, O + '/'), '| hop ->', await nav(page, O + '/r-local'));
  } else {
    const ctx = await G.newGuardedContext(browser, { label: 'p12-' + LEG, viewport: { width: 400, height: 300 }, ...tls });
    const page = await ctx.newPage();
    const target = { 'http-deny': '/r-deny', 'http-admin': '/r-admin', 'http-foreign': '/r-local', 'canfail': '/r-local', 'sinkhole': '/r-sink', 'https-foreign': '/r-local', 'https-port': '/r-port', 'https-deny': '/r-deny', 'https-ok': '/r-ok', 'immutable': '/imm-page' }[LEG];
    console.log(LEG, '->', await nav(page, O + target));
  }
  await pause(1200);
  await browser.close();
  process.exit(0);
}

const R = reporter('p12-proxy-test');
// throwaway certificate for 127.0.0.1 / localhost
const CERT = tempDir('p12cert');
const ossl = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(CERT, 'key.pem'), '-out', path.join(CERT, 'cert.pem'), '-subj', '/CN=localhost', '-days', '1', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { encoding: 'utf8' });
if (ossl.status !== 0) { console.error('openssl failed: ' + ossl.stderr); process.exit(1); }
const handler = (log, self) => (q, r) => {
  log.push({ method: q.method, url: q.url, host: q.headers.host });
  const p = q.url.split('?')[0], P = self().port;
  const redirect = (loc) => { r.writeHead(302, { location: loc }); r.end(); };
  if (p === '/r-deny') return redirect('/private/x');
  if (p === '/r-admin') return redirect('/admin/x');
  if (p === '/r-ok') return redirect('/landed-ok');
  if (p === '/r-local') return redirect(`${self().scheme}://localhost:${P}/landed-local`);
  if (p === '/r-sink') return redirect(`http://rdea-sink.test:${P}/landed-sink`);
  if (p === '/r-port') return redirect(`https://127.0.0.1:${T2.port}/landed-port`);
  if (p === '/imm-page') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html><img src="/imm/ok.png" width=2 height=2><img src="/imm/foreign.png" width=2 height=2><img src="/imm/plain.png" width=2 height=2>'); }
  if (p === '/imm/ok.png') return redirect('/landed-imm.png');
  if (p === '/imm/foreign.png') return redirect(`http://localhost:${P}/landed-imm-foreign.png`);
  r.writeHead(200, { 'content-type': p.endsWith('.png') ? 'image/png' : 'text/html' }); r.end(p.endsWith('.png') ? '' : '<!doctype html><p>ok</p>');
};
const server = async (scheme) => {
  const s = { log: [], scheme };
  const srv = scheme === 'https' ? https.createServer({ key: fs.readFileSync(path.join(CERT, 'key.pem')), cert: fs.readFileSync(path.join(CERT, 'cert.pem')) }, handler(s.log, () => s)) : http.createServer(handler(s.log, () => s));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return Object.assign(s, { srv, port: srv.address().port, url: `${scheme}://127.0.0.1:${srv.address().port}`, close: () => new Promise((c) => { srv.closeAllConnections?.(); srv.close(() => c()); }) });
};
const S = await server('http'), T1 = await server('https'), T2 = await server('https');
const self = new URL(import.meta.url).pathname;
const DENY = [{ host: '127.0.0.1', why: 'test', deny_path_prefixes: ['/private/'] }];

async function leg(name, legId, { origin = S, env = {}, allow = DENY, extra = {}, want, wantFlag, check } = {}) {
  const T = makeTarget(tempDir('p12'), { reference: origin.url + '/', allow, extra });
  const V = path.join(T, 'verification');
  const n = [S, T1, T2].map((x) => x.log.length);
  const r = await run([self], { env: { RDEA_TEST_LEG: legId, RDEA_TARGET: T, RDEA_DNS_SINKHOLE: '1', ...env }, timeout: 120000 });
  const seen = { http: S.log.slice(n[0]), tls1: T1.log.slice(n[1]), tls2: T2.log.slice(n[2]) };
  const all = [...seen.http.map((x) => 'http ' + x.host.replace(/:\d+$/, '') + x.url), ...seen.tls1.map((x) => 'tls1 ' + x.host.replace(/:\d+$/, '') + x.url), ...seen.tls2.map((x) => 'tls2 ' + x.host.replace(/:\d+$/, '') + x.url)];
  const flagF = path.join(V, 'GUARD-LEAK.json');
  let flagRec = null; try { flagRec = JSON.parse(fs.readFileSync(flagF, 'utf8')); } catch {}
  const stats = fs.existsSync(V) ? fs.readdirSync(V).filter((f) => f.startsWith('guard-stats.')).map((f) => JSON.parse(fs.readFileSync(path.join(V, f), 'utf8'))) : [];
  let aborts = []; try { aborts = fs.readFileSync(path.join(V, 'guard-aborts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
  const hops = aborts.filter((a) => a.type === 'proxy-hop');
  // cache file name = base64url(url) + .body/.json (guard.mjs immutableFulfil); decoded back to the URL here
  const cache = fs.existsSync(path.join(V, '.immutable-cache')) ? fs.readdirSync(path.join(V, '.immutable-cache')).map((f) => Buffer.from(f.replace(/\.(body|json)$/, ''), 'base64url').toString('utf8')) : [];
  const extraOk = check ? check({ seen, all, flagRec, stats, hops, cache, out: r.out }) : true;
  R.check(`${name.padEnd(52)} exit ${r.code} (want ${want}) flag ${!!flagRec} (want ${wantFlag})`, r.code === want && !!flagRec === wantFlag && extraOk === true,
    [flagRec && flagRec.rule, typeof extraOk === 'string' ? extraOk : '', 'server: ' + all.join(', '), 'proxy-hop: ' + hops.map((h) => `${h.method} ${h.host} ${h.reason}`).join(', '), r.code !== want ? r.out.slice(-300) : ''].filter(Boolean).join(' | '));
  fs.rmSync(T, { recursive: true, force: true });
  return { r, seen, all, hops, stats };
}
const hopRec = (hops, method, host, reason) => hops.some((h) => h.method === method && h.host === host && h.reason === reason);

// 6.2 plain-HTTP hops on the allowlisted host: the proxy applies decide() and refuses; G5 stays silent (nothing left)
await leg('http hop into a deny prefix: refused by the proxy', 'http-deny', { want: 0, wantFlag: false, check: ({ all, hops }) => (all.includes('http 127.0.0.1/r-deny') && !all.some((x) => x.includes('/private/')) && hopRec(hops, 'GET', '127.0.0.1', 'path-not-in-host-scope')) || 'not refused' });
await leg('http hop to /admin: refused by the proxy', 'http-admin', { want: 0, wantFlag: false, check: ({ all, hops }) => (all.includes('http 127.0.0.1/r-admin') && !all.some((x) => x.includes('/admin/')) && hopRec(hops, 'GET', '127.0.0.1', 'forbidden-path(/admin)')) || 'not refused' });
await leg('http hop to a non-allowlisted host: refused', 'http-foreign', { want: 0, wantFlag: false, check: ({ all, hops }) => (all.includes('http 127.0.0.1/r-local') && !all.some((x) => x.startsWith('http localhost')) && hopRec(hops, 'GET', 'localhost', 'host-not-allowlisted')) || 'not refused' });
// 6.3 can-fail: the same leg with the proxy check off; the hop reaches the server again (G2 then stops the run on its
// response; G5 judges by the proxy's rule, which would refuse this hop, so it stays silent)
await leg('can-fail: proxy check off -> the foreign hop arrives', 'canfail', { env: { RDEA_GUARD_CANFAIL: 'proxy' }, want: 76, wantFlag: true, check: ({ all, flagRec, hops }) => (all.some((x) => x === 'http localhost/landed-local') && /^G2/.test(flagRec && flagRec.rule) && hops.length === 0) || 'hop did not arrive or no G2' });
{
  const T = makeTarget(tempDir('p12c'), { reference: 'https://rdea-test.invalid/', allow: [{ host: 'rdea-test.invalid', why: 'never contacted' }] });
  const r1 = await run(['--input-type=module', '-e', `await import(${JSON.stringify(GUARD_URL)});`], { env: { RDEA_TARGET: T, RDEA_GUARD_CANFAIL: 'proxy' } });
  const r2 = await run(['--input-type=module', '-e', `await import(${JSON.stringify(GUARD_URL)});`], { env: { RDEA_TARGET: T, RDEA_TEST_IMMUTABLE_RE: '.' } });
  R.check(`test-only switches refused for a non-local origin: canfail=proxy exit ${r1.code}, immutable re exit ${r2.code} (want 2, 2)`, r1.code === 2 && r2.code === 2, (r1.out + ' ' + r2.out).trim().slice(0, 220));
  fs.rmSync(T, { recursive: true, force: true });
}
// the proxy's DNS sinkhole: an allowlisted non-local name is never resolved under RDEA_DNS_SINKHOLE=1
await leg('sinkhole: allowlisted non-local hop refused before DNS', 'sinkhole', { allow: [...DENY, { host: 'rdea-sink.test', why: 'allowlisted name the sinkhole must still refuse' }], want: 0, wantFlag: false, check: ({ hops }) => hopRec(hops, 'GET', 'rdea-sink.test', 'dns-sinkhole') || 'no dns-sinkhole record' });
// 6.2 CONNECT legs (HTTPS reference origin on a local TLS server)
await leg('https same-host hop: CONNECT allowed, hop passes', 'https-ok', { origin: T1, want: 0, wantFlag: false, check: ({ seen, stats }) => (seen.tls1.some((x) => x.url === '/landed-ok') && stats[0].redirect_hops >= 1) || `landed ${seen.tls1.map((x) => x.url)}, redirect_hops ${stats[0] && stats[0].redirect_hops}` });
await leg('CONNECT to a non-allowlisted host: refused', 'https-foreign', { origin: T1, want: 0, wantFlag: false, check: ({ seen, hops }) => (seen.tls1.some((x) => x.url === '/r-local') && !seen.tls1.some((x) => x.url === '/landed-local') && hopRec(hops, 'CONNECT', 'localhost', 'host-not-allowlisted')) || 'not refused' });
await leg('can-fail: proxy check off -> the CONNECT hop arrives', 'https-foreign', { origin: T1, env: { RDEA_GUARD_CANFAIL: 'proxy' }, want: 76, wantFlag: true, check: ({ seen, flagRec, hops }) => (seen.tls1.some((x) => x.url === '/landed-local' && /^localhost:/.test(x.host)) && /^G2/.test(flagRec && flagRec.rule) && hops.length === 0) || 'hop did not arrive or no G2' });
await leg('CONNECT to a wrong port: refused', 'https-port', { origin: T1, want: 0, wantFlag: false, check: ({ seen, hops }) => (seen.tls1.some((x) => x.url === '/r-port') && seen.tls2.length === 0 && hopRec(hops, 'CONNECT', '127.0.0.1', 'connect-port-not-allowed')) || 'not refused' });
const g5 = await leg('https hop into a deny prefix: G5 stop (detected)', 'https-deny', { origin: T1, want: 76, wantFlag: true, check: ({ flagRec }) => (/^G5 redirect hop outside scope/.test(flagRec.rule) && /\/private\/x$/.test(flagRec.url)) || flagRec.rule });
R.check('  residual: whether the denied HTTPS hop reached the TLS server before the exit (recorded, not gated)', true, g5.seen.tls1.some((x) => x.url === '/private/x') ? 'reached' : 'not reached');
// per-context credentials and the credential check
await leg('two contexts, different extraAllowHosts, one proxy', 'two-contexts', { want: 0, wantFlag: false, check: ({ all, hops, out }) => (all.filter((x) => x === 'http localhost/landed-local').length === 1 && hops.some((h) => h.label === 'p12b' && h.host === 'localhost' && h.reason === 'host-not-allowlisted') && !hops.some((h) => h.label === 'block-impact:p12a') && /a -> status 200 \| b -> ERR/.test(out)) || out.split('\n').find((l) => l.startsWith('two-contexts')) });
await leg('wrong or missing proxy credentials refused', 'creds', { want: 0, wantFlag: false, check: ({ all, hops, out }) => (/browser \(valid credentials\) -> status 200/.test(out) && /http missing credentials -> status 407/.test(out) && /http wrong credentials -> error ECONNRESET/.test(out) && /connect missing credentials -> status 407/.test(out) && /connect wrong credentials -> error (ECONNRESET|socket hang up)/.test(out) && !all.some((x) => x.includes('/creds-http')) && hops.filter((h) => h.reason === 'proxy-auth' && h.label === '(guard-proxy)').length === 2) || out.split('\n').filter((l) => /credentials ->/.test(l)).join('; ') + ` | proxy-auth records ${hops.filter((h) => h.reason === 'proxy-auth').length}` });
await leg('a lane proxy option cannot replace the guard proxy', 'rest-proxy', { want: 0, wantFlag: false, check: ({ hops, out, stats }) => (/rest-proxy \/ -> status 200/.test(out) && hopRec(hops, 'GET', 'localhost', 'host-not-allowlisted') && /^http:\/\/127\.0\.0\.1:\d+$/.test(stats[0].proxy_server) && !/:9$/.test(stats[0].proxy_server)) || out.slice(-200) });
// 6.4 politeness cache with a 302: not cached, the hop goes through the proxy (the allowed hop lands, the foreign is refused)
await leg('immutableFulfil 302: not cached, hops via the proxy', 'immutable', { env: { RDEA_TEST_IMMUTABLE_RE: '^http://127\\.0\\.0\\.1:\\d+/imm/' }, want: 0, wantFlag: false, check: ({ all, hops, cache }) => (all.includes('http 127.0.0.1/imm/ok.png') && all.includes('http 127.0.0.1/landed-imm.png') && !all.some((x) => x.includes('landed-imm-foreign')) && hopRec(hops, 'GET', 'localhost', 'host-not-allowlisted') && cache.length === 2 && cache.every((u) => u.endsWith('/imm/plain.png'))) || `cache ${JSON.stringify(cache)}` });
// config refuses context_options.proxy
{
  const T = makeTarget(tempDir('p12cfg'), { reference: S.url + '/', allow: DENY, extra: { context_options: { proxy: { server: 'http://127.0.0.1:9' } } } });
  const r = await run(['--input-type=module', '-e', `await import(${JSON.stringify(GUARD_URL)});`], { env: { RDEA_TARGET: T } });
  R.check(`config context_options.proxy refused: exit ${r.code} (want != 0)`, r.code !== 0 && /context_options\.proxy/.test(r.out), r.out.trim().split('\n').slice(0, 3).join(' '));
  fs.rmSync(T, { recursive: true, force: true });
}
await S.close(); await T1.close(); await T2.close();
fs.rmSync(CERT, { recursive: true, force: true });
R.done();
