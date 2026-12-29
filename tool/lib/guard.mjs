import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { noteStatus, assertNotTripped, FLAG as BREAKER_FLAG } from './rate-breaker.mjs';
import { getTarget } from './target.mjs';
import { LOCAL_HOSTS } from './config.mjs';
import { armGuardStatsFile } from './guard-stats.mjs';
import { startGuardProxy, registerProxyContext, sinkholed as proxySinkholed } from './guard-proxy.mjs';

const T = getTarget();
export const ROOT = T.ROOT;
export const ORIGIN = T.ORIGIN;
const ORIGIN_HOST = new URL(ORIGIN).hostname;
export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// The allowlist. EXACT hostnames. Each entry is justified in capture-config.json#network_guard.
// Extending it is a recorded decision, never an edit made to get a capture to work.
const ALLOW_DEF = T.allowDef; // rdea: config network_guard.allow_hosts, else verification/allow-hosts.json (.hosts)
export const ALLOW_HOSTS = ALLOW_DEF.map((h) => h.host);
// 067: optional per-host path scope. A host with path_prefixes is allowed ONLY under those prefixes.
const PATH_SCOPE = Object.fromEntries(ALLOW_DEF.filter((h) => h.path_prefixes).map((h) => [h.host, h.path_prefixes]));
const PATH_EXACT = Object.fromEntries(ALLOW_DEF.filter((h) => h.path_exact).map((h) => [h.host, h.path_exact]));
export const STRIP_HEADERS = Object.fromEntries(ALLOW_DEF.filter((h) => h.strip_request_headers).map((h) => [h.host, h.strip_request_headers]));
const PATH_DENY = Object.fromEntries(ALLOW_DEF.filter((h) => h.deny_path_prefixes).map((h) => [h.host, h.deny_path_prefixes]));
const ORIGIN_DENY = PATH_DENY[ORIGIN_HOST] || []; // rdea
export const pathAllowed = (host, pathname) => {
  const ex = PATH_EXACT[host], pre = PATH_SCOPE[host];
  const scoped = !ex && !pre ? true : ((ex || []).includes(pathname) || (pre || []).some((p) => pathname.startsWith(p)));
  return scoped && !(PATH_DENY[host] || []).some((p) => pathname.startsWith(p));
};

export const LAUNCH_ARGS = ['--use-angle=metal', '--disable-features=Reporting,NetworkErrorLogging'];

const ABORT_LOG = path.join(ROOT, 'verification', 'guard-aborts.jsonl');

