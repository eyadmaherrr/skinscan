# SkinScan by Dr Maher — Dr. Maher Mahmoud Clinics

An informational, computer-vision based analysis of **visible** skin
characteristics from a facial photo, powered by the clinic's analysis engine
**Dr Maher Vision AI v5.5**. It is not a diagnosis and does not replace an
examination by a dermatologist.

Production URL (planned): **https://skinscan.drmahermahmoud.com**

**Dr Maher Vision AI v5.5** = three open-source Google MediaPipe models
(face detection, 478-point face landmarks, face/hair/skin segmentation;
Apache-2.0), the FairFace apparent-age classifier (Apache-2.0, fetched at
build) + the clinic's own image-quality gate and skin-optics measurement
methods (`lib/vision-v5/`, written from scratch). No model in it was trained
on patient photos; see [docs/AI_SOURCES.md](docs/AI_SOURCES.md). How v5
works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); how it was tested:
[docs/TESTING.md](docs/TESTING.md). The previous engine (v4, `lib/skin-analysis/`)
is still in the repository but no longer called by the API.

**Guided face scan (v5.5).** The camera step is a live, guided selfie: an
oval, one tip at a time ("move closer", "relax your face", "turn left") and
automatic capture of three photos: straight on, turned left, turned right.
The guide runs **in the browser** (the same MediaPipe face models through
onnxruntime-web, served from `/vendor/`); only the three photos are sent.
The server combines them (`lib/vision-v5/multiview.ts`): each cheek is
measured where it faces the camera, and spots are checked in more than one
photo. Side photos that do not qualify are left out and the front photo is
analysed as before. An uploaded photo, or the simple camera, is analysed as
one photo, exactly as in v5.0.

- Real analysis of the uploaded image — no random or demo scores.
- Open-source models (Google MediaPipe, Apache-2.0) running **on our own
  server**; photos are processed in memory and never stored or sent to
  third parties.
- Every score comes with a confidence; unreliable measurements are shown as
  "Insufficient confidence" instead of a number.
- Bad photos (dark, blurry, filtered, glasses, turned head, several faces…)
  are rejected with clear retake advice.
- **Hair Analysis** (`/hair`, clinic doctors only): scalp image capture
  (upload, camera or a phone via QR), a hair/scalp image analysis the doctor
  reviews and corrects, visit comparisons, prescriptions through Rosheta, and
  reports the doctor publishes to the patient (`/hair/progress`, or a private
  link opened with a phone code). Unlike the skin scan, these are stored
  clinic records. See [docs/HAIR_ANALYSIS.md](docs/HAIR_ANALYSIS.md) and
  [docs/HAIR_AI.md](docs/HAIR_AI.md).
- **Product check** (`/products`): scan a skincare product's barcode, or type
  its number or name (English or Arabic), to see what its well-established
  ingredients are commonly used for, from Open Beauty Facts, a bundled list of
  products sold in Egyptian pharmacies (eg-drugs, CC BY 4.0) and a cited
  ingredient table. Only the number or typed name is sent; see
  [docs/PRODUCT_SCAN.md](docs/PRODUCT_SCAN.md).

| Doc | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Pipeline, modules, API contract, sign-in, languages, report, security |
| [docs/SCORING.md](docs/SCORING.md) | What each score measures, units, calibration, confidence, quality gate |
| [docs/AI_SOURCES.md](docs/AI_SOURCES.md) | Models, libraries, papers, licences, rejected alternatives |
| [docs/PRIVACY.md](docs/PRIVACY.md) | What happens to a photo, logging, analytics rules |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy, evaluation results, skin-tone checks, limitations |
| [docs/UX_RULES.md](docs/UX_RULES.md) | UX rules every screen and the results page must follow, and how to check them |
| [docs/HAIR_ANALYSIS.md](docs/HAIR_ANALYSIS.md) | Hair Analysis: data model, pages, API, access, sharing, tokens, environment |
| [docs/HAIR_AI.md](docs/HAIR_AI.md) | The hair image engine: models researched and rejected, method, limitations, evaluation still needed |
| [docs/PRODUCT_SCAN.md](docs/PRODUCT_SCAN.md) | Product check: barcode scanning, name search, Open Beauty Facts and the Egyptian pharmacy listing, the cited ingredient table, its rules |

