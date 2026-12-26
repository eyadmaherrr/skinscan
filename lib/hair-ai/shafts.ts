import {
  blur,
  boxMean,
  grayOpen,
  hessianEigen,
  hypot2,
  otsu,
  percentile,
  median,
  removeSmall,
  sample,
  thin,
  type Gray,
} from './raster';
import { scalpLikeMask } from './quality';
import type { Point } from './types';

/**
 * Hair shaft detection (deterministic, no trained model).
 *
 * 1. Dark-ridge enhancement: Frangi vesselness over several Gaussian scales,
 *    so both thin (vellus-like) and thick (terminal) shafts respond.
 * 2. Mask = strong ridge response AND darker than the local surroundings.
 * 3. Skeleton (Zhang–Suen) → graph of branches between end points and
 *    junctions; short spurs pruned.
 * 4. Branches that continue straight through a junction are one hair
 *    (crossing hairs); branches that fan out from a junction are separate
 *    hairs (a possible follicular unit).
 * 5. Width per hair: full width at half depth of the intensity profile across
 *    the shaft, sampled along its length (sub-pixel, independent of the mask
 *    threshold). Median of the samples.
 *
 * 6. Pieces of one hair broken by a crossing hair are joined end to end.
 * 7. Two parallel traces of one hair are joined side to side: the two dark
 *    edges of a grey/white (silver) shaft, whose light middle is not dark
 *    enough to be traced, and the two halves of a thick shaft split by its
 *    shine (engine 1.2, from real microscope frames).
 *
 * Known limits (reported with every result): light/grey/white hairs on a
 * light scalp and hairs lying in thick overlapping bundles are under-counted;
 * a hair leaving the frame and re-entering counts twice.
 */

export interface Hair {
  id: number;
  points: Point[];
  length: number;
  /** Full width at half depth, analysis pixels; null if it could not be measured. */
  width: number | null;
  /** Interquartile range / median of the width samples. */
  widthSpread: number | null;
  contrast: number;
  ends: [Point, Point];
  confidence: number;
  /** A grey/white shaft rebuilt from its two dark edges (step 7). */
  pale?: boolean;
}

export interface Fan {
  /** A junction from which ≥ 2 distinct hairs leave: candidate shared exit point. */
  x: number;
  y: number;
  hairIds: number[];
}

export interface ShaftResult {
  mask: Uint8Array;
  coverage: number;
  hairs: Hair[];
  fans: Fan[];
}

// 7.5 for thick shafts at high magnification (a USB microscope at its
// closest focus shows terminal hairs 20–30 px wide even at 640 × 480).
const SIGMAS = [1, 1.8, 3, 5, 7.5];

/**
 * Radius of the grey opening that removes the light's reflection from shiny
 * shafts (a bright stripe 2–3 px wide down the middle of each hair at 640 ×
 * 480 on a ring-LED microscope). Proportional to image size. Kept small on
 * purpose: a wider opening also fills the narrow scalp wedge between hairs
 * leaving one opening, and on the 2026-12-12 frames radius 2 lost hairs.
 */
export function highlightRadius(w: number, h: number): number {
  return Math.max(1, Math.round(Math.min(w, h) / 480));
}

/**
 * exits: follicular openings found first (follicles.ts). Branches meeting at
 * a junction on an opening are separate hairs leaving it, never one hair
 * passing through.
 */
export function detectShafts(l: Gray, field: Uint8Array, exits: { x: number; y: number; r: number }[] = []): ShaftResult {
  const seg = segmentShafts(l, field);
  return { mask: seg.mask, coverage: seg.coverage, ...traceShafts(l, seg, exits) };
}

export interface ShaftSegmentation {
  mask: Uint8Array;
  coverage: number;
  bestSigma: Float32Array;
  /** The luma with reflection stripes removed (what shafts were found and measured on). */
  toned: Gray;
  /** The optical field the mask was made in (for telling skin from a shaft's light middle). */
  field?: Uint8Array;
}

/** Steps 1–2: the hair mask (the expensive part, run once per image). */
export function segmentShafts(l: Gray, field: Uint8Array): ShaftSegmentation {
  const { width: w, height: h } = l;
  const n = w * h;
  // 0. Shiny shafts: remove the thin reflection stripe so each hair is one dark band.
  const toned = grayOpen(l, highlightRadius(w, h));
  l = toned;

  // 1. Multi-scale Frangi vesselness for dark ridges.
  const vessel = new Float32Array(n);
  const bestSigma = new Float32Array(n);
  for (const sigma of SIGMAS) {
    const s = blur(l, sigma);
    const { lambdaMax, lambdaMin } = hessianEigen(s, sigma);
    let maxS = 0;
    for (let i = 0; i < n; i++) {
      const sv = hypot2(lambdaMax[i], lambdaMin[i]);
      if (sv > maxS) maxS = sv;
    }
    const c = Math.max(1e-6, maxS / 2);
    for (let i = 0; i < n; i++) {
      const l1 = lambdaMax[i];
      if (l1 <= 0 || !field[i]) continue;
      const rb = Math.abs(lambdaMin[i]) / l1;
      const sv = hypot2(l1, lambdaMin[i]);
      const v = Math.exp(-(rb * rb) / 0.5) * (1 - Math.exp(-(sv * sv) / (2 * c * c)));
      if (v > vessel[i]) {
        vessel[i] = v;
        bestSigma[i] = sigma;
      }
    }
  }

  // 2. Threshold: Otsu on the response inside the field, plus local darkness.
  const inField: number[] = [];
  for (let i = 0; i < n; i += 2) if (field[i]) inField.push(vessel[i]);
  const hi = percentile(inField, 99.5) || 1;
  const t = Math.max(otsu(inField, 1e-4, hi), hi * 0.08);
  // "Darker than its surroundings" needs a window wider than the hair: for a
  // hair 20 px wide a fixed 17 px window sees only hair, so the middle of a
  // thick shaft failed and only its edges were kept. The window grows with the
  // scale that responded (≥ 3σ, about 1.5 hair widths each side).
  const baseR = Math.max(6, Math.round(Math.min(w, h) / 60));
  const localBySigma = new Map<number, Gray>();
  const localFor = (sigma: number) => {
    const r = Math.max(baseR, Math.round(3 * sigma));
    let g = localBySigma.get(r);
    if (!g) {
      g = boxMean(l, r);
      localBySigma.set(r, g);
    }
    return g;
  };
  const locals = new Map<number, Gray>(SIGMAS.map((sg) => [sg, localFor(sg)]));
  const mask = new Uint8Array(n);
  let fieldCount = 0;
  let hairCount = 0;
  for (let i = 0; i < n; i++) {
    if (!field[i]) continue;
    fieldCount++;
    if (vessel[i] >= t && l.data[i] < (locals.get(bestSigma[i]) ?? locals.get(SIGMAS[0])!).data[i] - 2.5) {
      mask[i] = 1;
    }
  }
  const scale = Math.max(w, h) / 1600;
  removeSmall(mask, w, h, Math.max(18, Math.round(40 * scale * scale)));
  for (let i = 0; i < n; i++) hairCount += mask[i];
  return { mask, coverage: fieldCount ? hairCount / fieldCount : 0, bestSigma, toned, field };
}

