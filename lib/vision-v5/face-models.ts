import type { Rgb8 } from './decode';
import { infer } from './models';
import { applyAffine, type Affine } from './raster';

/**
 * Pre- and post-processing for the three open-source MediaPipe models
 * (Apache-2.0): BlazeFace short-range detection, Face Mesh V2 (478 points)
 * and Selfie Multiclass segmentation.
 */

// ---------------------------------------------------------------- ROI crops

/** A square, rotated region of the photo. `angle` is the direction of the crop's x axis in the photo. */
export interface Roi {
  cx: number;
  cy: number;
  size: number;
  angle: number;
}

/** Maps continuous crop coordinates (0..n) to photo coordinates. */
export function roiToPhoto(roi: Roi, n: number): Affine {
  const s = roi.size / n;
  const cs = Math.cos(roi.angle) * s;
  const sn = Math.sin(roi.angle) * s;
  const h = n / 2;
  return { a: cs, b: -sn, c: sn, d: cs, tx: roi.cx - cs * h + sn * h, ty: roi.cy - sn * h - cs * h };
}

function sampleRgb(img: Rgb8, x: number, y: number, out: Float32Array): boolean {
  const fx = x - 0.5;
  const fy = y - 0.5;
  if (fx < -1 || fy < -1 || fx > img.width || fy > img.height) return false;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const ax = fx - x0;
  const ay = fy - y0;
  const W = img.width;
  const H = img.height;
  const cx0 = x0 < 0 ? 0 : x0 >= W ? W - 1 : x0;
  const cx1 = x0 + 1 < 0 ? 0 : x0 + 1 >= W ? W - 1 : x0 + 1;
  const cy0 = y0 < 0 ? 0 : y0 >= H ? H - 1 : y0;
  const cy1 = y0 + 1 < 0 ? 0 : y0 + 1 >= H ? H - 1 : y0 + 1;
  const d = img.data;
  for (let c = 0; c < 3; c++) {
    const p00 = d[(cy0 * W + cx0) * 3 + c];
    const p01 = d[(cy0 * W + cx1) * 3 + c];
    const p10 = d[(cy1 * W + cx0) * 3 + c];
    const p11 = d[(cy1 * W + cx1) * 3 + c];
    out[c] = (p00 * (1 - ax) + p01 * ax) * (1 - ay) + (p10 * (1 - ax) + p11 * ax) * ay;
  }
  return true;
}

/**
 * Crop `roi` to an n×n NHWC float tensor, values mapped from [0,255] to
 * [lo,hi]. Downscaling is antialiased by averaging k×k samples per pixel;
 * pixels outside the photo are black.
 */
export function cropTensor(img: Rgb8, roi: Roi, n: number, lo: number, hi: number): Float32Array {
  const m = roiToPhoto(roi, n);
  const k = Math.min(6, Math.max(1, Math.ceil(roi.size / n)));
  const out = new Float32Array(n * n * 3);
  const px = new Float32Array(3);
  const scale = (hi - lo) / 255;
  for (let v = 0; v < n; v++) {
    for (let u = 0; u < n; u++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < k; j++) {
        for (let i = 0; i < k; i++) {
          const [x, y] = applyAffine(m, u + (i + 0.5) / k, v + (j + 0.5) / k);
          if (sampleRgb(img, x, y, px)) {
            r += px[0];
            g += px[1];
            b += px[2];
          }
        }
      }
      const o = (v * n + u) * 3;
      const kk = k * k;
      out[o] = lo + (r / kk) * scale;
      out[o + 1] = lo + (g / kk) * scale;
      out[o + 2] = lo + (b / kk) * scale;
    }
  }
  return out;
}

// ---------------------------------------------------------------- detection

export interface Detection {
  score: number;
  /** Box in photo pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Six keypoints in photo pixels: eye (image left), eye (image right), nose tip, mouth, ear, ear. */
  keypoints: [number, number][];
}

const DET_INPUT = 128;
let anchorTable: Float32Array | null = null;

/** SSD anchors of the short-range BlazeFace model: 16×16×2 (stride 8) + 8×8×6 (stride 16). */
function anchors(): Float32Array {
  if (anchorTable) return anchorTable;
  const out: number[] = [];
  for (const [grid, perCell] of [
    [16, 2],
    [8, 6],
  ] as const) {
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) for (let k = 0; k < perCell; k++) out.push((x + 0.5) / grid, (y + 0.5) / grid);
  }
  anchorTable = Float32Array.from(out);
  return anchorTable;
}

