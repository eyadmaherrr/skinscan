import { json, readJson, withStaff } from '@/lib/hair/http';
import { getAssessmentFull, updateAssessment } from '@/lib/hair/repo/assessments';
import type { Params } from '@/lib/hair/routing';
import { date, id, int, oneOf, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function GET(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async () => json(await getAssessmentFull(id((await ctx.params).id))));
}

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const assessmentId = id((await ctx.params).id);
    const b = await readJson(request);
    const has = (k: string) => k in b;
    await updateAssessment(staff.email, assessmentId, {
      assessment_date: has('date') ? (date(b.date, 'assessment date', { required: true }) ?? undefined) : undefined,
      treatment_month: has('treatmentMonth') ? int(b.treatmentMonth, 'treatment month', 0, 240) : undefined,
      treatment_status: has('treatmentStatus') ? (oneOf(b.treatmentStatus, 'treatment status', ['active', 'paused', 'completed'] as const, { required: true }) ?? undefined) : undefined,
      clinical_notes: has('clinicalNotes') ? text(b.clinicalNotes, 'clinical notes', 8000) : undefined,
      patient_summary: has('patientSummary') ? text(b.patientSummary, 'patient summary', 4000) : undefined,
      follow_up_date: has('followUpDate') ? date(b.followUpDate, 'follow-up date') : undefined,
      follow_up_notes: has('followUpNotes') ? text(b.followUpNotes, 'follow-up notes', 2000) : undefined,
    });
    return json(await getAssessmentFull(assessmentId));
  });
}
