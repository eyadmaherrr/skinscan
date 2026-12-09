import type { MetricKey } from '../skin-analysis/types';
import type { Anatomy, V5Region } from './anatomy';
import type { FaceFrame } from './frame';
import { HEMOGLOBIN_VECTOR, MELANIN_VECTOR, type Optics } from './optics';
import type { Expression } from './quality';
import {
  blurArray,
  countMask,
  erode,
  gather,
  makePlane,
  maskedBlur,
  noiseSigma,
  robustSigma,
  sortedQuantile,
  type Plane,
} from './raster';
import type { UnderEyeKind } from './text';

/**
 * The six v5 measurements. Each returns a raw value in a documented unit,
 * the per-pixel evidence behind it (for the heat map), per-region values
 * (to say where it was most visible) and how much skin it was measured on.
 * Nothing here turns values into scores; calibration.ts does that.
 */

export interface Measurement {
  key: MetricKey;
  /** Raw value (unit in CALIBRATION), or null when it could not be measured at all. */
  raw: number | null;
  /** Per-pixel evidence in the raw unit's scale (canonical frame), for heat maps. */
  map: Plane | null;
  regionValues: Partial<Record<V5Region, number>>;
  /** Fraction of the metric's nominal skin that was measured (0–1). */
  coverage: number;
  /** Skin measured per region (mm²): how much each region's value rests on (v5.5 view fusion). */
  regionAreas?: Partial<Record<V5Region, number>>;
  /** Texture only: per-region relief power above camera noise (raw unit squared), for view fusion. */
  regionPower?: Partial<Record<V5Region, number>>;
  /** Extra detail for explanations. */
  detail?: { underEyeKind?: UnderEyeKind; spotTone?: 'red' | 'dark' | 'mixed' };
}

export interface Spot {
  /** Canonical-frame centre and radius (pixels). */
  x: number;
  y: number;
  r: number;
  tone: 'red' | 'dark';
  /** Contrast relative to the detection threshold (≥ 1). */
  strength: number;
  region: V5Region | null;
}

export interface MeasureContext {
  frame: FaceFrame;
  anatomy: Anatomy;
  optics: Optics;
  expression: Expression;
  /** Regions hidden by hair or a beard (not measured). */
  hairy: Set<V5Region>;
}

const COLOUR_REGIONS: V5Region[] = ['forehead', 'nose', 'cheekL', 'cheekR', 'chin'];
/** Smallest spot contrast counted (×100 OD, band-pass response): red (hemoglobin) and dark (melanin) spots. */
const SPOT_MIN_RED = 5;
const SPOT_MIN_DARK = 6;
export const SPOT_REGIONS: V5Region[] = ['forehead', 'nose', 'cheekL', 'cheekR', 'chin', 'jawL', 'jawR'];

function regionMask(ctx: MeasureContext, keys: V5Region[], extra?: Uint8Array): { mask: Uint8Array; nominal: number } {
  const { w, h } = ctx.frame;
  const mask = new Uint8Array(w * h);
  let nominal = 0;
  for (const k of keys) {
    const r = ctx.anatomy.regions[k];
    nominal += r.shapeArea;
    if (ctx.hairy.has(k)) continue;
    for (let i = 0; i < mask.length; i++) if (r.shape[i] && ctx.optics.diffuse[i] && (!extra || extra[i])) mask[i] = 1;
  }
  return { mask, nominal };
}

function perRegion(ctx: MeasureContext, keys: V5Region[], values: Float32Array, mask: Uint8Array): Partial<Record<V5Region, number>> {
  const out: Partial<Record<V5Region, number>> = {};
  for (const k of keys) {
    const r = ctx.anatomy.regions[k].shape;
    let s = 0;
    let n = 0;
    for (let i = 0; i < r.length; i++) {
      if (r[i] && mask[i]) {
        s += values[i];
        n++;
      }
    }
    if (n >= 50) out[k] = s / n;
  }
  return out;
}

/** Measured skin per region in mm² (pixels of `mask` inside each region). */
export function regionAreas(ctx: MeasureContext, keys: V5Region[], mask: Uint8Array): Partial<Record<V5Region, number>> {
  const out: Partial<Record<V5Region, number>> = {};
  const pxArea = ctx.frame.pxPerMm * ctx.frame.pxPerMm;
  for (const k of keys) {
    const r = ctx.anatomy.regions[k].shape;
    let n = 0;
    for (let i = 0; i < r.length; i++) if (r[i] && mask[i]) n++;
    if (n >= 50) out[k] = n / pxArea;
  }
  return out;
}

