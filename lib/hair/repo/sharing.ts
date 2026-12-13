import { audit } from '../audit';
import { query, queryOne, transaction, type Tx } from '../db';
import { deliverCode } from '../delivery';
import { badRequest, conflict, HairHttpError, notFound } from '../http';
import { enforceLimit } from '../limits';
import { accountPhoneToStored, maskPhone } from '../phone';
import { regionName, sameLocation } from '../regions';
import { hashCode, hashToken, newCode, newToken, sameHex, uuid } from '../tokens';
import { getAssessment, type ImageRow } from './assessments';
import { getLivePatient, type PatientRow } from './patients';
import { roshetaSheets, type RoshetaSheet } from './prescriptions';

/**
 * Everything a patient can ever see goes through here (PatientSharingService,
 * HairReportService): tracking links, account linking, comparisons and
 * published reports. Patients read only hair_reports.published_snapshot.
 */

const CODE_TTL_MIN = 10;
const CODE_ATTEMPTS = 5;
const TRACK_SESSION_HOURS = 12;

// ---------------------------------------------------------------------------
// Tracking links

export async function createTrackingLink(actor: string, patientId: string, origin: string) {
  const patient = await getLivePatient(patientId);
  if (!patient.phone) throw conflict('Add the patient’s phone number first: the link is confirmed with a code sent to it.', 'no_phone');
  const token = newToken();
  const id = uuid();
  await query('INSERT INTO hair_tracking_links (id, patient_id, token_hash, created_by) VALUES ($1,$2,$3,$4)', [
    id,
    patient.id,
    hashToken(token, 'hair-track'),
    actor,
  ]);
  await audit({ actor, action: 'tracking.create', entity: 'tracking_link', entityId: id, patientId: patient.id });
  // The token is shown once; only its hash is stored.
  return { id, url: `${origin}/hair/track/${token}` };
}

export async function listTrackingLinks(patientId: string) {
  return query(
    `SELECT id, created_by, created_at, revoked_at, last_used_at FROM hair_tracking_links WHERE patient_id = $1 ORDER BY created_at DESC`,
    [patientId],
  );
}

export async function revokeTrackingLink(actor: string, linkId: string) {
  const row = await queryOne<{ patient_id: string }>(
    'UPDATE hair_tracking_links SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING patient_id',
    [linkId],
  );
  if (!row) throw notFound();
  await query('DELETE FROM hair_tracking_sessions WHERE link_id = $1', [linkId]);
  await audit({ actor, action: 'tracking.revoke', entity: 'tracking_link', entityId: linkId, patientId: row.patient_id });
}

interface LinkRow {
  id: string;
  patient_id: string;
  revoked_at: Date | null;
}

async function linkByToken(token: string): Promise<{ link: LinkRow; patient: PatientRow }> {
  const link = await queryOne<LinkRow>('SELECT id, patient_id, revoked_at FROM hair_tracking_links WHERE token_hash = $1', [hashToken(token, 'hair-track')]);
  if (!link || link.revoked_at) throw notFound();
  const patient = await getLivePatient(link.patient_id);
  return { link, patient };
}

/** Public: what the link page may show before verification (a masked phone only). */
export async function trackingIntro(token: string, ip: string) {
  await enforceLimit('trackingOpen', ip);
  const { patient } = await linkByToken(token);
  return { phoneHint: maskPhone(patient.phone) };
}

async function issueCode(
  tx: Tx | null,
  purpose: 'tracking' | 'link_account',
  patient: PatientRow,
  extra: { linkId?: string; accountId?: string },
  locale: 'en' | 'ar',
) {
  if (!patient.phone) throw conflict('No phone number is on file for this record.', 'no_phone');
  const id = uuid();
  const code = newCode();
  const sql = `INSERT INTO hair_verification_codes (id, purpose, link_id, patient_id, account_id, code_hash, expires_at)
               VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7))`;
  const params = [id, purpose, extra.linkId ?? null, patient.id, extra.accountId ?? null, hashCode(code, id), CODE_TTL_MIN];
  if (tx) await tx.query(sql, params);
  else await query(sql, params);
  await deliverCode(patient.phone, code, locale);
  return { phoneHint: maskPhone(patient.phone) };
}

