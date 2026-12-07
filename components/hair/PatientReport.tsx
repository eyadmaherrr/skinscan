'use client';

import { useState } from 'react';
import { fmtDate, mediaUrl, useTr } from './client';
import ImageViewer, { FIT, type View } from './ImageViewer';

type Bi = { en: string; ar: string };
export interface Snapshot {
  id?: string;
  title: string;
  publishedAt: string | null;
  doctorName: string;
  assessments: { id: string; date: string; treatmentMonth: number | null }[];
  summary: string | null;
  recommendations: string | null;
  followUp: { date: string | null; notes: string | null };
  snapshots: { imageId: string; region: string; regionName: Bi; capturedAt: string; assessmentDate: string; treatmentMonth: number | null; label: string | null; note: string | null }[];
  comparisons: { region: string; regionName: Bi; title: string | null; note: string | null; before: { imageId: string; date: string; treatmentMonth: number | null }; after: { imageId: string; date: string; treatmentMonth: number | null } }[];
  findings: { name: Bi; value: Bi; regionName: Bi | null; note: string | null }[];
  prescriptions: { date: string; doctorName: string; diagnosis: string | null; items: { name: string; dosage: string; frequency: string; duration: string; instructions: string }[]; notes: string | null; roshetaUrl: string | null }[];
}

/**
 * What the patient sees (the published copy). Used by the patient dashboard,
 * the tracking link page and the doctor's preview, so the preview is exact.
 */