function iou(a: Detection, b: Detection): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** Weighted non-maximum suppression: overlapping boxes are averaged by score. */
function weightedNms(dets: Detection[], threshold: number): Detection[] {
  const sorted = [...dets].sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  const used = new Array(sorted.length).fill(false);
  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const group = [sorted[i]];
    used[i] = true;
    for (let j = i + 1; j < sorted.length; j++) {
      if (!used[j] && iou(sorted[i], sorted[j]) > threshold) {
        group.push(sorted[j]);
        used[j] = true;
      }
    }
    const total = group.reduce((s, d) => s + d.score, 0);
    const avg = (f: (d: Detection) => number) => group.reduce((s, d) => s + f(d) * d.score, 0) / total;
    kept.push({
      score: sorted[i].score,
      x: avg((d) => d.x),
      y: avg((d) => d.y),
      w: avg((d) => d.w),
      h: avg((d) => d.h),
      keypoints: sorted[i].keypoints.map((_, k) => [avg((d) => d.keypoints[k][0]), avg((d) => d.keypoints[k][1])] as [number, number]),
    });
  }
  return kept;
}

async function detectIn(img: Rgb8, roi: Roi, minScore: number): Promise<Detection[]> {
  const tensor = cropTensor(img, roi, DET_INPUT, -1, 1);
  const out = await infer('faceDetector', tensor, [1, DET_INPUT, DET_INPUT, 3]);
  const reg = Object.values(out).find((t) => t.dims[t.dims.length - 1] === 16)!.data as Float32Array;
  const cls = Object.values(out).find((t) => t.dims[t.dims.length - 1] === 1)!.data as Float32Array;
  const anc = anchors();
  const toPhoto = roiToPhoto(roi, DET_INPUT);
  const scale = roi.size / DET_INPUT;
  const dets: Detection[] = [];
  for (let i = 0; i < cls.length; i++) {
    const logit = Math.max(-100, Math.min(100, cls[i]));
    const score = 1 / (1 + Math.exp(-logit));
    if (score < minScore) continue;
    const o = i * 16;
    const cx = reg[o] + anc[i * 2] * DET_INPUT;
    const cy = reg[o + 1] + anc[i * 2 + 1] * DET_INPUT;
    const w = reg[o + 2];
    const h = reg[o + 3];
    if (w <= 0 || h <= 0) continue;
    const [px, py] = applyAffine(toPhoto, cx, cy);
    const keypoints: [number, number][] = [];
    for (let k = 0; k < 6; k++) {
      keypoints.push(applyAffine(toPhoto, reg[o + 4 + k * 2] + anc[i * 2] * DET_INPUT, reg[o + 5 + k * 2] + anc[i * 2 + 1] * DET_INPUT));
    }
    dets.push({ score, x: px - (w * scale) / 2, y: py - (h * scale) / 2, w: w * scale, h: h * scale, keypoints });
  }
  return weightedNms(dets, 0.3);
}

/**
 * Faces in the photo, largest first. The whole photo is searched first
 * (letterboxed); if nothing is found, the central part is searched too,
 * which helps when the face is small in a large photo.
 */
export async function detectFaces(img: Rgb8, minScore = 0.5): Promise<Detection[]> {
  const side = Math.max(img.width, img.height);
  let dets = await detectIn(img, { cx: img.width / 2, cy: img.height / 2, size: side, angle: 0 }, minScore);
  if (dets.length === 0) {
    dets = await detectIn(img, { cx: img.width / 2, cy: img.height / 2, size: side * 0.6, angle: 0 }, minScore);
  }
  return dets.sort((a, b) => b.w * b.h - a.w * a.h);
}

// ---------------------------------------------------------------- landmarks

export const MESH_POINTS = 478;
const MESH_INPUT = 256;

export interface Mesh {
  /** x, y, z per point in photo pixels (z: relative depth, same scale as x). */
  points: Float32Array;
  /** Face-presence probability from the landmark model. */
  presence: number;
}

async function runMesh(img: Rgb8, roi: Roi): Promise<Mesh> {
  const tensor = cropTensor(img, roi, MESH_INPUT, 0, 1);
  const out = await infer('faceLandmarks', tensor, [1, MESH_INPUT, MESH_INPUT, 3]);
  const tensors = Object.values(out);
  const lm = tensors.find((t) => t.data.length === MESH_POINTS * 3)!.data as Float32Array;
  const flag = tensors.find((t) => t.dims.length === 4 && t.data.length === 1);
  const presenceLogit = flag ? (flag.data as Float32Array)[0] : 10;
  const m = roiToPhoto(roi, MESH_INPUT);
  const s = roi.size / MESH_INPUT;
  const points = new Float32Array(MESH_POINTS * 3);
  for (let i = 0; i < MESH_POINTS; i++) {
    const [x, y] = applyAffine(m, lm[i * 3], lm[i * 3 + 1]);
    points[i * 3] = x;
    points[i * 3 + 1] = y;
    points[i * 3 + 2] = lm[i * 3 + 2] * s;
  }
  return { points, presence: 1 / (1 + Math.exp(-presenceLogit)) };
}

