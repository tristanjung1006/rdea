// rdea (M3.3): tiny read-only static file server for `--serve` (report, gallery). Replaces `python3 -m http.server`, which
// speaks HTTP/1.0 (one TCP connection per file) with a listen backlog of 5: a page with ~60 images overflowed the backlog and
// the kernel reset connections (measured 2026-12-10: 5 of 20 cold loads had broken images, ERR_CONNECTION_RESET).
// This server: HTTP/1.1 keep-alive, listen backlog 511, 127.0.0.1 only, port 0, GET/HEAD only, no directory listing,
// no path outside the served directory (also through symlinks). Prints "port <n>" once listening.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = fs.realpathSync(path.resolve(process.argv[2] || '.'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2' };
const send = (res, code, msg) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(msg) }); res.end(msg); };

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  let rel; try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'bad request'); }
  let p = path.resolve(ROOT, '.' + rel);
  try {
    if (fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    p = fs.realpathSync(p);
  } catch { return send(res, 404, 'not found'); }
  if (p !== ROOT && !p.startsWith(ROOT + path.sep)) return send(res, 403, 'forbidden');
  let st; try { st = fs.statSync(p); } catch { return send(res, 404, 'not found'); }
  if (!st.isFile()) return send(res, 404, 'not found');
  res.writeHead(200, { 'content-type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(p).on('error', () => res.destroy()).pipe(res);
});
server.keepAliveTimeout = 30000;
server.listen({ host: '127.0.0.1', port: 0, backlog: 511 }, () => console.log(`port ${server.address().port}`));
