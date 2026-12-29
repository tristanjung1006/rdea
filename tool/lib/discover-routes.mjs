import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { liveFetch, sleep } from './net.mjs';
import { ROOT, ORIGIN, pathAllowed } from './guard.mjs';
import { slugOf, normRoute } from './slug.mjs';
import { getTarget } from './target.mjs';
const CFG = getTarget().cfg;
const SP = (CFG.discovery && CFG.discovery.sampled_posts) || null;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PFX = SP ? SP.prefix : null;

const SL = path.join(ROOT, 'source/site-level');
const HTML_DIR = path.join(SL, 'served-html');
const HDR_DIR = path.join(SL, 'served-headers');
const DISC = path.join(ROOT, 'source/public-artifacts/discovery');
const PREV_JS = (() => { try { return JSON.parse(fs.readFileSync(path.join(DISC, 'js-seeds.json'), 'utf8')); } catch { return null; } })();
for (const d of [HTML_DIR, HDR_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.mkdirSync(DISC, { recursive: true }); fs.rmSync(path.join(DISC, 'served-crawl.json'), { force: true });

const ASSET_EXT = /\.(png|jpe?g|webp|avif|gif|svg|ico|mp4|webm|pdf|zip|css|js|mjs|json|xml|txt|woff2?)$/i;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

const SITEMAP_FILES = fs.existsSync(path.join(SL, 'docs')) ? fs.readdirSync(path.join(SL, 'docs')).filter((f) => /^sitemap-.*\.xml$/.test(f)) : [];
const sitemapPaths = SITEMAP_FILES.flatMap((f) => [...fs.readFileSync(path.join(SL, 'docs', f), 'utf8').matchAll(/<loc>\s*([^<]+?)\s*<\/loc\s*>/g)].map((m) => normRoute(m[1].trim().replace(/&amp;/g, '&')).path));
const rssPaths = (() => { try { return [...fs.readFileSync(path.join(SL, 'docs/blog__rss'), 'utf8').matchAll(/<link>([^<]+)<\/link>/g)].map((m) => normRoute(m[1].trim().replace(/&amp;/g, '&')).path); } catch { return []; } })();
const HOST = new URL(ORIGIN).hostname;
const excluded = {}; const templateHrefs = {};
const decodeEnt = (s) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');

const routes = {}; // path -> record
const external = {}; // url -> { host, from:[] , text }
const nonHttp = {};
const assetLinks = {};
const queue = [];
const isBlogPost = (p) => !!PFX && new RegExp('^' + esc(PFX) + '/[^/?]+$').test(p.split('?')[0]) && p !== PFX + '/rss' && !new RegExp('^' + esc(PFX) + '/(category|author)$').test(p);
const REPS = new Set(); const deferredPosts = {};
const enqueue = (p, source, from) => {
  if (isBlogPost(p) && !REPS.has(p) && !routes[p]) { const d = (deferredPosts[p] ||= { path: p, sources: [], inlinks: [] }); if (!d.sources.includes(source)) d.sources.push(source); if (from && !d.inlinks.includes(from) && d.inlinks.length < 50) d.inlinks.push(from); return; }
  if (!routes[p]) { routes[p] = { path: p, slug: slugOf(p), sources: [source], inlinks: from ? [from] : [], status: null }; queue.push(p); }
  else { if (!routes[p].sources.includes(source)) routes[p].sources.push(source); if (from && !routes[p].inlinks.includes(from) && routes[p].inlinks.length < 400) routes[p].inlinks.push(from); }
};
enqueue('/', 'seed', null);
for (const p of sitemapPaths) enqueue(p, 'sitemap', null);
if (CFG.entry_url) enqueue(normRoute(CFG.entry_url).path, 'user-entry', null);
for (const p of rssPaths) { try { if (new URL(ORIGIN + p).hostname === HOST) enqueue(p, 'rss', null); } catch {} }
if (PREV_JS) for (const p of PREV_JS.real_pages || []) enqueue(p, 'js-literal', null);
const droppedTracking = {};

function harvest(html, fromPath) {
  const out = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    const attrs = m[1];
    const hrefM = attrs.match(/\bhref="([^"]*)"/);
    if (!hrefM) continue;
    const href = decodeEnt(hrefM[1]);
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    out.push({ href, text, target: (attrs.match(/\btarget="([^"]*)"/) || [])[1] || null });
  }
  // non-anchor navigation signals in served markup
  const signals = [...html.matchAll(/\b(data-href|data-url|data-redirect|data-link|formaction|action)="([^"]+)"/g)].map((m) => ({ attr: m[1], value: decodeEnt(m[2]) }));
  return { anchors: out, signals };
}

const slugSeen = {};
let fetched = 0;
async function worker() {
  while (queue.length) {
    const p = queue.shift();
    const r0 = routes[p];
    try {
      const res = await liveFetch(ORIGIN + p, { label: 'discover-routes:served' });
      const body = await res.text();
      fetched++;
      r0.status = res.status; r0.final_url = res.finalUrl; r0.redirected = res.finalUrl !== ORIGIN + p;
      r0.content_type = res.headers.get('content-type'); r0.matched_path = res.headers.get('x-matched-path'); r0.inblog = !!res.headers.get('x-inblog-ingress'); r0.bytes = Buffer.byteLength(body); r0.sha256 = sha(body);
      if (slugSeen[r0.slug] && slugSeen[r0.slug] !== p) r0.slug = r0.slug + '__' + sha(p).slice(0, 6);
      slugSeen[r0.slug] = p;
      const isHtml = /text\/html/.test(r0.content_type || '');
      r0.served_file = path.relative(ROOT, path.join(HTML_DIR, r0.slug + (isHtml ? '.html' : '')));
      fs.writeFileSync(path.join(ROOT, r0.served_file), body);
      fs.writeFileSync(path.join(HDR_DIR, r0.slug + '.json'), JSON.stringify({ path: p, status: res.status, final_url: res.finalUrl, headers: Object.fromEntries(res.headers) }, null, 2));
      if (!/text\/html/.test(r0.content_type || '')) { r0.outlinks = []; continue; }
      const { anchors, signals } = harvest(body, p);
      r0.signals = signals;
      const outl = new Set();
      for (const a of anchors) {
        if (/\$\{|'\s*\+|\+\s*'|"\s*\+/.test(a.href)) { (templateHrefs[a.href] ||= { href: a.href, from: [] }).from.push(p); continue; }
        let u, nr; try { nr = normRoute(a.href, ORIGIN + p); u = nr.u; } catch { continue; }
        if (nr.dropped.length) (droppedTracking[a.href] ||= { href: a.href, dropped: nr.dropped, from: [] }).from.push(p);
        if (!/^https?:$/.test(u.protocol)) { (nonHttp[a.href] ||= { href: a.href, text: a.text, from: [] }).from.push(p); continue; }
        if (u.hostname !== HOST) {
          const k = u.href; const e = (external[k] ||= { url: k, host: u.hostname, text: a.text, target: a.target, from: [] });
          if (!e.from.includes(p) && e.from.length < 50) e.from.push(p); e.from_count = (e.from_count || 0) + 1; continue;
        }
        if (ASSET_EXT.test(u.pathname)) { (assetLinks[u.pathname] ||= { from: [] }).from.push(p); continue; }
        const np = nr.path;
        // rdea: was /^\/(admin|lms|mypage)/i; now /admin + the origin's deny_path_prefixes / path scope from the allowlist
        if (/^\/admin/i.test(u.pathname) || !pathAllowed(HOST, u.pathname)) { (excluded[np] ||= { path: np, reason: '/admin or origin deny_path_prefixes (allowlist): out of scope, never requested', from: [] }).from.push(p); continue; }
        if (u.search) r0.query_links = [...new Set([...(r0.query_links || []), np])];
        outl.add(np);
        enqueue(np, 'served-href', p);
      }
      r0.outlinks = [...outl];
    } catch (e) { r0.status = 'error'; r0.error = String(e).slice(0, 200); }
    if (fetched % 25 === 0) console.log(`fetched ${fetched} queue ${queue.length} known ${Object.keys(routes).length}`);
    await sleep(300);
  }
}
const t0 = Date.now();
// polite: 2 concurrent workers sharing one FIFO
await Promise.all([worker(), worker()]);
// PHASE B — deterministic blog representatives (see header)
const repWhy = {};
const pick = (p, why) => { if (!routes[p] && !REPS.has(p)) { REPS.add(p); repWhy[p] = why; } };
// a post linked by >= half of the category pages is shared chrome (featured/popular rail), not the category's own list:
// MEASURED on the first run (2026-11-17): every category page's first two post anchors were the same two posts.
const catPages = !PFX ? [] : Object.values(routes).filter((r) => r.path.startsWith(PFX + '/category/') && r.status === 200).sort((a, b) => a.path.localeCompare(b.path));
const catPosts = Object.fromEntries(catPages.map((r) => [r.path, [...new Set(harvest(fs.readFileSync(path.join(ROOT, r.served_file), 'utf8'), r.path).anchors.map((a) => { try { return normRoute(a.href, ORIGIN + r.path).path; } catch { return null; } }).filter((np) => np && isBlogPost(np)))]]));
const catFreq = {}; for (const l of Object.values(catPosts)) for (const np of l) catFreq[np] = (catFreq[np] || 0) + 1;
const sharedCat = new Set(Object.keys(catFreq).filter((np) => catFreq[np] >= Math.max(2, catPages.length / 2)));
for (const r of catPages) { let n = 0; for (const np of catPosts[r.path]) { if (sharedCat.has(np) || n >= 2) continue; if (!REPS.has(np)) pick(np, 'category ' + r.path); n++; } }
let nb = 0; for (const d of Object.values(deferredPosts).sort((a, b) => a.path.localeCompare(b.path))) if (nb < 3 && d.inlinks.some((f) => !f.startsWith(PFX))) { pick(d.path, 'linked from non-blog page ' + d.inlinks.find((f) => !f.startsWith(PFX))); nb++; }
const SHAPES = { numeric: (p) => new RegExp('^' + esc(PFX || '') + '/\\d+$').test(p), ascii: (p) => new RegExp('^' + esc(PFX || '') + '/[a-z0-9-]+$', 'i').test(p) && !new RegExp('^' + esc(PFX || '') + '/\\d+$').test(p), space20: (p) => /%20/.test(p), copied: (p) => /-copied-/.test(p), hangul: (p) => /%E[A-D]/.test(p) && !/%20|-copied-/.test(p) };
const shapeOf = (p) => Object.keys(SHAPES).find((k) => SHAPES[k](p)) || 'other';
for (const k of Object.keys(SHAPES)) { if ([...REPS].some((p) => shapeOf(p) === k)) continue; const d = Object.keys(deferredPosts).sort().find((p) => shapeOf(p) === k); if (d) pick(d, 'slug shape ' + k); }
const PIN_F = path.join(DISC, 'blog-representatives-pinned.json');
let repsFreshSelection = null;
if (fs.existsSync(PIN_F)) {
  const pin = JSON.parse(fs.readFileSync(PIN_F, 'utf8')).representatives;
  repsFreshSelection = { picked: [...REPS], not_in_pin: [...REPS].filter((p) => !pin[p]), pin_not_picked: Object.keys(pin).filter((p) => !REPS.has(p)) };
  REPS.clear(); for (const k of Object.keys(repWhy)) delete repWhy[k];
  for (const [p, v] of Object.entries(pin)) { if (routes[p]) continue; REPS.add(p); repWhy[p] = 'PINNED 2026-11-17 selection: ' + v.why; }
}
for (const p of REPS) { const d = deferredPosts[p] || { sources: ['blog-representative'], inlinks: [] }; delete deferredPosts[p]; routes[p] = { path: p, slug: slugOf(p), sources: [...d.sources, 'blog-representative'], inlinks: d.inlinks, status: null, blog_representative: repWhy[p], slug_shape: shapeOf(p) }; queue.push(p); }
await Promise.all([worker(), worker()]);
const all = Object.values(routes);
const inSitemap = new Set(sitemapPaths);
const out = {
  produced_at: new Date().toISOString(), producer: 'verification/discover-routes.mjs', method: 'served-HTML BFS fixpoint (FIFO, no cap), seeds = / + every nested sitemap + rss + entry_url + cumulative JS seeds' + (PFX ? `; ${PFX} posts recorded-not-fetched except deterministic representatives` : ''), sitemap_files: SITEMAP_FILES, rss_items: rssPaths.length, tracking_params_stripped: Object.values(droppedTracking).map((x) => ({ ...x, from: [...new Set(x.from)].slice(0, 10) })),
  converged: queue.length === 0, cap: null, seconds: Math.round((Date.now() - t0) / 1000),
  counts: {
    sitemap_urls: sitemapPaths.length, sitemap_unique_paths: inSitemap.size, discovered_total: all.length,
    status_200: all.filter((r) => r.status === 200).length,
    not_in_sitemap: all.filter((r) => !inSitemap.has(r.path)).map((r) => ({ path: r.path, status: r.status, inlinks: r.inlinks.slice(0, 5) })),
    sitemap_not_200: all.filter((r) => inSitemap.has(r.path) && r.status !== 200).map((r) => ({ path: r.path, status: r.status, final_url: r.final_url })),
    redirected: all.filter((r) => r.redirected).map((r) => ({ path: r.path, final_url: r.final_url, status: r.status })),
  },
  routes: all,
  blog_posts_recorded_not_fetched: { count: Object.keys(deferredPosts).length, by_slug_shape: Object.values(deferredPosts).reduce((m, d) => { const k = shapeOf(d.path); m[k] = (m[k] || 0) + 1; return m; }, {}), by_source: Object.values(deferredPosts).reduce((m, d) => { for (const s of d.sources) m[s] = (m[s] || 0) + 1; return m; }, {}), posts: Object.values(deferredPosts).map((d) => ({ path: d.path, sources: d.sources, inlink_count: d.inlinks.length })) },
  blog_category_shared_posts: [...sharedCat],
  blog_representatives_pinned: fs.existsSync(PIN_F), blog_representatives_fresh_selection_record: repsFreshSelection,
  blog_representatives: Object.fromEntries([...REPS].map((p) => [p, { why: repWhy[p], slug_shape: shapeOf(p) }])),
  excluded_admin: Object.values(excluded).map((x) => ({ ...x, from: [...new Set(x.from)].slice(0, 10) })),
  template_hrefs: Object.values(templateHrefs).map((x) => ({ ...x, from: [...new Set(x.from)].slice(0, 10), note: 'JS template fragment inside inline script text; not a URL. Its real targets come from scan-js-routes.mjs' })),
  external_links: Object.values(external),
  non_http_links: Object.values(nonHttp).map((x) => ({ ...x, from: [...new Set(x.from)].slice(0, 10), from_count: x.from.length })),
  asset_links: Object.entries(assetLinks).map(([k, v]) => ({ path: k, from: [...new Set(v.from)].slice(0, 10), from_count: v.from.length })),
};
fs.writeFileSync(path.join(DISC, 'served-crawl.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ converged: out.converged, ...out.counts, not_in_sitemap: out.counts.not_in_sitemap.length, sitemap_not_200: out.counts.sitemap_not_200, redirected: out.counts.redirected.length }, null, 1));
