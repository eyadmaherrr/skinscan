'use client';

import { Check, ExternalLink, Plus, Printer, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { api, fmtDate, useTr } from './client';
import { Empty, Field, InlineError } from './ui';

interface Item {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}
export interface RxRow {
  id: string;
  status: 'draft' | 'approved' | 'revoked';
  items: Item[];
  diagnosis: string | null;
  notes: string | null;
  language: 'en' | 'ar';
  share: boolean;
  rosheta_token: string | null;
  approved_at: string | null;
  created_at: string;
  doctor_name: string;
}

const EMPTY: Item = { name: '', dosage: '', frequency: '', duration: '', instructions: '' };

/**
 * Prescriptions written in the hair workflow. Approving writes the
 * prescription into Rosheta (the clinic's prescription system), where it gets
 * its link and can be sent; here it can be printed and included in the
 * patient report.
 */
export default function PrescriptionPanel({ patientId, patientName, assessmentId, rows, onChanged }: { patientId: string; patientName: string; assessmentId: string; rows: RxRow[]; onChanged: () => void }) {
  const { tr } = useTr();
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<RxRow | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div>
      <div className="hair-row between hair-noprint">
        <p className="dim hair-small">{tr('Approved prescriptions are saved to Rosheta and get a secure link.', 'تُحفظ الوصفات المعتمدة في روشتة وتحصل على رابط آمن.')}</p>
        <button type="button" className="btn btn-primary sm" onClick={() => run(() => api('/prescriptions', { body: { patientId, assessmentId, items: [], language: 'ar' } }))}>
          <Plus size={14} aria-hidden /> {tr('New prescription', 'وصفة جديدة')}
        </button>
      </div>
      <InlineError error={error} />
      {rows.length === 0 && <Empty>{tr('No prescriptions for this assessment.', 'لا توجد وصفات لهذا التقييم.')}</Empty>}
      {rows.map((rx) => (rx.status === 'draft' ? <Draft key={rx.id} rx={rx} run={run} /> : <Approved key={rx.id} rx={rx} run={run} onPrint={() => setPrinting(rx)} />))}
      {printing && <PrintView rx={printing} patientName={patientName} onClose={() => setPrinting(null)} />}
    </div>
  );
}

