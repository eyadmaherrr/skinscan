# Hair image analysis engine (`lib/hair-ai/`)

**Dr Maher Hair Vision 1.0** (`drmaher-hair-cv@1.0.0`) proposes measurements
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
   glare, scalp visibility and obstruction. Failing images are refused with
   the reason. A doctor may analyse anyway with a written reason; the result
   is then marked `forced` and its findings limited.
2. **Hair shafts** (`shafts.ts`): multi-scale Frangi ridge filter for dark
   lines → mask → Zhang–Suen skeleton → branch graph. Branches continuing
   straight through a junction form one hair (crossing hairs); branches that
   fan out are separate hairs. Width = full width at half depth of the
   intensity profile across the shaft, median along the hair (sub-pixel).
3. **Openings and units** (`follicles.ts`): scale-normalised Hessian blob
   detection keeps round spots and rejects lines. Dark spots are "dark
   openings"; lighter yellowish ones are "yellow-dot-like". Units are hairs
   whose visible ends meet at one point. A hair whose exit point is not
   visible is not assigned (not guessed).
4. **Scalp surface** (`scalp.ts`): CIELAB a*/b* on scalp-only pixels,
   focal redness share, white/yellow scale-like patches, redness around
   openings.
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

## Limitations (shown with every result)

- Validated **only on synthetic images** (`tests/hair-ai.test.ts`,
  `tests/helpers/hair-synthetic.ts`: known hair positions, widths, crossings
  and blur). It has **not** been evaluated on real patient images.
- Light, grey, white and very fine hairs, heavy overlap, hairs entering or
  leaving the frame, and gel or styling residue can be miscounted.
- Colour values depend on the device's light and white balance; compare only
  images from the same device and settings.
- Quality thresholds were tuned on synthetic images and are conservative.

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
