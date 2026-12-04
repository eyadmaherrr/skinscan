import type { Locale } from './i18n';
import type { MetricKey } from './skin-analysis/types';

export type ExplainingMetricKey =
  | MetricKey
  | 'overallConfidence'
  | 'pores'
  | 'skinType'
  | 'skinToneUniformity'
  | 'acne'
  | 'skinAge';

export interface MetricExplanation {
  key: ExplainingMetricKey;
  title: string;
  tag: string;
  whatItMeasures: string;
  howItIsCalculated: string;
  calculationSteps: string[];
  scaleMeaning: {
    title: string;
    description: string;
    minimal: string;
    mild: string;
    moderate: string;
    pronounced: string;
  };
  technicalSpecs: {
    regions: string;
    algorithm: string;
    normalization: string;
  };
  clinicalNote: string;
}

const EXPLANATIONS_EN: Record<ExplainingMetricKey, MetricExplanation> = {
  pigmentation: {
    key: 'pigmentation',
    title: 'Uneven Pigmentation',
    tag: 'Melanin Contrast',
    whatItMeasures:
      'Measures localized areas that are darker and browner than your own surrounding skin — sun spots, freckles, darker patches — across the forehead, nose, cheeks and chin.',
    howItIsCalculated:
      'The photo is white-balanced from the whites of the eyes and the light reflected by the skin surface (shine) is removed. Each pixel is then converted to optical density and separated into three maps: melanin (brown pigment), hemoglobin (blood) and shading (light and relief), using the skin-colour model of Tsumura et al. Melanin is compared with the same person’s skin within about 5 mm; what stands out beyond a detection floor — three times the camera noise, or 2.5 times the face’s own natural variation, whichever is larger — is averaged over the measured skin and calibrated onto 0–100. Fold and wrinkle shadows are left out.',
    calculationSteps: [
      'White-balances the photo from the eye whites and removes surface reflection (dichromatic reflection model).',
      'Separates every skin pixel into melanin, hemoglobin and shading densities (Tsumura skin-colour unmixing), so shadows are not read as pigment.',
      'Compares melanin with the surrounding skin (about 5 mm), leaving out fold and wrinkle shadows.',
      'Keeps only what exceeds the detection floor (3× camera noise, or 2.5× the face’s own variation).',
      'Averages over forehead, nose, cheeks and chin and maps the anchors (0, 0.6, 1.6, 3.2, 5.5) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates more visible localized pigment contrast in this photo.',
      minimal: '0–24 (Minimal): Exceptionally even tone with virtually no localized darkening.',
      mild: '25–49 (Mild): Subtle, faint sunspots or light natural freckling.',
      moderate: '50–74 (Moderate): Noticeable patches of hyperpigmentation or darker marks.',
      pronounced: '75–100 (Pronounced): Dense or prominent localized dark patches standing out distinctly.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks, Chin',
      algorithm: 'Melanin / hemoglobin / shading unmixing + local excess over the person’s own skin',
      normalization: 'Relative to the person’s own surrounding skin; white balance from the eye whites',
    },
    clinicalNote:
      'Informational optical analysis from one photo. Not a medical diagnosis and does not differentiate between melasma, solar lentigines, or post-inflammatory marks. Broad, faint patches may not stand out in a single photo.',
  },

  redness: {
    key: 'redness',
    title: 'Visible Redness',
    tag: 'Erythema & Vascular Tone',
    whatItMeasures:
      'Measures areas that are redder than your own surrounding skin — flushing, irritation, visible redness — across the forehead, nose, cheeks and chin.',
    howItIsCalculated:
      'Uses the hemoglobin map from the same colour separation as pigmentation (white balance from the eye whites, surface reflection removed, shading separated out). Each area is compared with the person’s own skin within about 10 mm, so overall skin tone and the colour of the light do not count; only redness that stands out beyond a detection floor (three times the camera noise, or 2.5 times the face’s own variation) is averaged and calibrated onto 0–100.',
    calculationSteps: [
      'White-balances the photo from the eye whites and removes surface reflection.',
      'Separates hemoglobin (blood colour) from melanin and shading in every skin pixel.',
      'Compares hemoglobin with the surrounding skin (about 10 mm), leaving fold shadows and the reddest areas themselves out of the comparison.',
      'Keeps only what exceeds the detection floor.',
      'Averages over the measured skin and maps the anchors (0, 1.5, 4, 8, 14) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates more visible vascular flushing or redness in this photo.',
      minimal: '0–24 (Minimal): Calm, balanced skin with no perceptible vascular flushing.',
      mild: '25–49 (Mild): Slight pinkness, delicate warmth, or localized faint redness.',
      moderate: '50–74 (Moderate): Noticeable vascular redness, flushing, or visible irritation.',
      pronounced: '75–100 (Pronounced): Distinct or widespread persistent erythema across multiple facial zones.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks, Chin',
      algorithm: 'Hemoglobin map (Tsumura unmixing) against the person’s own skin within 10 mm',
      normalization: 'Relative to the person’s own surrounding skin; independent of overall skin tone',
    },
    clinicalNote:
      'Informational appearance estimate. Not a diagnosis of rosacea, dermatitis or vascular conditions. Even redness over the whole face (for example after exercise) is not measured, because redness is compared with your own surrounding skin.',
  },

  texture: {
    key: 'texture',
    title: 'Skin Texture',
    tag: 'Micro-Relief & Roughness',
    whatItMeasures:
      'Measures micro-relief irregularity, fine surface roughness, cellular grain, and small bumps across the facial skin.',
    howItIsCalculated:
      'Uses the shading map — brightness changes caused by the skin’s relief, with colour removed — so freckles or redness are not counted as roughness. The face is scaled to millimetres from the distance between the irises (63 mm on average). A band-pass filter keeps relief between about 0.15 and 0.9 mm; its strength (root mean square, the strongest 1% left out) is measured after subtracting the camera’s own noise, estimated from the photo (Immerkær method). Spots are left out. Texture is measured only when the face is large enough in the photo (at least 2.2 pixels per millimetre).',
    calculationSteps: [
      'Scales the face to millimetres from the iris distance (mean 63 mm).',
      'Takes the shading map, which carries relief but not colour.',
      'Band-pass filters it to fine relief of about 0.15–0.9 mm, leaving out spots and region edges.',
      'Subtracts the camera-noise contribution estimated from the photo (Immerkær).',
      'Maps the anchors (2, 4, 6.5, 9.5, 14) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates more visible micro-relief irregularity or roughness in this photo.',
      minimal: '0–24 (Minimal): Exceptionally smooth, refined micro-relief.',
      mild: '25–49 (Mild): Natural healthy skin texture with delicate fine grain.',
      moderate: '50–74 (Moderate): Noticeable surface roughness, small tactile bumps, or enlarged grain.',
      pronounced: '75–100 (Pronounced): Significant surface roughness, coarseness, or prominent unevenness.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks, Chin',
      algorithm: 'Band-pass (0.15–0.9 mm) RMS of the shading map, noise-corrected',
      normalization: 'Physical millimetre scale + camera-noise subtraction',
    },
    clinicalNote:
      'Measures visible optical micro-relief. Focus, camera resolution, smoothing filters and foundation make-up all change how texture looks in a photo.',
  },

  blemishes: {
    key: 'blemishes',
    title: 'Visible Spots & Blemishes',
    tag: 'Focal Mark Detection',
    whatItMeasures:
      'Measures small, distinct marks — red-toned or darker spots — that stand out against the surrounding skin.',
    howItIsCalculated:
      'Looks for small round marks on the hemoglobin map (red-toned) and the melanin map (darker) at four sizes, about 2 to 5.6 mm across (scale-space blob detection, Lindeberg). A mark counts when it is clearly stronger than the camera noise and than the skin’s own fine texture, and differs from the skin around it by at least 5 (red) or 6 (dark) density units. Overlapping detections are merged and the strongest is kept. The contrast-weighted count per 10 cm² of skin is calibrated onto 0–100.',
    calculationSteps: [
      'Scans the forehead, nose, cheeks, chin and jaw on the hemoglobin and melanin maps.',
      'Finds round marks about 2–5.6 mm across with a multi-scale Difference-of-Gaussians filter.',
      'Keeps marks that clear the camera noise, the skin’s own texture and a minimum contrast.',
      'Merges overlapping detections and weights each mark by its contrast.',
      'Counts per 10 cm² of skin and maps the anchors (0, 0.5, 1.5, 3.5, 7) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates a higher density or contrast of focal spots in this photo.',
      minimal: '0–24 (Minimal): Virtually spot-free skin with no noticeable focal marks.',
      mild: '25–49 (Mild): A few isolated faint spots, minor blemishes, or light marks.',
      moderate: '50–74 (Moderate): Multiple visible spots distributed across one or more regions.',
      pronounced: '75–100 (Pronounced): High density of prominent spots or active visible marks.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks, Chin, Jaw',
      algorithm: 'Scale-space DoG blob detection on the hemoglobin and melanin maps',
      normalization: 'Scaled by physical skin area (marks per 10 cm²)',
    },
    clinicalNote:
      'Detects optical focal contrast. It cannot tell active acne, comedones, moles, freckles or post-acne marks apart.',
  },

  shine: {
    key: 'shine',
    title: 'Surface Shine',
    tag: 'Surface Reflection',
    whatItMeasures:
      'Measures light reflected by the skin’s surface — the visible sheen of oil, sweat or cosmetic gloss.',
    howItIsCalculated:
      'Light reflected by the skin’s surface adds the same amount to every colour channel, which makes skin look whiter (dichromatic reflection model, Shafer). After white balance from the eye whites, the engine estimates for every pixel how much of its light is surface reflection, compared with the least shiny skin nearby. A pixel counts as shine when it is visibly brighter than the skin around it (by more than 12%) and visibly whiter; its strength rises from 10% to 30% reflection. The strength-weighted share of skin is combined as 60% T-zone (forehead, nose, chin) and 40% cheeks and calibrated onto 0–100.',
    calculationSteps: [
      'White-balances the photo from the eye whites.',
      'Estimates surface reflection per pixel from how much whiter it is than nearby non-shiny skin.',
      'Counts pixels more than 12% brighter than their surroundings with visible reflection; strength rises from 10% to 30% reflection.',
      'Weights the T-zone (forehead, nose, chin) 60% and the cheeks 40%.',
      'Maps the anchors (0, 8, 20, 35, 55) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates greater specular surface reflection and visible shine.',
      minimal: '0–24 (Minimal): Matte skin finish with virtually no specular reflection.',
      mild: '25–49 (Mild): Natural healthy radiance with subtle, balanced highlights.',
      moderate: '50–74 (Moderate): Noticeable oily shine across the forehead, nose, or cheeks.',
      pronounced: '75–100 (Pronounced): Strong specular glare and prominent surface oiliness.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Chin (T-zone, 60%), Cheeks (40%)',
      algorithm: 'Per-pixel surface-reflection estimate (dichromatic reflection model)',
      normalization: 'White balance from the eye whites; relative to nearby skin',
    },
    clinicalNote:
      'Reflects the light in this photo. Lighting angle, camera flash, recent face washing, moisturiser and sweat all change surface shine.',
  },

  underEye: {
    key: 'underEye',
    title: 'Under-Eye Darkness',
    tag: 'Periorbital Contrast',
    whatItMeasures:
      'Measures how much darker the skin just below the lower eyelids is than the upper cheek beneath it, on each side.',
    howItIsCalculated:
      'On each side, the under-eye band — from just below the lower lid to about a quarter of the eye distance below it — is compared with the top of the cheek just underneath. The difference is the median brightness of the band against the cheek, as an optical density (22 units ≈ 20% darker). Both sides are averaged. The same colour separation then indicates what mainly made the area darker — pigment, blood or shadow — or a mix.',
    calculationSteps: [
      'Places the under-eye band 0.06–0.26 of the eye distance below the lower lid, on each side.',
      'Takes the top of the cheek just below it as the reference.',
      'Compares their median brightness (optical density), side by side.',
      'Averages both sides and splits the difference into pigment, blood and shadow contributions.',
      'Maps the anchors (0, 10, 22, 35, 52) onto 0–100.',
    ],
    scaleMeaning: {
      title: 'Score Scale (0–100)',
      description: 'Higher score indicates a greater contrast difference between under-eye skin and the cheek.',
      minimal: '0–24 (Minimal): Smooth, bright transition with minimal under-eye darkness.',
      mild: '25–49 (Mild): Subtle shadow or mild periorbital darkening.',
      moderate: '50–74 (Moderate): Noticeable dark circles contrasting against the cheeks.',
      pronounced: '75–100 (Pronounced): Deep, prominent periorbital discoloration or shadow hollows.',
    },
    technicalSpecs: {
      regions: 'Left & right under-eye bands vs. the upper cheek',
      algorithm: 'Bilateral median brightness difference + melanin / hemoglobin / shading attribution',
      normalization: 'Relative to the person’s own upper cheek',
    },
    clinicalNote:
      'Light from above casts shadows in the tear-trough hollow. The pigment / blood / shadow attribution is an optical estimate from one photo, not a diagnosis.',
  },

  overallConfidence: {
    key: 'overallConfidence',
    title: 'Overall Analysis Confidence',
    tag: 'Quality & Reliability Rating',
    whatItMeasures:
      'Indicates how reliably this photo could be measured, from its resolution, sharpness, lighting, head pose and how much skin is visible.',
    howItIsCalculated:
      'Each result’s confidence starts from how reliable that measure is and is lowered by the conditions of this photo: resolution (pixels per millimetre of skin), how much of the skin could be measured, sharpness (read from the eyes), camera noise, clipped highlights, uneven light, colour cast, JPEG compression, head turn and smile — and, for under-eye darkness, how open the eyes are. A result below 40% is withheld instead of guessed. Overall confidence is the average over the six results.',
    calculationSteps: [
      'Rejects photos that cannot be measured, with retake advice: no face or several faces, face too small (eyes under 80 pixels apart) or cut off, head turned (over 20°) or tilted (over 25°), glasses or sunglasses, too dark or too bright, black-and-white, blurry, strongly one-sided light, a beauty filter or heavy editing, or covered skin.',
      'Measures resolution, sharpness, noise, clipping, lighting balance, colour cast, compression, head pose and expression.',
      'Confidence of each result = its base reliability × one factor per condition × usable skin coverage.',
      'Withholds any result below 40% instead of guessing.',
      'Labels: High (≥ 75%), Moderate (55–74%), Low (40–54%), Insufficient (< 40%).',
    ],
    scaleMeaning: {
      title: 'Confidence Levels',
      description: 'Reflects how clearly and reliably the photo could be algorithmically measured.',
      minimal: 'Insufficient (< 40%): Photo cannot be reliably analyzed; scores are withheld.',
      mild: 'Low (40–54%): Limited reliability due to blur, lighting glare, or head angle.',
      moderate: 'Moderate (55–74%): Acceptable photo with minor lighting or resolution compromises.',
      pronounced: 'High (≥ 75%): Clear frontal photo with optimal lighting and sharp detail.',
    },
    technicalSpecs: {
      regions: 'Whole face and its measured regions',
      algorithm: 'Quality gate + per-result confidence from photo conditions',
      normalization: '0–100% confidence',
    },
    clinicalNote:
      'High confidence means the photo suited the measurements. It does not mean clinical certainty and does not rule out any condition.',
  },

  pores: {
    key: 'pores',
    title: 'Pore Visibility',
    tag: 'Micro-Depression Optical Index',
    whatItMeasures:
      'Estimates the optical appearance index of visible follicular pore openings across the T-zone, nose, and cheeks.',
    howItIsCalculated:
      'Applies a second-derivative parabolic curvature operator tuned to 0.2–0.6 mm micro-depressions on log-luminance with camera noise subtraction. Requires a minimum spatial resolution of 2.8 px/mm for reliable measurement, mapping visibility onto a 0–100 index.',
    calculationSteps: [
      'Checks resolution threshold (> 2.8 px/mm) to ensure physical optical visibility.',
      'Applies parabolic valley filter to detect micro-concavities and dark focal depressions.',
      'Separates true follicular openings from sensor noise and superficial roughness.',
      'Calculates regional pore appearance index across forehead, nose, and cheeks.',
      'Generates normalized 0–100 appearance index and spatial heatmap.',
    ],
    scaleMeaning: {
      title: 'Pore Visibility Index (0–100)',
      description: 'Higher score indicates more visible follicular pore openings in this photo.',
      minimal: '0–24 (Minimal): Very tight, barely discernible pore appearance.',
      mild: '25–49 (Mild): Natural, normal visible pores under daylight.',
      moderate: '50–74 (Moderate): Noticeably enlarged or clearly visible pores in the T-zone or cheeks.',
      pronounced: '75–100 (Pronounced): Prominent, clearly dilated follicular pores.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks',
      algorithm: 'Parabolic Valley Curvature Analysis + Physical Scaled DoG',
      normalization: 'Gated by spatial resolution and camera noise subtraction',
    },
    clinicalNote:
      'An appearance estimate from this photo. Not a measurement of physical pore diameter, sebum secretion rate, or pore elasticity.',
  },

  skinType: {
    key: 'skinType',
    title: 'Skin Type & Visible Oiliness',
    tag: 'Glamour AI ViT Classification',
    whatItMeasures:
      'Estimates biological skin type (Dry, Normal, Oily) using a Vision Transformer classifier, paired with deterministic physical surface shine analysis.',
    howItIsCalculated:
      'Preprocesses segmented facial skin into a 224×224 float32 RGB tensor normalized to [-1.0, 1.0]. A Vision Transformer (ViT-Base, 85.8M parameters) generates class probabilities for Dry, Normal, and Oily. Simultaneously, deterministic computer vision measures physical specular highlights across the forehead, nose, and cheeks (0–100).',
    calculationSteps: [
      'Extracts segmented facial skin excluding eyes, eyebrows, hair, and lips.',
      'Preprocesses image to [1, 3, 224, 224] NCHW float32 tensor normalized to [-1.0, 1.0].',
      'Runs Vision Transformer image classifier to obtain logits and softmax probabilities.',
      'Assigns estimated skin type (Dry / Normal / Oily) based on highest probability.',
      'Independently evaluates surface specular reflectance score (0–100) across T-zone and cheeks.',
    ],
    scaleMeaning: {
      title: 'Skin Type Categories',
      description: 'Pattern classification based on visual facial skin characteristics.',
      minimal: 'Dry: Matte finish, delicate texture, minimal surface lipid reflection.',
      mild: 'Normal: Balanced hydration, moderate natural radiance, minimal excess shine.',
      moderate: 'Oily: Prominent surface reflection, visible follicular pores, active lipid sheen.',
      pronounced: 'Visible Shine (0–100): Direct physical measurement of specular light reflection.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks (ViT Full Face + Regional Shine)',
      algorithm: 'ViT-Base Image Classification (85.8M params) + Deterministic Specular CV',
      normalization: 'ViT Mean/Std 0.5 Normalization + Sclera Illuminance Baseline',
    },
    clinicalNote:
      'Skin type is estimated from photographic patterns. Weather, recent face washing, moisturizers, and ambient humidity temporarily affect surface oiliness.',
  },

  skinToneUniformity: {
    key: 'skinToneUniformity',
    title: 'Skin-Tone & Uniformity',
    tag: 'CIELAB colour measurement',
    whatItMeasures:
      'Describes the colour of your facial skin as measured in this photo (Individual Typology Angle category, nearest Monk Skin Tone swatch and hue) and how consistent that colour is across the forehead, cheeks, nose and chin.',
    howItIsCalculated:
      'Facial skin is converted to the CIELAB (D65) colour space, leaving out clipped highlights (RGB ≥ 248) and deep shadows (L* ≤ 12). The Individual Typology Angle, ITA = (180/π) × arctan((L* − 50)/b*) (Chardon et al. 1991), is grouped into the colour categories of Del Bino et al. (very light to dark); hue angle is reported as a second dimension of skin colour, as proposed by Thong et al. (ICCV 2023). The nearest Monk Skin Tone swatch is found by colour distance. Colour differences between regions (ΔE*ab) are combined into a 0–100 uniformity score, with an allowance for side lighting (|ΔL*| > 14). Colour measured from a photo depends on the lighting and camera, so it is not a skin-type classification (such as a Fitzpatrick phototype, which describes how skin reacts to the sun).',
    calculationSteps: [
      'Extracts non-shadow, non-specular facial skin pixels across Forehead, Cheeks, Nose, and Chin.',
      'Computes facial median CIELAB (L*, a*, b*) colorimetry and representative sRGB hex swatch.',
      'Calculates the Individual Typology Angle (ITA) and its colour category (very light, light, intermediate, tan, brown, dark).',
      'Perceptually matches to the nearest Monk Skin Tone scale standard (Monk 01 through Monk 10).',
      'Determines skin undertone (Cool, Neutral, Warm) from CIELAB hue angle and chroma ratio.',
      'Measures regional Delta E*ab distances and compensates for directional side lighting.',
      'Converts the regional colour differences into a 0–100 uniformity score.',
    ],
    scaleMeaning: {
      title: 'Uniformity Score (0–100)',
      description: 'Higher score indicates greater color and lightness consistency across facial zones.',
      minimal: '0–44 (Localized Variation): Noticeable regional color differentials or mottled appearance.',
      mild: '45–69 (Moderately Uniform): Normal natural tonal variations between forehead, cheeks, and chin.',
      moderate: '70–89 (Uniform): Strong color consistency with smooth regional transitions.',
      pronounced: '90–100 (Even & Uniform): Exceptionally consistent color and lightness across all regions.',
    },
    technicalSpecs: {
      regions: 'Forehead, Left Cheek, Right Cheek, Nose, Chin',
      algorithm: 'ITA (Chardon 1991) + hue angle (Thong et al. 2023) + CIELAB ΔE*ab distances + nearest Monk swatch',
      normalization: 'Exponential mapping of the regional colour differences to 0–100 (not clinically validated)',
    },
    clinicalNote:
      'An objective image-based appearance estimate of skin tone and color consistency across facial regions. Not a medical diagnosis or measurement of pigmentation disorders.',
  },

  acne: {
    key: 'acne',
    title: 'Spots & Acne Severity Estimate',
    tag: 'Lesion Counting & Clinical Grader',
    whatItMeasures:
      'Counts red-toned and dark-toned spot candidates across all facial zones and estimates severity using Hayashi count bands.',
    howItIsCalculated:
      'Combines a multi-scale spot detector with the clinical Hayashi spot-count grading criteria. Evaluates the count of inflammatory-looking spots across the forehead, cheeks, and chin, categorizing into Levels 0 through 3.',
    calculationSteps: [
      'Scans all anatomical facial regions for focal spots with red or dark contrast.',
      'Counts inflammatory-looking red spots and darker marks per region.',
      'Maps spot counts to Hayashi severity bands (Level 0: Minimal, Level 1: Mild, Level 2: Moderate, Level 3: Severe).',
      'Caps the confidence of the estimate (at most 60%), because a spot count from one photo is approximate.',
    ],
    scaleMeaning: {
      title: 'Severity Levels',
      description: 'Estimated from Hayashi count thresholds of visible red-toned spots.',
      minimal: 'Level 0 (None or minimal): 0–5 inflammatory-looking spots.',
      mild: 'Level 1 (Mild): 6–20 inflammatory-looking spots.',
      moderate: 'Level 2 (Moderate): 21–50 inflammatory-looking spots.',
      pronounced: 'Level 3 (Severe): Over 50 inflammatory-looking spots.',
    },
    technicalSpecs: {
      regions: 'Forehead, Nose, Cheeks, Chin, Jaw',
      algorithm: 'Hayashi Count-Band Grader + Multi-Scale Spot Detection',
      normalization: 'Physical facial area normalization',
    },
    clinicalNote:
      'Experimental estimate from one photograph. Red-toned spots are not always acne, and this is not a clinical diagnosis or dermatological grade.',
  },

  skinAge: {
    key: 'skinAge',
    title: 'Skin Apparent Age',
    tag: 'AI Visual Age Span',
    whatItMeasures:
      'Estimates the visual apparent age range of the face in this photo based on facial features, skin patterns, and contours.',
    howItIsCalculated:
      'Uses a Vision Transformer (ViT-B/16) fine-tuned on the balanced FairFace dataset (CC BY 4.0), which classifies faces into 9 age ranges based on visual human guess patterns across balanced ethnic groups. Shows a likely range with associated model probability.',
    calculationSteps: [
      'Cuts a square face crop centred just below the eyes, levelled on the eye line, and resizes it to 224×224.',
      'Executes FairFace Vision Transformer classifier to produce logits over 9 age spans.',
      'Applies softmax to obtain probability distribution across age ranges.',
      'Selects most probable age span (or adjacent spans when probability is split).',
    ],
    scaleMeaning: {
      title: 'Age Spans',
      description: 'Model predicts likelihood across 9 spans (0–2, 3–9, 10–19, 20–29, 30–39, 40–49, 50–59, 60–69, 70+).',
      minimal: 'Youthful spans: 10–19, 20–29',
      mild: 'Adult spans: 30–39, 40–49',
      moderate: 'Mature spans: 50–59, 60–69',
      pronounced: 'Advanced span: 70+',
    },
    technicalSpecs: {
      regions: 'Full Face Chip (224×224)',
      algorithm: 'FairFace ViT-B/16 Age Classification',
      normalization: 'Trained on FairFace, balanced across seven ethnic groups',
    },
    clinicalNote:
      'An AI estimate of how old the face appears in this photo — not your real chronological age and not a biological health measurement.',
  },
};

