import { json, withAny } from '@/lib/hair/http';
import { autoLinkAccount, linkCandidates, patientIdsForAccount, publishedReports } from '@/lib/hair/repo/sharing';

export const runtime = 'nodejs';

/** A signed-in patient's Hair Progress: published reports only, plus records they could link. */
export async function GET(request: Request) {
  return withAny(request, async (viewer) => {
    if (viewer.kind === 'anonymous') {
      return json({ error: { code: viewer.unavailable ? 'auth_unavailable' : 'sign_in', message: 'Please sign in.' } }, viewer.unavailable ? 503 : 401);
    }
    // A record made before the account, with its verified phone, joins it now.
    await autoLinkAccount(viewer.account);
    const ids = await patientIdsForAccount(viewer.account.id);
    const [reports, candidates] = await Promise.all([publishedReports(ids), ids.length ? Promise.resolve([]) : linkCandidates(viewer.account)]);
    return json({
      name: viewer.account.name,
      linked: ids.length > 0,
      phoneVerified: viewer.account.phoneVerified,
      reports,
      // Records with this account's verified phone; shown without names.
      linkable: candidates,
    });
  });
}
