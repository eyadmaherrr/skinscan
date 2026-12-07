import { components, dilate, median, rgbToLab } from './raster';
import type { Opening } from './follicles';

/**
 * Visible scalp-surface characteristics, measured on scalp pixels only
 * (inside the optical field, away from hair shafts, not clipped).
 *
 * Colour values depend on the device's light and white balance, so they are
 * labelled estimates and are only meaningful compared with images from the
 * same device and settings (the comparison view shows them side by side).
 */

export interface ScalpResult {
  scalpPixels: number;
  /** Median CIELAB a* (redness) and b* of scalp pixels. */
  aStar: number | null;
  bStar: number | null;
  /** Share of scalp pixels markedly redder than this scalp's own median. */
  focalRednessShare: number;
  /** White/yellowish scale-like patches. */
  scale: { share: number; patches: { x: number; y: number; w: number; h: number; yellow: boolean }[] };
  /** Median a* around openings minus scalp median a* (positive = redder around openings). */
  perifollicularDelta: number | null;
}

export function analyseScalp(
  rgb: Uint8Array,
  w: number,
  h: number,
  field: Uint8Array,
  hairMask: Uint8Array,
  openings: Opening[],
): ScalpResult {
  const nearHair = dilate(hairMask, w, h, 2);
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  const scalp = new Uint8Array(n);
  const aValues: number[] = [];
  const bValues: number[] = [];
  const lValues: number[] = [];
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    if (!field[i] || nearHair[i]) continue;
    if (rgb[p] >= 250 && rgb[p + 1] >= 250 && rgb[p + 2] >= 250) continue;
    const [l, a, b] = rgbToLab(rgb[p], rgb[p + 1], rgb[p + 2]);
    L[i] = l;
    A[i] = a;
    B[i] = b;
    scalp[i] = 1;
    if ((i & 3) === 0) {
      aValues.push(a);
      bValues.push(b);
      lValues.push(l);
    }
  }
  const scalpPixels = scalp.reduce((s, v) => s + v, 0);
  if (scalpPixels < 500) {
    return { scalpPixels, aStar: null, bStar: null, focalRednessShare: 0, scale: { share: 0, patches: [] }, perifollicularDelta: null };
  }
  const aMed = median(aValues);
  const bMed = median(bValues);
  const lMed = median(lValues);

  let focal = 0;
  const scaleMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!scalp[i]) continue;
    if (A[i] > aMed + 8) focal++;
    const chroma = Math.hypot(A[i], B[i]);
    // Scale / flakes: clearly lighter than this scalp and pale (white or yellowish-white).
    if (L[i] > lMed + 12 && L[i] > 70 && chroma < Math.max(18, Math.hypot(aMed, bMed) * 0.7)) scaleMask[i] = 1;
  }

  const { labels, sizes } = components(scaleMask, w, h);
  const minPatch = Math.max(12, Math.round((Math.max(w, h) / 1600) ** 2 * 30));
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number; bSum: number; n: number }>();
  let scaleArea = 0;
  for (let i = 0; i < n; i++) {
    const lab = labels[i];
    if (!lab || sizes[lab] < minPatch) continue;
    scaleArea++;
    const x = i % w;
    const y = (i - x) / w;
    const box = boxes.get(lab) ?? { x0: x, y0: y, x1: x, y1: y, bSum: 0, n: 0 };
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x);
    box.y1 = Math.max(box.y1, y);
    box.bSum += B[i];
    box.n++;
    boxes.set(lab, box);
  }
  const patches = [...boxes.values()]
    .sort((p, q) => q.n - p.n)
    .slice(0, 60)
    .map((b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, yellow: b.bSum / b.n > 14 }));

  // Perifollicular ring (1.3r–2.5r around each opening) vs the scalp median.
  const ring: number[] = [];
  for (const o of openings) {
    const outer = o.r * 2.5;
    for (let y = Math.floor(o.y - outer); y <= Math.ceil(o.y + outer); y++) {
      if (y < 0 || y >= h) continue;
      for (let x = Math.floor(o.x - outer); x <= Math.ceil(o.x + outer); x++) {
        if (x < 0 || x >= w) continue;
        const d = Math.hypot(x - o.x, y - o.y);
        const i = y * w + x;
        if (d >= o.r * 1.3 && d <= outer && scalp[i]) ring.push(A[i]);
      }
    }
  }

  return {
    scalpPixels,
    aStar: round(aMed),
    bStar: round(bMed),
    focalRednessShare: round(focal / scalpPixels),
    scale: { share: round(scaleArea / scalpPixels), patches },
    perifollicularDelta: ring.length >= 200 && openings.length >= 3 ? round(median(ring) - aMed) : null,
  };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
