import { clientIp, json, notFound, readJson, withPublic } from '@/lib/hair/http';
import { isToken } from '@/lib/hair/tokens';
import { sendTrackingCode, verifyTrackingCode } from '@/lib/hair/repo/sharing';
import { locale, setCookie, TRACK_COOKIE, type Params } from '@/lib/hair/routing';

export const runtime = 'nodejs';

/** POST /api/hair/track/:token/code {locale} — sends a 6-digit code to the record's phone
 *  POST /api/hair/track/:token/verify {code} — opens a 12-hour session for this link */
export async function POST(request: Request, ctx: Params<'token' | 'action'>) {
  return withPublic(request, async () => {
    const { token, action } = await ctx.params;
    if (!isToken(token)) throw notFound();
    const b = await readJson(request);
    if (action === 'code') return json(await sendTrackingCode(token, clientIp(request), locale(b.locale)));
    if (action === 'verify') {
      const { session, maxAge } = await verifyTrackingCode(token, typeof b.code === 'string' ? b.code.trim() : '', clientIp(request));
      const response = json({ ok: true });
      setCookie(response, request, TRACK_COOKIE, session, maxAge);
      return response;
    }
    throw notFound();
  });
}
