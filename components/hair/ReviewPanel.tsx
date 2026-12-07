'use client';

import { Check, Crop, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { regionName } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, useTr } from './client';
import { CropDialog } from './CapturePanel';
import ImageViewer, { LAYER_COLORS, type AddMode, type Detection, type Layer } from './ImageViewer';
import { Empty, Field, InlineError } from './ui';

type Bi = { en: string; ar: string };
export interface ReviewImage {
  id: string;
  region: string;
  customRegion: string | null;
  width: number;
  height: number;
  rotation: number;
  fieldOfViewMm: number | null;
  capturedAt: string;
  treatmentMonth: number | null;
  label: string | null;
  doctorNote: string | null;
  source: string;
  quality: { ok: boolean; score: number; checks: { key: string; status: 'pass' | 'warn' | 'fail'; message: Bi }[] } | null;
  qualityOk: boolean | null;
  qualityOverride: string | null;
  reviewStatus: string;
  share: boolean;
  analysis: { id: string; status: string; engine: string; error: string | null; refused: boolean; forced: boolean; scale: { mmPerPx: number | null; basis: Bi } | null; limitations: Bi[] } | null;
}
export interface FindingRow {
  id: string;
  image_id: string | null;
  region: string | null;
  key: string;
  name: Bi;
  kind: string;
  ai_value: { value: number | string | null; unit: string | null; display: Bi; evidence?: string[] } | null;
  value: { display: string; displayAr?: string } | null;
  confidence: number | null;
  limitations: Bi | null;
  origin: 'ai' | 'doctor';
  review: 'proposed' | 'accepted' | 'edited' | 'rejected' | 'added';
  note: string | null;
  share: boolean;
}

const LAYERS: { key: Layer; en: string; ar: string; color: string }[] = [
  { key: 'follicle', en: 'Follicle openings', ar: 'فتحات البصيلات', color: LAYER_COLORS['follicle-dark'] },
  { key: 'shaft', en: 'Hair shafts', ar: 'سيقان الشعر', color: LAYER_COLORS['shaft-intermediate'] },
  { key: 'unit', en: 'Follicular units', ar: 'الوحدات الجرابية', color: LAYER_COLORS.unit },
  { key: 'finding', en: 'Areas', ar: 'المناطق', color: LAYER_COLORS.finding },
  { key: 'annotation', en: 'Notes', ar: 'ملاحظات', color: LAYER_COLORS.annotation },
];

