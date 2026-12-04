import type { QualityIssueCode } from '../skin-analysis/types';
import { CORE_REGIONS, type Anatomy, type V5Region } from './anatomy';
import type { DecodedImage } from './decode';
import type { Detection } from './face-models';
import { pt, type FaceFrame } from './frame';
import type { Optics } from './optics';
import { andMask, applyAffine, blurArray, clamp, countMask, dilate, gather, median, noiseSigma, smoothstep, type Plane } from './raster';
import {
  CHEEK_EDGE_A,
  CHEEK_EDGE_B,
  EYE_INNER_A,
  EYE_INNER_B,
  EYE_OUTER_A,
  EYE_OUTER_B,
  FACE_OVAL,
  INNER_LIP_BOTTOM,
  INNER_LIP_TOP,
  IRIS_A,
  IRIS_B,
  LID_BOTTOM_A,
  LID_BOTTOM_B,
  LID_TOP_A,
  LID_TOP_B,
  MOUTH_CORNER_A,
  MOUTH_CORNER_B,
  NOSE_TIP,
} from './topology';

/**
 * Photo quality, expression and head pose. Every threshold is in units that
 * do not depend on skin tone: exposure is judged from clipping, the eye
 * whites and the camera's noise; lighting balance from shading ratios;
 * sharpness from the eyes' edges (present on every face).
 */

export interface Expression {
  /** 0 (neutral) … 1 (broad smile). */
  smile: number;
  /** Lip gap in IOD. */
  mouthOpen: number;
  /** Eye opening (lid gap / eye width), the smaller of the two eyes. */
  eyeOpen: number;
}

export interface Pose {
  /** Degrees; sign is not meaningful to users. */
  yaw: number;
  pitch: number;
  roll: number;
}

export interface QualityFactors {
  pxPerMm: number;
  /** 0–1 (1 = sharp). */
  sharpness: number;
  /** Camera noise in shading units (×100 OD) on the skin. */
  noise: number;
  /** Fraction of skin pixels clipped. */
  clipped: number;
  /** Fraction of skin pixels that are shiny highlights. */
  highlight: number;
  /** Brightness difference between the two cheeks (log ratio ×100; 69 = one side twice as bright). */
  sideLight: number;
  /** Strength of the light's colour (0 = neutral). */
  cast: number;
  /** JPEG block artefact ratio (1 = none). */
  blockiness: number;
  expression: Expression;
  pose: Pose;
  /** Visible fraction of each core region (0–1). */
  coverage: Record<string, number>;
}

export interface QualityReport {
  issues: QualityIssueCode[];
  factors: QualityFactors;
  diagnostics: Record<string, number>;
}

// ------------------------------------------------------------ geometry

export function measureExpression(frame: FaceFrame): Expression {
  const P = (i: number) => pt(frame, i);
  const d = (a: number, b: number) => Math.hypot(P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]);
  const iod = frame.iod;
  const mouthWidth = d(MOUTH_CORNER_A, MOUTH_CORNER_B) / iod;
  const lipMidY = (P(INNER_LIP_TOP)[1] + P(INNER_LIP_BOTTOM)[1]) / 2;
  const cornerLift = (lipMidY - (P(MOUTH_CORNER_A)[1] + P(MOUTH_CORNER_B)[1]) / 2) / iod;
  const smile = clamp(Math.max(smoothstep(mouthWidth, 0.84, 1.02), smoothstep(cornerLift, 0.0, 0.07)), 0, 1);
  const eye = (top: number, bottom: number, outer: number, inner: number) => d(top, bottom) / Math.max(1e-6, d(outer, inner));
  const eyeOpen = Math.min(eye(LID_TOP_A, LID_BOTTOM_A, EYE_OUTER_A, EYE_INNER_A), eye(LID_TOP_B, LID_BOTTOM_B, EYE_OUTER_B, EYE_INNER_B));
  return { smile, mouthOpen: d(INNER_LIP_TOP, INNER_LIP_BOTTOM) / iod, eyeOpen };
}

