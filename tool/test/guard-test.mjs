// rdea guard local test (moved from the M4 scratch guard-test, P11 라). No network: one local server, a temp target whose
// only allowed host is 127.0.0.1 (deny prefix /private/), a DNS sinkhole in the browser.
// Pass = every refusal leg refused, assertGuardFires passes, allowed GETs work, and the SERVER saw 0 non-GET requests.
// Run: node tool/test/guard-test.mjs
import { startServer, tempDir, makeTarget, run, reporter, GUARD_URL, NET_URL, SINKHOLE } from './lib.mjs';
import fs from 'node:fs';

if (process.env.RDEA_TEST_CHILD === 'guard') {
  const G = await import(GUARD_URL);
  const { liveFetch } = await import(NET_URL);
  const ORIGIN = G.ORIGIN; const PORT = new URL(ORIGIN).port;
  const out = (k, v) => console.log(k.padEnd(52), typeof v === 'string' ? v : JSON.stringify(v));
  const expectThrow = async (k, f) => { try { await f(); out(k, 'NOT REFUSED  <-- FAIL'); } catch (e) { out(k, 'refused: ' + String(e.message).slice(0, 110)); } };
  const r = await liveFetch(ORIGIN + '/node-get', { label: 'test' }); out('node liveFetch GET /node-get', 'status ' + r.status);
  await expectThrow('node liveFetch POST /node-post', () => liveFetch(ORIGIN + '/node-post', { method: 'POST', label: 'test' }));
  await expectThrow('node liveFetch GET http://localhost (not on list)', () => liveFetch(`http://localhost:${PORT}/node-other-host`, { label: 'test' }));
  const browser = await G.launchBrowser({ extraArgs: [SINKHOLE] });
  await expectThrow('browser.newContext() direct', () => browser.newContext());
  await expectThrow('browser.newPage() direct', () => browser.newPage());
  const ctx = await G.newGuardedContext(browser, { label: 'guard-test', viewport: { width: 800, height: 600 } });
  const st = await G.assertGuardFires(ctx);
  out('assertGuardFires pass', st.pass); out('  legs / aborts counted / sink hits', [st.legs, st.aborts_counted_by_route_handler, st.local_sink_hits.length]);
  const page = await ctx.newPage();
  const resp = await G.gotoLive(page, ORIGIN + '/', { label: 'guard-test' }); out('gotoLive GET / (allowed host)', 'status ' + resp.status());
  const pr = await page.evaluate(async (port) => {
    const t = async (u, init) => { try { const r = await fetch(u, init); return 'passed ' + r.status; } catch { return 'rejected'; } };
    return { get_same_origin: await t('/page-get'), post_same_origin: await t('/page-post', { method: 'POST', body: 'x' }), get_non_allowed_host_localhost: await t(`http://localhost:${port}/page-other-host`, { mode: 'no-cors' }), get_deny_prefix: await t('/private/page-deny'), get_tracking_param: await t('/page-track?utm_source=x'), get_admin: await t('/admin/page'), get_internet_host: await t('https://example.com/page', { mode: 'no-cors' }) };
  }, PORT);
  for (const [k, v] of Object.entries(pr)) out('  in-page ' + k, v);
  await expectThrow('gotoLive /private/x (deny prefix)', () => G.gotoLive(page, ORIGIN + '/private/x', { label: 't' }));
  await expectThrow('gotoLive http://localhost (non-reference host)', () => G.gotoLive(page, `http://localhost:${PORT}/`, { label: 't' }));
  await ctx.close();
  await expectThrow('newLocalContext base https://example.com', () => G.newLocalContext(browser, { base: 'https://example.com/' }));
  await expectThrow('newLocalContext base http://10.0.0.1:80', () => G.newLocalContext(browser, { base: 'http://10.0.0.1:80/' }));
  const lctx = await G.newLocalContext(browser, { base: `http://127.0.0.1:${PORT}`, viewport: { width: 800, height: 600 } });
  const lp = await lctx.newPage();
  const lr = await G.gotoLocal(lp, `http://127.0.0.1:${PORT}/`); out('local gotoLocal GET / (base)', 'status ' + lr.status());
  await expectThrow('local gotoLocal https://example.com/', () => G.gotoLocal(lp, 'https://example.com/'));
  const lres = await lp.evaluate(async (port) => {
    const t = async (u, init) => { try { const r = await fetch(u, init); return 'passed ' + r.status; } catch { return 'rejected'; } };
    return { get_base: await t('/local-get'), get_other_local_host: await t(`http://localhost:${port}/local-other-host`, { mode: 'no-cors' }), get_internet: await t('https://example.com/local-internet', { mode: 'no-cors' }), beacon: navigator.sendBeacon('/local-beacon', 'x'), beacons_shimmed: (window.__guardBeacons || []).length };
  }, PORT);
  for (const [k, v] of Object.entries(lres)) out('  local in-page ' + k, v);
  try { await lp.goto('https://example.com/', { timeout: 10000 }); out('local page.goto https://example.com', 'NAVIGATED <-- FAIL'); } catch (e) { out('local page.goto https://example.com', 'aborted: ' + String(e.message).split('\n')[0].slice(0, 90)); }
  await lctx.close(); await browser.close();
  process.exit(0);
}

const R = reporter('guard-test');
const S = await startServer({ '/': '<!doctype html><title>local</title><h1>ok</h1>' });
const T = makeTarget(tempDir('guard'), { reference: S.url + '/', allow: [{ host: '127.0.0.1', why: 'local test server', deny_path_prefixes: ['/private/'] }] });
const c = await run([new URL(import.meta.url).pathname], { env: { RDEA_TEST_CHILD: 'guard', RDEA_TARGET: T, RDEA_DNS_SINKHOLE: '1' } });
await S.close();
console.log(c.out.trim().split('\n').map((l) => '    ' + l).join('\n'));
const nonGet = S.log.filter((x) => x.method !== 'GET' && x.method !== 'HEAD');
R.check('child exit 0', c.code === 0, `exit ${c.code}`);
R.check('no leg NOT REFUSED / NAVIGATED', !/<-- FAIL/.test(c.out));
R.check('assertGuardFires pass', /assertGuardFires pass\s+true/.test(c.out));
R.check('allowed GETs passed (liveFetch, gotoLive, in-page, local base)', /node liveFetch GET \/node-get\s+status 200/.test(c.out) && /gotoLive GET \/ \(allowed host\)\s+status 200/.test(c.out) && /in-page get_same_origin\s+passed 200/.test(c.out) && /local in-page get_base\s+passed 200/.test(c.out));
R.check('in-page refusals rejected', ['post_same_origin', 'get_non_allowed_host_localhost', 'get_deny_prefix', 'get_tracking_param', 'get_admin', 'get_internet_host'].every((k) => new RegExp(`in-page ${k}\\s+rejected`).test(c.out)));
R.check('server saw 0 non-GET requests', nonGet.length === 0, `server saw ${S.log.length} requests, ${nonGet.length} non-GET`);
R.check('no leak flag written', !fs.existsSync(T + '/verification/GUARD-LEAK.json'));
fs.rmSync(T, { recursive: true, force: true });
R.done();
