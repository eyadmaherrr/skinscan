'use client';

import { Layers, Link2, Link2Off, RotateCw, Save } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { regionName } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, useApi, useTr } from './client';
import ImageViewer, { FIT, type Detection, type View } from './ImageViewer';
import { Empty, ErrorState, Field, InlineError, Loading, StaffGate } from './ui';

interface Img {
  id: string;
  assessmentId: string;
  assessmentDate: string;
  region: string;
  customRegion: string | null;
  treatmentMonth: number | null;
  width: number;
  height: number;
  label: string | null;
}
interface PatientData {
  patient: { id: string; name: string };
  images: Img[];
  comparisons: { id: string; before_id: string; after_id: string; title: string | null; note: string | null; view_state: Record<string, unknown>; share: boolean }[];
}
type Mode = 'side' | 'slider' | 'difference';
type Rot = 0 | 90 | 180 | 270;

export default function CompareView({ patientId, beforeId, afterId, comparisonId }: { patientId: string; beforeId: string | null; afterId: string | null; comparisonId: string | null }) {
  return <StaffGate wide>{() => <Compare patientId={patientId} beforeId={beforeId} afterId={afterId} comparisonId={comparisonId} />}</StaffGate>;
}

function Compare({ patientId, beforeId, afterId, comparisonId }: { patientId: string; beforeId: string | null; afterId: string | null; comparisonId: string | null }) {
  const { tr, locale, href } = useTr();
  const { data, error, reload } = useApi<PatientData>(`/patients/${patientId}`);
  const saved = data?.comparisons.find((c) => c.id === comparisonId) ?? null;
  const before = data?.images.find((i) => i.id === (saved?.before_id ?? beforeId)) ?? null;
  const after = data?.images.find((i) => i.id === (saved?.after_id ?? afterId)) ?? null;

  const [mode, setMode] = useState<Mode>('side');
  const [sync, setSync] = useState(true);
  const [overlays, setOverlays] = useState(false);
  const [viewA, setViewA] = useState<View>(FIT);
  const [viewB, setViewB] = useState<View>(FIT);
  const [rotA, setRotA] = useState<Rot>(0);
  const [rotB, setRotB] = useState<Rot>(0);
  const [split, setSplit] = useState(0.5);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [share, setShare] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // A saved comparison's settings are loaded once, while rendering (no effect needed).
  const [loadedSaved, setLoadedSaved] = useState(false);
  if (saved && !loadedSaved) {
    setLoadedSaved(true);
    const v = saved.view_state as Record<string, number | boolean | string>;
    setTitle(saved.title ?? '');
    setNote(saved.note ?? '');
    setShare(saved.share);
    if (typeof v.zoom === 'number') {
      const view = { zoom: v.zoom, cx: Number(v.panX ?? 0.5), cy: Number(v.panY ?? 0.5) };
      setViewA(view);
      setViewB(view);
    }
    if (typeof v.rotateBefore === 'number') setRotA(v.rotateBefore as Rot);
    if (typeof v.rotateAfter === 'number') setRotB(v.rotateAfter as Rot);
    if (typeof v.sync === 'boolean') setSync(v.sync);
    if (typeof v.overlays === 'boolean') setOverlays(v.overlays);
    if (typeof v.split === 'number') setSplit(v.split);
    if (v.mode === 'side' || v.mode === 'slider' || v.mode === 'difference') setMode(v.mode);
  }

  // Overlays come from each image's assessment.
  const detA = useDetections(overlays ? before?.assessmentId : undefined, before?.id);
  const detB = useDetections(overlays ? after?.assessmentId : undefined, after?.id);

  if (error && !data) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!before || !after) return <Empty>{tr('Choose two images of the same region from the patient page.', 'اختر صورتين من نفس المنطقة من صفحة المريض.')}</Empty>;

  const onA = (v: View) => {
    setViewA(v);
    if (sync) setViewB(v);
  };
  const onB = (v: View) => {
    setViewB(v);
    if (sync) setViewA(v);
  };
  const label = (i: Img) => `${fmtDate(i.assessmentDate, locale)}${i.treatmentMonth !== null ? ` · ${tr('month', 'شهر')} ${i.treatmentMonth}` : ''}`;

  const save = async () => {
    setErr(null);
    setMsg(null);
    const viewState = { zoom: viewA.zoom, panX: viewA.cx, panY: viewA.cy, rotateBefore: rotA, rotateAfter: rotB, sync, overlays, split, mode };
    try {
      if (saved) await api(`/comparisons/${saved.id}`, { method: 'PATCH', body: { title: title || null, note: note || null, viewState, share } });
      else {
        const { id } = await api<{ id: string }>('/comparisons', { body: { beforeId: before.id, afterId: after.id, title: title || null, note: note || null, viewState } });
        if (share) await api(`/comparisons/${id}`, { method: 'PATCH', body: { share: true } });
        window.history.replaceState(null, '', href(`/hair/compare?patient=${patientId}&id=${id}`));
        await reload();
      }
      setMsg(tr('Comparison saved.', 'تم حفظ المقارنة.'));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <>
      <p className="dim hair-small">
        <a href={href(`/hair/patients/${patientId}`)}>{data.patient.name}</a>
      </p>
      <h1>
        {tr('Compare', 'مقارنة')} · {regionName(before.region, before.customRegion, locale)}
      </h1>
      <div className="hair-toggles">
        {(['side', 'slider', 'difference'] as Mode[]).map((m) => (
          <button key={m} type="button" className="hair-chip" aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === 'side' ? tr('Side by side', 'جنباً إلى جنب') : m === 'slider' ? tr('Overlay slider', 'شريط التراكب') : tr('Difference', 'الفرق')}
          </button>
        ))}
        {mode === 'side' && (
          <button type="button" className="hair-chip" aria-pressed={sync} onClick={() => setSync(!sync)}>
            {sync ? <Link2 size={14} aria-hidden /> : <Link2Off size={14} aria-hidden />} {sync ? tr('Zoom & pan linked', 'التكبير والتحريك مرتبطان') : tr('Independent', 'مستقل')}
          </button>
        )}
        {mode !== 'difference' && (
          <button type="button" className="hair-chip" aria-pressed={overlays} onClick={() => setOverlays(!overlays)}>
            <Layers size={14} aria-hidden /> {tr('AI overlays', 'تراكب الذكاء الاصطناعي')}
          </button>
        )}
        <button type="button" className="hair-chip" onClick={() => setRotA(((rotA + 90) % 360) as Rot)}>
          <RotateCw size={14} aria-hidden /> {tr('Rotate before', 'تدوير السابقة')}
        </button>
        <button type="button" className="hair-chip" onClick={() => setRotB(((rotB + 90) % 360) as Rot)}>
          <RotateCw size={14} aria-hidden /> {tr('Rotate after', 'تدوير اللاحقة')}
        </button>
      </div>

      {mode === 'side' && (
        <div className="hair-compare">
          <ImageViewer imageId={before.id} width={before.width} height={before.height} view={viewA} onView={onA} rotate={rotA} detections={detA} caption={`${tr('Before', 'قبل')} · ${label(before)}`} />
          <ImageViewer imageId={after.id} width={after.width} height={after.height} view={viewB} onView={onB} rotate={rotB} detections={detB} caption={`${tr('After', 'بعد')} · ${label(after)}`} />
        </div>
      )}
      {mode === 'slider' && (
        <div className="hair-slider">
          <div style={{ position: 'relative' }}>
            <ImageViewer imageId={before.id} width={before.width} height={before.height} view={viewA} onView={(v) => { setViewA(v); setViewB(v); }} rotate={rotA} detections={detA} caption={`${tr('Before', 'قبل')} · ${label(before)} ↔ ${tr('After', 'بعد')} · ${label(after)}`} tall />
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', clipPath: `inset(0 0 0 ${split * 100}%)` }}>
              <ImageViewer imageId={after.id} width={after.width} height={after.height} view={viewA} rotate={rotB} detections={detB} tall />
            </div>
          </div>
          <input type="range" min={0} max={1} step={0.01} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label={tr('Before / after split', 'فاصل قبل / بعد')} />
        </div>
      )}
      {mode === 'difference' && <Difference before={before} after={after} />}

      <section className="hair-card glass" style={{ marginTop: 12 }}>
        <div className="hair-grid two">
          <Field label={tr('Title', 'العنوان')}>
            <input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={tr('Note (shown to the patient if shared)', 'ملاحظة (تظهر للمريض عند المشاركة)')}>
            <input maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <div className="hair-row between">
          <label className="hair-row hair-small">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            {tr('Include in patient report (both assessments must be approved)', 'تضمين في تقرير المريض (يجب اعتماد التقييمين)')}
          </label>
          <button type="button" className="btn btn-primary" onClick={save}>
            <Save size={15} aria-hidden /> {saved ? tr('Save changes', 'حفظ التغييرات') : tr('Save comparison', 'حفظ المقارنة')}
          </button>
        </div>
        {msg && <p className="hair-ok">{msg}</p>}
        <InlineError error={err} />
      </section>
    </>
  );
}