export function measurePose(frame: FaceFrame): Pose {
  const P = (i: number) => pt(frame, i);
  const z = (i: number) => frame.depth[i];
  const a = P(CHEEK_EDGE_A);
  const b = P(CHEEK_EDGE_B);
  const yaw = (Math.atan2(z(CHEEK_EDGE_B) - z(CHEEK_EDGE_A), b[0] - a[0]) * 180) / Math.PI;
  // Pitch from where the nose tip sits between the eye line and the mouth, relative to a frontal face (≈0.52).
  const eyeY = (P(IRIS_A)[1] + P(IRIS_B)[1]) / 2;
  const mouthY = (P(MOUTH_CORNER_A)[1] + P(MOUTH_CORNER_B)[1]) / 2;
  const t = (P(NOSE_TIP)[1] - eyeY) / Math.max(1e-6, mouthY - eyeY);
  const pitch = ((t - 0.6) / 0.3) * 30;
  return { yaw, pitch, roll: (frame.roll * 180) / Math.PI };
}

// ------------------------------------------------------------ image measures

/**
 * Sharpness from the eyes (lids, lashes, iris rim exist on every face):
 * how much edge strength survives a small extra blur. Sharp edges lose
 * much of it, already-blurred edges almost none (re-blur principle, Crété-Roffet 2007).
 */
function eyeSharpness(Y: Plane, region: Uint8Array): number {
  const { w, h } = Y;
  const g = Y.d.map((v) => Math.sqrt(Math.max(0, v)));
  const b = blurArray(g, w, h, 1.6);
  let s0 = 0;
  let s1 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!region[i]) continue;
      const g0 = Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]);
      const g1 = Math.abs(b[i + 1] - b[i - 1]) + Math.abs(b[i + w] - b[i - w]);
      s0 += g0;
      s1 += Math.max(0, g0 - g1);
    }
  }
  return s0 > 0 ? s1 / s0 : 0;
}

/** Fine-detail energy (|Laplacian| of a 0.6 px blur) per unit of local contrast. */
function fineEnergy(Y: Plane, region: Uint8Array): number {
  const { w, h } = Y;
  const g = Y.d.map((v) => Math.sqrt(Math.max(0, v)));
  const b = blurArray(g, w, h, 0.6);
  let e = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!region[i]) continue;
      e += Math.abs(4 * b[i] - b[i - 1] - b[i + 1] - b[i - w] - b[i + w]);
      n++;
    }
  }
  return n ? e / n : 0;
}

/** JPEG 8×8 block artefacts: luminance steps across block borders vs. inside blocks, around the face. */
function blockiness(image: DecodedImage, det: Detection): number {
  const { width: W, data } = image;
  const x0 = Math.max(1, Math.floor(det.x));
  const x1 = Math.min(W - 2, Math.ceil(det.x + det.w));
  const y0 = Math.max(0, Math.floor(det.y));
  const y1 = Math.min(image.height - 1, Math.ceil(det.y + det.h));
  let border = 0;
  let inner = 0;
  let nb = 0;
  let ni = 0;
  const step = Math.max(1, Math.floor((y1 - y0) / 300));
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 3 + 1;
      const diff = Math.abs(data[i + 3] - data[i]);
      if (x % 8 === 7) {
        border += diff;
        nb++;
      } else {
        inner += diff;
        ni++;
      }
    }
  }
  return nb && ni && inner > 0 ? border / nb / (inner / ni) : 1;
}

function toSrgb8(l: number): number {
  const c = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(Math.max(0, l), 1 / 2.4) - 0.055;
  return clamp(c * 255, 0, 255);
}

// ------------------------------------------------------------ the gate

/** Fraction of the area around the eyes the parser calls an accessory (frames, lenses). */
const GLASSES_ZONE = 0.04;
/** Cheek brightness log ratio ×100 (135 ≈ one side 3.9× brighter). */
const SIDE_LIGHT_LIMIT = 135;
/**
 * Skin fine detail relative to the eyes'. Camera photos: 0.15–0.55 on the
 * evaluation set; the same photos through an edge-preserving smoothing
 * ("beauty") filter: 0.05–0.12.
 */
const SMOOTHED_BELOW = 0.13;
const SHARPENED_ABOVE = 0.75;
/**
 * JPEG block-edge ratio above which lost skin detail is put down to heavy
 * compression rather than a filter (quality 92: 1.0–1.3; quality 30: 1.9–2.6).
 */
const HEAVY_COMPRESSION = 1.6;

