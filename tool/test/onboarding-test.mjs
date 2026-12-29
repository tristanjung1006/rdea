// rdea onboarding fixes (2026-12-14) local test. No network: local servers on 127.0.0.1, temp targets, a temp git checkout with
// a local bare remote, browsers with the DNS sinkhole (RDEA_DNS_SINKHOLE=1).
//   (가) preflight default '/'   (나) entry route always full + 0-full-tier WARNING   (다) capture --out -> ceiling -> normalized
//   (라) init location in / outside an rdea checkout, --dir, save/get resolve an uncommitted target in a sparse clone
// Run: node tool/test/onboarding-test.mjs
import { startServer, tempDir, makeTarget, run, runCode, reporter, RDEA, NET_URL, TOOL } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const R = reporter('onboarding-test');
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
const SINK = { RDEA_DNS_SINKHOLE: '1' };

// ---- (가) preflight default -------------------------------------------------------------------------------------------
{
  const S = await startServer({ '/robots.txt': (q, r) => { r.writeHead(404); r.end('no'); } });
  const T = makeTarget(tempDir('onb-pf'), { reference: S.url + '/' });
  const code = `const { assertNetworkUp } = await import(${JSON.stringify(NET_URL)}); await assertNetworkUp('t'); console.log('UP');`;
  const r = await runCode(code, { env: { RDEA_TARGET: T } });
  const hits = S.log.map((l) => l.url);
  R.check('preflight default is / (robots.txt 404 does not matter)', r.code === 0 && /UP/.test(r.out) && hits.includes('/') && !hits.includes('/robots.txt'), `exit ${r.code} hits ${hits.join(',')}`);
  await S.close();
  const S2 = await startServer({ '/': (q, r) => { r.writeHead(500); r.end('x'); } });
  const T2 = makeTarget(tempDir('onb-pf2'), { reference: S2.url + '/' });
  const r2 = await runCode(code, { env: { RDEA_TARGET: T2 } });
  R.check('preflight non-200 still exits 6', r2.code === 6, `exit ${r2.code}`);
  await S2.close();
  const T3 = makeTarget(tempDir('onb-pf3'), { reference: 'http://127.0.0.1:9/', extra: { network_guard: { allow_hosts: [{ host: '127.0.0.1', why: 't' }], preflight_path: '/robots.txt' } } });
  const S3 = await startServer({ '/robots.txt': (q, r) => { r.writeHead(404); r.end('no'); } });
  fs.writeFileSync(path.join(T3, 'rdea.config.json'), JSON.stringify({ ...J(path.join(T3, 'rdea.config.json')), reference_url: S3.url + '/' }));
  const r3 = await runCode(code, { env: { RDEA_TARGET: T3 } });
  R.check('explicit preflight_path is still honoured (/robots.txt 404 -> 6)', r3.code === 6 && S3.log.some((l) => l.url === '/robots.txt'), `exit ${r3.code}`);
  await S3.close();
  const S4 = await startServer({ '/': (q, r) => { r.writeHead(302, { location: `http://localhost:${S4.port}/` }); r.end(); } });
  const T4 = makeTarget(tempDir('onb-pf4'), { reference: S4.url + '/' });
  const r4 = await runCode(code, { env: { RDEA_TARGET: T4 } });
  R.check('preflight / redirecting to a host outside allow_hosts -> exit 6, hop not sent', r4.code === 6 && /allow_hosts/.test(r4.out) && S4.log.every((l) => l.host.startsWith('127.0.0.1')), `exit ${r4.code} hosts ${S4.log.map((l) => l.host).join(',')}`);
  await S4.close();
}

