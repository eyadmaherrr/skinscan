'use client';

import { ArrowLeft, Camera, Check, Plus, RotateCw, Search, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, fmtDate, useApi, useTr } from './client';
import PatientReport, { type Snapshot } from './PatientReport';
import { Empty, ErrorState, InlineError, Loading, StaffGate } from './ui';

/**
 * The simple Hair screens: the reports list (home), one patient, one report.
 * The detailed screens stay under "Advanced" / "Details".
 */

interface Visit {
  kind: 'sent' | 'draft';
  reportId: string | null;
  assessmentId: string | null;
  patientId: string;
  patientName: string;
  date: string | null;
  sentAt: string | null;
  photos: number;
}

function useDelete() {
  const { tr } = useTr();
  return async (reportId: string) => {
    if (!window.confirm(tr('Delete this report? The patient will no longer be able to see it.', 'حذف هذا التقرير؟ لن يتمكن المريض من رؤيته بعد الآن.'))) return false;
    await api(`/reports/${reportId}`, { method: 'DELETE' });
    return true;
  };
}

function VisitList({ visits, showPatient, onChanged }: { visits: Visit[]; showPatient: boolean; onChanged: () => void }) {
  const { tr, locale, href } = useTr();
  const remove = useDelete();
  const [error, setError] = useState<string | null>(null);
  if (!visits.length) return <Empty>{tr('No reports yet.', 'لا توجد تقارير بعد.')}</Empty>;
  return (
    <>
      <InlineError error={error} />
      <ul className="hair-simple-list">
        {visits.map((v) => (
          <li key={v.reportId ?? v.assessmentId} className="hair-row between">
            <span>
              {showPatient && (
                <>
                  <a href={href(`/hair/patients/${v.patientId}`)}>
                    <b>{v.patientName}</b>
                  </a>
                  <br />
                </>
              )}
              <span className="dim hair-small">
                {fmtDate(v.date, locale)} ·{' '}
                {v.kind === 'sent' ? (
                  <span className="hair-ok">
                    <Check size={12} aria-hidden /> {tr('Sent', 'أُرسل')}
                  </span>
                ) : (
                  <span className="hair-warn">{tr('Not sent yet', 'لم يُرسل بعد')}</span>
                )}
              </span>
            </span>
            <span className="hair-row" style={{ gap: 6 }}>
              {v.kind === 'sent' && v.reportId ? (
                <>
                  <a className="btn btn-ghost sm" href={href(`/hair/view/${v.reportId}`)}>
                    {tr('Open', 'فتح')}
                  </a>
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    aria-label={tr('Delete', 'حذف')}
                    onClick={() =>
                      remove(v.reportId!).then(
                        (done) => done && onChanged(),
                        (e: Error) => setError(e.message),
                      )
                    }
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                </>
              ) : (
                <a className="btn btn-primary sm" href={href(`/hair/new-report?visit=${v.assessmentId}`)}>
                  {tr('Continue', 'متابعة')}
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------------------
// Home: New report + the list

export function HairHome() {
  return <StaffGate>{() => <Home />}</StaffGate>;
}

function Home() {
  const { tr, href } = useTr();
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const { data, error, reload } = useApi<{ visits: Visit[] }>(`/reports${applied ? `?q=${encodeURIComponent(applied)}` : ''}`);

  return (
    <div className="hair-simple">
      <a className="btn btn-primary hair-big" href={href('/hair/new-report')}>
        <Camera size={22} aria-hidden /> {tr('New report', 'تقرير جديد')}
      </a>

      <section className="hair-card glass">
        <form
          className="hair-row"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(q.trim());
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Find a patient (name or phone)', 'ابحث عن مريض (الاسم أو الهاتف)')} aria-label={tr('Find a patient', 'ابحث عن مريض')} style={{ flex: '1 1 200px' }} />
          <button className="btn btn-ghost">
            <Search size={16} aria-hidden /> {tr('Find', 'بحث')}
          </button>
        </form>
        <h2 style={{ marginTop: 14 }}>{applied ? tr('Results', 'النتائج') : tr('Reports', 'التقارير')}</h2>
        {error && !data && <ErrorState message={error.message} onRetry={reload} />}
        {!data && !error && <Loading />}
        {data && <VisitList visits={data.visits} showPatient onChanged={reload} />}
      </section>

      <p className="hair-small" style={{ textAlign: 'center' }}>
        <a className="dim" href={href('/hair/advanced')}>
          {tr('Advanced', 'متقدم')}
        </a>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One patient

export function HairPatientSimple({ id }: { id: string }) {
  return <StaffGate>{() => <Patient id={id} />}</StaffGate>;
}

function Patient({ id }: { id: string }) {
  const { tr, href } = useTr();
  const patient = useApi<{ patient: { id: string; name: string } }>(`/patients/${id}`);
  const visits = useApi<{ visits: Visit[] }>(`/reports?patient=${id}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id: visit } = await api<{ id: string }>('/assessments', { body: { patientId: id } });
      window.location.href = href(`/hair/new-report?visit=${visit}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (patient.error && !patient.data) return <ErrorState message={patient.error.message} onRetry={patient.reload} />;
  if (!patient.data) return <Loading />;
  return (
    <div className="hair-simple">
      <a className="dim hair-small" href={href('/hair')}>
        <ArrowLeft size={14} aria-hidden /> {tr('All reports', 'كل التقارير')}
      </a>
      <h1>{patient.data.patient.name}</h1>
      <button type="button" className="btn btn-primary hair-big" onClick={start} disabled={busy}>
        <Plus size={22} aria-hidden /> {tr('New report for this patient', 'تقرير جديد لهذا المريض')}
      </button>
      <InlineError error={error} />
      <section className="hair-card glass">
        <h2>{tr('Reports', 'التقارير')}</h2>
        {!visits.data ? <Loading /> : <VisitList visits={visits.data.visits} showPatient={false} onChanged={visits.reload} />}
      </section>
      <p className="hair-small" style={{ textAlign: 'center' }}>
        <a className="dim" href={href(`/hair/patients/${id}/details`)}>
          {tr('Patient details', 'تفاصيل المريض')}
        </a>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One report, as the patient sees it

export function HairReportView({ id }: { id: string }) {
  return <StaffGate>{() => <ReportView id={id} />}</StaffGate>;
}

function ReportView({ id }: { id: string }) {
  const { tr, href, locale } = useTr();
  const { data, error, reload } = useApi<{ report: { id: string; patientId: string; status: string; published: Snapshot | null } }>(`/reports/${id}`);
  const remove = useDelete();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (error && !data) return <ErrorState message={error.status === 404 ? tr('This report was deleted.', 'تم حذف هذا التقرير.') : error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  const r = data.report;

  const resend = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const out = await api<{ texted: boolean }>(`/reports/${id}/resend`, { body: { locale } });
      setMsg(out.texted ? tr('Sent again to the patient’s phone.', 'أُرسل مرة أخرى إلى هاتف المريض.') : tr('Could not text the link. Try again later.', 'تعذّر إرسال الرابط. حاول لاحقاً.'));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hair-simple">
      <a className="dim hair-small" href={href(`/hair/patients/${r.patientId}`)}>
        <ArrowLeft size={14} aria-hidden /> {tr('Back to patient', 'رجوع للمريض')}
      </a>
      <div className="hair-row">
        {r.status === 'published' && (
          <button type="button" className="btn btn-primary" onClick={resend} disabled={busy}>
            {busy ? <RotateCw className="hair-spin" size={16} aria-hidden /> : <Send size={16} aria-hidden />} {tr('Send link again', 'إرسال الرابط مرة أخرى')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() =>
            remove(id).then(
              (done) => {
                if (done) window.location.href = href(`/hair/patients/${r.patientId}`);
              },
              (e: Error) => setErr(e.message),
            )
          }
        >
          <Trash2 size={16} aria-hidden /> {tr('Delete report', 'حذف التقرير')}
        </button>
      </div>
      {msg && <p className="hair-ok">{msg}</p>}
      <InlineError error={err} />
      {r.published ? <PatientReport report={r.published} /> : <Empty>{tr('This report has not been sent.', 'لم يُرسل هذا التقرير.')}</Empty>}
    </div>
  );
}
