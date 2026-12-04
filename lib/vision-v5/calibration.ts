import type { ConfidenceLabel, MetricKey, ScoreBand } from '../skin-analysis/types';
import { clamp, smoothstep } from './raster';
import type { QualityFactors } from './quality';
import type { WithheldReason } from './text';

/**
 * From raw measurements to 0–100 visibility indices, and how much each one
 * can be trusted.
 *
 * Each metric has five anchors: the raw values that map to 0, 25, 50, 75 and
 * 100, with linear interpolation between them. They were set on the
 * evaluation set (docs/TESTING.md): ordinary, healthy-looking reference
 * portraits land in "minimal"–"mild", and the synthetic marks the harness
 * adds move scores clearly upward. They are NOT clinically validated — a
 * score describes how visible something is in this photo, not a grade.
 */

export const CALIBRATION_V5: Record<MetricKey, { unit: string; anchors: [number, number, number, number, number] }> = {
  pigmentation: { unit: 'mean melanin excess over the local background beyond its detection floor, ×100 OD', anchors: [0, 0.6, 1.6, 3.2, 5.5] },
  redness: { unit: 'mean hemoglobin excess over the surrounding skin (10 mm) beyond its detection floor, ×100 OD', anchors: [0, 1.5, 4, 8, 14] },
  texture: { unit: 'noise-corrected RMS of 0.15–0.9 mm shading relief, ×100 OD', anchors: [2, 4, 6.5, 9.5, 14] },
  blemishes: { unit: 'contrast-weighted spots (2–5.6 mm) per 10 cm² of skin', anchors: [0, 0.5, 1.5, 3.5, 7] },
  shine: { unit: '% of skin with visible highlights, strength-weighted (T-zone 60%, cheeks 40%)', anchors: [0, 8, 20, 35, 55] },
  // ×100 OD of luminance: 22 ≈ 20% darker ≈ ΔL* 5 (L* ≈ 60).
  underEye: { unit: 'luminance density difference, under-eye − upper cheek, ×100 OD', anchors: [0, 10, 22, 35, 52] },
};

export function scoreOf(key: MetricKey, raw: number): number {
  const a = CALIBRATION_V5[key].anchors;
  if (raw <= a[0]) return 0;
  if (raw >= a[4]) return 100;
  for (let i = 0; i < 4; i++) {
    if (raw <= a[i + 1]) return Math.round(25 * (i + (raw - a[i]) / (a[i + 1] - a[i])));
  }
  return 100;
}

export function bandOf(score: number): ScoreBand {
  if (score < 25) return 'minimal';
  if (score < 50) return 'mild';
  if (score < 75) return 'moderate';
  return 'pronounced';
}

export function confidenceLabelOf(c: number): ConfidenceLabel {
  if (c >= 0.75) return 'high';
  if (c >= 0.55) return 'moderate';
  if (c >= WITHHOLD_BELOW) return 'low';
  return 'insufficient';
}

/** Results below this confidence are withheld (score null), never guessed. */
export const WITHHOLD_BELOW = 0.4;

interface Profile {
  base: number;
  /** px/mm where resolution starts to matter / stops mattering. */
  resolution: [number, number];
  /** Below this px/mm the metric is not measured at all. */
  minPxPerMm: number;
  sharpnessWeight: number;
  noiseWeight: number;
  lightWeight: number;
  smileWeight: number;
  castWeight: number;
  compressionWeight: number;
  /**
   * JPEG block-edge ratio above which the metric is withheld: heavy
   * compression draws 8×8 blocks that look like small marks.
   */
  maxBlockiness: number;
}

