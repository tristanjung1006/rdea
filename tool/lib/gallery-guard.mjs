// rdea (M3.2, new): the `gallery` guard mode — used ONLY by `rdea gallery --refresh` (lib/gallery-refresh.mjs).
// Approved exception (2026-12-10): the gallery refresh loads ~61 different original sites once each for a first-screen
// thumbnail, so it cannot use a per-target host allowlist. Instead:
//   ANY host, but only GET/HEAD (POST/PUT/PATCH/DELETE/... aborted), http(s)/data/blob/about only
//   sendBeacon never sends + keepalive stripped (BEACON_SHIM_INIT, copied from guard.mjs; copy-not-import, because
//     guard.mjs needs a target config at import), websockets closed, service workers blocked
//   per-host cap: at most PER_HOST_CAP requests per host per context, and SITE_CAP per context; over cap -> aborted
//   rate breaker: any HTTP 429 (any host), or 3 x HTTP >= 500 from the site's own host within 60 s -> trip: flag file
//     in the cache dir, exit 75; while the flag exists every later refresh refuses (delete it by hand after reading)
// NOT SELECTABLE ELSEWHERE: this module throws at import unless the process entry script is lib/gallery-refresh.mjs.
// guard.mjs has no mode switch at all, and config.mjs rejects a `network_guard.mode` key (tested in M3.2).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = path.join(HERE, 'gallery-refresh.mjs');
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (!process.argv[1] || real(path.resolve(process.argv[1])) !== real(ENTRY)) {
  throw new Error(`rdea: gallery 가드 모드는 rdea gallery --refresh 전용입니다 (진입 스크립트 ${process.argv[1] || '(없음)'} 거부).`);
}

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
export const PER_HOST_CAP = 400;
export const SITE_CAP = 1500;

// copied verbatim from guard.mjs BEACON_SHIM_INIT (keep the two in sync)
const BEACON_SHIM_INIT = () => {
  const log = (window.__guardBeacons = window.__guardBeacons || []);
  try {
    const NP = Navigator.prototype;
    Object.defineProperty(NP, 'sendBeacon', { configurable: false, writable: false, value: function (url) { try { log.push({ api: 'sendBeacon', url: String(url).slice(0, 200) }); } catch {} return true; } });
  } catch {}
  try {
    const OrigRequest = window.Request;
    const origFetch = window.fetch;
    const strip = (init) => (init && init.keepalive ? (log.push({ api: 'fetch-keepalive-stripped' }), { ...init, keepalive: false }) : init);
    window.fetch = function (input, init) {
      let i = input;
      try { if (i instanceof OrigRequest && i.keepalive) { log.push({ api: 'request-keepalive-stripped', url: i.url.slice(0, 200) }); i = new OrigRequest(i, { keepalive: false }); } } catch {}
      return origFetch.call(this, i, strip(init));
    };
    window.Request = function (input, init) { return new OrigRequest(input, strip(init)); };
    window.Request.prototype = OrigRequest.prototype;
  } catch {}
};

// ---- rate breaker (gallery scope) ---------------------------------------------------------------------------------------
let FLAG = null;
const recent5xx = [];
export function initBreaker(cacheDir) { FLAG = path.join(cacheDir, 'RATE-BREAKER-TRIPPED.json'); }
export function assertNotTripped() { if (FLAG && fs.existsSync(FLAG)) { const e = new Error(`RATE BREAKER TRIPPED earlier (${FLAG}); 읽어본 뒤 직접 지우세요.`); e.breaker = true; throw e; } }
function trip(reason, status, url) {
  const rec = { at: new Date().toISOString(), pid: process.pid, reason, status, url: String(url).slice(0, 200) };
  try { if (FLAG && !fs.existsSync(FLAG)) fs.writeFileSync(FLAG, JSON.stringify(rec, null, 1)); } catch {}
  console.error('RATE BREAKER TRIPPED: ' + JSON.stringify(rec));
  process.exit(75);
}

// ---- launch: same forced-guard shape as guard.mjs launchBrowser (no direct newContext/newPage) --------------------------
const PRIVATE = Symbol('rdea.gallery.privateNewContext');
export async function launchGalleryBrowser() {
  const sink = process.env.RDEA_DNS_SINKHOLE === '1' ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] : [];
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--disable-features=Reporting,NetworkErrorLogging', ...sink] });
  const orig = browser.newContext.bind(browser);
  Object.defineProperty(browser, PRIVATE, { value: orig, enumerable: false });
  const refuse = async () => { throw new Error('rdea: browser.newContext()/newPage() 직접 호출 금지 (newGalleryContext를 쓰세요)'); };
  Object.defineProperty(browser, 'newContext', { value: refuse, writable: false, configurable: false });
  Object.defineProperty(browser, 'newPage', { value: refuse, writable: false, configurable: false });
  return browser;
}

/** One context per site. siteHost = the start URL's hostname (5xx breaker scope). Returns { ctx, stats }. */
export async function newGalleryContext(browser, { siteHost, viewport = { width: 1440, height: 900 }, log = () => {} }) {
  const f = browser[PRIVATE]; if (!f) throw new Error('rdea: launchGalleryBrowser()로 만든 browser가 아닙니다');
  assertNotTripped();
  const stats = { allowed: 0, aborted: 0, by_host: {}, aborted_by_reason: {}, non_get_attempts: [], websockets_closed: 0, status_429: 0 };
  const ctx = await f({ viewport, deviceScaleFactor: 1, userAgent: UA, locale: 'ko-KR', serviceWorkers: 'block' });
  await ctx.addInitScript(BEACON_SHIM_INIT);
  ctx.on('response', (r) => {
    const st = r.status(); let h = ''; try { h = new URL(r.url()).hostname; } catch {}
    if (st === 429) { stats.status_429++; log({ ev: 'status', host: h, status: st, url: r.url().slice(0, 200) }); trip('HTTP 429', st, r.url()); }
    if (st >= 500 && h === siteHost) { const now = Date.now(); recent5xx.push(now); while (recent5xx.length && now - recent5xx[0] > 60000) recent5xx.shift(); if (recent5xx.length >= 3) trip('3 x HTTP>=500 (site host) within 60s', st, r.url()); }
  });
  await ctx.route('**/*', (route) => {
    const req = route.request(); const url = req.url(); const method = req.method(); const type = req.resourceType();
    if (/^(data|blob|about):/.test(url)) return route.continue();
    let host = '', proto = ''; try { const U = new URL(url); host = U.hostname; proto = U.protocol; } catch {}
    const n = (stats.by_host[host] || 0);
    const reason = !(method === 'GET' || method === 'HEAD') ? 'method' : !/^https?:$/.test(proto) ? 'scheme' : n >= PER_HOST_CAP ? 'per-host-cap' : (stats.allowed >= SITE_CAP ? 'site-cap' : null);
    if (!reason) { stats.allowed++; stats.by_host[host] = n + 1; return route.continue(); }
    stats.aborted++; stats.aborted_by_reason[reason] = (stats.aborted_by_reason[reason] || 0) + 1;
    if (reason === 'method') stats.non_get_attempts.push({ method, host, type, url: url.slice(0, 160) });
    log({ ev: 'abort', reason, method, host, type, url: url.slice(0, 200) });
    return route.abort('blockedbyclient');
  });
  await ctx.routeWebSocket('**', (ws) => { stats.websockets_closed++; log({ ev: 'abort', reason: 'websocket', method: 'WEBSOCKET', url: ws.url().slice(0, 200) }); ws.close(); });
  return { ctx, stats };
}
