import type { MetricKey, QualityIssueCode } from '../skin-analysis/types';
import { buildAnatomy, type V5Region } from './anatomy';
import { decodePhoto } from './decode';
import { ScanError } from './errors';
import { detectFaces, faceMesh, parseFace, roiFromMesh } from './face-models';
import { buildFrame } from './frame';
import {
  detectSpots,
  hairStats,
  measureBlemishes,
  measurePigmentation,
  measureRedness,
  measureTexture,
  regionAreas,
  SPOT_REGIONS,
  spotMask,
  type MeasureContext,
  type Measurement,
  type Spot,
} from './measure';
import { delaunay, facing, locate, maskFacing, project, type Located, type Triangles, type ViewGeometry } from './mesh-map';
import { computeOptics } from './optics';
import { assessQuality, type QualityReport } from './quality';
import { FOREHEAD_TOP, IRIS_A, IRIS_B, SUBNASALE } from './topology';

/**
 * Dr Maher Vision AI v5.5 — the side views of a guided face scan.
 *
 * The live face scan takes three photos: the front, then the head turned to
 * each side. The front photo is analysed exactly as in v5.0 and decides
 * whether the scan can go ahead. Each side photo then adds what it sees
 * better than the front:
 *
 *  - Colour and texture: each cheek is seen face-on in its side photo. Per
 *    region, the measurements of all photos are averaged, weighted by how
 *    squarely the region faced the camera (cos² of the landmark mesh's
 *    normal) and how much skin was measured; the front-view result is then
 *    shifted by the difference this makes. With the front photo alone the
 *    result is exactly v5.0's.
 *  - Spots: a spot is matched across photos through the landmark mesh. Its
 *    strength becomes the mean over every photo that could see it, a photo
 *    that saw the place but found nothing counting as "at the threshold".
 *    A mark seen in two photos keeps its weight; a borderline candidate that
 *    only one photo out of several shows (noise, compression, a reflection)
 *    loses most of it. Side photos also add the parts of the cheeks and jaw
 *    the front photo saw too obliquely.
 *  - Shine and under-eye darkness depend on where the light is relative to
 *    the face, which changes as the head turns, so they come from the front
 *    photo only.
 *
 * A side photo that cannot be used (blurry, not turned enough, …) is left
 * out with a note; it never fails the scan.
 */

export type SideKey = 'L' | 'R';
export type SideDrop = 'unreadable' | 'no_face' | 'angle' | 'quality' | 'expression' | 'covered' | 'duplicate' | 'time';

export interface FrontState {
  ctx: MeasureContext;
  spots: Spot[];
  analysedPx: number;
  measurements: Record<MetricKey, Measurement>;
}

interface SideView {
  side: SideKey;
  ctx: MeasureContext;
  spots: Spot[];
  colour: { pigmentation: Measurement; redness: Measurement };
  texture: Measurement | null;
  yaw: number;
}

export interface ViewsResult {
  measurements: Record<MetricKey, Measurement>;
  spots: Spot[];
  used: SideKey[];
  dropped: SideDrop[];
  diagnostics: Record<string, number>;
}

export interface SideOptions {
  maxInputPixels: number;
  maxSide: number;
  deadline: number;
}

/** Head turn accepted for a side photo (degrees). */
export const SIDE_YAW_MIN = 18;
export const SIDE_YAW_MAX = 55;
/** Time a side photo needs (decode → measurements); later side photos are skipped rather than risk a time-out. */
const SIDE_BUDGET_MS = 6000;
/** A region counts as "seen" in a photo when it faces the camera at least this squarely (cos). */
const SEEN = 0.5;
/**
 * Spots from two photos closer than this (mm, in the front photo) are the
 * same mark. The landmark mesh lines the photos up to about 2–4 mm on the
 * cheeks (synthetic side views, December 2026: median 3.6 mm).
 */
const MATCH_MM = 4;

const SIDE_BLOCKING: QualityIssueCode[] = [
  'multiple_faces',
  'face_too_small',
  'face_cropped',
  'sunglasses',
  'glasses',
  'too_dark',
  'too_bright',
  'not_color',
  'blurry',
  'filter_detected',
];

