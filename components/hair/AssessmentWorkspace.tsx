'use client';

import { CheckCircle2, FileText, Lock, Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { regionName } from '@/lib/hair/regions';
import { statusIndex } from '@/lib/hair/status';
import { api, fmtDate, useApi, useTr } from './client';
import CapturePanel from './CapturePanel';
import type { Detection } from './ImageViewer';
import PrescriptionPanel, { type RxRow } from './PrescriptionPanel';
import ReviewPanel, { type FindingRow, type ReviewImage } from './ReviewPanel';
import { Empty, ErrorState, Field, InlineError, Loading, StaffGate, StatusBadge } from './ui';

interface Full {
  assessment: {
    id: string;
    patientId: string;
    doctorName: string;
    date: string;
    treatmentMonth: number | null;
    status: string;
    treatmentStatus: string;
    clinicalNotes: string | null;
    patientSummary: string | null;
    followUpDate: string | null;
    followUpNotes: string | null;
    approvedAt: string | null;
    approvedBy: string | null;
  };
  patient: { id: string; name: string };
  images: ReviewImage[];
  detections: (Detection & { image_id: string })[];
  findings: FindingRow[];
  previous: { assessment: { id: string; date: string }; images: { id: string; region: string; customRegion: string | null; fieldOfViewMm: number | null }[] } | null;
  prescriptions: RxRow[];
  reports: { id: string; title: string; status: string; published_at: string | null }[];
}

type Tab = 'capture' | 'review' | 'rx' | 'notes' | 'report';

export default function AssessmentWorkspace({ id }: { id: string }) {
  return <StaffGate wide>{() => <Workspace id={id} />}</StaffGate>;
}

function Workspace({ id }: { id: string }) {
  const { tr, locale, href } = useTr();
  const { data, error, reload } = useApi<Full>(`/assessments/${id}`);
  const [tab, setTab] = useState<Tab | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (error && !data) return <ErrorState message={error.status === 404 ? tr('This assessment was not found.', 'لم يتم العثور على هذا التقييم.') : error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  const a = data.assessment;
  const locked = statusIndex(a.status) >= statusIndex('approved');
  const current: Tab = tab ?? (data.images.length ? 'review' : 'capture');
  const pending = data.findings.filter((f) => f.review === 'proposed').length;

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  return (
    <>
      <div className="hair-row between">
        <div>
          <p className="dim hair-small">
            <a href={href(`/hair/patients/${data.patient.id}`)}>{data.patient.name}</a>
          </p>
          <h1>
            {tr('Assessment', 'تقييم')} · {fmtDate(a.date, locale)}
            {a.treatmentMonth !== null ? ` · ${tr('month', 'الشهر')} ${a.treatmentMonth}` : ''}
          </h1>
          <p className="hair-row hair-small">
            <StatusBadge status={a.status} /> {a.doctorName}
            {a.approvedAt && (
              <span className="dim">
                · {tr('approved', 'اعتُمد')} {fmtDate(a.approvedAt, locale)}
              </span>
            )}
          </p>
        </div>
        <div className="hair-row">
          {locked ? (
            <button type="button" className="btn btn-ghost" onClick={() => window.confirm(tr('Reopen this assessment for changes? Published reports keep their copy until you update them.', 'إعادة فتح التقييم للتعديل؟ تحتفظ التقارير المنشورة بنسختها حتى تحدّثها.')) && act(() => api(`/assessments/${id}/reopen`, { body: {} }))}>
              <RotateCcw size={16} aria-hidden /> {tr('Reopen', 'إعادة فتح')}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!data.images.length || pending > 0}
              title={pending ? tr('Review every AI proposal first', 'راجع كل مقترحات الذكاء الاصطناعي أولاً') : undefined}
              onClick={() => window.confirm(tr('Approve this assessment? Images and findings are then locked.', 'اعتماد هذا التقييم؟ تُقفل الصور والنتائج بعدها.')) && act(() => api(`/assessments/${id}/approve`, { body: {} }))}
            >
              <CheckCircle2 size={16} aria-hidden /> {tr('Approve', 'اعتماد')}
            </button>
          )}
        </div>
      </div>
      {locked && (
        <p className="hair-ok hair-small">
          <Lock size={13} aria-hidden /> {tr('Approved: images and findings are locked. Sharing, follow-up and treatment status can still change.', 'معتمد: الصور والنتائج مقفلة. يمكن تغيير المشاركة والمتابعة وحالة العلاج.')}
        </p>
      )}
      {!locked && pending > 0 && (
        <p className="hair-warn hair-small">
          {pending} {tr('AI proposals still need your review before approval.', 'من مقترحات الذكاء الاصطناعي تحتاج مراجعتك قبل الاعتماد.')}
        </p>
      )}
      <InlineError error={actionError} />

      <div className="hair-tabs" role="tablist">
        {(
          [
            ['capture', tr('Capture', 'التصوير'), data.images.length],
            ['review', tr('Review', 'المراجعة'), pending || null],
            ['rx', tr('Prescription', 'الوصفة'), data.prescriptions.length || null],
            ['notes', tr('Notes & follow-up', 'الملاحظات والمتابعة'), null],
            ['report', tr('Patient report', 'تقرير المريض'), data.reports.length || null],
          ] as [Tab, string, number | null][]
        ).map(([key, label, n]) => (
          <button key={key} type="button" role="tab" aria-selected={current === key} onClick={() => setTab(key)}>
            {label}
            {n ? ` (${n})` : ''}
          </button>
        ))}
      </div>

      {current === 'capture' && (
        <CapturePanel assessmentId={id} locked={locked} previous={data.previous?.images ?? []} previousDate={data.previous?.assessment.date ?? null} onUploaded={() => void reload()} />
      )}
      {current === 'review' && <ReviewPanel assessmentId={id} images={data.images} detections={data.detections} findings={data.findings} locked={locked} onChanged={reload} />}
      {current === 'rx' && <PrescriptionPanel patientId={data.patient.id} patientName={data.patient.name} assessmentId={id} rows={data.prescriptions} onChanged={() => void reload()} />}
      {current === 'notes' && <Notes a={a} locked={locked} onSaved={reload} />}
      {current === 'report' && (
        <section className="hair-card glass">
          <p className="dim hair-small">
            {tr('Nothing is visible to the patient until you publish a report. You choose exactly which images, findings, comparisons and prescriptions it contains.', 'لا يرى المريض شيئاً حتى تنشر تقريراً. أنت تختار بالضبط الصور والنتائج والمقارنات والوصفات التي يحتويها.')}
          </p>
          {data.reports.length === 0 ? (
            <Empty>{tr('No report for this assessment yet.', 'لا يوجد تقرير لهذا التقييم بعد.')}</Empty>
          ) : (
            <ul className="hair-list">
              {data.reports.map((r) => (
                <li key={r.id}>
                  <a href={href(`/hair/reports/${r.id}`)}>
                    <FileText size={14} aria-hidden /> {r.title}
                  </a>{' '}
                  <span className={`hair-badge ${r.status === 'published' ? 'ok' : ''}`}>{r.status}</span>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="btn btn-primary sm"
            onClick={() =>
              act(async () => {
                const { id: reportId } = await api<{ id: string }>('/reports', { body: { patientId: data.patient.id, assessmentId: id, title: `${tr('Hair assessment', 'تقييم الشعر')} ${fmtDate(a.date, locale)}` } });
                window.location.href = href(`/hair/reports/${reportId}`);
              })
            }
          >
            <Plus size={14} aria-hidden /> {tr('New report from this assessment', 'تقرير جديد من هذا التقييم')}
          </button>
          {!locked && <p className="dim hair-small">{tr('Approve the assessment first: only approved images and reviewed findings can be published.', 'اعتمد التقييم أولاً: لا يُنشر إلا الصور المعتمدة والنتائج المراجعة.')}</p>}
        </section>
      )}
      {data.images.length > 0 && current === 'capture' && (
        <section className="hair-card glass">
          <h2>{tr('Images in this assessment', 'صور هذا التقييم')}</h2>
          <p className="hair-small">
            {data.images.map((i) => regionName(i.region, i.customRegion, locale)).join(' · ')}
          </p>
          <button type="button" className="btn btn-primary sm" onClick={() => setTab('review')}>
            {tr('Go to review', 'الانتقال للمراجعة')}
          </button>
        </section>
      )}
    </>
  );
}

function Notes({ a, locked, onSaved }: { a: Full['assessment']; locked: boolean; onSaved: () => Promise<void> }) {
  const { tr } = useTr();
  const [clinical, setClinical] = useState(a.clinicalNotes ?? '');
  const [summary, setSummary] = useState(a.patientSummary ?? '');
  const [treatment, setTreatment] = useState(a.treatmentStatus);
  const [followUp, setFollowUp] = useState(a.followUpDate ?? '');
  const [followNotes, setFollowNotes] = useState(a.followUpNotes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="hair-card glass"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        try {
          const body: Record<string, unknown> = { treatmentStatus: treatment, followUpDate: followUp || null, followUpNotes: followNotes || null };
          if (!locked) Object.assign(body, { clinicalNotes: clinical || null, patientSummary: summary || null });
          await api(`/assessments/${a.id}`, { method: 'PATCH', body });
          await onSaved();
          setSaved(true);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <div className="hair-grid two">
        <Field label={tr('Clinical notes (private, doctors only)', 'ملاحظات سريرية (خاصة بالأطباء)')}>
          <textarea rows={6} maxLength={8000} value={clinical} disabled={locked} onChange={(e) => setClinical(e.target.value)} />
        </Field>
        <Field label={tr('Summary for the patient (may be published)', 'ملخص للمريض (قد يُنشر)')}>
          <textarea rows={6} maxLength={4000} value={summary} disabled={locked} onChange={(e) => setSummary(e.target.value)} />
        </Field>
      </div>
      <div className="hair-grid three">
        <Field label={tr('Treatment status', 'حالة العلاج')}>
          <select value={treatment} onChange={(e) => setTreatment(e.target.value)}>
            <option value="active">{tr('Active', 'نشط')}</option>
            <option value="paused">{tr('Paused', 'متوقف مؤقتاً')}</option>
            <option value="completed">{tr('Completed', 'مكتمل')}</option>
          </select>
        </Field>
        <Field label={tr('Next follow-up', 'المتابعة القادمة')}>
          <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
        </Field>
      </div>
      <Field label={tr('Follow-up instructions (may be published)', 'تعليمات المتابعة (قد تُنشر)')}>
        <textarea maxLength={2000} value={followNotes} onChange={(e) => setFollowNotes(e.target.value)} />
      </Field>
      <InlineError error={error} />
      <div className="hair-row end">
        {saved && <span className="hair-ok">{tr('Saved', 'تم الحفظ')}</span>}
        <button type="submit" className="btn btn-primary">
          {tr('Save', 'حفظ')}
        </button>
      </div>
    </form>
  );
}