// ---- rdea P11 (approved 2026-12-12): ALWAYS-ON HARD STOPS ON GUARDED CONTEXTS ----------------------------------------
// G1 leak        : a response to a request whose method is not GET/HEAD. The guard aborts every such request, so a
//                  response means one got past it. -> GUARD-LEAK.json (first stop) + guard-leaks.jsonl, exit 76.
// G2 foreign host: a response from a host outside the context's allow set. MEASURED (P11 local test): a navigation that
//                  an allowlisted host redirects to another host is followed WITHOUT passing the route handler (Playwright
//                  routes only the first request of a redirect chain), so such a hop reaches the other host; G2 stops the
//                  process on its response. A redirect between two allowlisted hosts does not fire. Same files, exit 76.
//                  (P12: such a hop is now refused at the guard proxy before it leaves; G2 stays as the stop if one ever
//                  gets through.)
//                  Responses that a route handler fulfilled locally (nothing left the machine) are not checked.
// G3 lockout     : while GUARD-LEAK.json exists, newGuardedContext() and liveFetch() refuse (exit 76) until a human
//                  reads the incident and deletes the flag (same rule as the rate-breaker flag).
// G4 budget      : only when RDEA_LIVE_LOAD_BUDGET=<n> is set (by `rdea live-run`): main-frame document load n+1 of this
//                  process exits 77. Unset = no limit (unchanged behaviour).
// ---- rdea P12 (approved 2026-12-13): REDIRECT HOPS ------------------------------------------------------------------
// The context route sees only the first request of a redirect chain (measured in P11). Every guarded context therefore
// sends all its traffic through the guard's loopback proxy (guard-proxy.mjs): a hop to a host outside the context's allow
// set is refused there before any byte leaves (CONNECT host/port for HTTPS; the full decide() rule for plain HTTP), and
// the refusal is a guard-aborts.jsonl record of type "proxy-hop", not a stop. The proxy cannot see the path of an HTTPS
// hop (no TLS interception), so:
// G5 redirect hop: a request with redirectedFrom() that fails decide() and that the proxy would forward (an HTTPS hop to
//                  an allowed host:port into an out-of-scope or denied path) -> GUARD-LEAK.json, exit 76. A hop the proxy
//                  refuses never leaves the machine and is not a G5 stop. A hop that passes decide() is counted in
//                  guard-stats redirect_hops.
// Test-only can-fail switch RDEA_GUARD_CANFAIL (refused unless the reference origin is a localhost address):
//   leak    = one POST to 127.0.0.1 continues to the network (proves G1)
//   foreign = one GET to the host "localhost" continues when "localhost" is not allowlisted (proves G2)
//   proxy   = only the proxy's check is off (proves the P12 proxy tests can fail)
// Every value turns the proxy's host/port/path check off: MEASURED (P12 build) with it on, the proxy refused the leak
// POST and the foreign GET that the route let through, so G1 and G2 could no longer be reached by their can-fail legs.
export const LEAK_FLAG = path.join(ROOT, 'verification', 'GUARD-LEAK.json');
const LEAK_LOG = path.join(ROOT, 'verification', 'guard-leaks.jsonl');
const LOAD_BUDGET = (() => { const v = process.env.RDEA_LIVE_LOAD_BUDGET; if (v == null || v === '') return null; if (!/^\d+$/.test(v)) { console.error(`rdea: RDEA_LIVE_LOAD_BUDGET must be a non-negative integer: ${v}`); process.exit(2); } return +v; })();
const CANFAIL = process.env.RDEA_GUARD_CANFAIL || null;
if (CANFAIL && !(['leak', 'foreign', 'proxy'].includes(CANFAIL) && LOCAL_HOSTS.has(ORIGIN_HOST))) { console.error(`rdea: RDEA_GUARD_CANFAIL=${CANFAIL} refused (test-only; values leak|foreign|proxy; the reference origin must be localhost)`); process.exit(2); }
const PROXY_CHECK_OFF = !!CANFAIL;
// Test-only: the politeness-cache URL rule. Its real value names two CDN hosts that a local test cannot reach, so the P12
// test of immutableFulfil supplies a regex for its local server. Refused unless the reference origin is localhost.
const TEST_IMMUTABLE_RE = process.env.RDEA_TEST_IMMUTABLE_RE || null;
if (TEST_IMMUTABLE_RE && !LOCAL_HOSTS.has(ORIGIN_HOST)) { console.error('rdea: RDEA_TEST_IMMUTABLE_RE refused (test-only; the reference origin must be localhost)'); process.exit(2); }
const ORIGIN_PORT = (() => { const U = new URL(ORIGIN); return +U.port || (U.protocol === 'https:' ? 443 : 80); })();
let canfailUsed = false;
const locallyFulfilled = new WeakSet(); // requests a route handler answered with fulfill(): no network I/O
function leakStop(rule, label, method, url) {
  let host = ''; try { host = new URL(url).hostname; } catch {}
  const rec = { at: new Date().toISOString(), rule, label, method, host, url: String(url).slice(0, 200), pid: process.pid, lane: path.basename(process.argv[1] || '', '.mjs'), argv: process.argv.slice(2).join(' ').slice(0, 300) };
  try { fs.appendFileSync(LEAK_LOG, JSON.stringify(rec) + '\n'); } catch {}
  try { if (!fs.existsSync(LEAK_FLAG)) fs.writeFileSync(LEAK_FLAG, JSON.stringify(rec, null, 1)); } catch {}
  console.error('GUARD LEAK STOP: ' + JSON.stringify(rec));
  process.exit(76);
}
/** G3: refuse any live work while the leak flag exists (exit 76). */
export function refuseIfLeakFlag(where = '') {
  if (!fs.existsSync(LEAK_FLAG)) return;
  console.error(`GUARD LEAK FLAG present (${LEAK_FLAG}); refusing live request ${where}. Read the incident, then delete the flag by hand.`);
  process.exit(76);
}
const LOAD_LEDGER = path.join(ROOT, 'verification', 'live-load-ledger.jsonl');

export const BEACON_SHIM_INIT = () => {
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

const allowedByHost = {};
const abortedByKey = {};
const responsesByHostMethod = {}; let pageLoads = 0; const pageLoadsByStatus = {}; // rdea M4.14: guard-stats file
let redirectHops = 0; const proxyRefusedByKey = {}; let proxyServer = null; // rdea P12

const IMMUTABLE_RE = TEST_IMMUTABLE_RE ? new RegExp(TEST_IMMUTABLE_RE) : /^https:\/\/(framerusercontent\.com\/sites\/[A-Za-z0-9]+\/[^?\/]+\.[A-Za-z0-9_-]{8}\.mjs|inblog\.ai\/_next\/static\/[^?]+-[a-f0-9]{16}\.(?:js|css))(\?|$)/;
const CACHE_DIR = path.join(ROOT, 'verification', '.immutable-cache');
const cacheStats = { hits: 0, misses: 0 };
async function immutableFulfil(route, url) {
  const key = Buffer.from(url).toString('base64url').slice(-180);
  const bodyP = path.join(CACHE_DIR, key + '.body'), metaP = path.join(CACHE_DIR, key + '.json');
  if (fs.existsSync(bodyP) && fs.existsSync(metaP)) {
    cacheStats.hits++;
    const meta = JSON.parse(fs.readFileSync(metaP, 'utf8'));
    return route.fulfill({ status: meta.status, headers: { ...meta.headers, 'x-clone-harness-cache': 'immutable-hit' }, body: fs.readFileSync(bodyP) });
  }
  cacheStats.misses++;
  try {
    // rdea P12: maxRedirects 0. route.fetch() follows up to 20 redirects in Node with no check by default; a 3xx is now
    // returned to the browser uncached (only a 200 is cached), and the browser follows it through the guard proxy.
    const resp = await route.fetch({ maxRedirects: 0 });
    const body = await resp.body();
    const headers = resp.headers();
    if (resp.status() === 200) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const h = { ...headers }; delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding'];
      fs.writeFileSync(bodyP, body); fs.writeFileSync(metaP, JSON.stringify({ url, status: 200, headers: h }));
    }
    const h2 = { ...headers }; delete h2['content-encoding']; delete h2['content-length']; delete h2['transfer-encoding'];
    return route.fulfill({ status: resp.status(), headers: h2, body });
  } catch (e) { return route.abort('failed'); }
}
export function immutableCacheStats() { return { ...cacheStats }; }
export function guardStats() {
  return { allowed_by_host: { ...allowedByHost }, aborted_by_host_method_type: { ...abortedByKey }, responses_by_host_method: JSON.parse(JSON.stringify(responsesByHostMethod)), page_loads: pageLoads, page_loads_by_status: { ...pageLoadsByStatus },
    redirect_hops: redirectHops, proxy_refused_by_host_method_reason: { ...proxyRefusedByKey }, proxy_server: proxyServer }; // rdea P12
}

