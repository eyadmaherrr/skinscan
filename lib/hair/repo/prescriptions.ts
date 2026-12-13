import { randomBytes } from 'node:crypto';
import { audit } from '../audit';
import type { Account } from '../auth';
import { query, queryOne, transaction } from '../db';
import { badRequest, conflict, HairHttpError, notFound } from '../http';
import { canWritePrescriptions, checkCode, contentHash, latestSignature, pngDataUrl } from '../rosheta';
import { text, oneOf } from '../validate';
import { uuid } from '../tokens';
import { getAssessment } from './assessments';
import { getLivePatient } from './patients';

/**
 * Hair prescriptions (owner decision: reuse Rosheta). The draft lives here,
 * with structured lines; approving it writes one row in the website's
 * "prescriptions" table (Rosheta), so it shows in the doctor's Rosheta list
 * and opens at rosheta.drmahermahmoud.com/p/<token> like any other.
 * Rosheta's limits are kept: 10 lines, name ≤120, directions ≤240,
 * diagnosis ≤200, notes ≤400. Approving follows Rosheta's rules too
 * (ADR-022): only its writer accounts may, and the row is e-signed with
 * Dr. Maher's signature exactly as Rosheta signs (lib/hair/rosheta.ts).
 */

export interface RxItem {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

const MAX_ITEMS = 10;

export function readItems(value: unknown): RxItem[] {
  if (!Array.isArray(value)) throw badRequest('Prescription lines are missing.');
  const items: RxItem[] = [];
  for (const raw of value) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const item = {
      name: text(r.name, 'medicine name', 120) ?? '',
      dosage: text(r.dosage, 'dosage', 60) ?? '',
      frequency: text(r.frequency, 'frequency', 60) ?? '',
      duration: text(r.duration, 'duration', 60) ?? '',
      // Up to Rosheta's whole "directions" line: the pop-up puts all of it here.
      instructions: text(r.instructions, 'instructions', 240) ?? '',
    };
    if (!item.name && !item.dosage && !item.frequency && !item.duration && !item.instructions) continue;
    if (!item.name) throw badRequest('Each line needs a medicine name.');
    items.push(item);
  }
  if (items.length > MAX_ITEMS) throw badRequest(`At most ${MAX_ITEMS} medicines.`);
  return items;
}

/** Rosheta's single "directions" line, in the prescription's language. */
export function directions(item: RxItem, language: 'en' | 'ar'): string {
  return [item.dosage, item.frequency, item.duration, item.instructions]
    .filter(Boolean)
    .join(language === 'ar' ? '، ' : ', ')
    .slice(0, 240);
}

