import { json, notFound, withStaff } from '@/lib/hair/http';
import { publishReport, unpublishReport } from '@/lib/hair/repo/sharing';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** POST /api/hair/reports/:id/publish (also "update": republishes the current selection) | unpublish */
export async function POST(request: Request, ctx: Params<'id' | 'action'>) {
  return withStaff(request, async (staff) => {
    const params = await ctx.params;
    const reportId = id(params.id);
    if (params.action === 'publish') await publishReport(staff.email, reportId);
    else if (params.action === 'unpublish') await unpublishReport(staff.email, reportId);
    else throw notFound();
    return json({ ok: true });
  });
}
