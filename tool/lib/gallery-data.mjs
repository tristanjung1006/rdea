// rdea (M3.2): shared by gallery.mjs (build) and gallery-refresh.mjs (live thumbnails): the target list, each target's
// original-site URL and its committed thumbnail. URL rules unchanged from M3 gallery.mjs:
//   rdea.config.json | verification/capture-config.json | source/route-scope.json, first of URL_KEYS (non-local)
//   else the first non-local http(s) URL in README.md / source/notes.md / COMPARE.md / ARTIFACT.md (guess: true)
// gallery/url-overrides.json (read from the working tree) wins over the target files.
// Committed files are read from git (works in a sparse partial clone; blobs prefetched in ONE round trip).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { domainToUnicode } from 'node:url';
import { git, isPointer, prefetchBlobs } from './repo.mjs';

export const CACHE = path.join(os.homedir(), '.cache', 'rdea', 'gallery');
const CONFIGS = ['rdea.config.json', 'verification/capture-config.json', 'source/route-scope.json'];
// the original-site URL key changed across the repo's eras (all seen on disk 2026-12-10); local_url / LOCAL_URL / local are never used
const URL_KEYS = ['reference_url', 'origin', 'live_url', 'origin_live', 'REF_URL', 'source_url', 'seed', 'url', 'base_url'];
const PROSE = ['README.md', 'source/notes.md', 'COMPARE.md', 'ARTIFACT.md'];
export const isLocal = (u) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(u);

export function targetIds(HOME) {
  return git(HOME, ['ls-tree', '-d', '--name-only', 'HEAD', 'targets/']).out.split('\n').map((p) => p.replace(/^targets\//, '')).filter((n) => /^\d{3}-/.test(n));
}

/** [{ id, url: {url, from, guess} | null, gone: {previous_url, checked_on, reason} | null, repoThumb: abs path | null }] */
export function loadTargets(HOME) {
  const ids = targetIds(HOME);
  const wanted = ids.flatMap((id) => [...CONFIGS, ...PROSE].map((f) => `targets/${id}/${f}`));
  const oidOf = {};
  for (let i = 0; i < wanted.length; i += 200) for (const l of git(HOME, ['ls-tree', 'HEAD', '--', ...wanted.slice(i, i + 200)]).out.split('\n').filter(Boolean)) { const [meta, p] = l.split('\t'); oidOf[p] = meta.split(' ')[2]; }
  prefetchBlobs(HOME, Object.values(oidOf));
  const blob = {};
  const oids = [...new Set(Object.values(oidOf))];
  if (oids.length) {
    const r = spawnSync('git', ['cat-file', '--batch'], { cwd: HOME, input: oids.join('\n') + '\n', maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error('git cat-file 실패: ' + String(r.stderr));
    const buf = r.stdout; let pos = 0;
    for (let k = 0; k < oids.length; k++) {
      const nl = buf.indexOf(10, pos); const hdr = buf.subarray(pos, nl).toString('utf8').split(' ');
      if (hdr[1] === 'missing') { pos = nl + 1; continue; }
      const n = +hdr[2]; blob[hdr[0]] = buf.subarray(nl + 1, nl + 1 + n).toString('utf8'); pos = nl + 1 + n + 1;
    }
  }
  const read = (id, f) => { const o = oidOf[`targets/${id}/${f}`]; return o ? blob[o] : null; };
  const urlOf = (id) => {
    for (const f of CONFIGS) { const t = read(id, f); if (!t) continue; let c; try { c = JSON.parse(t); } catch { continue; } for (const k of URL_KEYS) if (typeof c[k] === 'string' && /^https?:\/\//.test(c[k]) && !isLocal(c[k])) return { url: c[k], from: `${f}#${k}`, guess: false }; }
    for (const f of PROSE) { const t = read(id, f); const u = t && (t.match(/https?:\/\/[^\s)>\]`"'<]+/g) || []).map((x) => x.replace(/[.,;:*_]+$/, '')).find((x) => !isLocal(x)); if (u) return { url: u, from: `${f}의 첫 URL`, guess: true }; }
    return null;
  };
  // gallery/url-overrides.json (M3.3): durable, dated gallery-only URL changes; the frozen targets/ files are not edited
  let OV = {}; try { OV = JSON.parse(fs.readFileSync(path.join(HOME, 'gallery', 'url-overrides.json'), 'utf8')); } catch {}
  const ovOf = (id) => { const o = OV[id]; return o && typeof o.url === 'string' && /^https?:\/\//.test(o.url) ? { url: o.url, from: `gallery/url-overrides.json (${o.changed_on || '?'}; 이전 ${o.previous_url || '?'})`, guess: false, override: true } : null; };
  const THUMBS = path.join(HOME, 'gallery', 'thumbs');
  const files = fs.existsSync(THUMBS) ? fs.readdirSync(THUMBS) : [];
  return ids.map((id) => {
    const f = files.find((n) => n.startsWith(id + '.') && /\.(webp|png|jpe?g)$/i.test(n));
    const p = f ? path.join(THUMBS, f) : null;
    const o = OV[id];
    // status "gone" (M3.4): no live URL any more. url = null (card not clickable, refresh skips it unless --include-gone);
    // the gallery shows the last good COMMITTED thumbnail, never a refresh capture taken after the site went away.
    const gone = o && o.status === 'gone' ? { previous_url: o.previous_url || null, checked_on: o.checked_on || null, reason: o.reason || null } : null;
    return { id, url: gone ? null : (ovOf(id) || urlOf(id)), gone, repoThumb: p && !isPointer(p) ? p : null };
  });
}

/** Short display name: the site's own domain (no www.); for a code host (github.com/...) the repo path is kept. */
export function siteName(u) {
  try {
    const U = new URL(u); const h = (domainToUnicode(U.hostname) || U.hostname).replace(/^www\./, '');   // punycode -> the name people read
    if (/^(github\.com|gitlab\.com)$/.test(h)) return h + U.pathname.replace(/\/+$/, '');
    return h;
  } catch { return u; }
}
/** Registrable-ish site of a hostname (for "redirected to a different site"): last 2 labels, or 3 for ccTLD second levels. */
export function siteOf(host) {
  const L = String(host).toLowerCase().replace(/^www\./, '').split('.');
  if (L.length >= 3 && L[L.length - 1].length === 2 && /^(co|com|ac|or|go|ne|re|org|net|gov|edu)$/.test(L[L.length - 2])) return L.slice(-3).join('.');
  return L.slice(-2).join('.');
}
