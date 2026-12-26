'use client';

import { ArrowUp, Camera, Check, Copy, ExternalLink, FileSignature, ImagePlus, Loader2, MessageCircle, Microscope, QrCode, RefreshCw, Search, Send, Smartphone, Trash2, UserPlus, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { MAIN_KEYS } from '@/lib/hair/plain';
import type { Detection } from './ImageViewer';
import ResultReview, { currentFindings, inOrder, plainOf, type Finding, type ReviewPhoto } from './ResultReview';
import RoshetaDialog, { type DraftRx } from './RoshetaDialog';
import RoshetaSheet, { type SheetData, type SheetSignature } from './RoshetaSheet';
import { REGION_KEYS, REGIONS } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, upload, useApi, usePoll, useTr, type ApiError } from './client';
import ScopeCamera from './ScopeCamera';
import { Field, InlineError, Loading, StaffGate } from './ui';

/**
 * "Photos in, report out" — the whole visit on one screen:
 * 1 patient, 2 photos (analysed automatically), 3 the doctor checks every
 * result (components/hair/ResultReview.tsx), 4 prescription, 5 note, then a
 * last look at what the patient will get before it is sent.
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
interface Img extends ReviewPhoto {
  region: string;
  customRegion: string | null;
  qualityOk: boolean | null;
  quality: { checks: { status: string; message: Bi }[] } | null;
  analysis: { id: string; status: string; refused: boolean; forced: boolean } | null;
}
interface Full {
  assessment: { id: string; date: string; status: string; patientSummary: string | null; followUpDate: string | null };
  patient: { id: string; name: string; phone: string | null; accountLinked: boolean; birthYear: number | null };
  images: Img[];
  prescriptions: Rx[];
  findings: Finding[];
  detections: (Detection & { image_id: string })[];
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

/** DinoCapture saves .bmp, which the server does not read: turn it into a PNG (no quality lost). */
async function asPhoto(file: File): Promise<File> {
  if (!/bmp/i.test(file.type) && !/\.bmp$/i.test(file.name)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    return blob ? new File([blob], file.name.replace(/\.bmp$/i, '.png'), { type: 'image/png', lastModified: file.lastModified }) : file;
  } catch {
    return file; // The server says what is wrong with it.
  }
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
      form.set('file', await asPhoto(list[i]));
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
          <button key={k} type="button" className="hair-chip" aria-pressed={region === k} onClick={(e) => {
            setRegion(k);
            // After a mouse click, let Space take the photo instead of pressing the area again.
            if (e.detail > 0) e.currentTarget.blur();
          }}>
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

const regionLabel = (img: { region: string; customRegion: string | null }, pick: (t: Bi | null | undefined) => string) =>
  img.region === 'custom' ? img.customRegion ?? '' : pick(REGIONS[img.region as keyof typeof REGIONS]?.name);

/** Today's photos next to the same area at the last visit. */
function pairsOf(data: Full) {
  if (!data.previous) return [];
  const same = (a: { region: string; customRegion: string | null }, b: { region: string; customRegion: string | null }) =>
    a.region === b.region && (a.region !== 'custom' || (a.customRegion ?? '').toLowerCase() === (b.customRegion ?? '').toLowerCase());
  return data.images
    .map((after) => ({ after, before: data.previous!.images.find((b) => same(b, after)) }))
    .filter((p, i, all) => p.before && all.findIndex((q) => same(q.after, p.after)) === i);
}

/**
 * The note to the patient, from the results the doctor checked, in everyday
 * words (lib/hair/plain.ts); the doctor edits it.
 */
function draftSummary(data: Full, ar: boolean, pick: (t: Bi | null | undefined) => string): string {
  const regions = [...new Set(data.images.map((i) => regionLabel(i, pick)))].filter(Boolean);
  const lines = data.images.flatMap((img, n) => {
    const main = inOrder(data.findings.filter((f) => f.image_id === img.id && f.review !== 'rejected' && f.review !== 'proposed' && MAIN_KEYS.includes(f.key)))
      .map(plainOf)
      .filter((p) => !p.withheld);
    if (!main.length) return [];
    return [`${regionLabel(img, pick)} (${ar ? 'صورة' : 'photo'} ${n + 1})`, ...main.map((p) => `• ${pick(p.line)}`)];
  });
  const compared = pairsOf(data).length > 0;
  const intro = ar
    ? `صور اليوم: ${regions.join('، ')}.${compared ? ' قارنّاها بصور زيارتك السابقة.' : ''}`
    : `Today's photos: ${regions.join(', ')}.${compared ? ' We compared them with your last visit.' : ''}`;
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
  onChanged: () => Promise<unknown> | void;
  onSent: (s: Sent) => void;
  pick: (t: Bi | null | undefined) => string;
}) {
  const { tr, ar, locale } = useTr();
  // The note follows the results until the doctor writes in it; `from` is what it was written from.
  const [own, setOwn] = useState<{ text: string; from: string | null } | null>(
    data.assessment.patientSummary ? { text: data.assessment.patientSummary, from: null } : null,
  );
  const [followUp, setFollowUp] = useState(data.assessment.followUpDate ?? '');
  const [last, setLast] = useState(false);
  const checkRef = useRef<HTMLDivElement>(null);

  const photos = data.images.map((img, n) => ({ img, n, findings: currentFindings(data.findings, img) }));
  const left = data.findings.filter((f) => f.review === 'proposed').length;
  const pairs = pairsOf(data);
  const auto = draftSummary(data, ar, pick);
  const note = own?.text ?? auto;
  const resultsChanged = Boolean(own && own.from !== null && own.from !== auto);

  if (!ready) {
    return (
      <section className="hair-card glass">
        <h3>{tr('3. Check the results', '٣. مراجعة النتائج')}</h3>
        <p className="dim">
          {waiting > 0
            ? tr(`Analysing ${waiting === 1 ? '1 photo' : `${waiting} photos`}… the results appear here when done.`, `جارٍ تحليل ${waiting} صورة… تظهر النتائج هنا عند الانتهاء.`)
            : tr(`${unclear === 1 ? '1 photo is not clear: use it anyway or remove it.' : `${unclear} photos are not clear: use them anyway or remove them.`}`, `${unclear} صورة غير واضحة: استخدمها أو احذفها.`)}
        </p>
      </section>
    );
  }

  return (
    <section className="hair-card glass">
      <div ref={checkRef} style={{ scrollMarginTop: 90 }}>
        <h3>{tr('3. Check the results', '٣. مراجعة النتائج')}</h3>
        <p className="dim hair-small">
          {tr('Look at each result next to the photo and say if it is right. The patient sees only what you checked.', 'انظر إلى كل نتيجة بجانب الصورة وحدد إن كانت صحيحة. لن يرى المريض إلا ما راجعته.')}
        </p>
      </div>
      {photos.map(({ img, n, findings }) =>
        findings.length ? (
          <ResultReview
            key={img.id}
            photo={img}
            title={`${regionLabel(img, pick)} · ${tr('photo', 'صورة')} ${n + 1}`}
            findings={findings}
            detections={data.detections.filter((d) => d.image_id === img.id)}
            onChanged={onChanged}
          />
        ) : null,
      )}
      {pairs.length > 0 && (
        <>
          <p className="dim hair-small">
            {tr('The report also compares these with', 'يقارن التقرير هذه الصور أيضًا بزيارة')} {fmtDate(data.previous!.assessment.date, locale)}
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

      <h3>{tr('4. Prescription', '٤. الروشتة')}</h3>
      <Prescriptions data={data} onChanged={onChanged} />

      <h3>{tr('5. Note and next visit', '٥. الملاحظة والزيارة القادمة')}</h3>
      {left > 0 && own === null ? (
        <p className="dim hair-small">{tr('The note is written for you from the results once you have checked them all. You can then change it.', 'تُكتب الملاحظة تلقائيًا من النتائج بعد مراجعتها كلها، ثم يمكنك تعديلها.')}</p>
      ) : (
        <>
          <Field label={tr('Note to the patient', 'ملاحظة للمريض')}>
            <textarea rows={7} maxLength={4000} value={note} onChange={(e) => setOwn({ text: e.target.value, from: auto })} dir="auto" />
          </Field>
          {own && left === 0 && (
            <p className="hair-row hair-small" style={{ marginTop: 0 }}>
              {resultsChanged && <span className="hair-warn">{tr('A result changed after you wrote this note.', 'تغيّرت نتيجة بعد كتابة هذه الملاحظة.')}</span>}
              <button type="button" className="btn btn-ghost sm" onClick={() => setOwn(null)}>
                <RefreshCw size={14} aria-hidden /> {tr('Write it again from the results', 'إعادة كتابتها من النتائج')}
              </button>
            </p>
          )}
        </>
      )}
      <Field label={tr('Next visit (optional)', 'الزيارة القادمة (اختياري)')}>
        <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
      </Field>

      {left > 0 ? (
        <button
          type="button"
          className="btn btn-ghost hair-big"
          onClick={() => (checkRef.current?.parentElement?.querySelector('.hair-check-now') ?? checkRef.current)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
        >
          <ArrowUp size={16} aria-hidden /> {tr(`Check ${left} more result${left === 1 ? '' : 's'} to send`, `راجع ${left} نتيجة أخرى للإرسال`)}
        </button>
      ) : (
        <button type="button" className="btn btn-primary hair-big" onClick={() => setLast(true)}>
          <Send size={16} aria-hidden /> {tr('Finish and send', 'إنهاء وإرسال')}
        </button>
      )}
      {last && left === 0 && <LastLook data={data} note={note} followUp={followUp} resultsChanged={resultsChanged} onClose={() => setLast(false)} onSent={onSent} onChanged={onChanged} />}
    </section>
  );
}

/** What the patient is about to get, on one screen, before it is sent (a sent text cannot be taken back). */
function LastLook({
  data,
  note,
  followUp,
  resultsChanged,
  onClose,
  onSent,
  onChanged,
}: {
  data: Full;
  note: string;
  followUp: string;
  resultsChanged: boolean;
  onClose: () => void;
  onSent: (s: Sent) => void;
  onChanged: () => Promise<unknown> | void;
}) {
  const { tr, locale } = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kept = data.findings.filter((f) => f.review !== 'rejected').length;
  const rx = data.prescriptions.filter((p) => p.status === 'approved' && p.share);
  const unsigned = data.prescriptions.filter((p) => p.status === 'draft').length;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      onSent(await api<Sent>(`/assessments/${data.assessment.id}/send`, { body: { summary: note, followUpDate: followUp || null, locale } }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      void onChanged();
    }
  };

  return (
    <div className="hair-dialog" role="dialog" aria-modal="true" aria-label={tr('Last look before sending', 'نظرة أخيرة قبل الإرسال')}>
      <div>
        <h2>{tr('Last look before sending', 'نظرة أخيرة قبل الإرسال')}</h2>
        <ul className="hair-final">
          <li>
            <span className="dim hair-small">{tr('Patient', 'المريض')}</span>
            <br />
            <b>{data.patient.name}</b>{' '}
            {data.patient.phone ? <span dir="ltr">{data.patient.phone}</span> : <span className="hair-warn">{tr('No phone, so no text is sent.', 'لا يوجد رقم هاتف، فلن تُرسل رسالة.')}</span>}
          </li>
          <li>
            <span className="dim hair-small">{tr('Report', 'التقرير')}</span>
            <br />
            {tr(`${data.images.length === 1 ? '1 photo' : `${data.images.length} photos`}, ${kept === 1 ? '1 result' : `${kept} results`} you checked`, `${data.images.length} صورة، ${kept} نتيجة راجعتها`)}
          </li>
          <li>
            <span className="dim hair-small">{tr('Prescription', 'الروشتة')}</span>
            <br />
            {rx.length ? rx.map((p) => p.items.map((i) => i.name).filter(Boolean).join(' · ') || p.notes || tr('Signed', 'موقّعة')).join(' | ') : tr('None', 'لا توجد')}
            {unsigned > 0 && <p className="hair-warn hair-small" style={{ margin: 0 }}>{tr('A prescription is not signed yet, so it will not be sent. Go back to sign it.', 'توجد روشتة غير موقّعة ولن تُرسل. ارجع لتوقيعها.')}</p>}
          </li>
          <li>
            <span className="dim hair-small">{tr('Note', 'الملاحظة')}</span>
            {resultsChanged && <span className="hair-warn hair-small"> {tr('A result changed after you wrote it.', 'تغيّرت نتيجة بعد كتابتها.')}</span>}
            {note.trim() ? (
              <p className="hair-final-note" dir="auto">
                {note}
              </p>
            ) : (
              <p style={{ margin: 0 }}>{tr('None', 'لا توجد')}</p>
            )}
          </li>
          <li>
            <span className="dim hair-small">{tr('Next visit', 'الزيارة القادمة')}</span>
            <br />
            {followUp ? fmtDate(followUp, locale) : tr('Not set', 'غير محددة')}
          </li>
        </ul>
        <InlineError error={error} />
        <div className="hair-check-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={send}>
            {busy ? <Loader2 className="hair-spin" size={18} aria-hidden /> : <Send size={18} aria-hidden />} {tr('Send to the patient', 'إرسال للمريض')}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            {tr('Go back', 'رجوع')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** This visit's prescriptions: add one in the Rosheta pop-up; signed ones go into the report. */
function Prescriptions({ data, onChanged }: { data: Full; onChanged: () => Promise<unknown> | void }) {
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
          onSaved={() => void onChanged()}
        />
      )}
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
