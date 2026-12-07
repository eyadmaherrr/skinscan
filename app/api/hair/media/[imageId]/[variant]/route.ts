import sharp from 'sharp';
import { getHairViewer } from '@/lib/hair/auth';
import { errorResponse, notFound } from '@/lib/hair/http';
import { getImage } from '@/lib/hair/repo/assessments';
import { deviceMayView } from '@/lib/hair/repo/capture';
import { imagePublishedFor, patientIdsForAccount, patientIdsForTrackingSession } from '@/lib/hair/repo/sharing';
import { DEVICE_COOKIE, readCookie, TRACK_COOKIE, type Params } from '@/lib/hair/routing';
import { contentTypeOf, readFile } from '@/lib/hair/storage';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

const VARIANTS = new Set(['thumb', 'processed', 'source']);

/**
 * Every hair image goes through here; storage is private. Who may see it:
 *   staff — any image, including the 'source' (the original, upright, ≤2560 px, for crop/rotate);
 *   the phone that uploaded it, while its capture session is live;
 *   the patient (account or verified tracking link) — only images in a published report.
 * Anyone else gets 404, the same as a missing image.
 */
export async function GET(request: Request, ctx: Params<'imageId' | 'variant'>) {
  try {
    const params = await ctx.params;
    const imageId = id(params.imageId);
    if (!VARIANTS.has(params.variant)) throw notFound();
    const image = await getImage(imageId);
    if (image.deleted_at) throw notFound();

    const viewer = await getHairViewer(request);
    let allowed = viewer.kind === 'staff';
    if (!allowed && params.variant !== 'source') {
      allowed =
        (await deviceMayView(imageId, readCookie(request, DEVICE_COOKIE))) ||
        (viewer.kind !== 'anonymous' && (await imagePublishedFor(imageId, await patientIdsForAccount(viewer.account.id)))) ||
        (await imagePublishedFor(imageId, await patientIdsForTrackingSession(readCookie(request, TRACK_COOKIE))));
    }
    if (!allowed) throw notFound();

    const path = params.variant === 'thumb' ? image.thumb_path : params.variant === 'processed' ? image.processed_path : image.original_path;
    const stored = await readFile(path);
    if (!stored) throw notFound();
    let body: Buffer = stored;
    let type = contentTypeOf(path);
    if (params.variant === 'source') {
      body = await sharp(stored, { limitInputPixels: 80_000_000 }).rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
      type = 'image/jpeg';
    }
    return new Response(new Uint8Array(body), {
      headers: {
        'Content-Type': type,
        'Content-Length': String(body.length),
        // Checked on every request: after sign-out (or a revoked link) a shared
        // computer must not show the images again from its browser cache.
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
