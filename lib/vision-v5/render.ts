import sharp from 'sharp';
import type { RegionOutline } from '../skin-analysis/types';
import { CORE_REGIONS, type Anatomy } from './anatomy';
import type { FaceFrame } from './frame';
import { affineScale, applyAffine, invertAffine, sample, type Plane } from './raster';

/** Maps canonical-frame results back onto the photo the user sees (same aspect ratio as the upload). */

export function toPhotoNorm(frame: FaceFrame, photoW: number, photoH: number, x: number, y: number): [number, number] {
  const [px, py] = applyAffine(frame.toPhoto, x, y);
  return [round4(px / photoW), round4(py / photoH)];
}

export function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** Canonical pixels → fraction of the photo width. */
export function lengthToPhotoWidth(frame: FaceFrame, photoW: number, length: number): number {
  return round4((length * affineScale(frame.toPhoto)) / photoW);
}

export function regionOutlines(frame: FaceFrame, anatomy: Anatomy, photoW: number, photoH: number): RegionOutline[] {
  const out: RegionOutline[] = [];
  for (const key of CORE_REGIONS) {
    const poly = anatomy.regions[key].polygon;
    if (poly.length < 3) continue;
    const step = Math.max(1, Math.floor(poly.length / 48));
    const points: [number, number][] = [];
    for (let i = 0; i < poly.length; i += step) points.push(toPhotoNorm(frame, photoW, photoH, poly[i][0], poly[i][1]));
    out.push({ region: key, points });
  }
  return out;
}

export type Palette = readonly [readonly [number, number, number], readonly [number, number, number]];

export const PALETTES = {
  redness: [
    [255, 176, 176],
    [210, 28, 60],
  ],
  pigmentation: [
    [236, 200, 140],
    [120, 66, 24],
  ],
  texture: [
    [150, 228, 216],
    [0, 120, 128],
  ],
  shine: [
    [255, 250, 200],
    [255, 190, 0],
  ],
} as const satisfies Record<string, Palette>;

const HEATMAP_MAX_WIDTH = 360;

/**
 * A 0–1 map on the canonical frame rendered as a transparent PNG covering
 * the whole photo. Colour and opacity follow the value, so faint values
 * stay nearly invisible and the photo remains readable underneath.
 */
export async function renderHeatmap(frame: FaceFrame, photoW: number, photoH: number, values: Plane, palette: Palette): Promise<string> {
  const [[r0, g0, b0], [r1, g1, b1]] = palette;
  const ow = Math.min(HEATMAP_MAX_WIDTH, photoW);
  const oh = Math.max(1, Math.round((photoH * ow) / photoW));
  const fromPhoto = invertAffine(frame.toPhoto);
  const sx = photoW / ow;
  const sy = photoH / oh;
  const rgba = Buffer.alloc(ow * oh * 4);
  for (let v = 0; v < oh; v++) {
    for (let u = 0; u < ow; u++) {
      const [x, y] = applyAffine(fromPhoto, (u + 0.5) * sx, (v + 0.5) * sy);
      if (x < 0 || y < 0 || x >= frame.w || y >= frame.h) continue;
      const value = Math.max(0, Math.min(1, sample(values, x, y)));
      if (value < 0.05) continue;
      const o = (v * ow + u) * 4;
      rgba[o] = Math.round(r0 + (r1 - r0) * value);
      rgba[o + 1] = Math.round(g0 + (g1 - g0) * value);
      rgba[o + 2] = Math.round(b0 + (b1 - b0) * value);
      rgba[o + 3] = Math.round(40 + 165 * value);
    }
  }
  const png = await sharp(rgba, { raw: { width: ow, height: oh, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}
