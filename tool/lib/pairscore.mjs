import fs from "node:fs";
// rdea: pngjs was resolved via createRequire on an absolute repo path; now a plain import (same package, resolved from the repo node_modules)
import pngjs from "pngjs";
const { PNG } = pngjs;

export function scorePair(refPath, locPath) {
  const a = PNG.sync.read(fs.readFileSync(refPath));
  const b = PNG.sync.read(fs.readFileSync(locPath));
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const idx = (img, x, y) => (img.width * y + x) << 2;
  let sumAbs = 0, sumSq = 0; const N = w * h;
  const tol = { within_5: 0, within_10: 0, within_20: 0, within_35: 0 };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const oa = idx(a, x, y), ob = idx(b, x, y);
    const dr = Math.abs(a.data[oa] - b.data[ob]);
    const dg = Math.abs(a.data[oa + 1] - b.data[ob + 1]);
    const dbl = Math.abs(a.data[oa + 2] - b.data[ob + 2]);
    const m = (dr + dg + dbl) / 3;
    sumAbs += m; sumSq += m * m;
    if (m <= 5) tol.within_5++; if (m <= 10) tol.within_10++; if (m <= 20) tol.within_20++; if (m <= 35) tol.within_35++;
  }
  const mae = (sumAbs / N) / 255, rms = Math.sqrt(sumSq / N) / 255;
  const score_approx = +(100 * (1 - rms)).toFixed(2);
  const mae_score = +(100 * (1 - mae)).toFixed(2);
  return {
    rms: +rms.toFixed(6), score_approx, mae: +mae.toFixed(6), mae_score,
    pixel_tolerance: {
      within_5: +(tol.within_5 / N).toFixed(6), within_10: +(tol.within_10 / N).toFixed(6),
      within_20: +(tol.within_20 / N).toFixed(6), within_35: +(tol.within_35 / N).toFixed(6),
    },
    pair_score: +(((score_approx + mae_score) / 2)).toFixed(2),
    live_dims: [a.width, a.height], local_dims: [b.width, b.height],
    height_ratio: +(Math.min(a.height, b.height) / Math.max(a.height, b.height)).toFixed(4),
  };
}

/** §8 graded height penalty — a full-page pair cannot out-score its own content coverage. */
export function applyHeightCap(pair_score, height_ratio, kind) {
  if (kind !== "full-page" || height_ratio >= 1.0) return pair_score;
  const cap = Math.max(0, Math.min(100, 50 + (height_ratio - 0.5) * 100));
  return Math.min(pair_score, +cap.toFixed(2));
}
