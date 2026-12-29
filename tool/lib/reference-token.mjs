import crypto from 'node:crypto';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SEAT_TEXT_RE = /잔여\s*(?:석|좌석|자리|\d)|\d+\s*석(?![가-힣])|남은\s*(?:자리|좌석|\d)|좌석|remaining\s+seats?/i;
export function seatGuard(s) {
  if (!/"remainingSeats":/.test(s)) return { applies: false };
  const exposed = [...s.matchAll(/"exposedRemainingSeats":(null|[^,}\]]+)/g)].map((m) => m[1]).filter((v) => v !== 'null');
  const text = s.replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<style\b[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ');
  const seatText = (text.match(SEAT_TEXT_RE) || [])[0] || null;
  if (exposed.length) return { applies: true, ok: false, reason: `exposedRemainingSeats non-null (${exposed.slice(0, 3).join(',')})` };
  if (seatText) return { applies: true, ok: false, reason: `seat wording in rendered text ("${seatText}")` };
  return { applies: true, ok: true };
}
export const normaliseServed = (s0) => {
  let s = s0.replace(/__CF\$cv\$params=\{r:'[^']*',t:'[^']*'\}/g, "__CF$cv$params={r:'R',t:'T'}").replace(/(\/cdn-cgi\/challenge-platform\/scripts\/jsd\/main\.js\?ray=)[a-f0-9]+/g, '$1RAY');
  // MEASURED 2026-11-20 (/ at 02:44Z vs 05:0xZ, same length, 2 changed chunks): the hub's __NEXT_DATA__ carries
  // react-query "dehydratedAt"/"dataUpdatedAt":<ms> = the server render time (the ONLY 2 differences found) (changes on every re-render/ISR), not content.
  s = s.replace(/"(dehydratedAt|dataUpdatedAt|errorUpdatedAt)":\d+/g, '"$1":0');
  { const g = seatGuard(s); if (g.applies && g.ok) s = s.replace(/"(remainingSeats|totalSeats)":\d+/g, '"$1":0'); }
  if (!/<meta name="generator" content="inblog"/.test(s)) return s;
  const a = s.indexOf('<head>'), b = s.indexOf('</head>');
  if (a < 0 || b < 0) return s;
  const head = s.slice(a + 6, b);
  const tags = head.match(/<title>[^<]*<\/title>|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<[^>]+>/g) || [];
  // MEASURED (disk copy vs a later GET): the RSC flight payload (self.__next_f.push chunks) is streamed in a
  // request-dependent ORDER with request-dependent row ids, so its bytes are not a version signal. The token keeps the
  // rendered markup (body with every <script> element removed) + the sorted head; build identity comes from dpl + css v.
  return s.slice(0, a + 6) + tags.sort().join('') + s.slice(b).replace(/<script\b[\s\S]*?<\/script>/g, '<script/>').replace(/(?:<script\/>\s*)+/g, '<script/>');
  // MEASURED 2026-11-17 05:1xZ: the NUMBER of trailing flight <script> chunks also varies per request (16 vs 15), so a
  // run of removed scripts collapses to one marker.
};
export function referenceToken(html) {
  const s = typeof html === 'string' ? html : '';
  const uniq = (a) => [...new Set(a)].sort();
  const gen = (s.match(/<meta name="generator" content="([^"]+)"/) || [])[1] || null;
  const framerModules = uniq([...s.matchAll(/https:\/\/framerusercontent\.com\/sites\/[A-Za-z0-9]+\/[^"'\s)]+\.mjs/g)].map((m) => m[0]));
  const dpl = uniq([...s.matchAll(/[?&]dpl=(dpl_[A-Za-z0-9]+)/g)].map((m) => m[1]));
  const readerCss = uniq([...s.matchAll(/https:\/\/inblog\.ai\/api\/public\/reader-css\/[a-z-]+\?v=[a-f0-9]+/g)].map((m) => m[0]));
  const nextChunks = uniq([...s.matchAll(/https:\/\/inblog\.ai\/_next\/static\/[^"'\s?]+/g)].map((m) => m[0]));
  const nextBuildId = (s.match(/"buildId":"([^"]+)"/) || [])[1] || null;
  const g = seatGuard(s);
  return { live_seat_guard: g.applies ? (g.ok ? 'normalised' : 'FAILED: ' + g.reason) : null, html_sha256: sha(normaliseServed(s)), generator: gen, next_build_id: nextBuildId, framer_modules: framerModules, inblog_dpl: dpl, inblog_reader_css: readerCss, inblog_next_chunks: nextChunks };
}
/** served-vs-served comparison */
export function tokenDiff(a, b) {
  if (!a || !b) return ['token missing on one side'];
  const out = [];
  for (const [side, t] of [['ref', a], ['live', b]]) if (/^FAILED/.test(t.live_seat_guard || '')) out.push(`LIVE-SEAT GUARD ${side}: ${t.live_seat_guard}`);
  if (a.html_sha256 !== b.html_sha256) out.push(`html_sha256: ${String(a.html_sha256).slice(0, 12)} vs ${String(b.html_sha256).slice(0, 12)}`);
  if (a.generator !== b.generator) out.push(`generator: ${a.generator} vs ${b.generator}`);
  if ((a.next_build_id || null) !== (b.next_build_id || null)) out.push(`next_build_id: ${a.next_build_id} vs ${b.next_build_id}`);
  for (const k of ['framer_modules', 'inblog_dpl', 'inblog_reader_css', 'inblog_next_chunks']) if ((a[k] || []).join(',') !== (b[k] || []).join(',')) out.push(`${k} list differs`);
  return out;
}
/** fail closed: a token with no build stamp at all is not a token */
export function tokenIsEmpty(t) { return !t || !t.html_sha256 || (!t.framer_modules.length && !t.inblog_dpl.length && !t.generator && !t.next_build_id); }
