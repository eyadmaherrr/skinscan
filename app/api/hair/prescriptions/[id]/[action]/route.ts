import { json, notFound, withStaff } from '@/lib/hair/http';
import { approvePrescription, revokePrescription } from '@/lib/hair/repo/prescriptions';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** POST /api/hair/prescriptions/:id/approve (writes the Rosheta row) | revoke */
export async function POST(request: Request, ctx: Params<'id' | 'action'>) {
  return withStaff(request, async (staff) => {
    const params = await ctx.params;
    const rxId = id(params.id);
    if (params.action === 'approve') return json({ prescription: await approvePrescription({ email: staff.email, account: staff.account }, rxId) });
    if (params.action === 'revoke') return json({ prescription: await revokePrescription(staff.email, rxId) });
    throw notFound();
  });
}
