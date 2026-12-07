import { json, withStaff } from '@/lib/hair/http';
import { revokeTrackingLink } from '@/lib/hair/repo/sharing';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await revokeTrackingLink(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
