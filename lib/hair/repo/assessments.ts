import { currentHairEngine } from '@/lib/hair-ai';
import type { Finding as AiFinding, HairAnalysisResult } from '@/lib/hair-ai/types';
import { audit } from '../audit';
import { query, queryOne, transaction, type Tx } from '../db';
import { badRequest, conflict, notFound } from '../http';
import { processImage, standardInput, validateOriginal, type Crop } from '../images';
import { isRegion } from '../regions';
import { forward, statusIndex, type AssessmentStatus } from '../status';
import { putFile, readFile, removeFiles, storagePath } from '../storage';
import { uuid } from '../tokens';
import { getLivePatient, patientDTO } from './patients';
import { roshetaSheets } from './prescriptions';

/**
 * Assessments, snapshots (images), analysis runs, overlay detections and
 * findings. History is append-only: images are replaced by new rows, AI rows
 * are never edited (doctor corrections supersede them), analyses are kept.
 */

export interface AssessmentRow {
  id: string;
  patient_id: string;
  doctor_email: string;
  doctor_name: string;
  assessment_date: string;
  treatment_month: number | null;
  status: AssessmentStatus;
  treatment_status: string;
  clinical_notes: string | null;
  patient_summary: string | null;
  follow_up_date: string | null;
  follow_up_notes: string | null;
  previous_assessment_id: string | null;
  approved_at: Date | null;
  approved_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ImageRow {
  id: string;
  assessment_id: string;
  patient_id: string;
  region: string;
  custom_region: string | null;
  original_path: string;
  processed_path: string;
  thumb_path: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  width: number;
  height: number;
  rotation: number;
  crop: Crop | null;
  source: string;
  capture_meta: Record<string, unknown>;
  field_of_view_mm: number | null;
  captured_at: Date;
  treatment_month: number | null;
  label: string | null;
  doctor_note: string | null;
  quality: HairAnalysisResult['quality'] | null;
  quality_ok: boolean | null;
  quality_override: string | null;
  review_status: string;
  share: boolean;
  replaced_by: string | null;
  deleted_at: Date | null;
  capture_session_id: string | null;
  created_by: string;
  created_at: Date;
}

const ASSESSMENT_COLS = `id, patient_id, doctor_email, doctor_name, assessment_date::text AS assessment_date, treatment_month, status,
  treatment_status, clinical_notes, patient_summary, follow_up_date::text AS follow_up_date, follow_up_notes,
  previous_assessment_id, approved_at, approved_by, created_at, updated_at`;

export async function getAssessment(id: string, tx?: Tx): Promise<AssessmentRow> {
  const sql = `SELECT ${ASSESSMENT_COLS} FROM hair_assessments WHERE id = $1`;
  const row = tx ? (await tx.query<AssessmentRow>(sql, [id])).rows[0] : await queryOne<AssessmentRow>(sql, [id]);
  if (!row) throw notFound();
  return row;
}

/** Approved (or published) assessments are locked until a doctor reopens them. */
export function assertEditable(a: AssessmentRow) {
  if (statusIndex(a.status) >= statusIndex('approved')) {
    throw conflict('This assessment is approved. Reopen it to make changes.', 'locked');
  }
}

async function setStatus(tx: Tx, a: AssessmentRow, next: AssessmentStatus) {
  const target = forward(a.status, next);
  if (target !== a.status) {
    await tx.query('UPDATE hair_assessments SET status = $2, updated_at = now() WHERE id = $1', [a.id, target]);
    a.status = target;
  }
}

export async function createAssessment(
  staff: { email: string; name: string },
  input: { patientId: string; date: string; treatmentMonth: number | null; previousAssessmentId: string | null },
) {
  const patient = await getLivePatient(input.patientId);
  return transaction(async (tx) => {
    let previous = input.previousAssessmentId;
    if (previous) {
      const prev = (await tx.query('SELECT patient_id FROM hair_assessments WHERE id = $1', [previous])).rows[0];
      if (!prev || prev.patient_id !== patient.id) throw badRequest('The previous assessment belongs to another patient.');
    } else {
      previous =
        (await tx.query<{ id: string }>('SELECT id FROM hair_assessments WHERE patient_id = $1 ORDER BY assessment_date DESC, created_at DESC LIMIT 1', [patient.id]))
          .rows[0]?.id ?? null;
    }
    const id = uuid();
    await tx.query(
      `INSERT INTO hair_assessments (id, patient_id, doctor_email, doctor_name, assessment_date, treatment_month, previous_assessment_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, patient.id, staff.email, staff.name || staff.email, input.date, input.treatmentMonth, previous],
    );
    await tx.query('UPDATE hair_patients SET updated_at = now() WHERE id = $1', [patient.id]);
    await audit({ actor: staff.email, action: 'assessment.create', entity: 'assessment', entityId: id, patientId: patient.id }, tx);
    return id;
  });
}

export function imageDTO(i: ImageRow) {
  return {
    id: i.id,
    assessmentId: i.assessment_id,
    region: i.region,
    customRegion: i.custom_region,
    width: i.width,
    height: i.height,
    rotation: i.rotation,
    crop: i.crop,
    source: i.source,
    captureMeta: i.capture_meta,
    fieldOfViewMm: i.field_of_view_mm,
    capturedAt: i.captured_at,
    treatmentMonth: i.treatment_month,
    label: i.label,
    doctorNote: i.doctor_note,
    quality: i.quality,
    qualityOk: i.quality_ok,
    qualityOverride: i.quality_override,
    reviewStatus: i.review_status,
    share: i.share,
    createdAt: i.created_at,
  };
}

const LIVE_IMAGE = 'deleted_at IS NULL AND replaced_by IS NULL';
/**
 * Results that belong to the visit as it is now: a doctor's own (no photo), or
 * from a photo still in the visit. Results of a removed or replaced photo stay
 * in the file as history but are never reviewed, shared or published.
 */
export const LIVE_FINDING = `(hair_findings.image_id IS NULL OR EXISTS (
  SELECT 1 FROM hair_images li WHERE li.id = hair_findings.image_id AND li.deleted_at IS NULL AND li.replaced_by IS NULL))`;

export async function getAssessmentFull(id: string) {
  const a = await getAssessment(id);
  const patient = await getLivePatient(a.patient_id);
  const images = await query<ImageRow>(`SELECT * FROM hair_images WHERE assessment_id = $1 AND ${LIVE_IMAGE} ORDER BY captured_at, created_at`, [id]);
  const imageIds = images.map((i) => i.id);
  const analyses = imageIds.length
    ? await query<{ id: string; image_id: string; status: string; engine: string; engine_version: string; result: HairAnalysisResult | null; error: string | null; created_at: Date }>(
        `SELECT DISTINCT ON (image_id) id, image_id, status, engine, engine_version, result, error, created_at
           FROM hair_analyses WHERE image_id = ANY($1) ORDER BY image_id, created_at DESC`,
        [imageIds],
      )
    : [];
  const detections = imageIds.length
    ? await query(
        `SELECT id, image_id, analysis_id, kind, geometry, attrs, confidence, origin, state, supersedes
           FROM hair_detections WHERE image_id = ANY($1) AND state = 'active' ORDER BY created_at`,
        [imageIds],
      )
    : [];
  const findings = await query(
    `SELECT id, image_id, analysis_id, region, key, name, kind, ai_value, value, confidence, limitations, origin, review, note, share, reviewed_by, reviewed_at
       FROM hair_findings WHERE assessment_id = $1 AND ${LIVE_FINDING} ORDER BY created_at`,
    [id],
  );
  const previous = a.previous_assessment_id
    ? await query<ImageRow>(`SELECT * FROM hair_images WHERE assessment_id = $1 AND ${LIVE_IMAGE} ORDER BY captured_at`, [a.previous_assessment_id])
    : [];
  const prevAssessment = a.previous_assessment_id ? await getAssessment(a.previous_assessment_id).catch(() => null) : null;
  const rxRows = await query<{ rosheta_id: string | null } & Record<string, unknown>>(
    `SELECT id, status, items, diagnosis, notes, language, share, rosheta_id, rosheta_token, approved_at, created_at, doctor_name
       FROM hair_prescriptions WHERE assessment_id = $1 ORDER BY created_at`,
    [id],
  );
  // Signed ones carry their Rosheta sheet, read back from Rosheta.
  const sheets = await roshetaSheets(rxRows.map((r) => r.rosheta_id).filter((x): x is string => Boolean(x)));
  const prescriptions = rxRows.map(({ rosheta_id, ...r }) => ({ ...r, sheet: (rosheta_id && sheets.get(rosheta_id)) || null }));
  const reports = await query(
    `SELECT id, title, status, published_at, updated_at FROM hair_reports WHERE assessment_id = $1 ORDER BY created_at`,
    [id],
  );
  return {
    assessment: assessmentDTO(a),
    patient: patientDTO(patient),
    images: images.map((i) => ({
      ...imageDTO(i),
      analysis: (() => {
        const an = analyses.find((x) => x.image_id === i.id);
        if (!an) return null;
        return {
          id: an.id,
          status: an.status,
          engine: `${an.engine} ${an.engine_version}`,
          error: an.error,
          refused: an.result?.refused ?? false,
          forced: an.result?.forced ?? false,
          scale: an.result?.scale ?? null,
          limitations: an.result?.limitations ?? [],
          createdAt: an.created_at,
        };
      })(),
    })),
    detections,
    findings,
    previous: prevAssessment
      ? { assessment: assessmentDTO(prevAssessment), images: previous.map(imageDTO) }
      : null,
    prescriptions,
    reports,
  };
}

export function assessmentDTO(a: AssessmentRow) {
  return {
    id: a.id,
    patientId: a.patient_id,
    doctorName: a.doctor_name,
    doctorEmail: a.doctor_email,
    date: a.assessment_date,
    treatmentMonth: a.treatment_month,
    status: a.status,
    treatmentStatus: a.treatment_status,
    clinicalNotes: a.clinical_notes,
    patientSummary: a.patient_summary,
    followUpDate: a.follow_up_date,
    followUpNotes: a.follow_up_notes,
    previousAssessmentId: a.previous_assessment_id,
    approvedAt: a.approved_at,
    approvedBy: a.approved_by,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}

export async function listPatientAssessments(patientId: string) {
  const rows = await query<AssessmentRow & { images: number }>(
    `SELECT ${ASSESSMENT_COLS}, (SELECT count(*)::int FROM hair_images i WHERE i.assessment_id = a.id AND i.deleted_at IS NULL AND i.replaced_by IS NULL) AS images
       FROM hair_assessments a WHERE patient_id = $1 ORDER BY assessment_date DESC, created_at DESC`,
    [patientId],
  );
  return rows.map((r) => ({ ...assessmentDTO(r), images: r.images }));
}

export async function updateAssessment(
  actor: string,
  id: string,
  patch: Partial<{
    assessment_date: string;
    treatment_month: number | null;
    treatment_status: string;
    clinical_notes: string | null;
    patient_summary: string | null;
    follow_up_date: string | null;
    follow_up_notes: string | null;
  }>,
) {
  const fields = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!fields.length) return;
  const a = await getAssessment(id);
  // Treatment status and follow-up stay editable after approval (they are plans, not findings).
  const alwaysEditable = new Set(['treatment_status', 'follow_up_date', 'follow_up_notes']);
  if (fields.some(([k]) => !alwaysEditable.has(k))) assertEditable(a);
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  await query(`UPDATE hair_assessments SET ${sets}, updated_at = now() WHERE id = $1`, [id, ...fields.map(([, v]) => v)]);
  await audit({ actor, action: 'assessment.update', entity: 'assessment', entityId: id, patientId: a.patient_id, details: { fields: fields.map(([k]) => k) } });
}

/** Approve: every AI proposal must have been accepted, edited or rejected first. */
/** Every AI result must have had the doctor's own decision; there is no way to accept them all at once. */
export async function assertAllReviewed(assessmentId: string, tx?: Tx) {
  const sql = `SELECT count(*)::int AS n FROM hair_findings WHERE assessment_id = $1 AND review = 'proposed' AND ${LIVE_FINDING}`;
  const n = tx ? (await tx.query<{ n: number }>(sql, [assessmentId])).rows[0].n : ((await queryOne<{ n: number }>(sql, [assessmentId]))?.n ?? 0);
  if (n > 0) throw conflict(`${n} AI ${n === 1 ? 'finding still needs' : 'findings still need'} your review (accept, edit or reject).`, 'pending_review');
}

export async function approveAssessment(actor: string, id: string) {
  return transaction(async (tx) => {
    const a = (await tx.query<AssessmentRow>(`SELECT ${ASSESSMENT_COLS} FROM hair_assessments WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!a) throw notFound();
    assertEditable(a);
    const imgs = await tx.query(`SELECT 1 FROM hair_images WHERE assessment_id = $1 AND ${LIVE_IMAGE}`, [id]);
    if (!imgs.rowCount) throw conflict('Add at least one image before approving.', 'no_images');
    await assertAllReviewed(id, tx);
    await tx.query(
      `UPDATE hair_images SET review_status = 'approved', updated_at = now() WHERE assessment_id = $1 AND ${LIVE_IMAGE} AND review_status <> 'rejected'`,
      [id],
    );
    await tx.query(`UPDATE hair_assessments SET status = 'approved', approved_at = now(), approved_by = $2, updated_at = now() WHERE id = $1`, [id, actor]);
    await audit({ actor, action: 'assessment.approve', entity: 'assessment', entityId: id, patientId: a.patient_id }, tx);
  });
}

/** Reopen an approved assessment for changes. Published reports keep their frozen copy until republished. */
export async function reopenAssessment(actor: string, id: string) {
  const a = await getAssessment(id);
  if (statusIndex(a.status) < statusIndex('approved')) return;
  await query(`UPDATE hair_assessments SET status = 'doctor_reviewed', approved_at = NULL, approved_by = NULL, updated_at = now() WHERE id = $1`, [id]);
  await audit({ actor, action: 'assessment.reopen', entity: 'assessment', entityId: id, patientId: a.patient_id });
}

// ---------------------------------------------------------------------------
// Images

export interface ImageMeta {
  region: string;
  customRegion: string | null;
  source: string;
  capturedAt: Date | null;
  fieldOfViewMm: number | null;
  treatmentMonth: number | null;
  label: string | null;
  note: string | null;
  captureMeta: Record<string, string | number | boolean | null>;
  replaces: string | null;
  captureSessionId?: string | null;
}

export async function addImage(actor: string, createdBy: string, assessmentId: string, bytes: Buffer, meta: ImageMeta) {
  if (!isRegion(meta.region)) throw badRequest('Choose the scalp region for this image.');
  if (meta.region === 'custom' && !meta.customRegion) throw badRequest('Name the custom region.');
  const a = await getAssessment(assessmentId);
  assertEditable(a);
  const intake = await validateOriginal(bytes);
  const { processed, width, height, thumb } = await processImage(intake.original);

  const id = uuid();
  const paths = {
    original: storagePath(a.patient_id, id, 'original', intake.ext),
    processed: storagePath(a.patient_id, id, 'processed', 'jpg'),
    thumb: storagePath(a.patient_id, id, 'thumb', 'jpg'),
  };
  await putFile(paths.original, intake.original, intake.contentType);
  await putFile(paths.processed, processed, 'image/jpeg');
  await putFile(paths.thumb, thumb, 'image/jpeg');

  try {
    return await transaction(async (tx) => {
      const locked = (await tx.query<AssessmentRow>(`SELECT ${ASSESSMENT_COLS} FROM hair_assessments WHERE id = $1 FOR UPDATE`, [assessmentId])).rows[0];
      assertEditable(locked);
      if (meta.replaces) {
        const old = (await tx.query<ImageRow>('SELECT * FROM hair_images WHERE id = $1 FOR UPDATE', [meta.replaces])).rows[0];
        if (!old || old.assessment_id !== assessmentId || old.replaced_by || old.deleted_at) throw badRequest('The image to replace was not found in this assessment.');
      }
      await tx.query(
        `INSERT INTO hair_images (id, assessment_id, patient_id, region, custom_region, original_path, processed_path, thumb_path,
            content_type, byte_size, sha256, width, height, source, capture_meta, field_of_view_mm, captured_at, treatment_month,
            label, doctor_note, capture_session_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          id, assessmentId, a.patient_id, meta.region, meta.region === 'custom' ? meta.customRegion : null,
          paths.original, paths.processed, paths.thumb, intake.contentType, intake.original.length, intake.sha256,
          width, height, meta.source, JSON.stringify(meta.captureMeta), meta.fieldOfViewMm, meta.capturedAt ?? new Date(),
          meta.treatmentMonth ?? locked.treatment_month, meta.label, meta.note, meta.captureSessionId ?? null, createdBy,
        ],
      );
      if (meta.replaces) await tx.query('UPDATE hair_images SET replaced_by = $2, updated_at = now() WHERE id = $1', [meta.replaces, id]);
      await setStatus(tx, locked, 'images_uploaded');
      await audit(
        {
          actor,
          action: meta.replaces ? 'image.replace' : 'image.add',
          entity: 'image',
          entityId: id,
          patientId: a.patient_id,
          details: { assessmentId, region: meta.region, source: meta.source, replaces: meta.replaces },
        },
        tx,
      );
      const row = (await tx.query<ImageRow>('SELECT * FROM hair_images WHERE id = $1', [id])).rows[0];
      return row;
    });
  } catch (error) {
    await removeFiles(Object.values(paths));
    throw error;
  }
}

export async function getImage(id: string): Promise<ImageRow> {
  const row = await queryOne<ImageRow>('SELECT * FROM hair_images WHERE id = $1', [id]);
  if (!row) throw notFound();
  return row;
}

export async function updateImage(
  actor: string,
  id: string,
  patch: Partial<{
    region: string;
    custom_region: string | null;
    label: string | null;
    doctor_note: string | null;
    treatment_month: number | null;
    captured_at: Date;
    field_of_view_mm: number | null;
    share: boolean;
    review_status: string;
  }>,
) {
  const img = await getImage(id);
  if (img.deleted_at || img.replaced_by) throw conflict('This image was replaced or removed.');
  const a = await getAssessment(img.assessment_id);
  // Sharing and the note shown to the patient may change after approval; the rest may not.
  const lateOk = new Set(['share', 'label', 'doctor_note']);
  const fields = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (fields.some(([k]) => !lateOk.has(k))) assertEditable(a);
  if (patch.region !== undefined && !isRegion(patch.region)) throw badRequest('Unknown region.');
  if (!fields.length) return img;
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const row = await queryOne<ImageRow>(`UPDATE hair_images SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`, [id, ...fields.map(([, v]) => v)]);
  await audit({ actor, action: 'image.update', entity: 'image', entityId: id, patientId: img.patient_id, details: { fields: fields.map(([k]) => k) } });
  return row!;
}

/** Share or unshare several snapshots at once; each row changes independently. */
export async function setImagesShared(actor: string, imageIds: string[], share: boolean, patientId: string) {
  const rows = await query<{ id: string }>(
    `UPDATE hair_images SET share = $2, updated_at = now() WHERE id = ANY($1) AND patient_id = $3 AND ${LIVE_IMAGE} RETURNING id`,
    [imageIds, share, patientId],
  );
  await audit({ actor, action: share ? 'image.share' : 'image.unshare', entity: 'image', patientId, details: { imageIds: rows.map((r) => r.id) } });
  return rows.length;
}

/** Rotate / crop: a new snapshot row from the same original; the old one points to it. */
export async function transformImage(actor: string, id: string, rotation: 0 | 90 | 180 | 270, crop: Crop | null) {
  const img = await getImage(id);
  if (img.deleted_at || img.replaced_by) throw conflict('This image was replaced or removed.');
  const a = await getAssessment(img.assessment_id);
  assertEditable(a);
  const original = await readFile(img.original_path);
  if (!original) throw notFound();
  const { processed, width, height, thumb } = await processImage(original, rotation, crop);
  const newId = uuid();
  const paths = {
    processed: storagePath(img.patient_id, newId, 'processed', 'jpg'),
    thumb: storagePath(img.patient_id, newId, 'thumb', 'jpg'),
  };
  await putFile(paths.processed, processed, 'image/jpeg');
  await putFile(paths.thumb, thumb, 'image/jpeg');
  try {
    await transaction(async (tx) => {
      await tx.query(
        `INSERT INTO hair_images (id, assessment_id, patient_id, region, custom_region, original_path, processed_path, thumb_path,
           content_type, byte_size, sha256, width, height, rotation, crop, source, capture_meta, field_of_view_mm, captured_at,
           treatment_month, label, doctor_note, share, capture_session_id, created_by)
         SELECT $2, assessment_id, patient_id, region, custom_region, original_path, $3, $4, content_type, byte_size, sha256,
                $5, $6, $7, $8, source, capture_meta, field_of_view_mm, captured_at, treatment_month, label, doctor_note, share,
                capture_session_id, $9
           FROM hair_images WHERE id = $1`,
        [id, newId, paths.processed, paths.thumb, width, height, rotation, crop ? JSON.stringify(crop) : null, actor],
      );
      await tx.query('UPDATE hair_images SET replaced_by = $2, updated_at = now() WHERE id = $1', [id, newId]);
      await audit({ actor, action: 'image.transform', entity: 'image', entityId: newId, patientId: img.patient_id, details: { from: id, rotation, cropped: Boolean(crop) } }, tx);
    });
  } catch (error) {
    await removeFiles(Object.values(paths));
    throw error;
  }
  return newId;
}

export async function deleteImage(actor: string, id: string) {
  const img = await getImage(id);
  const a = await getAssessment(img.assessment_id);
  assertEditable(a);
  await query('UPDATE hair_images SET deleted_at = now(), share = false, updated_at = now() WHERE id = $1 AND deleted_at IS NULL', [id]);
  await audit({ actor, action: 'image.remove', entity: 'image', entityId: id, patientId: img.patient_id });
}

// ---------------------------------------------------------------------------
// Analysis

export async function analyseImage(actor: string, imageId: string, overrideReason: string | null) {
  const img = await getImage(imageId);
  if (img.deleted_at || img.replaced_by) throw conflict('This image was replaced or removed.');
  const a = await getAssessment(img.assessment_id);
  assertEditable(a);
  const engine = currentHairEngine();
  const analysisId = uuid();
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO hair_analyses (id, image_id, engine, engine_version, status, created_by) VALUES ($1,$2,$3,$4,'running',$5)`,
      [analysisId, imageId, engine.id, engine.version, actor],
    );
    await setStatus(tx, a, 'analysis_pending');
  });

  let result: HairAnalysisResult;
  const started = Date.now();
  try {
    const processed = await readFile(img.processed_path);
    if (!processed) throw new Error('Processed image missing from storage.');
    const input = await standardInput(processed);
    result = await engine.analyze({ ...input, fieldOfViewMm: img.field_of_view_mm }, { deadlineMs: 40_000, force: Boolean(overrideReason) });
  } catch (error) {
    await query(`UPDATE hair_analyses SET status = 'failed', error = $2, duration_ms = $3 WHERE id = $1`, [
      analysisId,
      error instanceof Error ? error.message.slice(0, 300) : 'failed',
      Date.now() - started,
    ]);
    await audit({ actor, action: 'analysis.fail', entity: 'image', entityId: imageId, patientId: img.patient_id });
    throw conflict('The analysis could not be completed. Try again, or replace the image.', 'analysis_failed');
  }

  await transaction(async (tx) => {
    await tx.query(`UPDATE hair_analyses SET status = $2, result = $3, duration_ms = $4 WHERE id = $1`, [
      analysisId,
      result.refused ? 'refused' : 'completed',
      JSON.stringify(result),
      result.durationMs,
    ]);
    await tx.query(`UPDATE hair_images SET quality = $2, quality_ok = $3, quality_override = $4, updated_at = now() WHERE id = $1`, [
      imageId,
      JSON.stringify(result.quality),
      result.quality.ok,
      result.quality.ok ? null : overrideReason,
    ]);
    if (result.refused) return;

    // This run replaces the earlier AI results of the image, also the ones already
    // accepted: they were measured differently (another scale, say), so the doctor
    // checks the new ones. A value the doctor wrote themself stays, and the new
    // proposal for the same result is dropped.
    await tx.query(`UPDATE hair_detections SET state = 'rejected', updated_at = now() WHERE image_id = $1 AND origin = 'ai' AND state = 'active'`, [imageId]);
    await tx.query(`UPDATE hair_findings SET review = 'rejected', share = false, updated_at = now(), note = coalesce(note, 'Superseded by a new analysis') WHERE image_id = $1 AND origin = 'ai' AND review IN ('proposed', 'accepted')`, [imageId]);
    const kept = new Set((await tx.query<{ key: string }>(`SELECT key FROM hair_findings WHERE image_id = $1 AND origin = 'ai' AND review = 'edited'`, [imageId])).rows.map((r) => r.key));

    const refToId = new Map<string, string>();
    for (const d of result.detections) {
      const did = uuid();
      refToId.set(d.ref, did);
      await tx.query(
        `INSERT INTO hair_detections (id, image_id, analysis_id, kind, geometry, attrs, confidence, origin, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'ai',$8)`,
        [did, imageId, analysisId, d.kind, JSON.stringify(d.geometry), JSON.stringify({ ...d.attrs, ref: d.ref }), d.confidence, actor],
      );
    }
    for (const f of result.findings) if (!kept.has(f.key)) await insertAiFinding(tx, a.id, img, analysisId, f, refToId);
    await setStatus(tx, a, 'awaiting_review');
  });
  await audit({
    actor,
    action: result.refused ? 'analysis.refused' : 'analysis.complete',
    entity: 'image',
    entityId: imageId,
    patientId: img.patient_id,
    details: { analysisId, engine: `${engine.id}@${engine.version}`, override: Boolean(overrideReason && !result.quality.ok) },
  });
  return { analysisId, refused: result.refused, quality: result.quality };
}

async function insertAiFinding(tx: Tx, assessmentId: string, img: ImageRow, analysisId: string, f: AiFinding, refToId: Map<string, string>) {
  await tx.query(
    `INSERT INTO hair_findings (id, assessment_id, image_id, analysis_id, region, key, name, kind, ai_value, confidence, limitations, origin, review)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ai','proposed')`,
    [
      uuid(), assessmentId, img.id, analysisId, img.region, f.key, JSON.stringify(f.name), f.kind,
      JSON.stringify({ ...f.value, evidence: f.evidence.map((r) => refToId.get(r)).filter(Boolean) }),
      f.confidence, JSON.stringify(f.limitations),
    ],
  );
}

// ---------------------------------------------------------------------------
// Detections (overlay corrections)

const KINDS = ['follicle', 'shaft', 'unit', 'finding', 'annotation'] as const;

function checkGeometry(g: unknown) {
  const geo = g as { type?: string; x?: number; y?: number; r?: number; w?: number; h?: number; points?: { x: number; y: number }[]; text?: string };
  const finite = (...v: unknown[]) => v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000);
  if (!geo || typeof geo !== 'object') throw badRequest('Geometry is missing.');
  if (geo.type === 'point' && finite(geo.x, geo.y, geo.r)) return { type: 'point', x: geo.x, y: geo.y, r: geo.r };
  if (geo.type === 'rect' && finite(geo.x, geo.y, geo.w, geo.h)) return { type: 'rect', x: geo.x, y: geo.y, w: geo.w, h: geo.h };
  if (geo.type === 'polyline' && Array.isArray(geo.points) && geo.points.length >= 2 && geo.points.length <= 500 && geo.points.every((p) => finite(p?.x, p?.y))) {
    return { type: 'polyline', points: geo.points.map((p) => ({ x: p.x, y: p.y })) };
  }
  throw badRequest('Geometry is not valid.');
}

function checkAttrs(attrs: unknown): Record<string, string | number | boolean | null> {
  if (attrs === undefined || attrs === null) return {};
  if (typeof attrs !== 'object' || Array.isArray(attrs)) throw badRequest('Attributes must be an object.');
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(attrs as Record<string, unknown>).slice(0, 20)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 500);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean' || v === null) out[k] = v;
  }
  return out;
}

