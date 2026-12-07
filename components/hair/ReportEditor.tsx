'use client';

import { Eye, EyeOff, RefreshCw, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { regionName } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, useApi, useTr } from './client';
import PatientReport, { type Snapshot } from './PatientReport';
import { ErrorState, Field, InlineError, Loading, StaffGate } from './ui';

interface Selection {
  assessmentIds: string[];
  imageIds: string[];
  comparisonIds: string[];
  findingIds: string[];
  prescriptionIds: string[];
  summary: string | null;
  recommendations: string | null;
  followUpDate: string | null;
  followUpNotes: string | null;
}
interface ReportData {
  report: { id: string; patientId: string; assessmentId: string | null; title: string; status: 'draft' | 'published' | 'unpublished'; selection: Selection; publishedAt: string | null; updatedAt: string; published: Snapshot | null };
  preview: Snapshot;
  excluded: { kind: string; id: string; reason: string }[];
}
interface PatientData {
  patient: { id: string; name: string };
  assessments: { id: string; date: string; status: string; treatmentMonth: number | null }[];
  images: { id: string; assessmentId: string; assessmentDate: string; region: string; customRegion: string | null; reviewStatus: string; label: string | null }[];
  comparisons: { id: string; region: string; custom_region: string | null; title: string | null; before_date: string; after_date: string }[];
  prescriptions: { id: string; status: string; items: { name: string }[]; approvedAt: string | null }[];
}
interface AssessmentFindings {
  findings: { id: string; name: { en: string; ar: string }; value: { display: string } | null; review: string; region: string | null }[];
}

const EMPTY: Selection = { assessmentIds: [], imageIds: [], comparisonIds: [], findingIds: [], prescriptionIds: [], summary: null, recommendations: null, followUpDate: null, followUpNotes: null };

export default function ReportEditor({ id }: { id: string }) {
  return <StaffGate wide>{() => <Editor id={id} />}</StaffGate>;
}