/**
 * Midline landmarks for the side photo's scale: the top of the forehead and
 * the bottom of the nose. Their vertical distance hardly changes when the
 * head turns, and a smile does not move them.
 */
const SCALE_TOP = FOREHEAD_TOP;
const SCALE_BOTTOM = SUBNASALE;

/** Vertical forehead-to-nose distance, perpendicular to the eye line, in the points' own pixels. */
function midlineHeight(points: Float32Array, stride: 2 | 3, roll: number): number {
  const dx = points[SCALE_BOTTOM * stride] - points[SCALE_TOP * stride];
  const dy = points[SCALE_BOTTOM * stride + 1] - points[SCALE_TOP * stride + 1];
  return Math.abs(-Math.sin(roll) * dx + Math.cos(roll) * dy);
}

/**
 * The eye distance (photo pixels) the side photo's face would show face-on:
 * its midline height divided by the front photo's midline height per eye
 * distance. Kept between the eye distance seen on the photo (a turn only
 * shortens it) and twice that (a 60° turn).
 */
export function sideSourceIod(frontPts: Float32Array, frontIod: number, sidePoints: Float32Array): number {
  const a = [sidePoints[IRIS_A * 3], sidePoints[IRIS_A * 3 + 1]];
  const b = [sidePoints[IRIS_B * 3], sidePoints[IRIS_B * 3 + 1]];
  const roll = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const seen = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const perIod = midlineHeight(frontPts, 2, 0) / frontIod;
  const iod = midlineHeight(sidePoints, 3, roll) / perIod;
  return Number.isFinite(iod) ? Math.min(2 * seen, Math.max(seen, iod)) : seen;
}

const COLOUR_REGIONS: V5Region[] = ['forehead', 'nose', 'cheekL', 'cheekR', 'chin'];
const TEXTURE_REGIONS: V5Region[] = ['forehead', 'cheekL', 'cheekR', 'chin', 'nose'];

const yieldNow = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A side photo whose smile differs from the front photo's by more than this is left out: the cheeks change shape, so the photos no longer line up. */
const SMILE_CHANGE = 0.4;

/** Is this a usable side photo, and which cheek faces the camera? */
export function judgeSide(q: QualityReport, frontSmile: number): { side: SideKey } | { drop: SideDrop } {
  const { yaw, pitch } = q.factors.pose;
  if (Math.abs(yaw) < SIDE_YAW_MIN || Math.abs(yaw) > SIDE_YAW_MAX || Math.abs(pitch) > 25) return { drop: 'angle' };
  if (q.issues.some((i) => SIDE_BLOCKING.includes(i))) return { drop: 'quality' };
  if (Math.abs(q.factors.expression.smile - frontSmile) > SMILE_CHANGE) return { drop: 'expression' };
  // Positive yaw: the image-left side of the face ("…L" regions) is turned to the camera.
  const side: SideKey = yaw > 0 ? 'L' : 'R';
  if ((q.factors.coverage[`cheek${side}`] ?? 0) < 0.35) return { drop: 'covered' };
  return { side };
}

async function readSide(buffer: Buffer, front: FrontState, options: SideOptions): Promise<SideView | SideDrop> {
  const late = () => Date.now() > options.deadline;
  try {
    if (Date.now() > options.deadline - SIDE_BUDGET_MS) return 'time';
    const photo = await decodePhoto(buffer, { maxInputPixels: options.maxInputPixels, maxSide: options.maxSide });
    await yieldNow();
    const detections = await detectFaces(photo);
    if (!detections.length) return 'no_face';
    const mesh = await faceMesh(photo, detections[0]);
    if (mesh.presence < 0.5) return 'no_face';
    if (late()) return 'time';
    await yieldNow();
    const sourceIod = sideSourceIod(front.ctx.frame.pts, front.ctx.frame.iod, mesh.points);
    const frame = await buildFrame(photo, mesh.points, { side: true, sourceIod });
    const parsing = await parseFace(photo, roiFromMesh(mesh.points, 2.0));
    const anatomy = buildAnatomy(frame, parsing);
    if (late()) return 'time';
    await yieldNow();
    const optics = computeOptics(frame, anatomy);
    const quality = assessQuality(photo, detections, frame, anatomy, optics);
    const judged = judgeSide(quality, front.ctx.expression.smile);
    if ('drop' in judged) return judged.drop;
    if (late()) return 'time';
    await yieldNow();
    // Hair: what the front photo found (beard, stubble), plus hair the parser sees on this photo (hair falling across a cheek).
    const hairy = new Set(front.ctx.hairy);
    for (const [k, s] of Object.entries(hairStats(frame, anatomy, optics)) as [V5Region, { hair: number }][]) if (s.hair > 0.35) hairy.add(k);
    const ctx: MeasureContext = { frame, anatomy, optics, expression: quality.factors.expression, hairy };
    const { spots } = detectSpots(ctx);
    await yieldNow();
    const colour = { pigmentation: measurePigmentation(ctx), redness: measureRedness(ctx) };
    await yieldNow();
    const texture = frame.pxPerMm >= 2.2 ? measureTexture(ctx, spots) : null;
    if (late()) return 'time';
    return { side: judged.side, ctx, spots, colour, texture, yaw: quality.factors.pose.yaw };
  } catch (error) {
    if (error instanceof ScanError && error.code === 'timeout') return 'time';
    return 'unreadable';
  }
}

