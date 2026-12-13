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
 *
 * Focus (engine 1.2): measured on a 320 × 240 copy with the light's glints
 * removed first (they stay sharp in a blurred frame) and divided by the
 * picture's contrast. On the 300 scalp frames, none of the 144 frames at
 * ≥ 0.15 was refused as blurred by the engine's hair-edge focus check, while
 * 36 of the 191 frames above the old floor (Laplacian variance 800 on
 * 160 × 120) were.
 */

/** Size of the copy the view measures (focus); the hints use half of it. */
export const FRAME_W = 320;
export const FRAME_H = 240;
export const METER_W = 160;
export const METER_H = 120;
/** Skin brighter than this: turn the light down. */
export const SKIN_TOO_BRIGHT = 225;
/** Skin darker than this: turn the light up. */
export const SKIN_TOO_DARK = 110;
/** Less smooth skin than this share of the view: part the hair. */
export const SCALP_TOO_LITTLE = 0.05;
/** Below this the frame is out of focus whatever the peak (glintFreeFocus on 320 × 240). */
export const FOCUS_FLOOR = 0.15;

export interface FrameMeasure {
  /** glintFreeFocus: higher is sharper. Still depends on content, so also compare with the recent peak. */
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

/** 3 × 3 grey opening (minimum, then maximum): removes bright specks under 3 px — the light's glints. */
function openGray(g: Float32Array, w: number, h: number): Float32Array {
  const pass = (src: Float32Array, takeMax: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = src[y * w + x];
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const u = src[yy * w + xx];
            if (takeMax ? u > v : u < v) v = u;
          }
        }
        out[y * w + x] = v;
      }
    }
    return out;
  };
  return pass(pass(g, false), true);
}

/**
 * Focus that the light's glints can't fake: Laplacian variance of the frame
 * with glints removed, divided by the frame's brightness variance (so the
 * light level and hair colour cancel out).
 */
export function glintFreeFocus(g: Float32Array, w: number, h: number): number {
  let s = 0;
  let s2 = 0;
  for (let i = 0; i < g.length; i++) {
    s += g[i];
    s2 += g[i] * g[i];
  }
  const variance = s2 / g.length - (s / g.length) ** 2;
  return variance > 1 ? laplacianVariance(openGray(g, w, h), w, h) / variance : 0;
}

/** Box-averaged copy `f` times smaller in each direction. */
function shrink(g: Float32Array, w: number, h: number, f: number): { g: Float32Array; w: number; h: number } {
  if (f <= 1) return { g, w, h };
  const sw = Math.floor(w / f);
  const sh = Math.floor(h / f);
  const out = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      let acc = 0;
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) acc += g[(y * f + dy) * w + x * f + dx];
      out[y * sw + x] = acc / (f * f);
    }
  return { g: out, w: sw, h: sh };
}

/** Focus on the frame as given (draw it at FRAME_W × FRAME_H); hints on a METER_W-wide copy of it. */
export function measureFrame(rgba: Uint8ClampedArray | Uint8Array, fw: number, fh: number): FrameMeasure {
  const full = grayFromRgba(rgba, fw, fh);
  const focus = glintFreeFocus(full, fw, fh);
  const { g, w, h } = shrink(full, fw, fh, Math.max(1, Math.round(fw / METER_W)));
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
    focus,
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
