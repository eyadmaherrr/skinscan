import { json, readJson, withStaff } from '@/lib/hair/http';
import { createAssessment } from '@/lib/hair/repo/assessments';
import { cairoToday, date, id, int, optionalId } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const body = await readJson(request);
    const assessmentId = await createAssessment(
      { email: staff.email, name: staff.account.name },
      {
        patientId: id(body.patientId, 'patient'),
        date: date(body.date, 'assessment date') ?? cairoToday(),
        treatmentMonth: int(body.treatmentMonth, 'treatment month', 0, 240),
        previousAssessmentId: optionalId(body.previousAssessmentId, 'previous assessment'),
      },
    );
    return json({ id: assessmentId }, 201);
  });
}
