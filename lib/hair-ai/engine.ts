import { detectOpenings, emptyOpenings, groupUnits, rejectHairBlobs, rejectSpotsInHair, scalpAround } from './follicles';
import { assessQuality, scalpLikeMask, opticalField } from './quality';
import { dilate, luma, median } from './raster';
import { analyseScalp, localSkin, rejectSkinBetweenScale } from './scalp';
import { distanceToPolyline, edgeSharpness, segmentShafts, traceShafts, type Hair } from './shafts';
import {
  WITHHOLD_BELOW,
  type Bilingual,
  type Detection,
  type Finding,
  type FindingKind,
  type HairAnalysisEngine,
  type HairAnalysisResult,
  type StandardImage,
} from './types';

/**
 * Dr Maher Hair Vision 1.3 (1.0 was the first; 1.1 is tuned on real USB
 * microscope frames; 1.2 reads grey hairs as one hair, judges focus on the
 * hairs' own edges and counts exit points only on bare scalp; 1.3 finds scale
 * by colour on moderately lit skin, as Dino-Lite frames show it, and does not
 * take the skin between flakes for empty openings;
 * docs/HAIR_AI.md). Deterministic image
 * analysis, no trained model (no commercially usable, validated trichoscopy
 * model was found; docs/HAIR_AI.md). Replaceable: anything implementing
 * HairAnalysisEngine can take its place (lib/hair-ai/index.ts).
 */

export const ENGINE_ID = 'drmaher-hair-cv';
export const ENGINE_VERSION = '1.3.0';
const ANALYSIS_SIDE = 1600;
/** Pixels a 30 µm hair must span for thin and thick to be told by micrometres. */
const MIN_THIN_PX = 4;

export const hairCvEngine: HairAnalysisEngine = {
  id: ENGINE_ID,
  version: ENGINE_VERSION,
  async analyze(input, options) {
    return analyse(input, options?.deadlineMs ?? 30_000, options?.force ?? false);
  },
};

