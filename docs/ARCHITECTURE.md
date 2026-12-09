# Architecture

SkinScan by Dr Maher is a single Next.js application: a small client-side flow and
one analysis API. All computer vision runs on our own server — no image is
sent to any third-party service.

```
Browser                                    Server (Node.js, /api/skin-scan)
───────                                    ───────────────────────────────────────────
Landing → tips + consent                   rate limit (per IP hash) → size/type checks
  → camera (oval guide) or upload          → concurrency slot → deadline
  → resize ≤ 2560 px, re-encode JPEG       → lib/vision-v5 (pipeline below)
    (drops EXIF/GPS metadata)              → JSON: scores, confidence, explanations,
  → POST multipart "image"  ───────────▶     region outlines  (Cache-Control: no-store)
  ◀─────────────── results / retake advice  image bytes are discarded after the request
```

## Pipeline: Dr Maher Vision AI v5.5 (`lib/vision-v5/`)

v5.5 (methodology 5.5.0) adds the guided face scan to v5.0; see
[Multiple photos (v5.5)](#multiple-photos-v55) below. The pipeline for the
front photo is unchanged.

v5 (methodology 5.0.0, December 2026) is a new engine written from scratch;
it shares no measurement code with v4. The API serves v5. The v4 engine
(`lib/skin-analysis/`) stays in the repository, unused by the API, for
comparison (`npm run evaluate -- --engine v4`) and rollback; see ADR-019.

```
DECODE (decode.ts)
   │  magic-byte sniff, pixel limit read from the header before decoding, EXIF
   │  orientation, alpha on white, Lanczos downscale to ≤ 2560 px, sRGB
FACE DETECTION (face-models.ts: detectFaces)
   │  MediaPipe BlazeFace short-range on the letterboxed photo (centre-crop fallback),
   │  weighted NMS; no face → retake
478 LANDMARKS (face-models.ts: faceMesh)
   │  MediaPipe Face Mesh V2, two passes (detector box, then the mesh's own box);
   │  presence < 0.5 → retake
CANONICAL FACE FRAME (frame.ts)
   │  eyes level, ≤ 320 px between the irises (≈ 5.1 px/mm at the 63 mm mean),
   │  1.4 IOD either side, 1.3 above and 2.3 below the eyes
FACE PARSING VETO (face-models.ts: parseFace → anatomy.ts)
   │  MediaPipe Selfie Multiclass only removes hair, accessories, clothes, background;
   │  it never decides on its own what is skin
ANATOMY (anatomy.ts)
   │  nine non-overlapping regions from the landmarks (forehead, nose, cheeks, chin,
   │  under-eye bands, jaw sides); eyes, brows, lips and nostrils excluded with margins
SKIN OPTICS (optics.ts)
   │  eye-white white balance → surface reflection removed per pixel (dichromatic
   │  model) → optical densities → melanin / hemoglobin / shading unmixing → shading
   │  left in the colour maps measured on this face and removed
QUALITY GATE (quality.ts)
   │  face count, size, framing, pose, eyewear, exposure, colour, sharpness, lighting
   │  balance, filters/heavy edits, occlusion → retake advice; otherwise quality factors
MEASUREMENTS (measure.ts)
   │  pigmentation (local melanin excess), redness (local hemoglobin excess), texture
   │  (0.15–0.9 mm shading relief, noise-corrected), blemishes (scale-space spots),
   │  shine (visible highlights), under-eye darkness (vs. the upper cheek)
CALIBRATION & CONFIDENCE (calibration.ts)
   │  five anchors per metric → 0–100; confidence = base × photo-condition factors ×
   │  coverage; < 0.40 withheld with the main reason; spots also withheld on
   │  heavily JPEG-compressed photos (8×8 blocks look like marks)
REPORT (index.ts, render.ts, text.ts, age.ts)
   │  bilingual explanations, region outlines, heat maps, spot list and experimental
   │  count grade, apparent age (FairFace), photo notes
```

`index.ts` runs the stages in order, yields to the event loop between them
and checks the scan deadline after each.

### Module responsibilities

| File | Responsibility |
|---|---|
| `version.ts` | Engine name and methodology version |
| `decode.ts` | Safe decoding and format sniffing; `SUPPORTED_MIME_TYPES` |
| `errors.ts` | `ScanError`, retake reasons and bilingual messages |
| `models.ts` | ONNX Runtime sessions; SHA-256 check against `models/manifest.json` |
| `face-models.ts` | Pre/post-processing of the detector, the mesh, the face parser |
| `topology.ts` | Landmark indices (eyes, lids, brows, lips, nose, oval) |
| `raster.ts` | Image planes, affine maps, blurs, masks, robust statistics, noise estimate |
| `frame.ts` | Canonical face frame |
| `anatomy.ts` | Regions, feature exclusions and the measurable skin mask |
| `optics.ts` | White balance, surface reflection, melanin / hemoglobin / shading maps |
| `quality.ts` | Quality gate, expression and pose, quality factors |
| `measure.ts` | The six measurements and spot detection |
| `calibration.ts` | Anchors, bands, confidence and withholding |
| `render.ts` | Region outlines and heat maps in photo coordinates |
| `age.ts` | Apparent age range (optional model) |
| `text.ts` | English and Arabic wording |
| `face-core.ts`, `geometry.ts` | Pure detector/mesh maths and pose, shared with the browser guide (no sharp, no onnxruntime-node) |
| `mesh-map.ts` | Delaunay triangulation of the landmarks; which way each triangle faces; mapping a point between photos |
| `multiview.ts` | v5.5: reading the side photos and combining them with the front photo |

### Multiple photos (v5.5)

```
browser (components/FaceScan.tsx, lib/client/face-tracker.ts, face-guide.ts)
   │  onnxruntime-web (WASM) + BlazeFace + Face Mesh on ≤ 480 px frames;
   │  one tip at a time; auto-capture after 0.9 s (front) / 0.6 s (sides) held still;
   │  square crop 2.2 × face, ≤ 1600 px, mirrored as seen, JPEG ≤ 1.2 MB
   ▼
POST /api/skin-scan   image = front, side = up to 2 (total ≤ SKIN_SCAN_MAX_UPLOAD_MB)
   │
FRONT PHOTO: the v5.0 pipeline, unchanged
   │
SIDE PHOTOS (multiview.ts, one after the other, each skipped 6 s before the deadline)
   │  decode → detect → mesh → frame (scale from the forehead-to-nose height,
   │  not the turned eyes) → regions → optics → quality → judgeSide:
   │  18–55° turned, pitch ≤ 25°, no blocking quality issue, smile within 0.4
   │  of the front photo's, near cheek ≥ 35 % visible, one photo per side
   ▼
COMBINE
   │  landmark triangles of the front photo link the photos (same skin point
   │  in every photo); each triangle's facing (cos) per photo
   │  colour + texture: each side photo is first tied to the front through
   │  forehead, chin and nose (gain within ×2, else left out for that
   │  measurement); per region, weights cos² × area, side photos only where
   │  cos ≥ 0.5; the front value shifts by fused − front face-wide mean
   │  shine, under-eye: front photo only
   │  spots: matched within 4 mm; strength = mean over the photos that saw
   │  the place (a miss counts as 1); a faint spot (< 2) found once but
   │  seen clearly by two photos is dropped; side-only spots are added
   ▼
SCORE + REPORT as v5.0, with a note "Measured from three/two photos"
```

The browser and server use the same model files and the same landmark
maths (`face-core.ts`, `geometry.ts`), so "turned 22°" means the same in the
guide and in `judgeSide`. The guide asks for 22–45°, inside the server's
18–55°.

### Replacing or adding a model

A model is three things: the file in `models/`, its entry (with SHA-256) in
`models/manifest.json`, and the code in `lib/vision-v5/face-models.ts` (or
`age.ts`) that prepares its input and reads its output. To swap one, update
the file and manifest (`npm run verify-models`), adapt that code to the new
input size, normalisation and outputs, then run `npm test` and
`npm run evaluate` and compare with docs/TESTING.md.

Adding a metric: a function in `measure.ts` returning a `Measurement` (raw
value in a documented unit, per-pixel map, per-region values, coverage), its
anchors and confidence profile in `calibration.ts`, wording in `text.ts`,
then an evaluation with a construct check — and removal if it is not stable.

## API

`POST /api/skin-scan` — `multipart/form-data` with one field `image`
(JPEG, PNG or WebP; ≤ 8 MB by default).

Success (200):

```json
{
  "success": true,
  "scanId": "uuid",
  "createdAt": "2026-10-09T10:00:00.000Z",
  "analysis": {
    "pigmentation": { "score": 37, "band": "mild", "confidence": 0.7, "confidenceLabel": "moderate",
                      "explanation": "A few small areas were slightly darker…", "regions": ["cheekR", "forehead"] },
    "redness":      { "score": 46, "band": "mild", "confidence": 0.82, "confidenceLabel": "high", "explanation": "…" },
    "texture":      { "score": 30, "band": "mild", "confidence": 0.74, "confidenceLabel": "moderate", "explanation": "…" },
    "blemishes":    { "score": 3,  "band": "minimal", "confidence": 0.53, "confidenceLabel": "low", "explanation": "…" },
    "shine":        { "score": 19, "band": "minimal", "confidence": 0.49, "confidenceLabel": "low", "explanation": "…" },
    "underEye":     { "score": null, "band": null, "confidence": 0.23, "confidenceLabel": "insufficient", "explanation": "…" }
  },
  "overallConfidence": 0.58,
  "imageQuality": { "acceptable": true, "notes": ["One side of your face was more brightly lit than the other."] },
  "regions": [{ "region": "forehead", "points": [[0.31, 0.22], …] }],
  "engine": "Dr Maher Vision AI v5.5",
  "methodologyVersion": "5.5.0",
  "views": { "photos": 3 }
}
```

Failure: `{ "success": false, "error": { "code", "message" },
"imageQuality"?: { "acceptable": false, "issues": [{ "code", "message" }] } }`

| Status | Code | When |
|---|---|---|
| 400 | `invalid_request` | No image / not multipart |
| 413 | `file_too_large` | Upload or pixel count over the limit |
| 415 | `unsupported_type` | Not a real JPEG/PNG/WebP (checked by content, not name) |
| 422 | `image_unreadable` | Corrupt image |
| 200 | `image_quality` | Analysis ran but the photo needs a retake (`success: false`, `imageQuality.acceptable: false`, `issues` explain how) |
| 429 | `rate_limited` | Too many scans from one client (`Retry-After`) |
| 503 | `busy` | All analysis slots in use (`Retry-After`) |
| 504 | `timeout` | Over the time budget |
| 500 | `analysis_failed` | Unexpected error (details only in server logs) |

`GET /api/health` loads and verifies the models (deployment readiness check).

Model names and internal measurements are deliberately not part of the API.

## Additional sections of the response

v5 fills these optional sections itself (no separate extension modules):

| Section | v5 | Source |
|---|---|---|
| `acne` | spot list (2–5.6 mm, red or dark), counts per region, experimental count grade (`SKINSCAN_ACNE_LESIONS`, on by default) | `measure.ts: detectSpots`, `index.ts` |
| `skinAge` | apparent age range when `SKINSCAN_SKIN_AGE` is on and the model is installed | `age.ts` (FairFace ViT-B/16) |
| `heatmaps` | redness, pigmentation, texture, shine (only for reported scores) | `render.ts` |
| `landmarks` | 478 points, normalised to the photo | `index.ts` |
| `analysisQuality` | limitations shown with the results | `text.ts` |
| `pores`, `skinToneUniformity`, `dermFoundation`, `regionsV3`, `v3`, `skinType` | not produced by v5 (the UI hides what is absent) | — |

The count grade places the number of red-toned spots per half face on the
Hayashi bands (≤ 5, 6–20, 21–50, > 50) with counting uncertainty; its
confidence is capped at "moderate" and it is labelled experimental. It is
withheld whenever the blemish score is withheld.

### Response additions (all optional, additive)

```json
"acne": {
  "status": "ok", "method": "heuristic_spot_detection",
  "lesionCandidateCount": 4, "redToneCount": 0, "darkToneCount": 4,
  "lesions": [{ "x": 0.41, "y": 0.22, "r": 0.004, "tone": "dark", "region": "forehead" }],
  "regionalSummary": { "forehead": { "count": 3, "visible": true }, "jawL": { "count": 0, "visible": false } },
  "severity": { "status": "ok", "label": "level0", "method": "count_grader", "confidence": 0.5, "…": "…" },
  "explanation": "…", "limitations": ["…"]
},
"analysisQuality": { "imageQuality": "acceptable", "limitations": ["…"] }
```

Statuses: `ok`, `insufficient_quality`, `disabled`, `not_configured`,
`failed` (`not_run` for Derm Foundation when switched off). Values are `null`
whenever they were not computed — never defaults. Embeddings, model paths and
model names are never returned.

## Product check (`/products`)

Barcode scanner and ingredient descriptions, separate from the photo
pipeline: `components/{ProductScanApp,BarcodeScanner,ProductResult}.tsx`,
`lib/products/*`, `POST /api/product-lookup` (Open Beauty Facts by barcode,
then the bundled Egyptian pharmacy listing `data/eg-products.json`),
`POST /api/product-search` (name search in that listing), cited ingredient
table. Contract, data source, licence and rules:
[PRODUCT_SCAN.md](PRODUCT_SCAN.md).

## Security

- Uploads: content-length pre-check, `multipart/form-data` only, declared type
  allow-list, magic-byte sniffing, sharp `limitInputPixels` (decompression
  bombs) and `failOn: 'error'`; no SVG, no file is ever written to disk or
  executed.
- Rate limiting (hashed client IP, sliding window) and a per-instance
  concurrency cap; cooperative deadline.
- Responses `Cache-Control: no-store`; errors never contain stack traces.
- Security headers on every route (CSP in production, `X-Frame-Options:
  DENY`, `nosniff`, `Permissions-Policy: camera=(self)`, HSTS). The CSP
  allows `'wasm-unsafe-eval'` for the self-hosted barcode reader.
- Model files are checksum-verified before loading.

## Patient sign-in (shared with drmahermahmoud.com)

Scans require a signed-in clinic patient (`SKINSCAN_REQUIRE_AUTH`, default
on). SkinScan has no accounts, passwords or database of its own:

```
"Sign in" ─▶ drmahermahmoud.com/login?next=<this page>   (email + password, reCAPTCHA)
          └▶ drmahermahmoud.com/api/auth/google?next=…    (Google)
   └─ the clinic website sets its patient_session cookie for .drmahermahmoud.com
      and redirects back ─▶ skinscan.drmahermahmoud.com/?scan=1 ─▶ photo step
```

- `lib/auth.ts` reads the session token (x-patient-session header, else the
  cookie) and checks it with the clinic website's `GET /api/auth/me`. Only the
  patient's name and email are kept, to greet them in the header.
- `POST /api/auth/logout` revokes the session on the clinic website and
  removes the cookie (the shared copy and any older host-only copy).
- `GET /api/auth/me` tells the page who is signed in and whether sign-in is
  required.
- Requirements on the clinic website: it must accept absolute `next` URLs on
  `*.drmahermahmoud.com` and set the cookie with `Domain=.drmahermahmoud.com`.
  Locally (localhost) the shared cookie cannot exist, so run with
  `SKINSCAN_REQUIRE_AUTH=false`.

## Languages

English at `/`, Arabic (right-to-left) at `/ar` — same convention as
drmahermahmoud.com. `app/(en)` and `app/ar` are two root layouts (each sets
`<html lang dir>`); unknown URLs use `app/global-not-found.tsx`.
Interface text is in `lib/messages.ts`; every sentence the analysis returns
(explanations, retake guidance, notes, limitations) is in
`lib/skin-analysis/text.ts` and selected by the request's `locale`
(`?locale=ar` or a `locale` form field). Scores never depend on the language.

## Maintenance (503) and missing pages (404)

SkinScan follows the clinic website's maintenance switch — the admin
panel's site lock, published at `https://www.drmahermahmoud.com/api/site/status`.
`proxy.ts` asks for it (cached like the clinic site: 10 s fresh, 30 s
stale-while-refreshing, fails open) and, while it is on, redirects every
page to `/503` (`/ar/503` for Arabic pages). The API and the 503 pages are
never redirected; on the 503 page every navigation link points back to it.

Unknown URLs reach `app/(en)/[...missing]` or `app/ar/[...missing]`, which
return a 404 with the clinic-style page in that language
(`components/StatusPage.tsx`, shared with the 503 page).

## Downloadable report

"Download report" builds a PDF in the browser (`lib/client/report.ts`):
pages are drawn on a canvas — so Arabic shaping and right-to-left layout are
handled by the browser — and wrapped by a small PDF writer
(`lib/client/report-pdf.ts`). Nothing is uploaded.

## Future: saving results (not implemented)

```
Scan ─▶ "Save to my account" (optional) ─▶ POST results (scores +
methodologyVersion, never the photo unless the patient explicitly consents)
to a patient-records API ─▶ patient dashboard
```

Seams prepared for this:

- `ScanSuccess` already carries `scanId`, `createdAt` and
  `methodologyVersion`, so stored results remain interpretable after
  re-calibration.
- `NEXT_PUBLIC_API_BASE_URL` allows the API to live on another host.
- The rate limiter and concurrency cap are isolated (`lib/rate-limit.ts`,
  `lib/concurrency.ts`) so they can be backed by Redis when the main site's
  infrastructure is used.
- Saving should be a separate endpoint called after the user opts in; the
  analysis endpoint should stay storage-free.
