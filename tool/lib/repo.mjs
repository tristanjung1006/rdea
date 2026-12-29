// rdea (M3, new): shared helpers for setup / get / gallery / save — the rdea REPOSITORY (not a clone target).
// Install facts these helpers are built on (measured 2026-12-09):
//   - `GIT_LFS_SKIP_SMUDGE=1 git clone --filter=blob:none --no-checkout --depth 1` + a cone sparse-checkout of the tool
//     folders is fast and small; the repo carries ~20 GB of LFS media, so nothing is fetched until asked for.
//   - `git lfs pull` in a blob:none clone stalls (per-blob fetch storm). Media are materialised instead by deleting the
//     pointer files of the chosen folder and `git checkout -- <dir>` with the LOCAL lfs filter on (materialize()).
//   - A machine may have no global LFS filter, so setup runs `git lfs install --local`.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO = process.env.RDEA_REPO || 'https://github.com/tristanjung1006/rdea.git';
export const DEFAULT_HOME = path.join(os.homedir(), 'rdea');
/** folders every install has (cone mode also brings the repo-root files: package.json, package-lock.json, README.md ...) */
export const BASE_SPARSE = ['tool', 'skills', 'docs', 'gallery'];
/** folders whose LFS media setup materialises (gallery thumbnails) */
export const BASE_MEDIA = ['gallery'];
export const LFS_POINTER_PREFIX = 'version https://git-lfs.github.com/spec/v1';

