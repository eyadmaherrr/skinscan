import { createHash } from 'node:crypto';
import type { Account } from './auth';
import { queryOne } from './db';

/**
 * Rosheta (the clinic's prescription site) rules that hair prescriptions
 * must follow, because approving one writes a row in Rosheta's
 * "prescriptions" table.
 *
 * COPY of the website's (dr-maher-production-v6):
 *  - lib/rosheta/validate.ts  SIGNER_EMAIL, WRITER_EMAILS, isPrescriber()
 *  - lib/rosheta/signing.ts   canonicalContent(), contentHash(), checkCode()
 *  - lib/rosheta/server.ts    latestSignature()
 * The hash must be byte-for-byte the website's, or the sheet shows
 * "changed since it was signed". Change both copies together (vault:
 * 07 - Shared Systems/Shared Dependencies; ADR-022).
 */

export const SIGNER_EMAIL = 'maher@drmahermahmoud.com';

/** Who may write (and so sign) prescriptions: the owner's choice, ADR-022. */
export const WRITER_EMAILS: readonly string[] = [SIGNER_EMAIL, 'eyad@drmahermahmoud.com', 'clinic@drmahermahmoud.com'];

export function canWritePrescriptions(account: Pick<Account, 'email' | 'emailVerified'> | null | undefined): boolean {
  if (!account || account.emailVerified !== true) return false;
  return WRITER_EMAILS.includes(account.email.trim().toLowerCase());
}

/** Everything a signature covers. Dates are ISO strings. */
export interface SignedContent {
  token: string;
  authorName: string;
  patientName: string;
  patientAge: string | null;
  diagnosis: string | null;
  items: { name: string; directions: string }[];
  notes: string | null;
  textSize: string;
  scanSha256: string | null;
  signatureId: string;
  signedAt: string;
}

/** The exact bytes that get hashed: fixed key order, version first. */
export function canonicalContent(c: SignedContent): string {
  return JSON.stringify([
    'rosheta-esign-v1',
    c.token,
    c.authorName,
    c.patientName,
    c.patientAge,
    c.diagnosis,
    c.items.map((item) => [item.name, item.directions]),
    c.notes,
    c.textSize,
    c.scanSha256,
    c.signatureId,
    c.signedAt,
  ]);
}

export function contentHash(c: SignedContent): string {
  return createHash('sha256').update(canonicalContent(c)).digest('hex');
}

/** "A1B2-C3D4-E5F6": the start of the hash, printed on the sheet. */
export function checkCode(hash: string | null | undefined): string | null {
  if (!hash) return null;
  const head = hash.slice(0, 12).toUpperCase();
  return head.match(/.{1,4}/g)?.join('-') ?? null;
}

/** Dr. Maher's current signature (the newest he drew on Rosheta), or null. */
export async function latestSignature(): Promise<{ id: string; image: Buffer } | null> {
  return queryOne<{ id: string; image: Buffer }>(
    `SELECT s.id, s.image FROM rosheta_signatures s JOIN "Patient" p ON p.id = s.signer_id
      WHERE p.email = $1 AND p."emailVerified" = true
      ORDER BY s.created_at DESC LIMIT 1`,
    [SIGNER_EMAIL],
  );
}

export function pngDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}
