'use client';

import { useState } from 'react';
import { api, useApi, useTr } from './client';
import { Empty, ErrorState, Field, InlineError, Loading, StaffGate } from './ui';

interface Staff {
  email: string;
  role: 'doctor' | 'admin';
  active: boolean;
  fixed: boolean;
  changedBy: string | null;
}
interface AuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  entity: string;
  entity_id: string | null;
  patient_id: string | null;
  details: Record<string, unknown>;
}

export default function AdminPage() {
  return <StaffGate admin wide>{(me) => <Admin self={me.email ?? ''} />}</StaffGate>;
}

function Admin({ self }: { self: string }) {
  const { tr, href } = useTr();
  const staff = useApi<{ staff: Staff[] }>('/staff');
  const dups = useApi<{ groups: { phoneHint: string; records: { id: string; name: string }[] }[] }>('/admin/duplicates');
  const [auditFilter, setAuditFilter] = useState('');
  const audit = useApi<{ entries: AuditRow[] }>(`/audit${auditFilter ? `?${auditFilter}` : ''}`);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'doctor' | 'admin'>('doctor');
  const [error, setError] = useState<string | null>(null);
  const [patientFilter, setPatientFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');

  const set = async (body: { email: string; role: string; active: boolean }) => {
    setError(null);
    try {
      await api('/staff', { body });
      await staff.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <h1>{tr('Access and audit', 'الصلاحيات والسجل')}</h1>
      <div className="hair-grid two">
        <section className="hair-card glass">
          <h2>{tr('Staff access', 'صلاحيات الطاقم')}</h2>
          <p className="dim hair-small">
            {tr(
              'Every verified @drmahermahmoud.com account is a doctor automatically. Here you can make admins, or revoke someone’s access. Admins listed in the server setting HAIR_ADMIN_EMAILS cannot be changed here.',
              'كل حساب @drmahermahmoud.com موثّق طبيب تلقائياً. هنا يمكنك تعيين مشرفين أو إلغاء صلاحية أحد. المشرفون في إعداد الخادم HAIR_ADMIN_EMAILS لا يمكن تغييرهم هنا.',
            )}
          </p>
          {staff.error && <ErrorState message={staff.error.message} onRetry={staff.reload} />}
          {!staff.data && !staff.error && <Loading />}
          {staff.data && (
            <table className="hair-table">
              <thead>
                <tr>
                  <th>{tr('Email', 'البريد')}</th>
                  <th>{tr('Role', 'الدور')}</th>
                  <th>{tr('Access', 'الصلاحية')}</th>
                </tr>
              </thead>
              <tbody>
                {staff.data.staff.map((s) => (
                  <tr key={s.email}>
                    <td dir="ltr">{s.email}</td>
                    <td>
                      {s.fixed || s.email === self ? (
                        s.role
                      ) : (
                        <select value={s.role} onChange={(e) => set({ email: s.email, role: e.target.value, active: s.active })}>
                          <option value="doctor">{tr('Doctor', 'طبيب')}</option>
                          <option value="admin">{tr('Admin', 'مشرف')}</option>
                        </select>
                      )}
                    </td>
                    <td>
                      {s.fixed ? (
                        <span className="hair-badge ok">{tr('server setting', 'إعداد الخادم')}</span>
                      ) : s.email === self ? (
                        <span className="dim">{tr('you', 'أنت')}</span>
                      ) : (
                        <button type="button" className={`btn sm ${s.active ? 'btn-danger' : 'btn-ghost'}`} onClick={() => set({ email: s.email, role: s.role, active: !s.active })}>
                          {s.active ? tr('Revoke', 'إلغاء') : tr('Restore', 'استعادة')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <form
            className="hair-row"
            style={{ marginTop: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              void set({ email, role, active: true }).then(() => setEmail(''));
            }}
          >
            <input dir="ltr" type="email" placeholder="name@drmahermahmoud.com" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1 }} />
            <select value={role} onChange={(e) => setRole(e.target.value as 'doctor' | 'admin')}>
              <option value="doctor">{tr('Doctor', 'طبيب')}</option>
              <option value="admin">{tr('Admin', 'مشرف')}</option>
            </select>
            <button type="submit" className="btn btn-primary sm" disabled={!email}>
              {tr('Set', 'تعيين')}
            </button>
          </form>
          <InlineError error={error} />
        </section>

        <section className="hair-card glass">
          <h2>{tr('Possible duplicate records', 'ملفات قد تكون مكررة')}</h2>
          <p className="dim hair-small">{tr('Records sharing a phone number. Never merged automatically: open them, confirm it is the same person, then merge from the record page.', 'ملفات تشترك في رقم هاتف. لا تُدمج تلقائياً: افتحها وتأكد أنه نفس الشخص ثم ادمج من صفحة الملف.')}</p>
          {!dups.data && <Loading />}
          {dups.data && dups.data.groups.length === 0 && <Empty>{tr('No duplicates found.', 'لا توجد ملفات مكررة.')}</Empty>}
          {dups.data?.groups.map((g, i) => (
            <div key={i} className="hair-card flat hair-small">
              <b dir="ltr">{g.phoneHint}</b>
              <ul>
                {g.records.map((r) => (
                  <li key={r.id}>
                    <a href={href(`/hair/patients/${r.id}`)}>{r.name}</a> <span className="hair-mono dim">{r.id}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>

      <section className="hair-card glass">
        <h2>{tr('Audit log', 'سجل التدقيق')}</h2>
        <form
          className="hair-row"
          onSubmit={(e) => {
            e.preventDefault();
            const p = new URLSearchParams();
            if (patientFilter.trim()) p.set('patientId', patientFilter.trim());
            if (actorFilter.trim()) p.set('actor', actorFilter.trim());
            setAuditFilter(p.toString());
          }}
        >
          <Field label={tr('Record ID', 'رقم الملف')}>
            <input className="hair-mono" value={patientFilter} onChange={(e) => setPatientFilter(e.target.value)} />
          </Field>
          <Field label={tr('Who', 'من')}>
            <input dir="ltr" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} />
          </Field>
          <button type="submit" className="btn btn-ghost sm">
            {tr('Filter', 'تصفية')}
          </button>
        </form>
        {audit.error && <ErrorState message={audit.error.message} onRetry={audit.reload} />}
        {audit.data && (
          <div className="hair-scroll">
            <table className="hair-table hair-small">
              <thead>
                <tr>
                  <th>{tr('When', 'متى')}</th>
                  <th>{tr('Who', 'من')}</th>
                  <th>{tr('Action', 'الإجراء')}</th>
                  <th>{tr('Record', 'الملف')}</th>
                  <th>{tr('Details', 'التفاصيل')}</th>
                </tr>
              </thead>
              <tbody>
                {audit.data.entries.map((e) => (
                  <tr key={e.id}>
                    <td>{new Date(e.at).toLocaleString()}</td>
                    <td dir="ltr">{e.actor}</td>
                    <td>{e.action}</td>
                    <td>{e.patient_id ? <a href={href(`/hair/patients/${e.patient_id}`)}>{e.patient_id.slice(0, 8)}</a> : '—'}</td>
                    <td className="hair-mono">{JSON.stringify(e.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
