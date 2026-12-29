import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { liveFetch, sleep, assertNetworkUp } from './net.mjs';
import { ROOT, ORIGIN, ALLOW_HOSTS, pathAllowed, isNetworkError } from './guard.mjs';
const JSR_P = path.join(ROOT, 'source/public-artifacts/discovery/js-routes.json');
const JSR = fs.existsSync(JSR_P) ? JSON.parse(fs.readFileSync(JSR_P, 'utf8')) : { fetched: {} };
const SCANNED = { ...JSR.fetched };
try { const BC = JSON.parse(fs.readFileSync(path.join(ROOT, 'source/site-level/blog-stylesheets.json'), 'utf8')).stylesheets; for (const [u, r] of Object.entries(BC)) if (r.local) SCANNED[u] = { local: r.local, status: r.status, content_type: 'text/css', sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, r.local))).digest('hex') }; } catch {}
const capturedSha = {};   // url -> Set(body sha seen in this capture run)
const restSaved = {};     // url -> saved payload path

const PA = path.join(ROOT, 'source/public-artifacts');
const HD = path.join(PA, 'hydrated-dom');
const STAGE = path.join(ROOT, 'source/assets');
const CACHE = path.join(ROOT, 'verification/.immutable-cache');
const run = JSON.parse(fs.readFileSync(path.join(HD, 'capture-run.json'), 'utf8'));
const urls = {};
const add = (u, kind, source, bp, slug) => {
  if (!u || !/^https?:/.test(u)) return;
  u = u.split('#')[0];
  const r = (urls[u] ||= { kinds: [], sources: [], breakpoints: [], routes: [] });
  if (kind && !r.kinds.includes(kind)) r.kinds.push(kind);
  if (!r.sources.includes(source)) r.sources.push(source);
  if (bp && !r.breakpoints.includes(bp)) r.breakpoints.push(bp);
  if (slug && !r.routes.includes(slug) && r.routes.length < 400) r.routes.push(slug);
};
let jobsRead = 0; const foreign = [];
for (const bp of fs.readdirSync(HD).filter((d) => fs.statSync(path.join(HD, d)).isDirectory())) {
  for (const slug of fs.readdirSync(path.join(HD, bp))) {
    const d = path.join(HD, bp, slug);
    if (!fs.existsSync(path.join(d, 'job-meta.json'))) continue;
    const jm = JSON.parse(fs.readFileSync(path.join(d, 'job-meta.json'), 'utf8'));
    if (jm.capture_run_id !== run.capture_run_id) { foreign.push(`${bp}/${slug}`); continue; }
    jobsRead++;
    try { for (const x of JSON.parse(fs.readFileSync(path.join(d, 'assets.json'), 'utf8')).typed) add(x.url, x.kind, 'dom-css', bp, slug); } catch {}
    try { for (const f of JSON.parse(fs.readFileSync(path.join(d, 'fonts.json'), 'utf8')).font_face_rules) for (const m of (f.src || '').matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(new URL(m[1], f.sheet && f.sheet !== 'inline' ? f.sheet : ORIGIN + '/').href, 'font', 'font-face', bp, slug); } catch {}
    try { for (const r of JSON.parse(fs.readFileSync(path.join(d, 'network.json'), 'utf8')).responses) { add(r.url, r.type, 'network', bp, slug); if (r.body_sha256) (capturedSha[r.url.split('#')[0]] ||= new Set()).add(r.body_sha256); if (r.saved) restSaved[r.url.split('#')[0]] = { saved: r.saved, sha256: r.body_sha256, bytes: r.body_bytes }; } } catch {}
  }
}
if (foreign.length) { console.error(`R8-5 REFUSAL: ${foreign.length} job dirs belong to another capture run: ${foreign.slice(0, 5).join(', ')}`); process.exit(2); }
try { const sl = JSON.parse(fs.readFileSync(path.join(ROOT, 'source/site-level/site-level-documents.json'), 'utf8')); for (const [p, rec] of Object.entries(sl.documents)) if (rec.status === 200 && /image|manifest/.test(rec.content_type || '')) add(ORIGIN + p, 'site-level', 'site-level', null, null); } catch {}
console.log(`jobs=${jobsRead} run=${run.capture_run_id} union urls=${Object.keys(urls).length}`);

const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';
const CT_EXT = { 'image/webp': '.webp', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/avif': '.avif', 'image/svg+xml': '.svg', 'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'text/css': '.css', 'font/woff2': '.woff2', 'font/woff': '.woff', 'application/javascript': '.js', 'text/javascript': '.js', 'application/json': '.json', 'application/manifest+json': '.webmanifest', 'video/mp4': '.mp4', 'text/markdown': '.md' };
const isImageLike = (u, kinds) => /\.(png|jpe?g|webp|gif|avif|ico)(\?|$)/i.test(u) || /\/_next\/image\?/.test(u) || kinds.some((k) => /^(img|img-current|img-srcset|image|poster|link:icon|link:apple-touch-icon|link:preload|meta-image)$/.test(k));
const localPathFor = (u, ctExt) => {
  const U = new URL(u);
  let p = decodeURIComponent(U.pathname);
  if (p.endsWith('/')) p += 'index';
  let ext = path.extname(p);
  if (U.search) p = p + '__q' + crypto.createHash('sha1').update(U.search).digest('hex').slice(0, 8) + (ctExt || ext || '');
  else if (!ext && ctExt) p += ctExt;
  return path.join(STAGE, U.hostname, p.replace(/\.\.+/g, '.'));
};
const cacheKey = (u) => Buffer.from(u).toString('base64url').slice(-180);

const manifest = {}; let ok = 0, fail = 0, docs = 0, fromCache = 0;
async function one(u, m) {
  const host = new URL(u).hostname;
  const typesNet = m.kinds;
  if (typesNet.includes('document')) {
    docs++;
    return { document: true, reason: 'HTML document — served bytes stored by discover-routes.mjs under source/site-level/served-html (not re-fetched here)' };
  }
  if (/^\/admin/i.test(new URL(u).pathname)) { fail++; return { failure: true, reason: 'same-origin /admin* resource: out of scope (robots Disallow + instruction) — never requested; the reference renders WITHOUT it in every capture (guard abort)' }; }
  if (!ALLOW_HOSTS.includes(host)) { fail++; return { failure: true, reason: `host ${host} not on the guard allowlist (verification/allow-hosts.json) — not fetched by policy (analytics/ads/tracking or external)` }; }
  if (restSaved[u]) { ok++; return { local: restSaved[u].saved, bytes: restSaved[u].bytes, sha256: restSaved[u].sha256, content_type: 'application/json', from: 'captured_payload (body of the capture-run response, saved by extract-dom.mjs; not re-fetched: needs the page\'s own request headers)' }; }
  if (/supabase\.co$/.test(host) && !pathAllowed(host, new URL(u).pathname)) { fail++; return { failure: true, reason: 'Supabase path outside the allowed read scope (auth/functions/realtime) — not fetched' }; }
  if (/supabase\.co$/.test(host) && /\/rest\/v1\//.test(u)) { fail++; return { failure: true, reason: 'Supabase REST response whose body was not saved in the capture run (non-200 or > 8 MB) — see network.json' }; }
  const sc = SCANNED[u];
  if (sc && sc.local && fs.existsSync(path.join(ROOT, sc.local)) && capturedSha[u] && capturedSha[u].has(sc.sha256) && capturedSha[u].size === 1) {
    const buf = fs.readFileSync(path.join(ROOT, sc.local)); const out = localPathFor(u, ''); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf); ok++; fromCache++;
    const rec = { local: path.relative(ROOT, out), bytes: buf.length, sha256: sc.sha256, content_type: sc.content_type, from: 'scan-js-routes fetch (sha256 == the body sha recorded by every capture-run load of this URL)' };
    if (/\.m?js(\?|$)/.test(u) || typesNet.includes('script')) { rec.tier1_source = true; rec.redistribution = 'forbidden (§3a boundary — study only, never shipped)'; }
    return rec;
  }
  const shaConflict = sc && capturedSha[u] && (!capturedSha[u].has(sc.sha256) || capturedSha[u].size > 1) ? { scan_sha: sc.sha256, capture_shas: [...capturedSha[u]] } : null;
  const tier1 = /\.(m?js)(\?|$)/.test(u) || typesNet.includes('script');
  const ck = path.join(CACHE, cacheKey(u));
  let buf = null, ct = null, reads = [], settled = true, src = 'network';
  if (fs.existsSync(ck + '.body') && fs.existsSync(ck + '.json')) { buf = fs.readFileSync(ck + '.body'); ct = (JSON.parse(fs.readFileSync(ck + '.json', 'utf8')).headers['content-type'] || ''); src = 'immutable-cache (same bytes as first network read)'; fromCache++; }
  else {
    const accept = isImageLike(u, typesNet) ? IMAGE_ACCEPT : null;
    settled = !accept;
    for (let attempt = 0; attempt < (accept ? 4 : 1); attempt++) {
      let r;
      try { r = await liveFetch(u, { label: 'download-assets', headers: { referer: ORIGIN + '/', ...(accept ? { accept } : {}) } }); }
      catch (e) { if (e.refused) { fail++; return { failure: true, reason: 'refused by node guard: ' + e.message }; } throw e; /* network error: NEVER recorded as a documented failure — the run aborts */ }
      if (r.status >= 500) throw new Error(`HTTP ${r.status} (server/network-class) for ${u} — aborting rather than recording a failure`);
      if (r.status !== 200) { fail++; return { failure: true, reason: `HTTP ${r.status}` }; }
      const b = Buffer.from(await r.arrayBuffer());
      reads.push(`${(r.headers.get('content-type') || '').split(';')[0]}:${b.length}`);
      ct = r.headers.get('content-type') || '';
      if (!accept || (buf && buf.equals(b))) { buf = b; settled = true; break; }
      buf = b; await sleep(150);
    }
  }
  const ctExt = CT_EXT[(ct || '').split(';')[0].trim()] || '';
  const out = localPathFor(u, ctExt);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  ok++;
  const rec = { local: path.relative(ROOT, out), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), content_type: ct || null, from: src, reads, negotiation_settled: settled, ...(shaConflict ? { SHA_CONFLICT: shaConflict } : {}) };
  if (capturedSha[u] && !capturedSha[u].has(rec.sha256)) rec.differs_from_capture_run = [...capturedSha[u]];
  if (tier1) { rec.tier1_source = true; rec.redistribution = 'forbidden (§3a boundary — study only, never shipped)'; }
  return rec;
}

