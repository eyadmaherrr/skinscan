import { json, readJson, withStaff } from '@/lib/hair/http';
import { createComparison } from '@/lib/hair/repo/sharing';
import { viewState } from '@/lib/hair/routing';
import { id, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    const comparisonId = await createComparison(staff.email, {
      beforeId: id(b.beforeId, 'before image'),
      afterId: id(b.afterId, 'after image'),
      title: text(b.title, 'title', 120),
      note: text(b.note, 'note', 2000),
      viewState: viewState(b.viewState),
    });
    return json({ id: comparisonId }, 201);
  });
}