/** The skin the spot search covers (spot regions, not hidden by hair). */
export function spotMask(ctx: MeasureContext): Uint8Array {
  return regionMask(ctx, SPOT_REGIONS).mask;
}

function meanOver(values: Float32Array, mask: Uint8Array): number {
  let s = 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      s += values[i];
      n++;
    }
  }
  return n ? s / n : NaN;
}

/** White-noise standard deviation after a Gaussian blur of sigma pixels. */
function smoothedNoise(sigmaNoise: number, sigmaPx: number): number {
  return sigmaPx < 0.5 ? sigmaNoise : sigmaNoise / (2 * Math.sqrt(Math.PI) * sigmaPx);
}

/**
 * Pixels where local relief dominates — the dark side of a fold or the lit
 * ridge beside it (shading more than ~10% away from the skin 2 mm around) —
 * so colour estimates there are unreliable. The 2 mm scale matches folds and
 * wrinkles, which are narrow; a wider one also cut out broad pigmented
 * patches, which darken the skin too.
 */
function shadowFolds(ctx: MeasureContext): Uint8Array {
  const { frame, optics } = ctx;
  const weight = Float32Array.from(optics.diffuse);
  const base = maskedBlur(optics.shade, weight, 2 * frame.pxPerMm).d;
  const out = new Uint8Array(weight.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.abs(optics.shade.d[i] - base[i]) > 18 ? 1 : 0;
  return out;
}

/**
 * Detection floor for colour excess: above the camera noise and above the
 * ordinary variability of this person's own skin (robust spread of the
 * excess map), so that lighting and fine texture do not count. Relative to
 * the same face, never to a skin-tone norm.
 */
function excessFloor(excess: Float32Array, mask: Uint8Array, absolute: number, noise: number): number {
  const spread = robustSigma(gather(excess, mask));
  return Math.max(absolute, 3 * noise, 2.5 * (Number.isFinite(spread) ? spread : 0));
}

/** Excess over a robust local background (spots excluded from the background). */
function localExcess(plane: Plane, mask: Uint8Array, sigmaSmooth: number, sigmaBackground: number, clip: number): Float32Array {
  const s = makePlane(plane.w, plane.h);
  s.d.set(blurArray(plane.d, plane.w, plane.h, sigmaSmooth));
  const w1 = Float32Array.from(mask);
  const b1 = maskedBlur(s, w1, sigmaBackground).d;
  const w2 = Float32Array.from(mask, (v, i) => (v && s.d[i] - b1[i] < clip ? 1 : 0));
  const b2 = maskedBlur(s, w2, sigmaBackground).d;
  const out = new Float32Array(s.d.length);
  for (let i = 0; i < out.length; i++) out[i] = s.d[i] - b2[i];
  return out;
}

// ---------------------------------------------------------------- hair / beard

/**
 * Regions covered by hair or stubble: the parser's hair class, or a dense
 * texture of small dark dots (stubble) in the lower face.
 */
export function hairCoveredRegions(frame: FaceFrame, anatomy: Anatomy, optics: Optics): Set<V5Region> {
  const out = new Set<V5Region>();
  const stats = hairStats(frame, anatomy, optics);
  for (const [key, s] of Object.entries(stats) as [V5Region, { dots: number; hair: number }][]) if (s.hair > 0.35) out.add(key);
  // Stubble or a short beard: small, clearly dark dots on the chin and both
  // sides of the jaw, far denser than on the same person's forehead. One
  // dense side alone is usually the shadow under the jawline, not hair.
  const lower: V5Region[] = ['chin', 'jawL', 'jawR'];
  const dots = lower.map((k) => stats[k]?.dots ?? 0).sort((a, b) => a - b);
  const reference = stats.forehead?.dots ?? 0;
  if (frame.pxPerMm >= 1.8 && dots[1] > Math.max(0.1, 5 * reference)) for (const k of lower) out.add(k);
  return out;
}

/** Per region: mean hair probability from the parser and the fraction of skin pixels that are small dark dots. */
export function hairStats(frame: FaceFrame, anatomy: Anatomy, optics: Optics): Partial<Record<V5Region, { dots: number; hair: number }>> {
  const { w, h } = frame;
  const fine = blurArray(optics.shade.d, w, h, Math.max(0.5, 0.12 * frame.pxPerMm));
  const coarse = blurArray(optics.shade.d, w, h, 0.8 * frame.pxPerMm);
  const noise = noiseSigma(optics.shade, optics.diffuse);
  const dotThreshold = Math.max(15, 4 * smoothedNoise(noise, 0.12 * frame.pxPerMm));
  const out: Partial<Record<V5Region, { dots: number; hair: number }>> = {};
  for (const key of Object.keys(anatomy.regions) as V5Region[]) {
    const r = anatomy.regions[key];
    let n = 0;
    let dots = 0;
    let hairP = 0;
    for (let i = 0; i < r.shape.length; i++) {
      if (!r.shape[i]) continue;
      n++;
      hairP += anatomy.hairProb.d[i];
      if (anatomy.skin[i] && fine[i] - coarse[i] > dotThreshold) dots++;
    }
    if (n) out[key] = { dots: dots / n, hair: hairP / n };
  }
  return out;
}

// ---------------------------------------------------------------- pigmentation

export function measurePigmentation(ctx: MeasureContext): Measurement {
  const { frame, optics } = ctx;
  const px = frame.pxPerMm;
  const folds = shadowFolds(ctx);
  const notFold = Uint8Array.from(folds, (v) => 1 - v);
  const { mask, nominal } = regionMask(ctx, COLOUR_REGIONS, notFold);
  const n = countMask(mask);
  if (n < 400) return { key: 'pigmentation', raw: null, map: null, regionValues: {}, coverage: n / Math.max(1, nominal) };
  const sigmaSmooth = Math.max(0.6, 0.3 * px);
  const excess = localExcess(optics.melanin, mask, sigmaSmooth, 5 * px, 6);
  const noise = smoothedNoise(noiseSigma(optics.melanin, optics.diffuse), sigmaSmooth);
  const tau = excessFloor(excess, mask, 4, noise);
  const load = new Float32Array(excess.length);
  for (let i = 0; i < load.length; i++) load[i] = mask[i] ? Math.max(0, excess[i] - tau) : 0;
  return {
    key: 'pigmentation',
    raw: meanOver(load, mask),
    map: { w: frame.w, h: frame.h, d: load },
    regionValues: perRegion(ctx, COLOUR_REGIONS, load, mask),
    coverage: n / Math.max(1, nominal),
    regionAreas: regionAreas(ctx, COLOUR_REGIONS, mask),
  };
}

// ---------------------------------------------------------------- redness

export function measureRedness(ctx: MeasureContext): Measurement {
  const { frame, optics } = ctx;
  const px = frame.pxPerMm;
  const folds = shadowFolds(ctx);
  const notFold = Uint8Array.from(folds, (v) => 1 - v);
  const { mask, nominal } = regionMask(ctx, COLOUR_REGIONS, notFold);
  const n = countMask(mask);
  if (n < 400) return { key: 'redness', raw: null, map: null, regionValues: {}, coverage: n / Math.max(1, nominal) };
  // Redness that stands out from the person's own surrounding skin (10 mm
  // background, red areas themselves left out of it). Broad differences
  // across the whole face are not counted: in an uncontrolled photo the
  // side of the face turned away from the light looks redder too.
  const sigmaSmooth = Math.max(0.8, 0.8 * px);
  const excess = localExcess(optics.hemoglobin, mask, sigmaSmooth, 10 * px, 5);
  const noise = smoothedNoise(noiseSigma(optics.hemoglobin, optics.diffuse), sigmaSmooth);
  const tau = excessFloor(excess, mask, 3, noise);
  const load = new Float32Array(excess.length);
  for (let i = 0; i < load.length; i++) load[i] = mask[i] ? Math.max(0, excess[i] - tau) : 0;
  return {
    key: 'redness',
    raw: meanOver(load, mask),
    map: { w: frame.w, h: frame.h, d: load },
    regionValues: perRegion(ctx, COLOUR_REGIONS, load, mask),
    coverage: n / Math.max(1, nominal),
    regionAreas: regionAreas(ctx, COLOUR_REGIONS, mask),
  };
}

// ---------------------------------------------------------------- texture

const TEXTURE_REGIONS: V5Region[] = ['forehead', 'cheekL', 'cheekR', 'chin', 'nose'];

/** Sum of squared taps of the band-pass (fine − coarse Gaussian) kernel: its white-noise power gain. */
function bandPassGain(s1: number, s2: number): number {
  const size = Math.ceil(8 * s2) * 2 + 1;
  const delta = new Float32Array(size * size);
  delta[(size * size) >> 1] = 1;
  const a = blurArray(delta, size, size, s1);
  const b = blurArray(delta, size, size, s2);
  let g = 0;
  for (let i = 0; i < a.length; i++) g += (a[i] - b[i]) ** 2;
  return g;
}

export function measureTexture(ctx: MeasureContext, spots: Spot[]): Measurement {
  const { frame, optics } = ctx;
  const { w, h } = frame;
  const px = frame.pxPerMm;
  const s1 = Math.max(0.5, 0.15 * px);
  const s2 = 0.9 * px;
  // Avoid spots (colour, not relief) and the edges of the measured area.
  const spotMask = new Uint8Array(w * h);
  for (const s of spots) {
    const r = Math.ceil(s.r * 1.6);
    for (let y = Math.max(0, Math.floor(s.y - r)); y <= Math.min(h - 1, Math.ceil(s.y + r)); y++)
      for (let x = Math.max(0, Math.floor(s.x - r)); x <= Math.min(w - 1, Math.ceil(s.x + r)); x++)
        if ((x - s.x) ** 2 + (y - s.y) ** 2 <= r * r) spotMask[y * w + x] = 1;
  }
  const { mask: base, nominal } = regionMask(ctx, TEXTURE_REGIONS);
  const mask = erode(base, w, h, Math.round(1.5 * s2));
  for (let i = 0; i < mask.length; i++) if (spotMask[i]) mask[i] = 0;
  const n = countMask(mask);
  if (n < 400) return { key: 'texture', raw: null, map: null, regionValues: {}, coverage: n / Math.max(1, nominal) };
  const fine = blurArray(optics.shade.d, w, h, s1);
  const coarse = blurArray(optics.shade.d, w, h, s2);
  const band = new Float32Array(w * h);
  for (let i = 0; i < band.length; i++) band[i] = fine[i] - coarse[i];
  const noise = noiseSigma(optics.shade, optics.diffuse);
  const noisePower = bandPassGain(s1, s2) * noise * noise;
  const sq = gather(band.map((v) => v * v), mask).sort();
  const trimmed = sq.subarray(0, Math.floor(sq.length * 0.99));
  let power = 0;
  for (let i = 0; i < trimmed.length; i++) power += trimmed[i];
  power /= Math.max(1, trimmed.length);
  const raw = Math.sqrt(Math.max(0, power - noisePower));
  // The same estimate per region (own 1% trim), for combining views in v5.5.
  const regionPower: Partial<Record<V5Region, number>> = {};
  const bandSq = band.map((v) => v * v);
  for (const k of TEXTURE_REGIONS) {
    const shape = ctx.anatomy.regions[k].shape;
    const inRegion = Uint8Array.from(mask, (v, i) => (v && shape[i] ? 1 : 0));
    const rsq = gather(bandSq, inRegion).sort();
    if (rsq.length < 50) continue;
    const kept = rsq.subarray(0, Math.floor(rsq.length * 0.99));
    let p = 0;
    for (let i = 0; i < kept.length; i++) p += kept[i];
    regionPower[k] = Math.max(0, p / Math.max(1, kept.length) - noisePower);
  }
  // Local relief energy for the map and the regions.
  const local = blurArray(band.map((v) => v * v), w, h, 1.2 * px);
  const map = new Float32Array(w * h);
  for (let i = 0; i < map.length; i++) map[i] = base[i] ? Math.sqrt(Math.max(0, local[i] - noisePower)) : 0;
  return {
    key: 'texture',
    raw,
    map: { w, h, d: map },
    regionValues: perRegion(ctx, TEXTURE_REGIONS, map, mask),
    coverage: countMask(base) / Math.max(1, nominal),
    regionAreas: regionAreas(ctx, TEXTURE_REGIONS, mask),
    regionPower,
  };
}

// ---------------------------------------------------------------- shine

const T_ZONE: V5Region[] = ['forehead', 'nose', 'chin'];
const CHEEKS: V5Region[] = ['cheekL', 'cheekR'];

export function measureShine(ctx: MeasureContext): Measurement {
  const { frame, optics, anatomy } = ctx;
  const all = [...T_ZONE, ...CHEEKS];
  const visible = (keys: V5Region[]) => {
    const m = new Uint8Array(frame.w * frame.h);
    let nominal = 0;
    for (const k of keys) {
      nominal += anatomy.regions[k].shapeArea;
      if (ctx.hairy.has(k)) continue;
      const r = anatomy.regions[k].shape;
      for (let i = 0; i < m.length; i++) if (r[i] && anatomy.skin[i] && !optics.dark[i]) m[i] = 1;
    }
    return { m, nominal };
  };
  const t = visible(T_ZONE);
  const c = visible(CHEEKS);
  const nt = countMask(t.m);
  const nc = countMask(c.m);
  if (nt + nc < 400) return { key: 'shine', raw: null, map: null, regionValues: {}, coverage: 0 };
  // Visible highlight strength: 0 below 10% surface reflection, 1 from 30%.
  const strength = Float32Array.from(optics.specular.d, (v) => Math.min(1, Math.max(0, (v - 0.1) / 0.2)));
  const areaT = nt ? meanOver(strength, t.m) : 0;
  const areaC = nc ? meanOver(strength, c.m) : 0;
  const raw = 100 * (nt && nc ? 0.6 * areaT + 0.4 * areaC : nt ? areaT : areaC);
  const both = new Uint8Array(t.m.length);
  for (let i = 0; i < both.length; i++) both[i] = t.m[i] | c.m[i];
  const map = Float32Array.from(strength, (v, i) => (both[i] ? v : 0));
  return {
    key: 'shine',
    raw,
    map: { w: frame.w, h: frame.h, d: map },
    regionValues: Object.fromEntries(Object.entries(perRegion(ctx, all, strength, both)).map(([k, v]) => [k, 100 * (v as number)])),
    coverage: (nt + nc) / Math.max(1, t.nominal + c.nominal),
  };
}

// ---------------------------------------------------------------- under-eye

const LUM_WEIGHTS = [0.2126, 0.7152, 0.0722];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function measureUnderEye(ctx: MeasureContext): Measurement {
  const { frame, optics, anatomy } = ctx;
  const { w, h, iod } = frame;
  const sides: { band: V5Region; cheek: V5Region }[] = [
    { band: 'underEyeL', cheek: 'cheekL' },
    { band: 'underEyeR', cheek: 'cheekR' },
  ];
  const lumOd = Float32Array.from(optics.Y.d, (v) => -100 * Math.log(Math.max(v, 1e-4)));
  const results: { dark: number; mel: number; hb: number; shade: number }[] = [];
  let nominal = 0;
  let measured = 0;
  const regionValues: Partial<Record<V5Region, number>> = {};
  for (const s of sides) {
    const band = anatomy.regions[s.band];
    nominal += band.shapeArea;
    // Darkness is a brightness comparison: every visible, unclipped skin
    // pixel counts (highlights are tempered by the median). The colour model
    // (diffuse pixels only) then says what made the area darker.
    const visible = (i: number) => anatomy.skin[i] && !optics.clipped[i] && !optics.dark[i];
    const bandMask = Uint8Array.from(band.shape, (v, i) => (v && visible(i) ? 1 : 0));
    const bandDiffuse = Uint8Array.from(band.shape, (v, i) => (v && optics.diffuse[i] ? 1 : 0));
    // Reference: the top 0.22 IOD of the cheek (the skin just below the under-eye band).
    const cheek = anatomy.regions[s.cheek];
    let top = Infinity;
    for (let i = 0; i < cheek.shape.length; i++) if (cheek.shape[i]) top = Math.min(top, Math.floor(i / w));
    const refMask = new Uint8Array(w * h);
    const refDiffuse = new Uint8Array(w * h);
    for (let y = top; y < Math.min(h, top + 0.22 * iod); y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!cheek.shape[i]) continue;
        if (visible(i)) refMask[i] = 1;
        if (optics.diffuse[i]) refDiffuse[i] = 1;
      }
    }
    const nb = countMask(bandMask);
    const nr = countMask(refMask);
    if (nb < 0.4 * band.shapeArea || nb < 60 || nr < 60) continue;
    measured += nb;
    const med = (p: Float32Array, m: Uint8Array) => sortedQuantile(gather(p, m).sort(), 0.5);
    const dark = med(lumOd, bandMask) - med(lumOd, refMask);
    const colour = countMask(bandDiffuse) >= 40 && countMask(refDiffuse) >= 40;
    results.push({
      dark,
      mel: colour ? med(optics.melanin.d, bandDiffuse) - med(optics.melanin.d, refDiffuse) : 0,
      hb: colour ? med(optics.hemoglobin.d, bandDiffuse) - med(optics.hemoglobin.d, refDiffuse) : 0,
      shade: colour ? med(optics.shade.d, bandDiffuse) - med(optics.shade.d, refDiffuse) : dark,
    });
    regionValues[s.band] = Math.max(0, dark);
  }
  if (!results.length) return { key: 'underEye', raw: null, map: null, regionValues: {}, coverage: measured / Math.max(1, nominal) };
  const avg = (f: (r: (typeof results)[number]) => number) => results.reduce((s, r) => s + f(r), 0) / results.length;
  const dark = Math.max(0, avg((r) => r.dark));
  // Which component made the area darker (contribution to luminance density).
  const shadeVec = optics.shadeVector;
  const contrib = {
    pigment: avg((r) => r.mel) * dot(MELANIN_VECTOR, LUM_WEIGHTS),
    vascular: avg((r) => r.hb) * dot(HEMOGLOBIN_VECTOR, LUM_WEIGHTS),
    shadow: avg((r) => r.shade) * dot(shadeVec, LUM_WEIGHTS),
  };
  const total = Math.max(1e-6, Math.max(0, contrib.pigment) + Math.max(0, contrib.vascular) + Math.max(0, contrib.shadow));
  const top = (Object.entries(contrib) as [UnderEyeKind, number][]).sort((a, b) => b[1] - a[1])[0];
  const kind: UnderEyeKind = top[1] / total >= 0.55 ? top[0] : 'mixed';
  return {
    key: 'underEye',
    raw: dark,
    map: null,
    regionValues,
    coverage: measured / Math.max(1, nominal),
    detail: { underEyeKind: dark > 0 ? kind : 'mixed' },
  };
}

