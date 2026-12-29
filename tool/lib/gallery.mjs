// rdea (M3.2 redesign): `rdea gallery [--refresh [--only id,..]] [--out <file>] [--serve]`
// Builds one quiet page: a grid of cards, each = first-screen thumbnail + the site's own name (its domain). Clicking a card
// opens the ORIGINAL live site in a new tab. A target with no known original URL shows "URL 없음" and is not clickable;
// a target marked gone in gallery/url-overrides.json shows its last good committed thumbnail + "원본 사이트 없음", not clickable.
// Nothing else is on the page (no commands, status, provenance, counts, flags).
// Thumbnail per target: <cache>/thumbs/<id>.png from `--refresh` (kept even when the last refresh was stale), else the
// committed gallery/thumbs/<id>.*. A small display copy (720 px wide) is written next to index.html in img/
// (cwebp if installed, else macOS sips JPEG, else the original file), so the page is self-contained:
// CSP default-src 'none'; img-src 'self' data:; no scripts. Default output: ~/.cache/rdea/gallery/index.html.
// --refresh runs lib/gallery-refresh.mjs first (its own process: the gallery guard mode is entry-locked to that file).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveHome, assertRepo, fmtBytes } from './repo.mjs';
import { loadTargets, CACHE, siteName } from './gallery-data.mjs';
import { serveDir } from './serve.mjs';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
const HOME = resolveHome(opt('home'));
try { assertRepo(HOME); } catch (e) { console.error('rdea gallery: ' + e.message); process.exit(2); }
const CDIR = path.resolve(opt('cache') || CACHE);
const OUT = path.resolve(opt('out') || path.join(CACHE, 'index.html'));
const ODIR = path.dirname(OUT);
const LIB = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (argv.includes('--refresh')) {
  const args = [path.join(LIB, 'gallery-refresh.mjs'), '--home', HOME, '--cache', CDIR, ...(opt('only') ? ['--only', opt('only')] : []), ...['--settle-animations', '--include-gone'].filter((f) => argv.includes(f))];
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`rdea gallery: 새로고침이 종료 코드 ${r.status}로 끝났습니다. 갤러리는 만들지 않습니다.`); process.exit(r.status || 1); }
}

const has = (cmd) => spawnSync('/bin/sh', ['-c', `command -v ${cmd}`]).status === 0;
const CONV = has('cwebp') ? 'cwebp' : has('sips') ? 'sips' : null;
const IMG = path.join(ODIR, 'img');
fs.mkdirSync(IMG, { recursive: true });
for (const f of fs.readdirSync(IMG)) fs.unlinkSync(path.join(IMG, f));    // no stale display copies
function displayCopy(src, id) {
  if (CONV === 'cwebp') { const dst = path.join(IMG, id + '.webp'); if (spawnSync('cwebp', ['-quiet', '-q', '80', '-resize', '720', '0', src, '-o', dst]).status === 0) return dst; }
  if (CONV === 'sips') { const dst = path.join(IMG, id + '.jpg'); if (spawnSync('sips', ['-Z', '720', '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', src, '--out', dst]).status === 0 && fs.existsSync(dst)) return dst; }
  const dst = path.join(IMG, id + path.extname(src)); fs.copyFileSync(src, dst); return dst;
}

const cards = loadTargets(HOME).map((t) => {
  const fresh = path.join(CDIR, 'thumbs', t.id + '.png');
  const src = t.gone ? t.repoThumb : fs.existsSync(fresh) ? fresh : t.repoThumb;   // gone: last good committed thumbnail only
  const img = src ? path.relative(ODIR, displayCopy(src, t.id)).split(path.sep).join('/') : null;
  const name = t.url ? siteName(t.url.url) : t.gone && t.gone.previous_url ? siteName(t.gone.previous_url) : t.id.replace(/^\d{3}-/, '');
  return { id: t.id, url: t.url && t.url.url, gone: !!t.gone, name, img, from: src === fresh ? 'refresh' : src ? 'repo' : 'none' };
});

const pic = (c) => (c.img ? `<img src="${esc(c.img)}" alt="" width="720" height="450">` : '<span class="none"></span>');
const card = (c) => c.url
  ? `<a class="card" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer"><div class="th">${pic(c)}</div><div class="nm">${esc(c.name)}</div></a>`
  : `<div class="card off"><div class="th">${pic(c)}</div><div class="nm">${esc(c.name)}${c.gone ? '' : '<span class="nu">URL 없음</span>'}</div>${c.gone ? '<div class="gn">원본 사이트 없음</div>' : ''}</div>`;
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><title>rdea 갤러리</title><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:14px/1.4 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:28px 20px;padding:32px;max-width:1680px;margin:0 auto}
.card{display:block;color:inherit;text-decoration:none}
.th{aspect-ratio:16/10;overflow:hidden;border-radius:8px;background:#f2f2f2;box-shadow:inset 0 0 0 1px #0000000f}
.th img{display:block;width:100%;height:100%;object-fit:cover;object-position:top center}
a.card .th{transition:box-shadow .15s}a.card:hover .th{box-shadow:0 2px 14px #0000001f}
.nm{margin-top:9px;font-size:13.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nu{margin-left:8px;font-weight:400;color:#999}
.gn{margin-top:2px;font-size:12.5px;color:#999}
</style></head><body><main>
${cards.map(card).join('\n')}
</main></body></html>`;
fs.writeFileSync(OUT, html);
const by = (k) => cards.filter((c) => c.from === k).length;
console.log(`gallery: ${OUT} (${fmtBytes(fs.statSync(OUT).size)}, 이미지 ${fs.readdirSync(IMG).length}개 in img/, 변환 ${CONV || '없음(원본 복사)'})\n  카드 ${cards.length}개: 새로고침 썸네일 ${by('refresh')}, 저장소 썸네일 ${by('repo')}, 썸네일 없음 ${by('none')}, URL 없음 ${cards.filter((c) => !c.url && !c.gone).length}, 원본 사이트 없음 ${cards.filter((c) => c.gone).length}`);
if (argv.includes('--serve')) { try { serveDir(ODIR, 'gallery', path.basename(OUT)); } catch (e) { console.error('rdea gallery: ' + e.message); process.exit(1); } }
