import { boxMean, grayOpen, localSd, percentile, selectKth, type Gray } from './raster';
import type { QualityCheck, QualityReport } from './types';

/**
 * Image quality gate, run before any analysis. Thresholds were set on
 * synthetic trichoscopy-like images (tests/hair-ai.test.ts: a sharp image
 * passes, the same image blurred with sigma 3 fails) and are deliberately
 * conservative: borderline images warn rather than fail. They must be
 * re-checked on the clinic's own device images (docs/HAIR_AI.md).
 */

/** Mean of the top 0.5% gradient magnitudes (0–255 units per pixel). */
export const SHARP_PASS = 30;
export const SHARP_WARN = 18;
/**
 * Hair-edge focus (shafts.edgeSharpness), used when ≥ 20 clear edge profiles
 * exist. Set on the 2026-12-12 microscope frames by eye: < 0.27 plainly
 * blurred, 0.27–0.38 soft, ≥ 0.38 sharp enough (scalp and the hairs on it in
 * focus; hairs lifted off it may be soft — the scope's depth of field).
 */
export const EDGE_PASS = 0.38;
export const EDGE_WARN = 0.27;

export interface FieldInfo {
  /** 1 = inside the optical field (dermoscopes often show a black circular border). */
  mask: Uint8Array;
  fraction: number;
}

/** Pixels brighter than a floor and connected to the image's bright body. */
export function opticalField(l: Gray): FieldInfo {
  const { width: w, height: h, data } = l;
  const smooth = boxMean(l, 3);
  const mask = new Uint8Array(w * h);
  let inside = 0;
  for (let i = 0; i < data.length; i++) {
    if (smooth.data[i] > 18) {
      mask[i] = 1;
      inside++;
    }
  }
  return { mask, fraction: inside / (w * h) };
}

/**
 * Share of the field that is visible scalp: smooth (low local texture) and
 * not dark. Shafts, hair lying flat and shadows are textured or dark; skin
 * between hairs is smooth. Tuned on 360 frames from a ring-LED USB
 * microscope (Bysameyee SB-19, 2026-12-12): sharp frames with scalp showing
 * 0.20–0.46, sharp frames of hair lying flat 0.00–0.07.
 */
export function scalpShare(l: Gray, field: Uint8Array): number {
  const like = scalpLikeMask(l, field);
  let inField = 0;
  let scalp = 0;
  for (let i = 0; i < l.data.length; i++) {
    if (!field[i]) continue;
    inField++;
    scalp += like[i];
  }
  return inField ? scalp / inField : 0;
}

/** Local texture per image, shared by the callers below (the engine asks three times). */
const sdCache = new WeakMap<Gray, Float32Array>();

/**
 * Pixels that look like bare scalp: smooth (local SD below maxSd) and, when
 * darkPercentile > 0, not among the darkest pixels of the field.
 */
export function scalpLikeMask(l: Gray, field: Uint8Array, maxSd = 7, darkPercentile = 30): Uint8Array {
  let sd = sdCache.get(l);
  if (!sd) {
    sd = localSd(l, Math.max(2, Math.min(l.width, l.height) / 160));
    sdCache.set(l, sd);
  }
  const vals: number[] = [];
  for (let i = 0; i < l.data.length; i += 3) if (field[i]) vals.push(l.data[i]);
  const darkFloor = darkPercentile > 0 ? percentile(vals, darkPercentile) : -Infinity;
  const out = new Uint8Array(l.data.length);
  for (let i = 0; i < out.length; i++) if (field[i] && sd[i] < maxSd && l.data[i] > darkFloor) out[i] = 1;
  return out;
}

