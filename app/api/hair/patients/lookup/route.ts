import { badRequest, json, readJson, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { normalizePhone } from '@/lib/hair/phone';
import { lookupPhone } from '@/lib/hair/repo/patients';
import { text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** POST (not GET) so the phone never appears in a URL or access log. */
export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    await enforceLimit('search', staff.email);
    const body = await readJson(request);
    const phone = normalizePhone(text(body.countryCode, 'country', 4) ?? 'EG', text(body.phone, 'phone', 30, { required: true })!);
    if (!phone) throw badRequest('That phone number is not valid for the chosen country.');
    return json({ phone, ...(await lookupPhone(phone)) });
  });
}