/** Steps 3–5: individual hairs and the junctions they fan out from. Cheap; may run twice. */
/** Per segmentation: its skeleton and finely blurred luma (read only, shared by both traces). */
const traceCache = new WeakMap<ShaftSegmentation, { skel: Uint8Array; fine: Gray }>();

export function traceShafts(
  l: Gray,
  seg: ShaftSegmentation,
  exits: { x: number; y: number; r: number }[] = [],
  opts: { joinParallel?: boolean } = {},
): { hairs: Hair[]; fans: Fan[] } {
  const { width: w, height: h } = l;
  const { mask, bestSigma } = seg;
  const scale = Math.max(w, h) / 1600;

  // 3. Skeleton graph. The skeleton and the fine blur below do not depend on
  //    the exits, and the engine traces each image twice (before and after
  //    the openings are known): both are made once per segmentation.
  let pre = traceCache.get(seg);
  if (!pre) {
    pre = { skel: thin(mask, w, h), fine: blur(seg.toned ?? l, 0.7) };
    traceCache.set(seg, pre);
  }
  const skel = pre.skel;
  const graph = buildGraph(skel, w, h);
  const spur = Math.max(6, Math.round(8 * scale));
  pruneSpurs(graph, spur);
  for (const node of graph.nodes) {
    if (node.branches.length >= 2 && exits.some((e) => Math.hypot(e.x - node.x, e.y - node.y) <= e.r + 3)) node.exit = true;
  }
  collapseJunctions(graph, bestSigma);

  // 4. Merge straight continuations through junctions.
  const hairsRaw = mergeBranches(graph);

  // 5. Widths and filtering (on the toned luma: a reflection stripe would split the profile).
  const fine = pre.fine;
  const minLength = Math.max(12, Math.round(14 * scale));
  const hairs: Hair[] = [];
  const branchToHair = new Map<number, number>();
  for (const chain of hairsRaw) {
    const points = chain.points;
    const length = polylineLength(points);
    if (length < minLength) continue;
    const sigmaHint = sigmaAlong(points, bestSigma, w);
    const widthInfo = measureWidth(fine, points, sigmaHint);
    // No cross-section darker than its sides anywhere along it: the rim of a
    // round spot or a texture line, not a shaft.
    if (widthInfo.width === null && widthInfo.depth < 6) continue;
    const id = hairs.length;
    for (const b of chain.branches) branchToHair.set(b, id);
    const contrast = widthInfo.depth;
    const widthKnown = widthInfo.width !== null;
    const confidence = clamp(
      0.3 + 0.35 * Math.min(1, contrast / 35) + 0.15 * Math.min(1, length / (minLength * 4)) + (widthKnown ? 0.05 : 0),
      0,
      0.85,
    );
    hairs.push({
      id,
      points: simplify(points, 1.2),
      length,
      width: widthInfo.width,
      widthSpread: widthInfo.spread,
      contrast,
      ends: [points[0], points[points.length - 1]],
      confidence,
    });
  }

  // 6. Pieces of one hair broken by a crossing hair or a reflection: join
  //    pieces that continue each other across a short gap. Then drop pieces
  //    too short for their width to be a hair (lint, skin creases).
  const bridged = bridgeGaps(hairs, exits);
  for (const [b, id] of branchToHair) branchToHair.set(b, bridged.remap[id]);
  const kept: Hair[] = [];
  const finalId = new Map<number, number>();
  bridged.hairs.forEach((hair, i) => {
    if (hair.width !== null && hair.length < 3 * hair.width) return;
    finalId.set(i, kept.length);
    kept.push({ ...hair, id: kept.length });
  });
  for (const [b, id] of branchToHair) {
    const f = finalId.get(id);
    if (f === undefined) branchToHair.delete(b);
    else branchToHair.set(b, f);
  }
  hairs.length = 0;
  hairs.push(...kept);

  // 7. Two traces of one hair lying side by side (silver shaft edges, a
  //    thick shaft split by its shine) become one hair of the full width.
  const skin = seg.field ? scalpLikeMask(l, seg.field) : null;
  for (let pass = 0; pass < 2 && opts.joinParallel !== false; pass++) {
    // Second pass: only scraps lying inside the hairs the first pass joined.
    const paired = joinParallelTraces(hairs, l, mask, skin, w, h, pass === 1, (pts) => {
      const m = measureWidth(fine, pts, sigmaAlong(pts, bestSigma, w));
      return m.width !== null ? { width: m.width, spread: m.spread } : null;
    });
    for (const [b, id] of branchToHair) {
      const f = paired.remap[id];
      if (f === undefined) branchToHair.delete(b);
      else branchToHair.set(b, f);
    }
    hairs.length = 0;
    hairs.push(...paired.hairs);
  }

  // Junctions where several distinct hairs meet without continuing through.
  const fans: Fan[] = [];
  for (const node of graph.nodes) {
    if (node.branches.length < 3 || node.removed) continue;
    const ids = new Set<number>();
    for (const b of node.branches) {
      const hid = branchToHair.get(b);
      if (hid !== undefined) ids.add(hid);
    }
    if (ids.size >= 2) fans.push({ x: node.x, y: node.y, hairIds: [...ids] });
  }

  return { hairs, fans };
}

/** Unit vector pointing out of a polyline at one end, from the last ~len px. */
function endDirection(points: Point[], atStart: boolean, len: number): Point {
  const pts = atStart ? points : [...points].reverse();
  const tip = pts[0];
  let ref = pts[pts.length - 1];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc >= len) {
      ref = pts[i];
      break;
    }
  }
  const dx = tip.x - ref.x;
  const dy = tip.y - ref.y;
  const n = Math.hypot(dx, dy) || 1;
  return { x: dx / n, y: dy / n };
}

const BOTH_ENDS = [true, false] as const;

/**
 * Joins hair pieces that continue each other across a short gap: the two
 * ends face each other (within 25°), the gap runs along the hair (within
 * 30°) with little sideways offset, the gap is at most 4 widths (≥ 10 px)
 * and the widths agree. Closest pairs first; each end joins once.
 * remap[old id] = index of the hair it ended up in.
 */
