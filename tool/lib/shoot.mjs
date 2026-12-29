import fs from "node:fs";
import { PNG } from "pngjs";

const pngHeight = (buf) => buf.readUInt32BE(20);
const pngWidth = (buf) => buf.readUInt32BE(16);

/** Fraction of pixels differing between the fullPage top band and a viewport shot. */
function topBandMismatch(fullBuf, viewportBuf) {
  const F = PNG.sync.read(fullBuf), V = PNG.sync.read(viewportBuf);
  const w = Math.min(F.width, V.width), h = Math.min(F.height, V.height);
  if (w === 0 || h === 0) return 1;
  let changed = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * F.width + x) * 4, j = (y * V.width + x) * 4;
      const d = Math.abs(F.data[i] - V.data[j]) + Math.abs(F.data[i + 1] - V.data[j + 1]) + Math.abs(F.data[i + 2] - V.data[j + 2]);
      if (d > 24) changed++;
    }
  }
  return changed / (w * h);
}

/**
 * Full-page screenshot with retry, height verification, and variant verification.
 * @returns {Promise<{buffer:Buffer,width:number,height:number,attempts:number,expected:number,variantMismatch:number}>}
 */
export async function shootFullPage(page, {
  path: outPath, attempts = 4, timeout = 180000, tolerance = 2,
  // A viewport shot and the fullPage top band differ slightly by construction (scrollbar
  // presence, a sticky header's compositing). The mobile-variant failure changes ~50% of
  // the band, so a 5% ceiling separates the two by an order of magnitude.
  variantTolerance = 0.05,
  verifyVariant = true, groundTruthViewport = null,
} = {}) {
  const expected = await page.evaluate(() => document.documentElement.scrollHeight);
  let lastErr = null, lastMismatch = null;

  for (let a = 1; a <= attempts; a++) {
    try {
      // Ground truth FIRST: a viewport-sized screenshot triggers no resize, so it always
      // depicts the breakpoint the viewport actually selects.
      const viewportBuf = verifyVariant
        ? (groundTruthViewport || await page.screenshot({ fullPage: false, timeout: 60000 }))
        : null;

      const buf = await page.screenshot({ fullPage: true, timeout });
      const h = pngHeight(buf), w = pngWidth(buf);

      if (Math.abs(h - expected) > tolerance) {
        lastErr = new Error(`truncated capture: png ${w}x${h} but scrollHeight ${expected}`);
      } else if (verifyVariant && (lastMismatch = topBandMismatch(buf, viewportBuf)) > variantTolerance) {
        lastErr = new Error(`variant mismatch: fullPage top band differs from the viewport render by ${(lastMismatch * 100).toFixed(2)}% — the page re-rendered at a different breakpoint during the capture`);
      } else {
        if (outPath) fs.writeFileSync(outPath, buf);
        return { buffer: buf, width: w, height: h, attempts: a, expected, variantMismatch: lastMismatch };
      }
    } catch (e) { lastErr = e; }

    if (a < attempts) {
      // nudge the compositor and re-arm the resize suppression before retrying
      await page.waitForTimeout(1500);
      await page.evaluate(() => { if (window.__suppressResize) window.__suppressResize(); window.scrollTo({ top: 200, left: 0, behavior: 'instant' }); });
      await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await page.waitForTimeout(700);
    }
  }
  throw new Error(`shootFullPage failed after ${attempts} attempts (expected h=${expected}): ${lastErr && lastErr.message.slice(0, 200)}`);
}


export async function shootFullPageChunked(page, { path: outPath, chunk = 4096, tolerance = 2, variantTolerance = 0.05, verifyVariant = true, timeout = 180000, groundTruthViewport = null } = {}) {
  const expected = await page.evaluate(() => document.documentElement.scrollHeight);
  const W = await page.evaluate(() => document.documentElement.clientWidth);
  const vp = page.viewportSize();
  const viewportBuf = verifyVariant ? (groundTruthViewport || await page.screenshot({ fullPage: false, timeout: 60000 })) : null;
  const parts = [];
  for (let y = 0; y < expected; y += chunk) {
    const h = Math.min(chunk, expected - y);
    parts.push(PNG.sync.read(await page.screenshot({ fullPage: true, clip: { x: 0, y, width: vp.width, height: h }, timeout })));
  }
  const width = parts[0].width, height = parts.reduce((a, p) => a + p.height, 0);
  if (Math.abs(height - expected) > tolerance) throw new Error(`chunked capture: stitched height ${height} != scrollHeight ${expected}`);
  const out = new PNG({ width, height });
  let off = 0; for (const p of parts) { if (p.width !== width) throw new Error('chunked capture: chunk width mismatch'); p.data.copy(out.data, off * width * 4); off += p.height; }
  const buf = PNG.sync.write(out);
  let mismatch = null;
  if (verifyVariant) { mismatch = topBandMismatch(buf, viewportBuf); if (mismatch > variantTolerance) throw new Error(`variant mismatch (chunked): top band differs from the viewport render by ${(mismatch * 100).toFixed(2)}%`); }
  if (outPath) fs.writeFileSync(outPath, buf);
  return { buffer: buf, width, height, attempts: 1, expected, variantMismatch: mismatch, chunks: parts.length, client_width: W };
}

export async function shootAuto(page, opts = {}) {
  const unroll = await page.evaluate(() => { const se = document.scrollingElement || document.documentElement; const r = window.__scrollRoot ? window.__scrollRoot() : se; if (r === se) return null; return { tag: r.tagName, cls: String(r.className).slice(0, 60), contentHeight: r.scrollHeight }; });
  if (unroll) {
    opts = { ...opts, groundTruthViewport: await page.screenshot({ fullPage: false, timeout: 60000 }) };
    await page.evaluate(() => { const r = window.__scrollRoot(); r.setAttribute('data-capture-unroll', '1'); let e = r; while (e && e !== document.documentElement.parentNode) { e.setAttribute('data-capture-unroll', '1'); e = e.parentElement; }
      const st = document.createElement('style'); st.id = '__capture_unroll'; st.textContent = '[data-capture-unroll]{overflow:visible !important;height:auto !important;max-height:none !important}'; document.head.appendChild(st); });
    await page.waitForTimeout(400);
    unroll.documentHeightAfter = await page.evaluate(() => document.documentElement.scrollHeight);
  }
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  if (h > 16000) { const r = await shootFullPageChunked(page, opts); r.mode = 'chunked'; r.capture_transform = unroll; return r; }
  try { const r = await shootFullPage(page, opts); r.mode = 'single'; r.capture_transform = unroll; return r; }
  catch (e) {
    if (!/truncated capture/.test(String(e))) throw e;
    const r = await shootFullPageChunked(page, opts); r.mode = 'chunked-after-single-truncated'; r.single_error = String(e).slice(0, 160); r.capture_transform = unroll; return r;
  }
}
