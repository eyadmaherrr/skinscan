import { json, readJson, withStaff } from '@/lib/hair/http';
import { listVisits } from '@/lib/hair/repo/quick';
import { createReport } from '@/lib/hair/repo/sharing';
import { id, optionalId, text } from '@/lib/hair/validate';
import { enforceLimit } from '@/lib/hair/limits';

export const runtime = 'nodejs';

/** GET /api/hair/reports?q=&patient= — sent reports and unfinished visits (the simple list). */
export async function GET(request: Request) {
  return withStaff(request, async (staff) => {
    await enforceLimit('search', staff.email);
    const sp = new URL(request.url).searchParams;
    return json({ visits: await listVisits({ q: text(sp.get('q'), 'search', 100) ?? '', patientId: optionalId(sp.get('patient'), 'patient') }) });
  });
}

export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    const reportId = await createReport(
      staff.email,
      id(b.patientId, 'patient'),
      optionalId(b.assessmentId, 'assessment'),
      text(b.title, 'title', 120) ?? 'Hair progress report',
    );
    return json({ id: reportId }, 201);
  });
}
