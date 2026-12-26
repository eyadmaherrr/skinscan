'use client';

import { Check, Eye, EyeOff, Loader2, Pencil, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { MAIN_KEYS, plainFinding, type PlainFinding } from '@/lib/hair/plain';
import { DINO_ZOOMS, zoomForMm } from '@/lib/hair/scope-scale';
import { api, useTr } from './client';
import ImageViewer, { type Detection } from './ImageViewer';
import { InlineError } from './ui';

/**
 * The doctor checks every result of a photo, one at a time, next to the photo
 * with the computer's marks for that result on it. Nothing reaches the
 * patient without one of three answers: right, changed, or left out. The
 * server refuses to send while any is missing (lib/hair/repo/quick.ts).
 */

type Bi = { en: string; ar: string };
export interface Finding {
  id: string;
  image_id: string | null;
  analysis_id: string | null;
  region: string | null;
  key: string;
  name: Bi;
  ai_value: { display?: Bi } | null;
  value: { display?: string; displayAr?: string } | null;
  confidence: number | null;
  limitations: Bi | null;
  review: 'proposed' | 'accepted' | 'edited' | 'rejected' | 'added';
}
export interface ReviewPhoto {
  id: string;
  width: number;
  height: number;
  fieldOfViewMm: number | null;
  analysis: { id: string; refused: boolean; forced: boolean } | null;
}

export function valueText(f: Finding): Bi {
  if (f.value?.display) return { en: f.value.display, ar: f.value.displayAr || f.value.display };
  const d = f.ai_value?.display;
  return { en: d?.en ?? '', ar: d?.ar || d?.en || '' };
}

export const plainOf = (f: Finding): PlainFinding => plainFinding({ key: f.key, name: f.name, value: valueText(f) });

/** Results in the order a patient reads them. */
export function inOrder(list: Finding[]): Finding[] {
  const rank = (f: Finding) => (MAIN_KEYS.includes(f.key) ? MAIN_KEYS.indexOf(f.key) : MAIN_KEYS.length);
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/** Results of this photo's latest measurement; ones replaced by a newer measurement are history. */
export function currentFindings(all: Finding[], photo: ReviewPhoto): Finding[] {
  return inOrder(all.filter((f) => f.image_id === photo.id && (f.review !== 'rejected' || !f.analysis_id || f.analysis_id === photo.analysis?.id)));
}

/** The marks that show how a result was reached. */
function marksFor(key: string, all: Detection[]): Detection[] {
  switch (key) {
    case 'thin_shaft_share':
      return all.filter((d) => d.kind === 'shaft' && d.attrs.category === 'thin');
    case 'visible_hair_count':
    case 'hair_density_cm2':
    case 'hair_coverage':
    case 'shaft_thickness':
    case 'shaft_thickness_variation':
      return all.filter((d) => d.kind === 'shaft');
    case 'follicular_units':
      return all.filter((d) => d.kind === 'unit');
    case 'openings_without_hair':
      return all.filter((d) => d.kind === 'follicle' && d.attrs.withHair === false && d.attrs.type === 'dark');
    case 'yellow_dot_like':
      return all.filter((d) => d.kind === 'follicle' && d.attrs.type === 'yellow');
    case 'scaling':
      return all.filter((d) => d.kind === 'finding' && String(d.attrs.finding).endsWith('scale'));
    case 'reduced_coverage_areas':
      return all.filter((d) => d.kind === 'finding' && d.attrs.finding === 'reduced_coverage');
    default:
      return [];
  }
}

/** Under this the computer is not sure of itself, and says so. */
const UNSURE_BELOW = 0.4;

export default function ResultReview({
  photo,
  title,
  findings,
  detections,
  onChanged,
}: {
  photo: ReviewPhoto;
  title: string;
  findings: Finding[];
  detections: Detection[];
  onChanged: () => Promise<unknown> | void;
}) {
  const { tr, pick } = useTr();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [marks, setMarks] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const left = findings.filter((f) => f.review === 'proposed');
  const extrasLeft = left.filter((f) => !MAIN_KEYS.includes(f.key));
  // The one the doctor opened, else the next one to check.
  const active = findings.find((f) => f.id === openId) ?? left[0] ?? null;
  const shownMarks = active && marks ? marksFor(active.key, detections) : [];
  const hasMarks = active ? marksFor(active.key, detections).length > 0 : false;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setOpenId(null);
      setEditing(null);
    } catch (e) {
      setError((e as Error).message);
    }
    await onChanged();
    setBusy(false);
  };
  const decide = (f: Finding, body: { review: string; value?: string }) => run(() => api(`/findings/${f.id}`, { method: 'PATCH', body }));

  return (
    <div className="hair-card flat hair-check">
      <div className="hair-row between">
        <b>{title}</b>
        {left.length ? (
          <span className="hair-badge warn">{tr(`${left.length} left to check`, `باقي ${left.length} للمراجعة`)}</span>
        ) : (
          <span className="hair-badge ok">
            <Check size={12} aria-hidden /> {tr('All checked', 'تمت المراجعة')}
          </span>
        )}
      </div>

      <ImageViewer imageId={photo.id} width={photo.width} height={photo.height} detections={shownMarks} inPage />
      {hasMarks && (
        <button type="button" className="btn btn-ghost sm" onClick={() => setMarks(!marks)}>
          {marks ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}{' '}
          {marks ? tr('Hide the computer’s marks', 'إخفاء علامات الكمبيوتر') : tr('Show the computer’s marks', 'إظهار علامات الكمبيوتر')}
        </button>
      )}
      <PhotoScale key={photo.fieldOfViewMm ?? 'none'} photo={photo} reviewed={findings.some((f) => f.review !== 'proposed')} busy={busy} run={run} />

      <ul className="hair-check-list">
        {findings.map((f) => {
          const p = plainOf(f);
          const isActive = active?.id === f.id;
          const out = f.review === 'rejected';
          if (!isActive) {
            return (
              <li key={f.id}>
                <button type="button" className={`hair-check-row${out ? ' out' : ''}`} disabled={busy} onClick={() => { setOpenId(f.id); setEditing(null); }}>
                  <span className={`hair-check-dot ${f.review === 'proposed' ? '' : out ? 'out' : 'ok'}`} aria-hidden>
                    {f.review === 'proposed' ? '' : out ? <X size={13} /> : <Check size={13} />}
                  </span>
                  <span>
                    <b>{pick(p.title)}</b>
                    <span className="dim hair-small">{out ? tr('Left out of the report', 'لن تظهر في التقرير') : pick(p.line)}</span>
                  </span>
                </button>
              </li>
            );
          }
          return (
            <li key={f.id} className="hair-check-now">
              <div className="hair-row between">
                <b>{pick(p.title)}</b>
                {p.big && (
                  <span className="hair-plain-big">
                    <b>{pick(p.big)}</b> {p.unit && <span className="dim">{pick(p.unit)}</span>}
                  </span>
                )}
              </div>
              {editing === f.id ? (
                <EditText initial={pick(p.line)} busy={busy} onCancel={() => setEditing(null)} onSave={(value) => decide(f, { review: 'edited', value })} />
              ) : (
                <>
                  <p className="hair-check-line" dir="auto">
                    {pick(p.line)}
                  </p>
                  {f.review === 'proposed' && f.confidence !== null && f.confidence < UNSURE_BELOW && !p.withheld && (
                    <p className="hair-warn hair-small">{tr('The computer is not sure about this one. Compare it with the photo.', 'الكمبيوتر غير متأكد من هذه النتيجة. قارنها بالصورة.')}</p>
                  )}
                  {f.limitations && (
                    <details className="hair-small">
                      <summary className="dim">{tr('What can make it wrong', 'ما الذي قد يجعلها خاطئة')}</summary>
                      <p className="dim">{pick(f.limitations)}</p>
                    </details>
                  )}
                  <div className="hair-check-actions">
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => decide(f, { review: 'accepted' })}>
                      {busy ? <Loader2 className="hair-spin" size={18} aria-hidden /> : out ? <Undo2 size={18} aria-hidden /> : <Check size={18} aria-hidden />}{' '}
                      {out ? tr('Put it back', 'إرجاعها') : tr('Right', 'صحيح')}
                    </button>
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setEditing(f.id)}>
                      <Pencil size={18} aria-hidden /> {tr('Change', 'تعديل')}
                    </button>
                    {!out && (
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => decide(f, { review: 'rejected' })}>
                        <X size={18} aria-hidden /> {tr('Leave out', 'لا تُظهرها')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {extrasLeft.length > 1 && left.length === extrasLeft.length && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() =>
            run(async () => {
              for (const f of extrasLeft) await api(`/findings/${f.id}`, { method: 'PATCH', body: { review: 'rejected' } });
            })
          }
        >
          <X size={16} aria-hidden /> {tr(`Leave out the ${extrasLeft.length} extra results`, `لا تُظهر النتائج الإضافية (${extrasLeft.length})`)}
        </button>
      )}
      <InlineError error={error} />
    </div>
  );
}

function EditText({ initial, busy, onSave, onCancel }: { initial: string; busy: boolean; onSave: (v: string) => void; onCancel: () => void }) {
  const { tr } = useTr();
  const [value, setValue] = useState(initial);
  return (
    <>
      <textarea rows={3} maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} dir="auto" autoFocus aria-label={tr('Result', 'النتيجة')} style={{ width: '100%', marginTop: 8 }} />
      <p className="dim hair-small">{tr('The patient reads exactly what you write here.', 'يقرأ المريض ما تكتبه هنا كما هو.')}</p>
      <div className="hair-check-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !value.trim() || value.trim() === initial.trim()} onClick={() => onSave(value.trim())}>
          <Check size={18} aria-hidden /> {tr('Save', 'حفظ')}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
          {tr('Cancel', 'إلغاء')}
        </button>
      </div>
    </>
  );
}

/** How wide the photographed area is: gives micrometres and hairs per cm² instead of photo pixels. */
function PhotoScale({ photo, reviewed, busy, run }: { photo: ReviewPhoto; reviewed: boolean; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { tr } = useTr();
  const mm = photo.fieldOfViewMm;
  const zoom = zoomForMm(mm);
  const [other, setOther] = useState(mm !== null && zoom === null);
  const [text, setText] = useState(mm !== null && zoom === null ? String(mm) : '');
  const typed = Number(text.replace(',', '.'));

  const save = (next: number | null) => {
    if (next === mm) return;
    if (reviewed && !window.confirm(tr('The photo will be measured again, and you will need to check its results again. Continue?', 'ستُقاس الصورة من جديد وستحتاج إلى مراجعة نتائجها مرة أخرى. هل تكمل؟'))) return;
    void run(async () => {
      await api(`/images/${photo.id}`, { method: 'PATCH', body: { fieldOfViewMm: next } });
      await api(`/images/${photo.id}/analyse`, { body: photo.analysis?.forced ? { overrideReason: 'Doctor chose to use it (quick report)' } : {} });
    });
  };

  return (
    <div className="hair-row hair-small hair-check-scale">
      <label className="hair-row" style={{ gap: 6 }}>
        {tr('Microscope zoom', 'تكبير الميكروسكوب')}
        <select
          value={other ? 'other' : zoom ?? 'none'}
          disabled={busy}
          onChange={(e) => {
            const v = e.target.value;
            setOther(v === 'other');
            if (v !== 'other') save(DINO_ZOOMS.find((z) => String(z.zoom) === v)?.mm ?? null);
          }}
        >
          <option value="none">{tr('Not set', 'غير محدد')}</option>
          {DINO_ZOOMS.map((z) => (
            <option key={z.zoom} value={z.zoom}>
              Dino-Lite {z.zoom}×
            </option>
          ))}
          <option value="other">{tr('Other (width in mm)', 'آخر (العرض بالملليمتر)')}</option>
        </select>
      </label>
      {other && (
        <span className="hair-row" style={{ gap: 6 }}>
          <input inputMode="decimal" dir="ltr" value={text} onChange={(e) => setText(e.target.value)} style={{ width: 80 }} aria-label={tr('Width of the photo in mm', 'عرض الصورة بالملليمتر')} />
          <button type="button" className="btn btn-ghost sm" disabled={busy || !(typed >= 1 && typed <= 200)} onClick={() => save(typed)}>
            {tr('Use', 'استخدام')}
          </button>
        </span>
      )}
      <span className="dim">
        {mm
          ? tr(`This photo is about ${mm} mm wide. If that is wrong, thickness and density are wrong too.`, `عرض هذه الصورة نحو ${mm} مم. إذا كان خطأ فالسُمك والكثافة خطأ أيضًا.`)
          : tr('Without it, thickness is in photo pixels and there is no density.', 'بدونه يكون السُمك بالبكسل ولا تُحسب الكثافة.')}
      </span>
    </div>
  );
}
