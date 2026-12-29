// rdea tests: shared helpers. Everything is local: servers bind 127.0.0.1, targets are temp folders, browsers run with a
// DNS sinkhole (only 127.0.0.1/localhost resolve) unless a test maps its own .test names to 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RDEA = path.join(TOOL, 'bin', 'rdea.mjs');
export const GUARD_URL = 'file://' + path.join(TOOL, 'lib', 'guard.mjs');
export const NET_URL = 'file://' + path.join(TOOL, 'lib', 'net.mjs');
export const SINKHOLE = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost';

/** A logging HTTP server. pages: { '/path': html | (req, res, srv) => void }. Unknown paths: 200 text "ok". */
export function startServer(pages = {}) {
  const log = [];
  const srv = http.createServer((req, res) => {
    log.push({ method: req.method, url: req.url, host: req.headers.host, at: Date.now() });
    const p = req.url.split('?')[0];
    const h = pages[p];
    if (typeof h === 'function') return h(req, res, srv);
    if (typeof h === 'string') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(h); }
    res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end('ok');
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, log, port: srv.address().port, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((c) => { srv.closeAllConnections?.(); srv.close(() => c()); }) })));
}

export function tempDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), `rdea-${prefix}-`)); }

/** Minimal valid target config (rdea.config.json). */
export function makeTarget(dir, { reference, local = 'http://localhost:4999/', routes = ['/'], allow = [{ host: '127.0.0.1', why: 'local test server' }], extra = {} } = {}) {
  fs.mkdirSync(path.join(dir, 'verification'), { recursive: true });
  const L = new URL(local);
  const cfg = {
    target: 't-' + path.basename(dir), reference_url: reference, local_url: local, local_port: +L.port || 80, routes,
    breakpoints: [{ name: 'desktop', width: 1000, height: 700 }],
    settle_contract: { date_pin: { instant: '2026-11-16T03:00:00Z' }, route_pins: {} },
    network_guard: { allow_hosts: allow },
    ...extra,
  };
  fs.writeFileSync(path.join(dir, 'rdea.config.json'), JSON.stringify(cfg, null, 1));
  return dir;
}

/** Run a node process; resolves { code, signal, out }. */
export function run(args, { env = {}, cwd, timeout = 600000 } = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch {} }, timeout);
    c.on('exit', (code, signal) => { clearTimeout(t); resolve({ code, signal, out }); });
  });
}

/** Run an inline ES module (code string) as a child with the given env. */
export const runCode = (code, opts) => run(['--input-type=module', '-e', code], opts);

export function reporter(name) {
  const rows = [];
  return {
    check(label, ok, detail = '') { rows.push({ label, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? '  [' + String(detail).replace(/\s+/g, ' ').slice(0, 220) + ']' : ''}`); },
    done() { const f = rows.filter((r) => !r.ok).length; console.log(`${name}: ${rows.length - f}/${rows.length} as expected`); process.exit(f ? 1 : 0); },
  };
}
