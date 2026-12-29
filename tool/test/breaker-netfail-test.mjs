import { startServer, tempDir, makeTarget, run, reporter, TOOL, GUARD_URL, NET_URL, SINKHOLE } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';

const LEG = process.env.RDEA_TEST_LEG;
if (LEG) {
  const RB = await import('file://' + path.join(TOOL, 'lib', 'rate-breaker.mjs'));
  if (LEG === 'n429') { RB.noteStatus(429, 'http://x/a', 'selftest'); process.exit(0); }
  if (LEG === 'n503x2') { RB.noteStatus(503, 'http://x/a'); RB.noteStatus(502, 'http://x/b'); RB.noteStatus(200, 'http://x/c'); RB.noteStatus(404, 'http://x/d'); process.exit(0); }
  if (LEG === 'n503x3') { RB.noteStatus(503, 'http://x/a'); RB.noteStatus(502, 'http://x/b'); RB.noteStatus(500, 'http://x/c'); process.exit(0); }
  if (LEG === 'flag-refuses') { try { RB.assertNotTripped('selftest'); process.exit(0); } catch (e) { process.exit(e.breaker ? 90 : 1); } }
  if (LEG === 'netfetch-refuses') { const { liveFetch } = await import(NET_URL); try { await liveFetch(process.env.ORIGIN_URL + 'robots.txt', { label: 'breaker-selftest' }); process.exit(0); } catch (e) { process.exit(/RATE BREAKER/.test(String(e)) ? 90 : 1); } }
  const G = await import(GUARD_URL);
  const browser = await G.launchBrowser({ extraArgs: [SINKHOLE] });
  try {
    const ctx = await G.newGuardedContext(browser, { label: 'breaker-netfail-test', viewport: { width: 400, height: 300 } });
    const page = await ctx.newPage();
    if (LEG === 'b429' || LEG === 'b200') {
      const st = LEG === 'b429' ? 429 : 200;
      await page.route(G.ORIGIN + '/__rate-breaker-selftest', (r) => r.fulfill({ status: st, contentType: 'text/html', body: '<p>local</p>' }));
      await page.goto(G.ORIGIN + '/__rate-breaker-selftest');
      await new Promise((r) => setTimeout(r, 500));
    }
    if (LEG === 'netfail') {
      const trap = G.trapNetworkFailures(page);
      await G.gotoLive(page, G.ORIGIN + '/img-page', { label: 'netfail' });
      await new Promise((r) => setTimeout(r, 800));
      try { trap.assertClean('netfail-test'); } catch (e) { if (e instanceof G.NetworkFailure) { await browser.close(); process.exit(91); } throw e; }
    }
  } finally { await browser.close().catch(() => {}); }
  process.exit(0);
}

const R = reporter('breaker-netfail-test');
const S = await startServer({ '/img-page': '<!doctype html><title>img</title><img src="/pic.png" width="10" height="10">', '/robots.txt': 'User-agent: *' });
const T = makeTarget(tempDir('breaker'), { reference: S.url + '/' });
const legs = [
  // [leg, extra env, expected exit, flag expected after, preseed flag]
  ['n429', {}, 75, true, false],
  ['n503x2', {}, 0, false, false],
  ['n503x3', {}, 75, true, false],
  ['flag-refuses', {}, 90, true, true],
  ['flag-refuses', {}, 0, false, false],
  ['netfetch-refuses', {}, 90, true, true],
  ['netfetch-refuses', {}, 0, false, false],
  ['b429', {}, 75, true, false],
  ['b200', {}, 0, false, false],
  ['netfail', { NETFAIL_TEST: '1' }, 91, false, false],
  ['netfail', {}, 0, false, false],
];
for (const [leg, env, wantExit, wantFlag, preseed] of legs) {
  const dir = tempDir('rb');
  if (preseed) fs.writeFileSync(path.join(dir, 'RATE-BREAKER-TRIPPED.json'), '{"preseeded":true}');
  const r = await run([new URL(import.meta.url).pathname], { env: { RDEA_TEST_LEG: leg, BREAKER_DIR: dir, RDEA_TARGET: T, RDEA_DNS_SINKHOLE: '1', ORIGIN_URL: S.url + '/', ...env }, timeout: 120000 });
  const flag = fs.existsSync(path.join(dir, 'RATE-BREAKER-TRIPPED.json'));
  R.check(`${leg.padEnd(17)} ${JSON.stringify(env).padEnd(22)} preseed=${preseed ? 'y' : 'n'}  exit ${r.code} (want ${wantExit}), flag ${flag} (want ${wantFlag})`, r.code === wantExit && flag === wantFlag, r.code === wantExit ? '' : r.out.slice(-200));
  fs.rmSync(dir, { recursive: true, force: true });
}
await S.close();
R.check('target leak flag never written', !fs.existsSync(path.join(T, 'verification', 'GUARD-LEAK.json')));
fs.rmSync(T, { recursive: true, force: true });
R.done();
