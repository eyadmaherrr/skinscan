# Hair Analysis (trichoscopy) — architecture and rules

A module inside SkinScan for clinic doctors: capture scalp images, run a
hair/scalp image analysis, review and correct it, prescribe, compare visits,
and publish chosen results to the patient. Skin Analysis is untouched: its
pipeline (`lib/vision-v5/`), routes and pages do not import anything from
the hair module, and the hair module does not import the skin engine.

Owner decisions (2026-12-06):

| Question | Decision |
|---|---|
| Who is a doctor | Every account with a **verified `@drmahermahmoud.com` email** (the same rule as Meet and Rosheta). Admins (`HAIR_ADMIN_EMAILS`, or promoted in the Staff page) can revoke a doctor or promote an admin. |
| Tracking link for patients without an account | A random, unguessable link (43 characters, stored hashed) that **opens the published reports by itself** (owner, 2026-12-13: the 6-digit phone code was removed). The link is texted to the patient's phone (WhatsApp first, SMS fallback) through the website; anyone it is forwarded to can open it, so the doctor withdraws it if it reaches the wrong person. |
| Prescriptions | **Reuse Rosheta.** Drafts live in the hair module; approving one creates a normal Rosheta prescription (`prescriptions` table, `/p/<token>` link and layout). Since 2026-12-13 approving follows Rosheta's e-signing rules (ADR-022): only Rosheta's writer accounts (`maher@`, `eyad@`, `clinic@`) may approve, and the row is signed with Dr. Maher's latest signature exactly as Rosheta signs (`lib/hair/rosheta.ts`, a copy of the website's signing; a test checks the hash against the website's). |
| Account linking | **Automatic by verified phone** (owner, 2026-12-13): when a patient opens Hair Progress with an account whose verified phone matches exactly one unlinked hair record, the record joins the account (audited `verified_phone`). Several records on one phone (a family) still need the phone code; an account that already has a record is merged by an admin. |

## Where things live

```mermaid
flowchart LR
  subgraph Browser
    D[Doctor: /hair pages] --> API
    PH[Phone: /hair/capture/<token>] --> API
    PT[Patient: /hair/progress or /hair/track/<token>] --> API
  end
  subgraph "SkinScan server"
    API[/api/hair/*] --> AUTH[lib/hair/auth.ts\nsession via website /api/auth/me]
    API --> REPO[lib/hair/repo/*\nSQL, DTOs]
    API --> ST[lib/hair/storage.ts\nprivate Blob or local folder]
    API --> AI[lib/hair-ai/*\nengine interface]
  end
  REPO --> DB[(shared Postgres\nhair_* tables + Patient, prescriptions, rate_limits)]
  AUTH --> WEB[www.drmahermahmoud.com /api/auth/me]
  API -- code delivery --> WEB2[website /api/internal/hair-code\nshared secret]
```

* **Identity**: no new accounts. Doctors and patients sign in on the website
  as today. `lib/hair/auth.ts` reads `id`, `email`, `emailVerified`,
  `phone`, `phoneVerified` from `/api/auth/me` on the server and decides the
  role there; the browser's claims are never used.
* **Database**: SkinScan now has `DATABASE_URL` to the shared database. It
  owns the `hair_*` tables (`db/001_hair_analysis.sql`, additive). It reads
  `"Patient"` (to find an existing account by phone), writes
  `prescriptions` (Rosheta, on approval) and uses `rate_limits` (keys
  prefixed and hashed). The tables are mirrored in the website's Prisma
  schema so `prisma db push` there never drops them (never run it against
  the shared database anyway).
* **Images**: original bytes are kept as uploaded (after validation) under
  `hair/<patient>/<image>/original`; a processed copy (orientation applied,
  metadata stripped, ≤ 2048 px JPEG), a thumbnail and any rotated/cropped
  versions are separate files. Served only through `/api/hair/media/...`,
  which authorises every request (doctor, or the patient for an image in a
  published report). Production uses a private Vercel Blob store
  (`HAIR_BLOB_READ_WRITE_TOKEN`); development uses `HAIR_LOCAL_MEDIA_DIR`.
* **AI**: `lib/hair-ai/` is a separate engine behind `HairAnalysisEngine`
  (input: a standardised RGB image + optional field-of-view in mm; output:
  quality, detections, findings with confidence). Capture sources (upload,
  browser camera, phone session, future device adapters) only produce a
  standard image record; they never talk to the engine.

## Module map (the suggested services)

