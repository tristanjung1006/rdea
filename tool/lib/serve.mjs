// rdea (M3): shared `--serve` for report and gallery (moved here from report.mjs unchanged in behaviour).
// M3.3: starts lib/static-server.mjs <dir> detached (was `python3 -m http.server`: HTTP/1.0 + backlog 5 reset connections
// under a burst of image requests), reads the port it printed, confirms
// with lsof that THIS pid listens on 127.0.0.1:<port>, writes <dir>/.<name>-server.pid. It never opens a browser.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function serveDir(dir, name, urlPath) {
  const log = path.join(dir, `.${name}-server.log`);
  fs.writeFileSync(log, '');
  const fd = fs.openSync(log, 'a');
  const child = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'static-server.mjs'), dir], { detached: true, stdio: ['ignore', fd, fd] });
  child.unref();
  const t0 = Date.now(); let port = null;
  while (Date.now() - t0 < 10000 && !port) { const m = /port (\d+)/.exec(fs.readFileSync(log, 'utf8')); if (m) port = +m[1]; else spawnSync('sleep', ['0.2']); }
  if (!port) { try { process.kill(child.pid); } catch {} throw new Error(`서버가 10초 안에 포트를 알리지 않았습니다 (pid ${child.pid}, 로그 ${log})`); }
  // confirm that OUR pid is the one listening on that port (not another process that happens to hold it)
  const ls = spawnSync('lsof', ['-nP', '-a', '-p', String(child.pid), '-iTCP', '-sTCP:LISTEN'], { encoding: 'utf8' });
  if (!new RegExp(`127\\.0\\.0\\.1:${port}\\b`).test(ls.stdout || '')) { try { process.kill(child.pid); } catch {} throw new Error(`pid ${child.pid}가 127.0.0.1:${port}에서 듣고 있지 않습니다 (lsof: ${(ls.stdout || ls.stderr || '').trim().split('\n').pop()})`); }
  fs.writeFileSync(path.join(dir, `.${name}-server.pid`), String(child.pid));
  console.log(`서버: pid ${child.pid}가 127.0.0.1:${port}에서 듣는 것을 lsof로 확인함\n  URL: http://127.0.0.1:${port}/${urlPath}\n  중지: kill ${child.pid}`);
  return { pid: child.pid, port };
}