export default function ReviewPanel({
  assessmentId,
  images,
  detections,
  findings,
  locked,
  onChanged,
}: {
  assessmentId: string;
  images: ReviewImage[];
  detections: (Detection & { image_id: string })[];
  findings: FindingRow[];
  locked: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const { tr, pick, locale } = useTr();
  const [imageId, setImageId] = useState<string | null>(images[0]?.id ?? null);
  const image = images.find((i) => i.id === imageId) ?? images[0] ?? null;
  const [layers, setLayers] = useState<Set<Layer>>(new Set(['follicle', 'shaft', 'unit', 'finding', 'annotation']));
  const [selected, setSelected] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<AddMode>('none');
  const [focus, setFocus] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [override, setOverride] = useState('');
  const [crop, setCrop] = useState(false);

  const imageDetections = useMemo(() => detections.filter((d) => d.image_id === image?.id), [detections, image]);
  const imageFindings = findings.filter((f) => f.image_id === image?.id);
  const generalFindings = findings.filter((f) => !f.image_id);
  const highlight = useMemo(() => {
    const f = findings.find((x) => x.id === focus);
    return new Set(f?.ai_value?.evidence ?? []);
  }, [focus, findings]);
  const sel = imageDetections.find((d) => d.id === selected) ?? null;
  const pending = findings.filter((f) => f.review === 'proposed').length;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!image) return <Empty>{tr('Upload or capture images first.', 'ارفع الصور أو التقطها أولاً.')}</Empty>;

  const analysed = image.analysis?.status === 'completed';
  const refused = image.analysis?.status === 'refused';
  const counts = {
    follicle: imageDetections.filter((d) => d.kind === 'follicle').length,
    shaft: imageDetections.filter((d) => d.kind === 'shaft').length,
    unit: imageDetections.filter((d) => d.kind === 'unit').length,
    finding: imageDetections.filter((d) => d.kind === 'finding').length,
    annotation: imageDetections.filter((d) => d.kind === 'annotation').length,
  };

  return (
    <>
      <div className="hair-tiles" style={{ marginBottom: 12 }}>
        {images.map((i) => (
          <button key={i.id} type="button" className={`hair-tile${i.id === image.id ? ' on' : ''}`} onClick={() => { setImageId(i.id); setSelected(null); setFocus(null); setAddMode('none'); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mediaUrl(i.id, 'thumb')} alt="" loading="lazy" />
            <span className="flag">
              {i.analysis?.status === 'completed' ? (
                <span className="hair-badge ok">{tr('analysed', 'محلّلة')}</span>
              ) : i.analysis?.status === 'refused' ? (
                <span className="hair-badge bad">{tr('retake?', 'إعادة؟')}</span>
              ) : (
                <span className="hair-badge">{tr('not analysed', 'غير محلّلة')}</span>
              )}
            </span>
            <span className="meta">
              <b>{regionName(i.region, i.customRegion, locale)}</b>
              <span className="dim">{i.label || fmtDate(i.capturedAt, locale)}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="hair-grid side">
        <div>
          <div className="hair-toggles" role="group" aria-label={tr('Overlay layers', 'طبقات التراكب')}>
            {LAYERS.map((l) => (
              <button
                key={l.key}
                type="button"
                className="hair-chip"
                aria-pressed={layers.has(l.key)}
                onClick={() => setLayers((cur) => {
                  const next = new Set(cur);
                  if (next.has(l.key)) next.delete(l.key);
                  else next.add(l.key);
                  return next;
                })}
              >
                <span className="dot" style={{ background: l.color }} /> {tr(l.en, l.ar)} ({counts[l.key]})
              </button>
            ))}
            <button type="button" className="hair-chip" aria-pressed={layers.size === 0} onClick={() => setLayers(layers.size ? new Set() : new Set(LAYERS.map((l) => l.key)))}>
              {layers.size ? tr('Hide all', 'إخفاء الكل') : tr('Show all', 'إظهار الكل')}
            </button>
          </div>
          <ImageViewer
            key={image.id}
            imageId={image.id}
            width={image.width}
            height={image.height}
            detections={imageDetections}
            layers={layers}
            highlight={highlight}
            selected={selected}
            onSelect={setSelected}
            addMode={locked ? 'none' : addMode}
            onAdd={(kind, geometry) =>
              run('add', () => api(`/images/${image.id}/detections`, { body: { kind, geometry, attrs: kind === 'shaft' ? { category: 'doctor' } : {} } }))
            }
            tall
            caption={`${regionName(image.region, image.customRegion, locale)}${image.fieldOfViewMm ? ` · ${image.fieldOfViewMm} mm` : ''}`}
          />
          <p className="dim hair-small">
            {tr('Legend: shafts orange = thin, yellow = intermediate, green = thick (relative or µm); openings red = dark dot, gold = yellow dot, purple = no hair; dashed cyan = doctor correction.', 'المفتاح: السيقان برتقالي = رفيع، أصفر = متوسط، أخضر = سميك؛ الفتحات أحمر = نقطة داكنة، ذهبي = نقطة صفراء، بنفسجي = بلا شعر؛ السماوي المتقطع = تصحيح الطبيب.')}
          </p>

          {!locked && analysed && (
            <div className="hair-card flat">
              <h3>{tr('Correct the overlay', 'تصحيح التراكب')}</h3>
              <div className="hair-toggles">
                {(['none', 'follicle', 'shaft', 'unit', 'annotation'] as AddMode[]).map((m) => (
                  <button key={m} type="button" className="hair-chip" aria-pressed={addMode === m} onClick={() => setAddMode(m)}>
                    {m === 'none'
                      ? tr('Select', 'تحديد')
                      : m === 'follicle'
                        ? tr('+ Opening', '+ فتحة')
                        : m === 'shaft'
                          ? tr('+ Hair (click points)', '+ شعرة (انقر النقاط)')
                          : m === 'unit'
                            ? tr('+ Unit', '+ وحدة')
                            : tr('+ Note', '+ ملاحظة')}
                  </button>
                ))}
              </div>
              {sel ? (
                <div className="hair-row between">
                  <span className="hair-small">
                    {sel.kind} · {sel.origin === 'ai' ? `AI ${Math.round((sel.confidence ?? 0) * 100)}%` : tr('doctor', 'الطبيب')}
                    {sel.attrs.widthUm ? ` · ${sel.attrs.widthUm} µm` : sel.attrs.widthPx ? ` · ${sel.attrs.widthPx}px` : ''}
                    {sel.attrs.hairs ? ` · ${sel.attrs.hairs} ${tr('hairs', 'شعرات')}` : ''}
                  </span>
                  <span className="hair-row">
                    {sel.kind === 'unit' && (
                      <select
                        aria-label={tr('Hairs in unit', 'عدد الشعر في الوحدة')}
                        value={String(sel.attrs.hairs ?? '')}
                        onChange={(e) => run('edit', () => api(`/detections/${sel.id}`, { method: 'PATCH', body: { attrs: { hairs: Number(e.target.value) } } }))}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    )}
                    {sel.kind === 'annotation' && (
                      <button type="button" className="btn btn-ghost sm" onClick={() => {
                        const label = window.prompt(tr('Note text', 'نص الملاحظة'), String(sel.attrs.label ?? ''));
                        if (label !== null) void run('edit', () => api(`/detections/${sel.id}`, { method: 'PATCH', body: { attrs: { label: label.slice(0, 80) } } }));
                      }}>
                        <Pencil size={14} aria-hidden /> {tr('Text', 'النص')}
                      </button>
                    )}
                    <button type="button" className="btn btn-danger sm" onClick={() => run('del', async () => { await api(`/detections/${sel.id}`, { method: 'DELETE' }); setSelected(null); })}>
                      <Trash2 size={14} aria-hidden /> {sel.origin === 'ai' ? tr('Reject', 'رفض') : tr('Delete', 'حذف')}
                    </button>
                  </span>
                </div>
              ) : (
                <p className="dim hair-small">{tr('Click an overlay item to select it. AI items are never changed: a correction is saved as the doctor’s version.', 'انقر على عنصر لتحديده. لا تُعدّل عناصر الذكاء الاصطناعي: يُحفظ التصحيح كنسخة الطبيب.')}</p>
              )}
            </div>
          )}
        </div>

        <aside>
          <section className="hair-card glass">
            <div className="hair-row between">
              <h3>{tr('Image', 'الصورة')}</h3>
              {!locked && (
                <span className="hair-row">
                  <button type="button" className="btn btn-ghost sm" onClick={() => setCrop(true)}>
                    <Crop size={14} aria-hidden /> {tr('Crop/rotate', 'قص/تدوير')}
                  </button>
                  <button type="button" className="btn btn-danger sm" onClick={() => window.confirm(tr('Remove this image from the assessment? It stays in the audit history.', 'إزالة هذه الصورة من التقييم؟ تبقى في سجل التدقيق.')) && run('delete', () => api(`/images/${image.id}`, { method: 'DELETE' }))}>
                    <Trash2 size={14} aria-hidden />
                  </button>
                </span>
              )}
            </div>
            <ImageDetails image={image} locked={locked} onSave={(body) => run('save', () => api(`/images/${image.id}`, { method: 'PATCH', body }))} />
            <label className="hair-row hair-small">
              <input type="checkbox" checked={image.share} onChange={(e) => run('share', () => api(`/images/${image.id}`, { method: 'PATCH', body: { share: e.target.checked } }))} />
              {tr('Include this snapshot in the patient report', 'تضمين هذه اللقطة في تقرير المريض')}
            </label>
          </section>

          <section className="hair-card glass">
            <h3>{tr('Quality and analysis', 'الجودة والتحليل')}</h3>
            {image.quality && (
              <ul className="hair-quality">
                {image.quality.checks.map((c) => (
                  <li key={c.key} className={c.status}>
                    {c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✗'} {pick(c.message)}
                  </li>
                ))}
              </ul>
            )}
            {image.analysis ? (
              <p className="dim hair-small">
                {image.analysis.engine} · {image.analysis.status}
                {image.analysis.forced ? ` · ${tr('analysed despite quality (override)', 'حُلّلت رغم الجودة (تجاوز)')}` : ''}
              </p>
            ) : (
              <p className="dim hair-small">{tr('Not analysed yet.', 'لم تُحلل بعد.')}</p>
            )}
            {image.analysis?.scale && <p className="hair-small">{pick(image.analysis.scale.basis)}</p>}
            {refused && (
              <div className="hair-warn">
                <p>{tr('The quality gate refused this image. Retake it if you can. To analyse anyway, give a reason (recorded).', 'رفضت بوابة الجودة هذه الصورة. أعد التصوير إن أمكن. للتحليل رغم ذلك، اذكر السبب (يُسجّل).')}</p>
                {!locked && (
                  <div className="hair-row">
                    <input value={override} maxLength={300} onChange={(e) => setOverride(e.target.value)} placeholder={tr('Reason, e.g. patient cannot return', 'السبب، مثل: المريض لا يستطيع العودة')} style={{ flex: 1 }} />
                    <button type="button" className="btn btn-ghost sm" disabled={!override.trim() || Boolean(busy)} onClick={() => run('analyse', () => api(`/images/${image.id}/analyse`, { body: { overrideReason: override.trim() } }))}>
                      {tr('Analyse anyway', 'حلّل رغم ذلك')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {!locked && (
              <button type="button" className="btn btn-primary sm" disabled={Boolean(busy)} onClick={() => run('analyse', () => api(`/images/${image.id}/analyse`, { body: {} }))}>
                <Play size={14} aria-hidden /> {busy === 'analyse' ? tr('Analysing…', 'جارٍ التحليل…') : analysed ? tr('Analyse again', 'إعادة التحليل') : tr('Run AI analysis', 'تشغيل التحليل الذكي')}
              </button>
            )}
            {image.analysis?.limitations?.length ? (
              <details className="hair-small" style={{ marginTop: 8 }}>
                <summary>{tr('Limitations of this analysis', 'حدود هذا التحليل')}</summary>
                <ul>
                  {image.analysis.limitations.map((l, i) => (
                    <li key={i}>{pick(l)}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
          <InlineError error={error} />
        </aside>
      </div>

      <section className="hair-card glass">
        <div className="hair-row between">
          <h2>{tr('Findings to review', 'النتائج للمراجعة')}</h2>
          {!locked && pending > 0 && (
            <button type="button" className="btn btn-ghost sm" disabled={Boolean(busy)} onClick={() => window.confirm(tr(`Accept the ${pending} remaining AI proposals as they are?`, `قبول ${pending} من مقترحات الذكاء الاصطناعي المتبقية كما هي؟`)) && run('all', () => api(`/assessments/${assessmentId}/accept-remaining`, { body: {} }))}>
              <Check size={14} aria-hidden /> {tr('Accept all remaining', 'قبول كل المتبقي')} ({pending})
            </button>
          )}
        </div>
        <p className="dim hair-small">
          {tr(
            'AI values are proposals for the doctor, not a diagnosis. Accept, edit or reject each. Rejected and AI-only values are never shown to the patient.',
            'قيم الذكاء الاصطناعي مقترحات للطبيب وليست تشخيصاً. اقبل أو عدّل أو ارفض كل منها. القيم المرفوضة لا تظهر للمريض أبداً.',
          )}
        </p>
        {imageFindings.length === 0 && generalFindings.length === 0 && <Empty>{analysed ? tr('No findings for this image.', 'لا نتائج لهذه الصورة.') : tr('Run the analysis, or add your own finding below.', 'شغّل التحليل، أو أضف نتيجتك أدناه.')}</Empty>}
        {[...imageFindings, ...generalFindings].map((f) => (
          <FindingCard key={f.id} f={f} locked={locked} focused={focus === f.id} onFocus={() => setFocus(focus === f.id ? null : f.id)} run={run} />
        ))}
        {!locked && <AddFinding assessmentId={assessmentId} imageId={image.id} region={image.region} run={run} />}
      </section>

      {crop && <CropDialog image={image} onClose={() => setCrop(false)} onDone={() => void onChanged()} />}
    </>
  );
}

function ImageDetails({ image, locked, onSave }: { image: ReviewImage; locked: boolean; onSave: (body: Record<string, unknown>) => void }) {
  const { tr } = useTr();
  const [label, setLabel] = useState(image.label ?? '');
  const [note, setNote] = useState(image.doctorNote ?? '');
  const [fov, setFov] = useState(image.fieldOfViewMm ? String(image.fieldOfViewMm) : '');
  const dirty = label !== (image.label ?? '') || note !== (image.doctorNote ?? '') || fov !== (image.fieldOfViewMm ? String(image.fieldOfViewMm) : '');
  return (
    <div>
      <Field label={tr('Label', 'العنوان')}>
        <input maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label={tr('Note for the patient (shown if shared)', 'ملاحظة للمريض (تظهر عند المشاركة)')}>
        <textarea maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label={tr('Field of view (mm)', 'مجال الرؤية (مم)')} hint={locked ? undefined : tr('Changing it needs a new analysis.', 'تغييره يتطلب تحليلاً جديداً.')}>
        <input inputMode="decimal" disabled={locked} value={fov} onChange={(e) => setFov(e.target.value.replace(/[^\d.]/g, ''))} />
      </Field>
      {dirty && (
        <button
          type="button"
          className="btn btn-primary sm"
          onClick={() => onSave({ label: label || null, note: note || null, ...(locked ? {} : { fieldOfViewMm: fov ? Number(fov) : null }) })}
        >
          {tr('Save', 'حفظ')}
        </button>
      )}
    </div>
  );
}

function FindingCard({ f, locked, focused, onFocus, run }: { f: FindingRow; locked: boolean; focused: boolean; onFocus: () => void; run: (label: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const { tr, pick, ar } = useTr();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(f.value?.display ?? pick(f.ai_value?.display));
  const [note, setNote] = useState(f.note ?? '');
  const reviewed = f.value ? (ar ? f.value.displayAr || f.value.display : f.value.display) : null;
  const label: Record<FindingRow['review'], string> = {
    proposed: tr('AI proposal', 'مقترح الذكاء الاصطناعي'),
    accepted: tr('Accepted', 'مقبول'),
    edited: tr('Edited by doctor', 'عدّله الطبيب'),
    rejected: tr('Rejected', 'مرفوض'),
    added: tr('Doctor finding', 'نتيجة الطبيب'),
  };
  const patch = (body: Record<string, unknown>) => run('finding', () => api(`/findings/${f.id}`, { method: 'PATCH', body }));
  return (
    <div className={`hair-finding${f.review === 'rejected' ? ' rejected' : ''}`}>
      <div className="hair-row between">
        <button type="button" className="hair-chip" onClick={onFocus} aria-pressed={focused} title={tr('Highlight the evidence on the image', 'إبراز الدليل على الصورة')} disabled={!f.ai_value?.evidence?.length}>
          {pick(f.name)}
        </button>
        <span className={`hair-badge ${f.review === 'proposed' ? 'warn' : f.review === 'rejected' ? 'bad' : 'ok'}`}>{label[f.review]}</span>
      </div>
      <div className="val">{reviewed ?? pick(f.ai_value?.display) ?? '—'}</div>
      {f.origin === 'ai' && (
        <div className="ai">
          {tr('AI', 'الذكاء الاصطناعي')}: {pick(f.ai_value?.display)} · {tr('confidence', 'الثقة')}{' '}
          <span className="hair-conf" aria-label={`${Math.round((f.confidence ?? 0) * 100)}%`}>
            <i style={{ width: `${Math.round((f.confidence ?? 0) * 100)}%` }} />
          </span>{' '}
          {Math.round((f.confidence ?? 0) * 100)}% · {f.kind}
          {f.limitations && <div>{pick(f.limitations)}</div>}
        </div>
      )}
      {f.note && <p className="hair-small">{f.note}</p>}
      {editing && (
        <div className="hair-card flat">
          <Field label={tr('Reviewed value', 'القيمة بعد المراجعة')}>
            <input maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Field label={tr('Doctor’s note', 'ملاحظة الطبيب')}>
            <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="hair-row">
            <button type="button" className="btn btn-primary sm" disabled={!value.trim()} onClick={async () => { await patch({ review: 'edited', value: value.trim(), note: note || null }); setEditing(false); }}>
              {tr('Save', 'حفظ')}
            </button>
            <button type="button" className="btn btn-ghost sm" onClick={() => setEditing(false)}>
              {tr('Cancel', 'إلغاء')}
            </button>
          </div>
        </div>
      )}
      <div className="hair-row" style={{ marginTop: 6 }}>
        {!locked && !editing && (
          <>
            {f.review !== 'accepted' && f.origin === 'ai' && f.ai_value?.value !== null && (
              <button type="button" className="btn btn-ghost sm" onClick={() => patch({ review: 'accepted' })}>
                <Check size={14} aria-hidden /> {tr('Accept', 'قبول')}
              </button>
            )}
            <button type="button" className="btn btn-ghost sm" onClick={() => setEditing(true)}>
              <Pencil size={14} aria-hidden /> {tr('Edit', 'تعديل')}
            </button>
            {f.review !== 'rejected' && (
              <button type="button" className="btn btn-ghost sm" onClick={() => patch({ review: 'rejected' })}>
                <X size={14} aria-hidden /> {tr('Reject', 'رفض')}
              </button>
            )}
          </>
        )}
        {f.review !== 'rejected' && f.review !== 'proposed' && (
          <label className="hair-row hair-small">
            <input type="checkbox" checked={f.share} onChange={(e) => patch({ share: e.target.checked })} />
            {tr('Include in patient report', 'تضمين في تقرير المريض')}
          </label>
        )}
      </div>
    </div>
  );
}

function AddFinding({ assessmentId, imageId, region, run }: { assessmentId: string; imageId: string; region: string; run: (label: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const { tr } = useTr();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [forImage, setForImage] = useState(true);
  if (!open)
    return (
      <button type="button" className="btn btn-ghost sm" onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden /> {tr('Add a doctor finding', 'إضافة نتيجة الطبيب')}
      </button>
    );
  return (
    <div className="hair-card flat">
      <div className="hair-grid two">
        <Field label={tr('Finding', 'النتيجة')}>
          <input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('e.g. Hair shaft variability', 'مثال: تفاوت سماكة الشعر')} />
        </Field>
        <Field label={tr('Value / description', 'القيمة / الوصف')}>
          <input maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      </div>
      <Field label={tr('Note', 'ملاحظة')}>
        <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <label className="hair-row hair-small">
        <input type="checkbox" checked={forImage} onChange={(e) => setForImage(e.target.checked)} /> {tr('About this image', 'عن هذه الصورة')}
      </label>
      <div className="hair-row">
        <button
          type="button"
          className="btn btn-primary sm"
          disabled={!name.trim() || !value.trim()}
          onClick={async () => {
            await run('addFinding', () => api(`/assessments/${assessmentId}/findings`, { body: { name, value, note: note || null, imageId: forImage ? imageId : null, region: forImage ? region : null, kind: 'clinical' } }));
            setOpen(false);
            setName('');
            setValue('');
            setNote('');
          }}
        >
          {tr('Add', 'إضافة')}
        </button>
        <button type="button" className="btn btn-ghost sm" onClick={() => setOpen(false)}>
          {tr('Cancel', 'إلغاء')}
        </button>
      </div>
    </div>
  );
}