export function bridgeGaps(input: Hair[], exits: { x: number; y: number; r: number }[] = []): { hairs: Hair[]; remap: number[] } {
  // Hairs leaving one opening are separate hairs, never one hair broken there.
  const atExit = (p: Point) => exits.some((e) => Math.hypot(e.x - p.x, e.y - p.y) <= e.r + 4);
  const hairs = input.map((hh) => ({ ...hh, points: [...hh.points] }));
  const owner = input.map((_, i) => i);
  const alive = hairs.map(() => true);
  const COS_FACE = Math.cos((25 * Math.PI) / 180);
  const COS_ALONG = Math.cos((30 * Math.PI) / 180);
  for (;;) {
    let best: { i: number; j: number; ai: boolean; aj: boolean; d: number } | null = null;
    for (let i = 0; i < hairs.length; i++) {
      if (!alive[i]) continue;
      const hi = hairs[i];
      const wi = hi.width ?? 3;
      for (let j = i + 1; j < hairs.length; j++) {
        if (!alive[j]) continue;
        const hj = hairs[j];
        const wj = hj.width ?? 3;
        if (hi.width !== null && hj.width !== null && Math.max(wi, wj) / Math.max(0.5, Math.min(wi, wj)) > 1.6) continue;
        const width = (wi + wj) / 2;
        const maxGap = Math.max(10, 4 * width);
        for (const ai of BOTH_ENDS) {
          const pa = ai ? hi.points[0] : hi.points[hi.points.length - 1];
          for (const aj of BOTH_ENDS) {
            const pb = aj ? hj.points[0] : hj.points[hj.points.length - 1];
            const vx = pb.x - pa.x;
            const vy = pb.y - pa.y;
            // Most end pairs are far apart: settle those on the squared
            // distance (clear of the bar by far more than rounding) before the
            // exact Math.hypot the tests below compare.
            const d2 = vx * vx + vy * vy;
            if (d2 > maxGap * maxGap * (1 + 1e-9) || (best && d2 > best.d * best.d * (1 + 1e-9))) continue;
            const d = Math.hypot(vx, vy);
            // Ends that touch met at a junction, where the skeleton step already
            // decided whether they are one hair; only real gaps are bridged here.
            if (d <= 1.5 || d > maxGap || (best && d >= best.d)) continue;
            if (atExit(pa) || atExit(pb)) continue;
            const da = endDirection(hi.points, ai, Math.max(8, 3 * width));
            const db = endDirection(hj.points, aj, Math.max(8, 3 * width));
            if (da.x * db.x + da.y * db.y > -COS_FACE) continue;
            if ((da.x * vx + da.y * vy) / d < COS_ALONG) continue;
            if (Math.abs(da.x * vy - da.y * vx) > Math.max(3, 0.8 * width)) continue;
            best = { i, j, ai, aj, d };
          }
        }
      }
    }
    if (!best) break;
    const { i, j, ai, aj, d } = best;
    const a = hairs[i];
    const b = hairs[j];
    // Orient so a's chosen end meets b's chosen end: [a ... pa][pb ... b].
    const pa = ai ? [...a.points].reverse() : a.points;
    const pb = aj ? b.points : [...b.points].reverse();
    const len = a.length + b.length;
    const wAvg =
      a.width !== null && b.width !== null ? (a.width * a.length + b.width * b.length) / len : (a.width ?? b.width);
    hairs[i] = {
      ...a,
      points: [...pa, ...pb],
      length: len + d,
      width: wAvg,
      widthSpread: a.widthSpread !== null && b.widthSpread !== null ? Math.max(a.widthSpread, b.widthSpread) : (a.widthSpread ?? b.widthSpread),
      contrast: (a.contrast * a.length + b.contrast * b.length) / len,
      ends: [pa[0], pb[pb.length - 1]],
      confidence: Math.max(a.confidence, b.confidence),
    };
    alive[j] = false;
    for (let k = 0; k < owner.length; k++) if (owner[k] === j) owner[k] = i;
  }
  const index = new Map<number, number>();
  const out: Hair[] = [];
  hairs.forEach((hh, i) => {
    if (!alive[i]) return;
    index.set(i, out.length);
    out.push({ ...hh, id: out.length });
  });
  return { hairs: out, remap: owner.map((o) => index.get(o)!) };
}

/** Points every `step` px along a polyline (keeps both ends). */
function resample(points: Point[], step: number): Point[] {
  const out: Point[] = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!len) continue;
    let t = step - carry;
    while (t <= len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len });
      t += step;
    }
    carry = len - (t - step);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > 0.5) out.push(last);
  return out;
}

const COS_PARALLEL = Math.cos((12 * Math.PI) / 180);

/**
 * For each point of `dense`: the vector to the nearest point of `other` where
 * `other` runs alongside it — parallel within 12°, at most maxSep px away, and
 * beside it rather than past one of its ends. Null elsewhere.
 */
function alongside(dense: Point[], other: Point[], maxSep: number, parallel = true): (Point | null)[] {
  const out: (Point | null)[] = [];
  for (let k = 0; k < dense.length; k++) {
    const p = dense[k];
    const a = dense[Math.max(0, k - 1)];
    const b = dense[Math.min(dense.length - 1, k + 1)];
    const tn = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const tx = (b.x - a.x) / tn;
    const ty = (b.y - a.y) / tn;
    let best = Infinity;
    let vx = 0;
    let vy = 0;
    let cos = 0;
    let pastEnd = true;
    for (let i = 1; i < other.length; i++) {
      const q0 = other[i - 1];
      const q1 = other[i];
      const dx = q1.x - q0.x;
      const dy = q1.y - q0.y;
      const len2 = dx * dx + dy * dy;
      if (!len2) continue;
      const raw = ((p.x - q0.x) * dx + (p.y - q0.y) * dy) / len2;
      const t = clamp(raw, 0, 1);
      const x = q0.x + t * dx;
      const y = q0.y + t * dy;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best) {
        best = d;
        vx = x - p.x;
        vy = y - p.y;
        const len = Math.sqrt(len2);
        cos = Math.abs((tx * dx + ty * dy) / len);
        pastEnd = (i === 1 && raw < 0) || (i === other.length - 1 && raw > 1);
      }
    }
    out.push(best <= maxSep && (!parallel || cos >= COS_PARALLEL) && !pastEnd ? { x: vx, y: vy } : null);
  }
  return out;
}

