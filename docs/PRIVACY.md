# Privacy

Facial photos are sensitive personal data (biometric and potentially
health-related). The scan is designed so that we process as little as
possible and keep nothing.

**Hair Analysis is different:** it is a clinical record kept by the clinic,
so its scalp images and results **are stored**. See
[Hair Analysis](#hair-analysis-clinic-records) below. Everything else on this
page is about the skin scan and the product check.

## What happens to a photo

0. **Guided face scan (v5.5).** The live guide (face finding, the oval, the
   tips, automatic capture) runs entirely in the browser: onnxruntime-web
   with the MediaPipe face models, served from our own origin
   (`/vendor/ort`, `/vendor/face`). Camera frames are read into memory,
   judged and dropped; no frame, landmark or video is sent or stored. Only
   the three photos the guide takes (front, turned left, turned right;
   cropped around the face, ≤ 1600 px) go through steps 1–5 below, each
   exactly like a single photo. The server log records only how many side
   photos were sent and used, and the reason codes for any left out.
1. **On the device.** The browser re-draws the photo onto a canvas, limits it
   to 2560 px and re-encodes it as JPEG. This drops all metadata (EXIF,
   GPS location, camera serials). The original file never leaves the device.
2. **In transit.** The prepared photo is sent over HTTPS to
   `/api/skin-scan` on our own server — the same origin as the page.
3. **On the server.** The photo is decoded and analysed **in memory** only.
   It is never written to disk, a database, object storage, a cache or a log,
   and it is never sent to another service. The models run locally inside
   the server process.
4. **After the request.** The response contains scores, explanations and
   region outlines (normalised coordinates of the analysed areas so the page
   can draw them). Nothing about the scan is stored on the server; the image
   buffer is released when the request ends. Responses are marked
   `Cache-Control: no-store`.
5. **In the browser.** The results page shows the photo from a local
   `blob:` URL, which is released when the user starts again or leaves.
   Nothing is saved in `localStorage` or cookies.

## Optional components

- The acne-severity classifier and pore analysis run inside the same server
  process; nothing extra leaves it.
- The **Derm Foundation** service, if enabled, receives a 448×448 face crop
  over HTTPS (or HTTP to an internal host) with a shared secret. It must be
  self-hosted in the clinic's infrastructure; the adapter refuses public
  plain-HTTP URLs. It processes the image in memory and returns only an
  embedding, which SkinScan keeps on the server and never returns or stores.
  Do not point it at any third-party inference API.
- Overlays (spot positions, the pore heat map) are generated per request and
  returned only to the uploader; they are not stored.

## Consent

Before taking or uploading a photo the user must tick a consent box stating
that the scan is informational, not a diagnosis, and that the photo will be
analysed and not stored.

## Product check (barcode)

The barcode is read from the camera **in the browser**; no frame or photo
leaves the device. Only the barcode number (and the browser's reading of
its format) is sent, in the body of `POST /api/product-lookup`, so it does
not appear in URLs or access logs. Our server asks Open Beauty Facts for
that number (no IP, account or other data is passed on) and fetches the
product photo itself, so the patient's browser never contacts Open Beauty
Facts. Results are cached in memory by barcode only, never by patient. A
typed product name is searched on our server in a bundled list of products
sold in Egyptian pharmacies (`data/eg-products.json`); it goes nowhere else
and, like barcodes, is never logged. See [PRODUCT_SCAN.md](PRODUCT_SCAN.md).

## Logging

Server logs contain one line per scan: outcome code, quality-issue codes,
duration and overall confidence. They never contain image data, file names,
IP addresses, user agents or any personal data. Unexpected errors log only
the error message. Product lookups log only the outcome, duration and how
many ingredients were described — never the barcode, since what a patient
puts on their skin is personal.

## Rate limiting

To prevent abuse, the server keeps an in-memory counter per client. The key
is a SHA-256 hash of the client IP (the IP itself is not stored) and entries
expire after the rate-limit window.

## Third parties and analytics

- **Vercel Web Analytics** (`components/ProductAnalytics.tsx`): cookieless,
  anonymous page counts on our own domain (`/_vercel/insights`). Page
  addresses are sent without query strings or fragments
  (`lib/vercel-analytics.ts`). No consent needed; described on the privacy
  page.
- **PostHog** (`lib/posthog.ts`, same EU project as drmahermahmoud.com):
  loaded only after "Accept all" in the cookie banner, only in a production
  build on the live site, only when `NEXT_PUBLIC_POSTHOG_KEY` is set. No click
  autocapture, heatmaps or session recording (they would capture the photo
  and the scores). Events are reason codes and counts only — `scan_started`,
  `scan_completed` (number of withheld results, seconds), `retake_requested`
  (quality issue codes), `scan_failed` (error code), `blocked`,
  `report_downloaded`, `booking_clicked`, `product_checked` (found / not
  found / invalid / error), `product_searched` (number of matches), and
  uncaught errors. "Essential only" opts out and resets. Consent is kept in
  local storage (`skinscan_analytics_consent`); "Cookie settings" on the
  privacy page reopens the banner.
- **Google Analytics 4** (`lib/google-analytics.ts`, same property as
  drmahermahmoud.com but SkinScan's **own web data stream with Enhanced
  measurement off**): same consent and live-site rules, only when
  `NEXT_PUBLIC_GA_MEASUREMENT_ID` is set. Enhanced measurement must stay off
  because it runs inside gtag.js beyond our control: it would report outbound
  link addresses (the Open Beauty Facts link contains the barcode), `?q=`
  search terms and form details. Page views carry the path only: the page
  and referrer without query string or fragment, and the Signals / ad flags,
  are set with `gtag('set', …)` so they cover every hit. The stream's Google
  tag is a Tag Manager container (GTM-PCG26MNM) that ignores on-page config,
  so it is configured to match: its GA tag fires only on our custom event
  `skinscan_ga_start` (pushed after the fields above; at "Initialization" it
  sent `?q=…` with `npa=0`), and "Manage automatic event detection" has all
  six detections off (history page views, scrolls, outbound clicks, forms,
  video, downloads);
  the product events above go to GA under the same names (not `$exception`).
  Google Signals and ad personalisation off. `_ga` cookies are set on
  skinscan.drmahermahmoud.com only (`cookie_domain`), so "Essential only"
  deletes them without touching the clinic website's cookies.
- No advertising pixels or session recorders are included. gtag.js is
  loaded only for GA above.
- Fonts are self-hosted at build time (`next/font`), so the visitor's browser
  makes no requests to Google.
- The only external links are to drmahermahmoud.com (booking/clinic pages),
  opened in a new tab, and, on a product-check result, to the product's
  Open Beauty Facts page, its licence and the cited sources (PubMed,
  EUR-Lex).
- The product check's server asks Open Beauty Facts for a barcode number
  (see above); nothing else is sent to it.

Analytics **must not** receive images, image URLs,
scores linked to identities, names, emails, phone numbers or any medical
information. Only aggregate, anonymous events (e.g. "scan_completed",
"retake_requested: too_dark") are acceptable.

## Infrastructure requirements

- Serve only over HTTPS (HSTS is sent in production).
- Do not enable request-body logging on the hosting platform or any proxy in
  front of `/api/skin-scan`.
- Keep the region of the hosting provider in line with the clinic's data
  protection obligations (Egypt's Personal Data Protection Law No. 151 of
  2020 treats biometric and health data as sensitive).

## Patient accounts

Scans require a Dr. Maher Mahmoud Clinics patient account. Patients sign in
on drmahermahmoud.com (email + password or Google); SkinScan never receives a
password. To confirm a session, the SkinScan server sends the session token to
the clinic website's `/api/auth/me` and keeps only the patient's name and
email for the page header. Scan results are not stored in the account.

If results are ever saved to a patient account, that must be a separate,
explicit opt-in step, storing scores (not photos) unless the patient gives
separate consent to store the image, with retention and deletion rules
published in the clinic privacy policy.

## Downloadable report

The PDF report is generated in the patient's browser from the result already
on screen; the photo is drawn into it locally and is not uploaded again.

## Hair Analysis (clinic records)

Doctors use `/hair` to keep a hair and scalp record for a patient
([HAIR_ANALYSIS.md](HAIR_ANALYSIS.md)). Unlike the skin scan:

- **Stored:** the patient's name, phone and optional birth year and sex;
  scalp images (the validated original, a processed copy without metadata, a
  thumbnail, and any rotated or cropped versions); analysis results, doctor
  corrections, notes, prescriptions and reports. Records are kept, never
  overwritten, in the clinic's database; images are in a **private** Blob
  store and are served only through an endpoint that checks the caller on
  every request (`Cache-Control: private, no-store`).
- **Who sees what:** clinic doctors (verified `@drmahermahmoud.com`
  accounts, unless revoked by an admin) see the clinic's hair records. A
  patient sees only what a doctor **published** for them: a frozen copy of
  the chosen images, reviewed findings and approved prescriptions. Raw AI
  output and private notes are never shown to patients.
- **Links:** tracking links and phone-capture QR codes contain only random
  tokens, stored hashed. No phone number or name is in any URL. A tracking
  link opens only after a 6-digit code sent to the record's phone. A capture
  QR works for one phone, one assessment, and at most 2 hours, and shows no
  patient details.
- **Codes** are sent through the clinic website's WhatsApp/SMS accounts and
  are never logged.
- **Logs and audit:** the audit log records who did what to which record id;
  it never contains names, phone numbers, codes or images.
- **Accounts** are linked to a hair record only after a code sent to the
  record's phone, or by a doctor confirming identity in person (audited).
  Duplicate records are merged only by an admin.
- Hair pages are `noindex` and excluded from `robots.txt`.

## Cookies

The only cookie on the skin scan is the clinic sign-in (`patient_session`, set by
drmahermahmoud.com for the whole domain). Hair Analysis adds two httpOnly
cookies on SkinScan's own domain, only when used: `hair_track` (a verified
tracking-link session, 12 hours) and `hair_device` (the phone in a QR capture
session). PostHog's cookie
(`ph_<key>_posthog`), Google Analytics' cookies (`_ga`, `_ga_<id>`) and
PostHog's local storage exist only after the visitor accepts analytics. There are no advertising cookies; the browser remembers the
cookie choice in local storage.