function Editor({ id }: { id: string }) {
  const { tr, pick, locale, href } = useTr();
  const report = useApi<ReportData>(`/reports/${id}`);
  const patientId = report.data?.report.patientId;
  const patient = useApi<PatientData>(patientId ? `/patients/${patientId}` : null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [title, setTitle] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [findings, setFindings] = useState<AssessmentFindings['findings']>([]);

  // Start the editor from the saved report once it arrives.
  if (report.data && !sel) {
    setSel({ ...EMPTY, ...report.data.report.selection });
    setTitle(report.data.report.title);
  }

  // Reviewed findings of the selected assessments.
  const assessmentKey = sel?.assessmentIds.join(',') ?? '';
  useEffect(() => {
    if (!sel) return;
    let cancelled = false;
    Promise.all(sel.assessmentIds.map((a) => api<AssessmentFindings>(`/assessments/${a}`).then((r) => r.findings).catch(() => [])))
      .then((lists) => !cancelled && setFindings(lists.flat().filter((f) => ['accepted', 'edited', 'added'].includes(f.review))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessmentKey]);

  if (report.error && !report.data) return <ErrorState message={report.error.status === 404 ? tr('Report not found.', 'التقرير غير موجود.') : report.error.message} onRetry={report.reload} />;
  if (!report.data || !sel || !patient.data) return <Loading />;
  const r = report.data.report;
  const p = patient.data;

  const toggle = (key: keyof Pick<Selection, 'assessmentIds' | 'imageIds' | 'comparisonIds' | 'findingIds' | 'prescriptionIds'>, value: string) => {
    setSel((cur) => (cur ? { ...cur, [key]: cur[key].includes(value) ? cur[key].filter((x) => x !== value) : [...cur[key], value] } : cur));
    setDirty(true);
  };
  const text = (key: 'summary' | 'recommendations' | 'followUpDate' | 'followUpNotes', value: string) => {
    setSel((cur) => (cur ? { ...cur, [key]: value || null } : cur));
    setDirty(true);
  };

  const save = async () => {
    await api(`/reports/${id}`, { method: 'PATCH', body: { title, selection: sel } });
    setDirty(false);
    await report.reload();
  };
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await fn();
      setMsg(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const images = p.images.filter((i) => sel.assessmentIds.includes(i.assessmentId));

  return (
    <>
      <p className="dim hair-small">
        <a href={href(`/hair/patients/${p.patient.id}`)}>{p.patient.name}</a>
      </p>
      <div className="hair-row between">
        <h1>{tr('Patient report', 'تقرير المريض')}</h1>
        <span className={`hair-badge ${r.status === 'published' ? 'ok' : ''}`}>
          {r.status === 'published' ? `${tr('Published', 'منشور')} ${fmtDate(r.publishedAt, locale)}` : r.status === 'unpublished' ? tr('Unpublished', 'غير منشور') : tr('Draft — not visible to the patient', 'مسودة — غير مرئية للمريض')}
        </span>
      </div>

      <div className="hair-grid two">
        <section className="hair-card glass">
          <Field label={tr('Title', 'العنوان')}>
            <input maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
          </Field>

          <h3>{tr('Visits', 'الزيارات')}</h3>
          {p.assessments.map((a) => (
            <label key={a.id} className="hair-row hair-small">
              <input type="checkbox" checked={sel.assessmentIds.includes(a.id)} onChange={() => toggle('assessmentIds', a.id)} />
              {fmtDate(a.date, locale)} {a.treatmentMonth !== null ? `· ${tr('month', 'شهر')} ${a.treatmentMonth}` : ''} · {a.status}
            </label>
          ))}

          <h3 style={{ marginTop: 12 }}>{tr('Images', 'الصور')}</h3>
          {images.length === 0 && <p className="dim hair-small">{tr('Choose a visit first.', 'اختر زيارة أولاً.')}</p>}
          <div className="hair-tiles">
            {images.map((i) => (
              <button key={i.id} type="button" className={`hair-tile${sel.imageIds.includes(i.id) ? ' on' : ''}`} aria-pressed={sel.imageIds.includes(i.id)} onClick={() => toggle('imageIds', i.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(i.id, 'thumb')} alt="" loading="lazy" />
                <span className="meta">
                  <b>{regionName(i.region, i.customRegion, locale)}</b>
                  <span className="dim">{i.reviewStatus === 'approved' ? fmtDate(i.assessmentDate, locale) : tr('not approved', 'غير معتمدة')}</span>
                </span>
              </button>
            ))}
          </div>

          <h3 style={{ marginTop: 12 }}>{tr('Comparisons', 'المقارنات')}</h3>
          {p.comparisons.length === 0 && <p className="dim hair-small">{tr('None saved.', 'لا توجد.')}</p>}
          {p.comparisons.map((c) => (
            <label key={c.id} className="hair-row hair-small">
              <input type="checkbox" checked={sel.comparisonIds.includes(c.id)} onChange={() => toggle('comparisonIds', c.id)} />
              {c.title || regionName(c.region, c.custom_region, locale)} · {fmtDate(c.before_date, locale)} → {fmtDate(c.after_date, locale)}
            </label>
          ))}

          <h3 style={{ marginTop: 12 }}>{tr('Reviewed findings', 'النتائج المراجعة')}</h3>
          {findings.length === 0 && <p className="dim hair-small">{tr('No reviewed findings in the chosen visits.', 'لا نتائج مراجعة في الزيارات المختارة.')}</p>}
          {findings.map((f) => (
            <label key={f.id} className="hair-row hair-small">
              <input type="checkbox" checked={sel.findingIds.includes(f.id)} onChange={() => toggle('findingIds', f.id)} />
              {pick(f.name)}: {f.value?.display}
            </label>
          ))}

          <h3 style={{ marginTop: 12 }}>{tr('Prescriptions', 'الوصفات')}</h3>
          {p.prescriptions.filter((x) => x.status === 'approved').length === 0 && <p className="dim hair-small">{tr('No approved prescriptions.', 'لا وصفات معتمدة.')}</p>}
          {p.prescriptions
            .filter((x) => x.status === 'approved')
            .map((x) => (
              <label key={x.id} className="hair-row hair-small">
                <input type="checkbox" checked={sel.prescriptionIds.includes(x.id)} onChange={() => toggle('prescriptionIds', x.id)} />
                {fmtDate(x.approvedAt, locale)} · {x.items.map((i) => i.name).join(', ')}
              </label>
            ))}

          <Field label={tr('Summary for the patient', 'ملخص للمريض')}>
            <textarea maxLength={4000} value={sel.summary ?? ''} onChange={(e) => text('summary', e.target.value)} />
          </Field>
          <Field label={tr('Recommendations', 'التوصيات')}>
            <textarea maxLength={4000} value={sel.recommendations ?? ''} onChange={(e) => text('recommendations', e.target.value)} />
          </Field>
          <div className="hair-grid two">
            <Field label={tr('Next visit', 'الزيارة القادمة')}>
              <input type="date" value={sel.followUpDate ?? ''} onChange={(e) => text('followUpDate', e.target.value)} />
            </Field>
          </div>
          <Field label={tr('Follow-up instructions', 'تعليمات المتابعة')}>
            <textarea maxLength={2000} value={sel.followUpNotes ?? ''} onChange={(e) => text('followUpNotes', e.target.value)} />
          </Field>

          <InlineError error={error} />
          {msg && <p className="hair-ok">{msg}</p>}
          <div className="hair-row end">
            <button type="button" className="btn btn-ghost" disabled={!dirty || busy} onClick={() => act(save, tr('Draft saved.', 'تم حفظ المسودة.'))}>
              <Save size={15} aria-hidden /> {tr('Save', 'حفظ')}
            </button>
            {r.status === 'published' && (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => window.confirm(tr('Unpublish? The patient will no longer see this report or its images.', 'إلغاء النشر؟ لن يرى المريض هذا التقرير أو صوره.')) && act(async () => { await api(`/reports/${id}/unpublish`, { body: {} }); await report.reload(); }, tr('Unpublished.', 'تم إلغاء النشر.'))}>
                <EyeOff size={15} aria-hidden /> {tr('Unpublish', 'إلغاء النشر')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                window.confirm(r.status === 'published' ? tr('Update the published report with this version?', 'تحديث التقرير المنشور بهذه النسخة؟') : tr('Publish to the patient? They will see exactly the preview.', 'نشر للمريض؟ سيرى المعاينة كما هي.')) &&
                act(async () => {
                  if (dirty) await save();
                  await api(`/reports/${id}/publish`, { body: {} });
                  await report.reload();
                }, r.status === 'published' ? tr('Published report updated.', 'تم تحديث التقرير المنشور.') : tr('Published. The patient can see it now.', 'تم النشر. يمكن للمريض رؤيته الآن.'))
              }
            >
              {r.status === 'published' ? <RefreshCw size={15} aria-hidden /> : <Send size={15} aria-hidden />} {r.status === 'published' ? tr('Update published', 'تحديث المنشور') : tr('Publish', 'نشر')}
            </button>
          </div>
        </section>

        <section>
          <h2>
            <Eye size={17} aria-hidden /> {tr('Preview — exactly what the patient sees', 'معاينة — ما يراه المريض بالضبط')}
          </h2>
          {dirty && <p className="hair-warn hair-small">{tr('Save to refresh the preview.', 'احفظ لتحديث المعاينة.')}</p>}
          {report.data.excluded.length > 0 && (
            <div className="hair-warn hair-small">
              <b>{tr('Left out:', 'مُستبعد:')}</b>
              <ul>
                {report.data.excluded.map((x) => (
                  <li key={`${x.kind}${x.id}`}>
                    {x.kind}: {x.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <PatientReport report={report.data.preview} />
        </section>
      </div>
    </>
  );
}
