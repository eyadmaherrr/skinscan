import { json, withStaff } from '@/lib/hair/http';
import { signingStatus } from '@/lib/hair/repo/prescriptions';

export const runtime = 'nodejs';

/** For the prescription pop-up: whether this account may sign, and Dr. Maher's signature for the preview. */
export async function GET(request: Request) {
  return withStaff(request, async (staff) => json(await signingStatus(staff.account)));
}
