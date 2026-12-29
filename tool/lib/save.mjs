import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, resolveHome, assertRepo, resolveTarget, fmtBytes, isSparse, sparseList } from './repo.mjs';
import { remoteVisibility } from './public-remote.mjs';

const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const valued = new Set(['home', 'remote', 'batch-mb', 'message']);
const id = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && valued.has(argv[i - 1].slice(2))));
const YES = argv.includes('--yes');
const REMOTE = opt('remote', 'origin');
const BATCH = Math.round(+opt('batch-mb', 1024) * 1024 * 1024);
const HARD = 2 * 1024 * 1024 * 1024;
const die = (m, c = 2) => { console.error('rdea save: ' + m); process.exit(c); };
if (!id) die('대상 번호가 필요합니다. 예: rdea save 001');
if (!(BATCH > 0) || BATCH >= HARD) die(`--batch-mb 는 0보다 크고 2048보다 작아야 합니다: ${opt('batch-mb')}`);
const HOME = resolveHome(opt('home'));
try { assertRepo(HOME); } catch (e) { die(e.message); }
let name; try { name = resolveTarget(HOME, id); } catch (e) { die(e.message); }
const T = `targets/${name}`;

const branch = git(HOME, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true }).out;
if (!branch) die('HEAD가 브랜치에 있지 않습니다 (detached). 브랜치를 체크아웃한 뒤 다시 실행하세요.');
const remoteUrl = git(HOME, ['remote', 'get-url', REMOTE], { allowFail: true }).out;
if (!remoteUrl) die(`remote가 없습니다: ${REMOTE}`);
// R4: before anything is staged, every push address must be a private (or local) repository. There is no override.
for (const u of git(HOME, ['remote', 'get-url', '--push', '--all', REMOTE]).out.split('\n').filter(Boolean)) {
  const v = await remoteVisibility(u, HOME); const shown = u.replace(/\/\/[^/@]*@/, '//');
  if (v.verdict === 'public') die(`거부: R4 공개 저장소에는 클론을 올릴 수 없습니다 (${shown}, ${v.why}). 커밋도 하지 않았습니다. 비공개 저장소로 바꾸세요: git remote set-url ${REMOTE} <비공개 저장소>`, 4);
  if (v.verdict === 'unknown') {
    if (YES) die(`거부: R4 비공개 저장소인지 확인하지 못했습니다 (${shown}, ${v.why}). 커밋도 하지 않았습니다. 네트워크와 주소를 확인한 뒤 다시 실행하세요.`, 4);
    console.log(`(주의) 비공개 저장소인지 확인하지 못했습니다 (${shown}, ${v.why}). 이 상태에서는 --yes 가 거부됩니다.`);
  }
}
if (git(HOME, ['diff', '--cached', '--quiet'], { allowFail: true }).code !== 0) die('이미 스테이징된 변경이 있습니다. 같이 커밋되지 않도록 먼저 정리하세요 (git restore --staged <파일>).');

// ---- changed files (porcelain v1 -z, no rename pairing: a rename is a delete + an add) ----------------------------------
const st = spawnSync('git', ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', T], { cwd: HOME, maxBuffer: 1 << 30 });
if (st.status !== 0) die('git status 실패: ' + String(st.stderr));
const changes = String(st.stdout).split('\0').filter(Boolean).map((e) => ({ xy: e.slice(0, 2), p: e.slice(3) }));
if (!changes.length) { console.log(`${T}: 바뀐 파일이 없습니다. 할 일 없음.`); process.exit(0); }
const other = String(spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: HOME }).stdout).split('\n').filter((l) => l && !l.slice(3).startsWith(T + '/')).length;

const MEDIA = /\.(png|jpe?g|webp|gif|avif|ico|bmp|tiff?|heic|mp4|webm|mov|m4v|mp3|wav|ogg|pdf|woff2?|ttf|otf|eot|glb|gltf|bin|zip|gz|tgz|7z|psd|sketch|fig)$/i;
const looksBinary = (abs) => { if (MEDIA.test(abs)) return true; let fd; try { fd = fs.openSync(abs, 'r'); const b = Buffer.alloc(8000); const n = fs.readSync(fd, b, 0, 8000, 0); return b.subarray(0, n).includes(0); } finally { if (fd !== undefined) fs.closeSync(fd); } };
const tracked = new Set(git(HOME, ['ls-files', '-z', '--', T]).out.split('\0').filter(Boolean));
const files = changes.map(({ xy, p }) => { const abs = path.join(HOME, p); const exists = fs.existsSync(abs) && fs.lstatSync(abs).isFile(); return { p, xy, del: !fs.existsSync(abs), size: exists ? fs.statSync(abs).size : 0, bin: exists ? looksBinary(abs) : false, isNew: !tracked.has(p) }; });
// .gitattributes filter for every path (one call)
const ca = spawnSync('git', ['check-attr', '-z', '--stdin', 'filter'], { cwd: HOME, input: files.map((f) => f.p).join('\0') + '\0', maxBuffer: 1 << 30 });
const parts = String(ca.stdout).split('\0'); const filterOf = {};
for (let i = 0; i + 2 < parts.length; i += 3) filterOf[parts[i]] = parts[i + 2];

