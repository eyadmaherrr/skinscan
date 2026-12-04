import type { Locale } from '../i18n';
import { AGE_RANGES, type AgeRange, type SkinAgeReport } from '../skin-analysis/types';
import type { Rgb8 } from './decode';
import { cropTensor } from './face-models';
import type { FaceFrame } from './frame';
import { infer, modelInstalled } from './models';
import { applyAffine } from './raster';
import { v5Text } from './text';

/**
 * Apparent age with the open FairFace age classifier (ViT-B/16, Apache-2.0,
 * trained on the demographically balanced FairFace dataset, CC BY 4.0).
 * The face chip imitates FairFace's own crops: the whole face with a
 * generous margin, eyes level, 224×224, values in [−1, 1].
 */

const INPUT = 224;
/** Below this many pixels between the eyes the chip is too coarse for the model. */
const MIN_SOURCE_IOD = 45;
/** One range is reported alone only when the model gives it at least this probability. */
const SINGLE_RANGE = 0.6;

const BOUNDS: Record<AgeRange, [number, number | null]> = {
  '0-2': [0, 2],
  '3-9': [3, 9],
  '10-19': [10, 19],
  '20-29': [20, 29],
  '30-39': [30, 39],
  '40-49': [40, 49],
  '50-59': [50, 59],
  '60-69': [60, 69],
  '70+': [70, null],
};

function softmax(v: ArrayLike<number>): number[] {
  const m = Math.max(...Array.from(v));
  const e = Array.from(v, (x) => Math.exp(x - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

function empty(status: SkinAgeReport['status'], explanation: string, limitations: string[] = []): SkinAgeReport {
  return { status, minYears: null, maxYears: null, probability: null, probabilities: null, explanation, limitations };
}

export async function estimateAge(photo: Rgb8, frame: FaceFrame, enabled: boolean, locale: Locale): Promise<SkinAgeReport> {
  const text = v5Text(locale).age;
  if (!enabled) return empty('disabled', text.disabled);
  if (!(await modelInstalled('skinAge'))) return empty('not_configured', text.notConfigured);
  if (frame.sourceIod < MIN_SOURCE_IOD) return empty('insufficient_quality', text.tooSmall, text.limitations);
  try {
    // Chip centre: 0.55 IOD below the eye midpoint; side 3.9 IOD (in photo pixels).
    const ox = frame.w / 2;
    const oy = frame.pts[468 * 2 + 1] / 2 + frame.pts[473 * 2 + 1] / 2 + 0.55 * frame.iod;
    const [cx, cy] = applyAffine(frame.toPhoto, ox, oy);
    const tensorNhwc = cropTensor(photo, { cx, cy, size: 3.9 * frame.sourceIod, angle: frame.roll }, INPUT, -1, 1);
    const plane = INPUT * INPUT;
    const nchw = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      nchw[i] = tensorNhwc[i * 3];
      nchw[plane + i] = tensorNhwc[i * 3 + 1];
      nchw[2 * plane + i] = tensorNhwc[i * 3 + 2];
    }
    const out = await infer('skinAge', nchw, [1, 3, INPUT, INPUT]);
    const p = softmax(Object.values(out)[0].data as Float32Array);
    let best = 0;
    for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
    let lo = best;
    let hi = best;
    let prob = p[best];
    if (prob < SINGLE_RANGE) {
      const below = best > 0 ? p[best - 1] : -1;
      const above = best < p.length - 1 ? p[best + 1] : -1;
      if (above >= below) hi++;
      else lo--;
      prob += Math.max(below, above);
    }
    const minYears = BOUNDS[AGE_RANGES[lo]][0];
    const maxYears = BOUNDS[AGE_RANGES[hi]][1];
    const probabilities = Object.fromEntries(AGE_RANGES.map((r, i) => [r, Math.round(p[i] * 1000) / 1000])) as Record<AgeRange, number>;
    return {
      status: 'ok',
      minYears,
      maxYears,
      probability: Math.round(prob * 100) / 100,
      probabilities,
      explanation: text.summary(minYears, maxYears, Math.round(prob * 100)),
      limitations: text.limitations,
    };
  } catch {
    return empty('failed', text.failed);
  }
}
