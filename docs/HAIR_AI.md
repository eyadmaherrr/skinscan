# Hair image analysis engine (`lib/hair-ai/`)

**Dr Maher Hair Vision 1.1** (`drmaher-hair-cv@1.1.0`) proposes measurements
from a scalp image for a doctor to review. It is deterministic image
analysis written for this project. It contains **no trained model** and no
third-party dataset, and **it does not diagnose**: every value it produces
starts as an AI proposal (`review = 'proposed'`) that a doctor must accept,
edit or reject. Only accepted or doctor-written values can reach a patient.

## Why no trained model (December 2026)

Before writing the engine we looked for a trichoscopy model or dataset that
could be used in a commercial clinic product.

| Candidate | What it is | Licence as found | Decision |
|---|---|---|---|
| `openhairstack/follicle-fu-v0.1` (Hugging Face) | YOLO-based follicular-unit detector; trained on 688 trichoscopic images (Roboflow Universe `ranaudio/hair-follicle-detection-gjgak`) | Card text says Apache-2.0 (only as plain text, not as card metadata). Data: CC BY 4.0. The companion `scalp-analyzer` repo has no LICENSE file (404). | **Not used.** The card limits intended use to research, benchmarking, education and browser demos, and excludes clinical use. The licence was not verifiable for the code and the YOLO training framework is not named (Ultralytics YOLO is AGPL-3.0 unless an enterprise licence is held). The dataset's provenance and patient consent can't be checked. And it detects units only, with no shafts or thickness. |
| `openhairstack/scalp-analyzer(-web)` | Demo app around the model above | README: Apache-2.0 code, CC BY 4.0 data/docs | Not used (same model, same limits). |
| `mvvershinin/trihology` | Desktop density/thickness tool for USB microscope images | MIT; bundled dependencies keep their own licences | Not used: desktop stack, dependencies not reviewed, no validation data. |
| D-Net / R-Net follicle papers (e.g. PMC9631273) | Published deep-learning methods for androgenetic alopecia trichoscopy | Articles CC BY-NC 4.0; image data not released | Methods only; no usable data or weights. |
| CT2Hair | 3D hair modelling | CC BY-NC 4.0 | Irrelevant and non-commercial. |

Non-commercial material is not integrated (owner's brief). If the clinic
later licenses a dataset or model, or trains one on its own consented
images, it can replace this engine behind the same interface.

## Interface

`HairAnalysisEngine.analyze(StandardImage, { force?, deadlineMs? })` →
`HairAnalysisResult` (`lib/hair-ai/types.ts`). Callers never see the
algorithms; the API stores the result in `hair_analyses`,
`hair_detections` and `hair_findings`. Capture sources (upload, browser
camera, phone session, future device adapters) produce only a standard image
plus an optional field of view in millimetres.

## Method

1. **Quality gate** (`quality.ts`): optical field (dermoscopes show a dark
   circular border), sharpness (top 0.5% gradient magnitude), exposure,
   glare (clipped patches after a grey opening, so the reflection along shiny
   shafts is not glare), resolution (passes when hairs are ≥ 4 px wide even
   below 640 px: a microscope at 640 × 480 is not penalised for its pixel
   count), scalp visibility (share of the field that is smooth, light skin:
   hair lying flat over the scalp fails even where few pixels are dark) and
   obstruction. Failing images are refused with the reason. A doctor may
   analyse anyway with a written reason; the result is then marked `forced`
   and its findings limited.
2. **Hair shafts** (`shafts.ts`): a grey opening first removes the light's
   reflection stripe from shiny shafts (radius ≈ 1 px per 480 px of the short
   side), then a multi-scale Frangi ridge filter for dark lines (σ 1–7.5 px;
   7.5 for thick shafts at high magnification) → mask (darker than a local
   window that grows with the responding scale, so a 20 px shaft is kept
   whole, not just its edges) → Zhang–Suen skeleton → branch graph. Branches
   continuing straight through a junction form one hair (crossing hairs);
   branches that fan out are separate hairs. Pieces of one hair broken by a
   crossing hair or a reflection are joined across a short gap when their
   ends face each other in line (never at an opening). Traces with no
   cross-section darker than their sides, and pieces shorter than three
   widths, are dropped. Width = full width at half depth of the intensity
   profile across the shaft, median along the hair (sub-pixel).
3. **Openings and units** (`follicles.ts`): scale-normalised Hessian blob
   detection keeps round spots and rejects lines. Spots whose surrounding
   ring is mostly hair, or whose ring away from traced hairs is not smooth
   skin, are dropped (on hair lying flat, gaps between shiny shafts look like
   round spots). Dark spots are "dark openings"; lighter yellowish ones are
   "yellow-dot-like". Units are hairs whose visible ends meet at one point. A
   hair whose exit point is not visible is not assigned (not guessed).
4. **Scalp surface** (`scalp.ts`): CIELAB a*/b* with the reference taken
   from bare-skin pixels only (untraced hair would darken it), focal redness
   share, white/yellow scale-like patches (lighter than the skin *around*
   them, ≥ 3 × 3 px, at least a quarter hair-width squared, a half-width
   band kept clear of shafts), redness around openings. When the skin is lit
   almost white (median L* > 88) scale and colour are **not reported**, with
   the reason and "turn the light down": there is no room for scale to be
   lighter than skin, and colour is washed out.
5. **Findings** (`engine.ts`): counts, coverage, low-coverage areas,
   thickness distribution (relative classes; µm only with a field of
   view), unit composition, openings without hair, scalp observations. Each
   has a bilingual name and value, a confidence, a kind (`observation` or
   `estimate`), its evidence detections, and its limitations. Values whose
   confidence is under `WITHHOLD_BELOW` are not proposed.

**Units.** Without a field of view everything is per image and in pixels
("compare only with images taken the same way"). With a field of view in mm
(doctor-entered, or from a device adapter), widths are given in µm and
density in hairs/cm², labelled as based on the stated field of view.

## Real microscope frames (engine 1.1, 2026-12-12)

The first real images: 360 frames of one person's scalp (the owner's, with
consent) from the clinic's USB microscope (Bysameyee SB-19, ring LED,
640 × 480 through the browser), taken with a capture page that saves a
frame every 250 ms. They stay on the clinic computer in
`test-data/hair-scope/` (git-ignored) and are never committed.
`scripts/evaluate-hair-real.ts <folder>` keeps the sharpest frame of every
10 above the session's median focus (35 frames here), runs them through the
app's own image processing and the engine, and writes overlays and a
summary.