// ---------------------------------------------------------------- fusion helpers

export interface ViewLink {
  geom: ViewGeometry;
  cos: Float32Array;
  ctx: MeasureContext;
  mask: Uint8Array;
}

function link(ctx: MeasureContext, tris: Triangles): ViewLink {
  const geom = { pts: ctx.frame.pts, depth: ctx.frame.depth };
  return { geom, cos: facing(geom, tris), ctx, mask: spotMask(ctx) };
}

function regionFacing(view: ViewLink, tris: Triangles, keys: V5Region[]): Partial<Record<V5Region, number>> {
  const out: Partial<Record<V5Region, number>> = {};
  for (const k of keys) {
    const f = maskFacing(view.geom, tris, view.cos, view.ctx.anatomy.regions[k].shape, view.ctx.frame.w);
    if (Number.isFinite(f)) out[k] = f;
  }
  return out;
}

type RegionNumbers = Partial<Record<V5Region, number>>;

interface RegionEvidence {
  values: RegionNumbers;
  areas: RegionNumbers;
  facing: RegionNumbers;
}

/**
 * Per region: the facing- and area-weighted mean over the photos, and the
 * most skin any photo measured there. evidence[0] is the front photo and
 * always counts; a side photo counts for a region only where it faces that
 * region at least moderately (cos ≥ 0.5).
 */
export function fuseRegionValues(evidence: RegionEvidence[], keys: V5Region[]): { values: RegionNumbers; areas: RegionNumbers } {
  const values: RegionNumbers = {};
  const areas: RegionNumbers = {};
  for (const k of keys) {
    let sw = 0;
    let sx = 0;
    let amax = 0;
    for (const [i, e] of evidence.entries()) {
      const x = e.values[k];
      const a = e.areas[k];
      const f = e.facing[k];
      if (x === undefined || a === undefined || f === undefined || !(f > 0) || !Number.isFinite(x)) continue;
      if (i > 0 && f < SEEN) continue;
      const w = f * f * a;
      sw += w;
      sx += w * x;
      amax = Math.max(amax, a);
    }
    if (sw > 0) {
      values[k] = sx / sw;
      areas[k] = amax;
    }
  }
  return { values, areas };
}

/** Regions every photo of a guided scan sees squarely: they tie each side photo to the front photo. */
const REFERENCE_REGIONS: V5Region[] = ['forehead', 'chin', 'nose'];
/** A side photo whose reference regions read more than this factor away from the front photo's is not used for that measurement. */
const MAX_GAIN = 2;

/**
 * Tie a side photo to the front photo. Sharpness, noise and light differ a
 * little between photos, and every measurement here is a contrast, so the
 * side photo's values are scaled by the gain that makes its reference
 * regions (forehead, chin, nose: seen squarely in every photo) read as in
 * the front photo; the side photo then only adds how its cheek compares
 * with them. `eps` (a quarter of the front photo's face-wide value) keeps
 * the gain near 1 when the reference reads near zero. If the gain is
 * beyond ×2 either way, the photos disagree about the same skin (a smeared
 * or badly lit side photo) and it is left out.
 */
