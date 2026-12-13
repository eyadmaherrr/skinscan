'use client';

import { Camera, Check, Copy, ExternalLink, FileSignature, ImagePlus, Loader2, MessageCircle, Microscope, QrCode, Search, Send, Smartphone, Trash2, UserPlus, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { plainFinding } from '@/lib/hair/plain';
import RoshetaDialog, { type DraftRx } from './RoshetaDialog';
import RoshetaSheet, { type SheetData, type SheetSignature } from './RoshetaSheet';
import { REGION_KEYS, REGIONS } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, upload, useApi, usePoll, useTr, type ApiError } from './client';
import ScopeCamera from './ScopeCamera';
import { Field, InlineError, Loading, StaffGate } from './ui';

/**
 * "Photos in, report out" — the whole visit on one screen:
 * 1 patient, 2 photos (analysed automatically), 3 draft report, 4 send.
 * The detailed screens (patient page, assessment workspace) stay available.
 */

type Bi = { en: string; ar: string };
interface PatientHit {
  id: string;
  name: string;
  phone?: string | null;
  phoneMasked?: string | null;
  accountLinked?: boolean;
  lastAssessment?: string | null;
}
/** A clinic account (website patient) with no hair record yet. */
interface AccountHit {
  accountId: string;
  name: string;
  phoneMasked: string;
  emailMasked: string;
  phoneVerified: boolean;
}
interface Rx extends DraftRx {
  status: 'draft' | 'approved' | 'revoked';
  share: boolean;
  rosheta_token: string | null;
  approved_at: string | null;
  doctor_name: string;
  sheet: (SheetData & { signature: SheetSignature | null }) | null;
}
interface Img {
  id: string;
  region: string;
  customRegion: string | null;
  qualityOk: boolean | null;
  quality: { checks: { status: string; message: Bi }[] } | null;
  analysis: { status: string; refused: boolean; forced: boolean } | null;
}
interface Finding {
  id: string;
  image_id: string | null;
  region: string | null;
  key: string;
  name: Bi;
  ai_value: { display?: Bi } | null;
  value: { display?: string; displayAr?: string } | null;
  review: string;
}
interface Full {
  assessment: { id: string; date: string; status: string; patientSummary: string | null; followUpDate: string | null };
  patient: { id: string; name: string; phone: string | null; accountLinked: boolean; birthYear: number | null };
  images: Img[];
  prescriptions: Rx[];
  findings: Finding[];
  previous: { assessment: { date: string }; images: { id: string; region: string; customRegion: string | null }[] } | null;
}
interface Sent {
  reportId: string;
  link: string | null;
  texted: boolean;
  accountLinked: boolean;
  hasPhone: boolean;
}

const COUNTRIES = [
  ['EG', '+20'],
  ['SA', '+966'],
  ['AE', '+971'],
  ['KW', '+965'],
  ['QA', '+974'],
  ['PK', '+92'],
  ['GB', '+44'],
  ['US', '+1'],
] as const;

export default function QuickReport() {
  return <StaffGate>{() => <Quick />}</StaffGate>;
}

function initialAssessment(): string | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('visit');
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