| Service in the brief | Module |
|---|---|
| HairAnalysisService, HairProgressTrackingService | `lib/hair/repo/assessments.ts` (assessments, images, analyses, findings, dashboard) |
| TrichoscopyService, HairDetectionService, FollicleDetectionService, HairDensityService, HairThicknessService, ScalpAnalysisService | `lib/hair-ai/{engine,quality,shafts,follicles,scalp}.ts` ([HAIR_AI.md](HAIR_AI.md)) |
| ImageCaptureService, ImageUploadService, ImageProcessingService | `lib/hair/images.ts`, `lib/hair/storage.ts`, `components/hair/CapturePanel.tsx` |
| ScalpMappingService | `lib/hair/regions.ts`, `ScalpMap` in `components/hair/ui.tsx` |
| ImageComparisonService | `lib/hair/repo/sharing.ts` (comparisons), `components/hair/CompareView.tsx` |
| PrescriptionService | `lib/hair/repo/prescriptions.ts` (→ Rosheta, signed), `lib/hair/rosheta.ts` (Rosheta's writer list and signing, copied), `components/hair/{PrescriptionPanel,RoshetaDialog,RoshetaSheet}.tsx` (sheet = copy of the website's, template `public/hair/rosheta-template.webp`) |
| PatientSharingService, HairReportService | `lib/hair/repo/sharing.ts` (reports, tracking links, codes, account linking), `components/hair/{ReportEditor,PatientReport,PatientPages}.tsx`, `lib/hair/plain.ts` (plain-language wording of results) |
| CaptureSessionService | `lib/hair/repo/capture.ts`, `components/hair/PhoneCapture.tsx` |
| Access, staff, audit | `lib/hair/auth.ts`, `lib/hair/repo/staff.ts`, `lib/hair/audit.ts`, `components/hair/AdminPage.tsx` |

## Pages (English, and the same under `/ar/…` in Arabic, RTL)

All are `noindex` and disallowed in `robots.txt`.

