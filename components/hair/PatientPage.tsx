'use client';

import { Copy, GitCompare, Link2, Pencil, Plus, Trash2, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import QRCode from 'react-qr-code';
import { REGION_KEYS, regionName } from '@/lib/hair/regions';
import { api, cairoTodayClient, fmtDate, mediaUrl, useApi, useTr, type Me } from './client';
import { Empty, ErrorState, Field, InlineError, Loading, ScalpMap, StaffGate, StatusBadge } from './ui';

interface PatientData {
  patient: { id: string; name: string; phone: string | null; countryCode: string | null; birthYear: number | null; sex: string | null; notes: string | null; accountLinked: boolean; createdAt: string };
  assessments: { id: string; date: string; treatmentMonth: number | null; status: string; treatmentStatus: string; images: number; doctorName: string; followUpDate: string | null }[];
  images: { id: string; assessmentId: string; assessmentDate: string; region: string; customRegion: string | null; treatmentMonth: number | null; label: string | null; reviewStatus: string }[];
  comparisons: { id: string; region: string; before_id: string; after_id: string; title: string | null; share: boolean; before_date: string; after_date: string; custom_region: string | null }[];
  reports: { id: string; title: string; status: string; published_at: string | null; updated_at: string }[];
  prescriptions: { id: string; status: string; items: { name: string }[]; approvedAt: string | null; roshetaUrl: string | null; share: boolean; createdAt: string }[];
  trackingLinks: { id: string; created_at: string; revoked_at: string | null; last_used_at: string | null }[];
}

export default function PatientPage({ id }: { id: string }) {
  return <StaffGate wide>{(me) => <Patient id={id} me={me} />}</StaffGate>;
}

function Patient({ id, me }: { id: string; me: Me }) {
  const { tr, locale, href } = useTr();
  const { data, error, reload } = useApi<PatientData>(`/patients/${id}`);
  const [editing, setEditing] = useState(false);
  const [region, setRegion] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [newLink, setNewLink] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of data?.images ?? []) c[i.region] = (c[i.region] ?? 0) + 1;
    return c;
  }, [data]);

  if (error && !data) return <ErrorState message={error.status === 404 ? tr('This record was not found.', 'لم يتم العثور على هذا الملف.') : error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  const p = data.patient;

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shownImages = data.images.filter((i) => !region || i.region === region);
  const togglePick = (imageId: string) =>
    setPicked((cur) => (cur.includes(imageId) ? cur.filter((x) => x !== imageId) : [...cur.slice(-1), imageId]));
  const pickedImages = picked.map((pid) => data.images.find((i) => i.id === pid)).filter(Boolean) as PatientData['images'];
  const canCompare = pickedImages.length === 2 && pickedImages[0].region === pickedImages[1].region && (pickedImages[0].region !== 'custom' || (pickedImages[0].customRegion ?? '').toLowerCase() === (pickedImages[1].customRegion ?? '').toLowerCase());
  const ordered = [...pickedImages].sort((a, b) => a.assessmentDate.localeCompare(b.assessmentDate));

  return (
    <>
      <div className="hair-row between">
        <div>
          <h1>{p.name}</h1>
          <p className="dim hair-small">
            {[p.phone ? `+${p.phone}` : tr('No phone', 'لا يوجد هاتف'), p.birthYear ? `${tr('born', 'مواليد')} ${p.birthYear}` : null, p.sex ? (p.sex === 'male' ? tr('male', 'ذكر') : tr('female', 'أنثى')) : null]
              .filter(Boolean)
              .join(' · ')}{' '}
            · <span className="hair-mono">{p.id}</span>
          </p>
        </div>
        <div className="hair-row">
          {p.accountLinked ? (
            <span className="hair-badge ok">
              <UserCheck size={13} aria-hidden /> {tr('Clinic account linked', 'حساب العيادة مربوط')}
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-ghost sm"
              disabled={busy || !p.phone}
              title={tr('Only after confirming identity with the patient in person', 'فقط بعد التأكد من هوية المريض شخصياً')}
              onClick={() => {
                if (window.confirm(tr('Link the clinic account that has verified this phone? Confirm the patient’s identity in person first.', 'ربط حساب العيادة الذي وثّق هذا الرقم؟ تأكد من هوية المريض شخصياً أولاً.')))
                  void run(() => api(`/patients/${p.id}/attach-account`, { body: {} }));
              }}
            >
              <UserCheck size={15} aria-hidden /> {tr('Link clinic account', 'ربط حساب العيادة')}
            </button>
          )}
          <button type="button" className="btn btn-ghost sm" onClick={() => setEditing(true)}>
            <Pencil size={15} aria-hidden /> {tr('Edit', 'تعديل')}
          </button>
        </div>
      </div>
      {p.notes && <p className="hair-card flat hair-small">{p.notes}</p>}
      <InlineError error={actionError} />

      <div className="hair-grid side">
        <div>
          <section className="hair-card glass">
            <div className="hair-row between">
              <h2>{tr('Assessments (history is kept, never overwritten)', 'التقييمات (السجل محفوظ ولا يُستبدل)')}</h2>
            </div>
            <NewAssessment patientId={p.id} lastMonth={data.assessments[0]?.treatmentMonth ?? null} />
            {data.assessments.length === 0 ? (
              <Empty>{tr('No assessments yet. Start the first (baseline) one above.', 'لا توجد تقييمات. ابدأ التقييم الأول (الأساسي) أعلاه.')}</Empty>
            ) : (
              <table className="hair-table">
                <thead>
                  <tr>
                    <th>{tr('Date', 'التاريخ')}</th>
                    <th>{tr('Month', 'الشهر')}</th>
                    <th>{tr('Images', 'الصور')}</th>
                    <th>{tr('Status', 'الحالة')}</th>
                    <th>{tr('Doctor', 'الطبيب')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assessments.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <a href={href(`/hair/assessments/${a.id}`)}>{fmtDate(a.date, locale)}</a>
                      </td>
                      <td>{a.treatmentMonth ?? '—'}</td>
                      <td>{a.images}</td>
                      <td>
                        <StatusBadge status={a.status} />
                      </td>
                      <td>{a.doctorName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="hair-card glass">
            <div className="hair-row between">
              <h2>{tr('Images by region', 'الصور حسب المنطقة')}</h2>
              <div className="hair-row">
                <span className="dim hair-small">{tr('Pick two of the same region to compare', 'اختر صورتين من نفس المنطقة للمقارنة')}</span>
                <a
                  className={`btn btn-primary sm${canCompare ? '' : ' disabled'}`}
                  aria-disabled={!canCompare}
                  href={canCompare ? href(`/hair/compare?patient=${p.id}&before=${ordered[0].id}&after=${ordered[1].id}`) : undefined}
                  onClick={(e) => !canCompare && e.preventDefault()}
                >
                  <GitCompare size={15} aria-hidden /> {tr('Compare', 'مقارنة')}
                </a>
              </div>
            </div>
            <div className="hair-row" style={{ alignItems: 'flex-start' }}>
              <ScalpMap value={region} onChange={(r) => setRegion(region === r ? null : r)} counts={counts} size={170} />
              <div style={{ flex: 1, minWidth: 240 }}>
                <div className="hair-toggles">
                  <button type="button" className="hair-chip" aria-pressed={!region} onClick={() => setRegion(null)}>
                    {tr('All regions', 'كل المناطق')}
                  </button>
                  {[...REGION_KEYS, 'custom'].filter((k) => counts[k]).map((k) => (
                    <button key={k} type="button" className="hair-chip" aria-pressed={region === k} onClick={() => setRegion(k)}>
                      {regionName(k, null, locale)} ({counts[k]})
                    </button>
                  ))}
                </div>
                {shownImages.length === 0 ? (
                  <Empty>{tr('No images yet.', 'لا توجد صور بعد.')}</Empty>
                ) : (
                  <div className="hair-tiles">
                    {shownImages.map((i) => (
                      <button key={i.id} type="button" className={`hair-tile${picked.includes(i.id) ? ' on' : ''}`} onClick={() => togglePick(i.id)} aria-pressed={picked.includes(i.id)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={mediaUrl(i.id, 'thumb')} alt="" loading="lazy" />
                        <span className="meta">
                          <b>{regionName(i.region, i.customRegion, locale)}</b>
                          <span className="dim">
                            {fmtDate(i.assessmentDate, locale)}
                            {i.treatmentMonth !== null ? ` · ${tr('month', 'شهر')} ${i.treatmentMonth}` : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="hair-card glass">
            <h2>{tr('Saved comparisons', 'المقارنات المحفوظة')}</h2>
            {data.comparisons.length === 0 ? (
              <Empty>{tr('No comparisons saved.', 'لا توجد مقارنات محفوظة.')}</Empty>
            ) : (
              <ul className="hair-list">
                {data.comparisons.map((c) => (
                  <li key={c.id} className="hair-row between">
                    <a href={href(`/hair/compare?patient=${p.id}&id=${c.id}`)}>
                      {c.title || regionName(c.region, c.custom_region, locale)} · {fmtDate(c.before_date, locale)} → {fmtDate(c.after_date, locale)}
                    </a>
                    <label className="hair-row hair-small">
                      <input type="checkbox" checked={c.share} onChange={(e) => run(() => api(`/comparisons/${c.id}`, { method: 'PATCH', body: { share: e.target.checked } }))} />
                      {tr('Include in patient report', 'تضمين في تقرير المريض')}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div>
          <section className="hair-card glass">
            <div className="hair-row between">
              <h2>{tr('Patient reports', 'تقارير المريض')}</h2>
              <button type="button" className="btn btn-primary sm" disabled={busy} onClick={() => run(async () => {
                const { id: reportId } = await api<{ id: string }>('/reports', { body: { patientId: p.id, assessmentId: data.assessments[0]?.id ?? null, title: tr('Hair progress report', 'تقرير متابعة الشعر') } });
                window.location.href = href(`/hair/reports/${reportId}`);
              })}>
                <Plus size={15} aria-hidden /> {tr('New report', 'تقرير جديد')}
              </button>
            </div>
            {data.reports.length === 0 ? (
              <Empty>{tr('Nothing is shared with the patient until you publish a report.', 'لا يُشارك أي شيء مع المريض حتى تنشر تقريراً.')}</Empty>
            ) : (
              <ul className="hair-list">
                {data.reports.map((r) => (
                  <li key={r.id}>
                    <a href={href(`/hair/reports/${r.id}`)}>{r.title}</a>{' '}
                    <span className={`hair-badge ${r.status === 'published' ? 'ok' : ''}`}>
                      {r.status === 'published' ? tr('Published', 'منشور') : r.status === 'unpublished' ? tr('Unpublished', 'غير منشور') : tr('Draft', 'مسودة')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hair-card glass">
            <h2>
              <Link2 size={16} aria-hidden /> {tr('Private tracking link', 'رابط المتابعة الخاص')}
            </h2>
            <p className="dim hair-small">
              {tr(
                'For patients without an account. Anyone with the link can open it, so give it only to the patient. It shows published reports only; withdraw it to stop it working.',
                'للمرضى بدون حساب. يفتحه أي شخص لديه الرابط، فأعطه للمريض فقط. يعرض التقارير المنشورة فقط؛ ألغِه ليتوقف عن العمل.',
              )}
            </p>
            {newLink && (
              <div className="hair-card flat">
                <p className="hair-warn hair-small">{tr('Copy or show it now: for security it is not shown again.', 'انسخه أو اعرضه الآن: لأسباب أمنية لن يظهر مرة أخرى.')}</p>
                <div className="hair-qr">
                  <QRCode value={newLink} size={150} />
                </div>
                <p className="hair-mono">{newLink}</p>
                <button type="button" className="btn btn-ghost sm" onClick={() => navigator.clipboard?.writeText(newLink)}>
                  <Copy size={14} aria-hidden /> {tr('Copy link', 'نسخ الرابط')}
                </button>
              </div>
            )}
            <button
              type="button"
              className="btn btn-ghost sm"
              disabled={busy || !p.phone}
              onClick={() => run(async () => setNewLink((await api<{ url: string }>(`/patients/${p.id}/tracking`, { body: {} })).url))}
            >
              <Plus size={14} aria-hidden /> {tr('Create link', 'إنشاء رابط')}
            </button>
            {!p.phone && <p className="dim hair-small">{tr('Add a phone number first.', 'أضف رقم هاتف أولاً.')}</p>}
            {data.trackingLinks.length > 0 && (
              <ul className="hair-list hair-small">
                {data.trackingLinks.map((l) => (
                  <li key={l.id} className="hair-row between">
                    <span>
                      {fmtDate(l.created_at, locale)} ·{' '}
                      {l.revoked_at ? tr('revoked', 'ملغى') : l.last_used_at ? `${tr('last opened', 'آخر فتح')} ${fmtDate(l.last_used_at, locale)}` : tr('not opened yet', 'لم يُفتح بعد')}
                    </span>
                    {!l.revoked_at && (
                      <button type="button" className="btn btn-danger sm" disabled={busy} onClick={() => window.confirm(tr('Revoke this link? It stops working at once.', 'إلغاء هذا الرابط؟ سيتوقف فوراً.')) && run(() => api(`/tracking/${l.id}`, { method: 'DELETE' }))}>
                        <Trash2 size={14} aria-hidden /> {tr('Revoke', 'إلغاء')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hair-card glass">
            <h2>{tr('Prescriptions', 'الوصفات')}</h2>
            {data.prescriptions.length === 0 ? (
              <Empty>{tr('Write prescriptions from an assessment.', 'اكتب الوصفات من داخل التقييم.')}</Empty>
            ) : (
              <ul className="hair-list hair-small">
                {data.prescriptions.map((rx) => (
                  <li key={rx.id}>
                    {fmtDate(rx.approvedAt ?? rx.createdAt, locale)} · {rx.items.map((i) => i.name).join(', ') || '—'}{' '}
                    <span className={`hair-badge ${rx.status === 'approved' ? 'ok' : rx.status === 'revoked' ? 'bad' : ''}`}>{rx.status === 'approved' ? tr('Approved', 'معتمدة') : rx.status === 'revoked' ? tr('Revoked', 'ملغاة') : tr('Draft', 'مسودة')}</span>
                    {rx.roshetaUrl && (
                      <>
                        {' '}
                        <a href={rx.roshetaUrl} target="_blank" rel="noreferrer">
                          Rosheta
                        </a>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {me.role === 'admin' && <MergeBox patientId={p.id} />}
        </div>
      </div>

      {editing && <EditPatient patient={p} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}

function NewAssessment({ patientId, lastMonth }: { patientId: string; lastMonth: number | null }) {
  const { tr, href } = useTr();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(cairoTodayClient());
  const [month, setMonth] = useState(lastMonth === null ? '0' : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn btn-primary sm" onClick={() => setOpen(true)} style={{ marginBottom: 10 }}>
        <Plus size={15} aria-hidden /> {tr('New assessment', 'تقييم جديد')}
      </button>
    );
  return (
    <form
      className="hair-card flat"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const { id } = await api<{ id: string }>('/assessments', { body: { patientId, date, treatmentMonth: month === '' ? null : Number(month) } });
          window.location.href = href(`/hair/assessments/${id}`);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="hair-row">
        <Field label={tr('Visit date', 'تاريخ الزيارة')}>
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={tr('Treatment month', 'شهر العلاج')} hint={tr('0 = baseline', '٠ = الأساس')}>
          <input inputMode="numeric" maxLength={3} value={month} onChange={(e) => setMonth(e.target.value.replace(/\D/g, ''))} style={{ width: 90 }} />
        </Field>
      </div>
      <InlineError error={error} />
      <div className="hair-row">
        <button type="submit" className="btn btn-primary sm" disabled={busy}>
          {tr('Start assessment', 'بدء التقييم')}
        </button>
        <button type="button" className="btn btn-ghost sm" onClick={() => setOpen(false)}>
          {tr('Cancel', 'إلغاء')}
        </button>
      </div>
    </form>
  );
}

function EditPatient({ patient, onClose, onSaved }: { patient: PatientData['patient']; onClose: () => void; onSaved: () => void }) {
  const { tr } = useTr();
  const [name, setName] = useState(patient.name);
  const [phone, setPhone] = useState(patient.phone ? `+${patient.phone}` : '');
  const [birthYear, setBirthYear] = useState(patient.birthYear ? String(patient.birthYear) : '');
  const [sex, setSex] = useState(patient.sex ?? '');
  const [notes, setNotes] = useState(patient.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="hair-dialog" role="dialog" aria-modal="true" aria-label={tr('Edit patient', 'تعديل المريض')}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const body: Record<string, unknown> = { name, birthYear: birthYear || null, sex: sex || null, notes: notes || null };
            const current = patient.phone ? `+${patient.phone}` : '';
            if (phone !== current) Object.assign(body, { phone: phone || null, countryCode: patient.countryCode ?? 'EG' });
            await api(`/patients/${patient.id}`, { method: 'PATCH', body });
            onSaved();
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2>{tr('Edit patient', 'تعديل بيانات المريض')}</h2>
        <Field label={tr('Full name', 'الاسم الكامل')}>
          <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={tr('Phone (international)', 'الهاتف (دولي)')} hint={patient.accountLinked ? tr('The linked account keeps its own phone.', 'الحساب المربوط يحتفظ برقمه.') : undefined}>
          <input dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <div className="hair-grid two">
          <Field label={tr('Birth year', 'سنة الميلاد')}>
            <input inputMode="numeric" maxLength={4} value={birthYear} onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label={tr('Sex', 'الجنس')}>
            <select value={sex} onChange={(e) => setSex(e.target.value)}>
              <option value="">—</option>
              <option value="male">{tr('Male', 'ذكر')}</option>
              <option value="female">{tr('Female', 'أنثى')}</option>
            </select>
          </Field>
        </div>
        <Field label={tr('Private notes', 'ملاحظات خاصة')}>
          <textarea maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <InlineError error={error} />
        <div className="hair-row end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {tr('Cancel', 'إلغاء')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {tr('Save', 'حفظ')}
          </button>
        </div>
      </form>
    </div>
  );
}

function MergeBox({ patientId }: { patientId: string }) {
  const { tr, href } = useTr();
  const [into, setInto] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="hair-card flat">
      <h3>{tr('Admin: merge duplicate record', 'المشرف: دمج ملف مكرر')}</h3>
      <p className="dim hair-small">
        {tr('Moves this record’s whole history into another record of the SAME person. Check identity first; this is audited.', 'ينقل كل سجل هذا الملف إلى ملف آخر لنفس الشخص. تحقق من الهوية أولاً؛ تُسجل هذه العملية.')}
      </p>
      <div className="hair-row">
        <input value={into} onChange={(e) => setInto(e.target.value.trim())} placeholder={tr('Target record ID', 'رقم الملف الهدف')} className="hair-mono" style={{ flex: 1 }} />
        <button
          type="button"
          className="btn btn-danger sm"
          disabled={!into}
          onClick={async () => {
            if (!window.confirm(tr('Merge this record into the target? This cannot be undone from the app.', 'دمج هذا الملف في الملف الهدف؟ لا يمكن التراجع من التطبيق.'))) return;
            setError(null);
            try {
              await api(`/patients/${patientId}/merge`, { body: { intoId: into } });
              window.location.href = href(`/hair/patients/${into}`);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {tr('Merge', 'دمج')}
        </button>
      </div>
      <InlineError error={error} />
    </section>
  );
}