function Draft({ rx, run }: { rx: RxRow; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { tr } = useTr();
  const [items, setItems] = useState<Item[]>(rx.items.length ? rx.items : [{ ...EMPTY }]);
  const [diagnosis, setDiagnosis] = useState(rx.diagnosis ?? '');
  const [notes, setNotes] = useState(rx.notes ?? '');
  const [language, setLanguage] = useState(rx.language);
  const [saved, setSaved] = useState(true);
  const set = (i: number, k: keyof Item, v: string) => {
    setItems((cur) => cur.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
    setSaved(false);
  };
  const save = () => run(async () => { await api(`/prescriptions/${rx.id}`, { method: 'PATCH', body: { items, diagnosis: diagnosis || null, notes: notes || null, language } }); setSaved(true); });
  return (
    <section className="hair-card flat" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="hair-row between">
        <h3>
          {tr('Draft prescription', 'مسودة وصفة')} · {fmtDate(rx.created_at, language)}
        </h3>
        <select value={language} onChange={(e) => { setLanguage(e.target.value as 'en' | 'ar'); setSaved(false); }} aria-label={tr('Prescription language', 'لغة الوصفة')}>
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>
      </div>
      <Field label={language === 'ar' ? 'التشخيص' : 'Diagnosis'}>
        <input maxLength={200} value={diagnosis} onChange={(e) => { setDiagnosis(e.target.value); setSaved(false); }} />
      </Field>
      <div className="hair-scroll">
        <table className="hair-table">
          <thead>
            <tr>
              <th>{language === 'ar' ? 'الدواء' : 'Medicine'}</th>
              <th>{language === 'ar' ? 'الجرعة' : 'Dosage'}</th>
              <th>{language === 'ar' ? 'التكرار' : 'Frequency'}</th>
              <th>{language === 'ar' ? 'المدة' : 'Duration'}</th>
              <th>{language === 'ar' ? 'تعليمات' : 'Instructions'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td><input maxLength={120} value={it.name} onChange={(e) => set(i, 'name', e.target.value)} aria-label="name" /></td>
                <td><input maxLength={60} value={it.dosage} onChange={(e) => set(i, 'dosage', e.target.value)} aria-label="dosage" style={{ width: 100 }} /></td>
                <td><input maxLength={60} value={it.frequency} onChange={(e) => set(i, 'frequency', e.target.value)} aria-label="frequency" style={{ width: 120 }} /></td>
                <td><input maxLength={60} value={it.duration} onChange={(e) => set(i, 'duration', e.target.value)} aria-label="duration" style={{ width: 100 }} /></td>
                <td><input maxLength={120} value={it.instructions} onChange={(e) => set(i, 'instructions', e.target.value)} aria-label="instructions" /></td>
                <td>
                  <button type="button" className="btn btn-ghost sm" onClick={() => { setItems((cur) => cur.filter((_, j) => j !== i)); setSaved(false); }} aria-label={tr('Remove line', 'حذف السطر')}>
                    <X size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length < 10 && (
        <button type="button" className="btn btn-ghost sm" onClick={() => setItems((cur) => [...cur, { ...EMPTY }])}>
          <Plus size={14} aria-hidden /> {language === 'ar' ? 'سطر' : 'Line'}
        </button>
      )}
      <Field label={language === 'ar' ? 'ملاحظات' : 'Notes'}>
        <textarea maxLength={400} value={notes} onChange={(e) => { setNotes(e.target.value); setSaved(false); }} />
      </Field>
      <div className="hair-row end">
        <button type="button" className="btn btn-danger sm" onClick={() => window.confirm(tr('Delete this draft?', 'حذف هذه المسودة؟')) && run(() => api(`/prescriptions/${rx.id}`, { method: 'DELETE' }))}>
          <Trash2 size={14} aria-hidden />
        </button>
        <button type="button" className="btn btn-ghost sm" disabled={saved} onClick={save}>
          {tr('Save draft', 'حفظ المسودة')}
        </button>
        <button
          type="button"
          className="btn btn-primary sm"
          onClick={async () => {
            if (!window.confirm(tr('Approve and save to Rosheta? It cannot be edited afterwards (only revoked).', 'اعتماد وحفظ في روشتة؟ لا يمكن تعديلها بعد ذلك (يمكن إلغاؤها فقط).'))) return;
            await run(async () => {
              if (!saved) await api(`/prescriptions/${rx.id}`, { method: 'PATCH', body: { items, diagnosis: diagnosis || null, notes: notes || null, language } });
              await api(`/prescriptions/${rx.id}/approve`, { body: {} });
            });
          }}
        >
          <Check size={14} aria-hidden /> {tr('Approve', 'اعتماد')}
        </button>
      </div>
    </section>
  );
}

function Approved({ rx, run, onPrint }: { rx: RxRow; run: (fn: () => Promise<unknown>) => Promise<void>; onPrint: () => void }) {
  const { tr, locale } = useTr();
  const url = rx.rosheta_token ? `https://rosheta.drmahermahmoud.com/p/${rx.rosheta_token}` : null;
  return (
    <section className="hair-card flat">
      <div className="hair-row between">
        <h3>
          {rx.status === 'approved' ? tr('Approved', 'معتمدة') : tr('Revoked', 'ملغاة')} · {fmtDate(rx.approved_at, locale)} · {rx.doctor_name}
        </h3>
        <span className={`hair-badge ${rx.status === 'approved' ? 'ok' : 'bad'}`}>{rx.status}</span>
      </div>
      {rx.diagnosis && <p className="hair-small">{rx.diagnosis}</p>}
      <ol dir={rx.language === 'ar' ? 'rtl' : 'ltr'}>
        {rx.items.map((it, i) => (
          <li key={i}>
            <b>{it.name}</b> {[it.dosage, it.frequency, it.duration, it.instructions].filter(Boolean).join(' · ')}
          </li>
        ))}
      </ol>
      {rx.notes && <p className="hair-small">{rx.notes}</p>}
      <div className="hair-row">
        {url && rx.status === 'approved' && (
          <a className="btn btn-ghost sm" href={url} target="_blank" rel="noreferrer">
            <ExternalLink size={14} aria-hidden /> Rosheta
          </a>
        )}
        <button type="button" className="btn btn-ghost sm" onClick={onPrint}>
          <Printer size={14} aria-hidden /> {tr('Print', 'طباعة')}
        </button>
        {rx.status === 'approved' && (
          <>
            <label className="hair-row hair-small">
              <input type="checkbox" checked={rx.share} onChange={(e) => run(() => api(`/prescriptions/${rx.id}`, { method: 'PATCH', body: { share: e.target.checked } }))} />
              {tr('Include in patient report', 'تضمين في تقرير المريض')}
            </label>
            <button type="button" className="btn btn-danger sm" onClick={() => window.confirm(tr('Revoke this prescription? Its Rosheta link stops working.', 'إلغاء هذه الوصفة؟ سيتوقف رابط روشتة.')) && run(() => api(`/prescriptions/${rx.id}/revoke`, { body: {} }))}>
              {tr('Revoke', 'إلغاء')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function PrintView({ rx, patientName, onClose }: { rx: RxRow; patientName: string; onClose: () => void }) {
  const ar = rx.language === 'ar';
  const t = (en: string, a: string) => (ar ? a : en);
  return (
    <div className="hair-dialog" role="dialog" aria-modal="true">
      <div dir={ar ? 'rtl' : 'ltr'}>
        <div className="hair-row end hair-noprint">
          <button type="button" className="btn btn-primary sm" onClick={() => window.print()}>
            <Printer size={14} aria-hidden /> {t('Print', 'طباعة')}
          </button>
          <button type="button" className="btn btn-ghost sm" onClick={onClose}>
            <X size={14} aria-hidden />
          </button>
        </div>
        <h2>{t('Dr. Maher Mahmoud Clinics — Prescription', 'عيادات د. ماهر محمود — وصفة طبية')}</h2>
        <p>
          {t('Patient', 'المريض')}: <b>{patientName}</b> · {t('Date', 'التاريخ')}: {fmtDate(rx.approved_at, rx.language)} · {t('Doctor', 'الطبيب')}: {rx.doctor_name}
        </p>
        {rx.diagnosis && (
          <p>
            {t('Diagnosis', 'التشخيص')}: {rx.diagnosis}
          </p>
        )}
        <h3>℞</h3>
        <ol>
          {rx.items.map((it, i) => (
            <li key={i} style={{ marginBottom: 8 }}>
              <b>{it.name}</b>
              <div>{[it.dosage, it.frequency, it.duration].filter(Boolean).join(' · ')}</div>
              {it.instructions && <div>{it.instructions}</div>}
            </li>
          ))}
        </ol>
        {rx.notes && <p>{rx.notes}</p>}
        {rx.rosheta_token && <p className="hair-mono">rosheta.drmahermahmoud.com/p/{rx.rosheta_token}</p>}
      </div>
    </div>
  );
}
