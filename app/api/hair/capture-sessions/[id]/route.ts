import { json, withStaff } from '@/lib/hair/http';
import { captureSessionState, endCaptureSession } from '@/lib/hair/repo/capture';
import type { Params } from '@/lib/hair/routing';
import { id } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** Polled by the laptop while the phone captures. */
export async function GET(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async () => json(await captureSessionState(id((await ctx.params).id))));
}

export async function DELETE(request: Request, ctx: Params<'id'>) {
  return withStaff(request, async (staff) => {
    await endCaptureSession(staff.email, id((await ctx.params).id));
    return json({ ok: true });
  });
}