| Page | Who | Component |
|---|---|---|
| `/hair` | staff | `HairDashboard` (search, filters, awaiting review, follow-ups, published reports) |
| `/hair/new-report` | staff | `QuickReport` — the everyday flow on one screen: find or add the patient, add photos (**USB microscope** — a trichoscope/dermatoscope that shows up as a webcam, live view on the clinic computer via `components/hair/ScopeCamera.tsx`, the main button since 2026-12-11; since 2026-12-12 it shows a focus meter and hints (light too bright for colour and scale, too dark, hair covering the scalp; `lib/hair/scope-meter.ts`) and each press takes a 6-frame burst and keeps the sharpest; or upload, or phone QR; each is analysed automatically), check the draft (results per photo, a note pre-written from them in everyday words, **prescription**: "Add prescription (Rosheta)" opens a pop-up with the clinic's sheet filled in as you type and the clinic's past medicines suggested; "Sign and add to report" signs it into Rosheta, other accounts save a draft for Dr. Maher, next visit), Send. Finding the patient also searches **clinic accounts** without a hair record (name, phone or email, as the admin's patient list; phone and email masked): choosing one makes the record from the account, linked if its phone is verified. Nothing found → New patient, with the typed name or phone filled in. `?visit=<assessment id>` resumes. Send = `POST assessments/:id/send` (`lib/hair/repo/quick.ts`): accepts the AI values the doctor left, shares photos and kept results, approves, compares each region with the last visit, publishes one report per visit and returns a new private link. The detailed screens below stay for anything else (“Advanced”). |
| `/hair/patients/new` | staff | `NewPatient` (phone lookup before creating, optional verified-account link) |
| `/hair/patients/[id]` | staff | `PatientPage` (visits, images by region, comparisons, reports, tracking link, prescriptions, admin merge) |
| `/hair/assessments/[id]` | staff | `AssessmentWorkspace` (Capture, Review, Prescription, Notes & follow-up, Patient report) |
| `/hair/compare?patient=&before=&after=` or `&id=` | staff | `CompareView` (side by side, slider, difference, linked or independent zoom) |
| `/hair/reports/[id]` | staff | `ReportEditor` (choose content, live patient preview, publish/update/unpublish) |
| `/hair/admin` | admin | `AdminPage` (staff roles, possible duplicates, audit log) |
| `/hair/progress` | signed-in patient | `ProgressPage` (published reports; the one record with the account's verified phone is linked automatically; several → link with a phone code) |
| `/hair/track/[token]` | anyone with the link | `TrackPage` (published reports; no code since 2026-12-13) |
| `/hair/capture/[token]` | the first phone that opens the QR | `PhoneCapture` (no sign-in, no patient details) |

The account menu shows "My hair progress" to every signed-in user and
"Hair analysis (clinic)" to clinic emails (a shortcut only; the API decides).

## API (`app/api/hair/*`, Node runtime)

Every route checks the caller on the server (`getHairViewer`), and every
write also checks the request's origin. Responses are `no-store`. Errors
carry a code and a plain message, never patient data.

- Staff: `me`, `dashboard`, `patients` (GET search, `&accounts=1` adds clinic
  accounts; POST), `patients/from-account` (POST), `patients/lookup`
  (POST, so the phone is not in a URL), `patients/[id]` (GET, PATCH),
  `patients/[id]/{attach-account,tracking,merge,share-images}`,
  `tracking/[id]` (DELETE), `assessments`, `assessments/[id]`,
  `assessments/[id]/{images,approve,reopen,findings,capture,send}`,
  `images/[id]`, `images/[id]/{analyse,transform,detections}`,
  `detections/[id]`, `findings/[id]`, `comparisons`, `comparisons/[id]`,
  `prescriptions`, `prescriptions/[id]`, `prescriptions/[id]/{approve,revoke}`,
  `prescriptions/signing` (GET: may this account sign; the signature for the
  preview), `prescriptions/medicines?q=` (past medicines and directions),
  `reports`, `reports/[id]`, `reports/[id]/{publish,unpublish}`,
  `capture-sessions/[id]`.
- Admin: `staff`, `audit`, `admin/duplicates`, `patients/[id]/merge`.
- Patient: `progress`, `progress/link`.
- Link holders: `track/[token]` (opening it starts the link's session);
  `capture/[token]` (GET state, POST claim, DELETE end),
  `capture/[token]/upload`.
- Media: `media/[imageId]/{thumb,processed,source}`. Staff may load any
  variant; `source` (the upright original) is staff-only. A patient (account
  or verified tracking session) may load `thumb`/`processed` of images in
  their published reports; a capture phone may load its own session's
  uploads. Everyone else gets 404. Responses are `private, no-store`, so a
  shared computer does not show images again after sign-out.

## Tokens, codes and sessions

| Thing | Lifetime | Stored as |
|---|---|---|
| Tracking link token (43-char random) | until revoked | SHA-256 with purpose `hair-track` |
| 6-digit code (account linking only, since 2026-12-13) | 10 min, 5 attempts | HMAC with the row id |
| Tracking session cookie `hair_track` (httpOnly), set when the link is opened | 12 h; deleted when the link is revoked | hashed |
| Capture QR token | 15 min idle, 2 h max; one active session per assessment | hashed |
| Capture device cookie `hair_device` (httpOnly) | the session | hashed on the session row |

Codes go to the patient's phone through the website (WhatsApp first, SMS
fallback): SkinScan POSTs `{phone, code, locale}` to
`{CLINIC_URL}/api/internal/hair-code`, signed with `HAIR_CODE_SECRET`
(`x-hair-timestamp`, `x-hair-signature` = hex HMAC-SHA256 of
`"<timestamp>.<body>"`). The website rate-limits per phone (5 per 15 min)
and overall (500 per hour) and never logs the code. In development without
the secret, SkinScan prints the code (with only the last 3 phone digits) to
its own console.

## Images: crop and rotation

`POST /api/hair/images/[id]/transform {rotation, crop}` creates a **new**
image row (`replaced_by` on the old one); nothing is edited in place.
`rotation` is 0/90/180/270 applied to the EXIF-upright original; `crop` is
`{x, y, w, h}` as **fractions (0–1) of the rotated image**. Processed copies
are ≤ 2048 px JPEG with metadata stripped; thumbnails ≤ 480 px.

## Rules that must hold

1. **Nothing reaches a patient unless a doctor published it.** Patients read
   only `hair_reports.published_snapshot` — a frozen copy built at publish
   time from approved, explicitly selected items. Raw AI output, private
   notes, unselected images and drafts are never in it. The media route lets
   a patient load an image only if it is in one of their published reports
   (`hair_report_images`).
   **Written for anyone** (since 2026-12-13): the patient report
   (`PatientReport`) shows each result next to the photo it came from, with
   a plain title, an everyday value ("hair covers about a third of the
   scalp", "39 of every 100 hairs are thin"), a bar or a low/moderate/clear
   scale, what it is, and how to read a change at the next visit; a short
   "how this report was made" and a few words explained. The wording
   (`lib/hair/plain.ts`, English and Arabic) is read back from the engine's
   approved text, so older reports get it too, and a doctor's own wording is
   shown as written. It explains; it never calls a value normal or
   abnormal. A result not measured says so in plain words ("the light was
   too bright to judge it"), not "capture again". Snapshots now also carry
   each result's `key` and `imageId`.
2. **No fabricated numbers.** Every AI value carries a confidence and its
   kind (`observation` vs `estimate`). Thickness is in pixels and relative
   categories; it is in micrometres, and density in hairs/cm², only when
   the image has a field of view in millimetres (doctor-entered or from a
   device adapter), and then labelled "based on the stated field of view".
   Poor images are refused with the reason, not analysed (a doctor may
   override with a recorded reason; findings are then marked limited).
3. **The AI never diagnoses.** Findings are visual observations; clinical
   conclusions are the doctor's text.
4. **History is never overwritten.** Assessments, images and AI runs are
   append-only; corrections are new doctor rows that supersede AI rows;
   images are replaced by new rows (`replaced_by`), never edited in place.
5. **Same region only.** Comparisons require both images to have the same
   scalp region.
6. **No personal data in URLs or logs.** Tracking and capture links carry
   random tokens (stored hashed); phone numbers live only in the database.
   Logs and audit details carry ids, never names, phones or images.
7. **Accounts are linked only by a verified phone**: automatically when the
   account's verified phone matches exactly one unlinked record (ADR-027);
   with several records on that phone, the patient also enters a code sent to
   it; a doctor may attach an account in clinic, which is audited. Duplicate
   records are merged only by an admin.

8. **The doctor checks every result** (since 2026-12-27). There is no
   "accept all": `approve` and `send` answer 409 `pending_review` while any
   AI result on a current photo is still `proposed`
   (`assertAllReviewed`, `lib/hair/repo/assessments.ts`). Analysing a photo
   again replaces its earlier AI results, accepted ones too, so the new
   numbers are checked again; text the doctor wrote is kept. Results of a
   removed or replaced photo are never shown, counted or published.

## New report (`/hair/new-report`)

Made for a doctor who rarely uses a computer: patient, photos, **check
results**, prescription, note and next visit, then a last look before
sending. `ResultReview` shows one result at a time next to its photo, with
only that result's marks drawn, and three buttons: Right, Change, Leave out.
The note writes itself from the results that were kept until the doctor
edits it. The Send button leads to the next unchecked result until none is
left.

**Microscope.** `lib/hair/scope-scale.ts` opens a Dino-Lite by itself when
one is plugged in. The doctor types the number on its dial, any number from
10 to 300, because in focus it often stops between the printed ones. Photo
width = 400 ÷ number, in millimetres (needed for µm and hairs/cm²). It can
be corrected later on the results step, which measures the photo again. The
rule comes from the maker's table for the AM3111; the clinic's AM2111 has no
published table, so check it once with a ruler. DinoCapture must be closed: only one
program can hold the camera. Its `.bmp` files can also be added as photos.

## Statuses

`draft → images_uploaded → analysis_pending → analysis_completed →
awaiting_review → doctor_reviewed → approved → published`. Status moves
forward with the work (upload, analysis, first review edit, approval,
publishing a report that includes the assessment).

## Environment

| Name                         | Purpose                                                             |
| ---------------------------- | ------------------------------------------------------------------- |
| `DATABASE_URL`               | shared Postgres (use Neon's pooled URL)                             |
| `HAIR_BLOB_READ_WRITE_TOKEN` | private Blob store for hair images                                  |
| `HAIR_LOCAL_MEDIA_DIR`       | development only: folder instead of Blob                            |
| `HAIR_ADMIN_EMAILS`          | comma-separated clinic emails that are always admins                |
| `HAIR_CODE_SECRET`           | ≥ 32 chars, same value in the website; signs code-delivery requests |
| `HAIR_DB_POOL_MAX`           | connections per server instance (default 3)                         |
| `TEST_DATABASE_URL`          | tests only: a local database for `tests/hair-flow.test.ts`          |

Without `DATABASE_URL` the Hair pages show "not configured"; Skin Analysis
works as before.

## Testing

- `tests/hair-ai.test.ts`: the engine on synthetic images (no database).
- `tests/hair-flow.test.ts`: the whole doctor → patient flow against a real
  Postgres (skipped unless `TEST_DATABASE_URL` points to a local database;
  it truncates the hair tables). Create the database from the website's
  schema, then apply `db/001_hair_analysis.sql`. Run it after every change
  to `lib/hair/repo`: without the database it is skipped quietly, and three
  tests had been failing unnoticed until 2026-12-27.
- Browser check (2026-12-07, local `hairdev` database and a stand-in for the
  website's `/api/auth/me`): create record → assessment → upload → analysis
  → accept findings → approve → report → publish; tracking link with phone
  code (EN and AR; the code was removed 2026-12-13); account linking with a phone code; QR phone capture,
  including a second device being refused and the session ending; comparison
  and difference view; admin audit (no names or phones). Patients got 403 on
  every staff route and 404 on images outside their published reports.