function analyse(input: StandardImage, deadlineMs: number, force: boolean): HairAnalysisResult {
  const started = Date.now();
  const checkTime = () => {
    if (Date.now() - started > deadlineMs) throw new Error('Hair analysis took too long.');
  };

  // Work at ≤ 1600 px; report coordinates in the input image's pixels.
  const { rgb, width, height, factor } = downscale(input, ANALYSIS_SIDE);
  const toInput = (v: number) => Math.round((v / factor) * 10) / 10;
  const mmPerPxInput = input.fieldOfViewMm ? input.fieldOfViewMm / input.width : null;
  const mmPerPx = mmPerPxInput ? mmPerPxInput / factor : null; // per analysis pixel

  const l = luma(rgb, width, height);
  const field = opticalField(l);
  // Hairs first (to tell openings from hair tips), then openings, then the
  // hairs again with the openings as exit points.
  const seg = segmentShafts(l, field.mask);
  checkTime();
  const firstPass = traceShafts(l, seg);
  const firstWidths = firstPass.hairs.map((hh) => hh.width).filter((v): v is number => v !== null);
  const widthHint = firstWidths.length >= 3 ? median(firstWidths) : null;
  const smoothSkin = scalpLikeMask(l, field.mask, 10, 0);
  const skin = localSkin(rgb, width, height, field.mask, seg.mask);
  const openings = rejectSkinBetweenScale(rejectSpotsInHair(
    rejectHairBlobs(detectOpenings(l, rgb, field.mask, widthHint), firstPass.hairs, (p, hair) =>
      distanceToPolyline(p, hair.points),
    ),
    seg.mask,
    width,
    height,
    smoothSkin,
  ), skin);
  checkTime();
  const darkOpenings = openings.filter((o) => o.type === 'dark');
  const traced = darkOpenings.length ? traceShafts(l, seg, darkOpenings) : firstPass;
  const shafts = { mask: seg.mask, coverage: seg.coverage, ...traced };
  checkTime();
  const tracedWidths = shafts.hairs.map((hh) => hh.width).filter((v): v is number => v !== null);
  const quality = assessQuality(l, field, {
    hairCoverage: shafts.coverage,
    processedMinSide: Math.min(input.width, input.height),
    // In the stored image's pixels (the analysis copy may be smaller).
    medianShaftWidthPx: tracedWidths.length >= 3 ? median(tracedWidths) / factor : null,
    edgeSharpness: edgeSharpness(seg.toned, shafts.hairs),
  });

  const scaleInfo = {
    mmPerPx: mmPerPxInput,
    basis: mmPerPxInput
      ? {
          en: `Based on the stated field of view (${input.fieldOfViewMm} mm across the image).`,
          ar: `بناءً على مجال الرؤية المُدخل (${input.fieldOfViewMm} مم عبر عرض الصورة).`,
        }
      : {
          en: 'No physical scale: sizes are in pixels and densities are per image, for comparison with images taken the same way.',
          ar: 'لا يوجد مقياس فعلي: الأحجام بالبكسل والكثافة لكل صورة، للمقارنة مع صور مُلتقطة بنفس الطريقة.',
        },
  };

  const base = {
    engine: ENGINE_ID,
    version: ENGINE_VERSION,
    quality,
    imageWidth: input.width,
    imageHeight: input.height,
    scale: scaleInfo,
    limitations: !quality.ok && force ? [FORCED, ...LIMITATIONS] : LIMITATIONS,
    forced: !quality.ok && force,
  };

  if (!quality.ok && !force) {
    return { ...base, refused: true, detections: [], findings: [], durationMs: Date.now() - started };
  }
  return { ...base, ...describe() };

  function describe() {
    const q = quality.score;
    const detections: Detection[] = [];
    const findings: Finding[] = [];
    const hairs = shafts.hairs;
    const widths = hairs.map((hh) => hh.width).filter((v): v is number => v !== null);
    const medianWidth = widths.length ? median(widths) : 4;

    // --- Shafts and thickness categories ---------------------------------
    // Thin is ≤ 30 µm. Where that is only 2–3 pixels, blur makes every hair wider
    // than it and "0% thin" would be reported whatever the scalp shows, so hairs are
    // then compared with each other, as without a scale.
    const classMm = mmPerPx && 0.03 / mmPerPx >= MIN_THIN_PX ? mmPerPx : null;
    const category = categoriser(widths, classMm);
    for (const hair of hairs) {
      const cat = hair.width !== null ? category(hair.width) : null;
      detections.push({
        ref: `s${hair.id}`,
        kind: 'shaft',
        geometry: { type: 'polyline', points: hair.points.map((p) => ({ x: toInput(p.x), y: toInput(p.y) })) },
        attrs: {
          widthPx: hair.width !== null ? round(hair.width / factor) : null,
          widthUm: hair.width !== null && mmPerPx ? Math.round(hair.width * mmPerPx * 1000) : null,
          category: cat,
          lengthPx: round(hair.length / factor),
        },
        confidence: round(hair.confidence * q),
      });
    }

    // --- Openings and units ----------------------------------------------
    // Ends within a hair's width of the picture or field edge were cut by it.
    const edgeBand = Math.max(3, Math.round(medianWidth));
    const outside = new Uint8Array(width * height);
    for (let i = 0; i < outside.length; i++) outside[i] = field.mask[i] ? 0 : 1;
    const nearOutside = dilate(outside, width, height, edgeBand);
    const isCut = (p: { x: number; y: number }) => {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      if (x < edgeBand || y < edgeBand || x >= width - edgeBand || y >= height - edgeBand) return true;
      return nearOutside[y * width + x] === 1;
    };
    // Hairs grow out of skin: a fan or a meeting of ends on hair lying flat is a crossing.
    const around = scalpAround(shafts.mask, smoothSkin, width, height);
    const units = groupUnits(hairs, shafts.fans, openings, medianWidth, isCut, (x, y, r) => around(x, y, r, 2 * r));
    const empty = emptyOpenings(openings, hairs, units, medianWidth);
    const emptySet = new Set(empty);
    openings.forEach((o, i) => {
      detections.push({
        ref: `o${i}`,
        kind: 'follicle',
        geometry: { type: 'point', x: toInput(o.x), y: toInput(o.y), r: toInput(o.r) },
        attrs: { type: o.type, withHair: !emptySet.has(o) },
        confidence: round(o.confidence * q),
      });
    });
    units.forEach((u, i) => {
      detections.push({
        ref: `u${i}`,
        kind: 'unit',
        geometry: { type: 'point', x: toInput(u.x), y: toInput(u.y), r: toInput(u.r) },
        attrs: { hairs: u.hairIds.length, basis: u.basis, hairRefs: u.hairIds.map((id) => `s${id}`).join(',') },
        confidence: round(u.confidence * q),
      });
    });

    // --- Coverage map ------------------------------------------------------
    const grid = coverageGrid(shafts.mask, field.mask, width, height, 4);
    const cellMedian = median(grid.filter((c) => c.field > 0.6).map((c) => c.coverage));
    const lowCells = grid.filter((c) => c.field > 0.6 && cellMedian > 0.02 && c.coverage < cellMedian * 0.5);
    lowCells.forEach((c, i) => {
      detections.push({
        ref: `c${i}`,
        kind: 'finding',
        geometry: { type: 'rect', x: toInput(c.x), y: toInput(c.y), w: toInput(c.w), h: toInput(c.h) },
        attrs: { finding: 'reduced_coverage', coverage: round(c.coverage), imageMedian: round(cellMedian) },
        confidence: round(0.45 * q),
      });
    });

    // --- Scalp surface -------------------------------------------------------
    const scalp = analyseScalp(
      rgb,
      width,
      height,
      field.mask,
      shafts.mask,
      openings,
      tracedWidths.length >= 3 ? median(tracedWidths) : null,
      scalpLikeMask(l, field.mask),
      skin,
    );
    // A washed-out scalp gives no scale result, so draw none of its patches.
    if (scalp.overexposed) scalp.scale = { share: 0, patches: [] };
    scalp.scale.patches.forEach((p, i) => {
      detections.push({
        ref: `f${i}`,
        kind: 'finding',
        geometry: { type: 'rect', x: toInput(p.x), y: toInput(p.y), w: toInput(p.w), h: toInput(p.h) },
        attrs: { finding: p.yellow ? 'yellowish_scale' : 'white_scale' },
        confidence: round(0.4 * q),
      });
    });

    // --- Findings -----------------------------------------------------------
    const fieldAreaMm2 = mmPerPx ? field.fraction * width * height * mmPerPx * mmPerPx : null;
    const add = (
      key: string,
      name: Bilingual,
      kind: FindingKind,
      value: number | string | null,
      unit: string | null,
      display: Bilingual,
      confidence: number,
      limitations: Bilingual,
      evidence: string[] = [],
      /** Why the value is not reported, when the reason is known (value null). */
      withheldReason: Bilingual | null = null,
    ) => {
      const c = round(Math.min(0.9, confidence * q));
      const withheld = c < WITHHOLD_BELOW || value === null;
      findings.push({
        key,
        name,
        kind,
        value: withheld
          ? {
              value: null,
              unit,
              display:
                value === null && withheldReason
                  ? withheldReason
                  : {
                      en: 'Not reported: the image does not support a reliable value.',
                      ar: 'غير مُبلّغ: الصورة لا تسمح بقيمة موثوقة.',
                    },
            }
          : { value, unit, display },
        confidence: c,
        limitations,
        evidence,
      });
    };

    const shaftRefs = hairs.map((hh) => `s${hh.id}`);
    add(
      'visible_hair_count',
      { en: 'Visible hair shafts in this image', ar: 'الشعيرات الظاهرة في هذه الصورة' },
      'estimate',
      hairs.length,
      'hairs',
      { en: `${hairs.length} shafts`, ar: `${hairs.length} شعرة` },
      hairs.length ? 0.6 : 0.3,
      {
        en: 'Overlapping hairs, light or grey hairs and hairs entering and leaving the frame can be miscounted.',
        ar: 'قد يختل العد مع الشعر المتداخل أو الفاتح أو الرمادي أو الذي يخرج ويعود إلى الإطار.',
      },
      shaftRefs,
    );

    if (fieldAreaMm2 && fieldAreaMm2 > 1) {
      const perCm2 = Math.round((hairs.length / fieldAreaMm2) * 100);
      add(
        'hair_density_cm2',
        { en: 'Estimated hair density', ar: 'كثافة الشعر التقديرية' },
        'estimate',
        perCm2,
        'hairs/cm²',
        { en: `≈ ${perCm2} hairs/cm² (from the stated field of view)`, ar: `≈ ${perCm2} شعرة/سم² (من مجال الرؤية المُدخل)` },
        0.5,
        {
          en: 'Only as accurate as the field of view entered for the device; counts visible shafts, not follicles under the skin.',
          ar: 'دقتها بقدر دقة مجال الرؤية المُدخل للجهاز؛ تعد الشعيرات الظاهرة وليس البصيلات تحت الجلد.',
        },
        shaftRefs,
      );
    }

    const coveragePct = round(shafts.coverage * 100);
    add(
      'hair_coverage',
      { en: 'Scalp area covered by hair', ar: 'مساحة فروة الرأس المغطاة بالشعر' },
      'observation',
      coveragePct,
      '%',
      { en: `${Math.round(coveragePct)}% of the visible field`, ar: `${Math.round(coveragePct)}٪ من المجال الظاهر` },
      0.6,
      {
        en: 'Depends on how the hair was parted and combed; compare only images captured the same way.',
        ar: 'تعتمد على طريقة فرق الشعر وتمشيطه؛ قارن فقط بين صور مُلتقطة بنفس الطريقة.',
      },
    );

    if (lowCells.length) {
      add(
        'reduced_coverage_areas',
        { en: 'Areas with less visible hair', ar: 'مناطق بشعر ظاهر أقل' },
        'observation',
        lowCells.length,
        'areas',
        {
          en: `${lowCells.length} of 16 image areas have under half the typical coverage of this image`,
          ar: `${lowCells.length} من ١٦ منطقة في الصورة بها أقل من نصف التغطية المعتادة لهذه الصورة`,
        },
        0.45,
        {
          en: 'Relative to the rest of this image only; a part line or comb gap also shows as less coverage.',
          ar: 'نسبةً إلى باقي هذه الصورة فقط؛ خط الفرق أو فراغ التمشيط يظهر أيضًا كتغطية أقل.',
        },
        lowCells.map((_, i) => `c${i}`),
      );
    }

    if (widths.length >= 3) {
      const medPx = median(widths) / factor;
      const um = mmPerPx ? Math.round(median(widths) * mmPerPx * 1000) : null;
      add(
        'shaft_thickness',
        { en: 'Typical shaft thickness', ar: 'سُمك الشعرة المعتاد' },
        'estimate',
        um ?? round(medPx),
        um ? 'µm' : 'px',
        um
          ? { en: `≈ ${um} µm (median of ${widths.length} shafts)`, ar: `≈ ${um} ميكرومتر (وسيط ${widths.length} شعرة)` }
          : { en: `≈ ${round(medPx)} px wide (median of ${widths.length} shafts)`, ar: `≈ ${round(medPx)} بكسل (وسيط ${widths.length} شعرة)` },
        um ? 0.45 : 0.55,
        {
          en: 'Width at half contrast across each shaft; blur and magnification change it. Micrometres only with a stated field of view.',
          ar: 'العرض عند نصف التباين عبر كل شعرة؛ يتأثر بالضبابية والتكبير. بالميكرومتر فقط عند إدخال مجال الرؤية.',
        },
        shaftRefs,
      );
      const mean = widths.reduce((a, b) => a + b, 0) / widths.length;
      const sd = Math.sqrt(widths.reduce((a, b) => a + (b - mean) ** 2, 0) / widths.length);
      const cv = Math.round((sd / mean) * 100);
      add(
        'shaft_thickness_variation',
        { en: 'Variation in shaft thickness', ar: 'تفاوت سُمك الشعر' },
        'estimate',
        cv,
        '%',
        { en: `${cv}% (coefficient of variation)`, ar: `${cv}٪ (معامل الاختلاف)` },
        widths.length >= 8 ? 0.55 : 0.4,
        {
          en: 'High variation can accompany miniaturisation, but this is an image measurement, not a diagnosis.',
          ar: 'قد يصاحب التفاوت الكبير تصغّر الشعر، لكن هذا قياس من الصورة وليس تشخيصًا.',
        },
      );
    }

    if (widths.length >= 5) {
      const cats = widths.map(category);
      const thin = cats.filter((c) => c === 'thin').length;
      const thick = cats.filter((c) => c === 'thick').length;
      const thinPct = Math.round((thin / widths.length) * 100);
      add(
        'thin_shaft_share',
        { en: 'Thin (fine) shafts', ar: 'الشعيرات الرفيعة' },
        'estimate',
        thinPct,
        '%',
        {
          en: `${thinPct}% thin, ${Math.round((thick / widths.length) * 100)}% thick (${classMm ? 'thin ≤ 30 µm, thick > 50 µm' : 'relative to the thickest shafts in this image'})`,
          ar: `${thinPct}٪ رفيعة، ${Math.round((thick / widths.length) * 100)}٪ سميكة (${classMm ? 'رفيعة ≤ ٣٠ ميكرومتر، سميكة > ٥٠ ميكرومتر' : 'نسبةً إلى أسمك الشعيرات في هذه الصورة'})`,
        },
        classMm ? 0.45 : 0.4,
        {
          en: classMm
            ? 'Depends on the stated field of view being correct.'
            : 'Without a physical scale, categories are relative within this image and cannot show a uniform change across the whole scalp.',
          ar: classMm
            ? 'تعتمد على صحة مجال الرؤية المُدخل.'
            : 'بدون مقياس فعلي تكون الفئات نسبية داخل الصورة ولا تُظهر تغيّرًا متساويًا في كل فروة الرأس.',
        },
        hairs.filter((hh) => hh.width !== null && category(hh.width) === 'thin').map((hh) => `s${hh.id}`),
      );
    }

    if (units.length) {
      const sizes = units.map((u) => u.hairIds.length);
      const avg = round(sizes.reduce((a, b) => a + b, 0) / sizes.length);
      const one = sizes.filter((s) => s === 1).length;
      const two = sizes.filter((s) => s === 2).length;
      const more = sizes.filter((s) => s >= 3).length;
      add(
        'follicular_units',
        { en: 'Follicular units with a visible exit point', ar: 'الوحدات الجريبية ذات نقطة خروج ظاهرة' },
        'estimate',
        units.length,
        'units',
        {
          en: `${units.length} units, ${avg} hairs per unit on average (1 hair: ${one}, 2: ${two}, 3+: ${more})`,
          ar: `${units.length} وحدة، بمتوسط ${avg} شعرة لكل وحدة (شعرة واحدة: ${one}، ٢: ${two}، ٣+: ${more})`,
        },
        0.4,
        {
          en: 'Only units whose hairs visibly leave one point are counted; hairs lying flat often hide their exit point.',
          ar: 'تُحسب فقط الوحدات التي يظهر خروج شعرها من نقطة واحدة؛ الشعر المسطح يخفي غالبًا نقطة خروجه.',
        },
        units.map((_, i) => `u${i}`),
      );
    }

    if (openings.length) {
      const emptyDark = empty.filter((o) => o.type === 'dark').length;
      const yellow = openings.filter((o) => o.type === 'yellow').length;
      add(
        'openings_without_hair',
        { en: 'Openings with no visible hair', ar: 'فتحات بلا شعر ظاهر' },
        'observation',
        emptyDark,
        'openings',
        { en: `${emptyDark} dark round openings with no visible shaft`, ar: `${emptyDark} فتحة داكنة مستديرة بلا شعرة ظاهرة` },
        0.35,
        {
          en: 'Could be empty follicles, black dots, cut hairs seen end-on or pigment; the doctor interprets them.',
          ar: 'قد تكون بصيلات فارغة أو نقاطًا سوداء أو شعرًا مقصوصًا أو تصبغًا؛ يفسرها الطبيب.',
        },
        openings.map((o, i) => (o.type === 'dark' && emptySet.has(o) ? `o${i}` : '')).filter(Boolean),
      );
      if (yellow) {
        add(
          'yellow_dot_like',
          { en: 'Yellow-dot-like spots', ar: 'بقع تشبه النقاط الصفراء' },
          'observation',
          yellow,
          'spots',
          { en: `${yellow} yellowish round spots`, ar: `${yellow} بقعة مستديرة مصفرة` },
          0.3,
          {
            en: 'Colour depends on lighting; sebum, scale or debris can look the same.',
            ar: 'اللون يعتمد على الإضاءة؛ الدهون أو القشور أو الشوائب قد تبدو مثلها.',
          },
          openings.map((o, i) => (o.type === 'yellow' ? `o${i}` : '')).filter(Boolean),
        );
      }
    }

    if (scalp.aStar !== null && scalp.overexposed) {
      add(
        'scalp_redness',
        { en: 'Scalp redness', ar: 'احمرار فروة الرأس' },
        'estimate',
        null,
        'a*',
        { en: '', ar: '' },
        0.35,
        {
          en: 'Colour depends on the device light and white balance. Compare only with images from the same device and settings.',
          ar: 'اللون يعتمد على ضوء الجهاز وتوازن الأبيض. قارن فقط بصور من نفس الجهاز والإعدادات.',
        },
        [],
        OVEREXPOSED_COLOUR,
      );
    } else if (scalp.aStar !== null) {
      const a = scalp.aStar;
      const level = a >= 20 ? 'marked' : a >= 13 ? 'moderate' : 'low';
      const levelText = {
        low: { en: 'low', ar: 'منخفض' },
        moderate: { en: 'moderate', ar: 'متوسط' },
        marked: { en: 'marked', ar: 'واضح' },
      }[level];
      add(
        'scalp_redness',
        { en: 'Scalp redness', ar: 'احمرار فروة الرأس' },
        'estimate',
        round(a),
        'a*',
        {
          en: `Redness index a* ${round(a)} (${levelText.en}); ${Math.round(scalp.focalRednessShare * 100)}% of the scalp markedly redder than the rest`,
          ar: `مؤشر الاحمرار a* ‏${round(a)} (${levelText.ar})؛ ${Math.round(scalp.focalRednessShare * 100)}٪ من فروة الرأس أكثر احمرارًا بوضوح من الباقي`,
        },
        0.35,
        {
          en: 'Colour depends on the device light and white balance. Compare only with images from the same device and settings.',
          ar: 'اللون يعتمد على ضوء الجهاز وتوازن الأبيض. قارن فقط بصور من نفس الجهاز والإعدادات.',
        },
      );
    }

    add(
      'scaling',
      { en: 'Scale / flaking', ar: 'القشور' },
      'observation',
      scalp.overexposed ? null : round(scalp.scale.share * 100),
      '%',
      {
        en: scalp.scale.patches.length
          ? `${scalp.scale.patches.length} pale scale-like patches covering ${round(scalp.scale.share * 100)}% of the visible scalp${scalp.scale.patches.some((p) => p.yellow) ? ', some yellowish' : ''}`
          : 'No scale-like patches seen',
        ar: scalp.scale.patches.length
          ? `${scalp.scale.patches.length} بقعة شاحبة تشبه القشور تغطي ${round(scalp.scale.share * 100)}٪ من فروة الرأس الظاهرة${scalp.scale.patches.some((p) => p.yellow) ? '، بعضها مصفر' : ''}`
          : 'لم تظهر بقع تشبه القشور',
      },
      0.4,
      {
        en: 'Glare, lint and product residue can look like scale.',
        ar: 'الوهج والوبر وبقايا المنتجات قد تشبه القشور.',
      },
      scalp.scale.patches.map((_, i) => `f${i}`),
      OVEREXPOSED_SCALE,
    );

    if (scalp.perifollicularDelta !== null && !scalp.overexposed) {
      const d = scalp.perifollicularDelta;
      add(
        'perifollicular_redness',
        { en: 'Redness around openings', ar: 'الاحمرار حول الفتحات' },
        'estimate',
        round(d),
        'Δa*',
        {
          en: d > 3 ? `Redder around openings than the rest of the scalp (Δa* ${round(d)})` : `No clear extra redness around openings (Δa* ${round(d)})`,
          ar: d > 3 ? `أكثر احمرارًا حول الفتحات من باقي فروة الرأس (Δa* ‏${round(d)})` : `لا احمرار إضافي واضح حول الفتحات (Δa* ‏${round(d)})`,
        },
        0.3,
        {
          en: 'Small differences are within lighting noise.',
          ar: 'الفروق الصغيرة ضمن تشويش الإضاءة.',
        },
      );
    }

    return { refused: false, detections, findings, durationMs: Date.now() - started };
  }
}

