import { json, readJson, withStaff } from '@/lib/hair/http';
import { reviewFinding } from '@/lib/hair/repo/assessments';
import type { Params } from '@/lib/hair/routing';
import { bool, id, oneOf, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** {review: accepted|edited|rejected, value?, note?, share?} */
export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    await reviewFinding(staff.email, id((await ctx.params).id), {
      review: oneOf(b.review, 'review', ['accepted', 'edited', 'rejected'] as const),
      value: text(b.value, 'value', 300),
      note: 'note' in b ? text(b.note, 'note', 2000) : undefined,
      share: bool(b.share, 'share'),
    });
    return json({ ok: true });
  });
}