// ---------------------------------------------------------------- spots

/** Spot radii searched: 2–5.6 mm across (papules, pustules, macules). Smaller dots are mostly follicles and pores. */
const SPOT_RADII_MM = [1.0, 1.4, 2.0, 2.8];

interface Candidate {
  x: number;
  y: number;
  r: number;
  strength: number;
  channel: 'hb' | 'mel';
}

/**
 * Scale-space blob search on a pre-smoothed (sigma0) plane: difference of
 * Gaussians at each spot radius, local maxima in space and scale, a
 * threshold of the larger of an absolute contrast and 4× the noise left in
 * that band, and a roundness test that rejects lines and folds.
 */
function blobCandidates(plane: Plane, mask: Uint8Array, px: number, absThreshold: number, noise: number, sigma0: number, channel: 'hb' | 'mel'): Candidate[] {
  const { w, h } = plane;
  const out: Candidate[] = [];
  const responses: Float32Array[] = [];
  const thresholds: number[] = [];
  for (const rMm of SPOT_RADII_MM) {
    const s = Math.max(0.6, (rMm * px) / Math.SQRT2);
    const a = blurArray(plane.d, w, h, s);
    const b = blurArray(plane.d, w, h, 1.6 * s);
    const r = new Float32Array(w * h);
    for (let i = 0; i < r.length; i++) r[i] = a[i] - b[i];
    responses.push(r);
    // White noise left in this band (the plane was already smoothed by sigma0)
    // and the ordinary texture of this person's skin at this scale (pores,
    // fine hair, lighting): a spot must stand out from both.
    const gain = bandPassGain(Math.hypot(s, sigma0), Math.hypot(1.6 * s, sigma0));
    const texture = robustSigma(gather(r, mask));
    thresholds.push(Math.max(absThreshold, 4 * noise * Math.sqrt(gain), 4.5 * (Number.isFinite(texture) ? texture : 0)));
  }
  for (let k = 0; k < SPOT_RADII_MM.length; k++) {
    const r = responses[k];
    const rPx = SPOT_RADII_MM[k] * px;
    if (rPx < 1.2) continue;
    const margin = Math.ceil(rPx);
    const inner = erode(mask, w, h, margin);
    const t = thresholds[k];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = r[i];
        if (!inner[i] || v <= t) continue;
        if (v < r[i - 1] || v < r[i + 1] || v < r[i - w] || v < r[i + w] || v < r[i - w - 1] || v < r[i - w + 1] || v < r[i + w - 1] || v < r[i + w + 1]) continue;
        if (k > 0 && responses[k - 1][i] / thresholds[k - 1] > v / t) continue;
        if (k < SPOT_RADII_MM.length - 1 && responses[k + 1][i] / thresholds[k + 1] > v / t) continue;
        // Round, not a line: Hessian eigenvalue ratio of the response.
        const dxx = r[i - 1] - 2 * v + r[i + 1];
        const dyy = r[i - w] - 2 * v + r[i + w];
        const dxy = (r[i - w - 1] + r[i + w + 1] - r[i - w + 1] - r[i + w - 1]) / 4;
        const tr = dxx + dyy;
        const det = dxx * dyy - dxy * dxy;
        if (det <= 0 || (tr * tr) / det > 12) continue;
        out.push({ x: x + 0.5, y: y + 0.5, r: rPx, strength: v / t, channel });
      }
    }
  }
  return out;
}

