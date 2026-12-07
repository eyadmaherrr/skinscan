import { json, readJson, withAny } from '@/lib/hair/http';
import { finishAccountLink, startAccountLink } from '@/lib/hair/repo/sharing';
import { locale } from '@/lib/hair/routing';
import { id, oneOf } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** {patientId, step: 'send'} sends a code to the record's phone; {patientId, step: 'verify', code} links it. */
export async function POST(request: Request) {
  return withAny(request, async (viewer) => {
    if (viewer.kind === 'anonymous') return json({ error: { code: 'sign_in', message: 'Please sign in.' } }, 401);
    const b = await readJson(request);
    const patientId = id(b.patientId, 'record');
    const step = oneOf(b.step, 'step', ['send', 'verify'] as const, { required: true });
    if (step === 'send') return json(await startAccountLink(viewer.account, patientId, locale(b.locale)));
    await finishAccountLink(viewer.account, patientId, typeof b.code === 'string' ? b.code.trim() : '');
    return json({ ok: true });
  });
}
