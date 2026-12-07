-- SkinScan Hair Analysis (trichoscopy) — docs/HAIR_ANALYSIS.md
--
-- Additive: new tables only, all prefixed hair_. No existing table, column
-- or row is changed or dropped. Safe to run more than once.
--
-- Owner: the SkinScan repo (drmaher-ai-skin-scan). The website's
-- prisma/schema.prisma declares these tables too, so `prisma db push` there
-- would not drop them (never run db push against the shared database).
--
-- Apply BEFORE deploying the SkinScan version that uses them (until then the
-- Hair pages answer "not configured"; Skin Analysis is unaffected):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/001_hair_analysis.sql
--
-- Personal data here: patient name, phone, date of birth, clinical notes and
-- scalp images (by reference). Phones are never put in URLs; tokens and codes
-- are stored only as SHA-256 hashes.

CREATE TABLE IF NOT EXISTS hair_staff (
  email       TEXT PRIMARY KEY,               -- lower-cased clinic email
  role        TEXT NOT NULL DEFAULT 'doctor' CHECK (role IN ('doctor', 'admin')),
  active      BOOLEAN NOT NULL DEFAULT TRUE,  -- false = access revoked
  changed_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hair_patients (
  id                  UUID PRIMARY KEY,
  -- "Patient".id of a linked website account (no FK: that table belongs to the website).
  account_id          TEXT,
  name                TEXT NOT NULL,
  phone               TEXT,                    -- digits with country code, no '+'
  country_code        TEXT,
  birth_year          INTEGER,
  sex                 TEXT CHECK (sex IN ('male', 'female')),
  notes               TEXT,                    -- private to doctors
  merged_into         UUID REFERENCES hair_patients(id),
  created_by          TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_patients_phone_idx ON hair_patients (phone);
CREATE INDEX IF NOT EXISTS hair_patients_account_idx ON hair_patients (account_id);

CREATE TABLE IF NOT EXISTS hair_assessments (
  id                    UUID PRIMARY KEY,
  patient_id            UUID NOT NULL REFERENCES hair_patients(id),
  doctor_email          TEXT NOT NULL,
  doctor_name           TEXT NOT NULL,
  assessment_date       DATE NOT NULL,
  treatment_month       INTEGER CHECK (treatment_month BETWEEN 0 AND 240),
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                          'draft', 'images_uploaded', 'analysis_pending', 'analysis_completed',
                          'awaiting_review', 'doctor_reviewed', 'approved', 'published')),
  treatment_status      TEXT NOT NULL DEFAULT 'active' CHECK (treatment_status IN ('active', 'paused', 'completed')),
  clinical_notes        TEXT,                  -- private
  patient_summary       TEXT,                  -- may be published
  follow_up_date        DATE,
  follow_up_notes       TEXT,                  -- may be published
  previous_assessment_id UUID REFERENCES hair_assessments(id),
  approved_at           TIMESTAMPTZ,
  approved_by           TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_assessments_patient_idx ON hair_assessments (patient_id, assessment_date DESC);
CREATE INDEX IF NOT EXISTS hair_assessments_status_idx ON hair_assessments (status);
CREATE INDEX IF NOT EXISTS hair_assessments_follow_up_idx ON hair_assessments (follow_up_date);

-- One row per snapshot. Files are private storage paths; the row is never
-- edited after a replacement (replaced_by points at the new row).
CREATE TABLE IF NOT EXISTS hair_images (
  id                UUID PRIMARY KEY,
  assessment_id     UUID NOT NULL REFERENCES hair_assessments(id),
  patient_id        UUID NOT NULL REFERENCES hair_patients(id),
  region            TEXT NOT NULL,            -- lib/hair/regions.ts key or 'custom'
  custom_region     TEXT,
  original_path     TEXT NOT NULL,
  processed_path    TEXT NOT NULL,
  thumb_path        TEXT NOT NULL,
  content_type      TEXT NOT NULL,
  byte_size         INTEGER NOT NULL,
  sha256            TEXT NOT NULL,
  width             INTEGER NOT NULL,          -- processed image
  height            INTEGER NOT NULL,
  rotation          INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270)),
  crop              JSONB,                     -- {x,y,w,h}: fractions of the original after rotation, or null
  source            TEXT NOT NULL,             -- upload | camera | phone | device:<adapter>
  capture_meta      JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_of_view_mm  REAL CHECK (field_of_view_mm IS NULL OR field_of_view_mm BETWEEN 1 AND 200),
  captured_at       TIMESTAMPTZ NOT NULL,
  treatment_month   INTEGER CHECK (treatment_month BETWEEN 0 AND 240),
  label             TEXT,
  doctor_note       TEXT,                     -- may be published if shared
  quality           JSONB,
  quality_ok        BOOLEAN,
  quality_override  TEXT,                     -- reason, when a doctor analyses a refused image
  review_status     TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'reviewed', 'approved', 'rejected')),
  share             BOOLEAN NOT NULL DEFAULT FALSE,
  replaced_by       UUID REFERENCES hair_images(id),
  deleted_at        TIMESTAMPTZ,
  capture_session_id UUID,
  created_by        TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_images_assessment_idx ON hair_images (assessment_id);
