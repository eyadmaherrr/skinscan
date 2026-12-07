import { audit } from '../audit';
import { query, queryOne } from '../db';
import { deliverReportLink } from '../delivery';
import { badRequest } from '../http';
import { sameLocation } from '../regions';
import { statusIndex } from '../status';
import { acceptRemaining, approveAssessment, getAssessment, updateAssessment, type ImageRow } from './assessments';
import { getLivePatient } from './patients';
import { createReport, createTrackingLink, getReport, publishReport, updateReport, type Selection } from './sharing';

/**
 * "Photos in, report out": the doctor checks the draft on one screen and
 * presses Send. This does what the detailed screens do step by step:
 * accept the AI values the doctor left as they are, share the photos and
 * the kept results, approve the visit, compare each photo with the same
 * region at the last visit, then build and publish the patient report.
 * Each step is safe to repeat, so a Send that failed half-way can be retried.
 */
export async function quickSend(
  actor: string,
  assessmentId: string,
  input: { summary: string | null; followUpDate: string | null; origin: string; locale?: 'en' | 'ar' },
) {
  let a = await getAssessment(assessmentId);
  const patient = await getLivePatient(a.patient_id);

  if (statusIndex(a.status) < statusIndex('approved')) {
    await updateAssessment(actor, a.id, { patient_summary: input.summary, follow_up_date: input.followUpDate });
    await acceptRemaining(actor, a.id);
    await query(
      `UPDATE hair_findings SET share = true, updated_at = now() WHERE assessment_id = $1 AND review <> 'rejected' AND review <> 'proposed'`,
      [a.id],
    );
    await approveAssessment(actor, a.id);
  } else {
    await updateAssessment(actor, a.id, { follow_up_date: input.followUpDate });
  }
  await query(
    `UPDATE hair_images SET share = true, updated_at = now()
      WHERE assessment_id = $1 AND deleted_at IS NULL AND replaced_by IS NULL AND review_status = 'approved'`,
    [a.id],
  );
  a = await getAssessment(a.id);

  // Before/after for each region photographed at this visit and an earlier approved one.
  const current = await query<ImageRow>(
    `SELECT * FROM hair_images WHERE assessment_id = $1 AND deleted_at IS NULL AND replaced_by IS NULL AND review_status = 'approved' ORDER BY captured_at`,
    [a.id],
  );
  const earlier = await query<ImageRow & { assessment_date: string }>(
    `SELECT i.*, x.assessment_date::text AS assessment_date FROM hair_images i JOIN hair_assessments x ON x.id = i.assessment_id
      WHERE i.patient_id = $1 AND i.assessment_id <> $2 AND x.assessment_date <= $3
        AND i.deleted_at IS NULL AND i.replaced_by IS NULL AND i.review_status = 'approved'
      ORDER BY x.assessment_date DESC, i.captured_at DESC`,
    [patient.id, a.id, a.assessment_date],
  );
  const seen = new Set<string>();
  for (const after of current) {
    const key = after.region === 'custom' ? `custom:${(after.custom_region ?? '').toLowerCase()}` : after.region;
    if (seen.has(key)) continue;
    const before = earlier.find((e) => sameLocation(e, after));
    if (!before) continue;
    seen.add(key);
    const existing = await queryOne<{ id: string }>('SELECT id FROM hair_comparisons WHERE before_id = $1 AND after_id = $2', [before.id, after.id]);
    if (existing) {
      await query('UPDATE hair_comparisons SET share = true, updated_at = now() WHERE id = $1', [existing.id]);
      continue;
    }
    await query(
      `INSERT INTO hair_comparisons (id, patient_id, region, before_id, after_id, title, note, view_state, share, created_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, NULL, NULL, '{}', true, $5)`,
      [patient.id, after.region, before.id, after.id, actor],
    );
  }

  // One report per visit: reuse the draft if a Send was already tried.
  const prior = await queryOne<{ id: string }>(
    `SELECT id FROM hair_reports WHERE assessment_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [a.id],
  );
  const reportId = prior?.id ?? (await createReport(actor, patient.id, a.id, 'Hair progress report'));
  const report = await getReport(reportId);
  const visitComparisons = current.length
    ? (await query<{ id: string }>(`SELECT id FROM hair_comparisons WHERE after_id = ANY($1) AND share`, [current.map((i) => i.id)])).map((r) => r.id)
    : [];
  const selection: Selection = {
    ...report.selection,
    assessmentIds: [a.id],
    imageIds: current.map((i) => i.id),
    comparisonIds: visitComparisons,
    findingIds: (await query<{ id: string }>(`SELECT id FROM hair_findings WHERE assessment_id = $1 AND share`, [a.id])).map((r) => r.id),
    summary: a.patient_summary,
    followUpDate: a.follow_up_date,
  };
  await updateReport(actor, reportId, { selection });
  await publishReport(actor, reportId);

  // A patient with a clinic account sees it under "My hair progress"; others get a private link.
  // The link is also texted to the patient (WhatsApp button, SMS fallback).
  let link: string | null = null;
  let texted = false;
  if (patient.phone) {
    link = (await createTrackingLink(actor, patient.id, input.origin)).url;
    const locale = input.locale ?? 'en';
    const visitDate = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${a.assessment_date}T12:00:00Z`),
    );
    texted = await deliverReportLink(patient.phone, { name: patient.name.trim().split(/\s+/)[0] ?? '', visitDate, token: link.slice(link.lastIndexOf('/') + 1), locale });
  }
  await audit({ actor, action: 'report.quick_send', entity: 'report', entityId: reportId, patientId: patient.id, details: { texted } });
  return { reportId, link, texted, accountLinked: Boolean(patient.account_id), hasPhone: Boolean(patient.phone) };
}

export function checkSummary(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest('The note to the patient must be text.');
  return value.trim().slice(0, 4000) || null;
}