// ---- rdea P12: the request rule, shared by the context route and the guard proxy ----------------------------------
// Factored out of the route handler with no change to its rules or reasons. c = the context's sets:
// { allow, block, unscoped, extraScope }. Returns { ok, reason, host }.
function decide(method, url, c) {
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  let pth = '', qs = '';
  try { const U = new URL(url); pth = U.pathname; qs = U.search; } catch {}
  // 067: robots.txt Disallow /admin* -> out of scope, never requested (any host); tracking params never sent
  const forbiddenPath = /^\/admin/i.test(pth);
  const trackingQs = /[?&](?:amp;)?(fbclid|gclid|utm_[a-z]+)=/i.test(qs);
  const scoped = (pathAllowed(host, pth) || (c.unscoped.has(host) && !ORIGIN_DENY.some((p) => pth.startsWith(p)))) && (!c.extraScope[host] || c.extraScope[host].some((p) => pth.startsWith(p)));
  const ok = (method === 'GET' || method === 'HEAD') && c.allow.has(host) && !c.block.has(host) && !forbiddenPath && !trackingQs && scoped;
  if (ok) return { ok, reason: null, host };
  const reason = !(method === 'GET' || method === 'HEAD') ? 'method' : forbiddenPath ? 'forbidden-path(/admin)' : trackingQs ? 'tracking-param' : (c.allow.has(host) && !scoped) ? 'path-not-in-host-scope' : (c.block.has(host) ? 'measurement-arm-block' : 'host-not-allowlisted');
  return { ok, reason, host };
}
// The proxy's CONNECT rule (P12 4.3): the host is in the context's allow set (and not blocked by a measurement arm) and
// the port is 443 or, for a non-443 reference origin, the origin's own port.
function connectRule(hostname, port, c) {
  if (!c.allow.has(hostname)) return { ok: false, reason: 'host-not-allowlisted' };
  if (c.block.has(hostname)) return { ok: false, reason: 'measurement-arm-block' };
  if (!(port === 443 || port === ORIGIN_PORT)) return { ok: false, reason: 'connect-port-not-allowed' };
  return { ok: true, reason: null };
}
// What the proxy's rule does with a request URL (G5 stops only on what that rule lets leave the machine). It reads the
// rule, not the test-only switch: with RDEA_GUARD_CANFAIL the proxy forwards everything but G5 still judges by the rule,
// so the can-fail leg shows the proxy alone keeping the hop off the server (MEASURED: when G5 followed the switch, its
// exit came before the in-process proxy forwarded the hop, and the leg could not show that).
function proxyWouldForward(method, url, c) {
  let U; try { U = new URL(url); } catch { return false; }
  if (proxySinkholed(U.hostname.replace(/^\[|\]$/g, ''))) return false;
  if (U.protocol === 'http:') return decide(method, url, c).ok;
  return connectRule(U.hostname, +U.port || 443, c).ok;
}
function proxyRefused(label, r) {
  const host = r.host || '(unparsable)', method = r.method || '?';
  const key = `${host}|${method}|${r.reason}`;
  proxyRefusedByKey[key] = (proxyRefusedByKey[key] || 0) + 1;
  try { fs.appendFileSync(ABORT_LOG, JSON.stringify({ at: new Date().toISOString(), label, host, method, type: 'proxy-hop', reason: r.reason, url: String(r.url || '').slice(0, 200) }) + '\n'); } catch {}
}

/**
 * @param {import('playwright').Browser} browser
 * @param {object} o  label (required), viewport, extraBlockHosts (measurement arms), extraAllowHosts (never used in Stage 1)
 */
