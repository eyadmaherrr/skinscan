import { clientIp, json, notFound, withPublic } from '@/lib/hair/http';
import { isToken } from '@/lib/hair/tokens';
import { publishedReports, trackingIntro, trackingSessionPatient } from '@/lib/hair/repo/sharing';
import { readCookie, TRACK_COOKIE, type Params } from '@/lib/hair/routing';

export const runtime = 'nodejs';

/**
 * A private tracking link. Before the phone code: only a masked phone hint.
 * After: the patient's published reports (nothing else).
 */
export async function GET(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    const { token } = await ctx.params;
    if (!isToken(token)) throw notFound();
    const patient = await trackingSessionPatient(token, readCookie(request, TRACK_COOKIE));
    if (!patient) return json({ verified: false, ...(await trackingIntro(token, clientIp(request))) });
    return json({ verified: true, reports: await publishedReports([patient.id]) });
  });
}