## Requirements

- Node.js 20.9+ (22 LTS recommended), npm 10+
- ~350 MB disk for `node_modules` (ONNX Runtime ships native binaries)

## Install and run

```bash
npm install
npm run dev
```

Open http://localhost:3000 (English) or http://localhost:3000/ar (Arabic).
On a phone on the same network the live camera needs HTTPS; over plain HTTP
the "Start face scan" button falls back to the phone's own camera app.

Scans require a signed-in clinic patient. Sign-in happens on
drmahermahmoud.com and is shared through a cookie on `.drmahermahmoud.com`,
so it cannot work on localhost: put `SKINSCAN_REQUIRE_AUTH=false` in
`.env.local` for local development.

Other scripts:

| Command | Purpose |
|---|---|
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint (flat config, `eslint-config-next`) |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit + API tests (`node:test` via tsx) |
| `npm run verify-models` | Check model files against `models/manifest.json` |
| `npx tsx scripts/fetch-test-images.ts` | Download the public-domain evaluation photos into `test-data/` |
| `npm run evaluate` | Run the evaluation (quality gate, stability, skin-tone slices) |
| `npx tsx scripts/diagnose.ts photo.jpg` | Print diagnostics and raw measurements for a photo |
| `npx tsx scripts/debug-overlay.ts photo.jpg` | Render landmarks, regions and skin masks to `test-data/debug/` |
| `npx tsx scripts/time-scan.ts photo.jpg …` | Time full scans and print the six scores with confidences |
| `npx tsx scripts/expression-check.ts photo.jpg …` | Print the smile detector's measurements (expression lowers some confidences) |

## Environment variables