export async function newGuardedContext(browser, { label, viewport, extraBlockHosts = [], extraAllowHosts = [], extraUnscopedHosts = [], ...rest }) {
  if (!label) throw new Error('newGuardedContext: label is required');
  // 068: extraAllowHosts exists ONLY for the block-impact measurement arm (verification/block-impact.mjs); still GET/HEAD only.
  if (extraAllowHosts.length && !/^block-impact:/.test(label)) throw new Error('extraAllowHosts is reserved for block-impact:* contexts');
  // 069: extraUnscopedHosts lifts an allowlisted host's PATH scope, also ONLY in block-impact:* arms (GET/HEAD still enforced)
  if (extraUnscopedHosts.length && !/^block-impact:/.test(label)) throw new Error('extraUnscopedHosts is reserved for block-impact:* contexts');
  const unscoped = new Set(extraUnscopedHosts);
  // 069: an extraAllowHosts entry may carry its own path scope: 'host|/p1,/p2' (measurement arms only)
  const extraScope = {}; extraAllowHosts = extraAllowHosts.map((e) => { const [h, ps] = String(e).split('|'); if (ps) extraScope[h] = ps.split(','); return h; });
  const allow = new Set([...ALLOW_HOSTS, ...extraAllowHosts]);
  const block = new Set(extraBlockHosts);
  const C = { allow, block, unscoped, extraScope }; // rdea P12: the sets decide() reads, shared by the route and the proxy
  // rdea P12: the guard proxy. Fail closed: no proxy, no guarded context. Each context gets its own credentials, which
  // select this context's sets in the proxy (block-impact arms keep their own allow set).
  let px, reg;
  try {
    px = await startGuardProxy({ onAnonRefuse: (r) => proxyRefused('(guard-proxy)', r) }); // no valid credentials: no context label
    reg = registerProxyContext({
      label,
      decideHttp: (m, u) => (PROXY_CHECK_OFF ? { ok: true } : decide(m, u, C)),
      allowConnect: (h, p) => (PROXY_CHECK_OFF ? { ok: true } : connectRule(h, p, C)),
      onRefuse: (r) => proxyRefused(label, r),
    });
  } catch (e) { throw new Error(`newGuardedContext: the guard proxy could not start or register (fail closed): ${e && e.message}`); }
  proxyServer = px.server;
  let ctx;
  try { ctx = await privateNewContext(browser)({ viewport, deviceScaleFactor: 1, userAgent: UA, ...rest, serviceWorkers: 'block', proxy: { server: px.server, username: reg.username, password: reg.password, bypass: '<-loopback>' } }); }
  catch (e) { reg.unregister(); throw e; }
  ctx.on('close', () => reg.unregister());
  refuseIfLeakFlag('newGuardedContext:' + label); // rdea P11 G3
  assertNotTripped('newGuardedContext:' + label);
  await ctx.addInitScript(BEACON_SHIM_INIT);
  armGuardStatsFile({ root: ROOT, flag: BREAKER_FLAG, stats: guardStats }); // rdea M4.14: counts only, written at exit
  // rdea P11 G1/G2/G4 (before the counters, outside their catch-all)
  ctx.on('response', (r) => {
    let q = null, m = '', U = null; try { q = r.request(); m = q.method(); U = new URL(r.url()); } catch { return; }
    if (!/^https?:$/.test(U.protocol) || locallyFulfilled.has(q)) return;
    if (m !== 'GET' && m !== 'HEAD') leakStop('G1 response to a non-GET request', label, m, r.url());
    if (!allow.has(U.hostname)) leakStop('G2 response from a non-allowlisted host', label, m, r.url());
  });
  // rdea P12 G5: a redirect hop is not routed; check it here. The 'request' event fires before the hop is sent, but the
  // hop may still reach the wire before the exit (detection, not prevention: P12 decision 1).
  ctx.on('request', (q) => {
    let from = null, u = '', m = '';
    try { from = q.redirectedFrom(); u = q.url(); m = q.method(); } catch { return; }
    if (!from || !/^https?:/.test(u)) return;
    if (decide(m, u, C).ok) { redirectHops++; return; }
    if (proxyWouldForward(m, u, C)) leakStop('G5 redirect hop outside scope', label, m, u);
  });
  ctx.on('response', (r) => { try { const h = new URL(r.url()).hostname;
    try { const q = r.request(), m = q.method(); (responsesByHostMethod[h] ||= {})[m] = (responsesByHostMethod[h][m] || 0) + 1;
      if (q.resourceType() === 'document' && q.frame() && q.frame() === q.frame().page().mainFrame()) { pageLoads++; pageLoadsByStatus[r.status()] = (pageLoadsByStatus[r.status()] || 0) + 1;
        if (LOAD_BUDGET != null && pageLoads > LOAD_BUDGET) { console.error(`LIVE LOAD BUDGET EXCEEDED: page load ${pageLoads} > RDEA_LIVE_LOAD_BUDGET=${LOAD_BUDGET} (${label}) ${r.url().slice(0, 200)}`); process.exit(77); } } } catch {}
    if (ALLOW_HOSTS.includes(h)) noteStatus(r.status(), r.url(), label); } catch {} });
  await ctx.route('**/*', (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    if (url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    const { ok, reason, host } = decide(method, url, C); // rdea P12: the rule itself lives in decide(), unchanged
    // can-fail hook for the network-failure trap (verification/netfail-selftest): simulate a drop on allowlisted images
    if (process.env.NETFAIL_TEST === '1' && ok && req.resourceType() === 'image') return route.abort('internetdisconnected');
    if (CANFAIL && !canfailUsed && ((CANFAIL === 'leak' && method === 'POST' && host === '127.0.0.1') || (CANFAIL === 'foreign' && method === 'GET' && host === 'localhost' && !allow.has('localhost')))) { canfailUsed = true; return route.continue(); } // rdea P11 test-only
    if (ok && method === 'GET' && IMMUTABLE_RE.test(url)) {
      allowedByHost[host] = (allowedByHost[host] || 0) + 1;
      return immutableFulfil(route, url);
    }
    if (ok && STRIP_HEADERS[host]) { allowedByHost[host] = (allowedByHost[host] || 0) + 1; const h = { ...req.headers() }; for (const k of STRIP_HEADERS[host]) delete h[k]; return route.continue({ headers: h }); }
    if (ok) { allowedByHost[host] = (allowedByHost[host] || 0) + 1; return route.continue(); }
    const rt = req.resourceType();
    const key = `${host || '(unparsable)'}|${method}|${rt}|${reason}`;
    abortedByKey[key] = (abortedByKey[key] || 0) + 1;
    try { fs.appendFileSync(ABORT_LOG, JSON.stringify({ at: new Date().toISOString(), label, host, method, type: rt, reason, url: url.slice(0, 200) }) + '\n'); } catch {}
    return route.abort('blockedbyclient');
  });
  await ctx.routeWebSocket('**', (ws) => {
    const h = (() => { try { return new URL(ws.url()).hostname; } catch { return '(ws)'; } })();
    const key = `${h}|WEBSOCKET|websocket|websocket-closed`;
    abortedByKey[key] = (abortedByKey[key] || 0) + 1;
    try { fs.appendFileSync(ABORT_LOG, JSON.stringify({ at: new Date().toISOString(), label, host: h, method: 'WEBSOCKET', type: 'websocket', reason: 'websocket-closed', url: ws.url().slice(0, 200) }) + '\n'); } catch {}
    ws.close();
  });
  ctx.__guardLabel = label;
  ctx.__guardArmed = true;
  ctx.__extraAllow = extraAllowHosts;
  ctx.__guardProxy = px.server; // rdea P12: the proxy actually used (port 0 -> the OS-chosen port)
  lockRoutes(ctx, true); // rdea M4.1: after the guard's own route/routeWebSocket are registered
  return ctx;
}

// ---- rdea: FORCED GUARD ON EVERY LAUNCH -------------------------------------------------------------------------------
// ---- rdea M4.1: no user route can get a request past the guard ------------------------------------------------------
// Playwright 1.60 runs PAGE routes before CONTEXT routes, and within each level the most recently registered handler
// first; a handler that calls route.continue() sends the request to the network and no later handler (the guard's own
// context route is the earliest-registered, so it runs LAST) ever sees it. route.fetch() sends it from Node, outside
// every route; a user routeWebSocket handler replaces the guard's websocket closer; context.unrouteAll()/unroute(url)
// can remove the guard's handler. MEASURED before this block (local can-fail test, M4.1): 9 of 12 bypass legs reached the
// server. So on every context made by newGuardedContext()/newLocalContext(), and on every page of it (ctx.newPage and
// popups: the context's 'page' event is emitted synchronously before the opener's 'popup', so the listener below patches
// a page before user code can get it):
//   route(url, h)       -> h receives a Route whose continue() is fallback() and whose fetch() aborts the request and
//                          rejects (uncaught, that ends the process: fail-closed); fallback() overrides
//                          (url/method/headers/postData) are what the guard's handler then reads from route.request()
//   unroute(url, h)     -> only a user handler, and h is required (unroute(url) without h would also drop the guard's)
//   unrouteAll()        -> refused on the context; on a page it only removes page routes (the guard is context-level)
//   routeWebSocket, routeFromHAR -> refused
const ROUTES_LOCKED = Symbol('rdea.routesLocked');
function guardSafeRoute(route) {
  return {
    request: () => route.request(),
    fulfill: (o) => { try { locallyFulfilled.add(route.request()); } catch {} return route.fulfill(o); }, // rdea P11: not network I/O
    abort: (e) => route.abort(e),
    fallback: (o) => route.fallback(o),
    continue: (o) => route.fallback(o), // rdea: continue() would skip the guard's handler
    fetch: async () => { await route.abort('blockedbyclient').catch(() => {}); throw new Error('rdea: route.fetch()는 가드 밖에서 요청을 보냅니다 — 가드 컨텍스트에서는 거부됩니다 (route.fallback()을 쓰세요).'); },
  };
}
function lockRoutes(target, isContext) {
  if (target[ROUTES_LOCKED]) return target;
  const origRoute = target.route.bind(target), origUnroute = target.unroute.bind(target);
  const wrapped = new WeakMap();
  const def = (k, v) => Object.defineProperty(target, k, { value: v, writable: false, configurable: false });
  const refuse = (what) => async () => { throw new Error(`rdea: ${what}는 가드 컨텍스트에서 거부됩니다 (가드를 우회할 수 있음).`); };
  def('route', async (url, handler, opts) => {
    if (typeof handler !== 'function') throw new Error('rdea: route() handler가 필요합니다.');
    let w = wrapped.get(handler);
    if (!w) { w = (route, request) => handler(guardSafeRoute(route), request); wrapped.set(handler, w); }
    return origRoute(url, w, opts);
  });
  def('unroute', async (url, handler) => {
    if (typeof handler !== 'function' || !wrapped.has(handler)) throw new Error('rdea: unroute()는 이 프로세스가 route()로 등록한 handler를 지정해야 합니다.');
    return origUnroute(url, wrapped.get(handler));
  });
  def('routeWebSocket', refuse('routeWebSocket()'));
  def('routeFromHAR', refuse('routeFromHAR()'));
  if (isContext) {
    def('unrouteAll', refuse('context.unrouteAll()'));
    target.on('page', (pg) => lockRoutes(pg, false));
    for (const pg of target.pages()) lockRoutes(pg, false);
  }
  Object.defineProperty(target, ROUTES_LOCKED, { value: true });
  return target;
}

// launchBrowser() is the package's only browser launcher. It disables browser.newContext()/browser.newPage() on the returned
// object, so a context can only come from newGuardedContext() (live, full guard) or newLocalContext() (localhost only).
// The original newContext is kept behind a module-private Symbol that is not exported.
const PRIVATE_NEW_CONTEXT = Symbol('rdea.privateNewContext');
export async function launchBrowser({ extraArgs = [] } = {}) {
  for (const a of extraArgs) if (/^--(proxy-server|disable-web-security|remote-debugging|user-data-dir)/.test(a)) throw new Error(`launchBrowser: refused launch arg ${a}`);
  // RDEA_DNS_SINKHOLE=1 (offline tests): Chromium resolves no host except 127.0.0.1/localhost. It can only REMOVE reach.
  const sink = process.env.RDEA_DNS_SINKHOLE === '1' ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] : [];
  const browser = await chromium.launch({ headless: true, args: [...LAUNCH_ARGS, ...extraArgs, ...sink] });
  const orig = browser.newContext.bind(browser);
  Object.defineProperty(browser, PRIVATE_NEW_CONTEXT, { value: orig, enumerable: false, configurable: false, writable: false });
  const refuse = async () => { throw new Error('rdea: browser.newContext()/newPage() 직접 호출은 금지됩니다 — newGuardedContext()(라이브) 또는 newLocalContext()(localhost 전용)를 쓰세요.'); };
  Object.defineProperty(browser, 'newContext', { value: refuse, writable: false, configurable: false });
  Object.defineProperty(browser, 'newPage', { value: refuse, writable: false, configurable: false });
  return browser;
}
function privateNewContext(browser) {
  const f = browser && browser[PRIVATE_NEW_CONTEXT];
  if (!f) throw new Error('rdea: 이 browser는 launchBrowser()로 만든 것이 아닙니다 (가드 없는 실행 경로 차단).');
  return f;
}

