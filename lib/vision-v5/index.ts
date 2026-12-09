import { randomUUID } from 'node:crypto';
import { extensionConfig } from '../config';
import type { Locale } from '../i18n';
import {
  METRIC_KEYS,
  type AcneReport,
  type AcneSeverity,
  type HeatmapKey,
  type MetricKey,
  type MetricResult,
  type QualityIssueCode,
  type RegionCount,
  type RegionKey,
  type ScanSuccess,
} from '../skin-analysis/types';
import { estimateAge } from './age';
import { buildAnatomy, type V5Region } from './anatomy';
import { bandOf, CALIBRATION_V5, confidenceLabelOf, confidenceOf, scoreOf } from './calibration';
import { decodePhoto } from './decode';
import { ScanError, qualityFailure } from './errors';
import { detectFaces, faceMesh, parseFace, roiFromMesh } from './face-models';
import { buildFrame } from './frame';
import {
  detectSpots,
  hairCoveredRegions,
  measureBlemishes,
  measurePigmentation,
  measureRedness,
  measureShine,
  measureTexture,
  measureUnderEye,
  type MeasureContext,
  type Measurement,
  type Spot,
} from './measure';
import { computeOptics } from './optics';
import { addSideViews, type SideDrop, type SideKey } from './multiview';
import { assessQuality, type QualityFactors } from './quality';
import { lengthToPhotoWidth, PALETTES, regionOutlines, renderHeatmap, toPhotoNorm } from './render';
import { v5Text, type NoteCode, type RegionGroup } from './text';
import { ENGINE_V5, METHODOLOGY_V5 } from './version';

/**
 * Dr Maher Vision AI v5 — orchestration.
 *
 *   decode → detect → 478 landmarks → canonical face frame → parsing veto
 *   → anatomy (regions, skin) → skin optics (melanin, hemoglobin, shading,
 *   specular) → quality gate → measurements → calibration & confidence
 *   → explanations, overlays, spots, apparent age
 */

export interface AnalyzeOptionsV5 {
  maxInputPixels: number;
  maxSide: number;
  /** Epoch ms after which the scan is abandoned. */
  deadline: number;
  locale?: Locale;
  /** v5.5 guided face scan: the side photos (head turned left and right), analysed with the front photo. */
  sides?: Buffer[];
}

export interface DetailedAnalysisV5 {
  result: ScanSuccess;
  measurements: { key: MetricKey; raw: number | null }[];
  quality: { diagnostics: Record<string, number>; factors: QualityFactors };
  face: { sourceIod: number; pxPerMm: number };
  timings: Record<string, number>;
  /** v5.5: side photos used and left out, and what combining them changed. */
  views: { used: SideKey[]; dropped: SideDrop[]; diagnostics: Record<string, number> };
}

const ISSUE_ORDER: QualityIssueCode[] = [
  'no_face',
  'multiple_faces',
  'face_too_small',
  'face_cropped',
  'face_angle',
  'sunglasses',
  'glasses',
  'too_dark',
  'too_bright',
  'not_color',
  'blurry',
  'uneven_lighting',
  'filter_detected',
  'face_obstructed',
  'insufficient_skin',
];

const GROUP: Record<V5Region, RegionGroup> = {
  forehead: 'forehead',
  nose: 'nose',
  cheekL: 'cheeks',
  cheekR: 'cheeks',
  chin: 'chin',
  underEyeL: 'underEyes',
  underEyeR: 'underEyes',
  jawL: 'jawline',
  jawR: 'jawline',
};

const HEATMAPS: HeatmapKey[] = ['redness', 'pigmentation', 'texture', 'shine'];