/** Nulls replaced by the nearest known vector (null if none is known). */
function fillOffsets(off: (Point | null)[]): Point[] | null {
  const known: number[] = [];
  off.forEach((v, i) => v && known.push(i));
  if (!known.length) return null;
  return off.map((v, i) => {
    if (v) return v;
    let best = known[0];
    for (const k of known) if (Math.abs(k - i) < Math.abs(best - i)) best = k;
    return off[best]!;
  });
}

/** Distance from p to a polyline, signed by which side of it p lies on. */
function signedOffset(p: Point, points: Point[]): number {
  let best = Infinity;
  let sign = 1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < best) {
      best = d;
      sign = dx * (p.y - a.y) - dy * (p.x - a.x) >= 0 ? 1 : -1;
    }
  }
  return best * sign;
}

/** Whether the middle of the gap between two side-by-side traces is about as light as the darker of the two outer sides. */
function betweenAsLightAsOutside(l: Gray, from: Point[], across: (Point | null)[], wTo: number, wFrom: number): boolean {
  const { width: w, height: h, data } = l;
  const mid: number[] = [];
  const near: number[] = [];
  const far: number[] = [];
  across.forEach((v, k) => {
    if (!v) return;
    const d = Math.hypot(v.x, v.y);
    if (!d) return;
    const read = (t: number, into: number[]) => {
      const x = Math.round(from[k].x + (v.x * t) / d);
      const y = Math.round(from[k].y + (v.y * t) / d);
      if (x >= 0 && y >= 0 && x < w && y < h) into.push(data[y * w + x]);
    };
    for (const t of [-1, 0, 1]) read(d / 2 + t, mid);
    for (const t of [3, 4, 5]) {
      read(-(wFrom / 2 + t), near);
      read(d + wTo / 2 + t, far);
    }
  });
  if (!mid.length || !near.length || !far.length) return false;
  return median(mid) >= 0.9 * Math.min(median(near), median(far));
}

/**
 * Joins two traces that are one hair seen side by side (step 7):
 *
 * - **Silver shaft**: a grey/white hair under a ring light is a light, grainy
 *   band with a thin dark line along each edge. Only the edges are dark
 *   ridges, so each was traced as a thin hair (two "hairs" ~2 px wide instead
 *   of one ~15 px wide — inflating the thin-hair share). Joined when both
 *   traces are thin for their spacing (≤ 0.4 × spacing), the spacing is
 *   steady, and what lies between them is neither skin-bright (most of it
 *   darker than 0.9 × this image's skin) nor dark hair.
 * - **A thin edge beside a dark hair**, with that light band between them:
 *   the edge becomes a silver hair reaching to the dark hair, which stays.
 * - **Split thick shaft**: two traces closer than their own widths (the halves
 *   of one shaft on either side of its shine, a fork of its skeleton lying on
 *   top of it, or a loop of it around a crossing): the shorter one stays
 *   inside the other's dark band for ≥ 80% of its length, on one side (a hair
 *   crossing at a shallow angle changes sides). Its width is measured again
 *   across the joined centre line.
 * - **A scrap inside a wider shaft** (grain in a grey hair's middle) is part
 *   of that shaft.
 *
 * Two separate hairs side by side keep skin between them, or are each about
 * as wide as their spacing, so they are left alone. Each trace joins once.
 * remap[old id] = index of the hair it ended up in.
 */