const OVEREXPOSED_SCALE: Bilingual = {
  en: 'Not assessed: the scalp is lit so brightly it looks almost white, so pale scale cannot be told from skin. Turn the light down and capture again.',
  ar: 'لم يُقيَّم: فروة الرأس مضاءة بشدة حتى تبدو بيضاء تقريبًا، فلا يمكن تمييز القشور الشاحبة عن الجلد. خفّض الإضاءة وأعد التصوير.',
};

const OVEREXPOSED_COLOUR: Bilingual = {
  en: 'Not assessed: the scalp is lit so brightly that its colour is washed out. Turn the light down and capture again.',
  ar: 'لم يُقيَّم: فروة الرأس مضاءة بشدة حتى بهت لونها. خفّض الإضاءة وأعد التصوير.',
};

const FORCED: Bilingual = {
  en: 'Analysed although the image failed the quality check (doctor override): results are less reliable.',
  ar: 'تم التحليل رغم عدم اجتياز الصورة لفحص الجودة (بقرار الطبيب): النتائج أقل موثوقية.',
};

const LIMITATIONS: Bilingual[] = [
  {
    en: 'Image analysis only: these are visual observations and estimates, not a diagnosis. The doctor reviews and decides.',
    ar: 'تحليل صورة فقط: هذه ملاحظات وتقديرات بصرية وليست تشخيصًا. الطبيب يراجع ويقرر.',
  },
  {
    en: 'Light, grey or white hairs on a light scalp are often missed.',
    ar: 'الشعر الفاتح أو الرمادي أو الأبيض على فروة رأس فاتحة لا يُكتشف غالبًا.',
  },
  {
    en: 'Not validated on clinical images yet; compare results only between images captured the same way.',
    ar: 'لم يُتحقق منه على صور سريرية بعد؛ قارن النتائج فقط بين صور مُلتقطة بنفس الطريقة.',
  },
];

