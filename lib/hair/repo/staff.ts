import { audit } from '../audit';
import { adminEmails, isClinicEmail } from '../auth';
import { query, queryOne } from '../db';
import { badRequest, conflict } from '../http';

/**
 * Access (owner decision): every verified @drmahermahmoud.com account is a
 * doctor automatically. Admins come from HAIR_ADMIN_EMAILS or a hair_staff
 * row; an admin can promote, demote and revoke (active = false) anyone
 * except the HAIR_ADMIN_EMAILS list, which only a deploy can change.
 */

export async function staffRow(email: string) {
  return queryOne<{ role: string; active: boolean }>('SELECT role, active FROM hair_staff WHERE email = $1', [email.toLowerCase()]);
}

export async function listStaff() {
  const rows = await query<{ email: string; role: string; active: boolean; changed_by: string | null; updated_at: Date }>(
    'SELECT email, role, active, changed_by, updated_at FROM hair_staff ORDER BY email',
  );
  const fixed = adminEmails();
  const byEmail = new Map(rows.map((r) => [r.email, r]));
  const out = rows.map((r) => ({
    email: r.email,
    role: fixed.has(r.email) ? 'admin' : r.role,
    active: fixed.has(r.email) ? true : r.active,
    fixed: fixed.has(r.email),
    changedBy: r.changed_by,
    updatedAt: r.updated_at,
  }));
  for (const email of fixed) {
    if (!byEmail.has(email)) out.push({ email, role: 'admin', active: true, fixed: true, changedBy: null, updatedAt: null as unknown as Date });
  }
  // Doctors who used the module recently but have no row (automatic access).
  const seen = await query<{ actor: string }>(
    `SELECT DISTINCT actor FROM hair_audit_log WHERE actor LIKE '%@%' AND at > now() - interval '180 days'`,
  );
  for (const { actor } of seen) {
    if (!out.some((s) => s.email === actor)) out.push({ email: actor, role: 'doctor', active: true, fixed: false, changedBy: null, updatedAt: null as unknown as Date });
  }
  return out.sort((a, b) => a.email.localeCompare(b.email));
}

export async function setStaff(actor: string, body: { email: unknown; role: unknown; active: unknown }) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isClinicEmail(email)) throw badRequest('Only @drmahermahmoud.com addresses can have access.');
  if (adminEmails().has(email)) throw conflict('This admin is set in the server configuration (HAIR_ADMIN_EMAILS).', 'fixed_admin');
  if (email === actor.toLowerCase()) throw conflict('You cannot change your own access.', 'self');
  const role = body.role === 'admin' ? 'admin' : body.role === 'doctor' ? 'doctor' : null;
  if (!role) throw badRequest('Role must be doctor or admin.');
  if (typeof body.active !== 'boolean') throw badRequest('active must be true or false.');
  await query(
    `INSERT INTO hair_staff (email, role, active, changed_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, active = EXCLUDED.active, changed_by = EXCLUDED.changed_by, updated_at = now()`,
    [email, role, body.active, actor],
  );
  await audit({ actor, action: body.active ? 'staff.set' : 'staff.revoke', entity: 'staff', entityId: email, details: { role, active: body.active } });
}

/** Admin-only audit listing. Details hold ids and flags only. */
export async function listAudit(filters: { patientId: string | null; actor: string | null; before: number | null; limit: number }) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filters.patientId) {
    params.push(filters.patientId);
    where.push(`patient_id = $${params.length}`);
  }
  if (filters.actor) {
    params.push(filters.actor.toLowerCase());
    where.push(`lower(actor) = $${params.length}`);
  }
  if (filters.before) {
    params.push(filters.before);
    where.push(`id < $${params.length}`);
  }
  params.push(Math.min(Math.max(filters.limit, 1), 200));
  const rows = await query<{ id: string; at: Date; actor: string; action: string; entity: string; entity_id: string | null; patient_id: string | null; details: unknown }>(
    `SELECT id, at, actor, action, entity, entity_id, patient_id, details FROM hair_audit_log
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT $${params.length}`,
    params,
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}
