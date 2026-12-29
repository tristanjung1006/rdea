import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ORIGIN, pathAllowed } from './guard.mjs';
import { getTarget } from './target.mjs';
import { resolveRouteGraph } from './config.mjs';
import { normRoute } from './slug.mjs';

const PA = path.join(ROOT, 'source/public-artifacts');
const HD = path.join(PA, 'hydrated-dom');
const crawl = JSON.parse(fs.readFileSync(path.join(PA, 'discovery/served-crawl.json'), 'utf8'));
// rdea: js-routes.json / js-seeds.json come from scan-js-routes.mjs (not ported). They feed ONLY route-graph.json closure
// evidence (Framer route table, JS probe verdicts, fixpoint history), never route-scope.json; absent = empty.
const readOpt = (f, dflt) => { try { return JSON.parse(fs.readFileSync(path.join(PA, f), 'utf8')); } catch { return dflt; } };
const js = readOpt('discovery/js-routes.json', { findings: {}, probes: [] });
const seeds = readOpt('discovery/js-seeds.json', { history: [] });
const cfg = getTarget().cfg;
const RG = resolveRouteGraph(cfg);
const HOST = new URL(ORIGIN).hostname;
// rdea 2026-12-14 (approved): the ENTRY route (the path of reference_url, and of entry_url when set) is always full tier.
// Before, a home no other page links to (a one-page site) was classified cheap and got no fullpage.png, which only showed up
// at score time. Every other route is tiered exactly as before.
const ENTRY = new Set([cfg.reference_url, cfg.entry_url].filter(Boolean).map((u) => { try { return normRoute(u).path; } catch { return null; } }).filter(Boolean));
const dec = (p) => { try { return decodeURIComponent(p); } catch { return p; } };
const re = (s, f) => new RegExp(s, f);
const condHit = (c, r) => (c.field ? !!r[c.field] : true) && (c.path_re ? re(c.path_re).test(r.path) : true) && (c.matched_path_re ? re(c.matched_path_re).test(r.matched_path || '') : true) && (c.matched_path != null ? r.matched_path === c.matched_path : true);
const appOfR = (r) => { for (const a of RG.apps) if (a.any.some((c) => condHit(c, r))) return a.app; return RG.default_app; };
const BPS = Object.fromEntries(RG.app_names.map((a) => [a, cfg.breakpoints.filter((b) => !b.apps || b.apps.includes(a)).map((b) => b.name)]));
const tpl = RG.templates_file ? (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, RG.templates_file), 'utf8')); } catch { return null; } })() : null;
const bodyRenderer = Object.fromEntries((tpl?.rows || []).map((r) => [r.path, r.body_renderer]));

