'use client';

import { Camera, CheckCircle2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PROTOCOL, REGIONS, type RegionKey } from '@/lib/hair/regions';
import { ApiError, api, upload, usePoll, useTr } from './client';
import { ErrorState, Field, InlineError, Loading, Notice, RegionSelect, ScalpMap } from './ui';
import '@/app/hair.css';

interface State {
  doctorName: string;
  region: string | null;
  expiresAt: string;
  uploads: { id: string; region: string; regionName: { en: string; ar: string }; at: string }[];
}

/**
 * Claiming binds the session to this phone (the server sets the device
 * cookie). It must happen once: a second claim racing the first has no
 * cookie yet and would be refused as "another phone" (React runs effects
 * twice in development, and a page can mount twice).
 */
const claims = new Map<string, Promise<State>>();
function claimOnce(path: string): Promise<State> {
  let claim = claims.get(path);
  if (!claim) {
    claim = api<State>(path, { body: { deviceLabel: navigator.userAgent.match(/\(([^)]+)\)/)?.[1]?.slice(0, 80) ?? null } });
    claims.set(path, claim);
    claim.catch(() => claims.delete(path));
  }
  return claim;
}

/**
 * The phone side of a QR capture session. No sign-in: the QR token is for
 * this one session, and the first phone to open it is the only one allowed.
 * Shows no patient details.
 */
export default function PhoneCapture({ token }: { token: string }) {
  const { tr, pick } = useTr();
  const [state, setState] = useState<State | null>(null);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [region, setRegion] = useState('');
  const [custom, setCustom] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const path = `/capture/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    claimOnce(path)
      .then((s) => {
        if (!live) return;
        setState(s);
        if (s.region) setRegion(s.region);
      })
      .catch((e: ApiError) => live && setFatal(e));
    return () => {
      live = false;
    };
  }, [path]);

  usePoll(
    () => {
      api<State>(path)
        .then(setState)
        .catch((e: ApiError) => (e.status === 410 || e.status === 403 ? setFatal(e) : undefined));
    },
    10_000,
    Boolean(state) && !fatal && !ended,
  );

  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(0);
    const form = new FormData();
    form.set('file', file);
    form.set('region', region);
    if (region === 'custom') form.set('customRegion', custom);
    form.set('source', 'phone');
    form.set('capturedAt', new Date().toISOString());
    try {
      await upload(`${path}/upload`, form, setProgress);
      setState(await api<State>(path));
      if (navigator.vibrate) navigator.vibrate(60);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };

  let body;
  if (ended) body = <Notice title={tr('Session ended', 'انتهت الجلسة')}>{tr('You can close this page.', 'يمكنك إغلاق هذه الصفحة.')}</Notice>;
  else if (fatal)
    body = (
      <Notice title={fatal.code === 'claimed_elsewhere' ? tr('In use on another phone', 'مستخدم على هاتف آخر') : tr('This QR code no longer works', 'رمز QR هذا لم يعد يعمل')}>
        <p>{fatal.message}</p>
        <p className="dim">{tr('Ask for a new QR code on the clinic computer.', 'اطلب رمز QR جديداً على جهاز العيادة.')}</p>
      </Notice>
    );
  else if (!state) body = <Loading label={tr('Connecting…', 'جارٍ الاتصال…')} />;
  else {
    const ready = Boolean(region && (region !== 'custom' || custom.trim()));
    body = (
      <div className="hair-phone">
        <h1>{tr('Capture scalp images', 'تصوير فروة الرأس')}</h1>
        <p className="dim hair-small">
          {tr('Connected to', 'متصل بـ')} {state.doctorName} · {tr('images go straight to the assessment', 'تذهب الصور مباشرة إلى التقييم')}
        </p>
        <Field label={tr('Region', 'المنطقة')}>
          <RegionSelect value={region} custom={custom} onChange={(r, c) => { setRegion(r); setCustom(c); }} />
        </Field>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <ScalpMap value={region || null} onChange={setRegion} size={180} />
        </div>
        {region && region !== 'custom' && <p className="hair-small">{pick(REGIONS[region as RegionKey].position)}</p>}
        <details className="hair-small">
          <summary>{tr('Capture checklist', 'قائمة التصوير')}</summary>
          <ul>
            {PROTOCOL.checklist.map((c, i) => (
              <li key={i}>{pick(c)}</li>
            ))}
          </ul>
        </details>
        <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => send(e.target.files?.[0])} />
        <button type="button" className="btn btn-primary shoot" disabled={!ready || progress !== null} onClick={() => input.current?.click()}>
          <Camera size={20} aria-hidden /> {progress !== null ? `${tr('Uploading', 'جارٍ الرفع')} ${Math.round(progress * 100)}%` : tr('Take photo', 'التقط صورة')}
        </button>
        {!ready && <p className="dim hair-small">{tr('Choose the region first.', 'اختر المنطقة أولاً.')}</p>}
        <InlineError error={error} />
        <h2 style={{ marginTop: 16 }}>
          {tr('Sent', 'تم الإرسال')} ({state.uploads.length})
        </h2>
        <ul className="hair-list">
          {state.uploads.map((u) => (
            <li key={u.id}>
              <CheckCircle2 size={14} aria-hidden color="var(--ok)" /> {pick(u.regionName)} · {new Date(u.at).toLocaleTimeString()}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ marginTop: 12 }}
          onClick={async () => {
            await api(path, { method: 'DELETE' }).catch(() => {});
            setEnded(true);
          }}
        >
          <X size={15} aria-hidden /> {tr('Finish and disconnect', 'إنهاء وقطع الاتصال')}
        </button>
      </div>
    );
  }
  return <main className="hair-page">{fatal && fatal.status >= 500 ? <ErrorState message={fatal.message} /> : body}</main>;
}