function useDetections(assessmentId: string | undefined, imageId: string | undefined): Detection[] {
  const { data } = useApi<{ detections: (Detection & { image_id: string })[] }>(assessmentId ? `/assessments/${assessmentId}` : null);
  return useMemo(() => (data?.detections ?? []).filter((d) => d.image_id === imageId), [data, imageId]);
}

/**
 * Brightness difference after matching each image's mean and contrast. The
 * images are not registered: it is only meaningful when both were taken at
 * the same spot and magnification (check with the slider).
 */
function Difference({ before, after }: { before: Img; after: Img }) {
  const { tr } = useTr();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [gain, setGain] = useState(3);

  useEffect(() => {
    let cancelled = false;
    const load = (id: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = mediaUrl(id, 'processed');
      });
    Promise.all([load(before.id), load(after.id)])
      .then(([a, b]) => {
        if (cancelled || !canvas.current) return;
        const W = Math.min(1024, a.naturalWidth);
        const H = Math.round((W * a.naturalHeight) / a.naturalWidth);
        const grab = (img: HTMLImageElement) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          c.getContext('2d')!.drawImage(img, 0, 0, W, H);
          const px = c.getContext('2d')!.getImageData(0, 0, W, H).data;
          const L = new Float32Array(W * H);
          let sum = 0;
          for (let i = 0; i < W * H; i++) sum += L[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
          const mean = sum / (W * H);
          let v = 0;
          for (let i = 0; i < W * H; i++) v += (L[i] - mean) ** 2;
          const sd = Math.sqrt(v / (W * H)) || 1;
          for (let i = 0; i < W * H; i++) L[i] = (L[i] - mean) / sd;
          return L;
        };
        const la = grab(a);
        const lb = grab(b);
        const out = canvas.current;
        out.width = W;
        out.height = H;
        const ctx = out.getContext('2d')!;
        const img = ctx.createImageData(W, H);
        for (let i = 0; i < W * H; i++) {
          const d = (lb[i] - la[i]) * 40 * gain;
          const base = 90 + la[i] * 25;
          // Darker after (more hair / pigment) in blue, lighter after (less) in red.
          img.data[i * 4] = Math.max(0, Math.min(255, base + Math.max(0, d)));
          img.data[i * 4 + 1] = Math.max(0, Math.min(255, base - Math.abs(d) * 0.5));
          img.data[i * 4 + 2] = Math.max(0, Math.min(255, base + Math.max(0, -d)));
          img.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        setState('ready');
      })
      .catch(() => !cancelled && setState('error'));
    return () => {
      cancelled = true;
    };
  }, [before.id, after.id, gain]);

  return (
    <div>
      {state === 'loading' && <Loading />}
      {state === 'error' && <ErrorState message={tr('The images could not be loaded.', 'تعذر تحميل الصور.')} />}
      <canvas ref={canvas} style={{ width: '100%', borderRadius: 16, display: state === 'ready' ? 'block' : 'none', background: '#111' }} aria-label={tr('Difference map', 'خريطة الفرق')} />
      <div className="hair-row">
        <label className="hair-row hair-small">
          {tr('Strength', 'الشدة')} <input type="range" min={1} max={8} value={gain} onChange={(e) => setGain(Number(e.target.value))} />
        </label>
        <span className="dim hair-small">
          {tr('Red = lighter after (less hair or pigment), blue = darker after. Valid only if both images show the same spot at the same magnification; it is a visual aid, not a measurement.', 'الأحمر = أفتح لاحقاً (شعر أو صبغة أقل)، الأزرق = أغمق لاحقاً. صالح فقط إذا أظهرت الصورتان نفس الموضع بنفس التكبير؛ وهو مساعد بصري وليس قياساً.')}
        </span>
      </div>
    </div>
  );
}