CREATE INDEX IF NOT EXISTS hair_images_patient_region_idx ON hair_images (patient_id, region, captured_at);

-- Every analysis run, kept as returned by the engine (never edited).
CREATE TABLE IF NOT EXISTS hair_analyses (
  id              UUID PRIMARY KEY,
  image_id        UUID NOT NULL REFERENCES hair_images(id),
  engine          TEXT NOT NULL,
  engine_version  TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running', 'completed', 'refused', 'failed')),
  result          JSONB,
  error           TEXT,
  duration_ms     INTEGER,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_analyses_image_idx ON hair_analyses (image_id, created_at DESC);

-- Overlay objects. AI rows are never edited: a doctor's correction is a new
-- 'doctor' row with supersedes = the AI row, and the AI row gets state 'rejected'.
CREATE TABLE IF NOT EXISTS hair_detections (
  id           UUID PRIMARY KEY,
  image_id     UUID NOT NULL REFERENCES hair_images(id),
  analysis_id  UUID REFERENCES hair_analyses(id),
  kind         TEXT NOT NULL CHECK (kind IN ('follicle', 'shaft', 'unit', 'finding', 'annotation')),
  geometry     JSONB NOT NULL,                 -- in processed-image pixels
  attrs        JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence   REAL,
  origin       TEXT NOT NULL CHECK (origin IN ('ai', 'doctor')),
  state        TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'rejected', 'deleted')),
  supersedes   UUID REFERENCES hair_detections(id),
  created_by   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_detections_image_idx ON hair_detections (image_id, state);

-- Findings shown in review: AI proposals and doctor findings.
CREATE TABLE IF NOT EXISTS hair_findings (
  id             UUID PRIMARY KEY,
  assessment_id  UUID NOT NULL REFERENCES hair_assessments(id),
  image_id       UUID REFERENCES hair_images(id),
  analysis_id    UUID REFERENCES hair_analyses(id),
  region         TEXT,
  key            TEXT NOT NULL,                -- e.g. visible_density, thin_shaft_share, redness
  name           JSONB NOT NULL,               -- {en, ar}
  kind           TEXT NOT NULL CHECK (kind IN ('observation', 'estimate', 'measurement', 'clinical')),
  ai_value       JSONB,                        -- {value, unit, display} as the engine gave it
  value          JSONB,                        -- doctor-reviewed {display, displayAr?} (null = not reviewed)
  confidence     REAL,
  limitations    JSONB,                        -- {en, ar}
  origin         TEXT NOT NULL CHECK (origin IN ('ai', 'doctor')),
  review         TEXT NOT NULL DEFAULT 'proposed' CHECK (review IN ('proposed', 'accepted', 'edited', 'rejected', 'added')),
  note           TEXT,
  share          BOOLEAN NOT NULL DEFAULT FALSE,
  reviewed_by    TEXT,
  reviewed_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_findings_assessment_idx ON hair_findings (assessment_id);

CREATE TABLE IF NOT EXISTS hair_comparisons (
  id          UUID PRIMARY KEY,
  patient_id  UUID NOT NULL REFERENCES hair_patients(id),
  region      TEXT NOT NULL,
  before_id   UUID NOT NULL REFERENCES hair_images(id),
  after_id    UUID NOT NULL REFERENCES hair_images(id),
  title       TEXT,
  note        TEXT,
  view_state  JSONB NOT NULL DEFAULT '{}'::jsonb,
  share       BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_comparisons_patient_idx ON hair_comparisons (patient_id);

-- Draft → approved prescription. Approval writes a Rosheta row ("prescriptions").
CREATE TABLE IF NOT EXISTS hair_prescriptions (
  id                   UUID PRIMARY KEY,
  patient_id           UUID NOT NULL REFERENCES hair_patients(id),
  assessment_id        UUID REFERENCES hair_assessments(id),
  items                JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{name,dosage,frequency,duration,instructions}]
  diagnosis            TEXT,
  notes                TEXT,
  language             TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ar')),
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'revoked')),
  rosheta_id           TEXT,
  rosheta_token        TEXT,
  share                BOOLEAN NOT NULL DEFAULT FALSE,
  doctor_email         TEXT NOT NULL,
  doctor_name          TEXT NOT NULL,
  approved_at          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_prescriptions_patient_idx ON hair_prescriptions (patient_id);

