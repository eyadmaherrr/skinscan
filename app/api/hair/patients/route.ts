import { badRequest, json, readJson, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { normalizePhone } from '@/lib/hair/phone';
import { createPatient, patientDTO, searchPatients } from '@/lib/hair/repo/patients';
import { int, oneOf, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withStaff(request, async (staff) => {
    await enforceLimit('search', staff.email);
    const q = text(new URL(request.url).searchParams.get('q'), 'search', 100) ?? '';
    return json({ patients: await searchPatients(q) });
  });
}

export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const body = await readJson(request);
    const countryCode = text(body.countryCode, 'country', 4) ?? 'EG';
    const rawPhone = text(body.phone, 'phone', 30);
    const phone = rawPhone ? normalizePhone(countryCode, rawPhone) : null;
    if (rawPhone && !phone) throw badRequest('That phone number is not valid for the chosen country.');
    const row = await createPatient(staff.email, {
      name: text(body.name, 'name', 120, { required: true })!,
      phone,
      countryCode: phone ? countryCode : null,
      birthYear: int(body.birthYear, 'birth year', 1900, new Date().getUTCFullYear()),
      sex: oneOf(body.sex, 'sex', ['male', 'female'] as const),
      notes: text(body.notes, 'notes', 4000),
      attachAccount: body.attachAccount === true,
    });
    return json({ patient: patientDTO(row) }, 201);
  });
}