const PROFILES: Record<MetricKey, Profile> = {
  redness: { base: 0.92, resolution: [0.9, 2], minPxPerMm: 0.8, sharpnessWeight: 0.1, noiseWeight: 0.2, lightWeight: 0.2, smileWeight: 0.1, castWeight: 0.1, compressionWeight: 0.05, maxBlockiness: Infinity },
  pigmentation: { base: 0.88, resolution: [1.4, 3], minPxPerMm: 1.1, sharpnessWeight: 0.3, noiseWeight: 0.3, lightWeight: 0.2, smileWeight: 0.15, castWeight: 0.05, compressionWeight: 0.15, maxBlockiness: Infinity },
  texture: { base: 0.86, resolution: [2.4, 4.2], minPxPerMm: 2.2, sharpnessWeight: 0.5, noiseWeight: 0.4, lightWeight: 0.15, smileWeight: 0.25, castWeight: 0, compressionWeight: 0.15, maxBlockiness: Infinity },
  blemishes: { base: 0.88, resolution: [1.6, 3.2], minPxPerMm: 1.2, sharpnessWeight: 0.35, noiseWeight: 0.3, lightWeight: 0.1, smileWeight: 0.1, castWeight: 0.05, compressionWeight: 0.15, maxBlockiness: 1.75 },
  shine: { base: 0.78, resolution: [0.9, 2], minPxPerMm: 0.8, sharpnessWeight: 0.05, noiseWeight: 0.1, lightWeight: 0.3, smileWeight: 0.05, castWeight: 0.4, compressionWeight: 0, maxBlockiness: Infinity },
  underEye: { base: 0.82, resolution: [1, 2.2], minPxPerMm: 0.9, sharpnessWeight: 0.05, noiseWeight: 0.15, lightWeight: 0.4, smileWeight: 0.45, castWeight: 0.05, compressionWeight: 0, maxBlockiness: Infinity },
};

export interface ConfidenceResult {
  confidence: number;
  /** Why the result is withheld, when it is. */
  withheld: WithheldReason | null;
}

/**
 * Confidence = base × one factor per photo condition, each between 1 (no
 * effect) and 1 − weight (worst case). The condition that costs most is
 * reported as the reason when the result is withheld.
 */
export function confidenceOf(key: MetricKey, q: QualityFactors, coverage: number): ConfidenceResult {
  const p = PROFILES[key];
  if (q.pxPerMm < p.minPxPerMm) return { confidence: 0, withheld: 'resolution' };
  if (coverage < 0.2) return { confidence: 0, withheld: 'coverage' };
  if (key === 'underEye' && q.expression.eyeOpen < 0.12) return { confidence: 0, withheld: 'eyes' };
  if (q.blockiness > p.maxBlockiness) return { confidence: 0, withheld: 'conditions' };

  const costs: { reason: WithheldReason; factor: number }[] = [
    { reason: 'resolution', factor: 0.35 + 0.65 * smoothstep(q.pxPerMm, p.resolution[0], p.resolution[1]) },
    { reason: 'coverage', factor: 0.3 + 0.7 * smoothstep(coverage, 0.2, 0.6) },
    { reason: 'expression', factor: 1 - p.smileWeight * q.expression.smile },
    { reason: 'conditions', factor: 1 - p.sharpnessWeight * (1 - smoothstep(q.sharpness, 0.1, 0.3)) },
    { reason: 'conditions', factor: 1 - p.noiseWeight * smoothstep(q.noise, 2, 8) },
    { reason: 'conditions', factor: 1 - 0.5 * smoothstep(q.clipped, 0.01, 0.1) },
    { reason: 'conditions', factor: 1 - p.lightWeight * smoothstep(q.sideLight, 50, 135) },
    { reason: 'conditions', factor: 1 - p.castWeight * smoothstep(q.cast, 0.15, 0.4) },
    { reason: 'conditions', factor: 1 - p.compressionWeight * smoothstep(q.blockiness, 1.15, 1.5) },
    { reason: 'conditions', factor: 1 - 0.3 * smoothstep(Math.abs(q.pose.yaw), 8, 20) },
  ];
  if (key === 'underEye') costs.push({ reason: 'eyes', factor: 0.6 + 0.4 * smoothstep(q.expression.eyeOpen, 0.12, 0.22) });
  let c = p.base;
  for (const f of costs) c *= f.factor;
  c = clamp(Math.round(c * 100) / 100, 0, 1);
  if (c >= WITHHOLD_BELOW) return { confidence: c, withheld: null };
  // Attribute the withholding to the largest single cost.
  const worst = costs.reduce((a, b) => (b.factor < a.factor ? b : a));
  return { confidence: c, withheld: worst.reason };
}
