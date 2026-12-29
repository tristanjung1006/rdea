export const CORE_SRC = `function __modelCore(api) {
  const vk = (n) => api.kids(n).flatMap((c) => api.skip(c) ? [] : api.display(c) === 'contents' ? vk(c) : (api.vis(c) && !api.fixed(c)) ? [c] : []);
  const stacked = (k) => { const b = k.map((x) => api.rect(x)).sort((p, q) => p.top - q.top); for (let i = 1; i < b.length; i++) if (b[i].top < b[i - 1].bottom - 2) return false; return true; };
  let cands = vk(api.body); const flattened = [];
  for (let depth = 0; depth < 8; depth++) {
    let changed = false; const next = [];
    for (const c of cands) {
      const k = vk(c); const r = api.rect(c);
      const single = k.length === 1 && !/^inline/.test(api.display(k[0]));
      const tall = Math.max(r.height, api.scrollH(c)) > 1.2 * api.innerHeight && k.length >= 2 && (k.every((x) => api.rect(x).width >= 0.9 * r.width) || stacked(k));
      const wrap = k.length >= 1 && !api.ownText(c) && (api.tag(c) === 'MAIN' || (api.pierce && api.shadow(c)) || single || tall);
      if (wrap) { next.push(...k); changed = true; flattened.push(api.flatName(c)); } else next.push(c);
    }
    cands = next; if (!changed) break;
  }
  cands.sort((a, b) => api.rect(a).top - api.rect(b).top);
  const overlays = api.overlayCands().filter((e) => api.fixed(e) && api.vis(e)).filter((e) => { for (let p = api.parent(e); p != null && p !== api.body; p = api.parent(p)) if (api.fixed(p)) return false; return true; });
  return { sections: cands.map((el, i) => ({ el, name: api.nameBase(el) + '#' + i })), overlays: overlays.map((el, i) => ({ el, name: 'overlay:' + api.nameBase(el) + '#' + i })), flattened };
}`;
export const MODEL_VERSION = 'v4 (display:contents transparent; tall wrapper > 1.2 vh by content extent, full-width OR stacked children; own-text never flattened; single-child rule never into inline; unrounded-y attribution; 069 2026-11-20)';