function yieldNow(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function analyzeImageV5(buffer: Buffer, options: AnalyzeOptionsV5): Promise<ScanSuccess> {
  return (await analyzeDetailedV5(buffer, options)).result;
}

export async function analyzeDetailedV5(buffer: Buffer, options: AnalyzeOptionsV5): Promise<DetailedAnalysisV5> {
  const locale = options.locale ?? 'en';
  const text = v5Text(locale);
  const timings: Record<string, number> = {};
  let t = Date.now();
  const lap = async (name: string) => {
    const now = Date.now();
    timings[name] = now - t;
    t = now;
    if (now > options.deadline) throw new ScanError('timeout');
    await yieldNow();
  };

  const photo = await decodePhoto(buffer, { maxInputPixels: options.maxInputPixels, maxSide: options.maxSide });
  await lap('decode');

  const detections = await detectFaces(photo);
  if (!detections.length) throw qualityFailure(['no_face']);
  const mesh = await faceMesh(photo, detections[0]);
  if (mesh.presence < 0.5) throw qualityFailure(['no_face'], { presence: mesh.presence });
  await lap('landmarks');

  const frame = await buildFrame(photo, mesh.points);
  const parsing = await parseFace(photo, roiFromMesh(mesh.points, 2.0));
  const anatomy = buildAnatomy(frame, parsing);
  await lap('anatomy');

  const optics = computeOptics(frame, anatomy);
  await lap('optics');

  const quality = assessQuality(photo, detections, frame, anatomy, optics);
  if (quality.issues.length) {
    const ordered = ISSUE_ORDER.filter((c) => quality.issues.includes(c));
    throw qualityFailure(ordered, quality.diagnostics);
  }
  await lap('quality');

  const ctx: MeasureContext = {
    frame,
    anatomy,
    optics,
    expression: quality.factors.expression,
    hairy: hairCoveredRegions(frame, anatomy, optics),
  };
  const front = detectSpots(ctx);
  let spots: Spot[] = front.spots;
  let measurements: Record<MetricKey, Measurement> = {
    pigmentation: measurePigmentation(ctx),
    redness: measureRedness(ctx),
    texture: frame.pxPerMm >= 2.2 ? measureTexture(ctx, spots) : { key: 'texture', raw: null, map: null, regionValues: {}, coverage: 1 },
    blemishes: measureBlemishes(ctx, spots, front.analysedPx),
    shine: measureShine(ctx),
    underEye: measureUnderEye(ctx),
  };
  await lap('measure');

  // v5.5: the side photos of a guided face scan (multiview.ts).
  let views: DetailedAnalysisV5['views'] = { used: [], dropped: [], diagnostics: {} };
  if (options.sides?.length) {
    const combined = await addSideViews({ ctx, spots, analysedPx: front.analysedPx, measurements }, options.sides, options);
    measurements = combined.measurements;
    spots = combined.spots;
    views = { used: combined.used, dropped: combined.dropped, diagnostics: combined.diagnostics };
    await lap('sides');
  }

  // Scores, confidence and explanations.
  const analysis = {} as Record<MetricKey, MetricResult>;
  for (const key of METRIC_KEYS) {
    const m = measurements[key];
    const conf = m.raw === null ? { confidence: 0, withheld: confidenceOf(key, quality.factors, m.coverage).withheld ?? 'coverage' } : confidenceOf(key, quality.factors, m.coverage);
    if (m.raw === null || conf.withheld) {
      analysis[key] = {
        score: null,
        band: null,
        confidence: conf.confidence,
        confidenceLabel: 'insufficient',
        explanation: text.withheld[conf.withheld ?? 'conditions'],
      };
      continue;
    }
    const score = scoreOf(key, m.raw);
    const band = bandOf(score);
    const regions = topRegions(m);
    const where = text.joinList([...new Set(regions.map((r) => GROUP[r]))].map((g) => text.regions[g])) || text.regions.cheeks;
    let extra = '';
    if (key === 'blemishes') extra = text.spotTones[m.detail?.spotTone ?? 'mixed'];
    if (key === 'underEye') extra = text.underEyeKind[m.detail?.underEyeKind ?? 'mixed'];
    let explanation = text.explain[key][band](where, extra);
    if (key === 'shine' && band !== 'minimal') explanation += text.shineCaveat;
    analysis[key] = {
      score,
      band,
      confidence: conf.confidence,
      confidenceLabel: confidenceLabelOf(conf.confidence),
      explanation,
      ...(band !== 'minimal' && regions.length ? { regions: regions as RegionKey[] } : {}),
    };
  }
  const overallConfidence = Math.round((METRIC_KEYS.reduce((s, k) => s + analysis[k].confidence, 0) / METRIC_KEYS.length) * 100) / 100;

  // Overlays.
  const heatmaps: Partial<Record<HeatmapKey, string>> = {};
  for (const key of HEATMAPS) {
    const m = measurements[key];
    if (!m.map || analysis[key].score === null) continue;
    // 1.0 on the map = the value that would score 75 if it covered the whole face.
    const full = CALIBRATION_V5[key].anchors[3];
    const scale = key === 'shine' ? 1 : key === 'texture' ? 1 / (full * 1.6) : 1 / (full * 4);
    const values = { w: m.map.w, h: m.map.h, d: Float32Array.from(m.map.d, (v) => v * scale) };
    heatmaps[key] = await renderHeatmap(frame, photo.width, photo.height, values, PALETTES[key]);
  }
  await lap('overlays');

  const config = extensionConfig();
  const acne = config.acneLesions ? acneReport(spots, ctx, analysis.blemishes, photo.width, photo.height, locale) : undefined;
  const skinAge = await estimateAge(photo, frame, config.skinAge, locale);
  await lap('age');

  const notes = photoNotes(quality.factors, ctx).map((c) => text.notes[c]);
  if (views.used.length) notes.unshift(views.used.length >= 2 ? text.views.three : text.views.two);
  if (views.dropped.length) notes.push(text.views.sideNotUsed);
  const photos = 1 + views.used.length;
  const landmarks: [number, number][] = [];
  for (let i = 0; i < mesh.points.length / 3; i++) {
    landmarks.push([Math.round((mesh.points[i * 3] / photo.width) * 10000) / 10000, Math.round((mesh.points[i * 3 + 1] / photo.height) * 10000) / 10000]);
  }

  const result: ScanSuccess = {
    success: true,
    scanId: randomUUID(),
    createdAt: new Date().toISOString(),
    analysis,
    overallConfidence,
    imageQuality: { acceptable: true, notes },
    regions: regionOutlines(frame, anatomy, photo.width, photo.height),
    engine: ENGINE_V5,
    methodologyVersion: METHODOLOGY_V5,
    ...(acne ? { acne } : {}),
    skinAge,
    heatmaps,
    analysisQuality: {
      imageQuality: 'acceptable',
      limitations: photos > 1 ? [text.views.limitationMulti, ...text.analysisLimitations.slice(1)] : text.analysisLimitations,
    },
    views: { photos },
    landmarks,
  };
  return {
    result,
    measurements: METRIC_KEYS.map((key) => ({ key, raw: measurements[key].raw })),
    quality: { diagnostics: quality.diagnostics, factors: quality.factors },
    face: { sourceIod: frame.sourceIod, pxPerMm: frame.pxPerMm },
    timings,
    views,
  };
}

/** Regions where the metric was most visible: up to three, each at least 60% of the strongest. */
function topRegions(m: Measurement): V5Region[] {
  const entries = (Object.entries(m.regionValues) as [V5Region, number][]).filter(([, v]) => Number.isFinite(v) && v > 0);
  if (!entries.length) return [];
  entries.sort((a, b) => b[1] - a[1]);
  const max = entries[0][1];
  return entries.filter(([, v]) => v >= 0.6 * max).slice(0, 3).map(([k]) => k);
}

function photoNotes(q: QualityFactors, ctx: MeasureContext): NoteCode[] {
  const notes: NoteCode[] = [];
  if (q.sideLight > 80) notes.push('side_light');
  if (ctx.hairy.size > 0 || Object.values(q.coverage).some((c) => c < 0.5)) notes.push('covered');
  if (q.pxPerMm < 3) notes.push('resolution');
  if (q.expression.smile > 0.5 || q.expression.eyeOpen < 0.15) notes.push('expression');
  if (q.cast > 0.25) notes.push('colour_light');
  if (q.blockiness > 1.3) notes.push('compressed');
  return notes;
}

// ---------------------------------------------------------------- spots report

const SEVERITY_BOUNDS = [5.5, 20.5, 50.5];
const SEVERITY_SIGMA = 0.45;
const SEVERITY_MAX_CONFIDENCE = 0.6;

function normalCdf(z: number): number {
  // Abramowitz & Stegun 7.1.26.
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * Experimental count grade: red-toned spots per half face placed on the
 * Hayashi count bands (≤5, 6–20, 21–50, >50; Hayashi et al., J Dermatol
 * 2008), with log-normal counting uncertainty. Not a diagnosis; confidence
 * never above "moderate".
 */
function countSeverity(redCount: number, blemishConfidence: number, scale: string): AcneSeverity {
  const half = Math.max(0.5, redCount / 2);
  const mu = Math.log(half);
  const cdf = SEVERITY_BOUNDS.map((b) => normalCdf((Math.log(b) - mu) / SEVERITY_SIGMA));
  const p = [cdf[0], cdf[1] - cdf[0], cdf[2] - cdf[1], 1 - cdf[2]];
  let best = 0;
  for (let i = 1; i < 4; i++) if (p[i] > p[best]) best = i;
  const probabilities = Object.fromEntries(p.map((v, i) => [`level${i}`, Math.round(v * 1000) / 1000]));
  const confidence = Math.round(Math.min(SEVERITY_MAX_CONFIDENCE, blemishConfidence * p[best]) * 100) / 100;
  const label = `level${best}`;
  return {
    status: 'ok',
    label,
    scale,
    probabilities,
    confidence,
    confidenceLabel: confidenceLabelOf(confidence),
    method: 'count_grader',
    components: {
      countGrader: { status: 'ok', label, probabilities, inflammatoryLookingSpots: redCount },
      imageClassifier: { status: 'disabled', label: null, probabilities: null },
    },
    modelsAgree: null,
  };
}

function acneReport(spots: Spot[], ctx: MeasureContext, blemishes: MetricResult, photoW: number, photoH: number, locale: Locale): AcneReport {
  const text = v5Text(locale).spots;
  const regionalSummary: Partial<Record<RegionKey, RegionCount>> = {};
  for (const k of ['forehead', 'nose', 'cheekL', 'cheekR', 'chin', 'jawL', 'jawR'] as V5Region[]) {
    const visible = !ctx.hairy.has(k) && ctx.anatomy.regions[k].shapeArea > 0;
    regionalSummary[k] = { count: visible ? spots.filter((s) => s.region === k).length : 0, visible };
  }
  const red = spots.filter((s) => s.tone === 'red').length;
  const dark = spots.length - red;
  const withheld = blemishes.score === null;
  const severity: AcneSeverity = withheld
    ? { status: 'insufficient_quality', label: null, scale: text.severityScale, probabilities: null }
    : countSeverity(red, blemishes.confidence, text.severityScale);
  const tone = spots.length === 0 ? '' : red >= 0.7 * spots.length ? v5Text(locale).spotTones.red : dark >= 0.7 * spots.length ? v5Text(locale).spotTones.dark : '';
  const byRegion = new Map<RegionGroup, number>();
  for (const s of spots) if (s.region) byRegion.set(GROUP[s.region], (byRegion.get(GROUP[s.region]) ?? 0) + 1);
  const topGroup = [...byRegion.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    status: withheld ? 'insufficient_quality' : 'ok',
    method: 'heuristic_spot_detection',
    lesionCandidateCount: withheld ? null : spots.length,
    redToneCount: withheld ? null : red,
    darkToneCount: withheld ? null : dark,
    lesions: withheld
      ? []
      : spots.map((s) => {
          const [x, y] = toPhotoNorm(ctx.frame, photoW, photoH, s.x, s.y);
          return { x, y, r: lengthToPhotoWidth(ctx.frame, photoW, s.r), tone: s.tone, region: s.region };
        }),
    regionalSummary,
    severity,
    explanation: withheld
      ? blemishes.explanation
      : spots.length === 0
        ? text.none
        : text.summary(spots.length, tone, topGroup ? v5Text(locale).regions[topGroup] : null),
    limitations: text.limitations,
  };
}
