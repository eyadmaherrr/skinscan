import { query, type Tx } from './db';

/**
 * Audit trail (hair_audit_log). Details hold ids, counts and flags only —
 * never names, phones, notes or image data. Inside a transaction, pass tx so
 * the entry commits (or rolls back) with the change it records.
 */

export type AuditDetails = Record<string, string | number | boolean | null | string[]>;

export async function audit(
  entry: {
    actor: string;
    action: string;
    entity: string;
    entityId?: string | null;
    patientId?: string | null;
    details?: AuditDetails;
  },
  tx?: Tx,
): Promise<void> {
  const sql =
    'INSERT INTO hair_audit_log (actor, action, entity, entity_id, patient_id, details) VALUES ($1, $2, $3, $4, $5, $6)';
  const params = [
    entry.actor,
    entry.action,
    entry.entity,
    entry.entityId ?? null,
    entry.patientId ?? null,
    JSON.stringify(entry.details ?? {}),
  ];
  if (tx) await tx.query(sql, params);
  else await query(sql, params);
}
