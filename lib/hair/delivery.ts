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
 *
 * Development without HAIR_CODE_SECRET: the code is printed to this server's
 * console instead (never in production).
 */

export function codeSecret(): string | null {
  const s = process.env.HAIR_CODE_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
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
  const body = JSON.stringify({ phone, code, locale });
  const ts = String(Math.floor(Date.now() / 1000));
  let response: Response;
  try {
    response = await fetch(`${serverConfig.clinicUrl}/api/internal/hair-code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hair-timestamp': ts, 'x-hair-signature': sign(secret, `${ts}.${body}`) },
      body,
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
  } catch {
    throw new HairHttpError(503, 'delivery_failed', 'The code could not be sent. Try again in a minute.');
  }
  if (!response.ok) throw new HairHttpError(503, 'delivery_failed', 'The code could not be sent. Try again in a minute.');
}
