import { clientIp, json, withPublic } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { phoneUpload } from '@/lib/hair/repo/capture';
import { DEVICE_COOKIE, imageMetaFrom, readCookie, readUpload, type Params } from '@/lib/hair/routing';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    await enforceLimit('upload', `ip:${clientIp(request)}`);
    const { bytes, fields } = await readUpload(request);
    const meta = imageMetaFrom(fields);
    const image = await phoneUpload((await ctx.params).token, readCookie(request, DEVICE_COOKIE), bytes, {
      region: meta.region,
      customRegion: meta.customRegion,
      fieldOfViewMm: meta.fieldOfViewMm,
      label: meta.label,
      captureMeta: meta.captureMeta,
      capturedAt: meta.capturedAt,
    });
    return json({ image }, 201);
  });
}