Copy `.env.example` to `.env.local`. All are optional.

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Canonical URL (metadata). Production: `https://skinscan.drmahermahmoud.com` |
| `NEXT_PUBLIC_API_BASE_URL` | *(same origin)* | Only if the API is hosted elsewhere |
| `NEXT_PUBLIC_BOOKING_URL` | `https://www.drmahermahmoud.com/book` | "Book a Consultation" (Arabic pages use `/ar/book`) |
| `NEXT_PUBLIC_CLINIC_URL` | `https://www.drmahermahmoud.com` | Clinic website: sign-in, account, footer link |
| `NEXT_PUBLIC_POSTHOG_KEY` | *(empty: PostHog off)* | PostHog project key (`phc_…`, same project as drmahermahmoud.com). Runs only after the visitor accepts analytics, on the live site (docs/PRIVACY.md). Built into the page: redeploy after changing it |
| `NEXT_PUBLIC_POSTHOG_HOST` | `https://eu.i.posthog.com` | PostHog region; the CSP follows it |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | *(empty: GA off)* | Google Analytics 4 measurement ID (`G-…`) of SkinScan's **own** web data stream (same property as drmahermahmoud.com) with **Enhanced measurement off** — never the website's stream (docs/PRIVACY.md). Runs only after the visitor accepts analytics, on the live site. Built into the page: redeploy after changing it |
| `SKINSCAN_REQUIRE_AUTH` | `true` | Scans require a signed-in clinic patient (`false` for local development) |
| `CLINIC_URL` | `NEXT_PUBLIC_CLINIC_URL` | Clinic website the server checks sessions with |
| `SKIN_SCAN_MODEL_DIR` | `./models` | Model folder |
| `SKIN_SCAN_MAX_UPLOAD_MB` | `8` | Upload limit |
| `SKIN_SCAN_MAX_INPUT_MEGAPIXELS` | `40` | Decompression-bomb guard |
| `SKIN_SCAN_MAX_ANALYSIS_SIDE` | `2560` | Images are downsized to this before analysis |
| `SKIN_SCAN_TIMEOUT_MS` | `25000` | Per-scan time budget |
| `SKIN_SCAN_MAX_CONCURRENT` | `2` | Scans processed at once per server instance |
| `SKIN_SCAN_ONNX_THREADS` | `2` | CPU threads per model inference |
| `SKIN_SCAN_RATE_LIMIT` / `SKIN_SCAN_RATE_LIMIT_WINDOW_SECONDS` | `8` / `600` | Scans per client per window |
| `SKINSCAN_PRODUCT_RATE_LIMIT` | `60` | Product lookups and name searches per client per the same window |
| `SKINSCAN_PRODUCT_DB_URL` | `https://world.openbeautyfacts.org` | Product database for the product check (tests point it at a stand-in) |
| `ONNXRUNTIME_NODE_INSTALL` | `skip` (via `.npmrc`) | Skips ONNX Runtime's optional CUDA download on Linux |
| `SKINSCAN_ACNE_LESIONS` | `true` | Spot & acne-like mark candidates (experimental section) |
| `SKINSCAN_SKIN_AGE` | `true` | Apparent-age range (FairFace model, `models/skin_age.onnx`) |
| `SKINSCAN_SKIN_TONE_UNIFORMITY` | `false` | Skin-tone uniformity — off since 4.0: failed evaluation (see docs/TESTING.md) |
| `SKINSCAN_PORES` | `false` | Pore visibility — removed after evaluation; never reported even when on |
| `SKINSCAN_SKIN_TYPE` / `SKINSCAN_SKIN_TYPE_MODEL` / `SKINSCAN_GLAMOUR_AI_URL` / `SKINSCAN_GLAMOUR_AI_TOKEN` | off | Experimental skin-type classifier (local model or remote service); not reported in the result |
| `SKINSCAN_ACNE_SEVERITY_MODEL` | *(empty = off)* | File name (in `models/optional/`) of the optional acne-severity ONNX model (licence unresolved — see docs/AI_SOURCES.md) |
| `DERM_FOUNDATION_ENABLED` / `DERM_FOUNDATION_URL` / `DERM_FOUNDATION_TOKEN` / `DERM_FOUNDATION_TIMEOUT_MS` | off | Optional self-hosted Derm Foundation embedding service (`services/derm-foundation`) |

`NEXT_PUBLIC_*` values are inlined at build time — rebuild after changing them.

## How the AI works (short version)

1. **Face & landmarks** — MediaPipe BlazeFace finds the face; MediaPipe Face
   Mesh V2 places 478 landmarks; the face is rotated level and scaled to
   real-world millimetres (63 mm mean iris distance).
2. **Skin regions** — forehead, nose, cheeks, chin, jaw and under-eye bands
   placed from the landmarks (the under-eye band runs 0.06–0.26 of the eye
   distance below the lid; cheeks start below it and stop at the mouth
   corners, clear of the nasolabial fold); MediaPipe multiclass segmentation
   only removes hair, glasses, clothes and background; eyes, brows and lips
   are excluded.
3. **Skin optics** — white balance from the eye whites, surface reflection
   (shine) removed with the dichromatic model, then every skin pixel split
   into melanin, hemoglobin and shading densities (Tsumura unmixing).
4. **Quality check** — framing, head angle, glasses, exposure, colour,
   sharpness, lighting balance, filters/heavy edits, covered skin.
5. **Measurements** — relative to the person's own skin and corrected for
   camera noise: pigmentation, redness, texture, spots/blemishes, shine,
   under-eye darkness, each also summarised per region.
6. **Scores & confidence** — documented calibration to 0–100, confidence
   from photo quality and usable skin; results below 0.40 are withheld.

Details: [docs/SCORING.md](docs/SCORING.md).

## Optional / experimental components

| Component | Default | Notes |
|---|---|---|
| Spot & acne-like mark candidates | on (`SKINSCAN_ACNE_LESIONS`) | Spot detector on the hemoglobin and melanin maps; overlay, regional counts and a Hayashi count band (confidence capped at 0.6). Not a trained acne detector. |
| Apparent age | on (`SKINSCAN_SKIN_AGE`) | FairFace age-range classifier; shown as a range with its probability. |
| Skin-tone uniformity, pores, skin type, 27 zones | **not produced by v5** | v4-only sections; the UI hides them when absent. |
| Acne severity classifier, Derm Foundation | **not used by v5** | Optional v4 add-ons (see docs/AI_SOURCES.md); v5 does not call them. |