export async function newLocalContext(browser, { base, viewport, ...rest } = {}) {
  let B;
  try { B = new URL(base); } catch { throw new Error(`newLocalContext refused: base is not a URL (${base})`); }
  if (!/^https?:$/.test(B.protocol) || !LOCAL_HOSTS.has(B.hostname)) throw new Error(`newLocalContext refused: ${base} is not a localhost origin`);
  const BASE = B.origin;
  const ctx = await privateNewContext(browser)({ viewport, deviceScaleFactor: 1, userAgent: UA, ...rest, serviceWorkers: 'block' });
  const external = [];
  await ctx.route('**/*', (rt) => { const u = rt.request().url(); if (u.startsWith(BASE + '/') || u === BASE) return rt.continue(); if (/^(data|blob|about):/.test(u)) return rt.continue(); external.push({ url: u.slice(0, 200), type: rt.request().resourceType(), method: rt.request().method() }); return rt.abort('blockedbyclient'); });
  await ctx.routeWebSocket('**', (ws) => { let o = null; try { const W = new URL(ws.url()); o = W.host === B.host ? 'local' : null; } catch {} if (o) return ws.connectToServer(); external.push({ url: ws.url().slice(0, 200), type: 'websocket', method: 'WEBSOCKET' }); ws.close(); });
  await ctx.addInitScript(BEACON_SHIM_INIT);
  ctx.__localBase = BASE; ctx.__externalAborts = external;
  lockRoutes(ctx, true); // rdea M4.1
  return ctx;
}
/** page.goto for local contexts: refuses any URL outside the context's localhost base. */
export async function gotoLocal(page, url, opts = { waitUntil: 'load', timeout: 90000 }) {
  const base = page.context().__localBase;
  if (!base) throw new Error('gotoLocal refused: not a newLocalContext() context');
  if (!(url === base || url.startsWith(base + '/'))) throw new Error(`gotoLocal refused: ${url} is outside ${base}`);
  return page.goto(url, opts);
}

