import { audit } from '../audit';
import { query, queryOne, transaction } from '../db';
import { conflict, notFound } from '../http';
import { accountPhoneToStored, maskPhone } from '../phone';
import { uuid } from '../tokens';
import { cairoToday } from '../validate';

/** Hair patient records (HairAnalysisService / patient management). Doctor-only. */

export interface PatientRow {
  id: string;
  account_id: string | null;
  name: string;
  phone: string | null;
  country_code: string | null;
  birth_year: number | null;
  sex: 'male' | 'female' | null;
  notes: string | null;
  merged_into: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export function patientDTO(p: PatientRow) {
  return {
    id: p.id,
    name: p.name,
    phone: p.phone,
    countryCode: p.country_code,
    birthYear: p.birth_year,
    sex: p.sex,
    notes: p.notes,
    accountLinked: Boolean(p.account_id),
    mergedInto: p.merged_into,
    createdAt: p.created_at,
  };
}

export async function getPatient(id: string): Promise<PatientRow> {
  const row = await queryOne<PatientRow>('SELECT * FROM hair_patients WHERE id = $1', [id]);
  if (!row) throw notFound();
  return row;
}

/** Live record (follows a merge). */
export async function getLivePatient(id: string): Promise<PatientRow> {
  let row = await getPatient(id);
  for (let i = 0; row.merged_into && i < 5; i++) row = await getPatient(row.merged_into);
  return row;
}

/** Search by name, phone digits or record id. */
export async function searchPatients(q: string, limit = 30) {
  const term = q.trim();
  if (!term) {
    const rows = await query<PatientRow & { last_assessment: string | null }>(
      `SELECT p.*, (SELECT max(assessment_date)::text FROM hair_assessments a WHERE a.patient_id = p.id) AS last_assessment
         FROM hair_patients p WHERE p.merged_into IS NULL ORDER BY p.updated_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({ ...patientDTO(r), lastAssessment: r.last_assessment }));
  }
  const digits = term.replace(/\D/g, '');
  const rows = await query<PatientRow & { last_assessment: string | null }>(
    `SELECT p.*, (SELECT max(assessment_date)::text FROM hair_assessments a WHERE a.patient_id = p.id) AS last_assessment
       FROM hair_patients p
      WHERE p.merged_into IS NULL AND (
            lower(p.name) LIKE '%' || lower($1) || '%'
         OR ($2 <> '' AND length($2) >= 4 AND p.phone LIKE '%' || $2 || '%')
         OR p.id::text = lower($1))
      ORDER BY p.updated_at DESC LIMIT $3`,
    [term.replace(/[%_\\]/g, ''), digits, limit],
  );
  return rows.map((r) => ({ ...patientDTO(r), lastAssessment: r.last_assessment }));
}

/** "a••••@gmail.com": enough to tell two accounts apart, not the whole address. */
export function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return '';
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}••••@${domain}`;
}

/**
 * Clinic accounts (the website's patients, as in the admin's patient list)
 * matching a name, phone or email, that have no hair record yet. Shown in
 * New report next to the hair records so a patient who already has an
 * account is picked, not added twice. Phone and email are masked.
 */
export async function searchAccounts(q: string, limit = 10) {
  const term = q.trim();
  if (term.length < 2) return [];
  const digits = term.replace(/\D/g, '');
  const rows = await query<{ id: string; name: string; phone: string; email: string; phoneVerified: boolean }>(
    `SELECT a.id, a.name, a.phone, a.email, a."phoneVerified"
       FROM "Patient" a
      WHERE NOT EXISTS (SELECT 1 FROM hair_patients h WHERE h.account_id = a.id AND h.merged_into IS NULL)
        AND (lower(a.name) LIKE '%' || lower($1) || '%'
          OR ($2 <> '' AND length($2) >= 4 AND a.phone LIKE '%' || $2 || '%')
          OR (position('@' in $1) > 0 AND lower(a.email) = lower($1))
          OR (length($1) >= 3 AND lower(a.email) LIKE lower($1) || '%'))
      ORDER BY a."createdAt" DESC LIMIT $3`,
    [term.replace(/[%_\\]/g, ''), digits, limit],
  );
  return rows.map((r) => ({
    accountId: r.id,
    name: r.name,
    phoneMasked: maskPhone(r.phone),
    emailMasked: maskEmail(r.email),
    phoneVerified: r.phoneVerified,
  }));
}

/**
 * New report: the doctor picked a clinic account that has no hair record.
 * Makes the record from the account. It is linked to the account at once if
 * the account's phone is verified; otherwise it keeps the phone and links
 * itself when the patient verifies it (autoLinkAccount).
 */
export async function createFromAccount(actor: string, accountId: string) {
  return transaction(async (tx) => {
    const acc = (
      await tx.query<{ id: string; name: string; phone: string; country_code: string | null; phoneVerified: boolean }>(
        'SELECT id, name, phone, country_code, "phoneVerified" FROM "Patient" WHERE id = $1',
        [accountId],
      )
    ).rows[0];
    if (!acc) throw notFound();
    const existing = (await tx.query<PatientRow>('SELECT * FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL LIMIT 1', [acc.id])).rows[0];
    if (existing) return existing;
    const phone = acc.phone ? accountPhoneToStored(acc.phone, acc.country_code ?? 'EG') : null;
    const id = uuid();
    const row = (
      await tx.query<PatientRow>(
        `INSERT INTO hair_patients (id, account_id, name, phone, country_code, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [id, acc.phoneVerified ? acc.id : null, acc.name.slice(0, 120), phone, phone ? (acc.country_code ?? 'EG') : null, actor],
      )
    ).rows[0];
    await audit(
      { actor, action: 'patient.create', entity: 'patient', entityId: id, patientId: id, details: { fromAccount: true, linked: acc.phoneVerified } },
      tx,
    );
    return row;
  });
}

/**
 * What exists for a phone number: hair records with that number, and whether
 * a clinic account uses it. The account's name is shown so the doctor can
 * confirm with the patient in person; nothing is linked automatically.
 */
export async function lookupPhone(phone: string) {
  const records = await query<PatientRow>('SELECT * FROM hair_patients WHERE phone = $1 AND merged_into IS NULL ORDER BY created_at', [phone]);
  const account = await queryOne<{ id: string; name: string; phoneVerified: boolean }>(
    'SELECT id, name, "phoneVerified" FROM "Patient" WHERE phone = $1 LIMIT 1',
    [phone],
  );
  return {
    records: records.map(patientDTO),
    account: account ? { exists: true, name: account.name, phoneVerified: account.phoneVerified } : { exists: false },
  };
}

export async function createPatient(
  actor: string,
  input: {
    name: string;
    phone: string | null;
    countryCode: string | null;
    birthYear: number | null;
    sex: 'male' | 'female' | null;
    notes: string | null;
    attachAccount: boolean;
  },
) {
  return transaction(async (tx) => {
    let accountId: string | null = null;
    if (input.attachAccount && input.phone) {
      const acc = await tx.query<{ id: string }>('SELECT id FROM "Patient" WHERE phone = $1 AND "phoneVerified" = true LIMIT 1', [input.phone]);
      accountId = acc.rows[0]?.id ?? null;
      if (accountId) {
        const taken = await tx.query('SELECT 1 FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL', [accountId]);
        if (taken.rowCount) throw conflict('That account already has a hair record. Open it instead.', 'account_has_record');
      }
    }
    const id = uuid();
    const row = (
      await tx.query<PatientRow>(
        `INSERT INTO hair_patients (id, account_id, name, phone, country_code, birth_year, sex, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [id, accountId, input.name, input.phone, input.countryCode, input.birthYear, input.sex, input.notes, actor],
      )
    ).rows[0];
    await audit(
      { actor, action: 'patient.create', entity: 'patient', entityId: id, patientId: id, details: { accountAttachedInClinic: Boolean(accountId) } },
      tx,
    );
    return row;
  });
}

export async function updatePatient(
  actor: string,
  id: string,
  patch: Partial<{ name: string; phone: string | null; country_code: string | null; birth_year: number | null; sex: string | null; notes: string | null }>,
) {
  const fields = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!fields.length) return getPatient(id);
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const row = await queryOne<PatientRow>(
    `UPDATE hair_patients SET ${sets}, updated_at = now() WHERE id = $1 AND merged_into IS NULL RETURNING *`,
    [id, ...fields.map(([, v]) => v)],
  );
  if (!row) throw notFound();
  await audit({ actor, action: 'patient.update', entity: 'patient', entityId: id, patientId: id, details: { fields: fields.map(([k]) => k) } });
  return row;
}

/**
 * Doctor attaches the clinic account that uses this record's phone, after
 * confirming identity with the patient in clinic (audited).
 */
export async function attachAccountInClinic(actor: string, id: string) {
  return transaction(async (tx) => {
    const p = (await tx.query<PatientRow>('SELECT * FROM hair_patients WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!p || p.merged_into) throw notFound();
    if (p.account_id) return p;
    if (!p.phone) throw conflict('Add the patient’s phone number first.', 'no_phone');
    const acc = (await tx.query<{ id: string }>('SELECT id FROM "Patient" WHERE phone = $1 AND "phoneVerified" = true LIMIT 1', [p.phone])).rows[0];
    if (!acc) throw conflict('No clinic account has verified this phone number yet.', 'no_account');
    const taken = await tx.query('SELECT 1 FROM hair_patients WHERE account_id = $1 AND merged_into IS NULL AND id <> $2', [acc.id, id]);
    if (taken.rowCount) throw conflict('That account is already linked to another hair record. Ask an admin to merge the records.', 'account_has_record');
    const row = (await tx.query<PatientRow>('UPDATE hair_patients SET account_id = $2, updated_at = now() WHERE id = $1 RETURNING *', [id, acc.id])).rows[0];
    await audit({ actor, action: 'patient.link_account', entity: 'patient', entityId: id, patientId: id, details: { method: 'in_clinic' } }, tx);
    return row;
  });
}

/** Admin: merge a duplicate record into another. History moves; the duplicate stays as a pointer. */
export async function mergePatients(actor: string, fromId: string, intoId: string) {
  if (fromId === intoId) throw conflict('Choose a different record to merge into.');
  return transaction(async (tx) => {
    const rows = (await tx.query<PatientRow>('SELECT * FROM hair_patients WHERE id = ANY($1) FOR UPDATE', [[fromId, intoId]])).rows;
    const from = rows.find((r) => r.id === fromId);
    const into = rows.find((r) => r.id === intoId);
    if (!from || !into || from.merged_into || into.merged_into) throw notFound();
    if (from.account_id && into.account_id && from.account_id !== into.account_id) {
      throw conflict('Both records are linked to different accounts; they cannot be merged.', 'different_accounts');
    }
    for (const table of ['hair_assessments', 'hair_images', 'hair_comparisons', 'hair_prescriptions', 'hair_reports', 'hair_tracking_links', 'hair_verification_codes']) {
      await tx.query(`UPDATE ${table} SET patient_id = $2 WHERE patient_id = $1`, [fromId, intoId]);
    }
    if (from.account_id && !into.account_id) {
      await tx.query('UPDATE hair_patients SET account_id = NULL WHERE id = $1', [fromId]);
      await tx.query('UPDATE hair_patients SET account_id = $2 WHERE id = $1', [intoId, from.account_id]);
    }
    await tx.query('UPDATE hair_patients SET merged_into = $2, updated_at = now() WHERE id = $1', [fromId, intoId]);
    await tx.query('UPDATE hair_patients SET updated_at = now() WHERE id = $1', [intoId]);
    await audit({ actor, action: 'patient.merge', entity: 'patient', entityId: intoId, patientId: intoId, details: { mergedFrom: fromId } }, tx);
  });
}

/** Possible duplicates for admins: same phone on more than one live record. */
export async function duplicateGroups() {
  const rows = await query<{ phone: string; ids: string[]; names: string[] }>(
    `SELECT phone, array_agg(id::text ORDER BY created_at) AS ids, array_agg(name ORDER BY created_at) AS names
       FROM hair_patients WHERE merged_into IS NULL AND phone IS NOT NULL
      GROUP BY phone HAVING count(*) > 1 ORDER BY max(updated_at) DESC LIMIT 50`,
  );
  return rows.map((r) => ({ phoneHint: maskPhone(r.phone), records: r.ids.map((id, i) => ({ id, name: r.names[i] })) }));
}

// ---------------------------------------------------------------------------
// Dashboard

export async function dashboard(filters: {
  q: string;
  status: string | null;
  treatment: string | null;
  from: string | null;
  to: string | null;
  followUpBefore: string | null;
}) {
  const today = cairoToday();
  const [counts] = await query<{ patients: string; assessments: string; awaiting: string; due: string }>(
    `SELECT
       (SELECT count(*) FROM hair_patients WHERE merged_into IS NULL) AS patients,
       (SELECT count(*) FROM hair_assessments) AS assessments,
       (SELECT count(*) FROM hair_assessments WHERE status IN ('analysis_completed','awaiting_review')) AS awaiting,
       (SELECT count(*) FROM hair_assessments a WHERE a.follow_up_date <= ($1::date + 7) AND a.treatment_status = 'active'
          AND NOT EXISTS (SELECT 1 FROM hair_assessments b WHERE b.patient_id = a.patient_id AND b.assessment_date > a.assessment_date)) AS due`,
    [today],
  );

  const params: unknown[] = [];
  const where: string[] = ['p.merged_into IS NULL'];
  if (filters.q) {
    params.push(filters.q.replace(/[%_\\]/g, ''));
    const qi = params.length;
    params.push(filters.q.replace(/\D/g, ''));
    const di = params.length;
    where.push(`(lower(p.name) LIKE '%' || lower($${qi}) || '%' OR ($${di} <> '' AND length($${di}) >= 4 AND p.phone LIKE '%' || $${di} || '%') OR p.id::text = lower($${qi}))`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filters.treatment) {
    params.push(filters.treatment);
    where.push(`a.treatment_status = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    where.push(`a.assessment_date >= $${params.length}`);
  }
  if (filters.to) {
    params.push(filters.to);
    where.push(`a.assessment_date <= $${params.length}`);
  }
  if (filters.followUpBefore) {
    params.push(filters.followUpBefore);
    where.push(`a.follow_up_date <= $${params.length}`);
  }
  const assessments = await query(
    `SELECT a.id, a.patient_id, p.name AS patient_name, a.assessment_date::text AS date, a.treatment_month, a.status,
            a.treatment_status, a.follow_up_date::text AS follow_up_date, a.doctor_name,
            (SELECT count(*)::int FROM hair_images i WHERE i.assessment_id = a.id AND i.deleted_at IS NULL AND i.replaced_by IS NULL) AS images
       FROM hair_assessments a JOIN hair_patients p ON p.id = a.patient_id
      WHERE ${where.join(' AND ')}
      ORDER BY a.assessment_date DESC, a.created_at DESC LIMIT 50`,
    params,
  );
  const awaiting = await query(
    `SELECT a.id, a.patient_id, p.name AS patient_name, a.assessment_date::text AS date, a.status
       FROM hair_assessments a JOIN hair_patients p ON p.id = a.patient_id
      WHERE a.status IN ('analysis_completed','awaiting_review') ORDER BY a.updated_at DESC LIMIT 20`,
  );
  const followUps = await query(
    `SELECT a.id, a.patient_id, p.name AS patient_name, a.follow_up_date::text AS follow_up_date, a.assessment_date::text AS date
       FROM hair_assessments a JOIN hair_patients p ON p.id = a.patient_id
      WHERE a.follow_up_date IS NOT NULL AND a.follow_up_date <= ($1::date + 14) AND a.treatment_status = 'active'
        AND p.merged_into IS NULL
        AND NOT EXISTS (SELECT 1 FROM hair_assessments b WHERE b.patient_id = a.patient_id AND b.assessment_date > a.assessment_date)
      ORDER BY a.follow_up_date LIMIT 20`,
    [today],
  );
  const images = await query(
    `SELECT i.id, i.patient_id, i.assessment_id, i.region, i.custom_region, i.created_at, p.name AS patient_name
       FROM hair_images i JOIN hair_patients p ON p.id = i.patient_id
      WHERE i.deleted_at IS NULL AND i.replaced_by IS NULL ORDER BY i.created_at DESC LIMIT 12`,
  );
  const reports = await query(
    `SELECT r.id, r.patient_id, r.title, r.published_at, p.name AS patient_name
       FROM hair_reports r JOIN hair_patients p ON p.id = r.patient_id
      WHERE r.status = 'published' ORDER BY r.published_at DESC LIMIT 10`,
  );
  return {
    today,
    counts: {
      patients: Number(counts.patients),
      assessments: Number(counts.assessments),
      awaitingReview: Number(counts.awaiting),
      followUpsDue: Number(counts.due),
    },
    assessments,
    awaiting,
    followUps,
    images,
    reports,
  };
}