export function joinParallelTraces(
  input: Hair[],
  l: Gray,
  mask: Uint8Array,
  skin: Uint8Array | null,
  w: number,
  h: number,
  onlyInside = false,
  remeasure: ((points: Point[]) => { width: number; spread: number | null } | null) | null = null,
): { hairs: Hair[]; remap: number[] } {
  const maxSep = Math.max(12, Math.min(w, h) / 18);
  // This image's skin brightness, from where bare skin is visible. Between two
  // separate hairs lies skin about this bright; the middle of a grey hair is
  // darker. (Texture can't tell them apart there: next to a hair's edge even
  // skin looks textured, and this webcam's noise makes all skin grainy.)
  const skinVals: number[] = [];
  if (skin) for (let i = 0; i < skin.length; i += 2) if (skin[i]) skinVals.push(l.data[i]);
  const skinLevel = skinVals.length >= 500 ? median(skinVals) : percentile(Array.from(l.data), 60);
  const skinBright = 0.9 * skinLevel;
  const dense = input.map((hh) => resample(hh.points, 2));
  const boxes = input.map((hh) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of hh.points) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    return { x0, y0, x1, y1 };
  });
  const widthOf = (hh: Hair) => hh.width ?? 2;
  // The edges of grey hairs measured 1–3.7 px at 480 px picture height, dark hairs from 5 px.
  const minHairPx = (4 * Math.min(w, h)) / 480;

  // kind 0 = halves of one thick shaft, 1 = two edges of a silver shaft,
  // 2 = edge `a` of a silver shaft beside dark hair `b`, 3 = scrap `b` inside
  // shaft `a` (processed first).
  type Candidate = { kind: 0 | 1 | 2 | 3; a: number; b: number; s: number };
  const candidates: Candidate[] = [];
  for (let i = 0; i < input.length; i++) {
    for (let j = i + 1; j < input.length; j++) {
      const bi = boxes[i];
      const bj = boxes[j];
      if (bi.x0 - maxSep > bj.x1 || bj.x0 - maxSep > bi.x1 || bi.y0 - maxSep > bj.y1 || bj.y0 - maxSep > bi.y1) continue;
      // Measured from the shorter trace onto the longer one.
      const [p, q] = input[i].length >= input[j].length ? [i, j] : [j, i];
      const wpKnown = input[p].width;
      // A scrap: short (≤ 3 widths) or clearly narrower than the shaft it lies in.
      const scrap = wpKnown !== null && (input[q].length <= 3 * wpKnown || (input[q].width ?? 0) <= 0.6 * wpKnown);
      if (wpKnown !== null && wpKnown >= 4 && scrap) {
        const band = wpKnown / 2 + 1; // half-contrast width runs a little inside the edge
        if (dense[q].every((pt) => distanceToPolyline(pt, input[p].points) <= band)) {
          candidates.push({ kind: 3, a: p, b: q, s: 0 });
          continue;
        }
      }
      if (onlyInside) continue;
      // One dark band traced twice: the shorter stays inside the longer's band.
      if (input[p].width !== null && input[q].width !== null && dense[q].length >= 5) {
        const bandR = 0.85 * ((input[p].width + input[q].width) / 2);
        let inBand = 0;
        let left = 0;
        let right = 0;
        const ds: number[] = [];
        for (const pt of dense[q]) {
          const so = signedOffset(pt, input[p].points);
          if (Math.abs(so) <= bandR) inBand++;
          if (so > 2) left++;
          else if (so < -2) right++;
          ds.push(Math.abs(so));
        }
        if (inBand >= 0.8 * dense[q].length && Math.min(left, right) <= 0.1 * dense[q].length) {
          ds.sort((a, b) => a - b);
          candidates.push({ kind: 0, a: p, b: q, s: ds[ds.length >> 1] });
          continue;
        }
      }
      const along = alongside(dense[q], input[p].points, maxSep);
      let n = 0;
      const seps: number[] = [];
      for (const v of along) if (v) seps.push(Math.hypot(v.x, v.y));
      if (dense[q].length < 5 || seps.length < 5) continue;
      seps.sort((a, b) => a - b);
      const s = seps[seps.length >> 1];
      const spread = seps[Math.floor(seps.length * 0.75)] - seps[Math.floor(seps.length * 0.25)];
      if (spread > Math.max(1.5, 0.3 * s)) continue; // diverging: two hairs, not two edges of one
      const wp = widthOf(input[p]);
      const wq = widthOf(input[q]);
      // Side by side for most of the shorter one — or, for traces lying on top
      // of each other (a fork of one shaft's skeleton), for 3 widths or more.
      const overlap = seps.length / dense[q].length;
      const onTop = s <= 0.5 * ((wp + wq) / 2) && overlap >= 0.35 && seps.length * 2 >= 3 * ((wp + wq) / 2);
      if (overlap < 0.6 && !onTop) continue;
      // What lies between the two traces (clear of each trace's own width).
      let nBright = 0;
      let nMask = 0;
      along.forEach((v, k) => {
        if (!v) return;
        const d = Math.hypot(v.x, v.y);
        const pt = dense[q][k];
        for (let t = wq / 2 + 1; t <= d - wp / 2 - 1; t += 1) {
          const x = Math.round(pt.x + (v.x * t) / d);
          const y = Math.round(pt.y + (v.y * t) / d);
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          n++;
          if (l.data[y * w + x] >= skinBright) nBright++;
          if (mask[y * w + x]) nMask++;
        }
      });
      const skinShare = n ? nBright / n : 0;
      const maskShare = n ? nMask / n : 1;
      if (s <= 0.85 * ((wp + wq) / 2)) {
        if (skinShare < 0.6) candidates.push({ kind: 0, a: p, b: q, s });
        continue;
      }
      if (overlap < 0.6 || s < 2 || n < 8 || skinShare >= 0.6 || maskShare >= 0.4) continue;
      const thinP = wp <= 0.4 * s;
      const thinQ = wq <= 0.4 * s;
      // Two hairs of ordinary width with, between them, something as light as
      // what lies outside them: skin (in a darker corner of the picture it falls
      // under this image's skin level). The edges of a grey hair are fine lines.
      const twoHairs = Math.min(wp, wq) >= minHairPx && betweenAsLightAsOutside(l, dense[q], along, wp, wq);
      if (twoHairs) continue;
      if (thinP && thinQ) candidates.push({ kind: 1, a: p, b: q, s });
      else if (thinQ && wq <= 0.5 * wp) candidates.push({ kind: 2, a: q, b: p, s });
      else if (thinP && wp <= 0.5 * wq) candidates.push({ kind: 2, a: p, b: q, s });
    }
  }
  const order = [1, 2, 3, 0];
  candidates.sort((x, y) => order[x.kind] - order[y.kind] || x.s - y.s);

  const hairs = input.map((hh) => ({ ...hh }));
  const owner = input.map((_, i) => i);
  const alive = input.map(() => true);
  const used = input.map(() => false);
  for (const c of candidates) {
    const { a, b } = c;
    if (c.kind === 3) {
      // Absorbed: the shaft it lies in is unchanged.
      if (!alive[a] || !alive[b] || used[b]) continue;
      alive[b] = false;
      used[b] = true;
      for (let k = 0; k < owner.length; k++) if (owner[k] === b) owner[k] = a;
      continue;
    }
    if (used[a] || !alive[a] || !alive[b] || (c.kind !== 2 && used[b])) continue;
    const off = fillOffsets(alongside(dense[a], input[b].points, maxSep * 1.5, c.kind !== 0));
    if (!off) continue;
    const wa = widthOf(input[a]);
    const wb = widthOf(input[b]);
    let mid: Point[];
    let width: number;
    if (c.kind === 2) {
      // The light band runs from the edge's outer side to the dark hair's near side.
      width = c.s - wb / 2 + wa / 2;
      if (width < Math.max(4, 2 * wa)) continue;
      mid = dense[a].map((p, k) => {
        const v = off[k];
        const d = Math.hypot(v.x, v.y) || 1;
        const shift = (d - wb / 2 - wa / 2) / 2;
        return { x: p.x + (v.x / d) * shift, y: p.y + (v.y / d) * shift };
      });
    } else {
      width = c.s + (wa + wb) / 2;
      mid = dense[a].map((p, k) => ({ x: p.x + off[k].x / 2, y: p.y + off[k].y / 2 }));
      // Where the other trace runs on past this one's ends, keep its tail.
      const back = alongside(dense[b], input[a].points, maxSep * 1.5, c.kind !== 0);
      const firstKnown = back.findIndex(Boolean);
      const lastKnown = back.length - 1 - [...back].reverse().findIndex(Boolean);
      if (firstKnown > 0 || (lastKnown >= 0 && lastKnown < back.length - 1)) {
        const head = firstKnown > 0 ? dense[b].slice(0, firstKnown).map((p) => ({ x: p.x + back[firstKnown]!.x / 2, y: p.y + back[firstKnown]!.y / 2 })) : [];
        const tail = lastKnown >= 0 && lastKnown < back.length - 1 ? dense[b].slice(lastKnown + 1).map((p) => ({ x: p.x + back[lastKnown]!.x / 2, y: p.y + back[lastKnown]!.y / 2 })) : [];
        for (const piece of [head, tail]) {
          if (!piece.length) continue;
          const near = (q: Point) => Math.min(Math.hypot(q.x - mid[0].x, q.y - mid[0].y), Math.hypot(q.x - mid[mid.length - 1].x, q.y - mid[mid.length - 1].y));
          // Attach at the end of `mid` it continues from, ordered outward.
          const p0 = piece[0];
          const p1 = piece[piece.length - 1];
          const startDist = Math.min(Math.hypot(p0.x - mid[0].x, p0.y - mid[0].y), Math.hypot(p1.x - mid[0].x, p1.y - mid[0].y));
          const endDist = Math.min(Math.hypot(p0.x - mid[mid.length - 1].x, p0.y - mid[mid.length - 1].y), Math.hypot(p1.x - mid[mid.length - 1].x, p1.y - mid[mid.length - 1].y));
          if (Math.min(near(p0), near(p1)) > maxSep * 2) continue;
          if (startDist <= endDist) {
            const seq = Math.hypot(p0.x - mid[0].x, p0.y - mid[0].y) <= Math.hypot(p1.x - mid[0].x, p1.y - mid[0].y) ? [...piece].reverse() : piece;
            mid = [...seq, ...mid];
          } else {
            const seq = Math.hypot(p0.x - mid[mid.length - 1].x, p0.y - mid[mid.length - 1].y) <= Math.hypot(p1.x - mid[mid.length - 1].x, p1.y - mid[mid.length - 1].y) ? piece : [...piece].reverse();
            mid = [...mid, ...seq];
          }
        }
      }
    }
    let widthSpreadNew: number | null | undefined;
    if (c.kind === 0) {
      // Both traces lie in one dark band: measure it across the joined line.
      const m = remeasure?.(mid);
      if (m) {
        width = m.width;
        widthSpreadNew = m.spread;
      } else if (c.s <= 0.5 * ((wa + wb) / 2)) width = Math.max(wa, wb);
    }
    const A = input[a];
    const B = input[b];
    hairs[a] = {
      ...A,
      points: simplify(mid, 1.2),
      length: polylineLength(mid),
      width,
      widthSpread:
        widthSpreadNew !== undefined
          ? widthSpreadNew
          : c.kind === 2
            ? A.widthSpread
            : A.widthSpread !== null && B.widthSpread !== null
              ? Math.max(A.widthSpread, B.widthSpread)
              : (A.widthSpread ?? B.widthSpread),
      contrast: c.kind === 2 ? A.contrast : Math.max(A.contrast, B.contrast),
      ends: [mid[0], mid[mid.length - 1]],
      confidence: c.kind === 2 ? A.confidence : Math.max(A.confidence, B.confidence),
      ...(c.kind === 1 || c.kind === 2 ? { pale: true } : {}),
    };
    used[a] = true;
    if (c.kind !== 2) {
      used[b] = true;
      alive[b] = false;
      for (let k = 0; k < owner.length; k++) if (owner[k] === b) owner[k] = a;
    }
  }
  const index = new Map<number, number>();
  const out: Hair[] = [];
  hairs.forEach((hh, i) => {
    if (!alive[i]) return;
    index.set(i, out.length);
    out.push({ ...hh, id: out.length });
  });
  return { hairs: out, remap: owner.map((o) => index.get(o)!) };
}