export function referenceGain(front: RegionEvidence, side: RegionEvidence, eps: number): number | null {
  let sf = 0;
  let ss = 0;
  let a = 0;
  for (const k of REFERENCE_REGIONS) {
    const xf = front.values[k];
    const xs = side.values[k];
    const w = front.areas[k];
    if (xf === undefined || xs === undefined || w === undefined || !Number.isFinite(xf) || !Number.isFinite(xs)) continue;
    if ((front.facing[k] ?? 0) < SEEN || (side.facing[k] ?? 0) < SEEN) continue;
    sf += w * xf;
    ss += w * xs;
    a += w;
  }
  if (!(a > 0)) return null;
  const gain = (sf / a + eps) / (ss / a + eps);
  return gain >= 1 / MAX_GAIN && gain <= MAX_GAIN ? gain : null;
}

function scaled(e: RegionEvidence, gain: number): RegionEvidence {
  const values: RegionNumbers = {};
  for (const [k, x] of Object.entries(e.values) as [V5Region, number][]) values[k] = x * gain;
  return { ...e, values };
}

/** Area-weighted mean over the regions present in both. */
export function areaMean(values: RegionNumbers, areas: RegionNumbers): number {
  let s = 0;
  let a = 0;
  for (const [k, x] of Object.entries(values) as [V5Region, number][]) {
    const w = areas[k];
    if (w === undefined || !Number.isFinite(x)) continue;
    s += w * x;
    a += w;
  }
  return a > 0 ? s / a : NaN;
}

// ---------------------------------------------------------------- spots

interface FusedSpot {
  x: number;
  y: number;
  /** Radius in mm. */
  rMm: number;
  tone: Spot['tone'];
  region: V5Region | null;
  loc: Located;
  /** Strength per view index where detected. */
  found: Map<number, number>;
}

/**
 * Spots of every view in front-view coordinates, each with the mean
 * strength over the views that could see its place (a view that saw the
 * place but found nothing counts as 1, the detection threshold).
 */
