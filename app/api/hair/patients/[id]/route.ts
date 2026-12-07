import { badRequest, json, readJson, withStaff } from '@/lib/hair/http';
import { normalizePhone } from '@/lib/hair/phone';
import { listPatientAssessments } from '@/lib/hair/repo/assessments';
import { listPrescriptions } from '@/lib/hair/repo/prescriptions';
import { getLivePatient, patientDTO, updatePatient } from '@/lib/hair/repo/patients';
import { comparableImages, listComparisons, listReports, listTrackingLinks } from '@/lib/hair/repo/sharing';
import type { Params } from '@/lib/hair/routing';
import { id, int, oneOf, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function GET(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async () => {
    const patient = await getLivePatient(id((await ctx.params).id));
    const [assessments, images, comparisons, reports, prescriptions, links] = await Promise.all([
      listPatientAssessments(patient.id),
      comparableImages(patient.id),
      listComparisons(patient.id),
      listReports(patient.id),
      listPrescriptions(patient.id),
      listTrackingLinks(patient.id),
    ]);
    return json({ patient: patientDTO(patient), assessments, images, comparisons, reports, prescriptions, trackingLinks: links });
  });
}

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const patientId = id((await ctx.params).id);
    const body = await readJson(request);
    let phone: string | null | undefined;
    let countryCode: string | null | undefined;
    if ('phone' in body) {
      const raw = text(body.phone, 'phone', 30);
      countryCode = raw ? (text(body.countryCode, 'country', 4) ?? 'EG') : null;
      phone = raw ? normalizePhone(countryCode!, raw) : null;
      if (raw && !phone) throw badRequest('That phone number is not valid for the chosen country.');
    }
    const row = await updatePatient(staff.email, patientId, {
      name: 'name' in body ? (text(body.name, 'name', 120, { required: true }) ?? undefined) : undefined,
      phone,
      country_code: countryCode,
      birth_year: 'birthYear' in body ? int(body.birthYear, 'birth year', 1900, new Date().getUTCFullYear()) : undefined,
      sex: 'sex' in body ? oneOf(body.sex, 'sex', ['male', 'female'] as const) : undefined,
      notes: 'notes' in body ? text(body.notes, 'notes', 4000) : undefined,
    });
    return json({ patient: patientDTO(row) });
  });
}