const refusals = [];
const VER = `${T}/verification/`;
for (const f of files) {
  if (f.del) continue;
  if (f.bin && filterOf[f.p] !== 'lfs') refusals.push(`R1 바이너리가 LFS 추적이 아님 (filter=${filterOf[f.p] || 'unspecified'}): ${f.p}  -> .gitattributes에 확장자를 추가하거나 파일을 빼세요`);
  if (f.size > HARD) refusals.push(`R3 2 GB 초과 파일 (${fmtBytes(f.size)}): ${f.p}`);
  if (f.isNew && f.p.startsWith(VER)) {
    const rel = f.p.slice(VER.length); const inSub = rel.includes('/');
    if (/(^|\/)\.immutable-cache\//.test(rel)) refusals.push(`R2 verification/의 캡처 캐시: ${f.p}`);
    else if (f.bin) refusals.push(`R2 verification/에 캡처 산출물(미디어/바이너리): ${f.p}`);
    else if (inSub && /\.(html?|css|json|txt|log|ndjson|jsonl)$/i.test(rel)) refusals.push(`R2 verification/ 하위 폴더의 캡처 산출물: ${f.p}`);
  }
}
const total = files.reduce((a, f) => a + f.size, 0);
console.log(`${T}: 변경 ${files.length}개 (새 파일 ${files.filter((f) => f.isNew).length}, 삭제 ${files.filter((f) => f.del).length}), 원본 크기 ${fmtBytes(total)}, LFS 대상 ${files.filter((f) => filterOf[f.p] === 'lfs').length}개`);
console.log(`브랜치 ${branch} -> ${REMOTE} (${remoteUrl})`);
if (other) console.log(`(참고) ${T} 밖의 변경 ${other}개는 건드리지 않습니다.`);
if (refusals.length) { console.error(`\n거부: ${refusals.length}건\n  ${refusals.slice(0, 30).join('\n  ')}${refusals.length > 30 ? `\n  ... 외 ${refusals.length - 30}건` : ''}`); process.exit(4); }

// ---- batches -----------------------------------------------------------------------------------------------------------
files.sort((a, b) => (a.p < b.p ? -1 : 1));
const batches = []; let cur = null;
for (const f of files) { if (!cur || (cur.bytes + f.size > BATCH && cur.files.length)) batches.push((cur = { files: [], bytes: 0 })); cur.files.push(f); cur.bytes += f.size; }
console.log(`\n배치 ${batches.length}개 (한도 ${fmtBytes(BATCH)}):`);
batches.forEach((b, i) => console.log(`  ${i + 1}/${batches.length}: 파일 ${b.files.length}개, ${fmtBytes(b.bytes)}  (${b.files[0].p} .. ${b.files[b.files.length - 1].p})`));
if (!YES) { console.log('\ndry-run: 아무것도 커밋/푸시하지 않았습니다. 실행하려면 --yes'); process.exit(0); }

// rdea 2026-12-14: a target made by `rdea init` in a sparse install is outside the sparse-checkout cone, and `git add`
// refuses such paths (measured: "paths ... outside of your sparse-checkout definition", exit 1). Add the target folder to
// the cone first (as `rdea get` does; no tracked files there yet, so nothing is fetched or removed). Also keeps the folder
// on disk after the commit (a later checkout/pull would otherwise apply the cone and drop it from the working tree).
if (isSparse(HOME)) {
  const cur = sparseList(HOME);
  if (!cur.some((c) => T === c || T.startsWith(c + '/'))) { git(HOME, ['sparse-checkout', 'add', T], { env: { GIT_LFS_SKIP_SMUDGE: '1' } }); console.log(`sparse-checkout에 추가: ${T}`); }
}
const msg = opt('message', `rdea save ${name}`);
for (const [i, b] of batches.entries()) {
  const t0 = Date.now();
  const add = spawnSync('git', ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { cwd: HOME, input: b.files.map((f) => f.p).join('\0') + '\0', encoding: 'utf8' });
  if (add.status !== 0) die(`git add 실패 (배치 ${i + 1}): ${add.stderr}`, 1);
  git(HOME, ['commit', '-q', '-m', `${msg} (${i + 1}/${batches.length})`]);
  const sha = git(HOME, ['rev-parse', '--short', 'HEAD']).out;
  const push = spawnSync('git', ['push', REMOTE, `HEAD:refs/heads/${branch}`], { cwd: HOME, encoding: 'utf8' });
  if (push.status !== 0) die(`푸시 실패 (배치 ${i + 1}/${batches.length}, 커밋 ${sha}는 로컬에 남음): ${(push.stderr || '').trim().split('\n').slice(-3).join(' | ')}`, 1);
  console.log(`  배치 ${i + 1}/${batches.length}: 커밋 ${sha} 푸시 완료 (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`완료: ${batches.length}개 커밋을 ${REMOTE}/${branch}에 푸시했습니다.`);