const entries = Object.entries(urls);
let i = 0;
async function worker() { while (i < entries.length) { const [u, m] = entries[i++]; manifest[u] = { ...(await one(u, m)), kinds: m.kinds, sources: m.sources, breakpoints: m.breakpoints, routes: m.routes.slice(0, 40), route_count: m.routes.length }; if (i % 100 === 0) console.log(`  ${i}/${entries.length} ok=${ok} fail=${fail} docs=${docs} reused=${fromCache}`); await sleep(120); } }
// WIPE-BEFORE-WRITE + INVALIDATE-ON-NETWORK-ERROR: the old manifest and staged bytes are removed
// first; a network error mid-run wipes the partial staging dir, writes an INVALID marker and exits 4.
const MAN = path.join(PA, 'resource-manifest.json'); const INVALID = path.join(PA, 'resource-manifest.INVALID.json');
for (const f of [MAN, INVALID]) fs.rmSync(f, { force: true });
await assertNetworkUp('download-assets');
fs.rmSync(STAGE, { recursive: true, force: true }); fs.mkdirSync(STAGE, { recursive: true });
try { await Promise.all([worker(), worker()]); }
catch (e) { fs.rmSync(STAGE, { recursive: true, force: true }); fs.writeFileSync(INVALID, JSON.stringify({ at: new Date().toISOString(), reason: String(e && e.stack || e).slice(0, 800), network: isNetworkError(e) }, null, 1)); console.error('INVALIDATED download run:', String(e).slice(0, 300)); process.exit(isNetworkError(e) ? 4 : 1); }