export function detectSpots(ctx: MeasureContext): { spots: Spot[]; analysedPx: number } {
  const { frame, optics, anatomy } = ctx;
  const px = frame.pxPerMm;
  const { mask } = regionMask(ctx, SPOT_REGIONS);
  const analysedPx = countMask(mask);
  if (analysedPx < 400 || px < 1.2) return { spots: [], analysedPx };
  const sigma0 = Math.max(0.5, 0.15 * px);
  const hb = { w: frame.w, h: frame.h, d: blurArray(optics.hemoglobin.d, frame.w, frame.h, sigma0) };
  const mel = { w: frame.w, h: frame.h, d: blurArray(optics.melanin.d, frame.w, frame.h, sigma0) };
  const noiseHb = noiseSigma(optics.hemoglobin, optics.diffuse);
  const noiseMel = noiseSigma(optics.melanin, optics.diffuse);
  const cands = [...blobCandidates(hb, mask, px, SPOT_MIN_RED, noiseHb, sigma0, 'hb'), ...blobCandidates(mel, mask, px, SPOT_MIN_DARK, noiseMel, sigma0, 'mel')].sort(
    (a, b) => b.strength - a.strength,
  );
  // Merge overlapping candidates (across scales and channels): the strongest wins.
  const kept: Candidate[] = [];
  for (const c of cands) {
    if (kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < Math.max(k.r, c.r))) continue;
    kept.push(c);
  }
  const regionOf = (x: number, y: number): V5Region | null => {
    const i = Math.floor(y) * frame.w + Math.floor(x);
    for (const k of SPOT_REGIONS) if (anatomy.regions[k].shape[i]) return k;
    return null;
  };
  const spots = kept.slice(0, 150).map<Spot>((c) => ({
    x: c.x,
    y: c.y,
    r: c.r,
    tone: c.channel === 'hb' ? 'red' : 'dark',
    strength: c.strength,
    region: regionOf(c.x, c.y),
  }));
  return { spots, analysedPx };
}

