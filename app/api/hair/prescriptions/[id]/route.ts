import { json, readJson, withStaff } from '@/lib/hair/http';
import { deletePrescription, updatePrescription } from '@/lib/hair/repo/prescriptions';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    return json({ prescription: await updatePrescription(staff.email, id((await ctx.params).id), b) });
  });
}

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await deletePrescription(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