function categoriser(widths: number[], mmPerPx: number | null): (w: number) => 'thin' | 'intermediate' | 'thick' {
  if (mmPerPx) {
    return (w) => {
      const um = w * mmPerPx * 1000;
      return um <= 30 ? 'thin' : um > 50 ? 'thick' : 'intermediate';
    };
  }
  const sorted = [...widths].sort((a, b) => a - b);
  const ref = sorted[Math.floor(sorted.length * 0.75)] ?? 1;
  return (w) => (w < ref * 0.6 ? 'thin' : w >= ref * 0.85 ? 'thick' : 'intermediate');
}

function coverageGrid(mask: Uint8Array, field: Uint8Array, w: number, h: number, n: number) {
  const cells: { x: number; y: number; w: number; h: number; coverage: number; field: number }[] = [];
  const cw = Math.floor(w / n);
  const ch = Math.floor(h / n);
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      let inField = 0;
      let hair = 0;
      for (let y = gy * ch; y < (gy + 1) * ch; y++) {
        for (let x = gx * cw; x < (gx + 1) * cw; x++) {
          const i = y * w + x;
          if (!field[i]) continue;
          inField++;
          hair += mask[i];
        }
      }
      cells.push({ x: gx * cw, y: gy * ch, w: cw, h: ch, coverage: inField ? hair / inField : 0, field: inField / (cw * ch) });
    }
  }
  return cells;
}

/** Area-average downscale so the longer side is at most maxSide. */
function downscale(img: StandardImage, maxSide: number) {
  const long = Math.max(img.width, img.height);
  if (long <= maxSide) return { rgb: img.rgb, width: img.width, height: img.height, factor: 1 };
  const factor = maxSide / long;
  const w = Math.round(img.width * factor);
  const h = Math.round(img.height * factor);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / factor);
    const y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) / factor)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / factor);
      const x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) / factor)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * img.width + xx) * 3;
          r += img.rgb[p];
          g += img.rgb[p + 1];
          b += img.rgb[p + 2];
          n++;
        }
      }
      const q = (y * w + x) * 3;
      out[q] = r / n;
      out[q + 1] = g / n;
      out[q + 2] = b / n;
    }
  }
  return { rgb: out, width: w, height: h, factor };
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

export type { Hair };
