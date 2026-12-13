import { badRequest, json, readJson, withStaff } from '@/lib/hair/http';
import { createFromAccount, patientDTO } from '@/lib/hair/repo/patients';

export const runtime = 'nodejs';

/** New report: a hair record for a clinic account the doctor picked (or the one it already has). */
export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const body = await readJson(request);
    const accountId = typeof body.accountId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.accountId) ? body.accountId : null;
    if (!accountId) throw badRequest('Choose an account.');
    return json({ patient: patientDTO(await createFromAccount(staff.email, accountId)) }, 201);
  });
}
