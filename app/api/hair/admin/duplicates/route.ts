import { json, withStaff } from '@/lib/hair/http';
import { duplicateGroups } from '@/lib/hair/repo/patients';

export const runtime = 'nodejs';

/** Admin: records that share a phone number (never merged automatically). */
export async function GET(request: Request) {
  return withStaff(request, async () => json({ groups: await duplicateGroups() }), { admin: true });
}
