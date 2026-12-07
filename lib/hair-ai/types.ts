/**
 * The hair engine's contract. Any engine (this deterministic one, or a
 * validated model later) takes a StandardImage and returns a
 * HairAnalysisResult; nothing else in SkinScan depends on how it works.
 */

export type Bilingual = { en: string; ar: string };

/** What every capture source (upload, camera, phone, device adapter) produces. */
export interface StandardImage {
  /** Interleaved RGB, 8 bits per channel. */
  rgb: Uint8Array;
  width: number;
  height: number;
  /** Horizontal field of view of this image in millimetres, if known (doctor-entered or from a device adapter). */
  fieldOfViewMm: number | null;
}

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface QualityCheck {
  key: 'resolution' | 'sharpness' | 'exposure' | 'glare' | 'field' | 'scalp_visibility' | 'obstruction';
  status: CheckStatus;
  value: number;
  message: Bilingual;
}

export interface QualityReport {
  /** False = do not analyse (unless a doctor overrides with a reason). */
  ok: boolean;
  /** 0–1, used to scale confidence. */
  score: number;
  checks: QualityCheck[];
}

export type DetectionKind = 'follicle' | 'shaft' | 'unit' | 'finding';

export interface Point {
  x: number;
  y: number;
}

export type Geometry =
  | { type: 'point'; x: number; y: number; r: number }
  | { type: 'polyline'; points: Point[] }
  | { type: 'rect'; x: number; y: number; w: number; h: number };

export interface Detection {
  /** Stable within one result, so findings can point at their evidence. */
  ref: string;
  kind: DetectionKind;
  geometry: Geometry;
  attrs: Record<string, string | number | boolean | null>;
  confidence: number;
}

export type FindingKind = 'observation' | 'estimate' | 'measurement';

export interface FindingValue {
  value: number | string | null;
  unit: string | null;
  display: Bilingual;
}

export interface Finding {
  key: string;
  name: Bilingual;
  kind: FindingKind;
  value: FindingValue;
  /** 0–1. Below WITHHOLD_BELOW the value is null and display says why. */
  confidence: number;
  limitations: Bilingual;
  /** Detection refs that support it (shown highlighted in review). */
  evidence: string[];
}

export interface HairAnalysisResult {
  engine: string;
  version: string;
  refused: boolean;
  /** Analysed although the quality gate failed (a doctor's recorded override). */
  forced: boolean;
  quality: QualityReport;
  /** Coordinates are in the analysed image's pixels (the stored processed image). */
  imageWidth: number;
  imageHeight: number;
  scale: { mmPerPx: number | null; basis: Bilingual };
  detections: Detection[];
  findings: Finding[];
  limitations: Bilingual[];
  durationMs: number;
}

export interface HairAnalysisEngine {
  id: string;
  version: string;
  analyze(image: StandardImage, options?: { deadlineMs?: number; force?: boolean }): Promise<HairAnalysisResult>;
}

/** Findings below this confidence are reported without a value. */
export const WITHHOLD_BELOW = 0.25;
