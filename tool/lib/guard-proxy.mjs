// rdea P12 (approved 2026-12-13): the guard's loopback forward proxy. Rules: tool/README.md "네트워크 가드".
//
// WHY: a Playwright context route sees only the first request of a redirect chain. A hop that an allowlisted host
// redirects to another host is followed by the browser without consulting the route (measured in P11), so the hop left
// the machine before the guard could refuse it. Every guarded (live) context is therefore created with this proxy as its
// context `proxy` (bypass '<-loopback>' so loopback goes through it too); the browser then sends every request, every
// redirect hop and every network-stack request through here, and the proxy refuses what the context may not reach
// BEFORE any byte goes to the network.
//   - CONNECT host:port (HTTPS, and websockets): allowed only if the context's connect rule allows host and port.
//     Without TLS interception the proxy cannot see the method or path inside the tunnel; guard.mjs G5 detects an
//     out-of-scope hop on an allowed HTTPS host instead.
//   - plain-HTTP absolute-form request: the context's full request rule (guard.mjs decide(): method, exact host, path
//     scope and deny prefixes, /admin, tracking parameters).
//   - a refusal DESTROYS the client socket and never answers with an HTTP response: a 403 written here would arrive in
//     the page as a response "from" the refused host and fire G2 for a request that never left the machine.
//   - one listener per process on 127.0.0.1, port 0 (the OS picks; the actual port is returned and recorded by the
//     caller). Each context gets its own random proxy credentials, which select that context's rules, so per-context
//     allow sets (block-impact arms) stay per context.
//   - RDEA_DNS_SINKHOLE=1: the browser no longer resolves the destination host when it uses a proxy (the proxy does), so
//     Chromium's --host-resolver-rules sinkhole would not hold for proxied requests. The proxy applies the same sinkhole:
//     any host except 127.0.0.1 / localhost is refused before a DNS lookup. It can only remove reach.
// The proxy never reads or rewrites cookies or other end-to-end headers; it removes only hop-by-hop and proxy headers.
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';

const SINKHOLE = process.env.RDEA_DNS_SINKHOLE === '1';
const SINK_OK = new Set(['127.0.0.1', 'localhost']);
// hop-by-hop headers (RFC 9110 7.6.1) and the proxy's own headers: never forwarded in either direction
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'proxy-authenticate', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
const REALM = 'rdea-guard';

let instance = null; // one per process
const contexts = new Map(); // username -> { password: Buffer, label, decideHttp, allowConnect, onRefuse, onPass }

// keep-alive pool for plain-HTTP upstreams: without it every request opens a new TCP connection (the P12 probe measured
// a naive proxy at 3.2x the direct load time on 60 local images)
const agent = new http.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 32, timeout: 120000 });

function credsOf(req) {
  const h = req.headers['proxy-authorization'];
  if (!h) return null;
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(h);
  if (!m) return { bad: true };
  const s = Buffer.from(m[1], 'base64').toString('utf8');
  const i = s.indexOf(':');
  return i < 0 ? { bad: true } : { user: s.slice(0, i), pass: s.slice(i + 1) };
}
function contextOf(c) {
  if (!c || c.bad) return null;
  const e = contexts.get(c.user);
  if (!e) return null;
  const p = Buffer.from(c.pass);
  return p.length === e.password.length && crypto.timingSafeEqual(p, e.password) ? e : null;
}
// Splits an authority "host:port" / "[v6]:port" into { host, port }; null if malformed.
function authority(a) {
  const m = /^(\[[0-9a-fA-F:.]+\]|[^:\[\]\s/]+):(\d{1,5})$/.exec(String(a || ''));
  if (!m) return null;
  const port = +m[2];
  return port > 0 && port < 65536 ? { host: m[1].replace(/^\[|\]$/g, ''), hostname: m[1], port } : null;
}
/** true when RDEA_DNS_SINKHOLE=1 refuses this host (brackets already removed from an IPv6 literal) */
export const sinkholed = (host) => SINKHOLE && !SINK_OK.has(host);

function refuse(sock, e, rec) {
  try { if (e && e.onRefuse) e.onRefuse(rec); else if (instance && instance.onAnonRefuse) instance.onAnonRefuse(rec); } catch {}
  try { sock.destroy(); } catch {}
}

// The browser sends no Proxy-Authorization until challenged; this 407 is the protocol's challenge, not a refusal of a
// request (nothing is forwarded, and Playwright answers it with the context's credentials).
function challenge(sock, isConnect) {
  const body = 'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="' + REALM + '"\r\nContent-Length: 0\r\n' + (isConnect ? 'Connection: close\r\n' : '') + '\r\n';
  try { sock.write(body); if (isConnect) sock.end(); } catch {}
}