CREATE TABLE IF NOT EXISTS hair_reports (
  id                  UUID PRIMARY KEY,
  patient_id          UUID NOT NULL REFERENCES hair_patients(id),
  assessment_id       UUID REFERENCES hair_assessments(id),
  title               TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'unpublished')),
  selection           JSONB NOT NULL DEFAULT '{}'::jsonb,  -- ids chosen by the doctor + texts
  published_snapshot  JSONB,                               -- the only thing patients read
  published_at        TIMESTAMPTZ,
  published_by        TEXT,
  created_by          TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_reports_patient_idx ON hair_reports (patient_id, status);

-- Images a patient may load: rebuilt on every publish / unpublish.
CREATE TABLE IF NOT EXISTS hair_report_images (
  report_id  UUID NOT NULL REFERENCES hair_reports(id) ON DELETE CASCADE,
  image_id   UUID NOT NULL REFERENCES hair_images(id),
  PRIMARY KEY (report_id, image_id)
);
CREATE INDEX IF NOT EXISTS hair_report_images_image_idx ON hair_report_images (image_id);

CREATE TABLE IF NOT EXISTS hair_tracking_links (
  id            UUID PRIMARY KEY,
  patient_id    UUID NOT NULL REFERENCES hair_patients(id),
  token_hash    TEXT NOT NULL UNIQUE,
  created_by    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ,
  last_used_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hair_tracking_links_patient_idx ON hair_tracking_links (patient_id);

-- One-time codes: for a tracking link (link_id) or for linking an account (account_id).
CREATE TABLE IF NOT EXISTS hair_verification_codes (
  id           UUID PRIMARY KEY,
  purpose      TEXT NOT NULL CHECK (purpose IN ('tracking', 'link_account')),
  link_id      UUID REFERENCES hair_tracking_links(id),
  patient_id   UUID NOT NULL REFERENCES hair_patients(id),
  account_id   TEXT,
  code_hash    TEXT NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_verification_codes_patient_idx ON hair_verification_codes (patient_id, created_at DESC);

-- A verified tracking-link visit (cookie holds the token; stored hashed).
CREATE TABLE IF NOT EXISTS hair_tracking_sessions (
  token_hash  TEXT PRIMARY KEY,
  link_id     UUID NOT NULL REFERENCES hair_tracking_links(id),
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Laptop → phone capture sessions (QR). The QR token is single-claim: the
-- first device to open it gets a device secret; any other device is refused.
CREATE TABLE IF NOT EXISTS hair_capture_sessions (
  id              UUID PRIMARY KEY,
  token_hash      TEXT NOT NULL UNIQUE,
  device_hash     TEXT,
  assessment_id   UUID NOT NULL REFERENCES hair_assessments(id),
  doctor_email    TEXT NOT NULL,
  doctor_name     TEXT NOT NULL,
  region          TEXT,
  device_label    TEXT,
  claimed_at      TIMESTAMPTZ,
  last_seen_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ NOT NULL,
  ended_at        TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hair_capture_sessions_assessment_idx ON hair_capture_sessions (assessment_id);

CREATE TABLE IF NOT EXISTS hair_audit_log (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor       TEXT NOT NULL,           -- staff email, 'patient:<account id>', 'tracking:<link id>', 'device:<session id>'
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT,
  patient_id  UUID,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb   -- ids and flags only, never names/phones/notes
);
CREATE INDEX IF NOT EXISTS hair_audit_log_patient_idx ON hair_audit_log (patient_id, at DESC);
CREATE INDEX IF NOT EXISTS hair_audit_log_at_idx ON hair_audit_log (at DESC);
