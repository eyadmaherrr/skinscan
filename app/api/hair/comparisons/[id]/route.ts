import { json, readJson, withStaff } from '@/lib/hair/http';
import { deleteComparison, updateComparison } from '@/lib/hair/repo/sharing';
import { viewState, type Params } from '@/lib/hair/routing';
import { bool, id, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    await updateComparison(staff.email, id((await ctx.params).id), {
      title: 'title' in b ? text(b.title, 'title', 120) : undefined,
      note: 'note' in b ? text(b.note, 'note', 2000) : undefined,
      view_state: 'viewState' in b ? JSON.stringify(viewState(b.viewState)) : undefined,
      share: 'share' in b ? (bool(b.share, 'share') ?? undefined) : undefined,
    });
    return json({ ok: true });
  });
}

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await deleteComparison(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
