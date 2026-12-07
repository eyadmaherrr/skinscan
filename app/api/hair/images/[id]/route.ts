import { json, readJson, withStaff } from '@/lib/hair/http';
import { deleteImage, getImage, imageDTO, updateImage } from '@/lib/hair/repo/assessments';
import type { Params } from '@/lib/hair/routing';
import { bool, id, int, num, oneOf, text, timestamp } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function PATCH(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    const imageId = id((await ctx.params).id);
    const b = await readJson(request);
    const has = (k: string) => k in b;
    await updateImage(staff.email, imageId, {
      region: has('region') ? String(b.region) : undefined,
      custom_region: has('customRegion') ? text(b.customRegion, 'custom region', 60) : undefined,
      label: has('label') ? text(b.label, 'label', 80) : undefined,
      doctor_note: has('note') ? text(b.note, 'note', 1000) : undefined,
      treatment_month: has('treatmentMonth') ? int(b.treatmentMonth, 'treatment month', 0, 240) : undefined,
      captured_at: has('capturedAt') ? (timestamp(b.capturedAt, 'capture time') ?? undefined) : undefined,
      field_of_view_mm: has('fieldOfViewMm') ? num(b.fieldOfViewMm, 'field of view', 1, 200) : undefined,
      share: has('share') ? (bool(b.share, 'share') ?? undefined) : undefined,
      review_status: has('reviewStatus') ? (oneOf(b.reviewStatus, 'review status', ['pending', 'reviewed', 'rejected'] as const) ?? undefined) : undefined,
    });
    return json({ image: imageDTO(await getImage(imageId)) });
  });
}

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await deleteImage(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
