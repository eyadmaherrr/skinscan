import { json, readJson, withPublic } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { claimCaptureSession, phoneEnd, phoneState } from '@/lib/hair/repo/capture';
import { clientIp } from '@/lib/hair/http';
import { DEVICE_COOKIE, readCookie, setCookie, type Params } from '@/lib/hair/routing';
import { text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** The phone side of a QR capture session. The token in the path is this session only. */
export async function GET(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    await enforceLimit('capture', clientIp(request));
    return json(await phoneState((await ctx.params).token, readCookie(request, DEVICE_COOKIE)));
  });
}

/** Claim: the first device to open the QR gets it; others are refused. */
export async function POST(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    await enforceLimit('capture', clientIp(request));
    const b = await readJson(request);
    const { token } = await ctx.params;
    const { deviceSecret } = await claimCaptureSession(token, readCookie(request, DEVICE_COOKIE), text(b.deviceLabel, 'device', 80));
    const response = json(await phoneState(token, deviceSecret ?? readCookie(request, DEVICE_COOKIE)));
    if (deviceSecret) setCookie(response, request, DEVICE_COOKIE, deviceSecret, 2 * 3600);
    return response;
  });
}

export async function DELETE(request: Request, ctx: Params<'token'>) {
  return withPublic(request, async () => {
    await phoneEnd((await ctx.params).token, readCookie(request, DEVICE_COOKIE));
    const response = json({ ok: true });
    response.cookies.delete(DEVICE_COOKIE);
    return response;
  });
}