const EXPLANATIONS_AR: Record<ExplainingMetricKey, MetricExplanation> = {
  pigmentation: {
    key: 'pigmentation',
    title: 'عدم تجانس التصبغ',
    tag: 'تباين الميلانين',
    whatItMeasures:
      'يقيس المناطق الموضعية الأغمق والأكثر بُنّية من بشرتك المحيطة بها — مثل بقع الشمس والنمش والبقع الداكنة — في الجبهة والأنف والوجنتين والذقن.',
    howItIsCalculated:
      'تُضبط ألوان الصورة اعتمادًا على بياض العينين، ويُزال الضوء المنعكس عن سطح الجلد (اللمعان). ثم يُحوَّل كل بكسل إلى كثافة ضوئية ويُفصل إلى ثلاث خرائط: الميلانين (الصبغة البنية)، والهيموغلوبين (لون الدم)، والتظليل (الضوء وتضاريس الوجه)، وفق نموذج لون الجلد لـ Tsumura وزملائه. يُقارَن الميلانين ببشرة الشخص نفسه في محيط 5 مم تقريبًا، ويُحسب متوسط ما يتجاوز حد الكشف — ثلاثة أضعاف ضوضاء الكاميرا أو 2.5 ضعف التفاوت الطبيعي في الوجه نفسه، أيهما أكبر — ثم يُعاير على مقياس 0–100. وتُستبعد ظلال الطيات والتجاعيد.',
    calculationSteps: [
      'ضبط توازن الألوان من بياض العينين وإزالة انعكاس سطح الجلد (نموذج الانعكاس ثنائي اللون).',
      'فصل كل بكسل من الجلد إلى كثافات الميلانين والهيموغلوبين والتظليل (نموذج Tsumura)، حتى لا تُقرأ الظلال على أنها تصبغ.',
      'مقارنة الميلانين بالجلد المحيط (نحو 5 مم) مع استبعاد ظلال الطيات والتجاعيد.',
      'الإبقاء فقط على ما يتجاوز حد الكشف (3 أضعاف ضوضاء الكاميرا أو 2.5 ضعف تفاوت الوجه نفسه).',
      'حساب المتوسط على الجبهة والأنف والوجنتين والذقن، وتدريج النقاط المرجعية (0، 0.6، 1.6، 3.2، 5.5) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تعني تبايناً لونياً وتصبغاً أكثر وضوحاً في هذه الصورة.',
      minimal: '0–24 (أدنى حد): لون موحد ومتجانس للغاية مع انعدام التغميق الموضعي.',
      mild: '25–49 (خفيف): بقع شمس طفيفة أو نمش طبيعي باهت.',
      moderate: '50–74 (متوسط): تصبغات ملحوظة أو بقع داكنة واضحة في مناطق محددة.',
      pronounced: '75–100 (واضح): بقع داكنة بارزة أو تفاوت لوني كثيف ومكثف.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان، الذقن',
      algorithm: 'فصل الميلانين والهيموغلوبين والتظليل + الفائض الموضعي مقارنة ببشرة الشخص نفسه',
      normalization: 'مقارنة بالجلد المحيط للشخص نفسه؛ توازن الألوان من بياض العينين',
    },
    clinicalNote:
      'تحليل بصري معلوماتي من صورة واحدة. ليس تشخيصًا طبيًا ولا يفرق بين الكلف أو النمش الشمسي أو تصبغات ما بعد الالتهاب. قد لا تبرز البقع الواسعة الباهتة في صورة واحدة.',
  },

  redness: {
    key: 'redness',
    title: 'الاحمرار المرئي',
    tag: 'الحمامى والشعيرات السطحية',
    whatItMeasures:
      'يقيس المناطق الأكثر احمرارًا من بشرتك المحيطة بها — مثل التورد والتهيج والاحمرار الظاهر — في الجبهة والأنف والوجنتين والذقن.',
    howItIsCalculated:
      'يستخدم خريطة الهيموغلوبين الناتجة عن فصل الألوان نفسه المستخدم في التصبغ (ضبط الألوان من بياض العينين، وإزالة انعكاس السطح، وفصل التظليل). تُقارَن كل منطقة ببشرة الشخص نفسه في محيط 10 مم تقريبًا، فلا يؤثر لون البشرة العام ولا لون الإضاءة؛ ويُحسب متوسط الاحمرار الذي يتجاوز حد الكشف فقط (3 أضعاف ضوضاء الكاميرا أو 2.5 ضعف تفاوت الوجه نفسه) ثم يُعاير على مقياس 0–100.',
    calculationSteps: [
      'ضبط توازن الألوان من بياض العينين وإزالة انعكاس سطح الجلد.',
      'فصل الهيموغلوبين (لون الدم) عن الميلانين والتظليل في كل بكسل من الجلد.',
      'مقارنة الهيموغلوبين بالجلد المحيط (نحو 10 مم)، مع استبعاد ظلال الطيات والمناطق الأشد احمرارًا نفسها من المقارنة.',
      'الإبقاء فقط على ما يتجاوز حد الكشف.',
      'حساب المتوسط على الجلد المقاس وتدريج النقاط المرجعية (0، 1.5، 4، 8، 14) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تعني احمراراً وعائياً أو توهجاً أكثر وضوحاً في هذه الصورة.',
      minimal: '0–24 (أدنى حد): بشرة هادئة ومتوازنة وخالية من التوهج الوعائي.',
      mild: '25–49 (خفيف): توريد طفيف، دفء خفيف، أو احمرار موضعي محدود.',
      moderate: '50–74 (متوسط): احمرار وعائي ملحوظ أو تهيج بارز في مناطق الوجه.',
      pronounced: '75–100 (واضح): حمامى شديدة أو احمرار مستمر ومكثف في عدة مناطق.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان، الذقن',
      algorithm: 'خريطة الهيموغلوبين (نموذج Tsumura) مقارنة ببشرة الشخص نفسه في محيط 10 مم',
      normalization: 'مقارنة بالجلد المحيط للشخص نفسه؛ مستقل عن لون البشرة العام',
    },
    clinicalNote:
      'تقدير معلوماتي للمظهر. ليس تشخيصًا للوردية أو التهاب الجلد أو الحالات الوعائية. لا يُقاس الاحمرار المتساوي على الوجه كله (كما بعد التمرين)، لأن الاحمرار يُقارَن ببشرتك المحيطة.',
  },

  texture: {
    key: 'texture',
    title: 'ملمس البشرة',
    tag: 'التضاريس الدقيقة والخشونة',
    whatItMeasures:
      'يقيس عدم انتظام التضاريس الدقيقة، وخشونة السطح، وحبيبات الجلد، والنتوءات الصغيرة في بشرة الوجه.',
    howItIsCalculated:
      'يستخدم خريطة التظليل — تغيرات السطوع الناتجة عن تضاريس الجلد بعد إزالة اللون — حتى لا يُحسب النمش أو الاحمرار خشونةً. يُحوَّل قياس الوجه إلى المليمترات من المسافة بين القزحيتين (63 مم في المتوسط). يحتفظ مرشح تمرير النطاق بالتضاريس بين 0.15 و0.9 مم تقريبًا، وتُقاس قوتها (جذر متوسط المربعات مع استبعاد أقوى 1%) بعد طرح ضوضاء الكاميرا المقدرة من الصورة نفسها (طريقة Immerkær). تُستبعد البقع، ولا يُقاس الملمس إلا إذا كان الوجه كبيرًا بما يكفي في الصورة (2.2 بكسل لكل مليمتر على الأقل).',
    calculationSteps: [
      'تحويل قياس الوجه إلى المليمترات من المسافة بين القزحيتين (متوسط 63 مم).',
      'أخذ خريطة التظليل التي تحمل التضاريس دون اللون.',
      'ترشيحها لإبقاء التضاريس الدقيقة بين 0.15 و0.9 مم تقريبًا، مع استبعاد البقع وحواف المناطق.',
      'طرح أثر ضوضاء الكاميرا المقدرة من الصورة (طريقة Immerkær).',
      'تدريج النقاط المرجعية (2، 4، 6.5، 9.5، 14) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تشير إلى تفاوت ملمس أو خشونة سطحية أكثر وضوحاً في هذه الصورة.',
      minimal: '0–24 (أدنى حد): ملمس ناعم ونقي ومجهري الانسيابية للغاية.',
      mild: '25–49 (خفيف): ملمس بشرة طبيعي وصحي مع حبيبات دقيقة ناعمة.',
      moderate: '50–74 (متوسط): خشونة ملحوظة، نتوءات صغيرة، أو حبيبات بارزة على السطح.',
      pronounced: '75–100 (واضح): ملمس غير متجانس، خشونة واضحة، أو تفاوت ملموس على نطاق واسع.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان، الذقن',
      algorithm: 'جذر متوسط مربعات خريطة التظليل بعد ترشيح النطاق (0.15–0.9 مم) وتصحيح الضوضاء',
      normalization: 'مقياس مليمتري فعلي + طرح ضوضاء الكاميرا',
    },
    clinicalNote:
      'يقيس التضاريس الدقيقة الظاهرة في الصورة. يتأثر مظهر الملمس بالتركيز ودقة الكاميرا وفلاتر التنعيم وكريم الأساس.',
  },

  blemishes: {
    key: 'blemishes',
    title: 'البقع والشوائب المرئية',
    tag: 'رصد العلامات الموضعية',
    whatItMeasures:
      'يقيس العلامات الصغيرة الواضحة — البقع المائلة للاحمرار أو الأغمق — البارزة مقارنة بالجلد المحيط بها.',
    howItIsCalculated:
      'يبحث عن العلامات الصغيرة المستديرة في خريطة الهيموغلوبين (المائلة للاحمرار) وخريطة الميلانين (الأغمق) بأربعة أحجام، من نحو 2 إلى 5.6 مم (كشف النقط متعدد المقاييس، Lindeberg). تُحتسب العلامة إذا كانت أقوى بوضوح من ضوضاء الكاميرا ومن ملمس الجلد الدقيق نفسه، واختلفت عن الجلد المحيط بها بخمس وحدات كثافة على الأقل (للحمراء) أو ست (للداكنة). تُدمج الاكتشافات المتداخلة ويُحتفظ بالأقوى، ثم يُعاير العدد الموزون بالتباين لكل 10 سم² من الجلد على مقياس 0–100.',
    calculationSteps: [
      'فحص الجبهة والأنف والوجنتين والذقن والفك في خريطتي الهيموغلوبين والميلانين.',
      'رصد العلامات المستديرة بقطر 2–5.6 مم تقريبًا بمرشح الفرق بين غاوسيان متعدد المقاييس.',
      'الإبقاء على العلامات التي تتجاوز ضوضاء الكاميرا وملمس الجلد وحدًا أدنى من التباين.',
      'دمج الاكتشافات المتداخلة ووزن كل علامة بتباينها.',
      'العدّ لكل 10 سم² من الجلد وتدريج النقاط المرجعية (0، 0.5، 1.5، 3.5، 7) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تعني كثافة أو تبايناً أعلى للبقع البؤرية في هذه الصورة.',
      minimal: '0–24 (أدنى حد): بشرة خالية تقريباً من الشوائب والعلامات البؤرية.',
      mild: '25–49 (خفيف): بضع بقع منعزلة خفيفة أو شوائب صغيرة نادرة.',
      moderate: '50–74 (متوسط): عدة بقع ملحوظة متوزعة عبر منطقة أو أكثر في الوجه.',
      pronounced: '75–100 (واضح): كثافة عالية من البقع البارزة أو الشوائب النشطة.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان، الذقن، الفك',
      algorithm: 'كشف النقط متعدد المقاييس (DoG) في خريطتي الهيموغلوبين والميلانين',
      normalization: 'مُقاس بمساحة الجلد الفعلية (علامات لكل 10 سم²)',
    },
    clinicalNote:
      'يرصد التباين البصري الموضعي، ولا يميّز بين حب الشباب النشط والرؤوس السوداء والشامات والنمش وآثار حب الشباب.',
  },

  shine: {
    key: 'shine',
    title: 'اللمعان السطحي',
    tag: 'انعكاس السطح',
    whatItMeasures:
      'يقيس الضوء المنعكس عن سطح الجلد — اللمعان الظاهر للزيوت أو العرق أو مستحضرات التجميل اللامعة.',
    howItIsCalculated:
      'الضوء المنعكس عن سطح الجلد يضيف القدر نفسه إلى كل قنوات اللون، فيبدو الجلد أكثر بياضًا (نموذج الانعكاس ثنائي اللون، Shafer). بعد ضبط الألوان من بياض العينين، يقدّر المحرك لكل بكسل نسبة ضوئه المنعكسة عن السطح مقارنة بأقل الجلد لمعانًا حوله. يُحتسب البكسل لامعًا إذا كان أسطع من الجلد المحيط بأكثر من 12% وأكثر بياضًا بوضوح، وتزداد شدته من 10% إلى 30% انعكاسًا. تُجمع النسبة الموزونة بالشدة بواقع 60% لمنطقة T (الجبهة والأنف والذقن) و40% للوجنتين، ثم تُعاير على مقياس 0–100.',
    calculationSteps: [
      'ضبط توازن الألوان من بياض العينين.',
      'تقدير انعكاس السطح لكل بكسل من مدى بياضه مقارنة بالجلد غير اللامع القريب.',
      'احتساب البكسلات الأسطع من محيطها بأكثر من 12% مع انعكاس ظاهر؛ تزداد الشدة من 10% إلى 30% انعكاسًا.',
      'وزن منطقة T (الجبهة والأنف والذقن) بنسبة 60% والوجنتين بنسبة 40%.',
      'تدريج النقاط المرجعية (0، 8، 20، 35، 55) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تشير إلى لمعان وانعكاس ضوئي سطحي أوضح.',
      minimal: '0–24 (أدنى حد): مظهر غير لامع (مات) مع انعدام الانعكاسات المباشرة.',
      mild: '25–49 (خفيف): نضارة صحية طبيعية مع لمعان متوازن ومتفرق.',
      moderate: '50–74 (متوسط): لمعان دهني ملحوظ في الجبهة أو الأنف أو الوجنتين.',
      pronounced: '75–100 (واضح): بريق وانعكاس ضوئي قوي يدل على دهنية سطحية بارزة.',
    },
    technicalSpecs: {
      regions: 'الجبهة والأنف والذقن (منطقة T، بنسبة 60%)، الوجنتان (40%)',
      algorithm: 'تقدير انعكاس السطح لكل بكسل (نموذج الانعكاس ثنائي اللون)',
      normalization: 'توازن الألوان من بياض العينين؛ مقارنة بالجلد القريب',
    },
    clinicalNote:
      'يعكس الإضاءة في هذه الصورة. تتأثر نتيجة اللمعان بزاوية الإضاءة وفلاش الكاميرا وغسل الوجه حديثًا والمرطبات والعرق.',
  },

  underEye: {
    key: 'underEye',
    title: 'الهالات تحت العينين',
    tag: 'التباين حول العينين',
    whatItMeasures:
      'يقيس مدى قتامة الجلد أسفل الجفن السفلي مباشرة مقارنة بأعلى الوجنة تحته، في كل جانب.',
    howItIsCalculated:
      'في كل جانب، يُقارَن شريط ما تحت العين — من أسفل الجفن السفلي مباشرة إلى نحو ربع المسافة بين العينين أسفله — بأعلى الوجنة الواقع تحته. الفرق هو وسيط سطوع الشريط مقارنة بالوجنة، معبرًا عنه بالكثافة الضوئية (22 وحدة ≈ أغمق بنسبة 20%). يُحسب متوسط الجانبين، ثم يبيّن فصل الألوان نفسه السبب الرئيسي للتغميق — صبغة أو دم أو ظل — أو مزيجًا منها.',
    calculationSteps: [
      'تحديد شريط ما تحت العين على بعد 0.06–0.26 من المسافة بين العينين أسفل الجفن السفلي، لكل جانب.',
      'اعتماد أعلى الوجنة أسفله مباشرة مرجعًا.',
      'مقارنة وسيط سطوعهما (الكثافة الضوئية) لكل جانب على حدة.',
      'حساب متوسط الجانبين، وتوزيع الفرق على مساهمات الصبغة والدم والظل.',
      'تدريج النقاط المرجعية (0، 10، 22، 35، 52) على مقياس 0–100.',
    ],
    scaleMeaning: {
      title: 'مقياس الدرجات (0–100)',
      description: 'الدرجة الأعلى تعني تبايناً وتغديقاً أشد وضوحاً تحت العينين مقارنة بالوجنتين.',
      minimal: '0–24 (أدنى حد): انتقال انسيابي ومشرق مع انعدام الهالات الداكنة.',
      mild: '25–49 (خفيف): ظل طفيف أو اسمرار بسيط في محيط العين السفلي.',
      moderate: '50–74 (متوسط): هالات داكنة ملحوظة تتباين بوضوح مع الوجنتين.',
      pronounced: '75–100 (واضح): تصبغ عميق أو تجويف ظللي بارز تحت العينين.',
    },
    technicalSpecs: {
      regions: 'شريطا ما تحت العين الأيمن والأيسر مقارنة بأعلى الوجنتين',
      algorithm: 'فرق وسيط السطوع ثنائي الجانب + نسبة المساهمة إلى الميلانين والهيموغلوبين والتظليل',
      normalization: 'مقارنة بأعلى وجنة الشخص نفسه',
    },
    clinicalNote:
      'الإضاءة من الأعلى تُلقي ظلالًا في تجويف ما تحت العين. توزيع السبب بين الصبغة والدم والظل تقدير بصري من صورة واحدة، وليس تشخيصًا.',
  },

  overallConfidence: {
    key: 'overallConfidence',
    title: 'موثوقية التحليل الإجمالية',
    tag: 'تقييم الجودة والموثوقية',
    whatItMeasures:
      'يوضح مدى إمكانية قياس هذه الصورة بموثوقية، بحسب دقتها ووضوحها وإضاءتها ووضعية الرأس ومقدار الجلد الظاهر.',
    howItIsCalculated:
      'تبدأ ثقة كل نتيجة من مدى موثوقية ذلك المقياس، ثم تنخفض بحسب ظروف الصورة: الدقة (عدد البكسلات لكل مليمتر من الجلد)، ومقدار الجلد الذي أمكن قياسه، والوضوح (من العينين)، وضوضاء الكاميرا، والمناطق المشبعة بالضوء، والإضاءة غير المتوازنة، وانحراف لون الإضاءة، وضغط JPEG، والتفات الرأس، والابتسامة — ومدى انفتاح العينين عند قياس ما تحت العين. تُحجب أي نتيجة تقل ثقتها عن 40% بدلًا من التخمين. والثقة الإجمالية هي متوسط النتائج الست.',
    calculationSteps: [
      'رفض الصور غير القابلة للقياس مع نصيحة لإعادة التصوير: عدم وجود وجه أو وجود أكثر من وجه، وجه صغير جدًا (أقل من 80 بكسل بين العينين) أو مقصوص، رأس ملتفت (أكثر من 20°) أو مائل (أكثر من 25°)، نظارات طبية أو شمسية، صورة شديدة الظلام أو السطوع، صورة بالأبيض والأسود، صورة ضبابية، إضاءة جانبية قوية، فلتر تجميل أو تعديل كثيف، أو جلد مغطى.',
      'قياس الدقة والوضوح والضوضاء والتشبع وتوازن الإضاءة وانحراف اللون والضغط ووضعية الرأس وتعبير الوجه.',
      'ثقة كل نتيجة = موثوقيتها الأساسية × عامل لكل ظرف × نسبة الجلد القابل للقياس.',
      'حجب أي نتيجة أقل من 40% بدلًا من التخمين.',
      'التصنيف: عالية (≥ 75%)، متوسطة (55–74%)، منخفضة (40–54%)، غير كافية (< 40%).',
    ],
    scaleMeaning: {
      title: 'مستويات الموثوقية',
      description: 'توضح درجة دقة الخوارزميات الحاسوبية في قراءة بيانات هذه الصورة.',
      minimal: 'غير كافية (< 40%): جودة الصورة لا تتيح تحليلاً موثوقاً؛ تُحجب الدرجات منعاً للتضليل.',
      mild: 'منخفضة (40–54%): موثوقية محدودة بسبب ضبابية أو إضاءة غير متوازنة أو زاوية مائلة.',
      moderate: 'متوسطة (55–74%): صورة مقبولة مع بعض التأثيرات الطفيفة للإضاءة أو الدقة.',
      pronounced: 'عالية (≥ 75%): صورة أمامية واضحة ومثالية بإضاءة ممتازة وتفاصيل دقيقة.',
    },
    technicalSpecs: {
      regions: 'الوجه كاملًا ومناطقه المقاسة',
      algorithm: 'بوابة جودة + ثقة لكل نتيجة بحسب ظروف الصورة',
      normalization: 'ثقة من 0 إلى 100%',
    },
    clinicalNote:
      'الثقة العالية تعني أن الصورة مناسبة للقياس، ولا تعني يقينًا سريريًا ولا تستبعد أي حالة.',
  },

  pores: {
    key: 'pores',
    title: 'وضوح المسام',
    tag: 'المؤشر البصري للمسام السطحية',
    whatItMeasures:
      'يقدر المؤشر البصري لظهور فوهات المسام الجريبية في منطقة T والأنف والوجنتين.',
    howItIsCalculated:
      'يطبق مرشح انحناء القطع المكافئ الحساس للتجاويف الدقيقة (0.2–0.6 مم) على لوغاريتم السطوع مع طرح تشويش الكاميرا. يتطلب دقة مكانية لا تقل عن 2.8 بكسل/مم لضمان وضوح الأبعاد الفيزيائية للمسام.',
    calculationSteps: [
      'التحقق من تجاوز عتبة الدقة المكانية (> 2.8 بكسل/مم) لضمان إمكانية رصد المسام فيزيائياً.',
      'تطبيق مرشح انحناء القطع المكافئ لرصد التجاويف المجهرية والانخفاضات الداكنة الدقيقة.',
      'فصل الفوهات الجريبية الحقيقية عن ضوضاء الحساس والخشونة السطحية المسطحة.',
      'حساب مؤشر ظهور المسام الإقليمي في الجبهة والأنف والوجنتين.',
      'توليد درجة الظهور من 0 إلى 100 والخريطة الحرارية المكانية للمسام.',
    ],
    scaleMeaning: {
      title: 'مؤشر ظهور المسام (0–100)',
      description: 'الدرجة الأعلى تعني مساماً أكثر اتساعاً ووضوحاً للعين في هذه الصورة.',
      minimal: '0–24 (أدنى حد): مسام دقيقة ومشدودة للغاية وبالكاد تُلحظ بصرياً.',
      mild: '25–49 (خفيف): مسام طبيعية معتادة في ظروف الإضاءة النهارية الطبيعية.',
      moderate: '50–74 (متوسط): مسام متسعة بوضوح في منطقة الجبهة أو الأنف أو الوجنتين.',
      pronounced: '75–100 (واضح): مسام جريبية بارزة وواسعة وظاهرة بشكل جلي.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان',
      algorithm: 'تحليل انحناء القطع المكافئ + مرشح DoG بالقياس الفيزيائي',
      normalization: 'مشروط بالدقة المكانية العالية وطرح ضوضاء حساس الكاميرا',
    },
    clinicalNote:
      'تقدير بصري لمظهر المسام في هذه الصورة. ليس قياساً لقطر المسام الفيزيائي، أو معدل إفراز الدهون، أو مرونة الأنسجة الجريبية.',
  },

  skinType: {
    key: 'skinType',
    title: 'نوع البشرة والدهنية',
    tag: 'تصنيف Glamour AI عبر محولات الرؤية ViT',
    whatItMeasures:
      'يصنف نوع البشرة إلى (جافة، عادية، دهنية) باستخدام محول الرؤية البصري ViT، إلى جانب قياس فيزيائي مستقل لدرجة اللمعان السطحي.',
    howItIsCalculated:
      'يُعالج جلد الوجه المعزول في مصفوفة أبعاد 224×224 بكسل بتطبيع [-1.0، 1.0]. يحلل نموذج محول الرؤية البصري (ViT-Base بـ 85.8 مليون معامل) الأنماط النسيجية لتحديد احتمالات الفئات الثلاث. في الوقت نفسه، تقيس خوارزميات الرؤية الحاسوبية الانعكاس المرآوي المباشر في منطقة T والوجنتين (0–100).',
    calculationSteps: [
      'عزل مساحات جلد الوجه مع استبعاد العينين والحاجبين والشعر والشفاه.',
      'تجهيز الصورة في مصفوفة عائمة [1, 3, 224, 224] بنطاق تطبيع [-1.0, 1.0].',
      'تشغيل نموذج المحول البصري لاستخراج احتمالات الفئات (جافة، عادية، دهنية).',
      'تحديد النوع المرجح بناءً على أعلى نسبة احتمال.',
      'حساب مستقل لدرجة اللمعان الدهني السطحي (0–100) عبر ارتداد الضوء في منطقة T والوجنتين.',
    ],
    scaleMeaning: {
      title: 'تصنيفات نوع البشرة',
      description: 'تصنيف نمطي مستند إلى الخصائص البصرية لنسيج البشرة ولمعانها.',
      minimal: 'جافة (Dry): مظهر غير لامع، نسيج دقيق، وانعدام الانعكاسات الدهنية السطحية.',
      mild: 'عادية (Normal): ترطيب متوازن، نضارة طبيعية معتدلة، وانعدام الزيوت الزائدة.',
      moderate: 'دهنية (Oily): انعكاس سطحي واضح، مسام جريبية نشطة، وبريق دهني بارز.',
      pronounced: 'اللمعان السطحي (0–100): قياس فيزيائي مستقل لدرجة انعكاس الضوء السطحي.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان (نموذج ViT لكامل الوجه + لمعان إقليمي)',
      algorithm: 'تصنيف ViT-Base (85.8M معامل) + خوارزمية ارتداد الضوء المرآوي',
      normalization: 'تطبيع ViT المعياري 0.5 + معايرة إضاءة صلبة العين',
    },
    clinicalNote:
      'تقدير للأنماط الظاهرة في الصورة. تؤثر التغيرات المناخية، والغسيل الحديث للوجه، والمرطبات، والرطوبة الجوية على دهنية السطح مؤقتاً.',
  },

  skinToneUniformity: {
    key: 'skinToneUniformity',
    title: 'درجة وتجانس لون البشرة',
    tag: 'قياس اللون بنظام CIELAB',
    whatItMeasures:
      'يصف لون بشرة وجهك كما قيس في هذه الصورة (فئة زاوية النمط الفردي ITA، وأقرب درجة في مقياس Monk، وزاوية التدرج اللوني) ومدى ثبات هذا اللون بين الجبهة والخدين والأنف والذقن.',
    howItIsCalculated:
      'تُحوَّل بشرة الوجه إلى فضاء الألوان CIELAB (D65) مع استبعاد اللمعان المشبع (RGB ≥ 248) والظلال العميقة (L* ≤ 12). تُحسب زاوية النمط الفردي ITA = (180/π) × arctan((L* − 50)/b*) (Chardon وزملاؤه 1991) وتُصنَّف ضمن فئات Del Bino وزملائه اللونية (فاتحة جدًا إلى داكنة)، وتُعرض زاوية التدرج اللوني كبُعد ثانٍ للون البشرة كما اقترح Thong وزملاؤه (ICCV 2023). وتُحدَّد أقرب درجة في مقياس Monk بحسب المسافة اللونية. ثم تُجمع الفروق اللونية بين المناطق (ΔE*ab) في درجة تجانس من 0 إلى 100 مع مراعاة الإضاءة الجانبية (|ΔL*| > 14). يتأثر اللون المقاس من الصورة بالإضاءة والكاميرا، لذلك فهو ليس تصنيفًا لنوع البشرة (مثل نمط فيتزباتريك الذي يصف استجابة البشرة للشمس).',
    calculationSteps: [
      'استخراج بكسلات الجلد غير المظللة وغير المشبعة عبر الجبهة والوجنتين والأنف والذقن.',
      'حساب وسيط قيم CIELAB (L*, a*, b*) وعينة اللون التمثيلية بصيغة sRGB hex.',
      'حساب زاوية النمط الفردي (ITA) وفئتها اللونية (فاتحة جدًا، فاتحة، متوسطة، حنطية، سمراء، داكنة).',
      'المطابقة الإدراكية مع أقرب درجة من مقياس مونك العالمي لدرجات البشرة (Monk 01 إلى Monk 10).',
      'تحديد المسحة التحتية للبشرة (باردة، محايدة، دافئة) من زاوية التدرج اللوني ونسبة التشبع.',
      'قياس المسافات اللونية الإدراكية بين المناطق مع تعويض أثر الإضاءة الجانبية الموجهة.',
      'تحويل الفروق اللونية بين المناطق إلى درجة تجانس من 0 إلى 100.',
    ],
    scaleMeaning: {
      title: 'مقياس التجانس (0–100)',
      description: 'الدرجة الأعلى تشير إلى تناغم واستقرار لوني أكبر عبر مناطق الوجه المختلفة.',
      minimal: '0–44 (تفاوت موضعي): فروق لونية ملحوظة أو تفاوتات موضعية بين مناطق الوجه.',
      mild: '45–69 (معتدل التجانس): تباينات لونية طبيعية معتادة بين الجبهة والوجنتين والذقن.',
      moderate: '70–89 (متجانس): تناغم لوني قوي وانتقال انسيابي بين ملامح الوجه.',
      pronounced: '90–100 (موحد ومتجانس تماماً): استقرار لوني واستواء لوني استثنائي عبر كامل الوجه.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الوجنة اليسرى، الوجنة اليمنى، الأنف، الذقن',
      algorithm: 'زاوية ITA (Chardon 1991) + زاوية التدرج اللوني (Thong 2023) + مسافات CIELAB ΔE*ab + أقرب درجة Monk',
      normalization: 'تحويل أسي للفروق اللونية بين المناطق إلى 0–100 (غير مُتحقق منه سريريًا)',
    },
    clinicalNote:
      'تقييم بصري موضوعي لمظهر ولون البشرة واتساق التصبغ في الصورة. ليس تشخيصاً طبياً لاضطرابات التصبغ، أو الكلف، أو البهاق.',
  },

  acne: {
    key: 'acne',
    title: 'البقع وتقدير حب الشباب',
    tag: 'تعداد الآفات وتدريج هياشي السريري',
    whatItMeasures:
      'يعد البقع ذات النبرة الحمراء والداكنة عبر مناطق الوجه ويقدر مستوى الشدة استناداً إلى شرائح تعداد هياشي السريرية.',
    howItIsCalculated:
      'يدمج كاشف الشوائب متعدد المقاييس مع معايير تدريج حب الشباب بالعد (Hayashi Grading). يقيم عدد البقع الحمراء الملتهبة في الجبهة والوجنتين والذقن ويصنفها إلى 4 مستويات (المستوى 0 إلى 3).',
    calculationSteps: [
      'مسح كافة مناطق الوجه التشريحية لرصد البقع البؤرية ذات التباين الأحمر أو الداكن.',
      'تعداد البقع ذات النبرة الحمراء المشابهة للالتهاب في كل منطقة.',
      'تصنيف التعداد وفق شرائح هياشي (المستوى 0: أدنى حد، 1: خفيف، 2: متوسط، 3: شديد).',
      'تحديد سقف لثقة التقدير (60% على الأكثر)، لأن عدّ البقع من صورة واحدة تقريبي.',
    ],
    scaleMeaning: {
      title: 'مستويات الشدة التقديرية',
      description: 'مستند إلى عتبات تعداد البقع الحمراء الملتهبة الظاهرة.',
      minimal: 'المستوى 0 (منعدم أو أدنى حد): 0–5 بقع حمراء ظاهرة.',
      mild: 'المستوى 1 (خفيف): 6–20 بقعة حمراء ظاهرة.',
      moderate: 'المستوى 2 (متوسط): 21–50 بقعة حمراء ظاهرة.',
      pronounced: 'المستوى 3 (شديد): أكثر من 50 بقعة حمراء ظاهرة.',
    },
    technicalSpecs: {
      regions: 'الجبهة، الأنف، الوجنتان، الذقن، الفك',
      algorithm: 'مُدرج شرائح تعداد هياشي + كشف النقط الغاوسية',
      normalization: 'معايرة حسب مساحة الوجه الفيزيائية',
    },
    clinicalNote:
      'تقدير تجريبي من صورة واحدة. البقع ذات النبرة الحمراء ليست دائماً حب شباب، وهذا التقدير ليس درجة طبية أو تشخيصاً سريرياً.',
  },

  skinAge: {
    key: 'skinAge',
    title: 'تقدير عمر مظهر البشرة',
    tag: 'المدى العمري البصري بالذكاء الاصطناعي',
    whatItMeasures:
      'يقدر المدى العمري الظاهري لمظهر الوجه في هذه الصورة بناءً على الملامح والخطوط ومظهر نسيج الجلد.',
    howItIsCalculated:
      'يستخدم نموذج محول الرؤية البصري (ViT-B/16) المدرب على قاعدة بيانات FairFace المتوازنة عرقياً (CC BY 4.0)، والتي تصنف الوجوه إلى 9 فئات عمرية بناءً على أنماط التقدير البشري المعتادة عبر مجموعات عرقية متنوعة.',
    calculationSteps: [
      'قص مربع من الوجه مركزه أسفل العينين مباشرة، مستوٍ على خط العينين، وتصغيره إلى 224×224.',
      'تشغيل نموذج FairFace ViT لإنتاج مصفوفة التوزيع الاحتمالي للفئات العمرية التسع.',
      'تطبيق دالة سوفت ماكس لاستخراج النسب المئوية الدقيقة لكل فئة عمرية.',
      'تحديد المدى العمري الأكثر ترجيحاً مع نسبة ثقة النموذج.',
    ],
    scaleMeaning: {
      title: 'الفئات العمرية للنموذج',
      description: 'يقيس الاحتمالية عبر 9 فئات (0–2، 3–9، 10–19، 20–29، 30–39، 40–49، 50–59، 60–69، 70+).',
      minimal: 'فئات الشباب: 10–19، 20–29',
      mild: 'فئات النضج: 30–39، 40–49',
      moderate: 'فئات الوقار: 50–59، 60–69',
      pronounced: 'الفئة المتقدمة: 70+',
    },
    technicalSpecs: {
      regions: 'قصاصة الوجه الكاملة (224×224)',
      algorithm: 'تصنيف الأعمار FairFace ViT-B/16',
      normalization: 'مدرب على مجموعة FairFace المتوازنة عبر سبع مجموعات عرقية',
    },
    clinicalNote:
      'تقدير تقريبي للمظهر في هذه الصورة تحديداً، وليس عمرك الزمني الحقيقي ولا مقياساً لصحة الجلد البيولوجية.',
  },
};

export function getMetricExplanation(key: ExplainingMetricKey, locale: Locale = 'en'): MetricExplanation {
  const dict = locale === 'ar' ? EXPLANATIONS_AR : EXPLANATIONS_EN;
  return dict[key] ?? dict.pigmentation;
}