export function measureBlemishes(ctx: MeasureContext, spots: Spot[], analysedPx: number): Measurement {
  const { frame } = ctx;
  const { nominal } = regionMask(ctx, SPOT_REGIONS);
  if (analysedPx < 400) return { key: 'blemishes', raw: null, map: null, regionValues: {}, coverage: analysedPx / Math.max(1, nominal) };
  const areaCm2 = analysedPx / (frame.pxPerMm * frame.pxPerMm) / 100;
  // A mark right at the detection threshold counts nothing, one twice as
  // strong counts fully: borderline candidates that come and go with noise or
  // re-compression barely move the score.
  const weight = (s: Spot) => Math.min(1, Math.max(0, s.strength - 1));
  const total = spots.reduce((sum, s) => sum + weight(s), 0);
  const regionValues: Partial<Record<V5Region, number>> = {};
  for (const s of spots) if (s.region) regionValues[s.region] = (regionValues[s.region] ?? 0) + weight(s);
  const red = spots.filter((s) => s.tone === 'red').length;
  const tone = spots.length === 0 ? 'mixed' : red >= 0.7 * spots.length ? 'red' : red <= 0.3 * spots.length ? 'dark' : 'mixed';
  return {
    key: 'blemishes',
    raw: (10 * total) / Math.max(0.5, areaCm2),
    map: null,
    regionValues,
    coverage: analysedPx / Math.max(1, nominal),
    detail: { spotTone: tone },
  };
}