function Quick() {
  const { tr } = useTr();
  const [assessmentId, setAssessmentId] = useState<string | null>(initialAssessment);

  const start = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('visit', id);
    window.history.replaceState(null, '', url.toString());
    setAssessmentId(id);
  };

  return (
    <div style={{ maxWidth: 820, marginInline: 'auto' }}>
      <h1>{tr('New hair report', 'تقرير شعر جديد')}</h1>
      {assessmentId ? <Visit assessmentId={assessmentId} /> : <PickPatient onStart={start} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Patient

function PickPatient({ onStart }: { onStart: (assessmentId: string) => void }) {
  const { tr, locale } = useTr();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PatientHit[] | null>(null);
  const [accounts, setAccounts] = useState<AccountHit[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('EG');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api<{ patients: PatientHit[]; accounts: AccountHit[] }>(`/patients?q=${encodeURIComponent(q.trim())}&accounts=1`);
      setHits(found.patients);
      setAccounts(found.accounts ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const begin = async (patientId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await api<{ id: string }>('/assessments', { body: { patientId } });
      onStart(id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  /** A clinic account without a hair record: make the record from it, then start the visit. */
  const fromAccount = async (accountId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { patient } = await api<{ patient: { id: string } }>('/patients/from-account', { body: { accountId } });
      await begin(patient.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (phone.trim()) {
        const found = await api<{ records: { id: string; name: string }[] }>('/patients/lookup', { body: { phone, countryCode: country } });
        if (found.records.length) {
          setHits(found.records);
          setAccounts([]);
          setAdding(false);
          setError(tr('This phone already has a record. Choose it below, or add the patient again only if it is a different person.', 'هذا الرقم له ملف بالفعل. اختره بالأسفل.'));
          setBusy(false);
          return;
        }
      }
      const { patient } = await api<{ patient: { id: string } }>('/patients', { body: { name, phone: phone || null, countryCode: country } });
      await begin(patient.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="hair-card glass">
      <h2>{tr('1. Patient', '١. المريض')}</h2>
      {!adding ? (
        <>
          <form className="hair-row" onSubmit={search}>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tr('Name, phone or email', 'الاسم أو الهاتف أو البريد')}
              aria-label={tr('Name, phone or email', 'الاسم أو الهاتف أو البريد')}
              style={{ flex: '1 1 220px' }}
              autoFocus
            />
            <button className="btn btn-primary" disabled={busy || !q.trim()}>
              <Search size={16} aria-hidden /> {tr('Find', 'بحث')}
            </button>
          </form>
          {hits && (
            <ul className="hair-list" style={{ marginTop: 12 }}>
              {hits.length === 0 && accounts.length === 0 && (
                <li className="dim">{tr('No patient or clinic account found. Add them as a new patient below.', 'لا يوجد مريض ولا حساب بالعيادة بهذا الاسم أو الرقم. أضفه كمريض جديد بالأسفل.')}</li>
              )}
              {hits.map((p) => (
                <li key={p.id} className="hair-row between">
                  <span>
                    <b>{p.name}</b>{' '}
                    {(p.phoneMasked || p.phone) && (
                      <span className="dim hair-small" dir="ltr">
                        {p.phoneMasked || `••• ${String(p.phone).slice(-3)}`}
                      </span>
                    )}
                    <br />
                    <span className="dim hair-small">
                      {p.lastAssessment ? `${tr('Last hair visit', 'آخر زيارة شعر')} ${fmtDate(p.lastAssessment, locale)}` : tr('Hair record, no visits yet', 'ملف شعر بدون زيارات')}
                      {p.accountLinked && ` · ${tr('has a clinic account', 'له حساب بالعيادة')}`}
                    </span>
                  </span>
                  <button type="button" className="btn btn-primary sm" disabled={busy} onClick={() => begin(p.id)}>
                    {tr('Choose', 'اختيار')}
                  </button>
                </li>
              ))}
              {accounts.map((a) => (
                <li key={a.accountId} className="hair-row between">
                  <span>
                    <UserRound size={14} aria-hidden /> <b>{a.name}</b>{' '}
                    <span className="dim hair-small" dir="ltr">
                      {[a.phoneMasked, a.emailMasked].filter(Boolean).join(' · ')}
                    </span>
                    <br />
                    <span className="dim hair-small">
                      {a.phoneVerified
                        ? tr('Clinic account, first hair visit. Reports go to their account.', 'حساب بالعيادة، أول زيارة شعر. تصل التقارير إلى حسابه.')
                        : tr('Clinic account, phone not verified yet. Reports join it once they verify it.', 'حساب بالعيادة، الهاتف غير مؤكد. تنضم التقارير لحسابه عند تأكيده.')}
                    </span>
                  </span>
                  <button type="button" className="btn btn-primary sm" disabled={busy} onClick={() => fromAccount(a.accountId)}>
                    {tr('Choose', 'اختيار')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setAdding(true);
                setName(/\d|@/.test(q) ? '' : q);
                setPhone(/\d/.test(q) && !q.includes('@') ? q : '');
              }}
            >
              <UserPlus size={16} aria-hidden /> {tr('New patient', 'مريض جديد')}
            </button>
          </p>
        </>
      ) : (
        <form onSubmit={create}>
          <Field label={tr('Full name', 'الاسم الكامل')}>
            <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field
            label={tr('Phone (to send the report)', 'الهاتف (لإرسال التقرير)')}
            hint={tr('When they make a clinic account with this phone, their reports appear in it.', 'عندما ينشئ حساباً بالعيادة بهذا الرقم تظهر تقاريره فيه.')}
          >
            <div className="hair-row">
              <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label={tr('Country code', 'كود الدولة')}>
                {COUNTRIES.map(([c, code]) => (
                  <option key={c} value={c}>
                    {code}
                  </option>
                ))}
              </select>
              <input inputMode="tel" dir="ltr" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} style={{ flex: '1 1 160px' }} />
            </div>
          </Field>
          <div className="hair-row end">
            <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>
              {tr('Back', 'رجوع')}
            </button>
            <button className="btn btn-primary" disabled={busy || !name.trim()}>
              <Check size={16} aria-hidden /> {tr('Continue', 'متابعة')}
            </button>
          </div>
        </form>
      )}
      <InlineError error={error} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2–4. Photos, draft, send

function Visit({ assessmentId }: { assessmentId: string }) {
  const { tr, pick, locale, href } = useTr();
  const { data, error, reload } = useApi<Full>(`/assessments/${assessmentId}`);
  const [running, setRunning] = useState<Set<string>>(() => new Set());
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<Sent | null>(null);

  // Analyse every new photo automatically, one at a time.
  const busyRef = useRef(false);
  const nextToAnalyse = data?.images.find((i) => !i.analysis && !running.has(i.id) && !failed[i.id]);
  useEffect(() => {
    if (!nextToAnalyse || busyRef.current) return;
    busyRef.current = true;
    const imageId = nextToAnalyse.id;
    setRunning((s) => new Set(s).add(imageId));
    api(`/images/${imageId}/analyse`, { body: {} })
      .catch((e: ApiError) => setFailed((f) => ({ ...f, [imageId]: e.message })))
      .finally(() => {
        busyRef.current = false;
        setRunning((s) => {
          const n = new Set(s);
          n.delete(imageId);
          return n;
        });
        void reload();
      });
  }, [nextToAnalyse, reload]);

  if (error && !data) return <InlineError error={error.message} />;
  if (!data) return <Loading />;

  const published = data.assessment.status === 'published';
  if (sent || published) return <Done data={data} sent={sent} />;

  const editable = !['approved', 'published', 'archived'].includes(data.assessment.status);
  const pendingImages = data.images.filter((i) => !i.analysis || running.has(i.id));
  const unclear = data.images.filter((i) => i.analysis?.refused);
  const ready = data.images.length > 0 && pendingImages.length === 0 && unclear.length === 0;

  return (
    <>
      <section className="hair-card glass">
        <div className="hair-row between">
          <h2>
            {data.patient.name} <span className="dim hair-small">· {fmtDate(data.assessment.date, locale)}</span>
          </h2>
          <a className="dim hair-small" href={href(`/hair/patients/${data.patient.id}`)}>
            {tr('Patient', 'المريض')}
          </a>
        </div>
        <h3>{tr('2. Photos', '٢. الصور')}</h3>
        {editable && <AddPhotos assessmentId={assessmentId} onAdded={reload} />}
        {data.images.length > 0 && (
          <div className="hair-tiles" style={{ marginTop: 12 }}>
            {data.images.map((img) => (
              <PhotoTile key={img.id} img={img} analysing={running.has(img.id) || (!img.analysis && !failed[img.id])} error={failed[img.id]} onChanged={reload} onRetry={() => setFailed((f) => {
                const n = { ...f };
                delete n[img.id];
                return n;
              })} />
            ))}
          </div>
        )}
      </section>

      {data.images.length > 0 && (
        <Draft data={data} ready={ready} waiting={pendingImages.length} unclear={unclear.length} onChanged={reload} onSent={setSent} pick={pick} />
      )}
    </>
  );
}

function AddPhotos({ assessmentId, onAdded }: { assessmentId: string; onAdded: () => void }) {
  const { tr, pick } = useTr();
  const [region, setRegion] = useState<string>('vertex');
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ id: string; url: string } | null>(null);
  const [scope, setScope] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  usePoll(onAdded, 5000, Boolean(qr));

  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      setProgress(tr(`Uploading ${i + 1} of ${list.length}…`, `جارٍ رفع ${i + 1} من ${list.length}…`));
      const form = new FormData();
      form.set('file', list[i]);
      form.set('region', region);
      form.set('source', 'upload');
      if (list[i].lastModified) form.set('capturedAt', new Date(Math.min(list[i].lastModified, Date.now())).toISOString());
      try {
        await upload(`/assessments/${assessmentId}/images`, form, () => {});
      } catch (e) {
        setError((e as Error).message);
        break;
      }
    }
    setProgress(null);
    if (fileRef.current) fileRef.current.value = '';
    onAdded();
  };

  const phone = async () => {
    setError(null);
    try {
      setQr(await api<{ id: string; url: string }>(`/assessments/${assessmentId}/capture`, { body: { region } }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const stopPhone = async () => {
    if (qr) await api(`/capture-sessions/${qr.id}`, { method: 'DELETE' }).catch(() => {});
    setQr(null);
    onAdded();
  };

  return (
    <div>
      <p className="dim hair-small">{tr('Choose the area, then add its photos.', 'اختر المنطقة ثم أضف صورها.')}</p>
      <div className="hair-row" role="group" aria-label={tr('Scalp area', 'منطقة فروة الرأس')} style={{ flexWrap: 'wrap', gap: 6 }}>
        {REGION_KEYS.map((k) => (
          <button key={k} type="button" className="hair-chip" aria-pressed={region === k} onClick={() => setRegion(k)}>
            {pick(REGIONS[k].name)}
          </button>
        ))}
      </div>
      <div className="hair-row" style={{ marginTop: 10 }}>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => send(e.target.files)} />
        {!scope && (
          <button type="button" className="btn btn-primary" onClick={() => setScope(true)}>
            <Microscope size={16} aria-hidden /> {tr('Take with microscope', 'التصوير بالميكروسكوب')}
          </button>
        )}
        <button type="button" className="btn btn-ghost" disabled={Boolean(progress)} onClick={() => fileRef.current?.click()}>
          {progress ? <Loader2 className="hair-spin" size={16} aria-hidden /> : <ImagePlus size={16} aria-hidden />} {progress ?? tr('Add photos', 'إضافة صور')}
        </button>
        {!qr ? (
          <button type="button" className="btn btn-ghost sm" onClick={phone}>
            <Smartphone size={14} aria-hidden /> {tr('Phone', 'الهاتف')}
          </button>
        ) : (
          <button type="button" className="btn btn-ghost sm" onClick={stopPhone}>
            <X size={14} aria-hidden /> {tr('Done with phone', 'انتهيت من الهاتف')}
          </button>
        )}
      </div>
      {scope && <ScopeCamera assessmentId={assessmentId} region={region} onAdded={onAdded} onClose={() => setScope(false)} />}
      {qr && (
        <div className="hair-qr" style={{ marginTop: 10 }}>
          <QRCode value={qr.url} size={170} />
          <p className="dim hair-small">
            <QrCode size={14} aria-hidden /> {tr('Scan with your phone camera. Photos appear here as you take them.', 'امسح الرمز بكاميرا هاتفك. تظهر الصور هنا فور التقاطها.')}
          </p>
        </div>
      )}
      <InlineError error={error} />
    </div>
  );
}

function PhotoTile({ img, analysing, error, onChanged, onRetry }: { img: Img; analysing: boolean; error?: string; onChanged: () => void; onRetry: () => void }) {
  const { tr, pick } = useTr();
  const [busy, setBusy] = useState(false);
  const regionLabel = img.region === 'custom' ? img.customRegion ?? '' : pick(REGIONS[img.region as keyof typeof REGIONS]?.name);
  const why = img.quality?.checks.filter((c) => c.status === 'fail').map((c) => pick(c.message))[0];

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <figure className="hair-tile" style={{ margin: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mediaUrl(img.id, 'thumb')} alt={regionLabel} />
      <figcaption className="meta">
        <b>{regionLabel}</b>
        {error ? (
          <span className="hair-warn">
            {error}{' '}
            <button type="button" className="btn btn-ghost sm" onClick={onRetry}>
              {tr('Retry', 'إعادة')}
            </button>
          </span>
        ) : analysing ? (
          <span className="dim">
            <Loader2 className="hair-spin" size={13} aria-hidden /> {tr('Analysing…', 'جارٍ التحليل…')}
          </span>
        ) : img.analysis?.refused ? (
          <>
            <span className="hair-warn">{why ?? tr('Photo not clear enough.', 'الصورة غير واضحة بما يكفي.')}</span>
            <span className="hair-row" style={{ gap: 4 }}>
              <button
                type="button"
                className="btn btn-ghost sm"
                disabled={busy}
                onClick={() => act(() => api(`/images/${img.id}/analyse`, { body: { overrideReason: 'Doctor chose to use it (quick report)' } }))}
              >
                {tr('Use anyway', 'استخدمها')}
              </button>
              <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={() => act(() => api(`/images/${img.id}`, { method: 'DELETE' }))} aria-label={tr('Remove photo', 'حذف الصورة')}>
                <Trash2 size={13} aria-hidden />
              </button>
            </span>
          </>
        ) : (
          <span className="hair-ok">
            <Check size={13} aria-hidden /> {tr('Analysed', 'تم التحليل')}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** The results shown first; the rest sit under "More results". */
const MAIN = ['hair_coverage', 'shaft_thickness', 'thin_shaft_share', 'scalp_redness'];

function shown(f: Finding, ar: boolean): string {
  if (f.value?.display) return ar ? f.value.displayAr || f.value.display : f.value.display;
  const d = f.ai_value?.display;
  return d ? (ar ? d.ar || d.en : d.en) : '';
}

/**
 * A first draft of the note to the patient, from the results, in everyday
 * words (lib/hair/plain.ts); the doctor edits it.
 */
function draftSummary(data: Full, ar: boolean, pick: (t: Bi | null | undefined) => string): string {
  const regions = [...new Set(data.images.map((i) => (i.region === 'custom' ? i.customRegion ?? '' : pick(REGIONS[i.region as keyof typeof REGIONS]?.name))))].filter(Boolean);
  const lines = data.images.flatMap((img, n) => {
    const main = data.findings
      .filter((f) => f.image_id === img.id && f.review !== 'rejected' && MAIN.includes(f.key))
      .map((f) => plainFinding({ key: f.key, name: f.name, value: { en: shown(f, false), ar: shown(f, true) } }))
      .filter((p) => !p.withheld);
    if (!main.length) return [];
    const label = img.region === 'custom' ? img.customRegion ?? '' : pick(REGIONS[img.region as keyof typeof REGIONS]?.name);
    return [`${label} (${ar ? 'صورة' : 'photo'} ${n + 1})`, ...main.map((p) => `• ${pick(p.line)}`)];
  });
  const intro = ar
    ? `صور اليوم: ${regions.join('، ')}.${data.previous ? ' قارنّاها بصور زيارتك السابقة.' : ''}`
    : `Today's photos: ${regions.join(', ')}.${data.previous ? ' We compared them with your last visit.' : ''}`;
  return [intro, ...lines].join('\n');
}

function Draft({
  data,
  ready,
  waiting,
  unclear,
  onChanged,
  onSent,
  pick,
}: {
  data: Full;
  ready: boolean;
  waiting: number;
  unclear: number;
  onChanged: () => void;
  onSent: (s: Sent) => void;
  pick: (t: Bi | null | undefined) => string;
}) {
  const { tr, ar, locale } = useTr();
  const [summary, setSummary] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState(data.assessment.followUpDate ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // First draft once the analysis is in; after that it is the doctor's text.
  if (ready && summary === null) setSummary(data.assessment.patientSummary ?? draftSummary(data, ar, pick));

  const findings = data.findings.filter((f) => f.review !== 'rejected');
  const pairs = data.previous
    ? data.images
        .map((after) => ({ after, before: data.previous!.images.find((b) => b.region === after.region && (after.region !== 'custom' || b.customRegion === after.customRegion)) }))
        .filter((p, i, all) => p.before && all.findIndex((q) => q.after.region === p.after.region) === i)
    : [];

  const edit = async (f: Finding, value: string) => {
    if (value.trim() === shown(f, ar).trim() || !value.trim()) return;
    try {
      await api(`/findings/${f.id}`, { method: 'PATCH', body: { review: 'edited', value: value.trim() } });
    } catch (e) {
      setError((e as Error).message);
    }
    onChanged();
  };
  const remove = async (f: Finding) => {
    try {
      await api(`/findings/${f.id}`, { method: 'PATCH', body: { review: 'rejected' } });
    } catch (e) {
      setError((e as Error).message);
    }
    onChanged();
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      onSent(await api<Sent>(`/assessments/${data.assessment.id}/send`, { body: { summary, followUpDate: followUp || null, locale } }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="hair-card glass">
      <h3>{tr('3. Report', '٣. التقرير')}</h3>
      {!ready ? (
        <p className="dim">
          {waiting > 0
            ? tr(`Analysing ${waiting} photo(s)… the report appears here when done.`, `جارٍ تحليل ${waiting} صورة… يظهر التقرير هنا عند الانتهاء.`)
            : tr(`${unclear} photo(s) are not clear: use them anyway or remove them.`, `${unclear} صورة غير واضحة: استخدمها أو احذفها.`)}
        </p>
      ) : (
        <>
          {pairs.length > 0 && (
            <>
              <p className="dim hair-small">
                {tr('Compared with', 'مقارنة مع')} {fmtDate(data.previous!.assessment.date, locale)}
              </p>
              <div className="hair-grid two">
                {pairs.map(({ before, after }) => (
                  <div key={after.id} className="hair-row" style={{ gap: 6 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(before!.id, 'thumb')} alt={tr('Last visit', 'الزيارة السابقة')} style={{ width: '48%', borderRadius: 10 }} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(after.id, 'thumb')} alt={tr('Today', 'اليوم')} style={{ width: '48%', borderRadius: 10 }} />
                  </div>
                ))}
              </div>
            </>
          )}

          {findings.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <p className="dim hair-small">{tr('Results — you can change or remove any line.', 'النتائج — يمكنك تعديل أو حذف أي سطر.')}</p>
              {data.images.map((img, n) => {
                const mine = findings.filter((f) => f.image_id === img.id);
                if (!mine.length) return null;
                const main = mine.filter((f) => MAIN.includes(f.key));
                const more = mine.filter((f) => !MAIN.includes(f.key));
                const label = img.region === 'custom' ? img.customRegion ?? '' : pick(REGIONS[img.region as keyof typeof REGIONS]?.name);
                return (
                  <div key={img.id} className="hair-card flat" style={{ marginBottom: 8 }}>
                    <div className="hair-row" style={{ gap: 8 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={mediaUrl(img.id, 'thumb')} alt="" style={{ width: 56, height: 42, objectFit: 'cover', borderRadius: 8 }} />
                      <b>
                        {label} · {tr('photo', 'صورة')} {n + 1}
                      </b>
                    </div>
                    {main.map((f) => (
                      <ResultLine key={f.id} f={f} onEdit={edit} onRemove={remove} />
                    ))}
                    {more.length > 0 && (
                      <details>
                        <summary className="dim hair-small">{tr(`More results (${more.length})`, `نتائج أخرى (${more.length})`)}</summary>
                        {more.map((f) => (
                          <ResultLine key={f.id} f={f} onEdit={edit} onRemove={remove} />
                        ))}
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <Prescriptions data={data} onChanged={onChanged} />

          <Field label={tr('Note to the patient', 'ملاحظة للمريض')}>
            <textarea rows={6} maxLength={4000} value={summary ?? ''} onChange={(e) => setSummary(e.target.value)} dir="auto" />
          </Field>
          <Field label={tr('Next visit (optional)', 'الزيارة القادمة (اختياري)')}>
            <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </Field>
          <p className="dim hair-small">{tr('The patient gets a text with a link to this report.', 'سيصل للمريض رسالة فيها رابط هذا التقرير.')}</p>
          <InlineError error={error} />
          <div>
            <button type="button" className="btn btn-primary hair-big" disabled={busy} onClick={send}>
              {busy ? <Loader2 className="hair-spin" size={16} aria-hidden /> : <Send size={16} aria-hidden />} {tr('Send report', 'إرسال التقرير')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** This visit's prescriptions: add one in the Rosheta pop-up; signed ones go into the report. */
function Prescriptions({ data, onChanged }: { data: Full; onChanged: () => void }) {
  const { tr, locale } = useTr();
  const [open, setOpen] = useState<DraftRx | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = data.prescriptions.filter((p) => p.status !== 'revoked');

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    onChanged();
  };

  return (
    <div className="hair-card flat" style={{ margin: '10px 0' }}>
      <div className="hair-row between">
        <b>{tr('Prescription', 'الروشتة')}</b>
        <button type="button" className="btn btn-ghost sm" onClick={() => setOpen('new')}>
          <FileSignature size={14} aria-hidden /> {tr('Add prescription (Rosheta)', 'إضافة روشتة')}
        </button>
      </div>
      {list.length === 0 && <p className="dim hair-small">{tr('None. A signed prescription is shown to the patient in the report.', 'لا توجد. الروشتة الموقّعة تظهر للمريض في التقرير.')}</p>}
      {list.map((rx) => (
        <div key={rx.id} className="hair-rx-card" style={{ marginTop: 8 }}>
          <div>{rx.sheet ? <RoshetaSheet data={rx.sheet} signature={rx.sheet.signature} /> : <span className="hair-badge">{tr('Draft', 'مسودة')}</span>}</div>
          <div>
            <p className="hair-small" style={{ margin: 0 }}>
              {rx.items.map((i) => i.name).filter(Boolean).join(' · ') || rx.notes}
            </p>
            {rx.status === 'approved' ? (
              <>
                <p className="dim hair-small" style={{ margin: '2px 0 6px' }}>
                  {tr('Signed', 'موقّعة')} {fmtDate(rx.approved_at, locale)} · {rx.doctor_name}
                </p>
                <div className="hair-row">
                  <label className="hair-row hair-small">
                    <input type="checkbox" checked={rx.share} onChange={(e) => act(() => api(`/prescriptions/${rx.id}`, { method: 'PATCH', body: { share: e.target.checked } }))} />
                    {tr('Show in the report', 'إظهارها في التقرير')}
                  </label>
                  {rx.rosheta_token && (
                    <a className="btn btn-ghost sm" href={`https://rosheta.drmahermahmoud.com/p/${rx.rosheta_token}`} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={14} aria-hidden /> Rosheta
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    onClick={() =>
                      window.confirm(tr('Withdraw this prescription? Its Rosheta link stops working.', 'سحب هذه الروشتة؟ سيتوقف رابطها في روشتة.')) &&
                      act(() => api(`/prescriptions/${rx.id}/revoke`, { body: {} }))
                    }
                  >
                    {tr('Withdraw', 'سحب')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="hair-warn hair-small" style={{ margin: '2px 0 6px' }}>
                  {tr('Not signed yet, so it will not be in the report.', 'لم تُوقّع بعد، فلن تظهر في التقرير.')}
                </p>
                <div className="hair-row">
                  <button type="button" className="btn btn-primary sm" onClick={() => setOpen(rx)}>
                    <FileSignature size={14} aria-hidden /> {tr('Open', 'فتح')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    onClick={() => window.confirm(tr('Delete this draft?', 'حذف هذه المسودة؟')) && act(() => api(`/prescriptions/${rx.id}`, { method: 'DELETE' }))}
                    aria-label={tr('Delete draft', 'حذف المسودة')}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ))}
      <InlineError error={error} />
      {open && (
        <RoshetaDialog
          patient={{ id: data.patient.id, name: data.patient.name, birthYear: data.patient.birthYear }}
          assessmentId={data.assessment.id}
          draft={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}

function ResultLine({ f, onEdit, onRemove }: { f: Finding; onEdit: (f: Finding, v: string) => void; onRemove: (f: Finding) => void }) {
  const { tr, pick, ar } = useTr();
  const value = shown(f, ar);
  return (
    <div style={{ display: 'grid', gap: 2, marginTop: 6 }}>
      <span className="hair-small">{pick(f.name)}</span>
      <div className="hair-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <input key={value} defaultValue={value} onBlur={(e) => onEdit(f, e.target.value)} maxLength={300} style={{ flex: '1 1 auto', minWidth: 0 }} aria-label={pick(f.name)} />
        <button type="button" className="btn btn-ghost sm" onClick={() => onRemove(f)} aria-label={tr('Remove', 'حذف')}>
          <X size={14} aria-hidden />
        </button>
      </div>
    </div>
  );
}

function Done({ data, sent }: { data: Full; sent: Sent | null }) {
  const { tr, href } = useTr();
  const [copied, setCopied] = useState(false);
  const link = sent?.link ?? null;
  const message = link
    ? tr(`Your hair report from Dr. Maher Clinics is ready: ${link}`, `تقرير شعرك من عيادات د. ماهر جاهز: ${link}`)
    : '';

  return (
    <section className="hair-card glass">
      <h2 className="hair-ok">
        <Check size={20} aria-hidden /> {tr('Report sent', 'تم إرسال التقرير')}
      </h2>
      {data.patient.accountLinked && <p>{tr('The patient sees it in their clinic account under “My hair progress”.', 'يراه المريض في حسابه بالعيادة تحت «متابعة شعري».')}</p>}
      {link ? (
        <>
          {sent?.texted ? (
            <p>{tr('The patient will get a text with the link to the report.', 'سيصل للمريض رسالة فيها رابط التقرير.')}</p>
          ) : (
            <p className="hair-warn">{tr('The text could not be sent. Share the link below instead.', 'تعذّر إرسال الرسالة. شارك الرابط بالأسفل بدلاً من ذلك.')}</p>
          )}
          <details open={!sent?.texted}>
            <summary className="dim hair-small">{tr('Share another way', 'المشاركة بطريقة أخرى')}</summary>
            <div className="hair-row" style={{ marginTop: 8 }}>
              <input readOnly value={link} dir="ltr" style={{ flex: '1 1 260px' }} onFocus={(e) => e.target.select()} aria-label={tr('Report link', 'رابط التقرير')} />
              <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}>
                <Copy size={16} aria-hidden /> {copied ? tr('Copied', 'تم النسخ') : tr('Copy', 'نسخ')}
              </button>
              <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={16} aria-hidden /> WhatsApp
              </a>
            </div>
            <div className="hair-qr" style={{ marginTop: 10 }}>
              <QRCode value={link} size={150} />
              <p className="dim hair-small">{tr('The patient can scan this.', 'يمكن للمريض مسح هذا الرمز.')}</p>
            </div>
          </details>
        </>
      ) : (
        sent && !sent.hasPhone && !data.patient.accountLinked && (
          <p className="hair-warn">
            {tr('This patient has no phone number, so no private link could be made. Add a phone on the patient page.', 'لا يوجد رقم هاتف لهذا المريض، فلم يُنشأ رابط خاص. أضف رقماً من صفحة المريض.')}{' '}
            <a href={href(`/hair/patients/${data.patient.id}`)}>{tr('Patient page', 'صفحة المريض')}</a>
          </p>
        )
      )}
      {!sent && <p className="dim hair-small">{tr('This report was already sent. To send it again, open the patient.', 'تم إرسال هذا التقرير. لإرساله مرة أخرى افتح صفحة المريض.')}</p>}
      <div className="hair-row" style={{ marginTop: 12 }}>
        <a className="btn btn-primary" href={href('/hair/new-report')}>
          <Camera size={16} aria-hidden /> {tr('Next patient', 'المريض التالي')}
        </a>
        <a className="btn btn-ghost" href={href('/hair')}>
          {tr('All reports', 'كل التقارير')}
        </a>
      </div>
    </section>
  );
}
