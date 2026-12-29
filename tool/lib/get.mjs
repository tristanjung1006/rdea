import fs from 'node:fs';
import path from 'node:path';
import { git, resolveHome, assertRepo, resolveTarget, listTargets, isSparse, sparseList, materialize, fmtBytes } from './repo.mjs';

const argv = process.argv.slice(2);
const FULL = argv.includes('--full');
const hi = argv.indexOf('--home');
const HOME = resolveHome(hi >= 0 ? argv[hi + 1] : null);
const id = argv.find((a, i) => !a.startsWith('--') && !(hi >= 0 && i === hi + 1));
if (!id) { console.error('rdea get: 대상 번호가 필요합니다. 예: rdea get 001'); process.exit(2); }
try { assertRepo(HOME); } catch (e) { console.error('rdea get: ' + e.message); process.exit(2); }
const t0 = Date.now();
let name; try { name = resolveTarget(HOME, id); } catch (e) { console.error('rdea get: ' + e.message); process.exit(2); }
const T = `targets/${name}`;
// rdea 2026-12-14: a local target not committed yet (made by `rdea init` in this checkout) is already on disk; nothing to fetch.
if (!listTargets(HOME).committed.includes(name)) { console.log(`rdea get: ${T} 는 아직 커밋되지 않은 로컬 대상입니다. 이미 ${path.join(HOME, T)} 에 있어서 받을 것이 없습니다 (올리기: rdea save ${name.slice(0, 3)}).`); process.exit(0); }
const treeExists = (p) => git(HOME, ['cat-file', '-e', `HEAD:${p}`], { allowFail: true }).code === 0;

// ---- which folders ---------------------------------------------------------------------------------------------------
let dirs;
if (FULL) dirs = [T];
else {
  if (!treeExists(`${T}/site`)) { console.error(`rdea get: ${T}/site 가 없습니다. 사이트가 없는 대상은 --full 로 받으세요.`); process.exit(2); }
  dirs = [`${T}/site`];
  const links = git(HOME, ['ls-files', '-s', '--', `${T}/site`]).out.split('\n').filter((l) => l.startsWith('120000 ')).map((l) => { const [meta, p] = l.split('\t'); return { oid: meta.split(' ')[1], p }; });
  for (const { oid, p } of links) {
    const to = git(HOME, ['cat-file', '-p', oid]).out;                       // symlink blob = its target text
    const abs = path.posix.normalize(path.posix.join(path.posix.dirname(p), to));
    if (abs.startsWith(`${T}/site/`) || abs.startsWith('..')) continue;
    if (!treeExists(abs)) { console.log(`  (참고) ${p} -> ${to}: 대상 ${abs} 가 저장소에 없습니다`); continue; }
    if (!dirs.includes(abs)) { dirs.push(abs); console.log(`  site가 읽는 폴더: ${p} -> ${to}  =>  ${abs}`); }
  }
}
// listed but not present in the sparse set -> add (cone mode: directories only; the set is only ever extended)
if (isSparse(HOME)) {
  const cur = sparseList(HOME);
  const covered = (d) => cur.some((c) => d === c || d.startsWith(c + '/'));
  const add = dirs.filter((d) => !covered(d));
  if (add.length) { git(HOME, ['sparse-checkout', 'add', ...add], { env: { GIT_LFS_SKIP_SMUDGE: '1' } }); console.log(`sparse-checkout에 추가: ${add.join(' ')}`); }
  else console.log('이미 sparse-checkout에 있습니다.');
} else console.log('전체 체크아웃 저장소입니다 (sparse 아님): 폴더는 이미 있고, 포인터만 확인합니다.');

const m = materialize(HOME, dirs);
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n${name}${FULL ? ' (--full)' : ''}: ${dirs.join(', ')}`);
console.log(`  파일 ${m.files}개, ${fmtBytes(m.bytes)}, 이번에 받은 LFS ${m.replaced}개, ${secs} s`);
console.log(`  남은 LFS 포인터: ${m.pointers.length}개${m.pointers.length ? ' — ' + m.pointers.slice(0, 5).join(', ') : ''}`);
if (!FULL && fs.existsSync(path.join(HOME, T, 'site', 'package.json'))) console.log(`  다음: cd ${path.join(HOME, T, 'site')} && npm install && npm run build && npm start`);
process.exit(m.pointers.length ? 1 : 0);
