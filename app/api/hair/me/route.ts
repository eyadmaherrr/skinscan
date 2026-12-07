import { getHairViewer } from '@/lib/hair/auth';
import { databaseConfigured } from '@/lib/hair/db';
import { errorResponse, json } from '@/lib/hair/http';

export const runtime = 'nodejs';

/** Who is asking, for the UI. No patient data. */
export async function GET(request: Request) {
  try {
    if (!databaseConfigured()) return json({ configured: false, kind: 'anonymous' });
    const viewer = await getHairViewer(request);
    if (viewer.kind === 'staff') return json({ configured: true, kind: 'staff', role: viewer.role, name: viewer.account.name, email: viewer.email });
    if (viewer.kind === 'patient') return json({ configured: true, kind: 'patient', name: viewer.account.name });
    return json({ configured: true, kind: 'anonymous', unavailable: Boolean(viewer.unavailable) });
  } catch (error) {
    return errorResponse(error);
  }
}
