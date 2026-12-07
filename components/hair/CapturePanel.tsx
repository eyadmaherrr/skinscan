'use client';

import { Camera, CheckSquare, QrCode, RotateCcw, RotateCw, Smartphone, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { PROTOCOL, REGIONS, regionName, type RegionKey } from '@/lib/hair/regions';
import { api, fmtDate, mediaUrl, upload, usePoll, useTr } from './client';
import { Field, InlineError, RegionSelect, ScalpMap } from './ui';

/**
 * Capture for one assessment. Every source ends in the same upload
 * (multipart → /assessments/:id/images); the server validates, keeps the
 * original and makes the processed copy. Sources ("adapters"):
 *   upload   — files from the computer (any dermatoscope software export)
 *   camera   — a camera the browser sees (built-in, or a USB dermatoscope that
 *              presents itself as a webcam); the device name is recorded
 *   phone    — the QR session: the doctor's phone becomes the camera
 * A vendor SDK adapter would add a source "device:<name>" the same way.
 */

export interface PrevImage {
  id: string;
  region: string;
  customRegion: string | null;
  fieldOfViewMm: number | null;
}

export default function CapturePanel({
  assessmentId,
  locked,
  previous,
  previousDate,
  onUploaded,
}: {
  assessmentId: string;
  locked: boolean;
  previous: PrevImage[];
  previousDate: string | null;
  onUploaded: () => void;
}) {
  const { tr, pick, locale } = useTr();
  const [region, setRegion] = useState('');
  const [custom, setCustom] = useState('');
  // Same magnification as last time: offer the previous field of view until the doctor types one.
  const [fovInput, setFov] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [checks, setChecks] = useState<boolean[]>(PROTOCOL.checklist.map(() => false));
  const [mode, setMode] = useState<'upload' | 'camera' | 'phone'>('upload');

  const prevSame = previous.filter((p) => p.region === region && (region !== 'custom' || (p.customRegion ?? '').toLowerCase() === custom.trim().toLowerCase()));
  const fov = fovInput ?? (prevSame[0]?.fieldOfViewMm ? String(prevSame[0].fieldOfViewMm) : '');

  if (locked)
    return <p className="hair-warn">{tr('This assessment is approved. Reopen it to add or change images.', 'هذا التقييم معتمد. أعد فتحه لإضافة الصور أو تغييرها.')}</p>;

  const meta = () => {
    const f = new FormData();
    f.set('region', region);
    if (region === 'custom') f.set('customRegion', custom);
    if (fov) f.set('fieldOfViewMm', fov);
    if (label) f.set('label', label);
    f.set('captureMeta', JSON.stringify({ checklist: checks.filter(Boolean).length, checklistOf: checks.length }));
    return f;
  };
  const ready = Boolean(region && (region !== 'custom' || custom.trim()));

  return (
    <div className="hair-grid side">
      <div>
        <div className="hair-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'upload'} onClick={() => setMode('upload')}>
            <Upload size={15} aria-hidden /> {tr('Upload', 'رفع')}
          </button>
          <button type="button" role="tab" aria-selected={mode === 'camera'} onClick={() => setMode('camera')}>
            <Camera size={15} aria-hidden /> {tr('Camera / dermatoscope', 'الكاميرا / منظار الجلد')}
          </button>
          <button type="button" role="tab" aria-selected={mode === 'phone'} onClick={() => setMode('phone')}>
            <Smartphone size={15} aria-hidden /> {tr('Phone (QR)', 'الهاتف (QR)')}
          </button>
        </div>

        {mode !== 'phone' && (
          <div className="hair-card flat">
            <div className="hair-grid two">
              <Field label={tr('Scalp region', 'منطقة فروة الرأس')}>
                <RegionSelect value={region} custom={custom} onChange={(r, c) => { setRegion(r); setCustom(c); }} />
              </Field>
              <Field label={tr('Field of view (mm, optional)', 'مجال الرؤية (مم، اختياري)')} hint={tr('Width the image covers. Needed for µm and hairs/cm²; without it, sizes stay in pixels.', 'عرض المنطقة في الصورة. مطلوب لقياس الميكرون والشعر/سم²؛ بدونه تبقى القياسات بالبكسل.')}>
                <input inputMode="decimal" value={fov} onChange={(e) => setFov(e.target.value.replace(/[^\d.]/g, ''))} placeholder="e.g. 8" />
              </Field>
            </div>
            <Field label={tr('Snapshot label (optional)', 'عنوان اللقطة (اختياري)')}>
              <input maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={tr('e.g. Crown, part line', 'مثال: التاج، خط الفرق')} />
            </Field>
            {mode === 'upload' ? <UploadBox assessmentId={assessmentId} ready={ready} meta={meta} onUploaded={onUploaded} /> : <CameraBox assessmentId={assessmentId} ready={ready} meta={meta} onUploaded={onUploaded} />}
          </div>
        )}
        {mode === 'phone' && <PhoneSession assessmentId={assessmentId} region={region && region !== 'custom' ? region : null} onUploaded={onUploaded} />}
      </div>

      <aside>
        <section className="hair-card glass">
          <h3>{tr('Region', 'المنطقة')}</h3>
          <ScalpMap value={region || null} onChange={(r) => setRegion(r)} size={200} />
          {region && region !== 'custom' && <p className="hair-small">{pick(REGIONS[region as RegionKey].position)}</p>}
          {prevSame.length > 0 && (
            <>
              <h3>
                {tr('Last visit, same region', 'الزيارة السابقة، نفس المنطقة')} {previousDate ? `(${fmtDate(previousDate, locale)})` : ''}
              </h3>
              <div className="hair-tiles">
                {prevSame.slice(0, 2).map((p) => (
                  <div key={p.id} className="hair-tile">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(p.id, 'thumb')} alt={tr('Previous image for alignment', 'الصورة السابقة للمحاذاة')} />
                    <span className="meta dim">{regionName(p.region, p.customRegion, locale)}{p.fieldOfViewMm ? ` · ${p.fieldOfViewMm} mm` : ''}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
        <section className="hair-card glass">
          <h3>
            <CheckSquare size={15} aria-hidden /> {tr('Capture protocol', 'بروتوكول التصوير')}
          </h3>
          <p className="hair-small">{pick(PROTOCOL.lighting)}</p>
          <p className="hair-small">{pick(PROTOCOL.framing)}</p>
          <ul className="hair-checklist">
            {PROTOCOL.checklist.map((item, i) => (
              <li key={i}>
                <input type="checkbox" id={`chk${i}`} checked={checks[i]} onChange={(e) => setChecks((c) => c.map((v, j) => (j === i ? e.target.checked : v)))} />
                <label htmlFor={`chk${i}`}>{pick(item)}</label>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function UploadBox({ assessmentId, ready, meta, onUploaded }: { assessmentId: string; ready: boolean; meta: () => FormData; onUploaded: () => void }) {
  const { tr } = useTr();
  const [progress, setProgress] = useState<{ name: string; p: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const list = Array.from(files);
    setProgress(list.map((f) => ({ name: f.name, p: 0 })));
    for (const [i, file] of list.entries()) {
      const form = meta();
      form.set('file', file);
      form.set('source', 'upload');
      if (file.lastModified) form.set('capturedAt', new Date(Math.min(file.lastModified, Date.now())).toISOString());
      try {
        await upload(`/assessments/${assessmentId}/images`, form, (p) => setProgress((cur) => cur.map((x, j) => (j === i ? { ...x, p } : x))));
        setProgress((cur) => cur.map((x, j) => (j === i ? { ...x, p: 1 } : x)));
        onUploaded();
      } catch (e) {
        setError(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (input.current) input.current.value = '';
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (ready) void send(e.dataTransfer.files);
      }}
    >
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => send(e.target.files)} />
      <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => input.current?.click()}>
        <Upload size={16} aria-hidden /> {tr('Choose images…', 'اختر الصور…')}
      </button>
      <span className="dim hair-small" style={{ marginInlineStart: 8 }}>
        {ready ? tr('or drop files here · JPEG, PNG, WebP up to 15 MB', 'أو أسقط الملفات هنا · JPEG وPNG وWebP حتى ١٥ ميجابايت') : tr('Choose the region first.', 'اختر المنطقة أولاً.')}
      </span>
      {progress.map((x, i) => (
        <div key={i} className="hair-small" style={{ marginTop: 6 }}>
          {x.name} {x.p >= 1 ? '✓' : `${Math.round(x.p * 100)}%`}
          <div className="hair-progressbar">
            <i style={{ width: `${x.p * 100}%` }} />
          </div>
        </div>
      ))}
      <InlineError error={error} />
    </div>
  );
}

function CameraBox({ assessmentId, ready, meta, onUploaded }: { assessmentId: string; ready: boolean; meta: () => FormData; onUploaded: () => void }) {
  const { tr } = useTr();
  const video = useRef<HTMLVideoElement>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  const start = async (id = deviceId) => {
    setError(null);
    stream?.getTracks().forEach((t) => t.stop());
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id }, width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      });
      setStream(s);
      if (video.current) video.current.srcObject = s;
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setDevices(list);
      setDeviceId(s.getVideoTracks()[0]?.getSettings().deviceId ?? id);
    } catch {
      setError(tr('The camera could not be opened. Allow camera access in the browser, or check the device is connected.', 'تعذر فتح الكاميرا. اسمح بالوصول إلى الكاميرا في المتصفح، أو تحقق من توصيل الجهاز.'));
    }
  };

  const shoot = async () => {
    const v = video.current;
    if (!v || !stream || !v.videoWidth) return;
    setBusy(true);
    setError(null);
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.95));
    if (!blob) {
      setBusy(false);
      return;
    }
    const track = stream.getVideoTracks()[0];
    const form = meta();
    const extra = JSON.parse(String(form.get('captureMeta') ?? '{}'));
    form.set('captureMeta', JSON.stringify({ ...extra, device: track?.label?.slice(0, 100) ?? null, width: canvas.width, height: canvas.height }));
    form.set('file', blob, 'camera.jpg');
    form.set('source', 'camera');
    form.set('capturedAt', new Date().toISOString());
    try {
      await upload(`/assessments/${assessmentId}/images`, form, () => {});
      setLast(new Date().toLocaleTimeString());
      onUploaded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {!stream ? (
        <button type="button" className="btn btn-primary" onClick={() => start()}>
          <Camera size={16} aria-hidden /> {tr('Open camera', 'افتح الكاميرا')}
        </button>
      ) : (
        <>
          <div className="hair-row" style={{ marginBottom: 8 }}>
            <select value={deviceId} onChange={(e) => start(e.target.value)} aria-label={tr('Camera', 'الكاميرا')}>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${tr('Camera', 'كاميرا')} ${i + 1}`}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost sm" onClick={() => { stream.getTracks().forEach((t) => t.stop()); setStream(null); }}>
              <X size={14} aria-hidden /> {tr('Close', 'إغلاق')}
            </button>
          </div>
          <video ref={video} autoPlay playsInline muted style={{ width: '100%', borderRadius: 14, background: '#000' }} />
          <div className="hair-row" style={{ marginTop: 8 }}>
            <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={shoot}>
              <Camera size={16} aria-hidden /> {busy ? tr('Saving…', 'جارٍ الحفظ…') : tr('Capture', 'التقاط')}
            </button>
            {!ready && <span className="dim hair-small">{tr('Choose the region first.', 'اختر المنطقة أولاً.')}</span>}
            {last && <span className="hair-ok">{tr('Saved', 'تم الحفظ')} {last}</span>}
          </div>
        </>
      )}
      <InlineError error={error} />
    </div>
  );
}

interface SessionState {
  id: string;
  state: 'waiting' | 'connected' | 'ended' | 'expired';
  deviceLabel: string | null;
  lastSeenAt: string | null;
  expiresAt: string;
  uploads: { id: string; region: string; at: string }[];
}

function PhoneSession({ assessmentId, region, onUploaded }: { assessmentId: string; region: string | null; onUploaded: () => void }) {
  const { tr, locale } = useTr();
  const [session, setSession] = useState<{ id: string; url: string } | null>(null);
  const [state, setState] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seen = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  const start = async () => {
    setError(null);
    try {
      const s = await api<{ id: string; url: string; expiresAt: string }>(`/assessments/${assessmentId}/capture`, { body: { region } });
      setSession(s);
      seen.current = 0;
      setState({ id: s.id, state: 'waiting', deviceLabel: null, lastSeenAt: null, expiresAt: s.expiresAt, uploads: [] });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const end = async () => {
    if (!session) return;
    await api(`/capture-sessions/${session.id}`, { method: 'DELETE' }).catch(() => {});
    setSession(null);
    setState(null);
  };

  const live = Boolean(session && state && (state.state === 'waiting' || state.state === 'connected'));
  usePoll(
    async () => {
      if (!session) return;
      try {
        const s = await api<SessionState>(`/capture-sessions/${session.id}`);
        setState(s);
        if (s.uploads.length > seen.current) {
          seen.current = s.uploads.length;
          onUploaded();
        }
      } catch {
        /* keep polling */
      }
    },
    2500,
    live,
  );
  usePoll(() => setNow(Date.now()), 1000, live);

  const left = state ? Math.max(0, Math.round((new Date(state.expiresAt).getTime() - now) / 1000)) : 0;

  return (
    <div className="hair-card flat">
      {!session ? (
        <>
          <p className="hair-small">
            {tr(
              'Show a QR code, scan it with your phone, and capture from the phone; images appear here as they upload. The code works for this assessment only, on one phone, and expires after 15 minutes without activity. It is not a login.',
              'اعرض رمز QR وامسحه بهاتفك والتقط الصور منه؛ تظهر الصور هنا فور رفعها. الرمز لهذا التقييم فقط، ولهاتف واحد، وينتهي بعد ١٥ دقيقة دون نشاط. ليس تسجيل دخول.',
            )}
          </p>
          <button type="button" className="btn btn-primary" onClick={start}>
            <QrCode size={16} aria-hidden /> {tr('Show QR code', 'اعرض رمز QR')}
          </button>
        </>
      ) : (
        <div className="hair-row" style={{ alignItems: 'flex-start', gap: 18 }}>
          {state?.state === 'waiting' && (
            <div className="hair-qr">
              <QRCode value={session.url} size={190} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 220 }}>
            <p>
              <b>
                {state?.state === 'waiting'
                  ? tr('Waiting for the phone…', 'بانتظار الهاتف…')
                  : state?.state === 'connected'
                    ? `${tr('Connected', 'متصل')}${state.deviceLabel ? `: ${state.deviceLabel}` : ''}`
                    : state?.state === 'expired'
                      ? tr('Expired', 'انتهت الصلاحية')
                      : tr('Ended', 'انتهت')}
              </b>
            </p>
            {live && (
              <p className="dim hair-small">
                {tr('Expires in', 'تنتهي خلال')} {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
              </p>
            )}
            <p className="hair-small">
              {tr('Uploaded from the phone:', 'تم الرفع من الهاتف:')} {state?.uploads.length ?? 0}
            </p>
            <ul className="hair-list hair-small">
              {state?.uploads.map((u) => (
                <li key={u.id}>
                  {regionName(u.region, null, locale)} · {new Date(u.at).toLocaleTimeString()}
                </li>
              ))}
            </ul>
            <div className="hair-row">
              {live ? (
                <button type="button" className="btn btn-danger sm" onClick={end}>
                  <X size={14} aria-hidden /> {tr('End session', 'إنهاء الجلسة')}
                </button>
              ) : (
                <button type="button" className="btn btn-primary sm" onClick={start}>
                  <QrCode size={14} aria-hidden /> {tr('New QR code', 'رمز QR جديد')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <InlineError error={error} />
    </div>
  );
}

/** Rotate in 90° steps and crop; the original file is kept, a new processed copy replaces the old one. */
export function CropDialog({ image, onClose, onDone }: { image: { id: string; width: number; height: number; rotation: number }; onClose: () => void; onDone: () => void }) {
  const { tr } = useTr();
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 1, h: 1 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; start: typeof crop } | null>(null);

  // The editor shows the upright original turned by `rotation`; the crop is drawn on that.
  const turned = natural ? (rotation % 180 ? { w: natural.h, h: natural.w } : natural) : null;
  const maxW = 680;
  const maxH = 460;
  const fit = turned ? Math.min(maxW / turned.w, maxH / turned.h) : 1;
  const dw = turned ? turned.w * fit : 0;
  const dh = turned ? turned.h * fit : 0;

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !dw) return;
    const dx = (e.clientX - d.x) / dw;
    const dy = (e.clientY - d.y) / dh;
    const s = d.start;
    const min = 0.08;
    let { x, y, w, h } = s;
    if (d.mode === 'move') {
      x = Math.min(1 - w, Math.max(0, s.x + dx));
      y = Math.min(1 - h, Math.max(0, s.y + dy));
    } else {
      if (d.mode.includes('w')) {
        x = Math.min(s.x + s.w - min, Math.max(0, s.x + dx));
        w = s.x + s.w - x;
      }
      if (d.mode.includes('e')) w = Math.min(1 - s.x, Math.max(min, s.w + dx));
      if (d.mode.includes('n')) {
        y = Math.min(s.y + s.h - min, Math.max(0, s.y + dy));
        h = s.y + s.h - y;
      }
      if (d.mode.includes('s')) h = Math.min(1 - s.y, Math.max(min, s.h + dy));
    }
    setCrop({ x, y, w, h });
  };
  const grab = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const mode = e.currentTarget.dataset.grab as 'move' | 'nw' | 'ne' | 'sw' | 'se';
    drag.current = { mode, x: e.clientX, y: e.clientY, start: crop };
  };
  const turn = (deg: number) => {
    setRotation((r) => (((r + deg + 360) % 360) as 0 | 90 | 180 | 270));
    setCrop({ x: 0, y: 0, w: 1, h: 1 });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const full = crop.x < 0.001 && crop.y < 0.001 && crop.w > 0.999 && crop.h > 0.999;
      await api(`/images/${image.id}/transform`, { body: { rotation, crop: full ? null : crop } });
      onDone();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const handle = (pos: 'nw' | 'ne' | 'sw' | 'se') => {
    const left = pos.includes('w') ? crop.x : crop.x + crop.w;
    const top = pos.includes('n') ? crop.y : crop.y + crop.h;
    return (
      <span
        key={pos}
        data-grab={pos}
        onPointerDown={grab}
        style={{ position: 'absolute', left: `calc(${left * 100}% - 9px)`, top: `calc(${top * 100}% - 9px)`, width: 18, height: 18, borderRadius: 4, background: '#fff', border: '2px solid var(--accent)', cursor: `${pos}-resize`, touchAction: 'none' }}
      />
    );
  };

  return (
    <div className="hair-dialog" role="dialog" aria-modal="true" aria-label={tr('Crop and rotate', 'قص وتدوير')}>
      <div>
        <div className="hair-row between">
          <h2>{tr('Crop and rotate', 'قص وتدوير')}</h2>
          <button type="button" className="btn btn-ghost sm" onClick={onClose} aria-label={tr('Close', 'إغلاق')}>
            <X size={16} />
          </button>
        </div>
        <p className="dim hair-small">{tr('The original file is kept. The analysis must be run again on the new version.', 'يُحتفظ بالملف الأصلي. يجب إعادة التحليل على النسخة الجديدة.')}</p>
        <div ref={frame} style={{ position: 'relative', width: dw || maxW, height: dh || 200, margin: '0 auto', touchAction: 'none', background: '#111' }} onPointerMove={onMove} onPointerUp={() => (drag.current = null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={mediaUrl(image.id, 'source')}
            alt=""
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={
              natural
                ? {
                    position: 'absolute',
                    width: natural.w * fit,
                    height: natural.h * fit,
                    left: (dw - natural.w * fit) / 2,
                    top: (dh - natural.h * fit) / 2,
                    transform: `rotate(${rotation}deg)`,
                    pointerEvents: 'none',
                  }
                : { visibility: 'hidden', position: 'absolute' }
            }
          />
          {natural && (
            <>
              <div
                data-grab="move"
                onPointerDown={grab}
                style={{ position: 'absolute', left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%`, boxShadow: '0 0 0 9999px rgba(0,0,0,.5)', outline: '2px solid #fff', cursor: 'move', touchAction: 'none' }}
              />
              {(['nw', 'ne', 'sw', 'se'] as const).map(handle)}
            </>
          )}
        </div>
        <div className="hair-row between" style={{ marginTop: 10 }}>
          <div className="hair-row">
            <button type="button" className="btn btn-ghost sm" onClick={() => turn(-90)}>
              <RotateCcw size={15} aria-hidden /> {tr('Left', 'يسار')}
            </button>
            <button type="button" className="btn btn-ghost sm" onClick={() => turn(90)}>
              <RotateCw size={15} aria-hidden /> {tr('Right', 'يمين')}
            </button>
            <button type="button" className="btn btn-ghost sm" onClick={() => setCrop({ x: 0, y: 0, w: 1, h: 1 })}>
              {tr('Reset crop', 'إعادة القص')}
            </button>
          </div>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !natural}>
            {busy ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save new version', 'حفظ نسخة جديدة')}
          </button>
        </div>
        <InlineError error={error} />
      </div>
    </div>
  );
}
