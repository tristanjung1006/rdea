import fs from 'node:fs';
import path from 'node:path';
import { getTarget } from './target.mjs';

// rdea: the flag directory was a hardcoded absolute path; now <target>/verification (BREAKER_DIR still overrides)
const DIR = process.env.BREAKER_DIR || path.join(getTarget().ROOT, 'verification');
export const FLAG = path.join(DIR, 'RATE-BREAKER-TRIPPED.json');
const LOG = path.join(DIR, 'rate-breaker-trips.jsonl');
const WINDOW_MS = 60000, MAX_5XX = 3;
const recent5xx = [];

export function assertNotTripped(where = '') {
  if (fs.existsSync(FLAG)) {
    const e = new Error(`RATE BREAKER TRIPPED earlier (${FLAG}); refusing live request ${where}. Read the incident, then delete the flag by hand.`);
    e.breaker = true; throw e;
  }
}

function trip(reason, status, url, label) {
  const rec = { at: new Date().toISOString(), pid: process.pid, argv: process.argv.slice(1).join(' ').slice(0, 200), reason, status, url: String(url).slice(0, 200), label, recent_5xx: recent5xx.slice() };
  try { fs.appendFileSync(LOG, JSON.stringify(rec) + '\n'); } catch {}
  try { if (!fs.existsSync(FLAG)) fs.writeFileSync(FLAG, JSON.stringify(rec, null, 1)); } catch {}
  console.error('RATE BREAKER TRIPPED: ' + JSON.stringify(rec));
  process.exit(75);
}

export function noteStatus(status, url, label = '') {
  if (status === 429) return trip('HTTP 429', status, url, label);
  if (status >= 500) {
    const now = Date.now();
    recent5xx.push({ t: now, status, url: String(url).slice(0, 160) });
    while (recent5xx.length && now - recent5xx[0].t > WINDOW_MS) recent5xx.shift();
    if (recent5xx.length >= MAX_5XX) return trip(`${recent5xx.length} x HTTP>=500 within ${WINDOW_MS / 1000}s`, status, url, label);
  }
}