/** Checks the newest unexpired code; 5 wrong tries end it. Returns true when it matches (and uses it up). */
async function checkCode(where: { purpose: string; linkId?: string; patientId?: string; accountId?: string }, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  return transaction(async (tx) => {
    const row = (
      await tx.query<{ id: string; code_hash: string; attempts: number }>(
        `SELECT id, code_hash, attempts FROM hair_verification_codes
          WHERE purpose = $1 AND used_at IS NULL AND expires_at > now()
            AND ($2::uuid IS NULL OR link_id = $2) AND ($3::uuid IS NULL OR patient_id = $3) AND ($4::text IS NULL OR account_id = $4)
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [where.purpose, where.linkId ?? null, where.patientId ?? null, where.accountId ?? null],
      )
    ).rows[0];
    if (!row || row.attempts >= CODE_ATTEMPTS) return false;
    if (!sameHex(row.code_hash, hashCode(code, row.id))) {
      await tx.query('UPDATE hair_verification_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
      return false;
    }
    await tx.query('UPDATE hair_verification_codes SET used_at = now() WHERE id = $1', [row.id]);
    return true;
  });
}

export async function sendTrackingCode(token: string, ip: string, locale: 'en' | 'ar') {
  const { link, patient } = await linkByToken(token);
  await enforceLimit('codeSend', `link:${link.id}`);
  await enforceLimit('codeSend', `ip:${ip}`);
  const result = await issueCode(null, 'tracking', patient, { linkId: link.id }, locale);
  await audit({ actor: `tracking:${link.id}`, action: 'tracking.code_sent', entity: 'tracking_link', entityId: link.id, patientId: patient.id });
  return result;
}

/** Correct code → a 12-hour session for this link only. Returns the cookie value. */
export async function verifyTrackingCode(token: string, code: string, ip: string) {
  const { link, patient } = await linkByToken(token);
  await enforceLimit('codeCheck', `link:${link.id}`);
  await enforceLimit('codeCheck', `ip:${ip}`);
  if (!(await checkCode({ purpose: 'tracking', linkId: link.id }, code))) {
    throw new HairHttpError(400, 'wrong_code', 'That code is not correct or has expired.');
  }
  const session = newToken();
  await query(
    `INSERT INTO hair_tracking_sessions (token_hash, link_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))`,
    [hashToken(session, 'hair-track-session'), link.id, TRACK_SESSION_HOURS],
  );
  await query('UPDATE hair_tracking_links SET last_used_at = now() WHERE id = $1', [link.id]);
  await audit({ actor: `tracking:${link.id}`, action: 'tracking.verified', entity: 'tracking_link', entityId: link.id, patientId: patient.id });
  return { session, maxAge: TRACK_SESSION_HOURS * 3600 };
}

/** The patient behind a verified tracking session for this link, or null. */
export async function trackingSessionPatient(token: string, sessionValue: string | null): Promise<PatientRow | null> {
  if (!sessionValue) return null;
  const { link, patient } = await linkByToken(token);
  const row = await queryOne(
    'SELECT 1 AS ok FROM hair_tracking_sessions WHERE token_hash = $1 AND link_id = $2 AND expires_at > now()',
    [hashToken(sessionValue, 'hair-track-session'), link.id],
  );
  return row ? patient : null;
}

/** For the media route: patient ids a tracking session cookie grants (any link). */
export async function patientIdsForTrackingSession(sessionValue: string | null): Promise<string[]> {
  if (!sessionValue) return [];
  const rows = await query<{ patient_id: string; merged_into: string | null }>(
    `SELECT p.id AS patient_id, p.merged_into FROM hair_tracking_sessions s
       JOIN hair_tracking_links l ON l.id = s.link_id AND l.revoked_at IS NULL
       JOIN hair_patients p ON p.id = l.patient_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(sessionValue, 'hair-track-session')],
  );
  return rows.map((r) => r.merged_into ?? r.patient_id);
}

// ---------------------------------------------------------------------------
// Linking a clinic account to an existing hair record

export interface AccountLike {
  id: string;
  phone: string;
  phoneVerified: boolean;
  countryCode: string;
}

/** Records the account may claim: same phone, not linked, and the account's phone verified. Names are not shown. */
export async function linkCandidates(account: AccountLike) {
  if (!account.phoneVerified || !account.phone) return [];
  const stored = accountPhoneToStored(account.phone, account.countryCode);
  if (!stored) return [];
  const rows = await query<{ id: string; created_at: Date; assessments: number }>(
    `SELECT p.id, p.created_at, (SELECT count(*)::int FROM hair_assessments a WHERE a.patient_id = p.id) AS assessments
       FROM hair_patients p WHERE p.phone = $1 AND p.account_id IS NULL AND p.merged_into IS NULL`,
    [stored],
  );
  return rows.map((r) => ({ id: r.id, since: r.created_at, assessments: r.assessments }));
}

/**
 * Which record an account gets without a code (pure; tested). Only when the
 * account has no record yet and exactly one unlinked record uses its
 * verified phone: several records on one phone (a family sharing it) still
 * need the patient to choose with a code.
 */
export function autoLinkChoice(candidates: { id: string }[], accountHasRecord: boolean): string | null {
  if (accountHasRecord || candidates.length !== 1) return null;
  return candidates[0].id;
}

/**
 * The owner's rule (2026-12-13): a patient who makes a clinic account later
 * finds the reports already there. The account's phone was verified by code
 * when it was made, which is what the link code would prove again, so the
 * one record with that phone is linked on their first visit to Hair
 * Progress. Audited as method 'verified_phone'.
 */
export async function autoLinkAccount(account: AccountLike): Promise<boolean> {
  if (!account.phoneVerified || !account.phone) return false;
  const has = await queryOne<{ x: number }>('SELECT 1 AS x FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL LIMIT 1', [account.id]);
  const pick = autoLinkChoice(has ? [] : await linkCandidates(account), Boolean(has));
  if (!pick) return false;
  return transaction(async (tx) => {
    const res = await tx.query(
      `UPDATE hair_patients SET account_id = $2, updated_at = now()
        WHERE id = $1 AND account_id IS NULL AND merged_into IS NULL
          AND NOT EXISTS (SELECT 1 FROM hair_patients o WHERE o.account_id = $2 AND o.merged_into IS NULL)`,
      [pick, account.id],
    );
    if (!res.rowCount) return false;
    await audit({ actor: `patient:${account.id}`, action: 'patient.link_account', entity: 'patient', entityId: pick, patientId: pick, details: { method: 'verified_phone' } }, tx);
    return true;
  });
}

export async function startAccountLink(account: AccountLike, patientId: string, locale: 'en' | 'ar') {
  const candidates = await linkCandidates(account);
  if (!candidates.some((c) => c.id === patientId)) throw notFound();
  await enforceLimit('codeSend', `account:${account.id}`);
  const patient = await getLivePatient(patientId);
  const result = await issueCode(null, 'link_account', patient, { accountId: account.id }, locale);
  await audit({ actor: `patient:${account.id}`, action: 'account_link.code_sent', entity: 'patient', entityId: patient.id, patientId: patient.id });
  return result;
}

export async function finishAccountLink(account: AccountLike, patientId: string, code: string) {
  await enforceLimit('codeCheck', `account:${account.id}`);
  const candidates = await linkCandidates(account);
  if (!candidates.some((c) => c.id === patientId)) throw notFound();
  if (!(await checkCode({ purpose: 'link_account', patientId, accountId: account.id }, code))) {
    throw new HairHttpError(400, 'wrong_code', 'That code is not correct or has expired.');
  }
  await transaction(async (tx) => {
    const other = await tx.query('SELECT 1 FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL', [account.id]);
    if (other.rowCount) {
      // Two records for one person: never merged automatically.
      throw conflict('Your account already has hair records. The clinic will combine them for you.', 'needs_admin_merge');
    }
    const res = await tx.query('UPDATE hair_patients SET account_id = $2, updated_at = now() WHERE id = $1 AND account_id IS NULL', [patientId, account.id]);
    if (!res.rowCount) throw conflict('This record was linked already.');
    await audit({ actor: `patient:${account.id}`, action: 'patient.link_account', entity: 'patient', entityId: patientId, patientId, details: { method: 'phone_code' } }, tx);
  });
}

// ---------------------------------------------------------------------------
// Comparisons

export async function comparableImages(patientId: string) {
  const rows = await query<ImageRow & { assessment_date: string; assessment_status: string }>(
    `SELECT i.*, a.assessment_date::text AS assessment_date, a.status AS assessment_status
       FROM hair_images i JOIN hair_assessments a ON a.id = i.assessment_id
      WHERE i.patient_id = $1 AND i.deleted_at IS NULL AND i.replaced_by IS NULL
      ORDER BY i.region, a.assessment_date, i.captured_at`,
    [patientId],
  );
  return rows.map((r) => ({
    id: r.id,
    assessmentId: r.assessment_id,
    assessmentDate: r.assessment_date,
    assessmentStatus: r.assessment_status,
    region: r.region,
    customRegion: r.custom_region,
    capturedAt: r.captured_at,
    treatmentMonth: r.treatment_month,
    label: r.label,
    width: r.width,
    height: r.height,
    fieldOfViewMm: r.field_of_view_mm,
    reviewStatus: r.review_status,
  }));
}

async function liveImage(id: string): Promise<ImageRow> {
  const row = await queryOne<ImageRow>('SELECT * FROM hair_images WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!row) throw notFound();
  return row;
}

export async function createComparison(
  actor: string,
  body: { beforeId: string; afterId: string; title: string | null; note: string | null; viewState: Record<string, unknown> },
) {
  if (body.beforeId === body.afterId) throw badRequest('Choose two different images.');
  const [before, after] = await Promise.all([liveImage(body.beforeId), liveImage(body.afterId)]);
  if (before.patient_id !== after.patient_id) throw badRequest('Both images must belong to the same patient.');
  if (!sameLocation(before, after)) {
    throw badRequest('Only images of the same scalp region can be compared.', 'different_regions');
  }
  const id = uuid();
  await query(
    `INSERT INTO hair_comparisons (id, patient_id, region, before_id, after_id, title, note, view_state, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, before.patient_id, before.region, before.id, after.id, body.title, body.note, JSON.stringify(body.viewState ?? {}), actor],
  );
  await audit({ actor, action: 'comparison.create', entity: 'comparison', entityId: id, patientId: before.patient_id });
  return id;
}

export async function updateComparison(
  actor: string,
  id: string,
  patch: Partial<{ title: string | null; note: string | null; view_state: string; share: boolean }>,
) {
  const fields = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!fields.length) return;
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const row = await queryOne<{ patient_id: string }>(`UPDATE hair_comparisons SET ${sets}, updated_at = now() WHERE id = $1 RETURNING patient_id`, [
    id,
    ...fields.map(([, v]) => v),
  ]);
  if (!row) throw notFound();
  await audit({ actor, action: 'comparison.update', entity: 'comparison', entityId: id, patientId: row.patient_id, details: { fields: fields.map(([k]) => k) } });
}

export async function deleteComparison(actor: string, id: string) {
  const inReport = await queryOne(
    `SELECT 1 AS x FROM hair_reports WHERE status = 'published' AND selection->'comparisonIds' ? $1`,
    [id],
  );
  if (inReport) throw conflict('This comparison is in a published report. Unpublish or update the report first.', 'in_report');
  const row = await queryOne<{ patient_id: string }>('DELETE FROM hair_comparisons WHERE id = $1 RETURNING patient_id', [id]);
  if (!row) throw notFound();
  await audit({ actor, action: 'comparison.delete', entity: 'comparison', entityId: id, patientId: row.patient_id });
}

export async function listComparisons(patientId: string) {
  return query(
    `SELECT c.id, c.region, c.before_id, c.after_id, c.title, c.note, c.view_state, c.share, c.created_at,
            ib.custom_region, ab.assessment_date::text AS before_date, aa.assessment_date::text AS after_date,
            ib.treatment_month AS before_month, ia.treatment_month AS after_month
       FROM hair_comparisons c
       JOIN hair_images ib ON ib.id = c.before_id JOIN hair_assessments ab ON ab.id = ib.assessment_id
       JOIN hair_images ia ON ia.id = c.after_id JOIN hair_assessments aa ON aa.id = ia.assessment_id
      WHERE c.patient_id = $1 ORDER BY c.created_at DESC`,
    [patientId],
  );
}

// ---------------------------------------------------------------------------
// Reports

export interface Selection {
  assessmentIds: string[];
  imageIds: string[];
  comparisonIds: string[];
  findingIds: string[];
  prescriptionIds: string[];
  summary: string | null;
  recommendations: string | null;
  followUpDate: string | null;
  followUpNotes: string | null;
}

const EMPTY: Selection = {
  assessmentIds: [],
  imageIds: [],
  comparisonIds: [],
  findingIds: [],
  prescriptionIds: [],
  summary: null,
  recommendations: null,
  followUpDate: null,
  followUpNotes: null,
};

/** New draft, pre-filled from the items the doctor marked "include in patient report". */
export async function createReport(actor: string, patientId: string, assessmentId: string | null, title: string) {
  const patient = await getLivePatient(patientId);
  const selection: Selection = { ...EMPTY };
  if (assessmentId) {
    const a = await getAssessment(assessmentId);
    if (a.patient_id !== patient.id) throw badRequest('That assessment belongs to another patient.');
    selection.assessmentIds = [a.id];
    selection.imageIds = (await query<{ id: string }>(`SELECT id FROM hair_images WHERE assessment_id = $1 AND share AND deleted_at IS NULL AND replaced_by IS NULL`, [a.id])).map((r) => r.id);
    selection.findingIds = (await query<{ id: string }>(`SELECT id FROM hair_findings WHERE assessment_id = $1 AND share`, [a.id])).map((r) => r.id);
    selection.prescriptionIds = (await query<{ id: string }>(`SELECT id FROM hair_prescriptions WHERE assessment_id = $1 AND share AND status = 'approved'`, [a.id])).map((r) => r.id);
    selection.summary = a.patient_summary;
    selection.followUpDate = a.follow_up_date;
    selection.followUpNotes = a.follow_up_notes;
  }
  selection.comparisonIds = (await query<{ id: string }>(`SELECT id FROM hair_comparisons WHERE patient_id = $1 AND share`, [patient.id])).map((r) => r.id);
  const id = uuid();
  await query(
    `INSERT INTO hair_reports (id, patient_id, assessment_id, title, selection, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, patient.id, assessmentId, title, JSON.stringify(selection), actor],
  );
  await audit({ actor, action: 'report.create', entity: 'report', entityId: id, patientId: patient.id });
  return id;
}

interface ReportRow {
  id: string;
  patient_id: string;
  assessment_id: string | null;
  title: string;
  status: string;
  selection: Selection;
  published_snapshot: unknown;
  published_at: Date | null;
  updated_at: Date;
}

export async function getReport(id: string): Promise<ReportRow> {
  const row = await queryOne<ReportRow>('SELECT * FROM hair_reports WHERE id = $1', [id]);
  if (!row) throw notFound();
  return row;
}

export async function updateReport(actor: string, id: string, patch: { title?: string; selection?: Selection }) {
  const r = await getReport(id);
  await query(`UPDATE hair_reports SET title = coalesce($2, title), selection = coalesce($3, selection), updated_at = now() WHERE id = $1`, [
    id,
    patch.title ?? null,
    patch.selection ? JSON.stringify(patch.selection) : null,
  ]);
  await audit({ actor, action: 'report.update', entity: 'report', entityId: id, patientId: r.patient_id });
}

export interface PatientSnapshot {
  title: string;
  publishedAt: string | null;
  doctorName: string;
  assessments: { id: string; date: string; treatmentMonth: number | null }[];
  summary: string | null;
  recommendations: string | null;
  followUp: { date: string | null; notes: string | null };
  snapshots: {
    imageId: string;
    region: string;
    regionName: { en: string; ar: string };
    capturedAt: string;
    assessmentDate: string;
    treatmentMonth: number | null;
    label: string | null;
    note: string | null;
  }[];
  comparisons: {
    region: string;
    regionName: { en: string; ar: string };
    title: string | null;
    note: string | null;
    before: { imageId: string; date: string; treatmentMonth: number | null };
    after: { imageId: string; date: string; treatmentMonth: number | null };
  }[];
  /** key and imageId since 2026-12-13 (plain-language report); older snapshots lack them. */
  findings: {
    key?: string;
    imageId?: string | null;
    name: { en: string; ar: string };
    value: { en: string; ar: string };
    regionName: { en: string; ar: string } | null;
    note: string | null;
  }[];
  prescriptions: {
    date: string;
    doctorName: string;
    diagnosis: string | null;
    items: { name: string; dosage: string; frequency: string; duration: string; instructions: string }[];
    notes: string | null;
    roshetaUrl: string | null;
    /** The signed Rosheta sheet as it was published (since 2026-12-13; older snapshots have none). */
    sheet?: RoshetaSheet | null;
  }[];
}

/**
 * Builds the patient-facing copy from the doctor's selection. Only approved
 * images, reviewed findings, approved prescriptions and comparisons of
 * approved images get in; anything else is listed under `excluded` with the
 * reason (shown in the preview, never to the patient). Never includes private
 * notes, AI raw output, confidence or detections.
 */
export async function buildSnapshot(reportId: string) {
  const r = await getReport(reportId);
  const sel: Selection = { ...EMPTY, ...(r.selection ?? {}) };
  const excluded: { kind: string; id: string; reason: string }[] = [];
  const both = (s: string | null | undefined) => ({ en: s ?? '', ar: s ?? '' });

  const images = sel.imageIds.length
    ? await query<ImageRow & { assessment_date: string }>(
        `SELECT i.*, a.assessment_date::text AS assessment_date FROM hair_images i JOIN hair_assessments a ON a.id = i.assessment_id WHERE i.id = ANY($1)`,
        [sel.imageIds],
      )
    : [];
  const snapshots: PatientSnapshot['snapshots'] = [];
  for (const imageId of sel.imageIds) {
    const i = images.find((x) => x.id === imageId);
    if (!i || i.patient_id !== r.patient_id) excluded.push({ kind: 'image', id: imageId, reason: 'not this patient’s image' });
    else if (i.deleted_at || i.replaced_by) excluded.push({ kind: 'image', id: imageId, reason: 'removed or replaced' });
    else if (i.review_status !== 'approved') excluded.push({ kind: 'image', id: imageId, reason: 'assessment not approved yet' });
    else
      snapshots.push({
        imageId: i.id,
        region: i.region,
        regionName: { en: regionName(i.region, i.custom_region, 'en'), ar: regionName(i.region, i.custom_region, 'ar') },
        capturedAt: new Date(i.captured_at).toISOString(),
        assessmentDate: i.assessment_date,
        treatmentMonth: i.treatment_month,
        label: i.label,
        note: i.doctor_note,
      });
  }

  const comparisons: PatientSnapshot['comparisons'] = [];
  if (sel.comparisonIds.length) {
    const rows = await query<{
      id: string; patient_id: string; region: string; title: string | null; note: string | null; custom_region: string | null;
      before_id: string; after_id: string; b_status: string; a_status: string; b_del: Date | null; a_del: Date | null;
      b_date: string; a_date: string; b_month: number | null; a_month: number | null;
    }>(
      `SELECT c.id, c.patient_id, c.region, c.title, c.note, ib.custom_region, c.before_id, c.after_id,
              ib.review_status AS b_status, ia.review_status AS a_status, ib.deleted_at AS b_del, ia.deleted_at AS a_del,
              ab.assessment_date::text AS b_date, aa.assessment_date::text AS a_date, ib.treatment_month AS b_month, ia.treatment_month AS a_month
         FROM hair_comparisons c
         JOIN hair_images ib ON ib.id = c.before_id JOIN hair_assessments ab ON ab.id = ib.assessment_id
         JOIN hair_images ia ON ia.id = c.after_id JOIN hair_assessments aa ON aa.id = ia.assessment_id
        WHERE c.id = ANY($1)`,
      [sel.comparisonIds],
    );
    for (const cid of sel.comparisonIds) {
      const c = rows.find((x) => x.id === cid);
      if (!c || c.patient_id !== r.patient_id) excluded.push({ kind: 'comparison', id: cid, reason: 'not this patient’s comparison' });
      else if (c.b_del || c.a_del) excluded.push({ kind: 'comparison', id: cid, reason: 'an image was removed' });
      else if (c.b_status !== 'approved' || c.a_status !== 'approved') excluded.push({ kind: 'comparison', id: cid, reason: 'both assessments must be approved' });
      else
        comparisons.push({
          region: c.region,
          regionName: { en: regionName(c.region, c.custom_region, 'en'), ar: regionName(c.region, c.custom_region, 'ar') },
          title: c.title,
          note: c.note,
          before: { imageId: c.before_id, date: c.b_date, treatmentMonth: c.b_month },
          after: { imageId: c.after_id, date: c.a_date, treatmentMonth: c.a_month },
        });
    }
  }

  const findings: PatientSnapshot['findings'] = [];
  if (sel.findingIds.length) {
    const rows = await query<{ id: string; assessment_id: string; image_id: string | null; key: string; name: { en: string; ar: string }; value: { display?: string; displayAr?: string } | null; review: string; region: string | null; note: string | null; patient_id: string; a_status: string }>(
      `SELECT f.id, f.assessment_id, f.image_id, f.key, f.name, f.value, f.review, f.region, f.note, a.patient_id, a.status AS a_status
         FROM hair_findings f JOIN hair_assessments a ON a.id = f.assessment_id WHERE f.id = ANY($1)`,
      [sel.findingIds],
    );
    for (const fid of sel.findingIds) {
      const f = rows.find((x) => x.id === fid);
      if (!f || f.patient_id !== r.patient_id) excluded.push({ kind: 'finding', id: fid, reason: 'not this patient’s finding' });
      else if (!['accepted', 'edited', 'added'].includes(f.review) || !f.value?.display) excluded.push({ kind: 'finding', id: fid, reason: 'not reviewed by a doctor' });
      else if (!['approved', 'published'].includes(f.a_status)) excluded.push({ kind: 'finding', id: fid, reason: 'assessment not approved yet' });
      else
        findings.push({
          key: f.key,
          imageId: f.image_id,
          name: f.name ?? both(''),
          value: { en: f.value.display, ar: f.value.displayAr || f.value.display },
          regionName: f.region ? { en: regionName(f.region, null, 'en'), ar: regionName(f.region, null, 'ar') } : null,
          note: f.note,
        });
    }
  }

  const prescriptions: PatientSnapshot['prescriptions'] = [];
  if (sel.prescriptionIds.length) {
    const rows = await query<{ id: string; patient_id: string; status: string; items: PatientSnapshot['prescriptions'][number]['items']; diagnosis: string | null; notes: string | null; doctor_name: string; approved_at: Date | null; rosheta_id: string | null; rosheta_token: string | null }>(
      `SELECT id, patient_id, status, items, diagnosis, notes, doctor_name, approved_at, rosheta_id, rosheta_token FROM hair_prescriptions WHERE id = ANY($1)`,
      [sel.prescriptionIds],
    );
    const sheets = await roshetaSheets(rows.map((x) => x.rosheta_id).filter((x): x is string => Boolean(x)));
    for (const pid of sel.prescriptionIds) {
      const p = rows.find((x) => x.id === pid);
      if (!p || p.patient_id !== r.patient_id) excluded.push({ kind: 'prescription', id: pid, reason: 'not this patient’s prescription' });
      else if (p.status !== 'approved') excluded.push({ kind: 'prescription', id: pid, reason: 'not approved' });
      else
        prescriptions.push({
          date: (p.approved_at ?? new Date()).toISOString().slice(0, 10),
          doctorName: p.doctor_name,
          diagnosis: p.diagnosis,
          items: p.items,
          notes: p.notes,
          roshetaUrl: p.rosheta_token ? `https://rosheta.drmahermahmoud.com/p/${p.rosheta_token}` : null,
          sheet: (p.rosheta_id && sheets.get(p.rosheta_id)) || null,
        });
    }
  }

  const assessments = sel.assessmentIds.length
    ? await query<{ id: string; patient_id: string; date: string; treatment_month: number | null; doctor_name: string }>(
        `SELECT id, patient_id, assessment_date::text AS date, treatment_month, doctor_name FROM hair_assessments WHERE id = ANY($1) ORDER BY assessment_date`,
        [sel.assessmentIds],
      )
    : [];
  const own = assessments.filter((a) => a.patient_id === r.patient_id);

  const snapshot: PatientSnapshot = {
    title: r.title,
    publishedAt: null,
    doctorName: own[own.length - 1]?.doctor_name ?? '',
    assessments: own.map((a) => ({ id: a.id, date: a.date, treatmentMonth: a.treatment_month })),
    summary: sel.summary,
    recommendations: sel.recommendations,
    followUp: { date: sel.followUpDate, notes: sel.followUpNotes },
    snapshots,
    comparisons,
    findings,
    prescriptions,
  };
  const imageIds = [...new Set([...snapshots.map((s) => s.imageId), ...comparisons.flatMap((c) => [c.before.imageId, c.after.imageId])])];
  return { report: r, snapshot, imageIds, excluded };
}

export async function publishReport(actor: string, id: string) {
  const { report, snapshot, imageIds } = await buildSnapshot(id);
  const nothing =
    !snapshot.snapshots.length && !snapshot.comparisons.length && !snapshot.findings.length && !snapshot.prescriptions.length && !snapshot.summary;
  if (nothing) throw conflict('Nothing in this report can be shared yet. Approve the assessment and choose what to include.', 'empty_report');
  await transaction(async (tx) => {
    const published = { ...snapshot, publishedAt: new Date().toISOString() };
    await tx.query(
      `UPDATE hair_reports SET status = 'published', published_snapshot = $2, published_at = now(), published_by = $3, updated_at = now() WHERE id = $1`,
      [id, JSON.stringify(published), actor],
    );
    await tx.query('DELETE FROM hair_report_images WHERE report_id = $1', [id]);
    for (const imageId of imageIds) await tx.query('INSERT INTO hair_report_images (report_id, image_id) VALUES ($1,$2)', [id, imageId]);
    for (const a of snapshot.assessments) {
      await tx.query(`UPDATE hair_assessments SET status = 'published', updated_at = now() WHERE id = $1 AND status = 'approved'`, [a.id]);
    }
    await audit(
      { actor, action: report.status === 'published' ? 'report.republish' : 'report.publish', entity: 'report', entityId: id, patientId: report.patient_id, details: { images: imageIds.length } },
      tx,
    );
  });
}

export async function unpublishReport(actor: string, id: string) {
  const r = await getReport(id);
  await transaction(async (tx) => {
    await tx.query(`UPDATE hair_reports SET status = 'unpublished', updated_at = now() WHERE id = $1`, [id]);
    await tx.query('DELETE FROM hair_report_images WHERE report_id = $1', [id]);
    await audit({ actor, action: 'report.unpublish', entity: 'report', entityId: id, patientId: r.patient_id }, tx);
  });
}

export async function listReports(patientId: string) {
  return query(
    `SELECT id, assessment_id, title, status, published_at, updated_at, created_at FROM hair_reports WHERE patient_id = $1 ORDER BY created_at DESC`,
    [patientId],
  );
}

/** What a patient sees: published snapshots only. */
export async function publishedReports(patientIds: string[]) {
  if (!patientIds.length) return [];
  const rows = await query<{ id: string; published_snapshot: PatientSnapshot; published_at: Date }>(
    `SELECT id, published_snapshot, published_at FROM hair_reports WHERE patient_id = ANY($1) AND status = 'published' ORDER BY published_at DESC`,
    [patientIds],
  );
  return rows.map((r) => ({ id: r.id, ...r.published_snapshot }));
}

/** Patient-side access to one image: only if it is in one of their published reports. */
export async function imagePublishedFor(imageId: string, patientIds: string[]): Promise<boolean> {
  if (!patientIds.length) return false;
  const row = await queryOne(
    `SELECT 1 AS ok FROM hair_report_images ri JOIN hair_reports r ON r.id = ri.report_id
      WHERE ri.image_id = $1 AND r.status = 'published' AND r.patient_id = ANY($2) LIMIT 1`,
    [imageId, patientIds],
  );
  return Boolean(row);
}

/** Hair record ids belonging to a signed-in account (following merges). */
export async function patientIdsForAccount(accountId: string): Promise<string[]> {
  const rows = await query<{ id: string }>('SELECT id FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL', [accountId]);
  return rows.map((r) => r.id);
}
