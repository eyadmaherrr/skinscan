import { json, readJson, withStaff } from '@/lib/hair/http';
import { deleteDetection, updateDetection } from '@/lib/hair/repo/assessments';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** Correcting an AI detection creates a doctor row that supersedes it; the AI row is kept. */
export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    return json(await updateDetection(staff.email, id((await ctx.params).id), { geometry: b.geometry, attrs: b.attrs }));
  });
}

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await deleteDetection(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