export function sh(cmd, args, { cwd, env, input, allowFail = false, quiet = true } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...(env || {}) }, input, encoding: 'utf8', maxBuffer: 1 << 30, stdio: quiet ? ['pipe', 'pipe', 'pipe'] : ['pipe', 'inherit', 'inherit'] });
  if (r.error && !allowFail) throw new Error(`${cmd} 실행 실패: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) throw new Error(`${cmd} ${args.join(' ')} 실패 (종료 ${r.status}): ${(r.stderr || '').trim().split('\n').slice(-3).join(' | ')}`);
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
export const git = (cwd, args, o = {}) => sh('git', args, { cwd, ...o });

/** The rdea repo root to act on: --home > RDEA_HOME > the repo this tool lives in > ~/rdea. */
export function resolveHome(flag) {
  if (flag) return path.resolve(flag);
  if (process.env.RDEA_HOME) return path.resolve(process.env.RDEA_HOME);
  const toolDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const r = sh('git', ['rev-parse', '--show-toplevel'], { cwd: toolDir, allowFail: true });
  if (r.code === 0 && fs.existsSync(path.join(r.out, 'tool', 'bin', 'rdea.mjs'))) return r.out;
  return DEFAULT_HOME;
}
export function assertRepo(home) {
  const r = sh('git', ['rev-parse', '--show-toplevel'], { cwd: home, allowFail: true });
  if (!fs.existsSync(home) || r.code !== 0 || path.resolve(r.out) !== fs.realpathSync(home)) throw new Error(`rdea 저장소가 아닙니다: ${home} (먼저 rdea setup)`);
}
export const isSparse = (home) => git(home, ['config', '--bool', 'core.sparseCheckout'], { allowFail: true }).out === 'true';
export function sparseList(home) { return isSparse(home) ? git(home, ['sparse-checkout', 'list']).out.split('\n').filter(Boolean) : null; }
export const isPartial = (home) => !!git(home, ['config', '--get', 'remote.origin.promisor'], { allowFail: true }).out || !!git(home, ['config', '--get', 'extensions.partialclone'], { allowFail: true }).out;

/** Is the file an LFS pointer (not materialised)? */
export function isPointer(p) {
  let fd; try { fd = fs.openSync(p, 'r'); const b = Buffer.alloc(48); const n = fs.readSync(fd, b, 0, 48, 0); return b.toString('utf8', 0, n).startsWith(LFS_POINTER_PREFIX); }
  catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
/** Every regular file under dir (no symlink following), relative to home. */
export function walk(home, dir) {
  const out = []; const root = path.join(home, dir);
  if (!fs.existsSync(root)) return out;
  const st = [root];
  while (st.length) { const d = st.pop(); for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') st.push(p); } else if (e.isFile()) out.push(p); } }
  return out;
}
export function scanPointers(home, dirs) {
  let files = 0, bytes = 0; const pointers = [];
  for (const d of dirs) for (const p of walk(home, d)) { files++; bytes += fs.statSync(p).size; if (isPointer(p)) pointers.push(path.relative(home, p)); }
  return { files, bytes, pointers };
}
/** The measured materialisation: delete the pointer files of the folders, then `git checkout -- <dirs>` with the local
 *  LFS filter on (GIT_LFS_SKIP_SMUDGE removed from the environment). Returns the pointers left afterwards (must be 0). */
export function materialize(home, dirs) {
  const before = scanPointers(home, dirs);
  if (before.pointers.length) {
    for (const p of before.pointers) fs.unlinkSync(path.join(home, p));
    const env = { ...process.env }; delete env.GIT_LFS_SKIP_SMUDGE;
    const r = spawnSync('git', ['checkout', '--', ...dirs], { cwd: home, env, encoding: 'utf8', maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error(`git checkout -- ${dirs.join(' ')} 실패: ${(r.stderr || '').trim().split('\n').slice(-3).join(' | ')}`);
  }
  const after = scanPointers(home, dirs);
  return { replaced: before.pointers.length, ...after };
}
export const fmtBytes = (n) => (n >= 1 << 30 ? (n / (1 << 30)).toFixed(2) + ' GB' : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB');
/** The rdea checkout that contains dir (a git work tree whose top level has tool/bin/rdea.mjs), or null. Works in a sparse clone. */
export function findCheckout(dir) {
  const r = sh('git', ['rev-parse', '--show-toplevel'], { cwd: dir, allowFail: true });
  return r.code === 0 && r.out && fs.existsSync(path.join(r.out, 'tool', 'bin', 'rdea.mjs')) ? r.out : null;
}
/** Target folder names ("NNN-<이름>"): committed = the HEAD tree (complete even in a sparse clone); local = folders under
 *  <home>/targets/ on disk that are not committed yet (a new `rdea init` target before its first `rdea save`). */
export function listTargets(home) {
  const r = git(home, ['ls-tree', '-d', '--name-only', 'HEAD', 'targets/'], { allowFail: true });
  const committed = r.code === 0 ? r.out.split('\n').map((p) => p.replace(/^targets\//, '')).filter((n) => /^\d{3}-/.test(n)) : [];
  const td = path.join(home, 'targets'); const cs = new Set(committed);
  const local = fs.existsSync(td) ? fs.readdirSync(td, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d{3}-/.test(e.name) && !cs.has(e.name)).map((e) => e.name) : [];
  return { committed, local };
}
/** Next target number: 1 + the highest NNN among committed and local target folders. */
export function nextTargetNumber(home) {
  const { committed, local } = listTargets(home);
  const nums = [...committed, ...local].map((n) => +n.slice(0, 3)).filter(Number.isFinite);
  return (nums.length ? Math.max(...nums) : 0) + 1;
}
export function resolveTarget(home, id) {
  const { committed, local } = listTargets(home);
  const names = [...committed, ...local];
  const exact = names.find((n) => n === id); if (exact) return exact;
  const m = names.filter((n) => n.startsWith(id.endsWith('-') ? id : id + '-') || n.split('-')[0] === id);
  if (m.length === 1) return m[0];
  throw new Error(m.length ? `대상이 여러 개입니다: ${m.join(', ')}` : `대상을 찾을 수 없습니다: ${id} (targets/ 아래 ${names.length}개 중)`);
}
/** Fetch many blobs in ONE round trip (a partial clone would otherwise fetch them one by one, lazily). */
export function prefetchBlobs(home, oids) {
  if (!oids.length || !isPartial(home)) return 0;
  const missing = oids.filter((o) => sh('git', ['cat-file', '-e', o], { cwd: home, env: { GIT_NO_LAZY_FETCH: '1' }, allowFail: true }).code !== 0);
  if (!missing.length) return 0;
  git(home, ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', 'origin', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', '--stdin'], { input: missing.join('\n') + '\n' });
  return missing.length;
}