export function fuseSpots(views: ViewLink[], spotsPerView: Spot[][], tris: Triangles): { spots: Spot[]; diagnostics: Record<string, number> } {
  const front = views[0];
  const px0 = front.ctx.frame.pxPerMm;
  const fused: FusedSpot[] = [];
  const regionOf = (x: number, y: number): V5Region | null => {
    const { w, h } = front.ctx.frame;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return null;
    for (const k of SPOT_REGIONS) if (front.ctx.anatomy.regions[k].shape[iy * w + ix]) return k;
    return null;
  };

  // Front spots first, at their own positions.
  for (const s of spotsPerView[0]) {
    const loc = locate(front.geom, tris, front.cos, s.x, s.y, -1);
    if (!loc) continue;
    fused.push({ x: s.x, y: s.y, rMm: s.r / px0, tone: s.tone, region: s.region, loc, found: new Map([[0, s.strength]]) });
  }
  let matched = 0;
  let added = 0;
  /** Distances (mm) from each side-view spot to the nearest front-view spot, for tuning the match tolerance. */
  const nearestMm: number[] = [];
  for (let v = 1; v < views.length; v++) {
    const view = views[v];
    const pxV = view.ctx.frame.pxPerMm;
    for (const s of spotsPerView[v]) {
      // Only where this view sees the skin well; folded-over parts are never mapped.
      const loc = locate(view.geom, tris, view.cos, s.x, s.y, 0.3);
      if (!loc) continue;
      const [fx, fy] = project(loc, tris, front.geom);
      const rMm = s.r / pxV;
      const tol = Math.max(MATCH_MM, rMm) * px0;
      let best: FusedSpot | null = null;
      let bestD = Infinity;
      let nearest = Infinity;
      for (const f of fused) if (f.found.has(0)) nearest = Math.min(nearest, Math.hypot(f.x - fx, f.y - fy) / px0);
      if (Number.isFinite(nearest)) nearestMm.push(nearest);
      for (const f of fused) {
        if (f.found.has(v)) continue;
        const d = Math.hypot(f.x - fx, f.y - fy);
        if (d < Math.max(tol, f.rMm * px0) && d < bestD) {
          best = f;
          bestD = d;
        }
      }
      if (best) {
        best.found.set(v, s.strength);
        matched++;
        continue;
      }
      const region = regionOf(fx, fy);
      if (!region) continue;
      fused.push({ x: fx, y: fy, rMm, tone: s.tone, region, loc, found: new Map([[v, s.strength]]) });
      added++;
    }
  }

  // Which views could see each spot's place.
  const seenBy = (f: FusedSpot, v: number): boolean => {
    if (f.found.has(v)) return true;
    const view = views[v];
    if (view.cos[f.loc.triangle] < SEEN) return false;
    const [x, y] = project(f.loc, tris, view.geom);
    const r = f.rMm * view.ctx.frame.pxPerMm;
    const { w, h } = view.ctx.frame;
    for (const [dx, dy] of [
      [0, 0],
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ]) {
      const ix = Math.floor(x + dx);
      const iy = Math.floor(y + dy);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h || !view.mask[iy * w + ix]) return false;
    }
    return true;
  };

  const out: Spot[] = [];
  let dropped = 0;
  let confirmed = 0;
  for (const f of fused) {
    let sum = 0;
    let n = 0;
    let maxStrength = 0;
    for (let v = 0; v < views.length; v++) {
      if (!seenBy(f, v)) continue;
      const s = f.found.get(v);
      sum += s ?? 1;
      n++;
      if (s !== undefined) maxStrength = Math.max(maxStrength, s);
    }
    if (n === 0) {
      // Found where no view counts as seeing it well (the edge of the measured area): keep it as found.
      for (const s of f.found.values()) {
        sum += s;
        n++;
        maxStrength = Math.max(maxStrength, s);
      }
    }
    const detections = f.found.size;
    if (detections >= 2) confirmed++;
    // Listed (for counts and the overlay) when confirmed, when only one view could see it, or when clearly strong.
    if (detections < 2 && n >= 2 && maxStrength < 2) {
      dropped++;
      continue;
    }
    out.push({ x: f.x, y: f.y, r: f.rMm * px0, tone: f.tone, region: f.region, strength: Math.max(1, sum / n) });
  }
  out.sort((a, b) => b.strength - a.strength);
  nearestMm.sort((a, b) => a - b);
  const q = (p: number) => (nearestMm.length ? nearestMm[Math.min(nearestMm.length - 1, Math.floor(p * nearestMm.length))] : NaN);
  return {
    spots: out.slice(0, 150),
    diagnostics: {
      spotsMatched: matched,
      spotsAdded: added,
      spotsConfirmed: confirmed,
      spotsUnconfirmed: dropped,
      sideToFrontMm_p25: q(0.25),
      sideToFrontMm_p50: q(0.5),
      sideWithin5mm: nearestMm.filter((d) => d < 5).length,
    },
  };
}

// ---------------------------------------------------------------- main

