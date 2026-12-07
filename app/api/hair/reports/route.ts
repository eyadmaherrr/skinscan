import { json, readJson, withStaff } from '@/lib/hair/http';
import { createReport } from '@/lib/hair/repo/sharing';
import { id, optionalId, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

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
