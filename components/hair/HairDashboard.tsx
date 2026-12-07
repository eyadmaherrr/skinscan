'use client';

import { CalendarClock, Camera, ClipboardCheck, FileText, Images, Search, UserPlus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { regionName } from '@/lib/hair/regions';
import { STATUSES, STATUS_LABELS } from '@/lib/hair/status';
import { fmtDate, mediaUrl, useApi, useTr } from './client';
import { Empty, ErrorState, Loading, StaffGate, StatusBadge } from './ui';

interface Row {
  id: string;
  patient_id: string;
  patient_name: string;
  date: string;
  treatment_month?: number | null;
  status?: string;
  treatment_status?: string;
  follow_up_date?: string | null;
  doctor_name?: string;
  images?: number;
}
interface Dash {
  today: string;
  counts: { patients: number; assessments: number; awaitingReview: number; followUpsDue: number };
  assessments: Row[];
  awaiting: Row[];
  followUps: Row[];
  images: { id: string; patient_id: string; assessment_id: string; region: string; custom_region: string | null; created_at: string; patient_name: string }[];
  reports: { id: string; patient_id: string; title: string; published_at: string; patient_name: string }[];
}

export default function HairDashboard() {
  return <StaffGate>{() => <Dashboard />}</StaffGate>;
}

function Dashboard() {
  const { tr, pick, locale, href } = useTr();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [treatment, setTreatment] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState('');
  const path = useMemo(() => `/dashboard${applied}`, [applied]);
  const { data, error, loading, reload } = useApi<Dash>(path);

  const apply = (e?: React.FormEvent) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (status) p.set('status', status);
    if (treatment) p.set('treatment', treatment);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    const s = p.toString();
    setApplied(s ? `?${s}` : '');
  };

  return (
    <>
      <div className="hair-row between">
        <h1>{tr('Hair Analysis', 'تحليل الشعر')}</h1>
        <div className="hair-row">
          <a className="btn btn-ghost" href={href('/hair/patients/new')}>
            <UserPlus size={16} aria-hidden /> {tr('New patient', 'مريض جديد')}
          </a>
          <a className="btn btn-primary" href={href('/hair/new-report')}>
            <Camera size={16} aria-hidden /> {tr('New report', 'تقرير جديد')}
          </a>
        </div>
      </div>

      {error && !data && <ErrorState message={error.message} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="hair-stats">
            <Stat icon={<Users size={18} />} value={data.counts.patients} label={tr('Patients', 'المرضى')} />
            <Stat icon={<ClipboardCheck size={18} />} value={data.counts.assessments} label={tr('Assessments', 'التقييمات')} />
            <Stat icon={<FileText size={18} />} value={data.counts.awaitingReview} label={tr('Awaiting review', 'بانتظار المراجعة')} />
            <Stat icon={<CalendarClock size={18} />} value={data.counts.followUpsDue} label={tr('Follow-ups due (7 days)', 'متابعات مستحقة (٧ أيام)')} />
          </div>

          <div className="hair-grid side">
            <section className="hair-card glass">
              <form className="hair-row" onSubmit={apply} role="search">
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tr('Name, phone or record ID', 'الاسم أو الهاتف أو رقم الملف')}
                  aria-label={tr('Search patients', 'البحث عن مريض')}
                  style={{ flex: '1 1 220px' }}
                />
                <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr('Status', 'الحالة')}>
                  <option value="">{tr('Any status', 'كل الحالات')}</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {pick(STATUS_LABELS[s])}
                    </option>
                  ))}
                </select>
                <select value={treatment} onChange={(e) => setTreatment(e.target.value)} aria-label={tr('Treatment', 'العلاج')}>
                  <option value="">{tr('Any treatment status', 'كل حالات العلاج')}</option>
                  <option value="active">{tr('Active', 'نشط')}</option>
                  <option value="paused">{tr('Paused', 'متوقف مؤقتاً')}</option>
                  <option value="completed">{tr('Completed', 'مكتمل')}</option>
                </select>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tr('From date', 'من تاريخ')} />
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tr('To date', 'إلى تاريخ')} />
                <button type="submit" className="btn btn-primary sm">
                  <Search size={15} aria-hidden /> {tr('Search', 'بحث')}
                </button>
              </form>

              <h2 style={{ marginTop: 14 }}>{tr('Assessments', 'التقييمات')}</h2>
              {loading && <Loading />}
              {!loading && data.assessments.length === 0 && (
                <Empty>{applied ? tr('No assessments match these filters.', 'لا توجد تقييمات تطابق هذا البحث.') : tr('No assessments yet. Start with a new patient.', 'لا توجد تقييمات بعد. ابدأ بمريض جديد.')}</Empty>
              )}
              {data.assessments.length > 0 && (
                <div className="hair-scroll">
                  <table className="hair-table">
                    <thead>
                      <tr>
                        <th>{tr('Patient', 'المريض')}</th>
                        <th>{tr('Date', 'التاريخ')}</th>
                        <th>{tr('Month', 'الشهر')}</th>
                        <th>{tr('Images', 'الصور')}</th>
                        <th>{tr('Status', 'الحالة')}</th>
                        <th>{tr('Follow-up', 'المتابعة')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.assessments.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <a href={href(`/hair/patients/${a.patient_id}`)}>{a.patient_name}</a>
                          </td>
                          <td>
                            <a href={href(`/hair/assessments/${a.id}`)}>{fmtDate(a.date, locale)}</a>
                          </td>
                          <td>{a.treatment_month ?? '—'}</td>
                          <td>{a.images}</td>
                          <td>
                            <StatusBadge status={a.status ?? ''} />
                          </td>
                          <td>{fmtDate(a.follow_up_date, locale) || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div>
              <section className="hair-card glass">
                <h2>{tr('Awaiting review', 'بانتظار المراجعة')}</h2>
                {data.awaiting.length === 0 ? (
                  <Empty>{tr('Nothing waiting.', 'لا شيء بالانتظار.')}</Empty>
                ) : (
                  <ul className="hair-list">
                    {data.awaiting.map((a) => (
                      <li key={a.id}>
                        <a href={href(`/hair/assessments/${a.id}`)}>{a.patient_name}</a> · {fmtDate(a.date, locale)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="hair-card glass">
                <h2>{tr('Follow-ups (next 14 days)', 'المتابعات (١٤ يوماً)')}</h2>
                {data.followUps.length === 0 ? (
                  <Empty>{tr('No follow-ups due.', 'لا توجد متابعات مستحقة.')}</Empty>
                ) : (
                  <ul className="hair-list">
                    {data.followUps.map((a) => (
                      <li key={a.id}>
                        <a href={href(`/hair/patients/${a.patient_id}`)}>{a.patient_name}</a> · {fmtDate(a.follow_up_date, locale)}
                        {a.follow_up_date && a.follow_up_date < data.today && <span className="hair-badge bad"> {tr('overdue', 'متأخرة')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="hair-card glass">
                <h2>{tr('Published reports', 'التقارير المنشورة')}</h2>
                {data.reports.length === 0 ? (
                  <Empty>{tr('None published yet.', 'لم يُنشر شيء بعد.')}</Empty>
                ) : (
                  <ul className="hair-list">
                    {data.reports.map((r) => (
                      <li key={r.id}>
                        <a href={href(`/hair/reports/${r.id}`)}>{r.title}</a> · {r.patient_name} · {fmtDate(r.published_at, locale)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          <section className="hair-card glass">
            <h2>
              <Images size={17} aria-hidden /> {tr('Recent images', 'أحدث الصور')}
            </h2>
            {data.images.length === 0 ? (
              <Empty>{tr('No images yet.', 'لا توجد صور بعد.')}</Empty>
            ) : (
              <div className="hair-tiles">
                {data.images.map((i) => (
                  <a key={i.id} className="hair-tile" href={href(`/hair/assessments/${i.assessment_id}`)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(i.id, 'thumb')} alt="" loading="lazy" />
                    <span className="meta">
                      <b>{i.patient_name}</b>
                      <span className="dim">
                        {regionName(i.region, i.custom_region, locale)} · {fmtDate(i.created_at, locale)}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="hair-stat glass">
      <span aria-hidden>{icon}</span>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}
