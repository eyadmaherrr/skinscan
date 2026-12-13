'use client';

import { Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, useTr } from './client';
import { Field, InlineError, StaffGate } from './ui';

interface Lookup {
  phone: string;
  records: { id: string; name: string; createdAt: string; accountLinked: boolean }[];
  account: { exists: boolean; name?: string; phoneVerified?: boolean };
}

const COUNTRIES = [
  ['EG', 'Egypt +20'],
  ['SA', 'Saudi Arabia +966'],
  ['AE', 'UAE +971'],
  ['KW', 'Kuwait +965'],
  ['QA', 'Qatar +974'],
  ['PK', 'Pakistan +92'],
  ['GB', 'UK +44'],
  ['US', 'USA +1'],
] as const;

export default function NewPatient() {
  return <StaffGate>{() => <Form />}</StaffGate>;
}

function Form() {
  const { tr, href } = useTr();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('EG');
  const [phone, setPhone] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [sex, setSex] = useState('');
  const [notes, setNotes] = useState('');
  const [attach, setAttach] = useState(false);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setError(null);
    setLookup(null);
    if (!phone.trim()) return;
    setBusy(true);
    try {
      setLookup(await api<Lookup>('/patients/lookup', { body: { phone, countryCode: country } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { patient } = await api<{ patient: { id: string } }>('/patients', {
        body: { name, phone: phone || null, countryCode: country, birthYear: birthYear || null, sex: sex || null, notes: notes || null, attachAccount: attach },
      });
      window.location.href = href(`/hair/patients/${patient.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="hair-card glass" style={{ maxWidth: 640 }} onSubmit={submit}>
      <h1>{tr('New patient record', 'ملف مريض جديد')}</h1>
      <p className="dim hair-small">
        {tr(
          'One record per person. Check the phone number first: if the patient already has a record, open it instead of creating another.',
          'ملف واحد لكل شخص. تحقق من رقم الهاتف أولاً: إن كان للمريض ملف بالفعل فافتحه بدلاً من إنشاء ملف جديد.',
        )}
      </p>
      <Field label={tr('Full name', 'الاسم الكامل')}>
        <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <Field label={tr('Phone', 'الهاتف')} hint={tr('Used to text the patient their report link. Never shown in links.', 'يُستخدم لإرسال رابط التقرير إلى المريض. لا يظهر في الروابط أبداً.')}>
        <div className="hair-row">
          <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label={tr('Country', 'الدولة')}>
            {COUNTRIES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
          <input
            inputMode="tel"
            dir="ltr"
            maxLength={30}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setLookup(null);
              setAttach(false);
            }}
            onBlur={check}
            style={{ flex: '1 1 160px' }}
          />
          <button type="button" className="btn btn-ghost sm" onClick={check} disabled={busy || !phone.trim()}>
            <Search size={15} aria-hidden /> {tr('Check', 'تحقق')}
          </button>
        </div>
      </Field>

      {lookup && (
        <div className="hair-card flat">
          {lookup.records.length > 0 ? (
            <>
              <p className="hair-warn">{tr('This phone already has a hair record:', 'هذا الرقم له ملف شعر بالفعل:')}</p>
              <ul>
                {lookup.records.map((r) => (
                  <li key={r.id}>
                    <a href={href(`/hair/patients/${r.id}`)}>{r.name}</a>
                  </li>
                ))}
              </ul>
              <p className="dim hair-small">{tr('Only create another if it is a different person (for example a family member sharing a phone).', 'لا تنشئ ملفاً آخر إلا إذا كان شخصاً مختلفاً (مثل فرد من العائلة يشارك الهاتف).')}</p>
            </>
          ) : (
            <p className="hair-ok">{tr('No hair record uses this phone.', 'لا يوجد ملف شعر بهذا الرقم.')}</p>
          )}
          {lookup.account.exists ? (
            lookup.account.phoneVerified ? (
              <label className="hair-row">
                <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
                <span>
                  {tr('A clinic account uses this verified phone', 'حساب في العيادة يستخدم هذا الرقم الموثّق')}: <b>{lookup.account.name}</b>.{' '}
                  {tr('Link it — I confirmed with the patient in person.', 'اربطه — تأكدت من المريض شخصياً.')}
                </span>
              </label>
            ) : (
              <p className="dim hair-small">{tr('A clinic account uses this phone but has not verified it, so it cannot be linked yet.', 'حساب يستخدم هذا الرقم لكنه غير موثّق، فلا يمكن ربطه بعد.')}</p>
            )
          ) : (
            <p className="dim hair-small">{tr('No clinic account uses this phone. The patient can follow progress with a private link.', 'لا يوجد حساب بهذا الرقم. يمكن للمريض المتابعة برابط خاص.')}</p>
          )}
        </div>
      )}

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
      <Field label={tr('Private notes (doctors only)', 'ملاحظات خاصة (للأطباء فقط)')}>
        <textarea maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <InlineError error={error} />
      <div className="hair-row end">
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          <UserPlus size={16} aria-hidden /> {tr('Create record', 'إنشاء الملف')}
        </button>
      </div>
    </form>
  );
}