export default function PatientReport({ report }: { report: Snapshot }) {
  const { tr, pick, locale } = useTr();
  const [open, setOpen] = useState<string | null>(null);
  const month = (m: number | null) => (m === null ? '' : ` · ${tr('month', 'الشهر')} ${m}`);
  return (
    <article className="hair-report hair-card glass">
      <header>
        <h2 dir="auto">{report.title}</h2>
        <p className="dim hair-small">
          {report.doctorName}
          {report.publishedAt ? ` · ${tr('shared', 'نُشر')} ${fmtDate(report.publishedAt, locale)}` : ''}
        </p>
        {report.assessments.length > 0 && (
          <p className="dim hair-small">
            {tr('Visits', 'الزيارات')}: {report.assessments.map((a) => fmtDate(a.date, locale) + month(a.treatmentMonth)).join(' → ')}
          </p>
        )}
      </header>

      {report.summary && (
        <section>
          <h3>{tr('Doctor’s summary', 'ملخص الطبيب')}</h3>
          <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{report.summary}</p>
        </section>
      )}

      {report.comparisons.length > 0 && (
        <section>
          <h3>{tr('Progress', 'التقدم')}</h3>
          <div className="hair-grid two">
            {report.comparisons.map((c, i) => (
              <figure key={i} className="snap" style={{ margin: 0 }}>
                <div className="pair">
                  <ZoomThumb id={c.before.imageId} open={open} setOpen={setOpen} label={`${tr('Before', 'قبل')} · ${fmtDate(c.before.date, locale)}`} />
                  <ZoomThumb id={c.after.imageId} open={open} setOpen={setOpen} label={`${tr('After', 'بعد')} · ${fmtDate(c.after.date, locale)}`} />
                </div>
                <figcaption>
                  <b dir="auto">{c.title || pick(c.regionName)}</b>
                  <div className="dim">
                    {fmtDate(c.before.date, locale)}
                    {month(c.before.treatmentMonth)} → {fmtDate(c.after.date, locale)}
                    {month(c.after.treatmentMonth)}
                  </div>
                  {c.note && <p dir="auto">{c.note}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {report.snapshots.length > 0 && (
        <section>
          <h3>{tr('Scalp images', 'صور فروة الرأس')}</h3>
          <div className="hair-grid three">
            {report.snapshots.map((s) => (
              <figure key={s.imageId} className="snap" style={{ margin: 0 }}>
                <ZoomThumb id={s.imageId} open={open} setOpen={setOpen} label={pick(s.regionName)} />
                <figcaption>
                  <b dir="auto">{s.label || pick(s.regionName)}</b>
                  <div className="dim">
                    {fmtDate(s.assessmentDate, locale)}
                    {month(s.treatmentMonth)}
                  </div>
                  {s.note && <p dir="auto">{s.note}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {report.findings.length > 0 && (
        <section>
          <h3>{tr('Findings reviewed by your doctor', 'نتائج راجعها طبيبك')}</h3>
          <ul className="hair-list">
            {report.findings.map((f, i) => (
              <li key={i}>
                <b>{pick(f.name)}</b>
                {f.regionName ? <span className="dim"> · {pick(f.regionName)}</span> : null}: {pick(f.value)}
                {f.note && (
                  <div className="hair-small" dir="auto">
                    {f.note}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.prescriptions.length > 0 && (
        <section className="rx">
          <h3>{tr('Prescriptions', 'الوصفات')}</h3>
          {report.prescriptions.map((p, i) => (
            <div key={i} className="hair-card flat">
              <p className="dim hair-small">
                {fmtDate(p.date, locale)} · {p.doctorName}
                {p.diagnosis ? ` · ${p.diagnosis}` : ''}
              </p>
              <ol>
                {p.items.map((it, j) => (
                  <li key={j} dir="auto">
                    <b>{it.name}</b> {[it.dosage, it.frequency, it.duration, it.instructions].filter(Boolean).join(' · ')}
                  </li>
                ))}
              </ol>
              {p.notes && (
                <p className="hair-small" dir="auto">
                  {p.notes}
                </p>
              )}
              {p.roshetaUrl && (
                <a href={p.roshetaUrl} target="_blank" rel="noreferrer">
                  {tr('Open the prescription', 'افتح الوصفة')}
                </a>
              )}
            </div>
          ))}
        </section>
      )}

      {(report.recommendations || report.followUp.date || report.followUp.notes) && (
        <section>
          <h3>{tr('Next steps', 'الخطوات التالية')}</h3>
          {report.recommendations && (
            <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
              {report.recommendations}
            </p>
          )}
          {report.followUp.date && (
            <p>
              <b>{tr('Next visit', 'الزيارة القادمة')}:</b> {fmtDate(report.followUp.date, locale)}
            </p>
          )}
          {report.followUp.notes && (
            <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
              {report.followUp.notes}
            </p>
          )}
        </section>
      )}

      <p className="hair-disclaimer">
        {tr(
          'This report was prepared and approved by your doctor. Image measurements are estimates that depend on how the photo was taken. Contact the clinic with any questions; do not change treatment without your doctor.',
          'أعدّ هذا التقرير طبيبك واعتمده. قياسات الصور تقديرية وتعتمد على طريقة التصوير. تواصل مع العيادة لأي سؤال؛ لا تغيّر العلاج دون طبيبك.',
        )}
      </p>
    </article>
  );
}

function ZoomThumb({ id, open, setOpen, label }: { id: string; open: string | null; setOpen: (v: string | null) => void; label: string }) {
  const { tr } = useTr();
  const [view, setView] = useState<View>(FIT);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(id)} style={{ padding: 0, border: 0, background: 'none', cursor: 'zoom-in', display: 'block', width: '100%' }} aria-label={`${tr('Enlarge', 'تكبير')}: ${label}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mediaUrl(id, 'thumb')} alt={label} loading="lazy" />
      </button>
      {open === id && (
        <div className="hair-dialog" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div style={{ width: 'min(1100px, 100%)' }}>
            <div className="hair-row between">
              <b>{label}</b>
              <button type="button" className="btn btn-ghost sm" onClick={() => setOpen(null)}>
                {tr('Close', 'إغلاق')}
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!size && <img src={mediaUrl(id, 'processed')} alt="" style={{ display: 'none' }} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
            {size && <ImageViewer imageId={id} width={size.w} height={size.h} view={view} onView={setView} tall />}
          </div>
        </div>
      )}
    </>
  );
}
