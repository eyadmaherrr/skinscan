import { json, notFound, readJson, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { acceptRemaining, addFinding, addImage, approveAssessment, imageDTO, reopenAssessment } from '@/lib/hair/repo/assessments';
import { createCaptureSession } from '@/lib/hair/repo/capture';
import { checkSummary, quickSend } from '@/lib/hair/repo/quick';
import { imageMetaFrom, origin, readUpload, type Params } from '@/lib/hair/routing';
import { date, id, oneOf, optionalId, text } from '@/lib/hair/validate';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/hair/assessments/:id/images            multipart: file + region, …
 * POST /api/hair/assessments/:id/approve | reopen | accept-remaining
 * POST /api/hair/assessments/:id/findings          a doctor's own finding
 * POST /api/hair/assessments/:id/capture           start a phone (QR) capture session
 * POST /api/hair/assessments/:id/send              quick report: approve, compare, publish {summary?, followUpDate?}
 */
export async function POST(request: Request, ctx: Params<'id' | 'action'>) {
  return withStaff(request, async (staff) => {
    const params = await ctx.params;
    const assessmentId = id(params.id);
    switch (params.action) {
      case 'images': {
        await enforceLimit('upload', staff.email);
        const { bytes, fields } = await readUpload(request);
        const meta = imageMetaFrom(fields);
        const source = meta.source === 'phone' ? 'upload' : meta.source;
        const row = await addImage(staff.email, staff.email, assessmentId, bytes, { ...meta, source });
        return json({ image: imageDTO(row) }, 201);
      }
      case 'approve':
        await approveAssessment(staff.email, assessmentId);
        return json({ ok: true });
      case 'reopen':
        await reopenAssessment(staff.email, assessmentId);
        return json({ ok: true });
      case 'accept-remaining':
        return json({ accepted: await acceptRemaining(staff.email, assessmentId) });
      case 'findings': {
        const b = await readJson(request);
        const region = b.region === undefined || b.region === null || b.region === '' ? null : String(b.region);
        await addFinding(staff.email, assessmentId, {
          name: text(b.name, 'finding', 120, { required: true })!,
          value: text(b.value, 'value', 300, { required: true })!,
          region,
          imageId: optionalId(b.imageId, 'image'),
          note: text(b.note, 'note', 2000),
          kind: oneOf(b.kind, 'kind', ['observation', 'clinical'] as const) ?? 'clinical',
        });
        return json({ ok: true }, 201);
      }
      case 'capture': {
        const b = await readJson(request);
        const region = b.region ? String(b.region) : null;
        return json(await createCaptureSession({ email: staff.email, name: staff.account.name || staff.email }, assessmentId, region, origin(request)), 201);
      }
      case 'send': {
        const b = await readJson(request);
        return json(await quickSend(staff.email, assessmentId, { summary: checkSummary(b.summary), followUpDate: date(b.followUpDate, 'follow-up date'), origin: origin(request), locale: b.locale === 'ar' ? 'ar' : 'en' }));
      }
      default:
        throw notFound();
    }
  });
}
