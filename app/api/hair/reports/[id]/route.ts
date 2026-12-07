import { json, readJson, withStaff } from '@/lib/hair/http';
import { deleteReport } from '@/lib/hair/repo/quick';
import { buildSnapshot, updateReport, type Selection } from '@/lib/hair/repo/sharing';
import type { Params } from '@/lib/hair/routing';
import { date, id, ids, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** The report, its selection, and a preview of exactly what the patient would see. */
export async function GET(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async () => {
    const { report, snapshot, excluded } = await buildSnapshot(id((await ctx.params).id));
    return json({
      report: {
        id: report.id,
        patientId: report.patient_id,
        assessmentId: report.assessment_id,
        title: report.title,
        status: report.status,
        selection: report.selection,
        publishedAt: report.published_at,
        updatedAt: report.updated_at,
        published: report.published_snapshot,
      },
      preview: snapshot,
      excluded,
    });
  });
}

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    let selection: Selection | undefined;
    if (b.selection) {
      const s = b.selection as Record<string, unknown>;
      selection = {
        assessmentIds: ids(s.assessmentIds ?? [], 'assessments'),
        imageIds: ids(s.imageIds ?? [], 'images'),
        comparisonIds: ids(s.comparisonIds ?? [], 'comparisons'),
        findingIds: ids(s.findingIds ?? [], 'findings'),
        prescriptionIds: ids(s.prescriptionIds ?? [], 'prescriptions'),
        summary: text(s.summary, 'summary', 4000),
        recommendations: text(s.recommendations, 'recommendations', 4000),
        followUpDate: date(s.followUpDate, 'follow-up date'),
        followUpNotes: text(s.followUpNotes, 'follow-up notes', 2000),
      };
    }
    await updateReport(staff.email, id((await ctx.params).id), {
      title: 'title' in b ? (text(b.title, 'title', 120, { required: true }) ?? undefined) : undefined,
      selection,
    });
    return json({ ok: true });
  });
}

/** Deletes the report: gone for the patient and from the list; the visit's photos stay in the file. */
export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await deleteReport(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