// Framer route table (js-routes.json findings.framer_route_paths) — every path the Framer runtime can render
const framerTable = new Set(Object.keys(js.findings.framer_route_paths || {}).map((lit) => { try { return new URL(lit, ORIGIN).pathname; } catch { return null; } }).filter(Boolean));
const FORM_RE = RG.form_path_re ? re(RG.form_path_re, 'i') : null;
const AUTH_RE = RG.auth_path_re ? re(RG.auth_path_re) : null;
const poolOf = (fam) => { const pl = fam.pool || { path_re: fam.match.path_re }; return crawl.routes.filter((r) => r.status === 200 && condHit(pl, r) && !(pl.exclude_paths || []).includes(r.path)); };
const REPS = {}; // family -> Set(path)
for (const [app, ar] of Object.entries(RG.app_rules)) for (const fam of ar.families || []) {
  if (!fam.family) continue;
  const st = fam.representative || 'all'; let set = null;
  if (st === 'bytes_extremes') set = new Set(poolOf(fam).sort((x, y) => x.bytes - y.bytes).filter((_, i, arr) => i === 0 || i === arr.length - 1).map((r) => r.path));
  else if (st === 'largest') { const c = poolOf(fam).sort((x, y) => y.bytes - x.bytes)[0]?.path; set = new Set(c ? [c] : []); set.list = [c]; }
  else if (st === 'template_clusters') set = new Set((tpl?.templates?.[fam.templates_key]?.clusters || []).map((c) => [...c.members].sort()[0]));
  else if (st === 'body_renderer_extremes') { set = new Set(); const fp = poolOf(fam); for (const br of fam.renderers || []) { const ps = fp.filter((r) => bodyRenderer[r.path] === br).sort((x, y) => x.bytes - y.bytes); if (ps.length) { set.add(ps[0].path); set.add(ps[ps.length - 1].path); } } }
  REPS[fam.family] = set; // null = every member is a representative
}
const jsProbe = Object.fromEntries((js.probes || []).map((p) => [p.path, p]));
const routes = [];
for (const r of crawl.routes) {
  const app = appOfR(r);
  const linkedByOther = r.inlinks.some((p) => p !== r.path);
  const rec = { path: r.path, path_decoded: dec(r.path), slug: r.slug, app, status: r.status, matched_path: r.matched_path, content_type: r.content_type, discovered_by: r.sources, in_sitemap: r.sources.includes('sitemap'), linked_by_other_page: linkedByOther, inlink_count: r.inlinks.length, inlinks_sample: r.inlinks.slice(0, 5), served_file: r.served_file, served_sha256: r.sha256, served_bytes: r.bytes };
  if (ENTRY.has(r.path)) rec.entry_route = true;
  if ((RG.app_rules[app] || {}).record_framer_fields) rec.in_framer_route_table = framerTable.has(r.path);
  const discoverable = rec.in_sitemap || linkedByOther || r.sources.includes('user-entry');
  rec.discoverability = discoverable ? (rec.in_sitemap ? 'sitemap' : r.sources.includes('user-entry') ? 'user-entry' : 'linked') : (r.sources.includes('js-literal') ? 'js-only (build manifest / route table / absolute url in JS; not in sitemap, not linked)' : 'other');
  const served = (() => { try { return fs.readFileSync(path.join(ROOT, r.served_file), 'utf8'); } catch { return ''; } })();
  const ar = RG.app_rules[app] || {};
  const soft = RG.soft_404.find((x) => x.app === app && r.matched_path === x.matched_path && (x.served_all_re || []).every((q) => re(q).test(served)));
  if (r.status !== 200) { rec.class = 'dead-link'; rec.note = 'live answers ' + r.status + (rec.in_sitemap ? ' although the sitemap lists it' : ''); }
  else if (!/text\/html/.test(r.content_type || '')) { rec.class = 'feed-document'; rec.note = 'non-HTML document (RSS); a site-level document, not a rendered route'; }
  else if (soft) { rec.class = 'soft-404'; rec.note = soft.note || 'soft-404 shell (HTTP 200 for a dead path)'; }
  else if (AUTH_RE && AUTH_RE.test(r.path)) { rec.class = 'auth'; rec.note = 'R10-5 auth/account flow: recorded; NOT captured in Stage 1 (scope decision pending)'; }
  else {
    if (ar.record_framer_fields) {
      rec.ssr = /<div id="main"><\/div>/.test(served) ? 'csr-only (empty #main in served HTML)' : 'ssr';
      rec.framer_generator = (served.match(/<meta name="generator" content="([^"]+)"/) || [])[1] || null;
    }
    const fam = (ar.distinct_paths || []).includes(r.path) ? null : (ar.families || []).find((f) => f.match.catch_all || condHit(f.match, r));
    if ((ar.distinct_paths || []).includes(r.path)) rec.class = 'distinct-design';
    else if (fam && fam.family) {
      rec.class = 'templated'; rec.template_family = fam.family;
      if (fam.record_body_renderer) rec.body_renderer = bodyRenderer[r.path] || null;
      rec.representative = REPS[fam.family] ? REPS[fam.family].has(r.path) : true;
      if (fam.record_representative_why) rec.blog_representative_why = r.blog_representative || null;
      if (fam.note) rec.note = fam.note;
    } else if (fam) { rec.class = fam.class; if (fam.note) rec.note = fam.note; }
    else rec.class = ar.form !== false && FORM_RE && FORM_RE.test(r.path) ? 'form-page' : (ar.page_class || 'page');
  }
  routes.push(rec);
}
// JS-scan verdicts that are not routes (recorded for the closure ledger)
const jsNonRoutes = (js.probes || []).filter((p) => p.verdict && p.verdict !== 'REAL PAGE').map((p) => ({ path: p.path, path_decoded: dec(p.path), verdict: p.verdict, sources: p.sources }));