async function imageForEdit(imageId: string) {
  const img = await getImage(imageId);
  if (img.deleted_at || img.replaced_by) throw conflict('This image was replaced or removed.');
  const a = await getAssessment(img.assessment_id);
  assertEditable(a);
  return { img, a };
}

export async function addDetection(actor: string, imageId: string, body: { kind: unknown; geometry: unknown; attrs: unknown }) {
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest('Unknown detection type.');
  const { img, a } = await imageForEdit(imageId);
  const id = uuid();
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO hair_detections (id, image_id, kind, geometry, attrs, origin, created_by) VALUES ($1,$2,$3,$4,$5,'doctor',$6)`,
      [id, imageId, kind, JSON.stringify(checkGeometry(body.geometry)), JSON.stringify(checkAttrs(body.attrs)), actor],
    );
    await setStatus(tx, a, 'doctor_reviewed');
    await audit({ actor, action: 'detection.add', entity: 'detection', entityId: id, patientId: img.patient_id, details: { kind } }, tx);
  });
  return id;
}

/** Correcting an AI detection creates a doctor row that supersedes it; doctor rows are edited in place. */
export async function updateDetection(actor: string, detectionId: string, body: { geometry?: unknown; attrs?: unknown }) {
  const det = await queryOne<{ id: string; image_id: string; kind: string; geometry: unknown; attrs: Record<string, unknown>; origin: string; state: string }>(
    'SELECT id, image_id, kind, geometry, attrs, origin, state FROM hair_detections WHERE id = $1',
    [detectionId],
  );
  if (!det || det.state !== 'active') throw notFound();
  const { img, a } = await imageForEdit(det.image_id);
  const geometry = body.geometry !== undefined ? checkGeometry(body.geometry) : det.geometry;
  const attrs = body.attrs !== undefined ? { ...det.attrs, ...checkAttrs(body.attrs) } : det.attrs;
  return transaction(async (tx) => {
    let id = det.id;
    if (det.origin === 'ai') {
      id = uuid();
      await tx.query(`UPDATE hair_detections SET state = 'rejected', updated_at = now() WHERE id = $1`, [det.id]);
      await tx.query(
        `INSERT INTO hair_detections (id, image_id, kind, geometry, attrs, origin, supersedes, created_by) VALUES ($1,$2,$3,$4,$5,'doctor',$6,$7)`,
        [id, det.image_id, det.kind, JSON.stringify(geometry), JSON.stringify(attrs), det.id, actor],
      );
    } else {
      await tx.query(`UPDATE hair_detections SET geometry = $2, attrs = $3, updated_at = now() WHERE id = $1`, [id, JSON.stringify(geometry), JSON.stringify(attrs)]);
    }
    await setStatus(tx, a, 'doctor_reviewed');
    await audit({ actor, action: 'detection.correct', entity: 'detection', entityId: id, patientId: img.patient_id, details: { from: det.id, origin: det.origin } }, tx);
    return id;
  });
}

export async function deleteDetection(actor: string, detectionId: string) {
  const det = await queryOne<{ id: string; image_id: string; origin: string; state: string }>('SELECT id, image_id, origin, state FROM hair_detections WHERE id = $1', [detectionId]);
  if (!det || det.state !== 'active') throw notFound();
  const { img, a } = await imageForEdit(det.image_id);
  await transaction(async (tx) => {
    await tx.query(`UPDATE hair_detections SET state = $2, updated_at = now() WHERE id = $1`, [det.id, det.origin === 'ai' ? 'rejected' : 'deleted']);
    await setStatus(tx, a, 'doctor_reviewed');
    await audit({ actor, action: 'detection.delete', entity: 'detection', entityId: det.id, patientId: img.patient_id, details: { origin: det.origin } }, tx);
  });
}

// ---------------------------------------------------------------------------
// Findings review

export async function reviewFinding(
  actor: string,
  findingId: string,
  body: { review: 'accepted' | 'edited' | 'rejected' | null; value: string | null; note: string | null | undefined; share: boolean | null },
) {
  const f = await queryOne<{ id: string; assessment_id: string; origin: string; ai_value: { display?: { en: string; ar?: string } } | null; value: { display?: string } | null }>(
    'SELECT id, assessment_id, origin, ai_value, value FROM hair_findings WHERE id = $1',
    [findingId],
  );
  if (!f) throw notFound();
  const a = await getAssessment(f.assessment_id);
  const onlyShare = body.review === null && body.value === null && body.note === undefined && body.share !== null;
  if (!onlyShare) assertEditable(a);
  if (body.review === 'edited' && !body.value) throw badRequest('Enter the corrected value.');
  if (body.share && body.review === 'rejected') throw badRequest('A rejected finding cannot be shared.');
  await transaction(async (tx) => {
    const sets: string[] = ['updated_at = now()'];
    const params: unknown[] = [findingId];
    if (body.review) {
      // A doctor's own finding stays 'added' unless rejected; an AI finding takes the doctor's verdict.
      // Accepting (or putting back) one the doctor had rewritten keeps their text, and says so.
      const ownText = body.review === 'accepted' && Boolean(f.value?.display) && f.value?.display !== f.ai_value?.display?.en;
      params.push(body.review === 'rejected' ? 'rejected' : f.origin === 'doctor' ? 'added' : ownText ? 'edited' : body.review);
      sets.push(`review = $${params.length}`);
      params.push(actor);
      sets.push(`reviewed_by = $${params.length}, reviewed_at = now()`);
      if (body.review === 'accepted' && f.ai_value) {
        params.push(JSON.stringify({ display: f.ai_value.display?.en ?? '', displayAr: f.ai_value.display?.ar ?? f.ai_value.display?.en ?? '' }));
        sets.push(`value = coalesce(value, $${params.length}::jsonb)`);
      }
    }
    if (body.value !== null) {
      params.push(JSON.stringify({ display: body.value }));
      sets.push(`value = $${params.length}`);
    }
    if (body.note !== undefined) {
      params.push(body.note);
      sets.push(`note = $${params.length}`);
    }
    if (body.share !== null) {
      params.push(body.share);
      sets.push(`share = $${params.length}`);
    }
    if (body.review === 'rejected') sets.push('share = false');
    await tx.query(`UPDATE hair_findings SET ${sets.join(', ')} WHERE id = $1`, params);
    if (!onlyShare) await setStatus(tx, a, 'doctor_reviewed');
    await audit({ actor, action: 'finding.review', entity: 'finding', entityId: findingId, patientId: a.patient_id, details: { review: body.review, share: body.share } }, tx);
  });
}

export async function addFinding(
  actor: string,
  assessmentId: string,
  body: { name: string; value: string; region: string | null; imageId: string | null; note: string | null; kind: 'observation' | 'clinical' },
) {
  const a = await getAssessment(assessmentId);
  assertEditable(a);
  if (body.region && !isRegion(body.region)) throw badRequest('Unknown region.');
  if (body.imageId) {
    const img = await getImage(body.imageId);
    if (img.assessment_id !== assessmentId) throw badRequest('That image belongs to another assessment.');
  }
  const id = uuid();
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO hair_findings (id, assessment_id, image_id, region, key, name, kind, value, origin, review, note, reviewed_by, reviewed_at)
       VALUES ($1,$2,$3,$4,'doctor',$5,$6,$7,'doctor','added',$8,$9,now())`,
      [id, assessmentId, body.imageId, body.region, JSON.stringify({ en: body.name, ar: body.name }), body.kind, JSON.stringify({ display: body.value }), body.note, actor],
    );
    await setStatus(tx, a, 'doctor_reviewed');
    await audit({ actor, action: 'finding.add', entity: 'finding', entityId: id, patientId: a.patient_id }, tx);
  });
  return id;
}
