// rdea (M3, new; update added M3.1): `rdea setup` — install / update / repair a teammate's rdea working copy.
// Idempotent: a second run changes nothing.
//   existing checkout: `git pull --ff-only origin <current branch>`; refused (exit 1, nothing changed) on tracked changes,
//   detached HEAD or a non-fast-forward. Never reset, stash or merge. Sparse set and `rdea get` targets are kept.
//   1. checks: git, git-lfs, node (>= the highest engines.node lower bound in package-lock.json), gh auth (local token
//      check only; needed for an https GitHub remote)
//   2. partial clone (GIT_LFS_SKIP_SMUDGE=1, --filter=blob:none, --no-checkout, --depth 1) into --dir (default ~/rdea);
//      an existing non-rdea folder there is moved to <dir>.bak-<time> first, never overwritten
//   3. cone sparse-checkout of tool skills docs gallery (+ repo-root files); folders added later by `rdea get` are
//      kept (the set is only ever extended)
//   4. git lfs install --local (this machine may have no global LFS filter), then the measured media method for
//      gallery (repo.mjs materialize)
//   5. root `npm ci` unless node_modules already satisfies package.json (`npm ls`); a stale node_modules is backed up first
//   6. playwright chromium: headless launch works -> skip, else `playwright install --only-shell chromium` with
//      PLAYWRIGHT_SKIP_BROWSER_GC=1 (never let the installer garbage-collect other tools' browsers in the shared cache)
//   --installs run|offline|dry-run : how steps 5-6 run (offline = npm ci --offline; dry-run = print the commands only)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { sh, git, DEFAULT_REPO, DEFAULT_HOME, BASE_SPARSE, BASE_MEDIA, isSparse, sparseList, materialize, fmtBytes } from './repo.mjs';

const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const DIR = path.resolve(opt('dir') || DEFAULT_HOME);
const REPO = opt('repo') || DEFAULT_REPO;
const BRANCH = opt('branch');
const INSTALLS = opt('installs', 'run');
if (!['run', 'offline', 'dry-run'].includes(INSTALLS)) { console.error(`rdea setup: --installs 값은 run | offline | dry-run 입니다: ${INSTALLS}`); process.exit(2); }
const t0 = Date.now();
const log = (s) => console.log(s);
const step = (n, s) => log(`\n[${n}] ${s}`);
const done = [];   // what this run CHANGED (empty on an idempotent re-run)
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');

// ---- 1. checks -------------------------------------------------------------------------------------------------------
step(1, '도구 확인');
const need = (cmd, args, label) => { const r = sh(cmd, args, { allowFail: true }); if (r.code !== 0) { console.error(`  없음: ${label}. 설치 후 다시 실행하세요.`); process.exit(3); } log(`  ${label}: ${(r.out || r.err).split('\n')[0]}`); return r.out; };
need('git', ['--version'], 'git');
need('git', ['lfs', 'version'], 'git-lfs');
const nodeMajor = +process.versions.node.split('.')[0];
log(`  node: v${process.versions.node}`);