/** ROI around a set of landmarks, rotated so the outer eye corners are level, 1.5× the tight box. */
export function roiFromMesh(points: Float32Array, scale = 1.5): Roi {
  const angle = Math.atan2(points[263 * 3 + 1] - points[33 * 3 + 1], points[263 * 3] - points[33 * 3]);
  const cs = Math.cos(-angle);
  const sn = Math.sin(-angle);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < MESH_POINTS; i++) {
    const x = points[i * 3];
    const y = points[i * 3 + 1];
    const rx = x * cs - y * sn;
    const ry = x * sn + y * cs;
    x0 = Math.min(x0, rx);
    x1 = Math.max(x1, rx);
    y0 = Math.min(y0, ry);
    y1 = Math.max(y1, ry);
  }
  const rcx = (x0 + x1) / 2;
  const rcy = (y0 + y1) / 2;
  // Rotate the centre back into the photo.
  const cx = rcx * Math.cos(angle) - rcy * Math.sin(angle);
  const cy = rcx * Math.sin(angle) + rcy * Math.cos(angle);
  return { cx, cy, size: Math.max(x1 - x0, y1 - y0) * scale, angle };
}

/**
 * 478 landmarks in two passes, as MediaPipe's face landmarker does: the
 * first from the detector box (eyes level, 1.5× box), the second from the
 * first pass's own landmarks, which is tighter and more accurate.
 */
export async function faceMesh(img: Rgb8, det: Detection): Promise<Mesh> {
  const [e0, e1] = det.keypoints;
  const first = await runMesh(img, {
    cx: det.x + det.w / 2,
    cy: det.y + det.h / 2,
    size: Math.max(det.w, det.h) * 1.5,
    angle: Math.atan2(e1[1] - e0[1], e1[0] - e0[0]),
  });
  const second = await runMesh(img, roiFromMesh(first.points));
  return { points: second.points, presence: Math.min(first.presence, second.presence) };
}

// ---------------------------------------------------------------- parsing

export const PARSE_CLASSES = ['background', 'hair', 'bodySkin', 'faceSkin', 'clothes', 'accessory'] as const;
export type ParseClass = (typeof PARSE_CLASSES)[number];
const PARSE_INPUT = 256;

export interface Parsing {
  /** Class probabilities, PARSE_INPUT² each. */
  probs: Record<ParseClass, Float32Array>;
  size: number;
  /** Maps parsing pixels (continuous) to photo pixels. */
  toPhoto: Affine;
}

/**
 * Hair / skin / clothes / accessory probabilities around the face. The
 * model card reports lower accuracy for the darkest skin tones, so v5 uses
 * it only to veto pixels (hair, accessories, background, clothes) — never to
 * decide where skin is.
 */
export async function parseFace(img: Rgb8, roi: Roi): Promise<Parsing> {
  const tensor = cropTensor(img, roi, PARSE_INPUT, 0, 1);
  const out = await infer('faceSegmenter', tensor, [1, PARSE_INPUT, PARSE_INPUT, 3]);
  const data = Object.values(out)[0].data as Float32Array;
  const n = PARSE_INPUT * PARSE_INPUT;
  const C = PARSE_CLASSES.length;
  const planes = PARSE_CLASSES.map(() => new Float32Array(n));
  const v = new Float32Array(C);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let c = 0; c < C; c++) {
      v[c] = data[i * C + c];
      sum += v[c];
      if (v[c] < min) min = v[c];
      if (v[c] > max) max = v[c];
    }
    const isProb = min >= -1e-4 && max <= 1 + 1e-4 && Math.abs(sum - 1) < 0.02;
    if (!isProb) {
      let s = 0;
      for (let c = 0; c < C; c++) {
        v[c] = Math.exp(v[c] - max);
        s += v[c];
      }
      for (let c = 0; c < C; c++) v[c] /= s;
    }
    for (let c = 0; c < C; c++) planes[c][i] = v[c];
  }
  const probs = Object.fromEntries(PARSE_CLASSES.map((k, c) => [k, planes[c]])) as Record<ParseClass, Float32Array>;
  return { probs, size: PARSE_INPUT, toPhoto: roiToPhoto(roi, PARSE_INPUT) };
}