/** Read the side photos and combine them with the front photo's measurements. */
export async function addSideViews(front: FrontState, sides: Buffer[], options: SideOptions): Promise<ViewsResult> {
  const dropped: SideDrop[] = [];
  const read: SideView[] = [];
  for (const buffer of sides) {
    const r = await readSide(buffer, front, options);
    if (typeof r === 'string') dropped.push(r);
    else if (read.some((s) => s.side === r.side)) dropped.push('duplicate');
    else read.push(r);
  }
  if (!read.length) return { measurements: front.measurements, spots: front.spots, used: [], dropped, diagnostics: {} };

  const tris = delaunay(front.ctx.frame.pts);
  const views = [link(front.ctx, tris), ...read.map((s) => link(s.ctx, tris))];
  const diagnostics: Record<string, number> = {};
  diagnostics.pxPerMm_front = front.ctx.frame.pxPerMm / (front.ctx.frame.iod / front.ctx.frame.sourceIod);
  for (const s of read) {
    diagnostics[`yaw_${s.side}`] = s.yaw;
    // Photo pixels per mm, comparable between the photos (the frames are scaled differently).
    diagnostics[`pxPerMm_${s.side}`] = s.ctx.frame.pxPerMm / (s.ctx.frame.iod / s.ctx.frame.sourceIod);
  }
  const m = { ...front.measurements };

  // Colour: per-region fusion, applied as a shift of the front-view value.
  const faceColour = views.map((v) => regionFacing(v, tris, COLOUR_REGIONS));
  for (const key of ['pigmentation', 'redness'] as const) {
    const f0 = front.measurements[key];
    if (f0.raw === null) continue;
    const frontEvidence: RegionEvidence = { values: f0.regionValues, areas: f0.regionAreas ?? {}, facing: faceColour[0] };
    const evidence: RegionEvidence[] = [frontEvidence];
    read.forEach((s, i) => {
      if (s.colour[key].raw === null) return;
      const e = { values: s.colour[key].regionValues, areas: s.colour[key].regionAreas ?? {}, facing: faceColour[i + 1] };
      const gain = referenceGain(frontEvidence, e, 0.25 * f0.raw!);
      diagnostics[`${key}_gain_${s.side}`] = gain ?? NaN;
      if (gain !== null) evidence.push(scaled(e, gain));
    });
    if (evidence.length < 2) continue;
    const fusedRegions = fuseRegionValues(evidence, COLOUR_REGIONS);
    const F = areaMean(fusedRegions.values, fusedRegions.areas);
    const F0 = areaMean(f0.regionValues, f0.regionAreas ?? {});
    if (!Number.isFinite(F) || !Number.isFinite(F0)) continue;
    diagnostics[`${key}_front`] = f0.raw;
    m[key] = { ...f0, raw: Math.max(0, f0.raw + F - F0), regionValues: fusedRegions.values };
    diagnostics[`${key}_fused`] = m[key].raw!;
  }

  // Texture: the same in relief power (raw²).
  const t0 = front.measurements.texture;
  if (t0.raw !== null && t0.regionPower) {
    const faceTex = views.map((v) => regionFacing(v, tris, TEXTURE_REGIONS));
    const frontEvidence: RegionEvidence = { values: t0.regionPower, areas: t0.regionAreas ?? {}, facing: faceTex[0] };
    const evidence: RegionEvidence[] = [frontEvidence];
    read.forEach((s, i) => {
      if (!s.texture?.regionPower) return;
      const e = { values: s.texture.regionPower, areas: s.texture.regionAreas ?? {}, facing: faceTex[i + 1] };
      const gain = referenceGain(frontEvidence, e, 0.25 * t0.raw! * t0.raw!);
      diagnostics[`texture_gain_${s.side}`] = gain ?? NaN;
      if (gain !== null) evidence.push(scaled(e, gain));
    });
    if (evidence.length > 1) {
      const fusedRegions = fuseRegionValues(evidence, TEXTURE_REGIONS);
      const P = areaMean(fusedRegions.values, fusedRegions.areas);
      const P0 = areaMean(t0.regionPower, t0.regionAreas ?? {});
      if (Number.isFinite(P) && Number.isFinite(P0)) {
        diagnostics.texture_front = t0.raw;
        m.texture = { ...t0, raw: Math.sqrt(Math.max(0, t0.raw * t0.raw + P - P0)) };
        diagnostics.texture_fused = m.texture.raw!;
      }
    }
  }

  // Spots and the blemish score.
  const { spots, diagnostics: spotDiag } = fuseSpots(views, [front.spots, ...read.map((s) => s.spots)], tris);
  Object.assign(diagnostics, spotDiag);
  const px0 = front.ctx.frame.pxPerMm;
  const frontAreas = regionAreas(front.ctx, SPOT_REGIONS, views[0].mask);
  let gainMm2 = 0;
  const spotFacing = views.map((v) => regionFacing(v, tris, SPOT_REGIONS));
  for (const k of SPOT_REGIONS) {
    let best = frontAreas[k] ?? 0;
    read.forEach((s, i) => {
      if ((spotFacing[i + 1][k] ?? 0) < SEEN) return;
      best = Math.max(best, regionAreas(s.ctx, [k], views[i + 1].mask)[k] ?? 0);
    });
    gainMm2 += best - (frontAreas[k] ?? 0);
  }
  const analysedPx = front.analysedPx + gainMm2 * px0 * px0;
  diagnostics.spotAreaGainMm2 = gainMm2;
  if (front.measurements.blemishes.raw !== null) {
    m.blemishes = { ...measureBlemishes(front.ctx, spots, analysedPx), coverage: front.measurements.blemishes.coverage };
  }

  return { measurements: m, spots, used: read.map((s) => s.side), dropped, diagnostics };
}
