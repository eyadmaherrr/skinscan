import { json, withStaff } from '@/lib/hair/http';
import { listAudit } from '@/lib/hair/repo/staff';
import { int, optionalId, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withStaff(
    request,
    async () => {
      const p = new URL(request.url).searchParams;
      return json({
        entries: await listAudit({
          patientId: optionalId(p.get('patientId'), 'patient'),
          actor: text(p.get('actor'), 'actor', 200),
          before: int(p.get('before'), 'before', 1, Number.MAX_SAFE_INTEGER),
          limit: int(p.get('limit'), 'limit', 1, 200) ?? 100,
        }),
      });
    },
    { admin: true },
  );
}