/**
 * Focus measured on the hairs themselves: how steep a hair's edge is for its
 * contrast — the largest brightness change per pixel across each edge,
 * divided by the hair's depth (≈ 1 / the edge's blur width). Unlike "the
 * steepest changes anywhere in the picture", it is not fooled by the light's
 * glints, which stay steep in a blurred frame, and does not depend on
 * lighting or hair colour. Median over profiles across dark traced hairs on
 * the glint-free luma; null with fewer than 20 clear profiles (then the
 * picture-wide measure is used). On the 2026-12-12 microscope frames: blurred
 * ≈ 0.15–0.30, soft 0.30–0.50, sharp ≥ 0.50.
 */
export function edgeSharpness(toned: Gray, hairs: Hair[]): number | null {
  const { width: w, height: h } = toned;
  const values: number[] = [];
  let total = 0;
  for (const hh of hairs) if (hh.width !== null && !hh.pale) total += hh.length;
  // About 600 profiles at most, spread over all hairs.
  const every = Math.max(4, total / 600);
  for (const hh of hairs) {
    if (hh.width === null || hh.pale) continue;
    const half = hh.width / 2;
    const reach = Math.ceil(half + 4);
    const dense = resample(hh.points, every);
    for (let k = 1; k < dense.length - 1; k++) {
      const a = dense[k - 1];
      const b = dense[k + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      const c = dense[k];
      const prof: number[] = [];
      for (let s = -reach - 2; s <= reach + 2 + 1e-6; s += 0.5) {
        const x = c.x + nx * s;
        const y = c.y + ny * s;
        if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) break;
        prof.push(sample(toned, x, y));
      }
      if (prof.length < Math.round((2 * reach + 4) / 0.5) + 1) continue;
      const mid = prof.length >> 1;
      const coreSteps = Math.max(1, Math.round(half)); // half-pixel steps = ± half / 2 px
      let core = Infinity;
      for (let z = mid - coreSteps; z <= mid + coreSteps; z++) core = Math.min(core, prof[z]);
      const outer = (prof[0] + prof[1] + prof[2] + prof[prof.length - 1] + prof[prof.length - 2] + prof[prof.length - 3]) / 6;
      const depth = outer - core;
      if (depth < 25) continue;
      // Steepest 1 px change within each edge zone (not inside the hair, where a glint could sit).
      let steep = 0;
      for (let z = 2; z < prof.length; z++) {
        const sPos = Math.abs((z - 1 - mid) * 0.5);
        if (sPos < half * 0.5 || sPos > half + 3) continue;
        steep = Math.max(steep, Math.abs(prof[z] - prof[z - 2]));
      }
      values.push(steep / depth);
    }
  }
  return values.length >= 20 ? median(values) : null;
}

/** Distance from a point to a polyline. */
export function distanceToPolyline(p: Point, points: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return points.length === 1 ? Math.hypot(p.x - points[0].x, p.y - points[0].y) : best;
}

// ---------------------------------------------------------------------------
// Skeleton graph

interface Node {
  id: number;
  x: number;
  y: number;
  pixels: number[];
  branches: number[];
  removed?: boolean;
  /** On a follicular opening: hairs leave from here, none passes through. */
  exit?: boolean;
}

interface Branch {
  id: number;
  a: number; // node ids (-1 for closed loops)
  b: number;
  pixels: number[];
  removed?: boolean;
}

interface Graph {
  w: number;
  nodes: Node[];
  branches: Branch[];
}

const NB = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