function onRequest(req, res) {
  const sock = req.socket;
  const c = credsOf(req);
  if (!c) { res.writeHead(407, { 'proxy-authenticate': `Basic realm="${REALM}"`, 'content-length': '0' }); return res.end(); }
  const e = contextOf(c);
  let U = null; try { U = new URL(req.url); } catch {}
  if (!e) return refuse(sock, null, { kind: 'http', reason: 'proxy-auth', method: req.method, url: String(req.url).slice(0, 200) });
  if (!U || U.protocol !== 'http:') return refuse(sock, e, { kind: 'http', reason: 'proxy-not-absolute-http', method: req.method, url: String(req.url).slice(0, 200) });
  const host = U.hostname.replace(/^\[|\]$/g, '');
  if (sinkholed(host)) return refuse(sock, e, { kind: 'http', reason: 'dns-sinkhole', method: req.method, host, url: U.href.slice(0, 200) });
  const d = e.decideHttp(req.method, U.href);
  if (!d.ok) return refuse(sock, e, { kind: 'http', reason: d.reason, method: req.method, host, url: U.href.slice(0, 200) });
  try { e.onPass && e.onPass({ kind: 'http', method: req.method, host, url: U.href }); } catch {}
  const headers = {};
  for (let i = 0; i < req.rawHeaders.length; i += 2) { const k = req.rawHeaders[i]; if (HOP.has(k.toLowerCase())) continue; (headers[k] ??= []).push(req.rawHeaders[i + 1]); }
  for (const k of Object.keys(headers)) if (headers[k].length === 1) headers[k] = headers[k][0];
  const up = http.request({ host, port: +U.port || 80, method: req.method, path: U.pathname + U.search, headers, agent, setHost: false }, (ur) => {
    const raw = [];
    for (let i = 0; i < ur.rawHeaders.length; i += 2) if (!HOP.has(ur.rawHeaders[i].toLowerCase())) raw.push(ur.rawHeaders[i], ur.rawHeaders[i + 1]);
    try { res.writeHead(ur.statusCode, ur.statusMessage, raw); } catch { ur.destroy(); return sock.destroy(); }
    ur.pipe(res);
    ur.on('error', () => sock.destroy());
  });
  // an upstream failure is answered the way a direct connection failure would surface (no response), not with a 502
  // that the page would read as the site's own answer
  up.on('error', () => { if (!res.headersSent) sock.destroy(); else res.destroy(); });
  req.pipe(up);
  // the browser gave up (navigation, cancelled image): drop the upstream exchange instead of draining it into a closed socket
  res.on('close', () => { if (!res.writableFinished) up.destroy(); });
}

function onConnect(req, sock, head) {
  sock.on('error', () => {});
  const c = credsOf(req);
  if (!c) return challenge(sock, true);
  const e = contextOf(c);
  const a = authority(req.url);
  if (!e) return refuse(sock, null, { kind: 'connect', reason: 'proxy-auth', method: 'CONNECT', url: String(req.url).slice(0, 200) });
  if (!a) return refuse(sock, e, { kind: 'connect', reason: 'proxy-bad-authority', method: 'CONNECT', url: String(req.url).slice(0, 200) });
  if (sinkholed(a.host)) return refuse(sock, e, { kind: 'connect', reason: 'dns-sinkhole', method: 'CONNECT', host: a.host, url: req.url });
  const d = e.allowConnect(a.hostname, a.port); // hostname keeps IPv6 brackets, as URL.hostname does in decide()
  if (!d.ok) return refuse(sock, e, { kind: 'connect', reason: d.reason, method: 'CONNECT', host: a.host, url: req.url });
  try { e.onPass && e.onPass({ kind: 'connect', method: 'CONNECT', host: a.host, url: req.url }); } catch {}
  const up = net.connect({ host: a.host, port: a.port });
  up.setNoDelay(true); sock.setNoDelay(true);
  up.once('connect', () => {
    sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) up.write(head);
    up.pipe(sock); sock.pipe(up);
  });
  up.on('error', () => { up.destroy(); sock.destroy(); });
  sock.on('error', () => up.destroy());
  sock.on('close', () => up.destroy());
  up.on('close', () => sock.destroy());
}

/** Starts the process's proxy (once). Throws if it cannot listen (the caller fails closed). */
export async function startGuardProxy({ onAnonRefuse } = {}) {
  if (instance) return instance;
  const srv = http.createServer({ keepAlive: true }, onRequest);
  srv.on('connect', onConnect);
  // websocket and other upgrades over plain HTTP: the guard closes websockets in the page; nothing is tunnelled here
  srv.on('upgrade', (req, sock) => refuse(sock, contextOf(credsOf(req)), { kind: 'upgrade', reason: 'upgrade-refused', method: req.method, url: String(req.url).slice(0, 200) }));
  srv.on('clientError', (err, sock) => { try { sock.destroy(); } catch {} });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', () => { srv.off('error', reject); resolve(); }); });
  srv.unref();
  const port = srv.address().port;
  instance = { server: `http://127.0.0.1:${port}`, port, onAnonRefuse, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); instance = null; }) };
  return instance;
}

/** Registers one context's rules; returns its credentials. decideHttp(method, url) and allowConnect(host, port) return
 *  { ok, reason }. onRefuse(record) / onPass(record) are called per refused / forwarded request. */
export function registerProxyContext({ label, decideHttp, allowConnect, onRefuse, onPass }) {
  if (!instance) throw new Error('guard proxy is not running');
  const username = 'ctx-' + crypto.randomBytes(9).toString('hex');
  const password = crypto.randomBytes(18).toString('hex');
  contexts.set(username, { password: Buffer.from(password), label, decideHttp, allowConnect, onRefuse, onPass });
  return { username, password, unregister: () => contexts.delete(username) };
}