// ---- (라) init location -------------------------------------------------------------------------------------------------
{
  const base = tempDir('onb-repo');
  const src = path.join(base, 'src'); fs.mkdirSync(path.join(src, 'tool', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(src, 'tool', 'bin', 'rdea.mjs'), '// marker\n');
  fs.copyFileSync(path.join(TOOL, '..', '.gitignore'), path.join(src, '.gitignore')); // the repo's real ignore rules
  for (const t of ['001-a', '002-b', '012-c']) { fs.mkdirSync(path.join(src, 'targets', t), { recursive: true }); fs.writeFileSync(path.join(src, 'targets', t, 'README.md'), t); }
  git(base, 'init', '-q', '--bare', 'remote.git');
  git(src, 'init', '-q', '-b', 'main'); git(src, 'add', '-A'); git(src, 'commit', '-qm', 'init'); git(src, 'push', '-q', path.join(base, 'remote.git'), 'HEAD:main');
  const co = path.join(base, 'clone');
  git(base, 'clone', '-q', '--no-checkout', 'file://' + path.join(base, 'remote.git'), co);
  git(co, 'sparse-checkout', 'set', '--cone', 'tool'); git(co, 'checkout', '-q', 'main');
  R.check('fixture: sparse checkout has no targets/ on disk', !fs.existsSync(path.join(co, 'targets')));
  const sub = path.join(co, 'tool'); // init from a subfolder of the checkout
  const r1 = await run([RDEA, 'init', 'https://www.example.org/'], { cwd: sub });
  const want1 = path.join(co, 'targets', '013-example');
  R.check('init inside a sparse checkout -> <repo>/targets/<max committed + 1>-<name>', r1.code === 0 && fs.existsSync(path.join(want1, 'rdea.config.json')) && J(path.join(want1, 'rdea.config.json')).local_port === 4013, r1.out.split('\n')[0]);
  R.check('init writes preflight_path "/"', J(path.join(want1, 'rdea.config.json')).network_guard.preflight_path === '/');
  const r2 = await run([RDEA, 'init', 'https://foo.example.org/'], { cwd: co });
  R.check('second init counts the uncommitted local target too (014)', r2.code === 0 && fs.existsSync(path.join(co, 'targets', '014-foo-example')), r2.out.split('\n')[0]);
  const r3 = await run([RDEA, 'init', 'https://bar.example.org/', '--dir', path.join(base, 'elsewhere', '070-bar')], { cwd: co });
  R.check('--dir overrides inside a checkout', r3.code === 0 && fs.existsSync(path.join(base, 'elsewhere', '070-bar', 'rdea.config.json')) && !fs.readdirSync(path.join(co, 'targets')).some((n) => n.includes('bar')), r3.out.split('\n')[0]);
  const out = path.join(base, 'outside'); fs.mkdirSync(out);
  const r4 = await run([RDEA, 'init', 'https://www.example.org/'], { cwd: out });
  R.check('init outside a checkout -> ./<name> (unchanged)', r4.code === 0 && fs.existsSync(path.join(out, 'example', 'rdea.config.json')), r4.out.split('\n')[0]);
  fs.mkdirSync(path.join(out, 'targets', '005-x'), { recursive: true });
  const r5 = await run([RDEA, 'init', 'https://www.example.org/'], { cwd: out });
  R.check('init outside a checkout with ./targets -> targets/<next>-<name> (unchanged)', r5.code === 0 && fs.existsSync(path.join(out, 'targets', '006-example', 'rdea.config.json')), r5.out.split('\n')[0]);
  // save / get resolve the uncommitted target; save adds it to the sparse cone and commits (pushed to the local bare remote)
  const env = { RDEA_HOME: co };
  const g = await run([RDEA, 'get', '013'], { env });
  R.check('get <번호> on an uncommitted local target: exit 0, nothing to fetch', g.code === 0 && /커밋되지 않은 로컬 대상/.test(g.out), g.out.slice(0, 160));
  const d = await run([RDEA, 'save', '013'], { env });
  R.check('save <번호> dry-run resolves the uncommitted target', d.code === 0 && /targets\/013-example: 변경 2개/.test(d.out) && /dry-run/.test(d.out), d.out.slice(0, 200));
  const y = await run([RDEA, 'save', '013', '--yes'], { env: { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  const pushed = git(base, '--git-dir', path.join(base, 'remote.git'), 'ls-tree', '-r', '--name-only', 'main').stdout;
  const cone = git(co, 'sparse-checkout', 'list').stdout;
  R.check('save --yes adds the target to sparse-checkout and pushes it', y.code === 0 && /targets\/013-example\/rdea.config.json/.test(pushed) && /targets\/013-example/.test(cone) && fs.existsSync(path.join(want1, 'rdea.config.json')), y.out.slice(-200));
  // run outputs at the documented paths are gitignored -> save skips them; a capture file elsewhere under verification/ is
  // still refused (R2). md reports and verification/ceiling.json stay committable.
  const put = (rel, body = '{}') => { const p = path.join(want1, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
  put('verification/local-capture/loop-001/run.json'); put('verification/local-capture/loop-001/scorecard.json');
  put('verification/local-capture/loop-001/desktop/home/fullpage.png', '\x89PNG'); put('verification/local-capture/loop-001/report/index.html', '<p>');
  put('verification/local-capture/run/run.json'); put('verification/ceiling-load-2/desktop/home/job-meta.json'); put('verification/ceiling-load-2/desktop/home/fullpage.png', '\x89PNG');
  put('verification/local-capture/loop-001/visual-diff-inspection.md', '# x'); put('verification/ceiling.json');
  put('verification/SCORES.md', '# 채점 기록\n\n| a |\n|-|\n| 1 |\n');
  const s1 = await run([RDEA, 'save', '013'], { env });
  R.check('save skips ignored run outputs (local-capture/, ceiling-load-2/): exit 0, SCORES.md + md + ceiling.json listed', s1.code === 0 && /변경 3개/.test(s1.out) && !/R2/.test(s1.out) && /targets\/013-example\/verification\/SCORES\.md/.test(s1.out), s1.out.slice(0, 300));
  R.check('verification/SCORES.md is not gitignored', git(co, 'check-ignore', '-q', 'targets/013-example/verification/SCORES.md').status === 1);
  put('verification/other-run/desktop/home/job-meta.json');
  const s2 = await run([RDEA, 'save', '013'], { env });
  R.check('save still refuses a capture file elsewhere under verification/ (R2, exit 4)', s2.code === 4 && /R2 verification\/ 하위 폴더의 캡처 산출물: targets\/013-example\/verification\/other-run\/desktop\/home\/job-meta\.json/.test(s2.out) && (s2.out.match(/^  R2 /gm) || []).length === 1, s2.out.slice(-300));
}

// ---- (나)(다) entry tier, 0-full WARNING, capture --out -> ceiling -> score normalized --------------------------------------
{
  const page = (t) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title><style>body{margin:0;font:16px sans-serif}main{height:1200px}</style></head><body><main><h1>${t}</h1></main></body></html>`;
  const S = await startServer({ '/': page('home'), '/orphan': page('orphan'), '/linked': page('linked') });
  const GEN = '2026-12-14T00:00:00.000Z';
  const C = await startServer({ '/': page('home').replace('<title>', `<meta name="rdea-clone-build" content="b1"><meta name="rdea-generated-at" content="${GEN}"><title>`) });
  // route-graph: a served-crawl fixture (offline). '/' = seed with no inlinks (the one-page case), '/orphan' found by a JS
  // literal only, '/linked' linked from '/'.
  const T = makeTarget(tempDir('onb-rg'), { reference: S.url + '/', routes: 'auto' });
  const pa = path.join(T, 'source', 'public-artifacts', 'discovery'); fs.mkdirSync(pa, { recursive: true });
  const row = (p, sources, inlinks) => ({ path: p, slug: p === '/' ? 'home' : p.slice(1), sources, inlinks, status: 200, content_type: 'text/html; charset=utf-8', matched_path: null, bytes: 100, sha256: 'x', served_file: 'none' });
  fs.writeFileSync(path.join(pa, 'served-crawl.json'), JSON.stringify({ converged: true, cap: null, counts: { sitemap_urls: 0 }, external_links: [], non_http_links: [], tracking_params_stripped: [], routes: [row('/', ['seed'], []), row('/orphan', ['js-literal'], []), row('/linked', ['served-html'], ['/'])] }));
  const rg = await run([RDEA, 'route-graph', '--target', T]);
  const scope = rg.code === 0 ? J(path.join(T, 'source', 'route-scope.json')) : { in_scope: [] };
  const tier = Object.fromEntries(scope.in_scope.map((r) => [r.path, r.tier]));
  R.check('entry route / (no inlinks) is full, entry_route:true', tier['/'] === 'full' && scope.in_scope.find((r) => r.path === '/').entry_route === true, JSON.stringify(tier) + ' ' + rg.out.slice(-200));
  R.check('other routes keep their tier (orphan cheap, linked full)', tier['/orphan'] === 'cheap' && tier['/linked'] === 'full', JSON.stringify(tier));
  // the same fixture with a non-root reference_url: that path is the entry
  const T2 = makeTarget(tempDir('onb-rg2'), { reference: S.url + '/orphan', routes: 'auto' });
  fs.mkdirSync(path.join(T2, 'source', 'public-artifacts', 'discovery'), { recursive: true });
  fs.copyFileSync(path.join(pa, 'served-crawl.json'), path.join(T2, 'source', 'public-artifacts', 'discovery', 'served-crawl.json'));
  const rg2 = await run([RDEA, 'route-graph', '--target', T2]);
  const tier2 = rg2.code === 0 ? Object.fromEntries(J(path.join(T2, 'source', 'route-scope.json')).in_scope.map((r) => [r.path, r.tier])) : {};
  R.check('reference_url path /orphan is the entry (full); / without inlinks is cheap again', tier2['/orphan'] === 'full' && tier2['/'] === 'cheap', JSON.stringify(tier2));

  // 0 full-tier jobs -> WARNING, exit code unchanged (0)
  const Tc = makeTarget(tempDir('onb-cheap'), { reference: S.url + '/', routes: [{ path: '/', tier: 'cheap' }] });
  const c = await run([RDEA, 'capture', '--target', Tc, '--steps', 'extract'], { env: SINK });
  R.check('capture with 0 full-tier jobs prints WARNING, exit 0', c.code === 0 && (c.out.match(/WARNING: 이번 캡처 실행의 작업 1개 중 full 티어가 0개/g) || []).length === 2, `exit ${c.code} ${c.out.slice(-300)}`);
  const Tf = makeTarget(tempDir('onb-full'), { reference: S.url + '/', local: `http://localhost:${C.port}/`, routes: ['/'] });
  fs.mkdirSync(path.join(Tf, 'site', 'generated'), { recursive: true }); fs.writeFileSync(path.join(Tf, 'site', 'BUILD_STAMP'), 'b1\n');
  fs.writeFileSync(path.join(Tf, 'site', 'generated', 'manifest.json'), JSON.stringify({ generated_at: GEN }));
  const f = await run([RDEA, 'capture', '--target', Tf, '--steps', 'extract'], { env: SINK });
  const main = path.join(Tf, 'source', 'public-artifacts', 'hydrated-dom', 'desktop', 'home', 'fullpage.png');
  R.check('capture with a full-tier job: no WARNING, fullpage.png written', f.code === 0 && !/WARNING: 이번 캡처/.test(f.out) && fs.existsSync(main), `exit ${f.code} ${f.out.slice(-200)}`);

  // capture --out: refusals, then a second load, ceiling, score normalized
  const bad1 = await run([RDEA, 'capture', '--target', Tf, '--out', path.join(Tf, 'verification', 'x'), '--steps', 'discover,extract'], { env: SINK });
  const bad2 = await run([RDEA, 'capture', '--target', Tf, '--out', tempDir('onb-outside')], { env: SINK });
  const bad3 = await run([RDEA, 'capture', '--target', Tf, '--out', path.join(Tf, 'source', 'public-artifacts', 'hydrated-dom')], { env: SINK });
  R.check('capture --out refuses other steps / a folder outside the target / the main capture folder (exit 2)', bad1.code === 2 && bad2.code === 2 && bad3.code === 2, [bad1.code, bad2.code, bad3.code].join(','));
  // SCORES.md: a scored run appends one row on every exit once the scorecard exists (here exit 3: no ceiling yet)
  const SC = path.join(Tf, 'verification', 'SCORES.md');
  const rowsOf = () => (fs.existsSync(SC) ? fs.readFileSync(SC, 'utf8').split('\n').filter((l) => /^\| \d{4}-/.test(l)) : []);
  const cl = await run([RDEA, 'capture-local', '--out', 'verification/local-capture/loop-001'], { cwd: Tf });
  const sc1 = await run([RDEA, 'score', 'verification/local-capture/loop-001'], { cwd: Tf });
  const t1 = fs.existsSync(SC) ? fs.readFileSync(SC, 'utf8') : '';
  R.check('first score (no ceiling, exit 3) creates SCORES.md with header + 1 row', cl.code === 0 && sc1.code === 3 && /^# 채점 기록/.test(t1) && /\| 시각 \| 실행 폴더 \| 범위 \| weighted_score \| ceiling_score \| normalized_score \|/.test(t1) && rowsOf().length === 1 && /\| verification\/local-capture\/loop-001 \| 전체 \| 100 \| 없음 \| 없음 \| 1\/1 \| 3 \|$/.test(rowsOf()[0]), `capture-local ${cl.code} score ${sc1.code} ${rowsOf()[0] || cl.out.slice(-200)}`);
  const row1 = rowsOf()[0];
  const mainMtime = fs.statSync(main).mtimeMs;
  const o = await run([RDEA, 'capture', '--out', 'verification/ceiling-load-2', '--tier', 'full'], { cwd: Tf, env: SINK });
  const second = path.join(Tf, 'verification', 'ceiling-load-2', 'desktop', 'home', 'fullpage.png');
  R.check('capture --out writes the second load only there (main capture untouched)', o.code === 0 && fs.existsSync(second) && fs.statSync(main).mtimeMs === mainMtime && /rdea ceiling --second verification\/ceiling-load-2/.test(o.out), `exit ${o.code} ${o.out.slice(-200)}`);
  const ce = await run([RDEA, 'ceiling', '--second', 'verification/ceiling-load-2'], { cwd: Tf });
  const cj = fs.existsSync(path.join(Tf, 'verification', 'ceiling.json')) ? J(path.join(Tf, 'verification', 'ceiling.json')) : {};
  R.check('ceiling from the second load: complete, ceiling_score a number', ce.code === 0 && cj.complete === true && typeof cj.ceiling_score === 'number', `exit ${ce.code} ceiling ${cj.ceiling_score} ${ce.out.slice(-200)}`);
  const sc2 = await run([RDEA, 'score', 'verification/local-capture/loop-001'], { cwd: Tf });
  R.check('second score (with ceiling, exit 0) appends row 2, row 1 unchanged', sc2.code === 0 && rowsOf().length === 2 && rowsOf()[0] === row1 && /\| 전체 \| 100 \| 100 \| 100 \| 1\/1 \| 0 \|$/.test(rowsOf()[1]), `score ${sc2.code} ${rowsOf().join(' / ')}`);
  const sc4 = await run([RDEA, 'score', 'verification/local-capture/loop-001', '--only', 'desktop/home'], { cwd: Tf });
  R.check('score --only writes its scope in the row (row 3, rows 1-2 unchanged)', sc4.code === 0 && rowsOf().length === 3 && rowsOf()[0] === row1 && /\| verification\/local-capture\/loop-001 \| --only desktop\/home \| 100 \| 100 \| 100 \| 1\/1 \| 0 \|$/.test(rowsOf()[2]), `score ${sc4.code} ${rowsOf()[2] || ''}`);
  // a score that fails before the scorecard (unreadable ceiling.json is read while the scorecard is built) appends nothing
  const cpath = path.join(Tf, 'verification', 'ceiling.json'); const cgood = fs.readFileSync(cpath, 'utf8'); fs.writeFileSync(cpath, 'not json');
  const card0 = fs.readFileSync(path.join(Tf, 'verification', 'local-capture', 'loop-001', 'scorecard.json'), 'utf8');
  const sc3 = await run([RDEA, 'score', 'verification/local-capture/loop-001'], { cwd: Tf });
  fs.writeFileSync(cpath, cgood);
  R.check('score failing before the scorecard appends nothing', sc3.code !== 0 && rowsOf().length === 3 && fs.readFileSync(path.join(Tf, 'verification', 'local-capture', 'loop-001', 'scorecard.json'), 'utf8') === card0, `score ${sc3.code} rows ${rowsOf().length}`);
  console.log('--- sample SCORES.md ---\n' + fs.readFileSync(SC, 'utf8') + '--- end ---');
  await S.close(); await C.close();
}
R.done();