function buildGraph(skel: Uint8Array, w: number, h: number): Graph {
  const degree = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!skel[i]) continue;
      let d = 0;
      for (const [dx, dy] of NB) d += skel[i + dy * w + dx];
      degree[i] = d;
    }
  }
  // Node pixels: end points (degree 1) and junctions (degree ≥ 3); adjacent junction pixels form one node.
  const nodeOf = new Int32Array(w * h).fill(-1);
  const nodes: Node[] = [];
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || nodeOf[i] >= 0) continue;
    const d = degree[i];
    if (d === 1 || d === 0) {
      const x = i % w;
      nodeOf[i] = nodes.length;
      nodes.push({ id: nodes.length, x, y: (i - x) / w, pixels: [i], branches: [] });
    } else if (d >= 3) {
      const id = nodes.length;
      const stack = [i];
      const pixels: number[] = [];
      nodeOf[i] = id;
      while (stack.length) {
        const p = stack.pop()!;
        pixels.push(p);
        for (const [dx, dy] of NB) {
          const q = p + dy * w + dx;
          if (skel[q] && degree[q] >= 3 && nodeOf[q] < 0) {
            nodeOf[q] = id;
            stack.push(q);
          }
        }
      }
      let sx = 0;
      let sy = 0;
      for (const p of pixels) {
        sx += p % w;
        sy += Math.floor(p / w);
      }
      nodes.push({ id, x: sx / pixels.length, y: sy / pixels.length, pixels, branches: [] });
    }
  }

  const visited = new Uint8Array(w * h);
  const branches: Branch[] = [];
  const addBranch = (a: number, b: number, pixels: number[]) => {
    const id = branches.length;
    branches.push({ id, a, b, pixels });
    if (a >= 0) nodes[a].branches.push(id);
    if (b >= 0 && b !== a) nodes[b].branches.push(id);
    else if (b >= 0) nodes[b].branches.push(id);
  };

  for (const node of nodes) {
    for (const start of node.pixels) {
      for (const [dx, dy] of NB) {
        const q = start + dy * w + dx;
        if (!skel[q] || visited[q]) continue;
        if (nodeOf[q] >= 0) {
          // Two node pixels touching: a branch of length one (only once per pair).
          if (nodeOf[q] > node.id) addBranch(node.id, nodeOf[q], [start, q]);
          continue;
        }
        const path = [start, q];
        visited[q] = 1;
        let cur = q;
        let end = -1;
        for (;;) {
          let next = -1;
          for (const [ex, ey] of NB) {
            const r = cur + ey * w + ex;
            if (!skel[r] || r === path[path.length - 2]) continue;
            if (nodeOf[r] >= 0) {
              if (r === start && path.length < 3) continue;
              end = nodeOf[r];
              path.push(r);
              next = -2;
              break;
            }
            if (!visited[r]) {
              next = r;
              if (ex === 0 || ey === 0) break; // prefer 4-neighbours
            }
          }
          if (next === -2 || next === -1) break;
          visited[next] = 1;
          path.push(next);
          cur = next;
        }
        addBranch(node.id, end, path);
      }
    }
  }
  // Closed loops without any node.
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || visited[i] || nodeOf[i] >= 0) continue;
    const path = [i];
    visited[i] = 1;
    let cur = i;
    for (;;) {
      let next = -1;
      for (const [dx, dy] of NB) {
        const r = cur + dy * w + dx;
        if (skel[r] && !visited[r] && nodeOf[r] < 0) {
          next = r;
          break;
        }
      }
      if (next < 0) break;
      visited[next] = 1;
      path.push(next);
      cur = next;
    }
    if (path.length > 4) addBranch(-1, -1, path);
  }
  return { w, nodes, branches };
}

function pruneSpurs(graph: Graph, spur: number): void {
  for (const br of graph.branches) {
    if (br.a < 0 || br.b < 0) continue;
    const na = graph.nodes[br.a];
    const nb = graph.nodes[br.b];
    const aEnd = na.branches.length === 1;
    const bEnd = nb.branches.length === 1;
    // A short twig from a junction to a free end.
    if ((aEnd !== bEnd) && br.pixels.length < spur) {
      const junction = aEnd ? nb : na;
      if (junction.branches.length >= 3) {
        br.removed = true;
        (aEnd ? na : nb).removed = true;
        junction.branches = junction.branches.filter((id) => id !== br.id);
      }
    }
  }
}

/**
 * Thinning turns an X crossing into two 3-way junctions joined by a short
 * bridge. Junctions closer than about a hair's width are one node.
 */
function collapseJunctions(graph: Graph, bestSigma: Float32Array): void {
  const joinLenOf = (br: Branch) => {
    const mid = br.pixels[br.pixels.length >> 1];
    return Math.max(5, 4 * (bestSigma[mid] || 2));
  };
  // A crossing can thin into three or more junction pieces: repeat until stable.
  for (let changed = true; changed; ) {
    changed = false;
    for (const br of graph.branches) {
      if (br.removed || br.a < 0 || br.b < 0) continue;
      const na = graph.nodes[br.a];
      if (br.a === br.b) {
        // A short loop left inside a merged junction: not a hair.
        if (br.pixels.length <= joinLenOf(br)) {
          br.removed = true;
          na.branches = na.branches.filter((id) => id !== br.id);
          changed = true;
        }
        continue;
      }
      const nb = graph.nodes[br.b];
      // Both ends must be junction pieces (not free hair ends). Spur pruning may
      // have left a piece with two branches, so ≥ 2 counts.
      if (na.removed || nb.removed || na.branches.length < 2 || nb.branches.length < 2) continue;
      if (na.branches.length < 3 && nb.branches.length < 3) continue;
      const joinLen = joinLenOf(br);
      if (br.pixels.length > joinLen || Math.hypot(na.x - nb.x, na.y - nb.y) > joinLen) continue;
      // Move every branch of nb onto na, drop the bridge.
      if (nb.exit) na.exit = true;
      br.removed = true;
      na.branches = na.branches.filter((id) => id !== br.id);
      for (const id of nb.branches) {
        if (id === br.id) continue;
        const other = graph.branches[id];
        if (other.a === nb.id) other.a = na.id;
        if (other.b === nb.id) other.b = na.id;
        if (!na.branches.includes(id)) na.branches.push(id);
      }
      const total = na.pixels.length + nb.pixels.length;
      na.x = (na.x * na.pixels.length + nb.x * nb.pixels.length) / total;
      na.y = (na.y * na.pixels.length + nb.y * nb.pixels.length) / total;
      na.pixels = na.pixels.concat(nb.pixels);
      nb.branches = [];
      nb.removed = true;
      changed = true;
    }
  }
}