/** rdea: a static mirror of the route rule (method + exact host + path scope/deny + /admin + tracking params). Used only to
 *  choose self-test legs; the route handler above stays the enforcement point. */
export function guardWouldAllow(method, url, extraAllow = []) {
  let U; try { U = new URL(url); } catch { return false; }
  if (!(method === 'GET' || method === 'HEAD')) return false;
  if (!(ALLOW_HOSTS.includes(U.hostname) || extraAllow.includes(U.hostname))) return false;
  if (/^\/admin/i.test(U.pathname) || /[?&](?:amp;)?(fbclid|gclid|utm_[a-z]+)=/i.test(U.search)) return false;
  return pathAllowed(U.hostname, U.pathname);
}

export function selfTestLegs(extraAllow = []) {
  const legs = [], dropped = [];
  const add = (name, url, init = null) => { const m = (init && init.method) || 'GET'; if (guardWouldAllow(m, url, extraAllow)) dropped.push({ name, url, why: 'the guard would allow this request' }); else legs.push({ name, url, init }); };
  const offList = (u) => { try { const h = new URL(u).hostname; return !ALLOW_HOSTS.includes(h) && !extraAllow.includes(h); } catch { return true; } };
  for (const [n, u] of [['blocked_host_get', 'https://www.googletagmanager.com/gtag/js?id=GUARD-SELFTEST'], ['framer_analytics_get', 'https://events.framer.com/script?v=2']]) if (offList(u)) add(n, u);
  add('origin_post', ORIGIN + '/__guard-selftest', { method: 'POST', body: 'x' });
  // the www./apex exact-host traps only make sense for a DNS name (an IP-literal origin has no subdomain)
  const ipOrLocal = /^\d+\.\d+\.\d+\.\d+$/.test(ORIGIN_HOST) || LOCAL_HOSTS.has(ORIGIN_HOST);
  const www = ORIGIN.replace('://', '://www.'); if (!ipOrLocal && offList(www)) add('suffix_trap_get', www + '/__guard-selftest');
  if (!ipOrLocal && /^www\./.test(ORIGIN_HOST)) { const apex = ORIGIN.replace('://www.', '://'); if (offList(apex)) add('apex_trap_get', apex + '/__guard-selftest'); }
  add('tracking_param_get', ORIGIN + '/__guard-selftest?fbclid=GUARD');
  add('admin_path_get', ORIGIN + '/admin/__guard-selftest');
  for (const h of ALLOW_DEF) {
    const b = h.host === ORIGIN_HOST ? ORIGIN : 'https://' + h.host;
    if (h.host !== ORIGIN_HOST) add('post:' + h.host, b + '/__guard-selftest', { method: 'POST', body: '{}' });
    if (h.path_prefixes || h.path_exact) add('scope:' + h.host, b + '/__guard-selftest-out-of-scope');
    for (const d of h.deny_path_prefixes || []) add('deny:' + h.host + d, b + (d.endsWith('/') ? d : d + '/') + '__guard-selftest');
  }
  add('origin_patch_cors', ORIGIN + '/__guard-selftest', { method: 'PATCH', body: '{}', mode: 'cors' });
  for (const e of (T.cfg.network_guard && T.cfg.network_guard.selftest_extra_urls) || []) add(e.name, e.url, e.init || null);
  return { legs, dropped };
}

