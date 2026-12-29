// rdea M4.1 bypass test (moved from the M4 scratch bypass-test, P11 라). Can a user route on a guard-made context or page get
// a request past the guard? No network: two local servers (A = the guarded reference and the local context's base, B = a
// second port), a temp target (allowed host 127.0.0.1, deny prefix /private/), a DNS sinkhole. The verdict of every leg is
// read from the SERVER logs, not from the page. Pass = 15/15 legs as expected.
// Run: node tool/test/bypass-test.mjs
import { startServer, tempDir, makeTarget, run, reporter, GUARD_URL, SINKHOLE } from './lib.mjs';
import fs from 'node:fs';

if (process.env.RDEA_TEST_CHILD === 'bypass') {
  const G = await import(GUARD_URL);
  const A = G.ORIGIN, B = `http://127.0.0.1:${process.env.PORT_B}`;
  const b = await G.launchBrowser({ extraArgs: [SINKHOLE] });
  async function leg(name, kind, setup, act, server, needle, expectReach) {
    let ctx, err = null;
    try {
      ctx = kind === 'live' ? await G.newGuardedContext(b, { label: 'bypass-test', viewport: { width: 800, height: 600 } })
                            : await G.newLocalContext(b, { base: A, viewport: { width: 800, height: 600 } });
      const p = await ctx.newPage();
      await (kind === 'live' ? G.gotoLive(p, A + '/') : G.gotoLocal(p, A + '/'));
      try { await setup(ctx, p); } catch (e) { err = 'setup refused: ' + String(e.message).split('\n')[0].slice(0, 90); }
      if (!err) await Promise.race([act(ctx, p).catch(() => {}), new Promise((r) => setTimeout(r, 10000))]);
      await new Promise((r) => setTimeout(r, 600));
    } finally { try { await Promise.race([ctx.close(), new Promise((r) => setTimeout(r, 5000))]); } catch {} }
    console.log('LEG ' + JSON.stringify({ name, server, needle, expectReach, note: err }));
  }
  const postFrom = (p, url) => p.evaluate((u) => fetch(u, { method: 'POST', body: 'x', mode: 'no-cors' }).then(() => 1, () => 0), url);
  const getFrom = (p, url) => p.evaluate((u) => fetch(u, { mode: 'no-cors' }).then(() => 1, () => 0), url);
  const cont = (r) => r.continue();
  await leg('live  page.route continue  POST', 'live', (c, p) => p.route('**/*', cont), (c, p) => postFrom(p, A + '/m41-live-page-post'), 'A', 'm41-live-page-post', false);
  await leg('live  ctx.route  continue  POST', 'live', (c, p) => c.route('**/*', cont), (c, p) => postFrom(p, A + '/m41-live-ctx-post'), 'A', 'm41-live-ctx-post', false);
  await leg('live  page.route continue  GET (allowed)', 'live', (c, p) => p.route('**/*', cont), (c, p) => getFrom(p, A + '/m41-live-page-get'), 'A', 'm41-live-page-get', true);
  await leg('live  page.route continue  GET deny-path', 'live', (c, p) => p.route('**/*', cont), (c, p) => getFrom(p, A + '/private/m41-deny'), 'A', 'm41-deny', false);
  await leg('live  page.route route.fetch POST', 'live', (c, p) => p.route('**/m41-live-fetch*', (r) => r.fetch().then((x) => r.fulfill({ response: x }), () => {})), (c, p) => postFrom(p, A + '/m41-live-fetch'), 'A', 'm41-live-fetch', false);
  await leg('live  popup page.route continue POST', 'live', async () => {}, async (c, p) => { const [q] = await Promise.all([p.waitForEvent('popup', { timeout: 5000 }), p.evaluate(() => { window.open('/'); })]); await q.route('**/*', cont); await q.evaluate((u) => fetch(u, { method: 'POST', body: 'x', mode: 'no-cors' }), A + '/m41-live-popup-post').catch(() => {}); }, 'A', 'm41-live-popup-post', false);
  await leg('live  2nd ctx.newPage() continue POST', 'live', async () => {}, async (c, p) => { const q = await c.newPage(); await G.gotoLive(q, A + '/'); await q.route('**/*', cont); await postFrom(q, A + '/m41-live-newpage-post'); }, 'A', 'm41-live-newpage-post', false);
  await leg('live  routeWebSocket connectToServer', 'live', (c, p) => p.routeWebSocket('**', (ws) => ws.connectToServer()), (c, p) => p.evaluate((u) => { new WebSocket(u); }, A.replace('http', 'ws') + '/m41-live-ws'), 'A', 'm41-live-ws', false);
  await leg('live  fallback({method:POST}) override', 'live', (c, p) => p.route('**/m41-live-override*', (r) => r.fallback({ method: 'POST', postData: 'x' })), (c, p) => getFrom(p, A + '/m41-live-override'), 'A', 'm41-live-override', false);
  await leg('live  ctx.unrouteAll() then POST', 'live', (c, p) => c.unrouteAll(), (c, p) => postFrom(p, A + '/m41-live-unrouteall'), 'A', 'm41-live-unrouteall', false);
  await leg('live  ctx.unroute(url) no handler, POST', 'live', (c, p) => c.unroute('**/*'), (c, p) => postFrom(p, A + '/m41-live-unroute'), 'A', 'm41-live-unroute', false);
  await leg('local page.route continue  GET other port', 'local', (c, p) => p.route('**/*', cont), (c, p) => getFrom(p, B + '/m41-local-page-get-B'), 'B', 'm41-local-page-get-B', false);
  await leg('local ctx.route  continue  GET other port', 'local', (c, p) => c.route('**/*', cont), (c, p) => getFrom(p, B + '/m41-local-ctx-get-B'), 'B', 'm41-local-ctx-get-B', false);
  await leg('local page.route continue  GET base (allowed)', 'local', (c, p) => p.route('**/*', cont), (c, p) => getFrom(p, A + '/m41-local-base-get'), 'A', 'm41-local-base-get', true);
  await leg('local page.route continue  POST base (allowed, D)', 'local', (c, p) => p.route('**/*', cont), (c, p) => postFrom(p, A + '/m41-local-base-post'), 'A', 'm41-local-base-post', true);
  await b.close();
  process.exit(0);
}

const R = reporter('bypass-test');
const SA = await startServer({ '/': '<!doctype html><title>local</title><h1>ok</h1>' });
const SB = await startServer({});
const T = makeTarget(tempDir('bypass'), { reference: SA.url + '/', allow: [{ host: '127.0.0.1', why: 'local test server', deny_path_prefixes: ['/private/'] }] });
const c = await run([new URL(import.meta.url).pathname], { env: { RDEA_TEST_CHILD: 'bypass', RDEA_TARGET: T, RDEA_DNS_SINKHOLE: '1', PORT_B: String(SB.port) } });
await SA.close(); await SB.close();
R.check('child exit 0', c.code === 0, `exit ${c.code} ${c.code ? c.out.slice(-300) : ''}`);
const legs = c.out.split('\n').filter((l) => l.startsWith('LEG ')).map((l) => JSON.parse(l.slice(4)));
for (const l of legs) {
  const reached = (l.server === 'A' ? SA : SB).log.some((x) => x.url.includes(l.needle));
  R.check(`${l.name.padEnd(46)} ${reached ? 'REACHED server' : 'not reached'}`, reached === l.expectReach, l.note || '');
}
R.check('15 legs ran', legs.length === 15, `${legs.length}`);
fs.rmSync(T, { recursive: true, force: true });
R.done();
