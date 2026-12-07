import { json, readJson, withStaff } from '@/lib/hair/http';
import { listStaff, setStaff } from '@/lib/hair/repo/staff';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withStaff(request, async () => json({ staff: await listStaff() }), { admin: true });
}

/** {email, role: doctor|admin, active} — promote, demote or revoke a clinic account. */
export async function POST(request: Request) {
  return withStaff(
    request,
    async (staff) => {
      const b = await readJson(request);
      await setStaff(staff.email, { email: b.email, role: b.role, active: b.active });
      return json({ staff: await listStaff() });
    },
    { admin: true },
  );
}