export function assessQuality(
  image: DecodedImage,
  detections: Detection[],
  frame: FaceFrame,
  anatomy: Anatomy,
  optics: Optics,
): QualityReport {
  const issues: QualityIssueCode[] = [];
  const diag: Record<string, number> = {};
  const { w, h } = frame;
  const main = detections[0];

  // Several prominent faces?
  const others = detections.slice(1).filter((d) => d.score >= 0.6 && d.w * d.h >= 0.25 * main.w * main.h);
  if (others.length) issues.push('multiple_faces');

  // Size, framing, pose.
  diag.sourceIod = frame.sourceIod;
  if (frame.sourceIod < 80) issues.push('face_too_small');
  // Framing: the face outline must lie inside the photo (a little slack for
  // the outline's top, which sits in the hairline).
  let outside = 0;
  const slack = 0.03 * frame.sourceIod;
  for (const i of FACE_OVAL) {
    const [px, py] = applyAffine(frame.toPhoto, frame.pts[i * 2], frame.pts[i * 2 + 1]);
    if (px < -slack || py < -slack || px > image.width + slack || py > image.height + slack) outside++;
  }
  diag.ovalOutside = outside;
  if (outside > 1) issues.push('face_cropped');
  const pose = measurePose(frame);
  const expression = measureExpression(frame);
  Object.assign(diag, { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll, smile: expression.smile, eyeOpen: expression.eyeOpen, mouthOpen: expression.mouthOpen });
  if (Math.abs(pose.yaw) > 20 || Math.abs(pose.pitch) > 25) issues.push('face_angle');

  // Eyewear (accessory class around the eyes).
  const eyes = new Uint8Array(w * h);
  for (let i = 0; i < eyes.length; i++) eyes[i] = anatomy.eyeA[i] | anatomy.eyeB[i];
  const eyeZone = dilate(eyes, w, h, Math.round(0.22 * frame.iod));
  const accEyes = median(gather(anatomy.accessoryProb, eyes));
  const accZone = gather(anatomy.accessoryProb, eyeZone).reduce((s, v) => s + (v > 0.5 ? 1 : 0), 0) / Math.max(1, countMask(eyeZone));
  const skinMed = median(gather(optics.Y, optics.diffuse));
  const eyeLum = median(gather(optics.Y, eyes));
  Object.assign(diag, { accEyes, accZone, eyeLumRatio: eyeLum / Math.max(1e-6, skinMed) });
  if (accEyes > 0.5 && eyeLum < 0.35 * skinMed) issues.push('sunglasses');
  else if (accZone > GLASSES_ZONE) issues.push('glasses');

  // Exposure: clipping on the skin, eye whites, overall level.
  const skinCount = Math.max(1, countMask(anatomy.skin));
  const clipped = countMask(andMask(optics.clipped, anatomy.skin)) / skinCount;
  const skinSrgb = toSrgb8(skinMed);
  diag.clipped = clipped;
  diag.skinSrgb = skinSrgb;
  if (clipped > 0.12) issues.push('too_bright');
  if (skinSrgb < 28 || (optics.scleraPixels >= 30 && skinSrgb < 55 && eyeLum < 0.05)) issues.push('too_dark');

  // Colour present at all?
  let chroma = 0;
  let nChroma = 0;
  for (let i = 0; i < anatomy.skin.length; i += 2) {
    if (!optics.diffuse[i]) continue;
    const o = i * 3;
    const mx = Math.max(frame.rgb[o], frame.rgb[o + 1], frame.rgb[o + 2]);
    chroma += mx > 0 ? (mx - Math.min(frame.rgb[o], frame.rgb[o + 1], frame.rgb[o + 2])) / mx : 0;
    nChroma++;
  }
  diag.chroma = nChroma ? chroma / nChroma : 0;
  if (diag.chroma < 0.04) issues.push('not_color');

  // Sharpness from the eyes.
  const sharp = eyeSharpness(optics.Y, dilate(eyes, w, h, Math.round(0.05 * frame.iod)));
  diag.sharpness = sharp;
  if (sharp < 0.1) issues.push('blurry');

  // Lighting balance: brightness of the two cheeks (median of the visible
  // skin, under-eye included), as a log ratio ×100 — 69 means one side is
  // twice as bright. A ratio of the same person's skin, so skin tone cancels.
  const lumSide = (keys: V5Region[]) => {
    const m = new Uint8Array(w * h);
    for (const k of keys) {
      const r = anatomy.regions[k].shape;
      for (let i = 0; i < m.length; i++) if (r[i] && anatomy.skin[i] && !optics.clipped[i]) m[i] = 1;
    }
    return countMask(m) >= 50 ? median(gather(optics.Y, m)) : NaN;
  };
  const left = lumSide(['cheekL', 'underEyeL']);
  const right = lumSide(['cheekR', 'underEyeR']);
  const sideLight = Number.isFinite(left) && Number.isFinite(right) && left > 0 && right > 0 ? 100 * Math.abs(Math.log(left / right)) : 0;
  diag.sideLight = sideLight;
  if (sideLight > SIDE_LIGHT_LIMIT) issues.push('uneven_lighting');

  // Filters: skin fine detail relative to the eyes' fine detail (edges every
  // face has). Smoothing ("beauty") filters flatten skin but keep edges;
  // heavy sharpening or "clarity" edits exaggerate it far beyond what a
  // camera records. Very noisy photos are left to the noise checks.
  const skinFine = fineEnergy(optics.Y, optics.diffuse);
  const eyeFine = fineEnergy(optics.Y, dilate(eyes, w, h, Math.round(0.03 * frame.iod)));
  const fineRatio = eyeFine > 0 ? skinFine / eyeFine : 1;
  const shadeNoise = noiseSigma(optics.shade, optics.diffuse);
  diag.fineRatio = fineRatio;
  diag.noise = shadeNoise;
  // Heavy JPEG compression also wipes out fine skin detail; that is a
  // compression problem, not a filter, so strongly blocky photos are left to
  // the confidence of each result.
  const block = blockiness(image, main);
  diag.blockiness = block;
  const smoothed = fineRatio < SMOOTHED_BELOW && block < HEAVY_COMPRESSION;
  const sharpened = fineRatio > SHARPENED_ABOVE && shadeNoise < 8;
  if (frame.pxPerMm >= 2.6 && (smoothed || sharpened)) issues.push('filter_detected');

  // Visible skin per core region: occlusion (hair, hands, objects, the
  // photo's edge) decides obstruction; shine and shadows only lower how much
  // can be measured, which the confidence of each result accounts for.
  const coverage: Record<string, number> = {};
  let hidden = 0;
  let visibleArea = 0;
  let nominalArea = 0;
  for (const k of CORE_REGIONS) {
    const r = anatomy.regions[k];
    const visible = r.shapeArea ? countMask(andMask(r.shape, anatomy.skin)) / r.shapeArea : 0;
    coverage[k] = r.shapeArea ? countMask(andMask(r.shape, optics.diffuse)) / r.shapeArea : 0;
    diag[`vis_${k}`] = visible;
    diag[`cov_${k}`] = coverage[k];
    if (['cheekL', 'cheekR', 'nose', 'chin'].includes(k) && visible < 0.5) hidden++;
    visibleArea += visible * r.shapeArea;
    nominalArea += r.shapeArea;
  }
  if (hidden >= 2) issues.push('face_obstructed');
  diag.visible = visibleArea / Math.max(1, nominalArea);
  const totalCoverage = CORE_REGIONS.reduce((s, k) => s + coverage[k] * anatomy.regions[k].shapeArea, 0) / Math.max(1, nominalArea);
  diag.coverage = totalCoverage;
  if (totalCoverage < 0.25 && !issues.includes('face_obstructed')) issues.push('insufficient_skin');

  const highlight = gather(optics.specular, anatomy.skin).reduce((s, v) => s + (v > 0.05 ? 1 : 0), 0) / skinCount;

  // Melanin-insensitive skin-tone descriptor for fairness reporting only (ITA°, never used for scoring).
  diag.skinITA = itaOf(frame, optics.diffuse);

  return {
    issues,
    diagnostics: diag,
    factors: {
      pxPerMm: frame.pxPerMm,
      sharpness: sharp,
      noise: shadeNoise,
      clipped,
      highlight,
      sideLight,
      cast: optics.cast,
      blockiness: block,
      expression,
      pose,
      coverage,
    },
  };
}

/** Individual Typology Angle of the median skin colour (evaluation slicing only). */
function itaOf(frame: FaceFrame, mask: Uint8Array): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const Ls: number[] = [];
  const bs: number[] = [];
  for (let i = 0; i < mask.length; i += 4) {
    if (!mask[i]) continue;
    const o = i * 3;
    const r = lin(frame.rgb[o]);
    const g = lin(frame.rgb[o + 1]);
    const b = lin(frame.rgb[o + 2]);
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    Ls.push(116 * f(Y) - 16);
    bs.push(200 * (f(Y) - f(Z)));
  }
  if (!Ls.length) return NaN;
  Ls.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const L = Ls[Ls.length >> 1];
  const b = bs[bs.length >> 1];
  return (Math.atan2(L - 50, b) * 180) / Math.PI;
}
