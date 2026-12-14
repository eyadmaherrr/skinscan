# Testing and validation

This document describes how the scan is tested, what the latest evaluation
showed, and what has **not** been validated. No claim of clinical accuracy is
made: there is no ground-truth dataset of dermatologist-rated photos yet.

## 1. Automated tests (`npm test`)

`tests/*.test.ts` (Node's built-in test runner via tsx): **239 tests in 69
suites, all passing** (13 December 2026, hair engine speed-up; 232 in 69 at
the Rosheta pop-up and account linking, 227 in 67 at the plain-language hair report, 222 in 66 at hair engine 1.2, 211 in 62 at hair engine 1.1, 190 in 56 at engine 5.5 on 10 December, 152 in 45 at v5.0, 102
in 35 at v4.0).

Hair engine 1.1 (12 December 2026) adds `tests/hair-ai-microscope.test.ts`:
synthetic versions of what real USB-microscope frames showed — a shiny shaft
with a reflection stripe is one hair of its full width; a 22 px shaft is
found whole; pieces of one hair are joined across a gap but never at an
opening or side by side; 640 × 480 passes resolution when hairs are wide;
reflections along shafts are not glare; hair lying flat is told from parted
hair; spots inside hair are dropped; a ring-lit (brighter middle) clean
scalp shows no scale; scalp lit almost white withholds scale and colour with
the reason. `tests/scope-meter.test.ts` covers the microscope view's live
checks (light too bright or dark, hair covering the scalp, focus meter). The
real frames themselves are not in the repo (a person's scalp); the
before/after on them is in `docs/HAIR_AI.md` and is re-run with
`npx tsx scripts/evaluate-hair-real.ts test-data/hair-scope/<session>`.

Hair engine 1.2 (12 December 2026) adds, in the same file: a grey hair (a
light grainy band with dark edges) is one hair of its full width; two thin
hairs with skin between them stay two; a grey hair against a dark hair is
two hairs at their own widths; a dark hair traced twice is joined but a
shallow crossing is not; a scrap inside a wide hair is absorbed; a speck
over the middle of a grey hair is not an opening; trace ends cut by the
picture edge make no unit; focus is judged on the hairs' edges (sharp hairs
pass, the same blurred fail, and glints on a blurred frame no longer pass
it); openings and units need bare scalp around them (none on hair lying
flat). `tests/scope-meter.test.ts` adds that the live focus score ignores
the light level and glints.

The plain-language patient report (13 December 2026) adds
`tests/hair-plain.test.ts`: it runs the engine (in pixels, with a field of
view, and on a scalp lit almost white) and checks that every result gets a
plain title, an everyday value or a plain "not measured", an explanation and
Arabic, with no technical words (a*, coefficient, px); numbers become words
("about a quarter"); a doctor's own wording is kept; reports published
before results carried their key are still read. The report itself was
checked in the browser with sample results (English on a computer, Arabic on
a phone); not yet with a real published report.

`tests/hair-raster.test.ts` (13 December 2026, hair engine speed-up): each
rewritten image function (blur, grey opening, dilate, percentile, median,
fallback sharpness, `hypot2`) gives exactly the numbers of the plain version
it replaced, on random images, odd sizes (1-pixel lines, windows wider than
the image) and many ties. Also run by hand, not in the suite: the whole
engine, old and new, on 25 real microscope frames and one 2048 × 1536 photo
gave byte-identical results (docs/HAIR_AI.md, Speed).

`tests/hair-rosheta.test.ts` (13 December 2026): a hair prescription's
e-signature hash equals the website's (reference value computed with the
website's own `lib/rosheta/signing.ts`); only Rosheta's writer accounts with
a verified email may sign; the pop-up's one "how to use it" line keeps up to
240 characters; clinic emails are masked in New report's search; automatic
linking picks the one record on a verified phone and never chooses between
several. The pop-up and the patient's sheet were checked in the browser with
sample data; signing, the account search and linking need the database and
were not run here.

Engine 5.5 (the guided face scan) has `tests/multiview.test.ts`: the
landmark triangulation, which way each triangle faces and mapping a point
between photos; combining region values (front alone gives the front's
values; oblique side views are ignored; a side photo that reads the same
skin more than ×2 differently is left out); the side-photo rules (turn,
quality, expression, covered cheek) and the side photo's scale; spots
(confirmed, dropped when faint and not found again, kept when clear, added
from a side photo, unchanged where a side photo saw the skin obliquely);
the live guide's rules (one tip at a time, turn direction, crop); and, on
the reference portrait, that unusable side photos leave exactly the
one-photo result. `tests/api.test.ts` checks that the route takes at most
two side photos, checks their type and the size of all photos together,
and analyses the front photo alone when a side photo is unusable.

Engine 5.0 has its own file, `tests/vision-v5.test.ts`:

- calibration maps each anchor to 0/25/50/75/100 and never decreases;
  bands and confidence labels; results are withheld (with a reason) instead
  of guessed when resolution, coverage or the eyes do not allow a result;
- skin optics on synthetic skin: a shadow is not read as pigment or
  redness, a brown spot is read as melanin, a small highlight is removed
  before colour is measured;
- on a reference portrait (skipped unless `test-data/` was downloaded): the
  documented response, identical results for the same photo, similar
  results for the mirrored photo, and the region rules (under-eye band
  0.06–0.26 IOD below the lid, cheeks below it and above the mouth corners);
- the gate asks for a retake when there is no face and refuses files that
  are not images whatever their name says.

`tests/api.test.ts` runs the API route on engine 5.0 and checks that the
v4-only sections (uniformity, pores, skin type, zones, Derm Foundation) are
absent. The v4.0 tests below still run against `lib/skin-analysis/`, which
stays in the repository. Among them:

- colour conversion (CIELAB extremes, redness/yellowness signs, ITA ordering);
- calibration is monotonic and bounded for every metric; band edges;
- confidence drops with image quality; unmeasurable metrics are never scored;
- image format sniffing (JPEG/PNG/WebP accepted; SVG, PDF, fake PNG refused);
- filters, robust statistics, noise-gain bounds, fold suppression;
- **measurement regions** (`region-alignment.test.ts`): the under-eye band is
  a real band below the lower lid and the cheeks start below it and stop at
  the mouth corners. This test fails on the v3.0–v3.5 geometry;
- **anatomical zones** (`v3-pipeline.test.ts`): zone scores come only from
  the face-wide evidence, are never more confident than the face-wide
  result, are withheld whenever it is withheld, and are never labelled
  "calibrated";
- rate limiting, sign-in, site lock, SEO routes, report, i18n;
- **product check** (`products.test.ts`, `product-api.test.ts`, added
  1 November 2026; 122 tests in total then): barcode check digits and UPC-E,
  the ingredient table (every entry sourced, whole-name matching, titanium
  dioxide / zinc oxide only in sunscreens, nothing described without an
  ingredient list) and the lookup route against a local stand-in for Open
  Beauty Facts (sign-in, not found, only the barcode sent, cache, photos
  only from the database's image host, database down). 15 November 2026
  (141 tests in total): Egyptian products — Arabic spellings, "+" lists,
  barcodes only the Egyptian listing knows, Open Beauty Facts name with
  Egyptian ingredients, Egyptian answers while OBF is down, lookup by id,
  English and Arabic name search;
- API: missing image (400), non-multipart (400), disguised file (415),
  unsupported declared type (415), blank image → retake advice with no stack
  trace, and a real frontal photo analysed **deterministically** (identical
  output twice).

## 2. Evaluation harness (`npm run evaluate`)

`scripts/evaluate.ts` runs the full pipeline on reference photos
(`npx tsx scripts/fetch-test-images.ts` downloads them into the git-ignored
`test-data/` folder) and on synthetic variants of every accepted photo. It
reports quality-gate decisions, results by skin-tone group, stability,
construct checks (core metrics and extensions), determinism and the
analysis time of accepted photos. Subjects are reported only as S1…S19.
It runs engine 5.0 by default; `--engine v4` runs the previous engine on
the same photos and variants for comparison (`--only id1,id2` limits the
photos). About 15 minutes for v5 on the development machine.

### Reference set

19 photos from Wikimedia Commons, all public domain (official US government
portraits) or CC0, chosen to cover a range of skin tones, ages and sexes plus
deliberate failure cases (multiple faces, no face, turned heads, glasses,
sunglasses, heavily edited portraits, harsh side lighting). Attribution is
saved in `test-data/reference/CREDITS.json`. Photos of real people are never
committed.

### Synthetic variants (per accepted photo)

| Variant | Simulates | Expected |
|---|---|---|
| mirror, rescale 85%, re-encode q80 | harmless changes | accept, scores stable |
| mild sensor noise, JPEG q30 | cheap camera, heavy compression | accept |
| mild blur (0.6% of IOD) | slight focus miss | accept (lower texture confidence) |
| strong blur (3.5% of IOD) | out of focus / motion | reject: blurry |
| 40% exposure | dim room | accept |
| 4% exposure + noise | very dark | reject: too dark |
| 4× exposure | overexposed / flash | reject: too bright |
| one-sided darkening to 15% | harsh side light | reject: uneven lighting |
| edge-preserving smoothing | beauty filter | reject: filter |
| greyscale | B&W filter | reject: not colour |
| face shrunk to 50 px IOD | too far away | reject: too small |
| face at 110 px IOD | low-resolution camera | accept (texture withheld) |
| 15° rotation | tilted head | accept (corrected by alignment) |
| cut through the nose | half face | reject |
| photo duplicated side by side | two people | reject: multiple faces |
| six red 3 mm spots on the cheeks | blemishes | blemish score must rise |
| twenty red 2–3 mm spots on cheeks and chin | acne-like marks | spot candidates must rise |
| red 22 mm areas on both cheeks | redness | redness score must rise |
| two brown 10 mm patches | pigmentation | pigmentation must rise, uniformity must fall |

Synthetic noise uses a fixed-seed generator, so every run is reproducible.

## 3. Latest results: v5.0 (5 December 2026)

Engine 5.0 (`lib/vision-v5/`, methodology 5.0.0) was run with the same
harness (`npx tsx scripts/evaluate.ts --engine v5`, output in the
git-ignored `test-data/eval/report-v5.json`) on the same 19 reference photos
and 22 synthetic variants of each accepted photo. The v4.0 figures below are
from the 28 October 2026 run (`test-data/eval/run-v4.log`, same photos and
variants). Every photo gave identical output when analysed twice.

### Quality gate decisions (v5.0)

| Condition | Expected | v5.0 | v4.0 |
|---|---|---|---|
| frontal reference photos | accept | 9/9 | 9/9 |
| 10 failure-case originals (S4–S6, S8, S14–S19) | reject | 10/10 | 10/10 |
| mirror, rescale 85 %, re-encode q80, mild noise, JPEG q30, mild blur, 40 % exposure, low resolution, 15° rotation | accept | 9/9 each | 9/9 each |
| strong blur, very dark, overexposed, side light, greyscale, tiny face, half face, two faces | reject with the right reason | 9/9 each | 9/9 each |
| beauty filter | reject: filter_detected | **9/9** | 7/9 |
| red spots, acne-like marks, brown patch, red area | accept | 9/9 each | 9/9 each |

S4 (a group photo with small faces) is reported as "no face", as in v4.0.

### Results by skin-tone group (v5.0, accepted originals)

Score (confidence); "—" = withheld. ITA° is computed from the white-balanced
diffuse skin, for this table only.

| Subject | ITA° group | Overall | Pigmentation | Redness | Texture | Blemishes | Shine | Under-eye |
|---|---|---|---|---|---|---|---|---|
| S1 | very light | 0.67 | 35 (0.75) | 7 (0.83) | 36 (0.47) | 5 (0.79) | 42 (0.74) | 0 (0.45) |
| S2 | light | 0.69 | 36 (0.72) | 14 (0.80) | 43 (0.64) | 10 (0.79) | 51 (0.74) | 0 (0.45) |
| S3 | brown | 0.70 | 28 (0.75) | 4 (0.83) | 38 (0.64) | 26 (0.79) | 39 (0.74) | 0 (0.45) |
| S7 | brown | 0.69 | 20 (0.74) | 2 (0.82) | 46 (0.64) | 0 (0.79) | 29 (0.73) | 14 (0.44) |
| S9 | tan | 0.69 | 26 (0.74) | 1 (0.82) | 26 (0.64) | 5 (0.79) | 38 (0.73) | 51 (0.44) |
| S10 | tan | 0.51 | 21 (0.58) | 11 (0.61) | — (0.30) | 7 (0.69) | 63 (0.44) | 0 (0.42) |
| S11 | tan | 0.68 | 60 (0.73) | 10 (0.81) | 38 (0.63) | 1 (0.78) | 43 (0.71) | 55 (0.43) |
| S12 | tan | 0.63 | 27 (0.63) | 8 (0.78) | 26 (0.54) | 1 (0.67) | 37 (0.73) | 0 (0.44) |
| S13 | tan | 0.46 | 52 (0.49) | 12 (0.53) | 49 (0.42) | 20 (0.64) | 62 (0.41) | — (0.25) |

Compared with v4.0 on the same photos:

- **Pigmentation is measured on 9/9 faces** (v4.0: 2/9, withheld on the
  rest because every reference photo is a broad smile). **Under-eye darkness
  on 8/9** (v4.0: 0/9).
- **Redness no longer reads ordinary faces as red**: 1–14 (all minimal)
  where v4.0 gave 33–86, with four of nine faces "moderate" or
  "pronounced". v5 measures redness against the person's surrounding skin
  in hemoglobin density, so warm light and the warm tint of shadows do not
  count.
- **Overall confidence** 0.46–0.70 (v4.0: 0.35–0.56).
- Texture is withheld on 1/9 (S10, resolution; v4.0: 4/9).

### Stability (v5.0; mean / max absolute score change vs. original)

| Change | Pigmentation | Redness | Texture | Blemishes | Shine | Under-eye |
|---|---|---|---|---|---|---|
| mirror | 2.2 / 5 | 0.2 / 1 | 1.3 / 4 | 3.3 / 8 | 2.4 / 8 | 2.3 / 12 |
| rescale 85 % | 1.2 / 4 | 0.3 / 1 | 2.3 / 6 | 5.3 / 16 | 1.1 / 2 | 0.1 / 1 |
| re-encode q80 | 1.2 / 3 | 0.7 / 3 | 3.9 / 13 | 6.2 / 20 | 1.4 / 6 | 0.3 / 1 |
| mild noise | 1.2 / 5 | 0.6 / 2 | 7.1 / 12 | 4.1 / 16 | 1.1 / 4 | 0.0 / 0 |
| JPEG q30 | 7.8 / 20 | 3.9 / 9 | 6.0 / 9 | withheld 9/9 | 3.8 / 6 | 0.8 / 4 |
| mild blur | 2.8 / 6 | 0.3 / 1 | 11.4 / 15 | 5.8 / 14 | 2.6 / 7 | 0.4 / 2 |
| 40 % exposure | 2.1 / 5 | 1.4 / 5 | 3.1 / 5 | 7.6 / 19 | 3.4 / 17 | 0.6 / 3 |
| 15° rotation | 1.6 / 4 | 0.6 / 2 | 2.9 / 6 | 3.1 / 8 | 1.1 / 3 | 0.6 / 4 |
| low resolution | withheld | 0.4 / 2 | withheld | withheld | 2.0 / 4 | withheld |

Redness and shine are steadier than in v4.0 (v4.0 did not measure under-eye
darkness). Pigmentation is steadier under rescaling and compression (JPEG
q30 mean 7.8 vs 11.5, max 20 in both) and similar otherwise, but v4.0
measured it on only two faces. Texture reacts more to noise, re-encoding and
blur than v4.0 did (v4.0 withheld texture under mild blur). **Blemishes are
the least stable metric**, and less stable than in v4.0 (mean 1.4–3.1, max
≤ 8), which counted fewer, stronger spots: a spot near the detection
threshold can appear or disappear with re-compression. Two changes
reduced this during development (from mean / max 9.9 / 22 under mild noise
and 33 / 58 under JPEG q30): a spot counts in proportion to how far it is
above the threshold (`min(1, strength − 1)`), and the blemish score is
withheld on heavily compressed photos (block-edge ratio > 1.75), where 8×8
JPEG blocks look like small marks.

### Construct checks (score change after synthetic edits)

| Edit | Metric | v5.0 mean change (increased in) | v4.0 |
|---|---|---|---|
| six red 3 mm spots on the cheeks | blemishes | **+21.4** (8/9) | +13.6 (8/8) |
| red 22 mm areas on both cheeks | redness | **+9.1** (9/9) | +2.9 (8/9) |
| two brown 10 mm patches | pigmentation | **−0.9 (1/9)** | +17.5 (2/2 measured) |
| twenty red 2–3 mm acne-like marks | spot candidates / red-toned | +6.1 / +6.2 (9/9) | — |

**The brown-patch check fails in v5.0.** Debugging (`test-data/v5/try-construct.ts`)
showed the added patch does reach the melanin map, but in an uncontrolled
photo that map also carries 5–16 units of lighting and sheen variation at
5–20 mm, so the face's own robust floor (2.5 × spread) rises above a patch
this faint and broad. Narrowing the shadow-fold mask (2 mm scale) stopped it
cutting out the patch, which was necessary but not sufficient. Small dark
spots are found (as blemishes); faint patches about 1 cm and larger are not.
This is listed under limitations and in the public explanation.

### Extensions (v5.0)

| | Result |
|---|---|
| Apparent age (FairFace) | ranges 20–29 to 30–49, probability 0.69–0.90; lower end moves by 0–10 years (one age bin) with mirror, rescaling, re-encoding or JPEG q30, not with noise, darkening or rotation |
| Spot candidates | 0–10 per ordinary face; mean / max change 1.0–2.3 / 3–5 with harmless changes; withheld under JPEG q30 |
| Acne count grade | level0 on all nine faces (P(level ≥ 1) 0–0.09); acne-like marks raise it by 0.28 on average (9/9) |
| Skin-tone uniformity, pores, skin type, zones | not produced by v5 |

### Analysis time (accepted reference photos, this machine)

1.6–9.1 s, median **4.5 s** (server limit `SKIN_SCAN_TIMEOUT_MS`, default
25 s). v4.0: median ≈ 4.6 s, maximum 6.9 s.

## 3b. Earlier results: v4.0 compared with v3.5 (28 October 2026)

Both versions were run with the same harness, on the same machine, one after
the other (methodology 4.0.0 vs the shipped 3.5.0; 19 reference photos and
22 synthetic variants of each accepted photo). Every photo gave identical
output when analysed twice, in both versions.

### What changed in 4.0, and why

| Problem found in v3.5 | Evidence | Fix in 4.0 |
|---|---|---|
| The measurement regions validated in the October 2026 evaluation had been replaced by raw landmark contours: cheeks reaching up to the eyes and including the nasolabial fold and smile crease, an under-eye band reduced to a sliver on the lash line, a small chin | debug overlays; one ordinary portrait newly rejected as "uneven lighting" (the shadowed fold inside the cheek region); weak construct responses below | October geometry restored (`regions.ts`) and guarded by a test |
| The 27 anatomical zones were scored by a separate, simplified engine that ran *before* exposure correction, ignored expression/lighting confidence (confidence floored at 0.30), still measured pores, and labelled the results "calibrated" | `features-v3/engine.ts` | engine deleted; zones are summarised from each metric's own evidence with its confidence and withheld with it (`aggregation-v3.ts`, docs/SCORING.md) |
| Up to 25.8 s per scan (the server limit is 25 s) | timings below | no duplicate zone engine, faster filters, analysis capped at 320 px eye distance (≈ 5.1 px/mm, inside the calibrated range) |
| Skin-tone uniformity rated every face "variable" and did not react to added brown patches | extension table below | switched off by default (`SKINSCAN_SKIN_TONE_UNIFORMITY`) until reworked |
| Public pages claimed calibration "across all Fitzpatrick phototypes I–VI", ITA-adapted redness thresholds, hydration measurement and an overhead-light check — none of which exist | `lib/content/pages-content.ts` vs this document §4 | copy corrected (English and Arabic) |

### Quality gate decisions

| Condition | Expected | v3.5 | v4.0 |
|---|---|---|---|
| original (frontal reference photos) | accept | 8/9 | **9/9** |
| problem originals (no face, several faces, turned heads, glasses, edits, side light) | reject for the right reason | 10/10 | 10/10 |
| mirror / rescale / re-encode / jpeg q30 / blur mild / dark mild / low resolution / rotated 15° | accept | all | all |
| noise_mild | accept | 7/8 | **9/9** |
| blur_strong, dark_severe, overexposed, greyscale, tiny_face, half_face, two_faces | reject | all | all |
| side_light | reject: uneven_lighting | 7/8 | **9/9** |
| beauty_filter | reject: filter_detected | 6/8 | 7/9 |

(v3.5 accepted only 8 of the 9 reference portraits, so its variant counts are out of 8.)

### Results by skin-tone group (v4.0, accepted originals)

Values in brackets are confidences; "—" means withheld (confidence below 0.40).

| Subject | ITA° group | Overall confidence | pigmentation | redness | texture | blemishes | shine | underEye |
|---|---|---|---|---|---|---|---|---|
| S1 | very light (ITA > 55°) | 0.53 | 15 (0.49) | 48 (0.83) | — (0.39) | 0 (0.59) | 33 (0.57) | — (0.32) |
| S2 | very light (ITA > 55°) | 0.50 | — (0.34) | 58 (0.81) | 22 (0.50) | 0 (0.63) | 35 (0.54) | — (0.20) |
| S3 | intermediate (28–41°) | 0.51 | — (0.34) | 54 (0.79) | 46 (0.53) | 17 (0.64) | 43 (0.55) | — (0.19) |
| S7 | tan (10–28°) | 0.56 | 5 (0.47) | 36 (0.86) | 54 (0.50) | 11 (0.65) | 13 (0.59) | — (0.31) |
| S9 | tan (10–28°) | 0.53 | — (0.35) | 35 (0.82) | 35 (0.50) | 10 (0.64) | 35 (0.55) | — (0.31) |
| S10 | light (41–55°) | 0.50 | — (0.40) | 85 (0.86) | — (0.33) | 29 (0.58) | 39 (0.59) | — (0.22) |
| S11 | light (41–55°) | 0.43 | — (0.25) | 46 (0.67) | 30 (0.52) | 3 (0.53) | 41 (0.49) | — (0.14) |
| S12 | intermediate (28–41°) | 0.40 | — (0.27) | 33 (0.72) | — (0.29) | 12 (0.49) | 40 (0.47) | — (0.16) |
| S13 | intermediate (28–41°) | 0.35 | — (0.21) | 86 (0.54) | — (0.39) | 44 (0.40) | 55 (0.43) | — (0.11) |

These are the values of the October 2026 evaluation (same geometry) within
rounding, as expected: the core metrics were not changed.

### Construct checks (score change after synthetic edits)

| Edit | Metric | v3.5 | v4.0 |
|---|---|---|---|
| red_spots | blemishes | +7.8 (8/8 increased) | **+13.6** (8/8) |
| brown_patch | pigmentation | +5.3 (3/3) | **+17.5** (2/2) |
| red_area | redness | +2.6 (8/8) | +2.9 (8/9) |
| acne_like | spot candidates | +12.8 (8/8) | +11.7 (9/9) |
| brown_patch | skin-tone unevenness | −0.13 (0/8) | −0.11 (0/9) — fails |

Restoring the regions roughly doubled the response of blemishes and
pigmentation to real changes. The pigmentation counts are small because it
is withheld on smiling photos (below).

### Stability (v4.0; mean / max absolute score change vs. original)

| Change | pigmentation | redness | texture | blemishes | shine | underEye |
|---|---|---|---|---|---|---|
| mirror | 2.0 / 2 | 1.7 / 3 | 0.6 / 1 | 2.4 / 8 | 2.9 / 7 | n/a |
| rescale_85 | 6.5 / 12 | 0.8 / 1 | 0.6 / 2 | 1.5 / 3 | 2.2 / 8 | n/a |
| reencode_q80 | 2.5 / 4 | 0.8 / 2 | 0.8 / 2 | 2.0 / 7 | 2.0 / 5 | n/a |
| noise_mild | 1.5 / 2 | 0.6 / 1 | 3.2 / 4 | 1.4 / 6 | 1.0 / 4 | n/a |
| jpeg_q30 | 11.5 / 20 | 2.8 / 5 | 0.8 / 2 | 3.1 / 8 | 3.9 / 14 | n/a |
| blur_mild | 1.0 / 1 | 0.8 / 3 | n/a | 2.0 / 4 | 2.9 / 6 | n/a |
| dark_mild | 3.0 / 6 | 2.4 / 7 | 0.6 / 1 | 1.8 / 6 | 1.3 / 3 | n/a |
| rotated_15 | 3.0 / 6 | 0.6 / 2 | 2.0 / 4 | 2.6 / 6 | 1.4 / 5 | n/a |
| low_resolution | 5.0 / 9 | 1.0 / 2 | n/a | 1.2 / 6 | 6.3 / 13 | n/a |

Compared with v3.5, blemishes are steadier (max change 3 / 4 / 6 instead of
10 / 10 / 10 under rescaling, mild blur and low resolution); the other
metrics are within a couple of points of v3.5. Pigmentation (measured on only
2 photos here) moves up to 20 points under JPEG quality 30: block artefacts
look like small pigment spots. It is stable at quality 50 and above
(checked separately: 15 → 11 → 8 → 35 for quality 100/80/50/30 on S1), and
the app always re-encodes uploads at quality 0.85–0.92, so this only
affects photos that were already heavily compressed before upload.

### Extensions (v4.0)

| Subject | Apparent age (span, p) | Skin-tone uniformity (score, band) | Spot candidates (red) |
|---|---|---|---|
| S1 | 20–29 (0.75) | 20 (variable) | 0 (0) |
| S2 | 20–29 (0.66) | 24 (variable) | 0 (0) |
| S3 | 20–39 (0.89) | 16 (variable) | 1 (0) |
| S7 | 30–39 (0.60) | 15 (variable) | 0 (0) |
| S9 | 20–29 (0.69) | 15 (variable) | 0 (0) |
| S10 | 30–49 (0.83) | 8 (variable) | 5 (0) |
| S11 | 20–29 (0.75) | 16 (variable) | 1 (1) |
| S12 | 30–49 (0.79) | 20 (variable) | 0 (0) |
| S13 | 30–49 (0.78) | 12 (variable) | 3 (0) |

- **Skin-tone uniformity** (evaluated here for the first time) rated all nine
  ordinary portraits "variable" (8–24 / 100) and did not change when brown
  patches were added (0/9). It is stable (≤ 3 points) only because it barely
  responds to the skin. It is **off by default since v4.0** and must be
  reworked and re-evaluated before it is shown again.
- **Apparent age** keeps its range under harmless changes except at range
  boundaries (a 10-year jump in at most one photo per change); it is shown as
  a range with the model's probability.
- **Spot candidates** rise for every photo with added acne-like marks (+11.7,
  9/9) and change by ≤ 6 under harmless changes.

### Analysis time (accepted photos, same machine)

| | median | max |
|---|---|---|
| v3.5 | ≈ 9.9 s | **25.8 s** (over the 25 s server limit) |
| v4.0 | 4.6 s | 6.9 s |

(Earlier versions of this document quoted the median over all photos,
including rejected ones that stop early; the harness now reports accepted
photos only.)

### Reading these results

- **Quality gate:** every good reference photo is accepted again and every
  problem photo is rejected for the right reason. Misses: the synthetic
  beauty filter on two photos (one below the 3 px/mm needed to judge fine
  detail, where texture is withheld anyway).
- **Withheld metrics:** every reference portrait shows a broad smile
  (smile score 0.65–1.0), and smiling folds the cheeks, so pigmentation is
  withheld on 7 of 9, under-eye darkness on all 9 and texture on 4. The smile
  detector correctly scores closed-mouth faces 0 (checked with
  `scripts/expression-check.ts` on the rejected neutral portraits), so these
  penalties should not apply to the neutral-expression photos the app asks
  for — but **no accepted neutral-expression photo exists in this set**, so
  that has not been measured.
- **Redness:** two ordinary portraits score "pronounced" (85, 86). The
  calibration places the highest values of this small studio set around
  75–85 by design (docs/SCORING.md); it is provisional until expert ratings
  exist.

### Earlier evaluation (9 October 2026, methodology 2.0)

The first evaluation found and led to fixes for: exposure-dependent colour
scores (eye-white normalisation), shading counted as pigmentation
(shading-invariant ratio, fold suppression), lighting-dependent shine
(highlight-robust reference), noise inflating texture on darker/dimmer
images (noise correction), an over-strict lighting gate, missed thin-framed
glasses, and an unstable pore metric (removed). Its region geometry is the
one restored in v4.0.

## 3c. Three photos: v5.5 (10 December 2026)

`npm run evaluate-multiview` (`scripts/evaluate-multiview.ts`, about 25
minutes) makes a left and a right view of every accepted reference photo by
turning the head 40° (`turnFace` in `scripts/evaluate-multiview-lib.ts`: the
head as a cylinder, the Face Mesh re-projected) and analyses front + sides.
**These side views are synthetic**: they test the mechanics (photos
accepted, lined up, combined; front-only unchanged), not colour or texture
values, which the warp smears. Real phone captures are still needed.

- **Front photo alone:** identical to v5.0 for all 9 accepted subjects
  (scores equal, raw values within 0.0015). The 10 photos v5.0 rejects are
  skipped.
- **Side photos used:** 16 of 18; one left out for quality (S1), one for
  the angle (S10). Turns read −23° to −31° and +18° to +27°.
- **Ties to the front** (forehead, chin, nose): pigmentation was left out
  for 7 of 16 side photos (the synthetic warp changes the forehead's
  reading); redness and texture for 1 each. The gains used were 0.56–1.87
  (redness) and 0.60–1.29 (texture): the synthetic views differ in
  sharpness and light, as real ones will.
- **Scores, one photo → three photos** (9 subjects): pigmentation within
  ±3 for 7 (S12 +7, S13 −5); redness within ±4; texture −6 to +7;
  blemishes equal or lower (e.g. 10 → 2, 26 → 18, 20 → 13), because faint
  spots found once are checked in the side photos.
- **Painted red spots** (same spots in all three views): the blemish score
  rises +10 to +47 with one photo and +11 to +28 with three (S13: −12 and
  −8 in both). Spots confirmed in several photos: up to 7 per subject.
- **Stability** (mean / max absolute score change after a perturbation of
  every photo; one photo vs three):

| Perturbation | Pigmentation | Redness | Texture | Blemishes | Shine | Under-eye |
|---|---|---|---|---|---|---|
| JPEG q80 | 1.2/3 → 2.1/4 | 0.7/3 → 0.8/4 | 3.9/13 → 3.9/10 | **6.2/20 → 4.0/10** | 1.4/6 → 1.4/6 | 0.3/1 → 0.3/1 |
| Mild noise | 2.2/7 → 2.8/7 | 0.6/1 → 0.6/3 | 6.8/11 → 8.0/18 | **8.8/16 → 1.9/6** | 1.2/5 → 1.2/5 | 0.1/1 → 0.1/1 |
| Mild darkening | 2.1/5 → 3.7/7 | 1.4/5 → 1.4/4 | 3.1/5 → 4.0/7 | **7.6/19 → 4.1/16** | 3.4/17 → 3.4/17 | 0.6/3 → 0.6/3 |

  Blemishes become much more stable; pigmentation and texture a little
  less (each side photo adds its own noise).
- **Time** (reference photos up to 2560 px, this machine): one photo median
  4.7 s (max 10.4 s), three photos median 13.6 s (max 29.7 s). Guided-scan
  photos are ≤ 1600 px crops: a three-photo scan through the browser took
  8.8 s on the dev server. The server limit is `SKIN_SCAN_TIMEOUT_MS`
  (35 s); side photos are skipped when less than 6 s remain.

Browser check (dev server, the browser pane with stand-in camera frames of
a reference subject): the guide loads in 1.6 s (detector 44 ms, mesh ≈ 50 ms
per frame), finds the face, gives tips, captures all three photos, shows
them in the preview, and the result says "Measured from three photos"
(server log: 2 side photos sent, 2 used). The live camera itself could not
be used there.

## 4. Skin-tone fairness

Design measures (see docs/SCORING.md):

- No threshold in the quality gate depends on skin brightness: exposure is
  judged from clipping, the eye whites and sensor noise; lighting balance
  from luminance *ratios*.
- Colour metrics are relative to the person's own skin; texture uses
  relative contrast with the camera-noise contribution removed (noise is
  relatively larger on darker skin). In v5 every colour measurement is the
  excess over the surrounding skin beyond a floor set by this photo's noise
  and this face's own variability, in melanin / hemoglobin optical density,
  so no threshold refers to a skin-tone norm.
- The segmenter, whose model card reports lower accuracy on the darkest
  Monk tones (IoU 68% vs 77%), is only used to *veto* non-skin pixels; the
  analysed regions come from the landmark model (skin-tone error spread
  2.49–2.90% of IOD on its model card).
- ITA° is computed only to slice evaluation results — never for scoring.

What the evaluation shows and does not show: the accepted reference photos
cover the very light, light, intermediate and tan ITA° groups (2–3 photos
each) with similar acceptance and confidence levels, but **no accepted photo
falls in the brown or dark groups**: the darkest-skinned subjects in the set
were rejected for reasons unrelated to skin tone (a heavily edited portrait,
a turned head, harsh one-sided lighting). Fairness across the full range of
skin tones is therefore **not yet demonstrated** and is the first priority for
the next evaluation round (below). (v4.0 re-ran this check: same groups,
same conclusion. The public pages no longer claim otherwise.)

v5.0 (December 2026): ITA° is now computed from white-balanced diffuse skin,
which places two accepted subjects (S3, S7) in the brown group (−30° to
10°); their results and confidence are in line with the others (§3). No
accepted subject falls in the dark group (< −30°), so the conclusion above
stands: fairness across the full range is **not yet demonstrated**.

## 5. Known limitations

- **Faint, broad brown patches (v5.0):** low-contrast patches about 1 cm
  and larger are not captured: the melanin map of an uncontrolled photo
  varies as much at that scale with lighting and sheen (§3, construct
  checks). Small dark spots are found.
- **Redness is local (v5.0):** redness that stands out from the surrounding
  skin is measured; redness spread evenly across the whole face is not.
- **Spot counts are coarse (v5.0):** borderline spots come and go with
  re-compression (blemishes mean change up to 7.6, max 20); spots are
  withheld on heavily compressed photos.
- **Stubble (v5.0):** detection of beard stubble is conservative; a light
  stubble can be read as small dark spots or texture on the chin and jaw.
- **Expression:** smiling creases the cheeks; folds look like darker or
  rougher skin. Pigmentation, texture and under-eye confidence are reduced
  when a smile is detected. All reference portraits were smiling, so the
  metrics have not been evaluated on neutral faces.
- **Studio portraits only:** the reference photos are professional portraits;
  phone selfies (wide-angle distortion, HDR processing, beauty modes) still
  need to be tested.
- **Calibration is provisional** (small set, no expert ratings).
- **Beauty-filter detection** needs ≥ 2.6 px/mm of face detail (v5.0); on
  very low-resolution photos smoothing filters can pass undetected (texture
  is then withheld for low resolution anyway). Heavily JPEG-compressed photos
  are not called "filtered" (compression also removes fine detail); their
  spots are withheld instead.
- **Shine** depends on the light source; **under-eye darkness** cannot be
  separated from overhead shadows — both start from a lower confidence
  (v5.0 base 0.78 and 0.82; capped at moderate in v4.0), and under-eye
  confidence falls with uneven light and smiling.
- **Group photos with small faces** are reported as "no face" rather than
  "multiple faces" (the detector is tuned for selfie-distance faces).
- **Pore visibility was removed** after evaluation: it changed by up to 17
  points with mild camera noise and ±15 with compression or rotation.
- **Heavily compressed photos:** JPEG block artefacts at quality ~30 move
  pigmentation by up to 20 points (§3; mean 7.8 in v5.0). Uploads from the app are re-encoded
  at quality 0.85–0.92, so this needs a photo that was already heavily
  compressed (for example forwarded several times through messaging apps).
- **Skin-tone uniformity is off** (§3b): it did not respond to added pigment
  patches and rated every reference face "variable". v5.0 does not produce
  it, nor pores, skin type or zones.
- **Zones (v4.0 only) are noisier than the face-wide scores:** a zone summarises 20–500 mm²
  of skin, so one highlight or spot can move it a lot (for example a
  specular highlight on the nose tip gives that zone a shine score of 100).
  Zone confidence is reduced for small zones, but zone scores are best read
  as "where", not "how much".

## 6. Next steps before relying on the scores

1. Collect consented scans made with this tool (neutral expression, phone
   cameras, all Fitzpatrick / Monk groups, several lighting conditions).
2. Have the clinic's dermatologists rate the same photos (e.g. visible
   redness, pigmentation, texture on a 0–4 scale) and compute agreement
   (Spearman correlation, Bland–Altman) per metric and per skin-tone group.
3. Re-fit the calibration anchors on that data; remove or rework any metric
   that does not agree with expert ratings or differs systematically between
   skin-tone groups.
4. Repeat-scan reliability: the same person, minutes apart, same and
   different lighting (intra-class correlation).
5. Add neutral-expression, phone-camera photos to the reference set (public
   domain or consented): every accepted reference photo today is a broad
   smile, which hides how pigmentation and under-eye darkness behave on the
   photos the app actually asks for.
