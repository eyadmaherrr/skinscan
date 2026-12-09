import type { Rgb8 } from './decode';
import {
  cropTensor,
  decodeDetections,
  decodeMesh,
  DET_INPUT,
  MESH_INPUT,
  MESH_POINTS,
  roiFromDetection,
  roiFromMesh,
  roiToPhoto,
  wholeImageRoi,
  type Detection,
  type Mesh,
  type Roi,
} from './face-core';
import { infer } from './models';
import type { Affine } from './raster';

/**
 * Server side of the three open-source MediaPipe models (Apache-2.0):
 * BlazeFace short-range detection, Face Mesh V2 (478 points) and Selfie
 * Multiclass segmentation, run with onnxruntime-node. The pre- and
 * post-processing shared with the browser's live face guide is in
 * face-core.ts.
 */

export { cropTensor, MESH_POINTS, roiFromMesh, roiToPhoto, type Detection, type Mesh, type Roi };

// ---------------------------------------------------------------- detection

async function detectIn(img: Rgb8, roi: Roi, minScore: number): Promise<Detection[]> {
  const tensor = cropTensor(img, roi, DET_INPUT, -1, 1);
  const out = await infer('faceDetector', tensor, [1, DET_INPUT, DET_INPUT, 3]);
  const reg = Object.values(out).find((t) => t.dims[t.dims.length - 1] === 16)!.data as Float32Array;
  const cls = Object.values(out).find((t) => t.dims[t.dims.length - 1] === 1)!.data as Float32Array;
  return decodeDetections(reg, cls, roi, minScore);
}

/**
 * Faces in the photo, largest first. The whole photo is searched first
 * (letterboxed); if nothing is found, the central part is searched too,
 * which helps when the face is small in a large photo.
 */
export async function detectFaces(img: Rgb8, minScore = 0.5): Promise<Detection[]> {
  let dets = await detectIn(img, wholeImageRoi(img), minScore);
  if (dets.length === 0) dets = await detectIn(img, wholeImageRoi(img, 0.6), minScore);
  return dets.sort((a, b) => b.w * b.h - a.w * a.h);
}

// ---------------------------------------------------------------- landmarks

async function runMesh(img: Rgb8, roi: Roi): Promise<Mesh> {
  const tensor = cropTensor(img, roi, MESH_INPUT, 0, 1);
  const out = await infer('faceLandmarks', tensor, [1, MESH_INPUT, MESH_INPUT, 3]);
  const tensors = Object.values(out);
  const lm = tensors.find((t) => t.data.length === MESH_POINTS * 3)!.data as Float32Array;
  const flag = tensors.find((t) => t.dims.length === 4 && t.data.length === 1);
  return decodeMesh(lm, flag ? (flag.data as Float32Array)[0] : 10, roi);
}

/**
 * 478 landmarks in two passes, as MediaPipe's face landmarker does: the
 * first from the detector box (eyes level, 1.5× box), the second from the
 * first pass's own landmarks, which is tighter and more accurate.
 */
export async function faceMesh(img: Rgb8, det: Detection): Promise<Mesh> {
  const first = await runMesh(img, roiFromDetection(det));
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
