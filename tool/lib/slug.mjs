import crypto from 'node:crypto';
export const slugOf = (p) => {
  if (p === '/') return 'home';
  let d = p; try { d = decodeURIComponent(p); } catch {}
  if (/^[\x20-\x7e]*$/.test(d) && !/[?#%]/.test(d) && d.length <= 120) return d.replace(/^\//, '').replace(/\/$/, '').replace(/[^A-Za-z0-9._-]+/g, '__');
  // per segment keep only ascii word tokens ('-'-joined, max 40 chars), so a Korean title reads as e.g. blog__ai-rag__<hash>
  const segs = d.replace(/^\//, '').replace(/\/$/, '').split(/[/?]/).map((g) => (g.match(/[A-Za-z0-9]+/g) || []).join('-').slice(0, 40) || 'x');
  return segs.join('__') + '__' + crypto.createHash('sha256').update(p).digest('hex').slice(0, 10);
};
// Tracking parameters are never part of a route (and the guard refuses to send them).
export const TRACKING_RE = /^(?:amp;)?(utm_[a-z]+|fbclid|gclid|gbraid|wbraid|msclkid|igshid|_gl|ref)$/i;
export const normRoute = (href, base) => {
  const u = new URL(String(href).replace(/&amp;/g, '&'), base); u.hash = '';
  const dropped = [];
  for (const k of [...u.searchParams.keys()]) if (TRACKING_RE.test(k)) { dropped.push(k); u.searchParams.delete(k); }
  let p = u.pathname; if (p.length > 1 && p.endsWith('/')) p = p; // trailing slash KEPT (identity is what the server sees)
  return { u, path: p + (u.search || ''), dropped };
};