interface RxRow {
  id: string;
  patient_id: string;
  assessment_id: string | null;
  items: RxItem[];
  diagnosis: string | null;
  notes: string | null;
  language: 'en' | 'ar';
  status: 'draft' | 'approved' | 'revoked';
  rosheta_id: string | null;
  rosheta_token: string | null;
  share: boolean;
  doctor_email: string;
  doctor_name: string;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export function rxDTO(r: RxRow) {
  return {
    id: r.id,
    patientId: r.patient_id,
    assessmentId: r.assessment_id,
    items: r.items,
    diagnosis: r.diagnosis,
    notes: r.notes,
    language: r.language,
    status: r.status,
    share: r.share,
    doctorName: r.doctor_name,
    approvedAt: r.approved_at,
    roshetaUrl: r.rosheta_token ? `https://rosheta.drmahermahmoud.com/p/${r.rosheta_token}` : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function getRx(id: string): Promise<RxRow> {
  const row = await queryOne<RxRow>('SELECT * FROM hair_prescriptions WHERE id = $1', [id]);
  if (!row) throw notFound();
  return row;
}

export async function listPrescriptions(patientId: string) {
  const rows = await query<RxRow>('SELECT * FROM hair_prescriptions WHERE patient_id = $1 ORDER BY created_at DESC', [patientId]);
  return rows.map(rxDTO);
}

export async function createPrescription(
  doctor: { email: string; name: string },
  body: { patientId: string; assessmentId: string | null; items: unknown; diagnosis: unknown; notes: unknown; language: unknown },
) {
  const patient = await getLivePatient(body.patientId);
  if (body.assessmentId) {
    const a = await getAssessment(body.assessmentId);
    if (a.patient_id !== patient.id) throw badRequest('That assessment belongs to another patient.');
  }
  const items = readItems(body.items ?? []);
  const id = uuid();
  await query(
    `INSERT INTO hair_prescriptions (id, patient_id, assessment_id, items, diagnosis, notes, language, doctor_email, doctor_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      patient.id,
      body.assessmentId,
      JSON.stringify(items),
      text(body.diagnosis, 'diagnosis', 200),
      text(body.notes, 'notes', 400),
      oneOf(body.language, 'language', ['en', 'ar'] as const) ?? 'en',
      doctor.email,
      doctor.name,
    ],
  );
  await audit({ actor: doctor.email, action: 'prescription.create', entity: 'prescription', entityId: id, patientId: patient.id });
  return rxDTO(await getRx(id));
}

export async function updatePrescription(actor: string, id: string, body: Record<string, unknown>) {
  const rx = await getRx(id);
  if ('share' in body && Object.keys(body).length === 1) {
    if (typeof body.share !== 'boolean') throw badRequest('share must be true or false.');
    await query('UPDATE hair_prescriptions SET share = $2, updated_at = now() WHERE id = $1', [id, body.share]);
    await audit({ actor, action: 'prescription.share', entity: 'prescription', entityId: id, patientId: rx.patient_id, details: { share: body.share } });
    return rxDTO(await getRx(id));
  }
  if (rx.status !== 'draft') throw conflict('An approved prescription cannot be edited. Revoke it and write a new one.', 'locked');
  await query(
    `UPDATE hair_prescriptions SET items = $2, diagnosis = $3, notes = $4, language = $5, share = coalesce($6, share), updated_at = now() WHERE id = $1`,
    [
      id,
      JSON.stringify(body.items === undefined ? rx.items : readItems(body.items)),
      body.diagnosis === undefined ? rx.diagnosis : text(body.diagnosis, 'diagnosis', 200),
      body.notes === undefined ? rx.notes : text(body.notes, 'notes', 400),
      oneOf(body.language, 'language', ['en', 'ar'] as const) ?? rx.language,
      typeof body.share === 'boolean' ? body.share : null,
    ],
  );
  await audit({ actor, action: 'prescription.update', entity: 'prescription', entityId: id, patientId: rx.patient_id });
  return rxDTO(await getRx(id));
}

export async function deletePrescription(actor: string, id: string) {
  const rx = await getRx(id);
  if (rx.status !== 'draft') throw conflict('Only drafts can be deleted. Revoke an approved prescription instead.', 'locked');
  await query('DELETE FROM hair_prescriptions WHERE id = $1', [id]);
  await audit({ actor, action: 'prescription.delete', entity: 'prescription', entityId: id, patientId: rx.patient_id });
}

/** A Prisma-cuid-shaped id ("c" + 24 base-36 characters) for the Rosheta row. */
function cuidLike(): string {
  const bytes = randomBytes(24);
  let out = 'c';
  for (const b of bytes) out += (b % 36).toString(36);
  return out;
}

function ageFrom(birthYear: number | null): string | null {
  if (!birthYear) return null;
  const age = new Date().getUTCFullYear() - birthYear;
  return age > 0 && age < 130 ? String(age) : null;
}

/**
 * Approves a draft: writes the Rosheta row in the same transaction, so either
 * both exist or neither does. The Rosheta row is not sent by SMS here: the
 * patient receives it through the published hair report, or the doctor can
 * send it from Rosheta.
 */
export async function approvePrescription(doctor: { email: string; account: Account }, id: string) {
  const rx = await getRx(id);
  if (rx.status !== 'draft') throw conflict('This prescription is already approved or revoked.');
  if (!rx.items.length && !rx.notes) throw badRequest('Add at least one medicine or a note.');
  if (!canWritePrescriptions(doctor.account)) {
    throw new HairHttpError(403, 'not_prescriber', 'Only Dr. Maher’s prescription accounts can sign a prescription. Save it as a draft for him to sign.');
  }
  const signature = await latestSignature();
  if (!signature) throw conflict('Dr. Maher has not drawn his e-signature on Rosheta yet, so prescriptions cannot be signed.', 'signature_required');
  const patient = await getLivePatient(rx.patient_id);
  const token = randomBytes(24).toString('base64url');
  const roshetaId = cuidLike();
  const authorName = (doctor.account.name || rx.doctor_name).slice(0, 80);
  const patientName = patient.name.slice(0, 80);
  const patientAge = ageFrom(patient.birth_year);
  const items = rx.items.map((item) => ({ name: item.name, directions: directions(item, rx.language) }));
  // Signed now, over exactly what is stored (Rosheta re-checks it on every open).
  const signedAt = new Date();
  const hash = contentHash({
    token,
    authorName,
    patientName,
    patientAge,
    diagnosis: rx.diagnosis,
    items,
    notes: rx.notes,
    textSize: 'normal',
    scanSha256: null,
    signatureId: signature.id,
    signedAt: signedAt.toISOString(),
  });

  await transaction(async (tx) => {
    const locked = (await tx.query<{ status: string }>('SELECT status FROM hair_prescriptions WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (locked?.status !== 'draft') throw conflict('This prescription is already approved or revoked.');
    // A linked account receives it in its Rosheta list too ("patient_id" is that account).
    const accountId = patient.account_id
      ? (await tx.query<{ id: string }>('SELECT id FROM "Patient" WHERE id = $1', [patient.account_id])).rows[0]?.id ?? null
      : null;
    await tx.query(
      `INSERT INTO prescriptions (id, token, author_id, author_name, patient_id, patient_name, patient_age, diagnosis, items, notes, phone, country_code,
                                  signature_id, signed_at, content_hash, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$14)`,
      [
        roshetaId,
        token,
        doctor.account.id,
        authorName,
        accountId,
        patientName,
        patientAge,
        rx.diagnosis,
        JSON.stringify(items),
        rx.notes,
        patient.phone,
        patient.country_code,
        signature.id,
        signedAt,
        hash,
      ],
    );
    await tx.query(
      `UPDATE hair_prescriptions SET status = 'approved', approved_at = now(), rosheta_id = $2, rosheta_token = $3, doctor_name = $4, updated_at = now() WHERE id = $1`,
      [id, roshetaId, token, authorName],
    );
    await audit({ actor: doctor.email, action: 'prescription.approve', entity: 'prescription', entityId: id, patientId: rx.patient_id, details: { roshetaId } }, tx);
  });
  return rxDTO(await getRx(id));
}

/** Withdraws it here and in Rosheta (the link stops working for everyone but the author). */
export async function revokePrescription(actor: string, id: string) {
  const rx = await getRx(id);
  if (rx.status !== 'approved') throw conflict('Only an approved prescription can be revoked.');
  await transaction(async (tx) => {
    await tx.query(`UPDATE hair_prescriptions SET status = 'revoked', share = false, updated_at = now() WHERE id = $1`, [id]);
    if (rx.rosheta_id) await tx.query('UPDATE prescriptions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [rx.rosheta_id]);
    await audit({ actor, action: 'prescription.revoke', entity: 'prescription', entityId: id, patientId: rx.patient_id }, tx);
  });
  return rxDTO(await getRx(id));
}

/** What the Rosheta sheet shows for a signed prescription (patient report, the doctor's preview). */
export interface RoshetaSheet {
  patientName: string;
  patientAge: string | null;
  diagnosis: string | null;
  items: { name: string; directions: string }[];
  notes: string | null;
  createdAt: string;
  signature: { dataUrl: string | null; signedAt: string; checkCode: string | null } | null;
}

/** Sheets of Rosheta rows by their id, read back from Rosheta itself (so it is exactly what was signed). */
export async function roshetaSheets(roshetaIds: string[]): Promise<Map<string, RoshetaSheet>> {
  const out = new Map<string, RoshetaSheet>();
  if (!roshetaIds.length) return out;
  const rows = await query<{
    id: string;
    patient_name: string;
    patient_age: string | null;
    diagnosis: string | null;
    items: { name?: unknown; directions?: unknown }[] | null;
    notes: string | null;
    created_at: Date;
    signed_at: Date | null;
    content_hash: string | null;
    image: Buffer | null;
  }>(
    `SELECT p.id, p.patient_name, p.patient_age, p.diagnosis, p.items, p.notes, p.created_at, p.signed_at, p.content_hash, s.image
       FROM prescriptions p LEFT JOIN rosheta_signatures s ON s.id = p.signature_id
      WHERE p.id = ANY($1) AND p.revoked_at IS NULL`,
    [roshetaIds],
  );
  for (const r of rows) {
    out.set(r.id, {
      patientName: r.patient_name,
      patientAge: r.patient_age,
      diagnosis: r.diagnosis,
      items: (Array.isArray(r.items) ? r.items : [])
        .filter((i) => typeof i?.name === 'string' && i.name)
        .map((i) => ({ name: String(i.name), directions: typeof i.directions === 'string' ? i.directions : '' })),
      notes: r.notes,
      createdAt: r.created_at.toISOString(),
      signature: r.signed_at
        ? { dataUrl: r.image ? pngDataUrl(r.image) : null, signedAt: r.signed_at.toISOString(), checkCode: checkCode(r.content_hash) }
        : null,
    });
  }
  return out;
}

/** For the pop-up: may this account sign, and Dr. Maher's signature to show on the preview. */
export async function signingStatus(account: Account) {
  const signature = await latestSignature();
  return { canSign: canWritePrescriptions(account), signature: signature ? pngDataUrl(signature.image) : null };
}

/**
 * Medicine names the clinic has prescribed before (Rosheta and hair), with
 * the directions last used, for the pop-up's suggestions as you type.
 * Word-start matching, like Rosheta's.
 */
export async function medicineSuggestions(q: string) {
  const term = q.trim().toLowerCase().replace(/[%_\\]/g, '');
  if (term.length < 2) return [];
  const rows = await query<{ name: string; directions: string }>(
    `SELECT DISTINCT ON (lower(name)) name, directions FROM (
        SELECT item->>'name' AS name, coalesce(item->>'directions', '') AS directions, p.created_at
          FROM prescriptions p CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.items::jsonb) = 'array' THEN p.items::jsonb ELSE '[]'::jsonb END) item
         WHERE p.revoked_at IS NULL AND p.created_at > now() - interval '3 years'
     ) m
     WHERE name IS NOT NULL AND name <> '' AND (lower(name) LIKE $1 || '%' OR lower(name) LIKE '% ' || $1 || '%')
     ORDER BY lower(name), created_at DESC
     LIMIT 8`,
    [term],
  );
  return rows.map((r) => ({ name: r.name.slice(0, 120), directions: r.directions.slice(0, 240) }));
}
