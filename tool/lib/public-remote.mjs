// Is a push remote readable by anyone? `rdea save` refuses such a remote: a clone carries the original site's code, copy
// and assets, and a pushed commit stays in the history even after the files are deleted.
// The check asks the host for the repository WITHOUT credentials, as an anonymous `git clone` would. Fails closed: only a
// clear 401 counts as private; no answer, 404 or anything else is "unknown".
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** The anonymous https address of a remote, or null for a repository on this machine, or undefined if not understood. */
export function anonymousUrl(remote, cwd = '.') {
  if (/^file:\/\//i.test(remote)) return null;
  if (/^https?:\/\//i.test(remote)) { const u = new URL(remote); u.username = ''; u.password = ''; u.search = ''; u.hash = ''; return u.href.replace(/\/+$/, ''); }
  const m = /^ssh:\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+)$/i.exec(remote) || (/^[a-z][a-z0-9+.-]*:\/\//i.test(remote) ? null : /^(?:[^@/:]+@)?([^:/]+):(?!\/\/)(.+)$/.exec(remote));
  if (m) {
    // an ssh config alias (Host github-work) hides the real host name
    const g = m[1].startsWith('-') ? null : spawnSync('ssh', ['-G', m[1]], { encoding: 'utf8' });
    const real = (g && g.status === 0 && /^hostname (\S+)$/m.exec(g.stdout) || [])[1] || m[1];
    return `https://${real === 'ssh.github.com' ? 'github.com' : real}/${m[2].replace(/^\/+|\/+$/g, '')}`;
  }
  return fs.existsSync(path.resolve(cwd, remote)) ? null : undefined;
}

/** -> { verdict: 'local' | 'private' | 'public' | 'unknown', why } */
export async function remoteVisibility(remote, cwd) {
  let url; try { url = anonymousUrl(remote, cwd); } catch { url = undefined; }
  if (url === null) return { verdict: 'local', why: '이 컴퓨터 안의 저장소' };
  if (url === undefined) return { verdict: 'unknown', why: '주소를 해석할 수 없음' };
  try {
    const r = await fetch(`${url}/info/refs?service=git-upload-pack`, { headers: { 'user-agent': 'git/2.0 (rdea)' }, signal: AbortSignal.timeout(15000) });
    await r.body?.cancel();
    if (r.status === 200 && /git-upload-pack/.test(r.headers.get('content-type') || '')) return { verdict: 'public', why: '로그인 없이 읽힘' };
    if (r.status === 401) return { verdict: 'private', why: '로그인 필요' };
    return { verdict: 'unknown', why: `HTTP ${r.status}` };
  } catch (e) { return { verdict: 'unknown', why: `확인 요청 실패: ${e.cause?.code || e.name}` }; }
}