function direction(graph: Graph, br: Branch, atNode: number): Point {
  const px = br.pixels;
  const fromStart = br.a === atNode;
  const k = Math.min(px.length - 1, 8);
  const p0 = fromStart ? px[0] : px[px.length - 1];
  const p1 = fromStart ? px[k] : px[px.length - 1 - k];
  const w = graph.w;
  const dx = (p1 % w) - (p0 % w);
  const dy = Math.floor(p1 / w) - Math.floor(p0 / w);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function mergeBranches(graph: Graph): { points: Point[]; branches: number[] }[] {
  const live = graph.branches.filter((b) => !b.removed);
  // partner[branchId][end] = { branch, end }  (end 0 = at a, 1 = at b)
  const partner = new Map<string, { branch: number; end: 0 | 1 }>();
  const key = (b: number, e: 0 | 1) => `${b}:${e}`;

  for (const node of graph.nodes) {
    if (node.removed) continue;
    const ids = node.branches.filter((id) => !graph.branches[id].removed);
    if (ids.length < 2) continue;
    const ends = ids.map((id) => {
      const br = graph.branches[id];
      const end: 0 | 1 = br.a === node.id ? 0 : 1;
      return { id, end, dir: direction(graph, br, node.id) };
    });
    const pairs: { i: number; j: number; cos: number }[] = [];
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        if (ends[i].id === ends[j].id) continue;
        pairs.push({ i, j, cos: ends[i].dir.x * ends[j].dir.x + ends[i].dir.y * ends[j].dir.y });
      }
    }
    pairs.sort((p, q) => p.cos - q.cos);
    const used = new Set<number>();
    const chosen: { i: number; j: number }[] = [];
    for (const p of pairs) {
      // Straight through (within ~40°), or the only two branches left at a former junction.
      if (p.cos > -0.75 && !(ends.length === 2 && !node.exit)) break;
      if (used.has(p.i) || used.has(p.j)) continue;
      used.add(p.i);
      used.add(p.j);
      chosen.push(p);
    }
    // On an opening, hairs fan out; only a pure crossing (every branch has a
    // straight partner) still passes through.
    if (node.exit && used.size !== ends.length) continue;
    for (const p of chosen) {
      partner.set(key(ends[p.i].id, ends[p.i].end), { branch: ends[p.j].id, end: ends[p.j].end });
      partner.set(key(ends[p.j].id, ends[p.j].end), { branch: ends[p.i].id, end: ends[p.i].end });
    }
  }

  const seen = new Set<number>();
  const chains: { points: Point[]; branches: number[] }[] = [];
  const w = graph.w;
  const toPoint = (p: number): Point => ({ x: p % w, y: Math.floor(p / w) });

  const walk = (startBranch: number, startEnd: 0 | 1) => {
    const points: Point[] = [];
    const branches: number[] = [];
    let b = startBranch;
    let enterEnd: 0 | 1 = startEnd;
    while (!seen.has(b)) {
      seen.add(b);
      branches.push(b);
      const px = graph.branches[b].pixels;
      const ordered = enterEnd === 0 ? px : [...px].reverse();
      for (const p of ordered) points.push(toPoint(p));
      const exitEnd: 0 | 1 = enterEnd === 0 ? 1 : 0;
      const next = partner.get(key(b, exitEnd));
      if (!next) break;
      b = next.branch;
      enterEnd = next.end;
    }
    return { points, branches };
  };

  // Chains start at a branch end without a partner.
  for (const br of live) {
    if (seen.has(br.id)) continue;
    if (!partner.has(key(br.id, 0))) chains.push(walk(br.id, 0));
    else if (!partner.has(key(br.id, 1))) chains.push(walk(br.id, 1));
  }
  // What is left are cycles.
  for (const br of live) if (!seen.has(br.id)) chains.push(walk(br.id, 0));
  return chains;
}

// ---------------------------------------------------------------------------
// Width

function sigmaAlong(points: Point[], bestSigma: Float32Array, w: number): number {
  const values: number[] = [];
  for (let k = 0; k < points.length; k += 3) {
    const v = bestSigma[Math.round(points[k].y) * w + Math.round(points[k].x)];
    if (v > 0) values.push(v);
  }
  return values.length ? median(values) : 2;
}

/** Full width at half depth across the shaft, median over samples along it. */
export function measureWidth(
  l: Gray,
  points: Point[],
  sigmaHint: number,
): { width: number | null; spread: number | null; depth: number } {
  const radius = Math.max(8, Math.ceil(sigmaHint * 5 + 4));
  const step = 0.5;
  const widths: number[] = [];
  const depths: number[] = [];
  const startK = Math.floor(points.length * 0.15);
  const endK = Math.ceil(points.length * 0.85);
  for (let k = Math.max(3, startK); k < Math.min(points.length - 3, endK); k += 4) {
    const a = points[k - 3];
    const b = points[k + 3];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const tl = Math.hypot(tx, ty);
    if (!tl) continue;
    const nx = -ty / tl;
    const ny = tx / tl;
    const c = points[k];
    const profile: number[] = [];
    for (let s = -radius; s <= radius + 1e-9; s += step) profile.push(sample(l, c.x + nx * s, c.y + ny * s));
    const m = profile.length;
    const q = Math.floor(m / 5);
    const left = median(profile.slice(0, q));
    const right = median(profile.slice(m - q));
    const bg = (left + right) / 2;
    // Core: the darkest point near the centre.
    const centre = Math.floor(m / 2);
    const span = Math.max(2, Math.floor(m / 4));
    let core = Infinity;
    let coreIdx = centre;
    for (let i = centre - span; i <= centre + span; i++) {
      if (profile[i] < core) {
        core = profile[i];
        coreIdx = i;
      }
    }
    const depth = bg - core;
    if (depth < 6) continue;
    const half = core + depth / 2;
    let li = -1;
    for (let i = coreIdx; i > 0; i--) {
      if (profile[i - 1] >= half) {
        li = i - 1 + (half - profile[i - 1]) / (profile[i] - profile[i - 1] || 1e-6);
        break;
      }
    }
    let ri = -1;
    for (let i = coreIdx; i < m - 1; i++) {
      if (profile[i + 1] >= half) {
        ri = i + (half - profile[i]) / (profile[i + 1] - profile[i] || 1e-6);
        break;
      }
    }
    if (li < 0 || ri < 0) continue;
    widths.push((ri - li) * step);
    depths.push(depth);
  }
  if (widths.length < 3) return { width: null, spread: null, depth: depths.length ? median(depths) : 0 };
  const sorted = [...widths].sort((x, y) => x - y);
  const med = median(sorted);
  const iqr = sorted[Math.floor(sorted.length * 0.75)] - sorted[Math.floor(sorted.length * 0.25)];
  return { width: round(med), spread: med ? round(iqr / med) : null, depth: median(depths) };
}

// ---------------------------------------------------------------------------

export function polylineLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return len;
}

/** Douglas–Peucker. */
function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = points[s];
    const b = points[e];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let maxD = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs(dy * points[i].x - dx * points[i].y + b.x * a.y - b.y * a.x) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tolerance && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