export function assessQuality(
  l: Gray,
  field: FieldInfo,
  measured: { hairCoverage: number; processedMinSide: number; medianShaftWidthPx?: number | null; edgeSharpness?: number | null },
): QualityReport {
  const { width: w, height: h, data } = l;
  const checks: QualityCheck[] = [];

  // Resolution of the stored image (not the analysis copy).
  // What matters is how many pixels a hair spans, not the pixel count: a
  // 640 × 480 microscope at high magnification shows hairs 8–14 px wide.
  const side = measured.processedMinSide;
  const shaftPx = measured.medianShaftWidthPx ?? 0;
  const resolutionStatus = side >= 640 || shaftPx >= 4 ? 'pass' : side >= 400 || shaftPx >= 2.5 ? 'warn' : 'fail';
  checks.push({
    key: 'resolution',
    status: resolutionStatus,
    value: side,
    message:
      resolutionStatus === 'pass'
        ? { en: 'Resolution is sufficient.', ar: 'الدقة كافية.' }
        : resolutionStatus === 'warn'
          ? { en: 'Low resolution: fine hairs may be missed.', ar: 'دقة منخفضة: قد لا تظهر الشعيرات الرفيعة.' }
          : { en: 'Resolution too low for follicle analysis. Capture at a higher resolution.', ar: 'الدقة منخفضة جدًا لتحليل البصيلات. التقط الصورة بدقة أعلى.' },
  });

  // Field: how much of the frame is the lit scalp (not the black border of a dermoscope or a dark gap).
  checks.push({
    key: 'field',
    status: field.fraction >= 0.5 ? 'pass' : field.fraction >= 0.3 ? 'warn' : 'fail',
    value: round(field.fraction),
    message:
      field.fraction >= 0.5
        ? { en: 'The scalp fills the frame.', ar: 'فروة الرأس تملأ الإطار.' }
        : { en: 'Most of the frame is dark or outside the lens field. Hold the device flat against the scalp.', ar: 'معظم الصورة مظلم أو خارج مجال العدسة. ثبّت الجهاز مستويًا على فروة الرأس.' },
  });

  // Exposure and glare, inside the field.
  // Glare is counted after a grey opening: the thin reflection running along
  // shiny shafts is not glare; a broad clipped patch is.
  const opened = grayOpen(l, Math.max(1, Math.round((2 * Math.min(w, h)) / 480)));
  let sum = 0;
  let n = 0;
  let clipped = 0;
  for (let i = 0; i < data.length; i++) {
    if (!field.mask[i]) continue;
    const v = data[i];
    sum += v;
    n++;
    if (opened.data[i] >= 250) clipped++;
  }
  const mean = n ? sum / n : 0;
  const clippedShare = n ? clipped / n : 1;
  const exposureStatus = mean < 45 || mean > 225 ? 'fail' : mean < 70 || mean > 205 ? 'warn' : 'pass';
  checks.push({
    key: 'exposure',
    status: exposureStatus,
    value: round(mean),
    message:
      exposureStatus === 'pass'
        ? { en: 'Lighting is even and adequate.', ar: 'الإضاءة كافية ومتوازنة.' }
        : mean < 128
          ? { en: 'Image is too dark. Turn the device light up or move closer.', ar: 'الصورة مظلمة جدًا. زد إضاءة الجهاز أو اقترب.' }
          : { en: 'Image is overexposed. Lower the light.', ar: 'الصورة ساطعة جدًا. خفّض الإضاءة.' },
  });
  const glareStatus = clippedShare > 0.15 ? 'fail' : clippedShare > 0.07 ? 'warn' : 'pass';
  checks.push({
    key: 'glare',
    status: glareStatus,
    value: round(clippedShare),
    message:
      glareStatus === 'pass'
        ? { en: 'No significant glare.', ar: 'لا يوجد وهج ملحوظ.' }
        : { en: 'Glare or reflections hide part of the scalp. Use polarised light or a contact fluid, and avoid overhead light.', ar: 'الوهج أو الانعكاسات تخفي جزءًا من فروة الرأس. استخدم ضوءًا مستقطبًا أو سائل تلامس وتجنب الضوء العلوي.' },
  });

  // Sharpness, preferably on the hairs' own edges (steepness for their
  // contrast): the light's glints stay steep in a blurred frame and fooled the
  // picture-wide measure — 8 plainly blurred microscope frames passed it.
  // Without enough clear hair edges: strongest local contrast. Hairs give
  // steep edges in a focused trichoscopy image; defocus flattens them. Mean of
  // the top 0.5% gradient magnitudes inside the field (0.5%, so a frame with
  // few hairs is not mistaken for a blurred one).
  const edge = measured.edgeSharpness ?? null;
  const sharp = edge ?? topGradientMean(data, field.mask, w, h);
  const sharpStatus =
    edge !== null
      ? edge >= EDGE_PASS
        ? 'pass'
        : edge >= EDGE_WARN
          ? 'warn'
          : 'fail'
      : sharp >= SHARP_PASS
        ? 'pass'
        : sharp >= SHARP_WARN
          ? 'warn'
          : 'fail';
  checks.push({
    key: 'sharpness',
    status: sharpStatus,
    value: round(sharp),
    message:
      sharpStatus === 'pass'
        ? { en: 'Image is in focus.', ar: 'الصورة واضحة.' }
        : sharpStatus === 'warn'
          ? { en: 'Image is slightly soft: thin hairs and openings may be missed.', ar: 'الصورة غير حادة قليلًا: قد لا تظهر الشعيرات والفتحات الرفيعة.' }
          : { en: 'Image is blurred. Hold the device still and refocus before capturing.', ar: 'الصورة ضبابية. ثبّت الجهاز وأعد ضبط التركيز قبل الالتقاط.' },
  });

  // Scalp visibility: smooth skin between hairs. Hair lying flat over the
  // scalp (not parted) is textured everywhere, even where few pixels are dark.
  const visible = scalpShare(l, field.mask);
  const scalpStatus = visible >= 0.15 ? 'pass' : visible >= 0.06 ? 'warn' : 'fail';
  checks.push({
    key: 'scalp_visibility',
    status: scalpStatus,
    value: round(visible),
    message:
      scalpStatus === 'pass'
        ? { en: 'Scalp surface is visible.', ar: 'سطح فروة الرأس ظاهر.' }
        : scalpStatus === 'warn'
          ? { en: 'Little scalp is visible between the hairs. Part the hair for a clearer view.', ar: 'تظهر فروة رأس قليلة بين الشعر. افرق الشعر لرؤية أوضح.' }
          : { en: 'Hair lying flat covers the scalp. Part the hair so the scalp shows, then capture.', ar: 'الشعر المسطح يغطي فروة الرأس. افرق الشعر لتظهر فروة الرأس ثم التقط الصورة.' },
  });

  // Obstruction: areas far flatter than the rest of this image (a finger, the
  // lens cap, a smear). Relative to the image's own texture, so an evenly
  // blurred image is reported as blurred, not obstructed.
  const block = Math.max(16, Math.round(Math.min(w, h) / 24));
  const blockSd: number[] = [];
  for (let by = 0; by + block <= h; by += block) {
    for (let bx = 0; bx + block <= w; bx += block) {
      let s = 0;
      let s2 = 0;
      let cnt = 0;
      for (let y = by; y < by + block; y += 2) {
        for (let x = bx; x < bx + block; x += 2) {
          const i = y * w + x;
          if (!field.mask[i]) continue;
          s += data[i];
          s2 += data[i] * data[i];
          cnt++;
        }
      }
      if (cnt < 8) continue;
      blockSd.push(Math.sqrt(Math.max(0, s2 / cnt - (s / cnt) ** 2)));
    }
  }
  const typicalSd = [...blockSd].sort((a, b) => a - b)[Math.floor(blockSd.length * 0.75)] ?? 0;
  const flat = blockSd.filter((sd) => sd < Math.max(0.4, typicalSd * 0.2)).length;
  const flatShare = blockSd.length ? flat / blockSd.length : 1;
  // A blurred image is flat everywhere; that is reported as blur (above), so
  // flatness can only warn when the sharpness check has already failed.
  const flatStatus = flatShare > 0.45 ? 'fail' : flatShare > 0.25 ? 'warn' : 'pass';
  const obstructionStatus = sharpStatus === 'fail' && flatStatus === 'fail' ? 'warn' : flatStatus;
  checks.push({
    key: 'obstruction',
    status: obstructionStatus,
    value: round(flatShare),
    message:
      obstructionStatus === 'pass'
        ? { en: 'Nothing is blocking the view.', ar: 'لا يوجد ما يحجب الرؤية.' }
        : { en: 'Part of the image is featureless (obstruction, smeared lens or out of focus area). Clean the lens and recapture.', ar: 'جزء من الصورة بلا تفاصيل (عائق أو عدسة متسخة أو منطقة غير واضحة). نظّف العدسة وأعد الالتقاط.' },
  });

  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  const score = Math.max(0, Math.min(1, 1 - 0.12 * warns - 0.35 * fails));
  return { ok: fails === 0, score: round(score), checks };
}

/**
 * Mean of the top 0.5% gradient magnitudes inside the field (NaN with no
 * pixels). Only needed when the hairs' own edges could not be measured. The
 * top values are picked by selection, not by sorting every pixel, then added
 * largest first, as the old full sort did, so the number is the same.
 */
export function topGradientMean(data: Float32Array, mask: Uint8Array, w: number, h: number): number {
  const grads = new Float64Array(Math.max(0, (w - 2) * (h - 2)));
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const gx = data[i + 1] - data[i - 1];
      const gy = data[i + w] - data[i - w];
      grads[n++] = Math.sqrt(gx * gx + gy * gy) / 2;
    }
  }
  if (!n) return NaN;
  const all = grads.subarray(0, n);
  const k = Math.max(1, Math.floor(n * 0.005));
  const cut = selectKth(all.slice(), n - k); // the k-th largest
  const top: number[] = [];
  for (let i = 0; i < n; i++) if (all[i] > cut) top.push(all[i]);
  while (top.length < k) top.push(cut);
  top.sort((a, b) => b - a);
  let sum = 0;
  for (const v of top) sum += v;
  return sum / k;
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
