import { badRequest, json, notFound, readJson, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { addDetection, analyseImage, getImage, imageDTO, transformImage } from '@/lib/hair/repo/assessments';
import type { Params } from '@/lib/hair/routing';
import { id, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/hair/images/:id/analyse      {overrideReason?} — runs the hair engine
 * POST /api/hair/images/:id/transform    {rotation, crop}  — a new processed copy (original kept)
 * POST /api/hair/images/:id/detections   a doctor-drawn overlay object
 */
export async function POST(request: Request, ctx: Params<'id' | 'action'>) {
  return withStaff(request, async (staff) => {
    const params = await ctx.params;
    const imageId = id(params.id);
    const b = await readJson(request);
    switch (params.action) {
      case 'analyse': {
        await enforceLimit('analyse', staff.email);
        return json(await analyseImage(staff.email, imageId, text(b.overrideReason, 'override reason', 300)));
      }
      case 'transform': {
        const rotation = Number(b.rotation ?? 0);
        if (![0, 90, 180, 270].includes(rotation)) throw badRequest('Rotation must be 0, 90, 180 or 270.');
        let crop: { x: number; y: number; w: number; h: number } | null = null;
        if (b.crop) {
          const c = b.crop as Record<string, unknown>;
          const vals = [c.x, c.y, c.w, c.h].map(Number);
          if (vals.some((v) => !Number.isFinite(v) || v < 0 || v > 1) || vals[2] < 0.05 || vals[3] < 0.05 || vals[0] + vals[2] > 1.0001 || vals[1] + vals[3] > 1.0001) {
            throw badRequest('The crop must be inside the image.');
          }
          crop = { x: vals[0], y: vals[1], w: vals[2], h: vals[3] };
        }
        const newId = await transformImage(staff.email, imageId, rotation as 0 | 90 | 180 | 270, crop);
        return json({ image: imageDTO(await getImage(newId)) }, 201);
      }
      case 'detections':
        return json(await addDetection(staff.email, imageId, { kind: b.kind, geometry: b.geometry, attrs: b.attrs }), 201);
      default:
        throw notFound();
    }
  });
}
