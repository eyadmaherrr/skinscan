# Hair image analysis engine (`lib/hair-ai/`)

**Dr Maher Hair Vision 1.2** (`drmaher-hair-cv@1.2.0`) proposes measurements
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
   circular border), sharpness (on the traced hairs' own edges: steepest
   brightness change across each edge divided by the hair's depth, median
   over up to 600 profiles; pass ≥ 0.38, warn ≥ 0.27. With fewer than 20
   clear profiles: top 0.5% gradient magnitude), exposure,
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
   **Parallel traces** (1.2): a grey or white hair under the ring light is a
   light, grainy band with a thin dark line along each edge, and was traced
   as two thin hairs. Two traces running side by side (within 12°, over at
   least 60% of the shorter) are rebuilt as one hair along their midline
   when both are thin for their separation and the band between them is
   darker than bare skin (marked `pale`); a thin edge beside a dark hair is
   rebuilt as the grey hair next to it; a dark hair traced twice, or a short
   scrap inside a wide hair, is joined into one. Two hairs with skin between
   them are never joined.
3. **Openings and units** (`follicles.ts`): scale-normalised Hessian blob
   detection keeps round spots and rejects lines. Spots whose surrounding
   ring is mostly hair, or whose ring away from traced hairs is not smooth
   skin, are dropped (on hair lying flat, gaps between shiny shafts look like
   round spots). Dark spots are "dark openings"; lighter yellowish ones are
   "yellow-dot-like". Units are hairs whose visible ends meet at one point. A
   hair whose exit point is not visible is not assigned (not guessed).
   Since 1.2 an opening or unit also needs bare scalp around it (hairs grow
   out of skin): on hair lying flat every point is beside a hair and the
   crossings there were counted as dozens of units. Trace ends cut by the
   picture or field edge are not exit points, and a speck over the middle of
   a grey hair is not an opening.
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

## Real microscope frames (engines 1.1 and 1.2, 2026-12-12)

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

### Engine 1.2 (2026-12-12, same frames)

Three faults found by looking at every overlay, each now with synthetic
tests (`tests/hair-ai-microscope.test.ts`, "engine 1.2"):

- **Grey hairs traced as two thin hairs** (their two dark edges). That
  inflated the hair count, the thin share and the thickness spread — the
  signal for miniaturisation. On one frame of grey hairs, side-by-side trace
  pairs went from 43 to 23.
- **Blurred frames passing the focus check.** The light's glints stay sharp
  when the picture is blurred, and the old measure (steepest changes
  anywhere) counted them: 8 plainly blurred frames passed. Focus is now
  judged on the hairs' edges. On all 300 scalp frames it agrees with the old
  measure in general (correlation 0.91) but sets the blurred ones apart;
  thresholds were set by eye on contact sheets of frames sorted by it. The
  microscope view's live focus meter now uses a glint-free measure too
  (`lib/hair/scope-meter.ts`), so its green bar no longer lights on frames
  the engine would refuse as blurred.
- **Crossings on hair lying flat counted as follicular units.** 30–50
  "units" per frame where no exit point is visible, changing by up to 2×
  when the same view moved 6 px.

| On the 17 frames both accept | 1.1 | 1.2 |
|---|---|---|
| Visible hair count, median | 82 | 70 |
| Median shaft width (px) | 6.9 | 8.7 (grey hairs measured at their full width) |
| Thin share, median | 46% | 39% |
| Follicular units, median | 17 | 5 |
| Openings without hair, median | 9 | 5 |
| Frames accepted (of 35) | 19 | 17 (newly refused as blurred: one plainly blurred scalp frame and one ruler frame) |
| Time per 640 × 480 frame, median | 0.85 s | 0.92 s (2048 px: 6.7–7.8 s; limit 30 s) |

**Steadiness.** 24 sharp frames, each also flipped, turned 90°, shifted
6 px and dimmed 10%: the same view should give the same answer. Change in
follicular units: median 3 → 1, worst 10% 8 → 3 (absolute). Hair count,
width and thin share move as much as in 1.1 (median 3–8% relative). The
frames themselves could not be used for this: at 4 frames a second the hand
moved the view between nearly every pair.

Still open: the microscope's default light makes skin almost white, so scale
and redness are withheld on about half of the frames until the light is
turned down; and none of this is measured against annotations.

## Speed (2026-12-13, same results)

The engine's image maths were rewritten for speed with one rule: every
result stays the same number, so nothing a doctor sees changes and the
engine stays version 1.2.

| | Before | After |
|---|---|---|
| 640 × 480 microscope frame (median of 25) | 1.9 s | 0.7 s |
| 2048 × 1536 photo (median of 3) | 13.8 s | 4.5 s |

Measured on the development laptop, the committed engine and the new one
timed alternately in one run on the same frames from the 2026-12-12
session (timings on that laptop swing with load, so only side-by-side runs
compare). The full output of every frame (every hair's points, every
opening, every finding, everything except `durationMs`) hashed the same for
all 25 frames and the large photo.

