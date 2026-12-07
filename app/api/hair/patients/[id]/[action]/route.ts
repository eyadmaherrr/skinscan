import { setImagesShared } from '@/lib/hair/repo/assessments';
import { notFound, json, readJson, withStaff, forbidden } from '@/lib/hair/http';
import { attachAccountInClinic, mergePatients, patientDTO } from '@/lib/hair/repo/patients';
import { createTrackingLink } from '@/lib/hair/repo/sharing';
import { origin, type Params } from '@/lib/hair/routing';
import { bool, id, ids } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/**
 * POST /api/hair/patients/:id/attach-account — in clinic, after confirming identity
 * POST /api/hair/patients/:id/tracking       — new private link (shown once)
 * POST /api/hair/patients/:id/merge          — admin: merge this record into body.intoId
 * POST /api/hair/patients/:id/share-images   — include/exclude snapshots in reports
 */
export async function POST(request: Request, ctx: Params<'id' | 'action'>) {
  return withStaff(request, async (staff) => {
    const params = await ctx.params;
    const patientId = id(params.id);
    switch (params.action) {
      case 'attach-account':
        return json({ patient: patientDTO(await attachAccountInClinic(staff.email, patientId)) });
      case 'tracking':
        return json(await createTrackingLink(staff.email, patientId, origin(request)), 201);
      case 'merge': {
        if (staff.role !== 'admin') throw forbidden();
        const body = await readJson(request);
        await mergePatients(staff.email, patientId, id(body.intoId, 'record to merge into'));
        return json({ ok: true });
      }
      case 'share-images': {
        const body = await readJson(request);
        await setImagesShared(staff.email, ids(body.imageIds, 'images'), bool(body.share, 'share') ?? false, patientId);
        return json({ ok: true });
      }
      default:
        throw notFound();
    }
  });
}
