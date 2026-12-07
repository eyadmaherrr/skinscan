'use client';

import { KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/lib/client/use-auth';
import { api, fmtDate, useApi, useTr } from './client';
import PatientReport, { type Snapshot } from './PatientReport';
import { Empty, ErrorState, HairFrame, InlineError, Loading, Notice } from './ui';

interface Progress {
  name: string;
  linked: boolean;
  phoneVerified: boolean;
  reports: Snapshot[];
  linkable: { id: string; since: string; assessments: number }[];
}

/** Signed-in patient: their published hair reports, and linking an existing clinic record. */
export function ProgressPage() {
  const { tr } = useTr();
  const { openSignIn } = useAuth();
  const { data, error, reload } = useApi<Progress>('/progress');
  let body;
  if (error?.code === 'sign_in')
    body = (
      <Notice title={tr('Sign in to see your hair progress', 'سجّل الدخول لرؤية متابعة شعرك')}>
        <button type="button" className="btn btn-primary" onClick={() => openSignIn()}>
          <LogIn size={16} aria-hidden /> {tr('Sign in', 'تسجيل الدخول')}
        </button>
      </Notice>
    );
  else if (error && !data) body = <ErrorState message={error.message} onRetry={reload} />;
  else if (!data) body = <Loading />;
  else
    body = (
      <>
        <h1>{tr('My hair progress', 'متابعة شعري')}</h1>
        {data.reports.length > 0 ? (
          data.reports.map((r) => <PatientReport key={r.id} report={r} />)
        ) : data.linked ? (
          <Empty>{tr('Your doctor has not shared a report yet. It will appear here after your visit is reviewed.', 'لم يشارك طبيبك تقريراً بعد. سيظهر هنا بعد مراجعة زيارتك.')}</Empty>
        ) : (
          <LinkRecord data={data} onLinked={reload} />
        )}
      </>
    );
  return <HairFrame>{body}</HairFrame>;
}

function LinkRecord({ data, onLinked }: { data: Progress; onLinked: () => void }) {
  const { tr, locale } = useTr();
  const [sent, setSent] = useState<{ id: string; hint: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data.phoneVerified)
    return <Empty>{tr('No hair records are linked to your account. Verify your phone number in your clinic account, then come back here.', 'لا توجد سجلات شعر مرتبطة بحسابك. وثّق رقم هاتفك في حساب العيادة ثم عد إلى هنا.')}</Empty>;
  if (!data.linkable.length) return <Empty>{tr('No hair records are linked to your account yet.', 'لا توجد سجلات شعر مرتبطة بحسابك بعد.')}</Empty>;
  return (
    <section className="hair-card glass" style={{ maxWidth: 560 }}>
      <h2>{tr('Link your clinic hair record', 'اربط ملف الشعر الخاص بك في العيادة')}</h2>
      <p className="hair-small">
        {tr('The clinic has a hair record with your phone number. To link it to this account, confirm with a code sent to that phone.', 'لدى العيادة ملف شعر برقم هاتفك. لربطه بهذا الحساب، أكّد برمز يُرسل إلى ذلك الهاتف.')}
      </p>
      {data.linkable.map((r) => (
        <div key={r.id} className="hair-card flat">
          <p className="hair-small">
            {tr('Record since', 'ملف منذ')} {fmtDate(r.since, locale)} · {r.assessments} {tr('visits', 'زيارات')}
          </p>
          {sent?.id === r.id ? (
            <form
              className="hair-row hair-code"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  await api('/progress/link', { body: { patientId: r.id, step: 'verify', code } });
                  onLinked();
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label={tr('6-digit code', 'الرمز المكوّن من ٦ أرقام')} />
              <button type="submit" className="btn btn-primary" disabled={code.length !== 6 || busy}>
                {tr('Link', 'ربط')}
              </button>
              <span className="dim hair-small">
                {tr('Sent to', 'أُرسل إلى')} <span dir="ltr">{sent.hint}</span>
              </span>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await api<{ phoneHint: string }>('/progress/link', { body: { patientId: r.id, step: 'send', locale } });
                  setSent({ id: r.id, hint: res.phoneHint });
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <KeyRound size={14} aria-hidden /> {tr('Send code', 'أرسل الرمز')}
            </button>
          )}
        </div>
      ))}
      <InlineError error={error} />
    </section>
  );
}

interface Track {
  verified: boolean;
  phoneHint?: string;
  reports?: Snapshot[];
}

/** Private tracking link: phone code first, then the published reports only. */
export function TrackPage({ token }: { token: string }) {
  const { tr, locale } = useTr();
  const { data, error, reload } = useApi<Track>(`/track/${encodeURIComponent(token)}`);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  let body;
  if (error?.status === 404)
    body = <Notice title={tr('This link is not valid', 'هذا الرابط غير صالح')}>{tr('It may have been withdrawn by the clinic. Ask the clinic for a new link.', 'ربما ألغته العيادة. اطلب رابطاً جديداً من العيادة.')}</Notice>;
  else if (error && !data) body = <ErrorState message={error.message} onRetry={reload} />;
  else if (!data) body = <Loading />;
  else if (!data.verified)
    body = (
      <section className="hair-card glass hair-notice">
        <h1>
          <ShieldCheck size={22} aria-hidden /> {tr('Your hair progress', 'متابعة شعرك')}
        </h1>
        <p>
          {tr('To protect your privacy, we send a 6-digit code to your phone number ending in', 'لحماية خصوصيتك، نرسل رمزاً من ٦ أرقام إلى رقم هاتفك المنتهي بـ')} <span dir="ltr">{data.phoneHint}</span>.
        </p>
        {!sent ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await api(`/track/${encodeURIComponent(token)}/code`, { body: { locale } });
                setSent(true);
              } catch (e) {
                setErr((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr('Send me the code', 'أرسل لي الرمز')}
          </button>
        ) : (
          <form
            className="hair-row hair-code"
            style={{ justifyContent: 'center' }}
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr(null);
              try {
                await api(`/track/${encodeURIComponent(token)}/verify`, { body: { code } });
                await reload();
              } catch (e2) {
                setErr((e2 as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label={tr('6-digit code', 'الرمز المكوّن من ٦ أرقام')} autoFocus />
            <button type="submit" className="btn btn-primary" disabled={code.length !== 6 || busy}>
              {tr('Open', 'فتح')}
            </button>
            <button type="button" className="btn btn-ghost sm" onClick={() => setSent(false)}>
              {tr('Send again', 'أرسل مجدداً')}
            </button>
          </form>
        )}
        <InlineError error={err} />
        <p className="dim hair-small">{tr('Have a clinic account? Sign in to see your progress there instead.', 'لديك حساب في العيادة؟ سجّل الدخول لترى متابعتك هناك.')}</p>
      </section>
    );
  else
    body = (
      <>
        <h1>{tr('Your hair progress', 'متابعة شعرك')}</h1>
        {data.reports?.length ? data.reports.map((r) => <PatientReport key={r.id} report={r} />) : <Empty>{tr('Your doctor has not shared a report yet.', 'لم يشارك طبيبك تقريراً بعد.')}</Empty>}
      </>
    );
  return <HairFrame>{body}</HairFrame>;
}
