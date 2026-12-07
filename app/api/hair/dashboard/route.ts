import { json, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { dashboard } from '@/lib/hair/repo/patients';
import { STATUSES } from '@/lib/hair/status';
import { date, oneOf, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withStaff(request, async (staff) => {
    await enforceLimit('search', staff.email);
    const p = new URL(request.url).searchParams;
    const data = await dashboard({
      q: text(p.get('q'), 'search', 100) ?? '',
      status: oneOf(p.get('status'), 'status', STATUSES),
      treatment: oneOf(p.get('treatment'), 'treatment status', ['active', 'paused', 'completed'] as const),
      from: date(p.get('from'), 'from'),
      to: date(p.get('to'), 'to'),
      followUpBefore: date(p.get('followUpBefore'), 'follow-up before'),
    });
    return json(data);
  });
}