// R31 termination test over HYDRATED links (if extraction has run)
const known = new Set(routes.map((r) => r.path));
const hydratedNew = {}; let linkFiles = 0;
if (fs.existsSync(HD)) for (const bp of fs.readdirSync(HD).filter((d) => fs.statSync(path.join(HD, d)).isDirectory() && !d.startsWith('.'))) for (const slug of fs.readdirSync(path.join(HD, bp))) {
  const f = path.join(HD, bp, slug, 'links.json'); if (!fs.existsSync(f)) continue; linkFiles++;
  const l = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const a of l.links || []) {
    let u; try { u = new URL(String(a.abs || '').replace(/&amp;/g, '&')); } catch { continue; }
    if (u.hostname !== HOST || !/^https?:$/.test(u.protocol)) continue;
    if (/\.(png|jpe?g|webp|svg|gif|pdf|css|js|ico|mp4|xml|txt)$/i.test(u.pathname)) continue;
    for (const k of [...u.searchParams.keys()]) if (/^(?:amp;)?(utm_[a-z]+|fbclid|gclid)$/i.test(k)) u.searchParams.delete(k);
    const p = u.pathname + u.search;
    if (!pathAllowed(HOST, u.pathname)) continue;
    // rdea: a recorded-not-fetched post (discovery.sampled_posts); membership alone (every recorded path passed isBlogPost)
    if ((crawl.blog_posts_recorded_not_fetched?.posts || []).some((d) => d.path === p)) continue;
    if (!known.has(p) && !jsNonRoutes.some((x) => x.path === p)) (hydratedNew[p] ||= new Set()).add(`${bp}/${slug}`);
  }
}

const counts = routes.reduce((a, r) => { a[r.class] = (a[r.class] || 0) + 1; return a; }, {});
const byApp = routes.reduce((a, r) => { a[r.app] = (a[r.app] || 0) + 1; return a; }, {});
const fam = routes.reduce((a, r) => { if (r.template_family) a[r.template_family] = (a[r.template_family] || 0) + 1; return a; }, {});
const graph = {
  produced_at: new Date().toISOString(), producer: 'verification/build-route-graph.mjs',
  route_identity: 'percent-encoded pathname + query (/contents?tab=*); tracking parameters never part of a route',
  closure: {
    served_crawl_converged: crawl.converged, served_crawl_cap: crawl.cap, js_scan_fixpoint: seeds.history,
    framer_route_table_paths: framerTable.size, framer_route_table_not_in_graph: [...framerTable].filter((p) => !known.has(p)),
    hydrated_link_files_checked: linkFiles, hydrated_internal_hrefs_not_in_graph: Object.fromEntries(Object.entries(hydratedNew).map(([k, v]) => [k, [...v].slice(0, 5)])),
    closed: crawl.converged && seeds.history.length > 0 && seeds.history[seeds.history.length - 1].new_real.length === 0 && linkFiles > 0 && Object.keys(hydratedNew).length === 0,
    note: RG.closure_note || 'served <a href> BFS (no cap; seeds: / + every nested sitemap + rss + entry_url) alternated with the JS scan (when js-routes.json exists) until an iteration added no page, then the hydrated a[href] of every extracted job as the R31 termination test. Click-driven discovery (R10-8) is a later stage: Stage 1 does not click.',
    blog_posts_recorded_not_fetched: crawl.blog_posts_recorded_not_fetched ? { count: crawl.blog_posts_recorded_not_fetched.count, by_slug_shape: crawl.blog_posts_recorded_not_fetched.by_slug_shape, by_source: crawl.blog_posts_recorded_not_fetched.by_source } : null,
    js_probe_non_routes: jsNonRoutes,
  },
  totals: { routes: routes.length, by_app: byApp, by_class: counts, by_template_family: fam, sitemap_urls: crawl.counts.sitemap_urls, not_in_sitemap: routes.filter((r) => !r.in_sitemap).map((r) => r.path_decoded) },
  representatives_full_tier: Object.fromEntries((RG.representatives_order || Object.keys(REPS)).filter((k) => REPS[k]).map((k) => [k, REPS[k].list || [...REPS[k]]])),
  blog_templates: tpl ? Object.fromEntries(Object.entries(tpl.templates).map(([k, v]) => [k, { documents: v.documents, chrome_templates: v.templates_at_jaccard_085, body_renderers: v.body_renderers, pairwise_jaccard: v.pairwise_jaccard }])) : null,
  routes,
};
fs.writeFileSync(path.join(PA, 'route-graph.json'), JSON.stringify(graph, null, 1));