## Changing or adding models

Models live in `models/` with SHA-256 checksums in `models/manifest.json`
(checked at load time). To rebuild them from Google's official files:

```bash
python -m venv .venv
.venv/Scripts/pip install -r scripts/convert/requirements.txt   # (bin/ on macOS/Linux)
.venv/Scripts/python scripts/convert/convert_models.py
npm run verify-models && npm test && npm run evaluate
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#replacing-or-adding-a-model)
for swapping a model or adding a metric.

## Deploying

### Vercel (same platform as drmahermahmoud.com)

1. Import the GitHub repository in Vercel (framework: Next.js; defaults are fine).
2. Environment variables (Production): `NEXT_PUBLIC_APP_URL=https://skinscan.drmahermahmoud.com`
   and `ONNXRUNTIME_NODE_INSTALL=skip`; optionally the `SKIN_SCAN_*` limits.
3. Function settings: the API route declares `maxDuration = 60`; give
   functions at least 1 GB memory (a scan peaks at ~460 MB including the
   loaded models; measured October 2026). On a VPS allow ~2 GB with the
   default of 2 concurrent scans.
4. The build traces only the Linux x64 ONNX Runtime binaries and the
   `models/` folder into the function (see `next.config.ts`).
5. Keep the upload under Vercel's 4.5 MB request limit — the browser already
   resizes photos to ≤ 3.5 MB.

### Docker / VPS

```bash
docker build -t drmaher-skinscan --build-arg NEXT_PUBLIC_APP_URL=https://skinscan.drmahermahmoud.com .
docker run -p 3000:3000 drmaher-skinscan
```

Put it behind an HTTPS reverse proxy (Caddy, Nginx, Cloudflare). The image
has a health check on `/api/health`.

### Connecting skinscan.drmahermahmoud.com

1. In the hosting project (Vercel: *Settings → Domains*) add
   `skinscan.drmahermahmoud.com`.
2. At the DNS provider for drmahermahmoud.com add the record the host asks
   for — on Vercel a `CNAME scan → cname.vercel-dns.com` (for Docker/VPS an
   `A` record to the server's IP).
3. Wait for the TLS certificate to be issued, then set
   `NEXT_PUBLIC_APP_URL=https://skinscan.drmahermahmoud.com` and redeploy.
4. Optionally link to the scan from the main site (e.g. a "Try the AI Skin
   Scan" button). The scan's "Book a Consultation" button already points to
   `https://drmahermahmoud.com/book`.

## Project layout

```
app/                 page, layout, styles, API routes (/api/skin-scan, /api/product-lookup, /api/health)
components/          the scan flow (landing, photo step, camera, analysing, results) and the product check
lib/products/        barcode checks, Open Beauty Facts + Egyptian listing lookup, name search, cited ingredient table
data/eg-products.json Egyptian pharmacy skincare listing (scripts/import-eg-products.mjs; eg-drugs, CC BY 4.0)
lib/skin-analysis/   the analysis pipeline (see docs/ARCHITECTURE.md)
lib/hair/            Hair Analysis: auth, storage, images, repositories (shared database)
lib/hair-ai/         the hair image engine (docs/HAIR_AI.md)
components/hair/     Hair Analysis pages (doctor workspace, patient progress, phone capture)
db/                  additive SQL for the hair_* tables (applied by hand; never prisma db push)
lib/client/          browser-side image preparation and API client
models/              ONNX models, manifest with checksums, licence
scripts/             evaluation, diagnostics, model conversion
tests/               unit and API tests
docs/                documentation
```

## Disclaimer

For informational purposes only. The scan describes visible characteristics
in a photo and does not provide medical advice or a diagnosis. Scores are
not clinically validated.
