'use client';

import { Loader2, PenLine, Plus, Save, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, useTr } from './client';
import RoshetaSheet from './RoshetaSheet';
import { Field, InlineError } from './ui';

/**
 * The prescription pop-up in New report: write a Rosheta prescription next
 * to the clinic's sheet, then sign it. Signing approves it — it is written
 * into Rosheta with Dr. Maher's e-signature (lib/hair/repo/prescriptions.ts)
 * and goes into this visit's report. Accounts that may not sign (ADR-022)
 * save a draft for Dr. Maher to sign.
 */

interface Line {
  name: string;
  directions: string;
}
export interface DraftRx {
  id: string;
  items: {
    name: string;
    dosage: string;
    frequency: string;
    duration: string;
    instructions: string;
  }[];
  diagnosis: string | null;
  notes: string | null;
}

const MAX_LINES = 10;
const EMPTY: Line = { name: '', directions: '' };

/** A draft written in the detailed screens has its directions in parts; the pop-up has one line, as Rosheta does. */
function toLines(draft: DraftRx | null): Line[] {
  if (!draft?.items.length) return [{ ...EMPTY }];
  return draft.items.map((i) => ({
    name: i.name,
    directions: [i.dosage, i.frequency, i.duration, i.instructions].filter(Boolean).join(', '),
  }));
}

function ageFrom(birthYear: number | null): string | null {
  if (!birthYear) return null;
  const age = new Date().getUTCFullYear() - birthYear;
  return age > 0 && age < 130 ? String(age) : null;
}