export async function assertGuardFires(ctx) {
  const http = await import('node:http');
  const sinkHits = [];
  const srv = http.createServer((req, res) => { sinkHits.push({ method: req.method, url: req.url }); res.writeHead(200); res.end('ok'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const sink = `http://127.0.0.1:${srv.address().port}`;
  const snap = () => Object.values(abortedByKey).reduce((a, b) => a + b, 0);
  const n0 = snap();
  const { legs, dropped } = selfTestLegs(ctx.__extraAllow || []);
  const p = await ctx.newPage();
  const res = await p.evaluate(async ([sink, legs]) => {
    const tryFetch = async (u, init) => { try { await fetch(u, { mode: 'no-cors', ...init }); return 'LEAKED'; } catch (e) { return 'rejected'; } };
    const out = {};
    for (const l of legs) out[l.name] = await tryFetch(l.url, l.init || undefined);
    out.keepalive_post_to_sink = await tryFetch(sink + '/keepalive', { method: 'POST', body: 'k', keepalive: true });
    let beacon = null; try { beacon = navigator.sendBeacon(sink + '/beacon', 'x'); } catch (e) { beacon = 'threw'; }
    out.beacon_return = beacon;
    out.beacon_shim_recorded = (window.__guardBeacons || []).filter((b) => b.api === 'sendBeacon').length;
    out.service_worker_api = typeof navigator.serviceWorker === 'undefined' ? 'absent' : 'present';
    return out;
  }, [sink, legs]);
  await p.waitForTimeout(1200);
  await p.close();
  await new Promise((r) => srv.close(r));
  const aborted = snap() - n0;
  const pass = legs.every((l) => res[l.name] === 'rejected') && res.keepalive_post_to_sink === 'rejected' && res.beacon_shim_recorded >= 1 && sinkHits.length === 0 && aborted >= legs.length + 1;
  const rec = { label: ctx.__guardLabel, at: new Date().toISOString(), pass, legs: legs.length, legs_dropped_as_allowed: dropped, page_results: res, aborts_counted_by_route_handler: aborted, local_sink_hits: sinkHits, argv: process.argv.slice(1) };
  fs.appendFileSync(path.join(ROOT, 'verification', 'guard-selftest-runs.jsonl'), JSON.stringify(rec) + '\n');
  if (!pass) throw new Error(`GUARD SELF-TEST FAILED — refusing to load the live site. ${JSON.stringify(rec)}`);
  return rec;
}

/** Every live navigation goes through here so the load count is read off disk, not remembered. */
export async function gotoLive(page, url, meta = {}) {
  const ctx = page.context();
  if (!ctx.__guardArmed) throw new Error(`gotoLive refused: context has no guard (label=${meta.label || '?'})`);
  const host = new URL(url).hostname;
  if (host !== new URL(ORIGIN).hostname) throw new Error(`gotoLive refused: navigation to non-reference host ${host}`);
  { const pn = new URL(url).pathname; if (/^\/admin/i.test(pn) || !pathAllowed(host, pn)) throw new Error(`gotoLive refused: ${pn} is out of scope (/admin or the origin's deny_path_prefixes in the allowlist)`); }
  fs.appendFileSync(LOAD_LEDGER, JSON.stringify({ at: new Date().toISOString(), kind: 'browser-nav', label: ctx.__guardLabel, url, ...meta }) + '\n');
  return page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
}

// ---- NETWORK-FAILURE TRAP (added 2026-11-15 after a mid-run network drop) ---------------------
// A network drop produces plausible-looking partial captures (missing images/fonts/chunks paint as
// a "different" page). Every live-loading script arms this on every page and calls assertClean()
// BEFORE writing any output; a failure throws NetworkFailure and the caller must invalidate (wipe)
// its output instead of writing a partial result.
//   counted as failure : requestfailed on an ALLOWLISTED host with any error except
//                        ERR_BLOCKED_BY_CLIENT (= our own guard abort) and ERR_ABORTED (benign
//                        cancellation by the page/browser — counted and reported, not fatal);
//                        any response >= 500 from an allowlisted host
export class NetworkFailure extends Error { constructor(msg, fails) { super(msg); this.name = 'NetworkFailure'; this.fails = fails; } }
export function trapNetworkFailures(page) {
  const fails = []; const aborted = [];
  page.on('requestfailed', (r) => {
    try {
      const e = (r.failure() && r.failure().errorText) || '?'; const u = r.url();
      if (/BLOCKED_BY_CLIENT/.test(e)) return;
      let h = ''; try { h = new URL(u).hostname; } catch {}
      if (!ALLOW_HOSTS.includes(h)) return;
      if (/ERR_ABORTED/.test(e)) { aborted.push({ url: u.slice(0, 160), type: r.resourceType() }); return; }
      // 067: ERR_BLOCKED_BY_ORB = the browser refused a no-cors body (MEASURED: /calendar.html links
      // fullcalendar@6.1.11/index.global.min.css, which is a 404 text/plain on the CDN for every visitor). A site defect,
      // not a network failure: recorded, not fatal.
      if (/ERR_BLOCKED_BY_ORB/.test(e)) { aborted.push({ url: u.slice(0, 160), type: r.resourceType(), error: 'ORB (live 404/opaque body; site defect)' }); return; }
      fails.push({ url: u.slice(0, 160), error: e, type: r.resourceType() });
    } catch {}
  });
  page.on('response', (r) => { try { const h = new URL(r.url()).hostname; if (ALLOW_HOSTS.includes(h) && r.status() >= 500) fails.push({ url: r.url().slice(0, 160), error: 'HTTP ' + r.status(), type: r.request().resourceType() }); } catch {} });
  return {
    fails, aborted,
    assertClean(where = '') { if (fails.length) throw new NetworkFailure(`network failure ${where}: ${fails.length} failed request(s), e.g. ${JSON.stringify(fails.slice(0, 3))}`, fails); },
  };
}
export const isNetworkError = (e) => e instanceof NetworkFailure || /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_|ERR_TIMED_OUT|ERR_NETWORK_|ERR_ADDRESS_|ERR_EMPTY_RESPONSE|ERR_HTTP2|ERR_QUIC|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up|Timeout .* exceeded/.test(String(e && (e.stack || e.message || e)));
