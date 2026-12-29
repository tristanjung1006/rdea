// rdea M4 — attaching to a user's already-running debug Chrome over CDP (capture-authed, and the --cdp mode of
// interaction-crawler / extract-state-space / extract-state-graph). This is NOT a launch: the browser is the user's,
// logged in with the user's session, so launchBrowser()/newGuardedContext() cannot be used. Instead:
//   1. the endpoint must be a loopback debug port (127.0.0.1 / localhost / [::1], explicit port, http, no path/user):
//      anything else is refused before connecting
//   2. only pages this process opens are armed, PAGE-level, so the user's own tabs are never intercepted:
//        - every non-GET/HEAD request is aborted (forms, XHR/fetch POST/PUT/DELETE...)
//        - websockets are closed (a socket message can mutate state)
//        - the keepalive/sendBeacon shim from guard.mjs is installed
//        - service workers are bypassed for the page (Network.setBypassServiceWorker), because requests a service
//          worker answers are invisible to page.route
//        - popups opened by an armed page are closed immediately (they would be unarmed pages)
//        - (M4.1) every request whose hostname is not EXACTLY on the target's allowlist (config network_guard.allow_hosts,
//          else verification/allow-hosts.json — the guard's ALLOW_HOSTS) is aborted, and so is a request outside that
//          host's path scope (guard.mjs pathAllowed); counted in attachStats.aborted_host and printed in the run log.
//          Matching is by HOSTNAME, as in the guard: the port is not part of the match (127.0.0.1:A and 127.0.0.1:B are
//          the same host; 127.0.0.1 and localhost are different hosts). data:/blob: URLs are not network requests and pass.
//   3. the caller must pass --consent (per-use consent: the lane runs as the logged-in user).
import { chromium } from 'playwright';
import { BEACON_SHIM_INIT, ALLOW_HOSTS, pathAllowed } from '../guard.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** "9222" or "http://127.0.0.1:9222" -> "http://127.0.0.1:9222". Throws on anything that is not a loopback debug port. */
export function cdpEndpoint(spec) {
  const s = String(spec || '').trim();
  let u;
  try { u = new URL(/^\d+$/.test(s) ? `http://127.0.0.1:${s}` : s); } catch { throw new Error(`CDP 연결 거부: 주소가 아닙니다 (${s})`); }
  if (u.protocol !== 'http:') throw new Error(`CDP 연결 거부: http 디버그 포트만 됩니다 (${s})`);
  if (!LOOPBACK.has(u.hostname)) throw new Error(`CDP 연결 거부: 127.0.0.1/localhost 디버그 포트만 됩니다 (${u.hostname})`);
  if (!u.port || +u.port < 1024) throw new Error(`CDP 연결 거부: 명시적 포트(1024 이상)가 필요합니다 (${s})`);
  if (u.username || u.password || (u.pathname && u.pathname !== '/') || u.search || u.hash) throw new Error(`CDP 연결 거부: 경로/계정/쿼리가 붙은 주소는 받지 않습니다 (${s})`);
  return u.origin;
}

export function requireConsent(has, what) {
  if (has('consent')) return;
  console.error(`rdea: ${what}는 사용자가 로그인한 Chrome에 붙어서 그 사용자의 세션으로 페이지를 엽니다.
이번 실행에 대한 사용자 동의를 받은 경우에만 --consent 를 붙여 다시 실행하세요. (비-GET 요청, 웹소켓, 비콘은 차단됩니다)`);
  process.exit(2);
}

export async function attach(spec) {
  const endpoint = cdpEndpoint(spec);
  const browser = await chromium.connectOverCDP(endpoint);
  const ctx = browser.contexts()[0];
  if (!ctx) throw new Error('No browser context — is the debug Chrome running and logged in?');
  return { browser, ctx, endpoint };
}

export const attachStats = { aborted: [], aborted_host: [], websockets_closed: [], popups_closed: [] };
/** M4.1: same host rule as the guard — exact hostname on ALLOW_HOSTS, then that host's path scope. */
export function attachHostAllowed(url) {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  let U; try { U = new URL(url); } catch { return false; }
  return ALLOW_HOSTS.includes(U.hostname) && pathAllowed(U.hostname, U.pathname);
}
/** Arm a page this process created (see header). Call before its first navigation. */
export async function armPage(page) {
  try { const s = await page.context().newCDPSession(page); await s.send('Network.enable'); await s.send('Network.setBypassServiceWorker', { bypass: true }); }
  catch (e) { throw new Error('CDP 페이지 무장 실패 (service worker 우회): ' + e.message); }
  await page.addInitScript(BEACON_SHIM_INIT);
  await page.route('**/*', (r) => {
    const m = r.request().method(), url = r.request().url();
    if (m !== 'GET' && m !== 'HEAD') { attachStats.aborted.push({ method: m, url: url.slice(0, 200) }); return r.abort('blockedbyclient'); }
    if (!attachHostAllowed(url)) { attachStats.aborted_host.push({ method: m, url: url.slice(0, 200) }); return r.abort('blockedbyclient'); }
    return r.fallback();
  });
  await page.routeWebSocket('**', (ws) => { attachStats.websockets_closed.push(ws.url().slice(0, 200)); ws.close(); });
  page.__rdeaAttached = true;
  page.on('popup', (p) => { attachStats.popups_closed.push(p.url().slice(0, 200)); p.close().catch(() => {}); });
  return page;
}
export async function newArmedPage(ctx) { return armPage(await ctx.newPage()); }
