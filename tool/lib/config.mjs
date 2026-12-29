import fs from 'node:fs';
import path from 'node:path';
import { DATE_PIN_MS } from './settle.mjs';
import { slugOf } from './slug.mjs';

export const CONFIG_CANDIDATES = ['rdea.config.json', 'verification/capture-config.json'];
export const DEFAULT_OVERLAY = 'verification/rdea-overlay.json';
export const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export class ConfigError extends Error {
  constructor(problems, file) {
    super(`설정 오류 (${file || '설정 파일 없음'}):\n` + problems.map((m) => '  - ' + m).join('\n'));
    this.name = 'ConfigError'; this.problems = problems; this.file = file;
  }
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function deepMerge(a, b) {
  if (!isObj(a) || !isObj(b)) return b === undefined ? a : b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? deepMerge(a[k], v) : v;
  return out;
}

export function findConfig(root) {
  for (const c of CONFIG_CANDIDATES) { const p = path.join(root, c); if (fs.existsSync(p)) return p; }
  return null;
}

/** `routes` may be a path string (069: "source/route-scope.json (from ...)": first token is the path), an array (hand-written),
 *  or absent / "auto" = the route scope that build-route-graph.mjs writes (source/route-scope.json). */
export const AUTO_ROUTE_SCOPE = 'source/route-scope.json';
export const routesAuto = (cfg) => cfg.routes == null || cfg.routes === 'auto';
export function routesFileOf(cfg) {
  if (routesAuto(cfg)) return AUTO_ROUTE_SCOPE;
  return typeof cfg.routes === 'string' ? cfg.routes.trim().split(/\s+/)[0] : null;
}

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;

export function validateConfig(cfg, { ROOT, file, allowDef, allowSource }) {
  const P = [];
  if (!isObj(cfg)) return ['설정 파일의 최상위가 JSON 객체가 아닙니다.'];
  if (typeof cfg.target !== 'string' || !cfg.target.trim()) P.push('"target" 키가 없습니다 (대상 식별자 문자열, 예: "070-example").');
  let refHost = null;
  if (typeof cfg.reference_url !== 'string' || !cfg.reference_url) P.push('"reference_url" 키가 없습니다 (원본 사이트 URL, 예: "https://example.com/").');
  else {
    try { const u = new URL(cfg.reference_url); if (!/^https?:$/.test(u.protocol)) P.push(`"reference_url"은 http(s) URL이어야 합니다: ${cfg.reference_url}`); refHost = u.hostname; }
    catch { P.push(`"reference_url"이 올바른 URL이 아닙니다: ${cfg.reference_url}`); }
  }
  if (cfg.entry_url != null) {
    try { const u = new URL(cfg.entry_url); if (refHost && u.hostname !== refHost) P.push(`"entry_url"의 호스트(${u.hostname})가 reference_url 호스트(${refHost})와 다릅니다.`); }
    catch { P.push(`"entry_url"이 올바른 URL이 아닙니다: ${cfg.entry_url}`); }
  }
  // local
  if (cfg.local_url == null && cfg.local_port == null) P.push('"local_url" 또는 "local_port" 중 하나가 필요합니다 (로컬 클론 주소, 예: "http://localhost:4070/").');
  if (cfg.local_url != null) {
    try { const u = new URL(cfg.local_url); if (!LOCAL_HOSTS.has(u.hostname)) P.push(`"local_url"은 localhost 주소여야 합니다: ${cfg.local_url}`); }
    catch { P.push(`"local_url"이 올바른 URL이 아닙니다: ${cfg.local_url}`); }
  }
  if (cfg.local_port != null && !(Number.isInteger(cfg.local_port) && cfg.local_port > 0 && cfg.local_port < 65536)) P.push(`"local_port"는 1~65535 정수여야 합니다: ${cfg.local_port}`);
  // routes
  if (routesAuto(cfg)) { /* auto: build-route-graph writes source/route-scope.json during `rdea capture`; checked when read */ }
  else if (typeof cfg.routes === 'string') {
    const f = routesFileOf(cfg);
    if (!fs.existsSync(path.join(ROOT, f))) P.push(`"routes"가 가리키는 라우트 파일이 없습니다: ${f} (대상 폴더 기준 상대경로)`);
    else { try { const s = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); if (!Array.isArray(s.in_scope)) P.push(`라우트 파일 ${f}에 "in_scope" 배열이 없습니다.`); } catch (e) { P.push(`라우트 파일 ${f}을(를) JSON으로 읽을 수 없습니다: ${String(e.message).slice(0, 120)}`); } }
  } else if (Array.isArray(cfg.routes)) {
    if (!cfg.routes.length) P.push('"routes" 배열이 비어 있습니다.');
    cfg.routes.forEach((r, i) => { const p = typeof r === 'string' ? r : r && r.path; if (typeof p !== 'string' || !p.startsWith('/')) P.push(`"routes"[${i}]의 경로는 "/"로 시작하는 문자열이어야 합니다: ${JSON.stringify(r)}`); });
  } else P.push('"routes"는 배열 또는 라우트 파일 경로 문자열이어야 합니다.');
  // breakpoints / viewports
  const bps = Array.isArray(cfg.breakpoints) && cfg.breakpoints.length ? cfg.breakpoints : Array.isArray(cfg.viewports) ? cfg.viewports : null;
  if (!bps || !bps.length) P.push('"breakpoints"(또는 "viewports") 배열이 없습니다 (예: [{"name":"mobile","width":390,"height":844},{"name":"desktop","width":1440,"height":900}]).');
  else {
    const names = new Set();
    bps.forEach((b, i) => {
      if (!b || typeof b.name !== 'string') P.push(`breakpoints[${i}]에 "name"이 없습니다.`);
      else if (names.has(b.name)) P.push(`breakpoints 이름 중복: ${b.name}`); else names.add(b.name);
      if (!(b && Number.isInteger(b.width) && b.width > 0 && Number.isInteger(b.height) && b.height > 0)) P.push(`breakpoints[${i}] (${b && b.name})의 width/height는 양의 정수여야 합니다.`);
    });
  }
  // settle contract
  if (!isObj(cfg.settle_contract)) P.push('"settle_contract" 객체가 없습니다 (settle 계약: date_pin, route_pins 등).');
  else {
    const dp = cfg.settle_contract.date_pin;
    if (dp && dp.instant != null) {
      const t = Date.parse(String(dp.instant).trim().split(/\s+/)[0]);
      if (!Number.isFinite(t)) P.push(`settle_contract.date_pin.instant를 날짜로 읽을 수 없습니다: ${dp.instant}`);
      else if (t !== DATE_PIN_MS) P.push(`settle_contract.date_pin.instant(${dp.instant})가 settle.mjs의 고정 날짜(${new Date(DATE_PIN_MS).toISOString()})와 다릅니다. M1의 settle은 날짜를 설정으로 바꿀 수 없습니다.`);
    }
    if (cfg.settle_contract.route_pins != null && !isObj(cfg.settle_contract.route_pins)) P.push('settle_contract.route_pins는 객체여야 합니다 ({ "<경로>": { variantPins, moverExclude } }).');
  }
  // context options: the guard forces serviceWorkers:block; a config that asks for anything else is refused, not silently overridden
  const co = cfg.context_options || {};
  if (co.serviceWorkers != null && co.serviceWorkers !== 'block') P.push(`context_options.serviceWorkers는 "block"만 허용됩니다 (네트워크 가드 우회 경로): ${co.serviceWorkers}`);
  for (const b of bps || []) if (b && b.context_options && b.context_options.serviceWorkers != null && b.context_options.serviceWorkers !== 'block') P.push(`breakpoints.${b.name}.context_options.serviceWorkers는 "block"만 허용됩니다.`);
  // rdea P12: the guard sets every live context's proxy (its redirect-hop proxy); a config proxy is refused, not overridden
  if (isObj(co) && 'proxy' in co) P.push('context_options.proxy는 설정할 수 없습니다 (라이브 컨텍스트의 프록시는 가드가 정합니다: 리다이렉트 경유 요청 검사).');
  for (const b of bps || []) if (b && isObj(b.context_options) && 'proxy' in b.context_options) P.push(`breakpoints.${b.name}.context_options.proxy는 설정할 수 없습니다 (가드가 정함).`);
  const ng = cfg.network_guard || {};
  // rdea M3.2: guard modes are not configurable. The only other mode (gallery: any host, GET/HEAD) lives in gallery-guard.mjs and
  // is reachable only from `rdea gallery --refresh`; a `mode` key here is refused so no target config can ask for it.
  if (isObj(cfg.network_guard) && 'mode' in cfg.network_guard) P.push(`network_guard.mode는 설정할 수 없습니다 (값: ${JSON.stringify(cfg.network_guard.mode)}). 캡처/채점의 가드는 항상 허용 호스트 목록 방식이며, gallery 모드는 rdea gallery --refresh 전용입니다.`);
  if (ng.launch_args != null) {
    const need = ['--disable-features=Reporting,NetworkErrorLogging'];
    if (!Array.isArray(ng.launch_args) || need.some((a) => !ng.launch_args.includes(a))) P.push('network_guard.launch_args에 "--disable-features=Reporting,NetworkErrorLogging"이 빠졌습니다 (NEL 보고는 가드가 가로챌 수 없음). launch_args는 참고용이며 실제 값은 guard.mjs에 고정되어 있습니다.');
  }
  // allow hosts
  if (!allowDef) P.push(`허용 호스트 목록이 없습니다: 설정의 "network_guard.allow_hosts" 배열 또는 verification/allow-hosts.json(.hosts)이 필요합니다.`);
  else if (!Array.isArray(allowDef) || !allowDef.length) P.push(`허용 호스트 목록(${allowSource})이 비어 있습니다.`);
  else {
    const seen = new Set();
    allowDef.forEach((h, i) => {
      const host = h && h.host;
      if (typeof host !== 'string' || !host) { P.push(`허용 호스트[${i}]에 "host"가 없습니다 (${allowSource}).`); return; }
      if (/[*/:]/.test(host) || !(HOST_RE.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host))) P.push(`허용 호스트 "${host}"는 정확한 호스트 이름이어야 합니다 (와일드카드·스킴·포트·경로 금지).`);
      if (seen.has(host)) P.push(`허용 호스트 중복: ${host}`); seen.add(host);
      for (const k of ['path_prefixes', 'path_exact', 'deny_path_prefixes']) if (h[k] != null && !(Array.isArray(h[k]) && h[k].every((p) => typeof p === 'string' && p.startsWith('/')))) P.push(`허용 호스트 "${host}"의 ${k}는 "/"로 시작하는 문자열 배열이어야 합니다.`);
      if (h.strip_request_headers != null && !(Array.isArray(h.strip_request_headers) && h.strip_request_headers.every((x) => typeof x === 'string'))) P.push(`허용 호스트 "${host}"의 strip_request_headers는 문자열 배열이어야 합니다.`);
    });
    if (refHost && !seen.has(refHost)) P.push(`reference_url의 호스트(${refHost})가 허용 호스트 목록(${allowSource})에 없습니다.`);
  }
  if (ng.selftest_extra_urls != null && !(Array.isArray(ng.selftest_extra_urls) && ng.selftest_extra_urls.every((e) => e && typeof e.name === 'string' && typeof e.url === 'string'))) P.push('network_guard.selftest_extra_urls는 [{ "name": "...", "url": "https://...", "init"?: {...} }] 형태여야 합니다.');
  if (ng.connectivity_probe_url != null) { try { new URL(ng.connectivity_probe_url); } catch { P.push(`network_guard.connectivity_probe_url이 올바른 URL이 아닙니다: ${ng.connectivity_probe_url}`); } }
  // controls
  const ctl = cfg.controls;
  if (ctl != null) {
    if (!isObj(ctl)) P.push('"controls"는 객체여야 합니다.');
    else {
      for (const k of ['apply_text_re', 'apply_class_re']) if (ctl[k] != null) { try { new RegExp(ctl[k], 'i'); } catch (e) { P.push(`controls.${k} 정규식 오류: ${e.message}`); } }
      if (ctl.record_only_hosts != null) {
        if (!Array.isArray(ctl.record_only_hosts)) P.push('controls.record_only_hosts는 [{ "host_re": "...", "role": "..." }] 배열이어야 합니다.');
        else ctl.record_only_hosts.forEach((r, i) => { try { new RegExp(r.host_re); } catch (e) { P.push(`controls.record_only_hosts[${i}].host_re 정규식 오류: ${e && e.message}`); } if (typeof (r && r.role) !== 'string') P.push(`controls.record_only_hosts[${i}].role 문자열이 없습니다.`); });
      }
    }
  }
  if (cfg.route_graph != null) P.push(...validateRouteGraph(cfg.route_graph));
  if (cfg.live != null) P.push(...validateLive(cfg.live, refHost));
  const ds = cfg.discovery && cfg.discovery.sampled_posts;
  if (ds != null && !(isObj(ds) && typeof ds.prefix === 'string' && /^\/[^?#]*[^/]$/.test(ds.prefix))) P.push('discovery.sampled_posts는 { "prefix": "/blog" } 형태여야 합니다 (끝에 "/" 없음).');
  return P;
}

// ---- live (rdea P11, approved 2026-12-12): per-target analytics vendors for `rdea live-run` (W1) --------------------
// A blocked non-GET to a listed vendor is recorded, not a stop. No vendor is named in tool code; each entry carries the
// abort record that justified it (evidence) and who approved it (approved).
export const vendorMatches = (v, host) => (v.host != null ? host === v.host : host === v.domain || (typeof host === 'string' && host.endsWith('.' + v.domain)));
function validateLive(live, refHost) {
  const P = [];
  if (!isObj(live)) return ['"live"는 객체여야 합니다 ({ "analytics_vendors": [...] }).'];
  const av = live.analytics_vendors;
  if (av == null) return P;
  if (!Array.isArray(av)) return ['live.analytics_vendors는 배열이어야 합니다.'];
  av.forEach((v, i) => {
    const w = `live.analytics_vendors[${i}]`;
    if (!isObj(v)) { P.push(`${w}는 객체여야 합니다.`); return; }
    const hasH = v.host != null, hasD = v.domain != null;
    if (hasH === hasD) P.push(`${w}에는 "host" 또는 "domain" 중 정확히 하나가 필요합니다.`);
    for (const k of ['host', 'domain']) if (v[k] != null && !(typeof v[k] === 'string' && HOST_RE.test(v[k]))) P.push(`${w}.${k}는 정확한 호스트/도메인 이름이어야 합니다 (와일드카드·스킴·포트·경로 금지): ${JSON.stringify(v[k])}`);
    if (hasD && typeof v.domain === 'string' && !v.domain.includes('.')) P.push(`${w}.domain에 점(.)이 없습니다 (최상위 도메인 전체를 승인할 수 없음): ${v.domain}`);
    if (!(typeof v.evidence === 'string' && v.evidence.trim())) P.push(`${w}에 "evidence"(근거가 된 차단 기록)가 없습니다.`);
    if (!(typeof v.approved === 'string' && v.approved.trim())) P.push(`${w}에 "approved"(누가 언제 승인했는지)가 없습니다.`);
    if (v.methods != null) {
      if (!(Array.isArray(v.methods) && v.methods.length && v.methods.every((m) => typeof m === 'string' && /^[A-Z]+$/.test(m)))) P.push(`${w}.methods는 대문자 메서드 이름 배열이어야 합니다 (예: ["POST"]).`);
      else if (v.methods.some((m) => m === 'GET' || m === 'HEAD')) P.push(`${w}.methods에 GET/HEAD를 넣을 수 없습니다 (차단된 GET은 이 목록의 대상이 아님).`);
    }
    if (refHost && (hasH || hasD) && vendorMatches(v, refHost)) P.push(`${w}가 원본 호스트(${refHost})와 일치합니다: 원본으로 가는 non-GET은 항상 실행을 멈춥니다.`);
  });
  return P;
}

/** Load + validate. Throws ConfigError with every problem. */
export function loadConfig(targetDir, { overlay = null } = {}) {
  const ROOT = path.resolve(targetDir);
  if (!fs.existsSync(ROOT) || !fs.statSync(ROOT).isDirectory()) throw new ConfigError([`대상 폴더가 없습니다: ${ROOT}`], null);
  const file = findConfig(ROOT);
  if (!file) throw new ConfigError([`대상 폴더에 설정 파일이 없습니다. 찾은 위치: ${CONFIG_CANDIDATES.map((c) => path.join(ROOT, c)).join(', ')}. 새 대상은 \`rdea init <url>\`로 만드세요.`], null);
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new ConfigError([`JSON 구문 오류: ${String(e.message).slice(0, 200)}`], file); }
  let overlayFile = null;
  // default overlay: <target>/verification/rdea-overlay.json when it exists (approved 2026-12-09: frozen targets keep their
  // rdea-only values in this one new file instead of in edited originals)
  if (!overlay && fs.existsSync(path.join(ROOT, DEFAULT_OVERLAY))) overlay = path.join(ROOT, DEFAULT_OVERLAY);
  if (overlay) {
    overlayFile = path.resolve(overlay);
    let ov; try { ov = JSON.parse(fs.readFileSync(overlayFile, 'utf8')); } catch (e) { throw new ConfigError([`오버레이 파일을 읽을 수 없습니다: ${String(e.message).slice(0, 200)}`], overlayFile); }
    cfg = deepMerge(cfg, ov);
  }
  let allowDef = null, allowSource = null;
  if (cfg.network_guard && Array.isArray(cfg.network_guard.allow_hosts)) { allowDef = cfg.network_guard.allow_hosts; allowSource = path.relative(ROOT, file) + '#network_guard.allow_hosts'; }
  else {
    const af = path.join(ROOT, 'verification', 'allow-hosts.json');
    if (fs.existsSync(af)) {
      try { allowDef = JSON.parse(fs.readFileSync(af, 'utf8')).hosts; allowSource = 'verification/allow-hosts.json'; }
      catch (e) { throw new ConfigError([`verification/allow-hosts.json JSON 구문 오류: ${String(e.message).slice(0, 200)}`], af); }
    }
  }
  const problems = validateConfig(cfg, { ROOT, file, allowDef, allowSource });
  if (problems.length) { const rel = path.relative(process.cwd(), file); throw new ConfigError(problems, rel && !rel.startsWith('..') ? rel : file); }
  if (!(Array.isArray(cfg.breakpoints) && cfg.breakpoints.length)) cfg.breakpoints = cfg.viewports;
  const localPort = cfg.local_port != null ? cfg.local_port : +new URL(cfg.local_url).port || 80;
  return { ROOT, file, overlayFile, cfg, allowDef, allowSource, ORIGIN: new URL(cfg.reference_url).origin, LOCAL_PORT: localPort };
}

export function loadRoutes(T) {
  const f = routesFileOf(T.cfg);
  let routes;
  if (f && !fs.existsSync(path.join(T.ROOT, f))) throw new ConfigError([`라우트 파일이 없습니다: ${f}. "routes"가 없거나 "auto"이면 \`rdea capture\`(discover-routes -> build-route-graph)가 이 파일을 만듭니다.`], T.file);
  if (f) { const scope = JSON.parse(fs.readFileSync(path.join(T.ROOT, f), 'utf8')); routes = [...scope.in_scope, ...(scope.documents_not_routes || [])]; }
  else routes = T.cfg.routes.map((r) => { const o = typeof r === 'string' ? { path: r } : { ...r }; return { slug: slugOf(o.path), tier: 'full', kind: 'page', family: null, ...o }; });
  if (new Set(routes.map((r) => r.slug)).size !== routes.length) throw new Error('라우트 slug가 중복됩니다 (' + (f || 'config routes') + ')');
  return routes;
}

export const DEFAULT_APPLY_TEXT_RE = '지원|신청|apply|접수|문의|상담|로그인|login|카카오|구독|알림|제출|submit|다운로드';
export function resolveControls(cfg) {
  const c = cfg.controls || {};
  return {
    apply_text_re: c.apply_text_re || DEFAULT_APPLY_TEXT_RE,
    apply_class_re: c.apply_class_re || 'apply',
    record_only_hosts: (c.record_only_hosts || [{ host_re: 'channel\\.io$', role: 'chat/CRM (RECORD-ONLY)' }]).map((r) => [r.host_re, r.role]),
  };
}

function validateRouteGraph(rg) {
  const P = [];
  if (!isObj(rg)) return ['"route_graph"는 객체여야 합니다.'];
  const reOk = (v, where) => { try { new RegExp(v); } catch (e) { P.push(`route_graph.${where} 정규식 오류: ${e.message}`); } };
  const condOk = (c, where) => { if (!isObj(c)) { P.push(`route_graph.${where}는 조건 객체여야 합니다 ({field|path_re|matched_path_re|matched_path|catch_all}).`); return; } for (const k of ['path_re', 'matched_path_re']) if (c[k] != null) reOk(c[k], `${where}.${k}`); };
  for (const k of ['form_path_re', 'auth_path_re']) if (rg[k] != null) reOk(rg[k], k);
  if (rg.apps != null) { if (!Array.isArray(rg.apps)) P.push('route_graph.apps는 배열이어야 합니다.'); else rg.apps.forEach((a, i) => { if (typeof (a && a.app) !== 'string') P.push(`route_graph.apps[${i}].app 문자열이 없습니다.`); (a && a.any || []).forEach((c, j) => condOk(c, `apps[${i}].any[${j}]`)); }); }
  if (rg.app_rules != null && isObj(rg.app_rules)) for (const [app, ar] of Object.entries(rg.app_rules)) (ar.families || []).forEach((f, i) => { condOk(f.match, `app_rules.${app}.families[${i}].match`); if (!f.family && !f.class) P.push(`route_graph.app_rules.${app}.families[${i}]에 family 또는 class가 필요합니다.`); if (f.representative && !['all', 'bytes_extremes', 'largest', 'template_clusters', 'body_renderer_extremes'].includes(f.representative)) P.push(`route_graph.app_rules.${app}.families[${i}].representative 값이 올바르지 않습니다: ${f.representative}`); });
  if (rg.documents != null) { if (!Array.isArray(rg.documents)) P.push('route_graph.documents는 배열이어야 합니다.'); else rg.documents.forEach((d, i) => { if (!(d && typeof d.path === 'string' && d.path.startsWith('/') && typeof d.slug === 'string')) P.push(`route_graph.documents[${i}]에 path("/"로 시작)와 slug가 필요합니다.`); }); }
  for (const [q] of rg.external_roles || []) reOk(q, 'external_roles');
  return P;
}
export function resolveRouteGraph(cfg) {
  const rg = cfg.route_graph || {};
  const bpNames = (cfg.breakpoints || []).map((b) => b.name);
  const defBps = ['mobile', 'desktop'].every((n) => bpNames.includes(n)) ? ['mobile', 'desktop'] : bpNames;
  const default_app = rg.default_app || 'site';
  const apps = rg.apps || [];
  const app_names = rg.app_names || [...new Set([...apps.map((a) => a.app), default_app])];
  return {
    apps, default_app, app_names,
    app_rules: rg.app_rules || {},
    form_path_re: rg.form_path_re || null,
    auth_path_re: rg.auth_path_re || null,
    soft_404: rg.soft_404 || [],
    soft_404_bps: rg.soft_404_bps || defBps,
    full_classes: rg.full_classes || ['distinct-design'],
    full_if_discoverable_apps: rg.full_if_discoverable_apps || '*',
    documents: rg.documents || [{ path: '/__rdea-nonexistent-404-probe', slug: '_404', app: default_app, kind: '404-document', expect_status: 404, family: null, tier: 'cheap', bps: defBps, note: 'unknown path: the site 404 document (expected status NOT measured; set route_graph.documents after measuring)' }],
    external_roles: rg.external_roles || [['channel\\.io', 'chat/CRM (RECORD-ONLY)'], ['youtube\\.com|youtu\\.be', 'video (external)'], ['instagram|facebook|kakao|naver|linkedin|twitter|x\\.com|threads', 'social']],
    templates_file: rg.templates_file === undefined ? 'source/public-artifacts/blog-templates.json' : rg.templates_file,
    closure_note: rg.closure_note || null,
    representatives_order: rg.representatives_order || null,
  };
}
