# Scoring methodology (Dr Maher Vision AI v5.5, methodology 5.5.0)

**Read this first:** the scores are *visibility indices* computed from one
photo. They describe how visible a characteristic is in that photo. They
are **not** clinically validated measurements, medical grades or diagnoses,
and no scientifically validated thresholds exist for them. Lighting, camera,
make-up and expression change them.

v5.5 adds the guided face scan (front + both sides); see
[Three photos](#three-photos-v55) at the end. With one photo the scores are
exactly v5.0's.

The engine is in `lib/vision-v5/`. Version 4.0
(`lib/skin-analysis/`) is still in the repository but is not called by the
API; its methodology is in git history (this file before December 2026).

## From pixels to a score

```
photo ──▶ decode (EXIF orientation, ≤ 2560 px) ──▶ BlazeFace ──▶ Face Mesh V2 (478 points)
      ──▶ canonical face frame (≤ 320 px between the eyes, 63 mm IPD = px/mm)
      ──▶ anatomy: 9 regions from the landmarks, segmenter vetoes non-skin pixels
      ──▶ skin optics: white balance from the eye whites, surface reflection removed,
          melanin / hemoglobin / shading maps (optical-density unmixing)
      ──▶ quality gate ──▶ six raw measurements (physical units)
      ──▶ calibration anchors ──▶ 0–100 score + band
      ──▶ confidence (base × one factor per photo condition)
      ──▶ shown only if confidence ≥ 0.40, otherwise "Insufficient confidence"
```

- **Score** 0–100: higher = the characteristic is *more visible*.
- **Band**: 0–24 minimal · 25–49 mild · 50–74 moderate · 75–100 pronounced.
- **Confidence** 0–1, labelled high (≥ 0.75), moderate (≥ 0.55), low
  (≥ 0.40), insufficient (< 0.40 → no score is shown, and the reason is
  given: resolution, coverage, expression, eyes or conditions).
- **Overall analysis confidence** = mean of the six metric confidences, so
  metrics that could not be measured lower it.
- Results are **deterministic**: the same photo always produces the same
  output (checked for every reference photo in the evaluation).

## Principles applied to every metric

1. **Measure skin against itself.** Every colour measurement is the excess
   of a pixel over the person's own surrounding skin, beyond a detection
   floor set by this photo's noise and this face's own variability. No
   threshold depends on skin tone, and the segmenter only removes pixels
   (hair, eyes, lips, accessories), it never decides what is skin colour.
2. **Separate light from skin.** The colour of the light is taken from the
   eye whites (their usual slight warmth is allowed for) and removed. Light
   reflected by the skin's surface (shine, and even faint sheen) is
   separated per pixel with a dichromatic model: the skin's own saturation
   is estimated from the least shiny skin within 3 mm, and the reflection is
   what makes a pixel less saturated than that. Everything below uses the
   diffuse part only.
3. **Work in optical density.** For diffuse light,
   `−ln(rgb_linear) = c_mel·m + c_hb·h + c_shade·s + constant`
   (Tsumura et al., JOSA A 1999; SIGGRAPH 2003). Solving it per pixel gives a
   melanin map (brown pigment), a hemoglobin map (redness) and a shading map
   (relief), each ×100 OD. The shading direction is measured on each face
   (kept within 12° of grey) because camera tone curves tint shadows, and
   whatever part of the colour maps still follows shading at 1.5–25 mm is
   removed on each face. A pigment or red spot does not change the shading
   map, so it is unaffected.
4. **Work in real-world units.** The face is scaled with the inter-ocular
   distance (adult mean 63 mm), so every filter size is in millimetres and
   close and distant photos are measured at the same physical scale. The
   aligned face is analysed at no more than 320 px between the eye centres
   (≈ 5 px/mm).
5. **Withhold rather than guess.** A metric that cannot be measured reliably
   in this photo returns no score and says why.

## Regions

Nine regions are placed from the landmarks (`anatomy.ts`): forehead (above
the raised brow line), nose (along the midline, below the eyes), left and
right under-eye bands (0.06–0.26 IOD below the lower lid), left and right
cheeks (below the under-eye band, outside the nose line, down to the mouth
corners and kept off the nasolabial fold), chin, and left and right jaw.
The multiclass selfie segmenter vetoes hair, eyes, brows, lips, clothing and
accessories inside them; it never adds pixels. Regions covered by hair or
dense stubble (parser hair class, or a dense pattern of small dark dots in
the lower face) are skipped for colour, shine and spots.

## Metrics

| Metric | Raw measurement (unit) | Regions | Anchors (raw value at score 0 / 25 / 50 / 75 / 100) |
|---|---|---|---|
| Uneven pigmentation | Mean melanin excess over a 5 mm local background, beyond the detection floor (×100 OD) | forehead, nose, cheeks, chin | 0 / 0.6 / 1.6 / 3.2 / 5.5 |
| Visible redness | Mean hemoglobin excess over a 10 mm local background, beyond the detection floor (×100 OD) | forehead, nose, cheeks, chin | 0 / 1.5 / 4 / 8 / 14 |
| Skin texture | Noise-corrected RMS of 0.15–0.9 mm shading relief (×100 OD) | forehead, nose, cheeks, chin | 2 / 4 / 6.5 / 9.5 / 14 |
| Visible spots & blemishes | Contrast-weighted spots 2–5.6 mm across per 10 cm² of skin | forehead, nose, cheeks, chin, jaw | 0 / 0.5 / 1.5 / 3.5 / 7 |
| Shine | % of skin with visible highlights, strength-weighted (T-zone 60 %, cheeks 40 %) | forehead, nose, chin, cheeks | 0 / 8 / 20 / 35 / 55 |
| Under-eye darkness | Luminance density, under-eye band − upper cheek, per side, averaged (×100 OD) | under-eyes vs upper cheeks | 0 / 10 / 22 / 35 / 52 |

Scores between anchors are interpolated linearly (`calibration.ts`).

### Detection floor (pigmentation, redness)

`floor = max(absolute, 3 × noise, 2.5 × robust spread)`: the absolute floor
(pigmentation 4, redness 3 ×100 OD), three times the camera noise left after
smoothing, and 2.5 times the robust spread of this face's own excess map.
Only the excess above the floor counts. Pixels at the dark side of a fold or
the lit ridge beside it (shading more than ~10 % away from the skin 2 mm
around) are left out, because colour there is unreliable.

### Uneven pigmentation
Melanin excess over a robust 5 mm background (marks themselves are kept out
of the background, values clipped at 6 so one dark mole cannot dominate),
smoothed 0.3 mm. Captures spots and small patches. Broad low-contrast
patches (about 1 cm and larger) are **not** captured reliably: in an
uncontrolled photo the melanin map carries 5–16 units of lighting and sheen
variation at 5–20 mm, so a patch that faint cannot be separated from it
(see docs/TESTING.md, construct checks).

### Visible redness
Hemoglobin excess over a robust 10 mm background (clip 5), smoothed 0.8 mm.
Redness that stands out from the person's own surrounding skin. Redness
spread evenly over the whole face is not counted: in an uncontrolled photo
the side turned away from the light looks redder too.

### Skin texture
Band-pass (0.15–0.9 mm) of the shading map, mean square over the measured
skin with the top 1 % trimmed, minus the camera-noise power the band-pass
passes (noise estimated on the same map), square root. Spots are masked
(they are colour, not relief) and region edges eroded. Not measured below
2.2 px/mm.

### Visible spots & blemishes
Scale-space blob search on the hemoglobin map (red spots, contrast ≥ 5) and
the melanin map (dark spots, contrast ≥ 6), radii 1.0 / 1.4 / 2.0 / 2.8 mm,
threshold the larger of that contrast and 4× the noise left in the band,
local maxima in space and scale, a roundness test that rejects lines and
folds, overlapping candidates merged. A spot's *strength* is its response
over its threshold; it counts `min(1, strength − 1)`: a mark right at the
threshold counts nothing and one twice as strong counts fully, so
borderline marks that come and go with noise barely move the score. It
cannot tell what a spot is (blemish, mark, mole, freckle).

### Shine
Surface reflection from the optics step, as a share of the pixel's light:
0 below 10 %, rising to full at 30 %. Mean over the T-zone (forehead, nose,
chin) and the cheeks, weighted 60/40. The base confidence is lower (0.78)
because shine depends strongly on the light source.

### Under-eye darkness
Median luminance density of the under-eye band minus that of the top
0.22 IOD of the cheek below it, per side, averaged. The colour maps then
say what made the area darker (pigment, blood or shadow, by contribution to
luminance; "mixed" when none reaches 55 %). Withheld when the eyes are
nearly closed; lowered by smiling and uneven light.

## Confidence (`calibration.ts`)

```
confidence = base × Π factorᵢ        factorᵢ between 1 (no effect) and 1 − weightᵢ
```

| Condition | Measured from | Factor |
|---|---|---|
| resolution | px/mm on the face | 0.35 → 1 across the metric's range (e.g. texture 2.4–4.2 px/mm) |
| coverage | share of the region's skin that was measurable | 0.3 → 1 from 20 % to 60 % |
| expression | smile score from the landmarks | 1 − weight × smile |
| sharpness | fine detail at the eye edges | 1 − weight below 0.3 |
| noise | noise of the shading map | 1 − weight from 2 to 8 |
| clipped | share of skin clipped | 1 − 0.5 from 1 % to 10 % |
| side light | cheek brightness log ratio | 1 − weight from 50 to 135 |
| colour cast | strength of the light's colour | 1 − weight from 0.15 to 0.4 |
| compression | JPEG block-edge ratio | 1 − weight from 1.15 to 1.5 |
| head turn | yaw | 1 − 0.3 from 8° to 20° |
| eyes open (under-eye only) | eye-opening ratio | 0.6 → 1 from 0.12 to 0.22 |

Bases: redness 0.92, pigmentation 0.88, blemishes 0.88, texture 0.86,
under-eye 0.82, shine 0.78. Weights per metric are in `PROFILES`
(`calibration.ts`). A metric is withheld outright when the face is below its
minimum resolution, under 20 % of its skin is measurable, the eyes are
nearly closed (under-eye), or, for spots only, the photo is so compressed
(block-edge ratio > 1.75) that 8×8 JPEG blocks look like marks. When a
result is withheld for low confidence, the condition that cost most is
given as the reason.

## Quality gate (photos are rejected, not scored)

| Check | Rule (`quality.ts`) |
|---|---|
| No face / several faces | BlazeFace; a second face scoring ≥ 0.6 and ≥ 25 % of the main face's area |
| Face too small | < 80 px between the eye centres in the photo |
| Face cut off | more than one face-outline point outside the photo |
| Head angle | yaw > 20° or pitch > 25° |
| Sunglasses / glasses | segmenter accessory class over the eyes with dark eyes / around the eyes (> 4 %) |
| Too bright | > 12 % of the skin clipped |
| Too dark | skin median below sRGB 28, or below 55 with the eyes almost black (median luminance < 0.05) |
| Not a colour photo | mean skin saturation < 0.04 |
| Blurry | fine detail at the eye edges < 0.1 |
| Uneven lighting | cheek brightness log ratio > 135 (one side ≈ 3.9× brighter) |
| Filter / heavy edit | skin fine detail relative to the eyes' < 0.13 (smoothing; not when the photo is heavily JPEG-compressed, block-edge ratio ≥ 1.6) or > 0.75 with low noise (sharpening); only from 2.6 px/mm |
| Face covered | two or more of cheeks, nose and chin less than half visible |
| Not enough skin | < 25 % of the core regions measurable |

None of these thresholds depends on how light or dark the skin is. An
ITA° skin-tone value is computed for the fairness report only and is never
used for scoring.

## Experimental extensions

Reported in separate response sections and labelled *experimental*. They
never change the six scores.

### Spot & acne-like mark candidates (`SKINSCAN_ACNE_LESIONS`)
The spots found for the blemish score (forehead, nose, cheeks, chin, jaw),
with positions and radii for the overlay, red-toned vs darker counts and
per-region counts (regions covered by hair are "not visible", not 0).
Withheld whenever the blemish score is withheld. Not a trained acne
detector: it cannot distinguish blackheads, whiteheads, papules, pustules,
nodules or scars, nor tell acne from freckles or moles.

### Acne severity estimate
Red-toned spots halved to a half-face equivalent and placed on the Hayashi
count bands (mild 0–5, moderate 6–20, severe 21–50, very severe > 50 per
half face; Hayashi et al., J Dermatol 2008), with a log-normal counting
uncertainty (σ 0.45) giving a probability per level. Confidence = blemish
confidence × the winning level's probability, never above 0.6. No image
classifier is used. The engine's count is a rough guide, not a lesion
count by a clinician.

### Estimated skin age (`SKINSCAN_SKIN_AGE`)
FairFace ViT age classifier (balanced across seven ethnic groups) on an
aligned crop of the face; shown as a range with its confidence.

## How the anchors were set

From the accepted reference portraits of the evaluation set
(`npx tsx scripts/evaluate.ts --engine v5`, docs/TESTING.md) so that
ordinary, healthy-looking faces land in minimal–mild and the synthetic marks
the harness adds move scores clearly upward. The calibration is
**provisional**: it must be redone on consented photos taken with the scan
itself, ideally rated by the clinic's dermatologists. Re-calibrating
changes only `CALIBRATION_V5` in `calibration.ts`; bump the methodology
version when doing so.

## Not produced by v5

- **Skin-tone uniformity, pore visibility, skin type, the 27 anatomical
  zones** — v4-only sections; the interface hides them when the engine does
  not return them.
- **Pore size, sebum, hydration, dryness** — not measurable from a normal
  photo.
- **Acne, rosacea, melasma or any condition** — medical diagnoses, out of
  scope.

## Three photos (v5.5)

With the guided face scan the front photo is measured as above, and up to
two side photos (head turned 18–55°) add evidence for the skin they see
face-on. The score is still computed from one raw value per metric with the
same anchors; only the raw value changes:

- **Pigmentation, redness:** per region, the photos' values are averaged
  with weights cos² × area (cos: how squarely that photo faced the region;
  a side photo counts only where cos ≥ 0.5). Each side photo is first scaled
  so that its forehead, chin and nose read as in the front photo; if that
  needs more than ×2 either way, the photos disagree and the side photo is
  left out for that measurement. The front raw value is then shifted by the
  difference between the combined and the front face-wide means.
- **Texture:** the same in relief power (raw²), then back to raw.
- **Blemishes:** spots are matched between photos within 4 mm. A spot's
  strength is the mean over the photos that saw its place clearly (a photo
  that saw it but found nothing counts as the detection threshold, 1). A
  faint spot (strength < 2) found in one photo but seen clearly by two is
  dropped; spots only a side photo found are added. The blemish area also
  counts the cheek skin a side photo measured beyond the front photo.
- **Shine, under-eye:** front photo only (shine depends on the light's
  angle; the under-eye area is seen best straight on).

Scores from three photos are **not directly comparable** with one-photo
scores: blemish scores in particular tend to be lower, because faint
one-photo detections are checked and dropped. Combining was tuned and
checked on synthetic head turns (docs/TESTING.md §3c), not yet on real
phone captures.