There is **no ground truth**: nobody has annotated these frames, so the
numbers below show what changed, not accuracy. Engine 1.0 → 1.1 on the same
35 frames:

| | 1.0 | 1.1 |
|---|---|---|
| Frames accepted by the quality gate | 31 | 19 (15 frames of hair lying flat now fail scalp visibility and are refused with "part the hair") |
| "Openings without hair", median of accepted frames | 80 | 10.5 |
| Scale share, median of accepted frames | 22.4% | 0.3% (on 11 frames; withheld on 8 frames lit almost white) |
| Visible hair count, median of accepted frames | 136 | 79 |
| Resolution warning (640 × 480) | 35 of 35 | 4 of 35 |
| Time per 640 × 480 frame, median | 0.73 s | 0.90 s (1600 px: 5.4 s; limit 30 s) |

What the 1.0 output looked like on these frames: the scope's LED reflection
on shiny shafts and on bright skin was reported as scale on 12–35% of the
scalp, and dark gaps between shafts of hair lying flat as dozens of "empty
openings". Synthetic cases of each failure are now tests
(`tests/hair-ai-microscope.test.ts`).

Still wrong on these frames: shiny, broad silver shafts are sometimes traced
as two parallel lines (two edges), so hair counts on such frames run high;
sharpness thresholds still pass some soft frames (the frames overlap too much
to retune safely; the microscope view's focus meter and burst capture
address blur at capture instead).

## Limitations (shown with every result)

- Validated on synthetic images (`tests/hair-ai.test.ts`,
  `tests/hair-ai-microscope.test.ts`, `tests/helpers/hair-synthetic.ts`:
  known hair positions, widths, crossings and blur) and inspected, without
  annotations, on real frames from one microscope and one scalp (above). It
  has **not** been measured against doctor annotations.
- Light, grey, white and very fine hairs, heavy overlap, hairs entering or
  leaving the frame, and gel or styling residue can be miscounted.
- Colour values depend on the device's light and white balance; compare only
  images from the same device and settings.
- Quality thresholds were tuned on synthetic images and, for glare,
  resolution and scalp visibility, on one microscope's frames.

## Before clinical reliance (Work Queue)

1. Collect a consented set of clinic images per device (dermatoscope or
   phone attachment), each with the true field of view.
2. Have doctors annotate hairs, widths and units on a sample, with two
   annotators on part of it.
3. Measure the engine against the annotations: count error, width error in
   µm, unit agreement, quality-gate false rejects. Record the results in
   this file and in `docs/TESTING.md`.
4. Re-tune the quality thresholds on those images.
5. Until then the clinic treats all values as proposals, and the UI says so.
