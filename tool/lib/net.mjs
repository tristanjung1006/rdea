import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ORIGIN, UA, ALLOW_HOSTS, pathAllowed, refuseIfLeakFlag } from './guard.mjs';
import { getTarget } from './target.mjs';
// rdea 2026-12-14 (approved): default '/' (was '/robots.txt': a site without robots.txt failed every capture with exit 6)
const PREFLIGHT_PATH = (getTarget().cfg.network_guard || {}).preflight_path || '/';
import { noteStatus, assertNotTripped } from './rate-breaker.mjs';

const LEDGER = path.join(ROOT, 'verification', 'live-load-ledger.jsonl');
const ABORTS = path.join(ROOT, 'verification', 'guard-aborts.jsonl');

export async function liveFetch(url, { method = 'GET', label = 'node-fetch', headers = {}, maxHops = 3, allowHosts = ALLOW_HOSTS } = {}) {
  refuseIfLeakFlag(String(url).slice(0, 120)); // rdea P11 G3
  assertNotTripped(String(url).slice(0, 120)); // before any ledger line or network I/O
  let u = url;
  for (let hop = 0; hop <= maxHops; hop++) {
    let host = '';
    try { host = new URL(u).hostname; } catch {}
    let pth = '', qs = ''; try { const U = new URL(u); pth = U.pathname; qs = U.search; } catch {}
    const forbiddenPath = /^\/admin/i.test(pth), trackingQs = /[?&](?:amp;)?(fbclid|gclid|utm_[a-z]+)=/i.test(qs);
    const scoped = pathAllowed(host, pth);
    if (!(method === 'GET' || method === 'HEAD') || !allowHosts.includes(host) || forbiddenPath || trackingQs || !scoped) {
      const reason = !(method === 'GET' || method === 'HEAD') ? 'method' : forbiddenPath ? 'forbidden-path(/admin)' : trackingQs ? 'tracking-param' : !allowHosts.includes(host) ? 'host-not-allowlisted' : 'path-not-in-host-scope';
      fs.appendFileSync(ABORTS, JSON.stringify({ at: new Date().toISOString(), label, host, method, type: 'node-fetch', reason, url: String(u).slice(0, 200) }) + '\n');
      const e = new Error(`liveFetch refused (${reason}): ${u}`); e.refused = true; throw e;
    }
    fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), kind: 'node-fetch', label, method, url: u, hop }) + '\n');
    const r = await fetch(u, { method, redirect: 'manual', headers: { 'user-agent': UA, ...headers } });
    noteStatus(r.status, u, label);
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      u = new URL(r.headers.get('location'), u).href;
      continue;
    }
    r.finalUrl = u;
    return r;
  }
  throw new Error(`liveFetch: too many redirects for ${url}`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Preflight: one tiny guarded GET; throws loudly if the reference is unreachable. Every live script
// calls this before its first load so a dead network fails the run up front instead of mid-way.
export async function assertNetworkUp(label = 'preflight') {
  let r;
  try { r = await liveFetch(ORIGIN + PREFLIGHT_PATH, { label: label + ':preflight' }); }
  catch (e) {
    // rdea M4.3: a missing local file (the request ledger lives in <target>/verification/) is not a network failure
    // rdea 2026-12-14: the guard refused the preflight (e.g. '/' redirects to a host outside allow_hosts). The reference did
    // not answer 200 at the preflight path, so this is the same exit 6 as a non-200 preflight (measured before: exit 1 with a
    // misleading "network down?" message). No request left for the refused hop.
    if (e && e.refused) {
      console.error(`rdea ${label}: 원본 사전 확인 요청(${ORIGIN + PREFLIGHT_PATH})을 가드가 거부했습니다 — ${e.message}. 원본 ${PREFLIGHT_PATH} 가 허용 목록 밖 호스트로 리다이렉트하면, 그 호스트가 같은 사이트인지 확인한 뒤에만 network_guard.allow_hosts 에 추가하세요. 캡처하지 않았습니다. 종료 코드 6.`);
      console.error(`PREFLIGHT FAILED: ${PREFLIGHT_PATH} refused by the guard`);
      process.exit(6);
    }
    if (e && e.code === 'ENOENT') throw new Error(`PREFLIGHT 중단 (네트워크 문제 아님): 로컬 파일/폴더가 없습니다 — ${e.path}. 대상 폴더에 verification/ 폴더가 있어야 합니다 (요청 기록 ${path.relative(ROOT, LEDGER)}). [ENOENT ${e.path}]`);
    throw new Error(`PREFLIGHT FAILED (network down?) — refusing to run: ${e.message}`);
  }
  if (r.status !== 200) { // rdea M4.3 (approved): the reference answered the preflight with an HTTP error -> exit 6, like a measured page
    console.error(`rdea ${label}: 원본 사전 확인 요청(${ORIGIN + PREFLIGHT_PATH})이 HTTP ${r.status} 로 응답했습니다. 원본 주소·서버 루트를 확인하세요 (사전 확인 경로는 설정 network_guard.preflight_path). 캡처하지 않았습니다. 종료 코드 6.`);
    console.error(`PREFLIGHT FAILED: ${PREFLIGHT_PATH} status ${r.status}`);
    process.exit(6);
  }
  await r.arrayBuffer();
}
