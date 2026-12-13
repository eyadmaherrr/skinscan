import { clientIp, json, notFound, withPublic } from '@/lib/hair/http';
import { isToken } from '@/lib/hair/tokens';
import { openTrackingLink, publishedReports, trackingSessionPatient } from '@/lib/hair/repo/sharing';
import { readCookie, setCookie, TRACK_COOKIE, type Params } from '@/lib/hair/routing';

export const runtime = 'nodejs';

/**
 * A private tracking link: the patient's published reports (nothing else).
 * The link itself opens them (no phone code since 2026-12-13); opening it
 * starts a 12-hour session cookie for this link, which the report's photos
 * need. A withdrawn link is 404 and ends its sessions.
 */
export async function GET(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    const { token } = await ctx.params;
    if (!isToken(token)) throw notFound();
    const current = await trackingSessionPatient(token, readCookie(request, TRACK_COOKIE));
    if (current) return json({ reports: await publishedReports([current.id]) });
    const { session, maxAge, patient } = await openTrackingLink(token, clientIp(request));
    const response = json({ reports: await publishedReports([patient.id]) });
    setCookie(response, request, TRACK_COOKIE, session, maxAge);
    return response;
  });
}
