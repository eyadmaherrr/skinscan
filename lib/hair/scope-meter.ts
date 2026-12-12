/**
 * Live checks for the USB microscope view (components/hair/ScopeCamera.tsx),
 * run in the browser on a small copy of each video frame. Pure functions on
 * RGBA pixels so they can be tested without a camera.
 *
 * Thresholds come from 360 frames of one scalp taken with a ring-LED USB
 * microscope at 640 × 480 (Bysameyee SB-19, 2026-12-12), measured on a
 * 160 × 120 copy and compared with what hair engine 1.1 decided on the same
 * frames (scripts/evaluate-hair-real.ts):
 * - skin brightness ≥ 225 (median luma of smooth, light pixels) matched the
 *   engine's "scalp lit almost white" (L* > 88), where scale and colour are
 *   not reported;
 * - scalp share < 0.05 matched the engine's scalp-visibility fail or warn
 *   (hair lying flat over the scalp).
 */

export const METER_W = 160;
export const METER_H = 120;
/** Skin brighter than this: turn the light down. */
export const SKIN_TOO_BRIGHT = 225;
/** Skin darker than this: turn the light up. */
export const SKIN_TOO_DARK = 110;
/** Less smooth skin than this share of the view: part the hair. */
export const SCALP_TOO_LITTLE = 0.05;
/** Below this the frame is out of focus whatever the peak (Laplacian variance on 160 × 120). */
export const FOCUS_FLOOR = 800;

export interface FrameMeasure {
  /** Laplacian variance: higher is sharper. Depends on content, so compare with the recent peak. */
  focus: number;
  /** Median luma of smooth, light pixels (bare skin), or null when too few. */
  skin: number | null;
  /** Share of the view that is smooth, light skin. */
  scalp: number;
}

export function grayFromRgba(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return g;
}

export function laplacianVariance(g: Float32Array, w: number, h: number): number {
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      s += v;
      s2 += v * v;
      n++;
    }
  }
  return n ? s2 / n - (s / n) ** 2 : 0;
}

export function measureFrame(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): FrameMeasure {
  const g = grayFromRgba(rgba, w, h);
  const sorted = Float32Array.from(g).sort();
  const p30 = sorted[Math.floor(sorted.length * 0.3)] ?? 0;
  const skinValues: number[] = [];
  let inner = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      inner++;
      let s = 0;
      let s2 = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const v = g[(y + dy) * w + x + dx];
          s += v;
          s2 += v * v;
        }
      const sd = Math.sqrt(Math.max(0, s2 / 9 - (s / 9) ** 2));
      const v = g[y * w + x];
      if (sd < 4 && v > p30) skinValues.push(v);
    }
  }
  skinValues.sort((a, b) => a - b);
  return {
    focus: laplacianVariance(g, w, h),
    skin: skinValues.length >= 50 ? skinValues[skinValues.length >> 1] : null,
    scalp: inner ? skinValues.length / inner : 0,
  };
}

export type ScopeHint = 'too_bright' | 'too_dark' | 'part_hair';

export function hintsFor(m: FrameMeasure): ScopeHint[] {
  const out: ScopeHint[] = [];
  if (m.skin !== null && m.skin >= SKIN_TOO_BRIGHT) out.push('too_bright');
  if (m.skin !== null && m.skin < SKIN_TOO_DARK) out.push('too_dark');
  if (m.scalp < SCALP_TOO_LITTLE) out.push('part_hair');
  return out;
}

/**
 * Focus meter: the current sharpness against the best seen recently (the peak
 * decays so moving to a new spot resets it within seconds), and never fuller
 * than the sharpness against the floor, so a view that is blurred all the time
 * shows an empty bar rather than a full one. Returns 0–1 and whether the frame
 * counts as in focus.
 */
export function focusLevel(focus: number, peak: number): { level: number; sharp: boolean } {
  const level = peak > 0 ? Math.max(0, Math.min(1, focus / peak, focus / FOCUS_FLOOR)) : 0;
  return { level, sharp: focus >= FOCUS_FLOOR && level >= 0.8 };
}

/** Per tick (250 ms): the peak keeps 98.5% of itself, about half after 10 s. */
export function nextPeak(peak: number, focus: number): number {
  return Math.max(focus, peak * 0.985);
}
