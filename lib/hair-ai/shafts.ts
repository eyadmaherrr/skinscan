import {
  blur,
  boxMean,
  grayOpen,
  hessianEigen,
  otsu,
  percentile,
  median,
  removeSmall,
  sample,
  thin,
  type Gray,
} from './raster';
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
      const sv = Math.hypot(lambdaMax[i], lambdaMin[i]);
      if (sv > maxS) maxS = sv;
    }
    const c = Math.max(1e-6, maxS / 2);
    for (let i = 0; i < n; i++) {
      const l1 = lambdaMax[i];
      if (l1 <= 0 || !field[i]) continue;
      const rb = Math.abs(lambdaMin[i]) / l1;
      const sv = Math.hypot(l1, lambdaMin[i]);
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
  return { mask, coverage: fieldCount ? hairCount / fieldCount : 0, bestSigma, toned };
}

/** Steps 3–5: individual hairs and the junctions they fan out from. Cheap; may run twice. */
export function traceShafts(
  l: Gray,
  seg: ShaftSegmentation,
  exits: { x: number; y: number; r: number }[] = [],
): { hairs: Hair[]; fans: Fan[] } {
  const { width: w, height: h } = l;
  const { mask, bestSigma } = seg;
  const scale = Math.max(w, h) / 1600;

  // 3. Skeleton graph.
  const skel = thin(mask, w, h);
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
  const fine = blur(seg.toned ?? l, 0.7);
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
        for (const ai of [true, false]) {
          const pa = ai ? hi.points[0] : hi.points[hi.points.length - 1];
          for (const aj of [true, false]) {
            const pb = aj ? hj.points[0] : hj.points[hj.points.length - 1];
            const vx = pb.x - pa.x;
            const vy = pb.y - pa.y;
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