const ROLE = (u) => { for (const [q, role] of RG.external_roles) if (re(q).test(u)) return role; return 'third-party'; };
const ext = crawl.external_links.map((e) => ({ ...e, role: ROLE(e.url) }));
const byHost = ext.reduce((a, e) => { a[e.host] = (a[e.host] || 0) + 1; return a; }, {});
fs.writeFileSync(path.join(PA, 'external-links.json'), JSON.stringify({ produced_at: graph.produced_at, rule: `R10-4: host != ${HOST} is external; recorded, never navigated/crawled`, unique_urls: ext.length, by_host: byHost, non_http_links: crawl.non_http_links, tracking_params_stripped: crawl.tracking_params_stripped, links: ext }, null, 1));

// extraction job list: every 200 HTML route at every breakpoint of ITS app; soft-404 shells at mobile+desktop (cheap);
// auth class excluded pending decision
// rdea: FULL-tier classes / apps and the soft-404 breakpoints are config (069: distinct-design + hub-cms-page; framer + hub)
const fullApp = (a) => RG.full_if_discoverable_apps === '*' || RG.full_if_discoverable_apps.includes(a);
const FULL = (r) => RG.full_classes.includes(r.class) || (fullApp(r.app) && (r.in_sitemap || r.linked_by_other_page) && r.class !== 'templated') || r.representative === true;
const inScope = routes.filter((r) => r.status === 200 && !['feed-document', 'dead-link', 'auth'].includes(r.class)).map((r) => ({ path: r.path, path_decoded: r.path_decoded, slug: r.slug, app: r.app, kind: r.class, family: r.template_family || null, tier: r.entry_route ? 'full' : r.class === 'soft-404' ? 'cheap' : FULL(r) ? 'full' : 'cheap', bps: r.class === 'soft-404' ? RG.soft_404_bps : BPS[r.app], discoverability: r.discoverability, body_renderer: r.body_renderer || null, ...(r.entry_route ? { entry_route: true } : {}) }));
const docs = RG.documents;
fs.writeFileSync(path.join(ROOT, 'source/route-scope.json'), JSON.stringify({ produced_at: graph.produced_at, from: 'source/public-artifacts/route-graph.json', in_scope: inScope, documents_not_routes: docs,
  out_of_scope_pending_decision: routes.filter((r) => r.class === 'auth').map((r) => ({ path: r.path, why: r.note })),
  blog_posts_recorded_not_fetched: crawl.blog_posts_recorded_not_fetched?.count ?? null,
  feed_documents: routes.filter((r) => r.class === 'feed-document').map((r) => r.path), dead: routes.filter((r) => r.class === 'dead-link').map((r) => r.path), breakpoints_by_app: BPS,
  jobs: { full: inScope.filter((r) => r.tier === 'full').reduce((a, r) => a + r.bps.length, 0), cheap: inScope.filter((r) => r.tier === 'cheap').reduce((a, r) => a + r.bps.length, 0), documents: docs.reduce((a, d) => a + d.bps.length, 0) } }, null, 1));
console.log(JSON.stringify({ by_app: byApp, by_class: counts, fam, reps: graph.representatives_full_tier, closure: graph.closure.closed, table_not_in_graph: graph.closure.framer_route_table_not_in_graph, hydrated_new: Object.keys(hydratedNew).length, in_scope: inScope.length, full_routes: inScope.filter((r) => r.tier === 'full').length, cheap_routes: inScope.filter((r) => r.tier === 'cheap').length, ext_hosts: Object.keys(byHost).length }, null, 1));
