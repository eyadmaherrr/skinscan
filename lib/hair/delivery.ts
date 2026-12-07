import { serverConfig } from '@/lib/config';
import { HairHttpError } from './http';
import { sign } from './tokens';

/**
 * One-time codes are sent by the clinic website, which already holds the
 * WhatsApp and SMS accounts (owner decision 2026-12-06). SkinScan creates and
 * checks the code; the website only delivers it:
 *
 *   POST {CLINIC_URL}/api/internal/hair-code
 *   x-hair-timestamp: <unix seconds>
 *   x-hair-signature: hex HMAC-SHA256(HAIR_CODE_SECRET, "<timestamp>.<body>")
 *   body: {"phone":"2010…","code":"123456","locale":"ar"}
 *   or {"kind":"report","phone":…,"name":…,"visitDate":…,"token":…,"locale":…}
 *   (the report link: WhatsApp template with a "View my report" button, SMS fallback)
 *
 * Development without HAIR_CODE_SECRET: the code is printed to this server's
 * console instead (never in production).
 */

export function codeSecret(): string | null {
  const s = process.env.HAIR_CODE_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
}

async function post(secret: string, payload: Record<string, unknown>): Promise<Response> {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  return fetch(`${serverConfig.clinicUrl}/api/internal/hair-code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hair-timestamp': ts, 'x-hair-signature': sign(secret, `${ts}.${body}`) },
    body,
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
}

/**
 * Texts the patient their report link (WhatsApp first, SMS fallback). Never
 * throws: if it fails the doctor still has the link to copy or show as a QR.
 */
export async function deliverReportLink(
  phone: string,
  details: { name: string; visitDate: string; token: string; locale: 'en' | 'ar' },
): Promise<boolean> {
  const secret = codeSecret();
  if (!secret) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[hair dev] report link would be texted to …${phone.slice(-3)}`);
      return true;
    }
    return false;
  }
  try {
    const response = await post(secret, { kind: 'report', phone, ...details });
    return response.ok;
  } catch {
    return false;
  }
}

export async function deliverCode(phone: string, code: string, locale: 'en' | 'ar'): Promise<void> {
  const secret = codeSecret();
  if (!secret) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[hair dev] verification code for …${phone.slice(-3)}: ${code}`);
      return;
    }
    throw new HairHttpError(503, 'not_configured', 'Sending codes is not configured.');
  }
  let response: Response;
  try {
    response = await post(secret, { phone, code, locale });
  } catch {
    throw new HairHttpError(503, 'delivery_failed', 'The code could not be sent. Try again in a minute.');
  }
  if (!response.ok) throw new HairHttpError(503, 'delivery_failed', 'The code could not be sent. Try again in a minute.');
}