// @font-face cascade (exact), from the full-tier fonts.json files
const cascade = {};
for (const bp of fs.readdirSync(HD).filter((d) => fs.statSync(path.join(HD, d)).isDirectory())) for (const slug of fs.readdirSync(path.join(HD, bp))) {
  const f = path.join(HD, bp, slug, 'fonts.json'); if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const r of j.font_face_rules) { const k = `${r.sheet}|${r.family}|${r.weight}|${r.style}|${r.unicode_range}`; if (!cascade[k]) cascade[k] = { ...r, src_urls: [...(r.src || '').matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => { const abs = new URL(m[1], r.sheet && r.sheet !== 'inline' ? r.sheet : ORIGIN + '/').href; return { url: abs, local: manifest[abs] ? manifest[abs].local || null : null }; }), seen_on: [] }; if (cascade[k].seen_on.length < 6) cascade[k].seen_on.push(`${bp}/${slug}`); }
}
const undocumented = Object.entries(manifest).filter(([, m]) => !(m.local && fs.existsSync(path.join(ROOT, m.local))) && !(m.failure && m.reason) && !(m.document && m.reason));
const by = (f) => Object.values(manifest).reduce((a, m) => { for (const k of [].concat(f(m))) a[k] = (a[k] || 0) + 1; return a; }, {});
const out = {
  capture_run_id: run.capture_run_id, produced_at: new Date().toISOString(), producer: 'verification/download-assets.mjs',
  summary: {
    urls: entries.length, downloaded: ok, failed: fail, documents_not_refetched: docs, reused_from_scan_sha_verified: fromCache, undocumented_gaps: undocumented.length,
    tier1_js_modules: Object.values(manifest).filter((m) => m.tier1_source).length,
    bytes_staged: Object.values(manifest).reduce((a, m) => a + (m.bytes || 0), 0),
    by_source_combo: by((m) => m.sources.slice().sort().join('+')),
    network_only: Object.values(manifest).filter((m) => m.sources.length === 1 && m.sources[0] === 'network' && !m.document).length,
    by_host: by((m) => { try { return m.local ? m.local.split('/')[2] : 'n/a'; } catch { return 'n/a'; } }),
    by_content_type: by((m) => (m.content_type || (m.document ? 'document' : 'failed')).split(';')[0]),
    by_breakpoint: by((m) => m.breakpoints.length ? m.breakpoints : ['site-level']),
    negotiation_unsettled: Object.values(manifest).filter((m) => m.negotiation_settled === false).length,
    differs_from_capture_run: Object.entries(manifest).filter(([, m]) => m.differs_from_capture_run).map(([u]) => u),
    captured_payloads: Object.values(manifest).filter((m) => /^captured_payload/.test(m.from || '')).length,
    failures: Object.entries(manifest).filter(([, m]) => m.failure).map(([u, m]) => ({ url: u.slice(0, 200), reason: m.reason, kinds: m.kinds })),
  },
  font_face_cascade: Object.values(cascade),
  resources: manifest,
};
fs.writeFileSync(MAN, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out.summary, failures: out.summary.failures.slice(0, 20) }, null, 1));
if (undocumented.length) { console.error(`R7-1 VIOLATION: ${undocumented.length} undocumented gaps`); process.exit(1); }