What changed (`lib/hair-ai/raster.ts` unless named):

- Gaussian blur: rows copied once as padded float64 lines, four pixels
  summed side by side, vertical pass row by row. Each pixel's sum has the
  same terms in the same order.
- Grey opening (min/max filter): van Herk / Gil-Werman running extremes,
  a few comparisons per pixel whatever the radius.
- `dilate`: running counts instead of testing every neighbour.
- `percentile` / `median`: selection (quickselect) instead of sorting.
- `rgbToLab`: sRGB → linear from a 256-entry table (same values, no
  `Math.pow` per channel).
- `hypot2`: V8's own `Math.hypot` steps in plain JavaScript (scaled,
  compensated sum, root), about 2.5× faster; used per pixel in
  `shafts.ts` segmentation.
- `withinDist` / `beyondDist`: distance tests settled on the squared
  distance, with `Math.hypot` only within 1e-12 of the threshold
  (`follicles.ts` spot colour and ring tests).
- `follicles.ts` `discVsRing`: no per-pixel arrays; same sums in the same
  order.
- `shafts.ts`: the skeleton and fine blur are made once per image (the
  tracer runs twice: before and after openings are found); gap bridging
  skips far-apart ends on the squared distance first.
- `quality.ts`: the picture-wide sharpness (used only when too few hair
  edges can be measured) is computed only then, by selection.
- `scalp.ts`: chroma measured only for pixels that pass the lightness tests.

`tests/hair-raster.test.ts` holds each fast function to the plain version it
replaced, with exact equality.

## Engine 1.3 (2026-12-27, first Dino-Lite frames)

The clinic's new microscope (Dino-Lite Basic, 640 × 480) gives greyer, less
glaring pictures than the SB-19. Three frames taken with DinoCapture showed
faults that 1.2 had; there are only three, looked at by eye, without
annotations.

| | 1.2 | 1.3 |
|---|---|---|
| Flakes, share of skin (3 frames) | 0.1 / 0.1 / 0.4% | 5.7 / 14.6 / 15.3% (clear flakes are visible in all three) |
| Dots with no hair | 22 / 72 / 34 | 10 / 11 / 11 |
| Hairs | 47 / 30 / 50 | 49 / 31 / 51 |

- **Flakes** (`scalp.ts`): 1.2 only knew flakes much brighter than the skin.
  At moderate light a flake is a little lighter and clearly less red than
  the skin around it, so that is now tested against the local skin. Not
  used where the skin is bright (L* above 68): there it gave false flakes.
- **Dots with no hair**: skin showing between flakes was counted as an
  empty opening. An opening must now be at least 10 L* darker than the skin
  around it.
- **Two hairs side by side** (`shafts.ts`): in a darker corner, two dark
  hairs were joined into one wide "grey hair" drawn on the skin between
  them. Traces of ordinary hair width with a gap as light as the skin
  outside them now stay two hairs.
- **"0% thin"**: with the width known, thin meant under 30 µm, which at 50×
  is 2.4 pixels, too fine to measure. Below 4 pixels the share is now
  relative to the thickest hairs, and says so.

On 35 frames of the 2026-12-12 session (SB-19) the same 17 were accepted;
medians: hairs 70 → 71, width 8.7 → 8.2 px, thin 39 → 40%, openings with
hair 5 → 4, dots with no hair 5 → 2, flakes 0.3 → 0.3%. Results of 1.2 and
1.3 are therefore not interchangeable for flakes and dots: compare visits
analysed with the same engine.

Still open: out-of-focus hairs and hairs at the edge of the picture are
missed; a hair crossed by others can be cut into pieces.

### Next tuning session

`node scripts/capture-hair-session.mjs`, then http://localhost:3210 in
Chrome: about 1000 photos of one head, by area, at 50× and 200×, with a
ruler at each zoom and one spot repeated (how much results vary by
themselves). It keeps only sharp, steady, new views and can be stopped and
continued. Photos stay in `test-data/hair-scope/` (git-ignored). One head
without doctor annotations tunes the engine to the microscope; it does not
show that its numbers are right (see "Before clinical reliance").

## Limitations (shown with every result)

- Validated on synthetic images (`tests/hair-ai.test.ts`,
  `tests/hair-ai-microscope.test.ts`, `tests/helpers/hair-synthetic.ts`:
  known hair positions, widths, crossings and blur) and inspected, without
  annotations, on real frames from two microscopes (above). It
  has **not** been measured against doctor annotations.
- Light, grey, white and very fine hairs, heavy overlap, hairs entering or
  leaving the frame, and gel or styling residue can be miscounted (grey and
  white hairs under a ring light are read better since 1.2, not perfectly).
- Colour values depend on the device's light and white balance; compare only
  images from the same device and settings.
- Quality thresholds were tuned on synthetic images and, for glare,
  resolution, scalp visibility and hair-edge focus, on one microscope's
  frames.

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