// ---- 2. clone --------------------------------------------------------------------------------------------------------
step(2, `저장소: ${DIR}`);
const originOf = (d) => sh('git', ['-C', d, 'config', '--get', 'remote.origin.url'], { allowFail: true }).out;
const isClone = fs.existsSync(path.join(DIR, '.git')) && originOf(DIR) === REPO;
if (isClone) {
  // update: fast-forward the CURRENT branch only. Never reset, stash or merge. The sparse set (incl. `rdea get` targets)
  // is untouched by a pull; LFS files that change in it are smudged by the local filter, and step 4 re-checks pointers.
  log(`  이미 있음 (origin ${REPO}). 업데이트를 확인합니다.`);
  const br = git(DIR, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true }).out;
  if (!br) { console.error('  업데이트 거부: HEAD가 브랜치에 있지 않습니다 (detached). 브랜치를 체크아웃한 뒤 다시 실행하세요.'); process.exit(1); }
  // tracked changes only: untracked files (new work, node_modules) are left alone; git itself refuses if the pull would overwrite one
  const dirty = git(DIR, ['status', '--porcelain', '--untracked-files=no']).out;
  if (dirty) { console.error(`  업데이트 거부: 커밋하지 않은 변경이 있습니다 (${dirty.split('\n').length}개). 아무것도 바꾸지 않았습니다.\n    ${dirty.split('\n').slice(0, 5).join('\n    ')}\n  rdea save 로 올리거나 직접 정리한 뒤 다시 실행하세요. (setup은 reset/stash를 하지 않습니다)`); process.exit(1); }
  const before = git(DIR, ['rev-parse', 'HEAD']).out;
  const u0 = Date.now();
  const r = sh('git', ['pull', '--ff-only', '--no-rebase', 'origin', br], { cwd: DIR, allowFail: true });
  if (r.code !== 0) {
    const ff = /not possible to fast-forward|fast-forward|diverg/i.test(r.err);
    console.error(`  업데이트 거부: ${ff ? `로컬 ${br} 브랜치가 origin과 갈라져서 fast-forward가 안 됩니다` : 'git pull 실패'}. 아무것도 바꾸지 않았습니다.\n    ${r.err.split('\n').filter((l) => l && !l.startsWith('hint:')).slice(-2).join('\n    ')}\n  로컬 커밋을 먼저 올리거나(rdea save) 직접 정리하세요. (setup은 reset/merge를 하지 않습니다)`);
    process.exit(1);
  }
  const after = git(DIR, ['rev-parse', 'HEAD']).out;
  if (after === before) log(`  ${br}: 이미 최신 (${before.slice(0, 9)})`);
  else { const n = git(DIR, ['rev-list', '--count', `${before}..${after}`], { allowFail: true }).out || '?'; done.push(`업데이트 ${br}: ${before.slice(0, 9)} -> ${after.slice(0, 9)} (커밋 ${n}개)`); log(`  업데이트: ${br} ${before.slice(0, 9)} -> ${after.slice(0, 9)} (커밋 ${n}개, ${((Date.now() - u0) / 1000).toFixed(1)} s)`); }
}
else {
  if (fs.existsSync(DIR) && fs.readdirSync(DIR).length) {
    const bak = `${DIR}.bak-${stamp()}`;
    fs.renameSync(DIR, bak); done.push(`기존 폴더 백업: ${bak}`);
    log(`  ${DIR} 가 rdea 저장소가 아니어서 옮겼습니다 -> ${bak}`);
  }
  const c0 = Date.now();
  sh('git', ['clone', '--filter=blob:none', '--no-checkout', '--depth', '1', ...(BRANCH ? ['--branch', BRANCH] : []), REPO, DIR], { env: { GIT_LFS_SKIP_SMUDGE: '1' } });
  done.push('부분 클론'); log(`  부분 클론 완료 (${((Date.now() - c0) / 1000).toFixed(1)} s)`);
}

