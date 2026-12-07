import { createHash } from 'node:crypto';
import { getPatientSessionToken, PATIENT_HEADER } from '@/lib/auth';
import { serverConfig } from '@/lib/config';
import { queryOne } from './db';

/**
 * Who is calling the Hair Analysis API. Decided on the server only, from the
 * website session (GET {CLINIC_URL}/api/auth/me). The browser never tells us
 * its role.
 *
 * Staff: a verified @drmahermahmoud.com email (owner decision 2026-12-06:
 * every clinic account is a doctor). hair_staff can revoke a doctor
 * (active = false) or make an admin; HAIR_ADMIN_EMAILS are always admins.
 */

export const CLINIC_EMAIL_DOMAIN = 'drmahermahmoud.com';

export interface Account {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string;
  phoneVerified: boolean;
  countryCode: string;
}

export type HairViewer =
  | { kind: 'staff'; role: 'doctor' | 'admin'; account: Account; email: string }
  | { kind: 'patient'; account: Account }
  | { kind: 'anonymous'; unavailable?: boolean };

/** name@drmahermahmoud.com exactly (no subdomain, no lookalike). Same rule as the website's lib/meet/hosts.ts. */
export function isClinicEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(email)) return false;
  return email.slice(email.lastIndexOf('@') + 1) === CLINIC_EMAIL_DOMAIN;
}

export function adminEmails(): Set<string> {
  return new Set(
    (process.env.HAIR_ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => isClinicEmail(e)),
  );
}

/** The role rule, without I/O (tested in tests/hair-auth.test.ts). */
export function decideRole(
  account: Pick<Account, 'email' | 'emailVerified'>,
  staffRow: { role: string; active: boolean } | null,
  admins: Set<string>,
): 'doctor' | 'admin' | null {
  if (!account.emailVerified || !isClinicEmail(account.email)) return null;
  const email = account.email.trim().toLowerCase();
  if (admins.has(email)) return 'admin';
  if (staffRow && !staffRow.active) return null;
  return staffRow?.role === 'admin' ? 'admin' : 'doctor';
}

// /api/auth/me answers are cached briefly per token (hash), like BossMen does.
const CACHE_MS = 15_000;
const globalCache = globalThis as unknown as { __hairMe?: Map<string, { at: number; account: Account | null }> };
const cache = (globalCache.__hairMe ??= new Map());

async function fetchAccount(token: string): Promise<{ account: Account | null; unavailable?: boolean }> {
  if (!/^[A-Za-z0-9._~-]{16,256}$/.test(token)) return { account: null };
  const key = createHash('sha256').update(token).digest('hex');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { account: hit.account };

  try {
    const response = await fetch(`${serverConfig.clinicUrl}/api/auth/me`, {
      headers: { [PATIENT_HEADER]: token, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    if (!response.ok) return { account: null, unavailable: response.status >= 500 };
    const data = (await response.json()) as { authenticated?: boolean; patient?: Record<string, unknown> };
    const p = data.patient;
    const account: Account | null =
      data.authenticated && p && typeof p.id === 'string'
        ? {
            id: p.id,
            name: String(p.name ?? ''),
            email: String(p.email ?? '').trim().toLowerCase(),
            emailVerified: p.emailVerified === true,
            phone: String(p.phone ?? ''),
            phoneVerified: p.phoneVerified === true,
            countryCode: String(p.countryCode ?? ''),
          }
        : null;
    if (cache.size > 2000) cache.clear();
    cache.set(key, { at: Date.now(), account });
    return { account };
  } catch {
    return { account: null, unavailable: true };
  }
}

export async function getHairViewer(request: Request): Promise<HairViewer> {
  const token = getPatientSessionToken(request);
  if (!token) return { kind: 'anonymous' };
  const { account, unavailable } = await fetchAccount(token);
  if (!account) return { kind: 'anonymous', unavailable };

  if (account.emailVerified && isClinicEmail(account.email)) {
    const row = await queryOne<{ role: string; active: boolean }>(
      'SELECT role, active FROM hair_staff WHERE email = $1',
      [account.email],
    );
    const role = decideRole(account, row, adminEmails());
    if (role) return { kind: 'staff', role, account, email: account.email };
  }
  return { kind: 'patient', account };
}

/** Test helper. */
export function clearAccountCache(): void {
  cache.clear();
}
