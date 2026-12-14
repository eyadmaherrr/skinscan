import { boxMean, components, dilate, gray, median, rgbToLab } from './raster';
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
  /**
   * The scalp is lit so brightly that it is close to white (median L* above
   * SCALP_L_MAX). Scale is then indistinguishable from skin and colour is
   * washed out, so neither is reported.
   */
  overexposed: boolean;
  /** Median L* of scalp pixels. */
  lStar: number | null;
}

/**
 * Brightest scalp (median L*) on which pale scale can still be seen: scale is
 * looked for as at least 12 L* above the scalp around it, and L* stops at
 * 100. A ring-LED USB microscope on auto exposure gave scalp at L* 83–95
 * (2026-12-12 frames), where the old rule flagged 12–35% of the scalp as
 * scale on a scalp with none visible.
 */
export const SCALP_L_MAX = 88;

export function analyseScalp(
  rgb: Uint8Array,
  w: number,
  h: number,
  field: Uint8Array,
  hairMask: Uint8Array,
  openings: Opening[],
  hairWidthPx: number | null = null,
  /**
   * Pixels that look like bare skin (quality.scalpLikeMask). When given, the
   * reference colour and lightness come from these only: hair the tracer
   * missed (out of focus, shiny) otherwise darkens the reference, and plain
   * bright skin then looks like scale against it.
   */
  skinRef: Uint8Array | null = null,
): ScalpResult {
  // Keep clear of shafts by about half a hair width: the reflection along a
  // shiny shaft's edge is pale and bright but is not scale.
  const nearHair = dilate(hairMask, w, h, Math.max(2, Math.round((hairWidthPx ?? 0) * 0.5)));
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
  }
  const scalpPixels = scalp.reduce((s, v) => s + v, 0);
  let refCount = 0;
  if (skinRef) for (let i = 0; i < n; i++) if (scalp[i] && skinRef[i]) refCount++;
  const ref = skinRef && refCount >= 500 ? (i: number) => scalp[i] === 1 && skinRef[i] === 1 : (i: number) => scalp[i] === 1;
  for (let i = 0; i < n; i += 4) {
    if (!ref(i)) continue;
    aValues.push(A[i]);
    bValues.push(B[i]);
    lValues.push(L[i]);
  }
  if (scalpPixels < 500) {
    return {
      scalpPixels,
      aStar: null,
      bStar: null,
      focalRednessShare: 0,
      scale: { share: 0, patches: [] },
      perifollicularDelta: null,
      overexposed: false,
      lStar: null,
    };
  }
  const aMed = median(aValues);
  const bMed = median(bValues);
  const lMed = median(lValues);

  // Lightness of the scalp nearby (scalp pixels only). A microscope's ring
  // light makes the middle of the image brighter than its edges; compared
  // with one median for the whole image, the bright middle looked like scale.
  const bgR = Math.max(8, Math.round(Math.min(w, h) / 10));
  const lScalp = gray(w, h);
  const wScalp = gray(w, h);
  for (let i = 0; i < n; i++) {
    if (!ref(i)) continue;
    lScalp.data[i] = L[i];
    wScalp.data[i] = 1;
  }
  const lSum = boxMean(lScalp, bgR);
  const wSum = boxMean(wScalp, bgR);

  let focal = 0;
  const raw = new Uint8Array(n);
  const paleChroma = Math.max(18, Math.hypot(aMed, bMed) * 0.7);
  for (let i = 0; i < n; i++) {
    if (!scalp[i]) continue;
    if (A[i] > aMed + 8) focal++;
    const local = wSum.data[i] > 0.05 ? lSum.data[i] / wSum.data[i] : lMed;
    // Scale / flakes: clearly lighter than the scalp around it and pale (white
    // or yellowish-white). Where the scalp itself is nearly white there is no
    // room to be lighter: skip. (Chroma is measured last: most pixels fail the
    // lightness tests first.)
    if (local <= SCALP_L_MAX && L[i] > local + 12 && L[i] > 70 && Math.hypot(A[i], B[i]) < paleChroma) raw[i] = 1;
  }
  // Glints are 1–2 px wide (light on skin texture or a shaft's rim); flakes are
  // wider. Keep only pixels that belong to a 3 × 3 block of candidates.
  const scaleMask = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!raw[i]) continue;
      for (let cy = -1; cy <= 1 && !scaleMask[i]; cy++) {
        for (let cx = -1; cx <= 1; cx++) {
          let full = true;
          for (let dy = -1; dy <= 1 && full; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const yy = y + cy + dy;
              const xx = x + cx + dx;
              if (yy < 0 || yy >= h || xx < 0 || xx >= w || !raw[yy * w + xx]) {
                full = false;
                break;
              }
            }
          if (full) {
            scaleMask[i] = 1;
            break;
          }
        }
      }
    }
  }

  const { labels, sizes } = components(scaleMask, w, h);
  // A flake is at least about half a hair width across; specks smaller than
  // that are dust or glare.
  const minPatch = Math.max(12, Math.round((Math.max(w, h) / 1600) ** 2 * 30), Math.round(0.25 * (hairWidthPx ?? 0) ** 2));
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
    overexposed: lMed > SCALP_L_MAX,
    lStar: round(lMed),
  };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