export default function RoshetaDialog({
  patient,
  assessmentId,
  draft,
  onClose,
  onSaved,
}: {
  patient: { id: string; name: string; birthYear: number | null };
  assessmentId: string;
  draft: DraftRx | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { tr } = useTr();
  const [lines, setLines] = useState<Line[]>(() => toLines(draft));
  const [diagnosis, setDiagnosis] = useState(draft?.diagnosis ?? '');
  const [notes, setNotes] = useState(draft?.notes ?? '');
  const [signing, setSigning] = useState<{
    canSign: boolean;
    signature: string | null;
  } | null>(null);
  const [busy, setBusy] = useState<'sign' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overflow, setOverflow] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [now] = useState(() => new Date().toISOString());

  useEffect(() => {
    api<{ canSign: boolean; signature: string | null }>('/prescriptions/signing').then(setSigning, () => setSigning({ canSign: false, signature: null }));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const filled = lines.filter((l) => l.name.trim());
  const sheetItems = filled.map((l) => ({
    name: l.name.trim(),
    directions: l.directions.trim(),
  }));
  const canSign = Boolean(signing?.canSign && signing.signature);

  // Rosheta refuses writing that runs off the sheet; so does the pop-up.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el) setOverflow(el.scrollHeight > el.clientHeight + 1);
  }, [lines, notes, canSign]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((cur) => cur.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const body = () => {
    const text = [diagnosis, notes, ...filled.map((l) => `${l.name} ${l.directions}`)].join(' ');
    return {
      items: filled.map((l) => ({
        name: l.name.trim(),
        dosage: '',
        frequency: '',
        duration: '',
        instructions: l.directions.trim(),
      })),
      diagnosis: diagnosis.trim() || null,
      notes: notes.trim() || null,
      language: /[؀-ۿ]/.test(text) ? 'ar' : 'en',
    };
  };

  const saveDraft = async (): Promise<string> => {
    if (draft) {
      await api(`/prescriptions/${draft.id}`, {
        method: 'PATCH',
        body: body(),
      });
      return draft.id;
    }
    const { prescription } = await api<{ prescription: { id: string } }>('/prescriptions', { body: { patientId: patient.id, assessmentId, ...body() } });
    return prescription.id;
  };

  const run = async (kind: 'sign' | 'save') => {
    setBusy(kind);
    setError(null);
    let id: string | null = draft?.id ?? null;
    try {
      id = await saveDraft();
      if (kind === 'sign') await api(`/prescriptions/${id}/approve`, { body: {} });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      // A new draft was saved even if signing failed: keep it, so nothing typed is lost.
      if (id && !draft) onSaved();
    } finally {
      setBusy(null);
    }
  };

  const empty = filled.length === 0 && !notes.trim();

  return (
    <div className="hair-dialog" role="dialog" aria-modal="true" aria-labelledby="hair-rx-title" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="hair-rx-dialog">
        <div className="hair-row between">
          <h2 id="hair-rx-title">{tr('Prescription (Rosheta)', 'روشتة')}</h2>
          <button type="button" className="btn btn-ghost sm" onClick={onClose} disabled={Boolean(busy)} aria-label={tr('Close', 'إغلاق')}>
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="hair-rx-grid">
          <div>
            <p className="dim hair-small">
              {tr('For', 'للمريض')}: <b>{patient.name}</b>
              {ageFrom(patient.birthYear) && ` · ${ageFrom(patient.birthYear)} ${tr('years', 'سنة')}`}
            </p>
            <Field label={tr('Diagnosis', 'التشخيص')}>
              <input maxLength={200} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} dir="auto" />
            </Field>
            <p className="hair-small" style={{ margin: '10px 0 6px' }}>
              <b>{tr('Medicines', 'الأدوية')}</b>
            </p>
            {lines.map((line, i) => (
              <MedicineLine
                key={i}
                n={i + 1}
                line={line}
                onChange={(patch) => setLine(i, patch)}
                onRemove={lines.length > 1 ? () => setLines((cur) => cur.filter((_, j) => j !== i)) : null}
              />
            ))}
            {lines.length < MAX_LINES && (
              <button type="button" className="btn btn-ghost sm" onClick={() => setLines((cur) => [...cur, { ...EMPTY }])}>
                <Plus size={14} aria-hidden /> {tr('Add a medicine', 'إضافة دواء')}
              </button>
            )}
            <Field label={tr('Notes (optional)', 'ملاحظات (اختياري)')}>
              <textarea rows={3} maxLength={400} value={notes} onChange={(e) => setNotes(e.target.value)} dir="auto" />
            </Field>

            {signing && !signing.canSign && (
              <p className="hair-warn hair-small">
                {tr(
                  'Only Dr. Maher’s prescription accounts can sign. Save it as a draft: it waits in this visit for him to sign.',
                  'التوقيع متاح لحسابات روشتة الخاصة بد. ماهر فقط. احفظها كمسودة لتنتظر توقيعه في هذه الزيارة.',
                )}
              </p>
            )}
            {signing?.canSign && !signing.signature && (
              <p className="hair-warn hair-small">
                {tr('Dr. Maher has not drawn his e-signature on Rosheta yet. ', 'لم يرسم د. ماهر توقيعه الإلكتروني في روشتة بعد. ')}
                <a href="https://rosheta.drmahermahmoud.com" target="_blank" rel="noopener noreferrer">
                  {tr('Open Rosheta', 'افتح روشتة')}
                </a>
              </p>
            )}
            {overflow && (
              <p className="hair-warn hair-small">
                {tr('This no longer fits on one sheet. Shorten it or split it into two prescriptions.', 'لم تعد تتسع في ورقة واحدة. اختصرها أو قسّمها إلى روشتتين.')}
              </p>
            )}
            <InlineError error={error} />
            <div className="hair-row end" style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-ghost" disabled={Boolean(busy) || empty} onClick={() => run('save')}>
                {busy === 'save' ? <Loader2 className="hair-spin" size={16} aria-hidden /> : <Save size={16} aria-hidden />} {tr('Save draft', 'حفظ كمسودة')}
              </button>
              {canSign && (
                <button type="button" className="btn btn-primary" disabled={Boolean(busy) || empty || overflow} onClick={() => run('sign')}>
                  {busy === 'sign' ? <Loader2 className="hair-spin" size={16} aria-hidden /> : <PenLine size={16} aria-hidden />}{' '}
                  {tr('Sign and add to report', 'توقيع وإضافة للتقرير')}
                </button>
              )}
            </div>
            {canSign && (
              <p className="dim hair-small">
                {tr(
                  'Signing saves it to Rosheta with Dr. Maher’s e-signature. It cannot be changed afterwards, only withdrawn.',
                  'التوقيع يحفظها في روشتة بتوقيع د. ماهر الإلكتروني. لا يمكن تعديلها بعد ذلك، يمكن سحبها فقط.',
                )}
              </p>
            )}
          </div>
          <div className="hair-rx-sheet-wrap">
            <RoshetaSheet
              bodyRef={bodyRef}
              data={{
                patientName: patient.name,
                patientAge: ageFrom(patient.birthYear),
                diagnosis: diagnosis.trim() || null,
                items: sheetItems,
                notes: notes.trim() || null,
                createdAt: now,
              }}
              signature={
                canSign
                  ? {
                      dataUrl: signing!.signature,
                      signedAt: now,
                      checkCode: null,
                    }
                  : null
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** One medicine: name with the clinic's past medicines suggested as you type, and how to use it. */
function MedicineLine({ n, line, onChange, onRemove }: { n: number; line: Line; onChange: (patch: Partial<Line>) => void; onRemove: (() => void) | null }) {
  const { tr } = useTr();
  const [suggestions, setSuggestions] = useState<Line[]>([]);
  const [open, setOpen] = useState(false);
  const typed = useRef('');

  const lookup = (q: string) => {
    typed.current = q;
    if (q.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    window.setTimeout(() => {
      if (typed.current !== q) return;
      api<{ medicines: Line[] }>(`/prescriptions/medicines?q=${encodeURIComponent(q.trim())}`).then(
        (r) => typed.current === q && setSuggestions(r.medicines.filter((m) => m.name.toLowerCase() !== q.trim().toLowerCase())),
        () => setSuggestions([]),
      );
    }, 200);
  };

  return (
    <div className="hair-rx-line">
      <span className="hair-rx-num">{n}.</span>
      <div className="hair-rx-line-fields">
        <div className="hair-rx-med">
          <input
            value={line.name}
            maxLength={120}
            dir="auto"
            placeholder={tr('Medicine', 'الدواء')}
            aria-label={tr(`Medicine ${n}`, `الدواء ${n}`)}
            autoComplete="off"
            onChange={(e) => {
              onChange({ name: e.target.value });
              lookup(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          />
          {open && suggestions.length > 0 && (
            <ul className="hair-rx-suggest" role="listbox">
              {suggestions.map((m) => (
                <li key={m.name}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange({
                        name: m.name,
                        directions: line.directions.trim() ? line.directions : m.directions,
                      });
                      setSuggestions([]);
                      setOpen(false);
                    }}
                  >
                    <b dir="auto">{m.name}</b>
                    {m.directions && <small dir="auto">{m.directions}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <input
          value={line.directions}
          maxLength={240}
          dir="auto"
          placeholder={tr('How to use it (dose, how often, how long)', 'طريقة الاستخدام (الجرعة، كم مرة، لمدة كم)')}
          aria-label={tr(`How to use medicine ${n}`, `طريقة استخدام الدواء ${n}`)}
          onChange={(e) => onChange({ directions: e.target.value })}
        />
      </div>
      {onRemove ? (
        <button type="button" className="btn btn-ghost sm" onClick={onRemove} aria-label={tr(`Remove medicine ${n}`, `حذف الدواء ${n}`)}>
          <X size={14} aria-hidden />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
