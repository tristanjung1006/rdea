// R4: `rdea save` must refuse a public (or unverifiable) push remote BEFORE it commits. Local servers only.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { startServer, tempDir, RDEA } from './lib.mjs';
import { anonymousUrl } from '../lib/public-remote.mjs';

let n = 0, bad = 0;
const check = (name, ok, info = '') => { n++; if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${ok ? '' : `  [${info}]`}`); };
const refs = (code, type) => (q, r) => { r.writeHead(code, { 'content-type': type }); r.end(); };
const S = await startServer({
  '/pub.git/info/refs': refs(200, 'application/x-git-upload-pack-advertisement'), '/priv.git/info/refs': refs(401, 'text/plain'),
  '/gone.git/info/refs': refs(404, 'text/plain'), '/login.git/info/refs': refs(200, 'text/html'),
  '/moved.git/info/refs': (q, r) => { r.writeHead(301, { location: '/pub.git/info/refs?service=git-upload-pack' }); r.end(); },
});
const base = tempDir('r4'); const co = path.join(base, 'co'); const bare = path.join(base, 'bare.git');
const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: co, encoding: 'utf8' });
fs.mkdirSync(path.join(co, 'tool', 'bin'), { recursive: true }); fs.writeFileSync(path.join(co, 'tool', 'bin', 'rdea.mjs'), '');
spawnSync('git', ['init', '-q', '--bare', bare]);
git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'init'); git('remote', 'add', 'origin', bare);
fs.mkdirSync(path.join(co, 'targets', '001-x'), { recursive: true }); fs.writeFileSync(path.join(co, 'targets', '001-x', 'a.md'), 'x');
const id = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '/usr/bin/false', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '' };
const save = (...a) => new Promise((res) => { let out = ''; const p = spawn(process.execPath, [RDEA, 'save', '001', ...a], { env: { ...process.env, ...id, RDEA_HOME: co } }); p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => res({ code, out })); });
const commits = () => +git('rev-list', '--count', 'HEAD').stdout; const staged = () => git('diff', '--cached', '--name-only').stdout.trim();
const refused = async (name, url, re) => { git('remote', 'set-url', 'origin', url); const r = await save('--yes'); check(name, r.code === 4 && re.test(r.out) && commits() === 1 && !staged(), `exit ${r.code} commits ${commits()} ${r.out.slice(-200)}`); };

await refused('public remote: refused, nothing committed', `${S.url}/pub.git`, /R4 공개/);
await refused('renamed (redirected) public remote: refused', `${S.url}/moved.git`, /R4 공개/);
await refused('404: not proven private, refused', `${S.url}/gone.git`, /확인하지 못했/);
await refused('200 login page: not proven private, refused', `${S.url}/login.git`, /확인하지 못했/);
await refused('no answer: refused', 'http://127.0.0.1:9/x.git', /확인하지 못했/);
git('remote', 'set-url', 'origin', `${S.url}/pub.git`);
const d = await save(); check('dry-run on a public remote is refused too', d.code === 4 && /R4/.test(d.out), d.out);
git('remote', 'set-url', 'origin', bare); git('remote', 'set-url', '--push', 'origin', `${S.url}/pub.git`);
const p = await save('--yes'); check('private fetch URL but public push URL: refused', p.code === 4 && commits() === 1, p.out.slice(-200));
git('config', '--unset-all', 'remote.origin.pushurl'); git('remote', 'set-url', 'origin', `${S.url}/priv.git`);
const v = await save(); check('401 remote counts as private: dry-run lists the batch', v.code === 0 && /dry-run/.test(v.out) && !/R4|주의/.test(v.out), v.out);
git('remote', 'set-url', 'origin', bare);
const l = await save('--yes'); check('local remote: committed and pushed', l.code === 0 && commits() === 2, l.out.slice(-200));
const eq = (a, b) => check(`address ${a}`, anonymousUrl(a) === b, String(anonymousUrl(a)));
eq('git@github.com:o/r.git', 'https://github.com/o/r.git'); eq('ssh://git@github.com/o/r.git', 'https://github.com/o/r.git');
eq('https://user:token@github.com/o/r.git', 'https://github.com/o/r.git'); eq('/no/such/repo', undefined);
await S.close();
console.log(`public-remote-test: ${n - bad}/${n} as expected`); process.exit(bad ? 1 : 0);