// ---- 3. sparse set (only ever extended) ------------------------------------------------------------------------------
step(3, 'sparse-checkout');
const cur = sparseList(DIR);
const want = [...new Set([...(cur || []), ...BASE_SPARSE])];
if (!isSparse(DIR) && isClone && !cur) log('  sparse가 아닌 전체 체크아웃입니다. 그대로 둡니다.');
else if (!cur || BASE_SPARSE.some((d) => !cur.includes(d))) {
  git(DIR, ['sparse-checkout', 'set', '--cone', ...want], { env: { GIT_LFS_SKIP_SMUDGE: '1' } });
  done.push(`sparse 설정: ${want.join(' ')}`); log(`  설정: ${want.join(' ')}`);
} else log(`  이미 설정됨: ${cur.join(' ')}`);
// a --no-checkout clone has no files yet: check out the branch (pointers only; media come in step 4)
if (!fs.existsSync(path.join(DIR, 'tool', 'bin', 'rdea.mjs'))) {
  const br = BRANCH || git(DIR, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  git(DIR, ['checkout', br], { env: { GIT_LFS_SKIP_SMUDGE: '1' } });
  done.push(`체크아웃 ${br}`); log(`  체크아웃: ${br}`);
}

// ---- 4. LFS ----------------------------------------------------------------------------------------------------------
step(4, 'Git LFS');
const lfsLocal = git(DIR, ['config', '--local', '--get', 'filter.lfs.process'], { allowFail: true }).out;
if (lfsLocal) log(`  lfs 필터(로컬) 이미 설정됨: ${lfsLocal}`);
else { git(DIR, ['lfs', 'install', '--local']); done.push('git lfs install --local'); log('  git lfs install --local 완료'); }
const m0 = Date.now();
const media = materialize(DIR, BASE_MEDIA.filter((d) => fs.existsSync(path.join(DIR, d))));
if (media.replaced) done.push(`미디어 ${media.replaced}개 받음 (${BASE_MEDIA.join(', ')})`);
log(`  ${BASE_MEDIA.join(', ')}: 파일 ${media.files}개, ${fmtBytes(media.bytes)}, 이번에 받은 LFS ${media.replaced}개 (${((Date.now() - m0) / 1000).toFixed(1)} s), 남은 포인터 ${media.pointers.length}개`);
if (media.pointers.length) { console.error(`  포인터가 남았습니다: ${media.pointers.slice(0, 5).join(', ')}`); process.exit(1); }

// ---- 5. node ---------------------------------------------------------------------------------------------------------
step(5, 'node 의존성 (저장소 루트)');
let nodeReq = 0;
try { const lock = JSON.parse(fs.readFileSync(path.join(DIR, 'package-lock.json'), 'utf8')); for (const [k, v] of Object.entries(lock.packages || {})) { const m = k && v.engines && /(?:>=|\^)\s*(\d+)/.exec(String(v.engines.node || '').split('||').pop()); if (m) nodeReq = Math.max(nodeReq, +m[1]); } } catch {}
log(`  필요한 node: >= ${nodeReq || '?'} (package-lock.json engines), 현재 v${process.versions.node}`);
if (nodeReq && nodeMajor < nodeReq) { console.error(`  node가 너무 오래되었습니다 (>= ${nodeReq} 필요).`); process.exit(3); }
const npmOk = () => fs.existsSync(path.join(DIR, 'node_modules')) && sh('npm', ['ls', '--depth=0', '--offline'], { cwd: DIR, allowFail: true }).code === 0;
const runOrPrint = (label, cmd, args) => {
  if (INSTALLS === 'dry-run') { log(`  (dry-run) 실행하지 않음: ${cmd} ${args.join(' ')}`); return false; }
  log(`  실행: ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: DIR, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`  ${label} 실패 (종료 ${r.status})`); process.exit(1); }
  done.push(`${cmd} ${args.join(' ')}`); return true;
};
if (npmOk()) log('  node_modules가 package.json을 이미 만족합니다 (npm ls). 건너뜁니다.');
else {
  if (fs.existsSync(path.join(DIR, 'node_modules')) && INSTALLS !== 'dry-run') { const bak = path.join(DIR, `node_modules.bak-${stamp()}`); fs.renameSync(path.join(DIR, 'node_modules'), bak); done.push(`node_modules 백업: ${bak}`); log(`  맞지 않는 node_modules를 옮겼습니다 -> ${bak}`); }
  runOrPrint('npm ci', 'npm', ['ci', ...(INSTALLS === 'offline' ? ['--offline'] : []), '--no-audit', '--no-fund']);
}

// ---- 6. playwright chromium ------------------------------------------------------------------------------------------
step(6, 'Playwright Chromium');
const pw = path.join(DIR, 'node_modules', 'playwright');
if (!fs.existsSync(pw)) log('  playwright가 아직 설치되지 않아 확인할 수 없습니다' + (INSTALLS === 'dry-run' ? ' (dry-run)' : ''));
else {
  // "present" = the harness's own launch works: guard.mjs launches chromium with headless: true, which runs the
  // chromium HEADLESS SHELL build (the full Chrome-for-Testing build is not needed and may be absent).
  const probe = `const {chromium}=require(${JSON.stringify(pw)});(async()=>{const b=await chromium.launch({headless:true,timeout:30000});process.stdout.write(b.version());await b.close();})().catch(e=>{process.stdout.write(String(e.message).split('\\n')[0]);process.exit(1);});`;
  const r = sh(process.execPath, ['-e', probe], { allowFail: true });
  if (r.code === 0) log(`  이미 있음: headless chromium ${r.out} 실행 확인 (하니스와 같은 방식)`);
  else {
    log(`  headless chromium 실행 실패: ${r.out || r.err}`);
    // PLAYWRIGHT_SKIP_BROWSER_GC=1: without it, `playwright install` deletes every browser in the shared cache
    // (~/Library/Caches/ms-playwright) that no REGISTERED install uses, incl. ones other tools (npx) still need.
    process.env.PLAYWRIGHT_SKIP_BROWSER_GC = '1';
    runOrPrint('playwright install', process.execPath, [path.join(pw, 'cli.js'), 'install', '--only-shell', 'chromium']);
  }
}

// ---- next steps ------------------------------------------------------------------------------------------------------
const rdea = `node ${path.join(DIR, 'tool', 'bin', 'rdea.mjs')}`;
log(`\n완료 (${((Date.now() - t0) / 1000).toFixed(1)} s). 이번 실행에서 바뀐 것: ${done.length ? '\n  - ' + done.join('\n  - ') : '없음 (이미 설치된 상태)'}

다음 단계:
  1) 셸에서 쓰기 쉽게:   alias rdea='${rdea}'
  2) 갤러리 보기:        rdea gallery --serve
  3) 대상 하나 받기:     rdea get <번호>            (예: rdea get 001 — site + 사이트가 읽는 자산만)
                         rdea get <번호> --full     (대상 전체, 원본 캡처 포함)
  4) 새 URL 클론 시작:   rdea init <url>  ->  rdea capture  (방법론: ${path.join(DIR, 'tool', 'plugin', 'rdea', 'skills', 'clone-site')})
  5) 작업 올리기:        rdea save <번호>           (먼저 목록만 보여줌, --yes 로 커밋+푸시)
  Claude Code 플러그인: ${path.join(DIR, 'tool', 'plugin', 'rdea')}`);
