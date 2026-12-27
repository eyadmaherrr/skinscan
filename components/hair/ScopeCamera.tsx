'use client';

import { Camera, Loader2, Microscope, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { focusLevel, hintsFor, glintFreeFocus, grayFromRgba, measureFrame, nextPeak, FRAME_H, FRAME_W, type FrameMeasure } from '@/lib/hair/scope-meter';
import { chooseScope, isDinoLite, mmForZoom, typedNumber, ZOOM_MAX, ZOOM_MIN } from '@/lib/hair/scope-scale';
import { upload, useTr } from './client';
import { InlineError } from './ui';

/**
 * Live capture from a USB trichoscope / dermatoscope on the clinic computer.
 * These scopes present themselves to Windows and the browser as an ordinary
 * webcam, so no vendor software is needed. The scope is picked by itself
 * (a Dino-Lite, else the last one used, else the first camera that is not the
 * laptop's own; lib/hair/scope-scale.ts),
 * and each photo uploads straight away as source "camera".
 *
 * The SNAP button on the scope body cannot reach a web page (it is a UVC
 * still-image trigger the browser does not expose), so the photo is taken
 * with the on-screen button or the space bar / Enter, which also lets a USB
 * foot pedal set to send a key work as a trigger.
 *
 * Pressing to take a photo moves a hand-held scope, so each press takes a
 * short burst and keeps its sharpest frame. While live, a small copy of the
 * video is checked four times a second (lib/hair/scope-meter.ts): a focus
 * meter that fills as the focus wheel nears its sharpest, and hints when the
 * light is too bright for colour and scale to be judged, too dark, or when
 * hair lying flat hides the scalp — the reasons real microscope frames failed
 * the hair engine's checks.
 */

/** Frames per press, and the gap between them (a 640 × 480 scope gives about 15–30 frames a second). */
const BURST = 6;
const BURST_GAP_MS = 70;

/** Focus score of a full-size frame, measured like the live meter on a 320 px copy. */
function sharpnessOf(source: HTMLCanvasElement): number {
  const w = FRAME_W;
  const h = Math.max(1, Math.round((source.height / source.width) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return glintFreeFocus(grayFromRgba(ctx.getImageData(0, 0, w, h).data, w, h), w, h);
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

const SAVED_KEY = 'hair-scope-camera';
const ZOOM_KEY = 'hair-scope-zoom';

function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
}
function store(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}

async function openDevice(id: string | null): Promise<MediaStream> {
  const size = { width: { ideal: 2592 }, height: { ideal: 1944 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, ...size } : size, audio: false });
  } catch (error) {
    // Some scopes refuse a resolution they don't have; ask again plainly.
    if (error instanceof Error && error.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id } } : true, audio: false });
    }
    throw error;
  }
}

export default function ScopeCamera({ assessmentId, region, onAdded, onClose }: { assessmentId: string; region: string; onAdded: () => void; onClose: () => void }) {
  const { tr } = useTr();
  const video = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [live, setLive] = useState(false);
  const [noScope, setNoScope] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [holding, setHolding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meter, setMeter] = useState<(FrameMeasure & { peak: number }) | null>(null);
  const meterRef = useRef<FrameMeasure | null>(null);
  // The number on the Dino-Lite's dial: gives real sizes. Kept between visits, and always on screen.
  const [zoomText, setZoomText] = useState(() => stored(ZOOM_KEY) ?? '');
  const zoom = typedNumber(zoomText);
  const zoomMm = mmForZoom(zoom);
  const dino = isDinoLite(devices.find((d) => d.deviceId === deviceId)?.label);
  const typeZoom = (text: string) => {
    setZoomText(text);
    const z = typedNumber(text);
    store(ZOOM_KEY, mmForZoom(z) ? String(z) : null);
  };

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLive(false);
  };

  const attach = (s: MediaStream) => {
    streamRef.current = s;
    if (video.current) video.current.srcObject = s;
    setLive(true);
    const id = s.getVideoTracks()[0]?.getSettings().deviceId ?? '';
    setDeviceId(id);
    return id;
  };

  const fail = useCallback(
    (e: unknown) => {
      const name = e instanceof Error ? e.name : '';
      setError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? tr('Camera access is blocked. Allow the camera for this site in the browser (the camera icon in the address bar), then try again.', 'الوصول إلى الكاميرا محظور. اسمح بالكاميرا لهذا الموقع من المتصفح (أيقونة الكاميرا في شريط العنوان) ثم حاول مرة أخرى.')
          : name === 'NotReadableError'
            ? tr('The microscope is busy. Close any other program using it (DinoCapture, Camera, Digital Viewer, Zoom…), or unplug it and plug it back in.', 'الميكروسكوب مشغول. أغلق أي برنامج آخر يستخدمه (DinoCapture، الكاميرا، Digital Viewer، Zoom…) أو افصله وأعد توصيله.')
            : name === 'NotFoundError'
              ? tr('No camera found. Check the microscope is plugged in.', 'لا توجد كاميرا. تأكد من توصيل الميكروسكوب.')
              : tr('The microscope could not be opened. Unplug it, plug it back in, and try again.', 'تعذّر فتح الميكروسكوب. افصله وأعد توصيله ثم حاول مرة أخرى.'),
      );
    },
    [tr],
  );

  // Open: ask once (labels are hidden until camera access is granted), then switch to the scope.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let s = await openDevice(null);
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        const scope = chooseScope(list, stored(SAVED_KEY));
        const current = s.getVideoTracks()[0]?.getSettings().deviceId;
        if (scope && scope.deviceId !== current) {
          s.getTracks().forEach((t) => t.stop());
          s = await openDevice(scope.deviceId);
          if (cancelled) return s.getTracks().forEach((t) => t.stop());
        }
        setDevices(list);
        setNoScope(!scope);
        attach(s);
      } catch (e) {
        if (!cancelled) fail(e);
      }
    })();
    const onChange = () =>
      navigator.mediaDevices.enumerateDevices().then((l) => !cancelled && setDevices(l.filter((d) => d.kind === 'videoinput')), () => {});
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [fail]);

  const switchTo = async (id: string) => {
    setError(null);
    stop();
    try {
      attach(await openDevice(id));
      setNoScope(false);
      store(SAVED_KEY, id);
    } catch (e) {
      fail(e);
    }
  };

  // Live checks on a small copy of the video, four times a second.
  useEffect(() => {
    if (!live) return;
    const c = document.createElement('canvas');
    c.width = FRAME_W;
    c.height = FRAME_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    let peak = 0;
    const timer = window.setInterval(() => {
      const v = video.current;
      if (!v || !v.videoWidth || document.hidden) return;
      ctx.drawImage(v, 0, 0, FRAME_W, FRAME_H);
      const m = measureFrame(ctx.getImageData(0, 0, FRAME_W, FRAME_H).data, FRAME_W, FRAME_H);
      peak = nextPeak(peak, m.focus);
      meterRef.current = m;
      setMeter({ ...m, peak });
    }, 250);
    return () => {
      window.clearInterval(timer);
      meterRef.current = null;
      setMeter(null);
    };
  }, [live]);

  const shoot = useCallback(async () => {
    const v = video.current;
    const s = streamRef.current;
    if (!v || !s || !v.videoWidth || busy) return;
    setBusy(true);
    setHolding(true);
    setError(null);
    // A short burst; keep the sharpest frame (pressing moves the scope).
    let canvas: HTMLCanvasElement | null = null;
    let best = -1;
    for (let k = 0; k < BURST; k++) {
      if (k) await wait(BURST_GAP_MS);
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      const f = sharpnessOf(c);
      if (f > best) {
        best = f;
        canvas = c;
      }
    }
    setHolding(false);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 140);
    if (!canvas) {
      setBusy(false);
      return;
    }
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.95));
    if (!blob) {
      setBusy(false);
      return;
    }
    const track = s.getVideoTracks()[0];
    const form = new FormData();
    form.set('file', blob, 'microscope.jpg');
    form.set('region', region);
    form.set('source', 'camera');
    form.set('capturedAt', new Date().toISOString());
    const mm = isDinoLite(track?.label) ? zoomMm : null;
    if (mm) form.set('fieldOfViewMm', String(mm));
    form.set(
      'captureMeta',
      JSON.stringify({
        device: track?.label?.slice(0, 100) ?? null,
        width: canvas.width,
        height: canvas.height,
        scope: true,
        ...(mm ? { zoom } : {}),
        burst: BURST,
        burstFocus: Math.round(best),
        // What the live check showed when the photo was taken.
        liveSkin: meterRef.current?.skin != null ? Math.round(meterRef.current.skin) : null,
        liveScalp: meterRef.current ? Math.round(meterRef.current.scalp * 1000) / 1000 : null,
      }),
    );
    try {
      await upload(`/assessments/${assessmentId}/images`, form, () => {});
      // Remember the camera that took a photo, so it opens first next time.
      const used = track?.getSettings().deviceId;
      if (used) store(SAVED_KEY, used);
      setCount((c) => c + 1);
      onAdded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [assessmentId, region, onAdded, busy, zoom, zoomMm]);

  // Space or Enter takes a photo (keyboard or a foot pedal), unless typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
      e.preventDefault();
      void shoot();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shoot]);

  return (
    <div className="hair-scope" style={{ marginTop: 10 }}>
      <div className="hair-row between" style={{ marginBottom: 8 }}>
        <span className="hair-row" style={{ gap: 6 }}>
          <Microscope size={16} aria-hidden />
          {devices.length > 1 ? (
            <select value={deviceId} onChange={(e) => switchTo(e.target.value)} aria-label={tr('Camera', 'الكاميرا')}>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${tr('Camera', 'كاميرا')} ${i + 1}`}
                </option>
              ))}
            </select>
          ) : (
            <b className="hair-small">{devices[0]?.label || tr('Microscope', 'الميكروسكوب')}</b>
          )}
        </span>
        <button
          type="button"
          className="btn btn-ghost sm"
          onClick={() => {
            stop();
            onClose();
          }}
        >
          <X size={14} aria-hidden /> {tr('Done', 'تم')}
        </button>
      </div>
      {noScope && live && (
        <p className="hair-warn hair-small">
          {tr('This looks like the computer’s own camera. Plug in the microscope, or choose it in the list above.', 'يبدو أن هذه كاميرا الكمبيوتر. وصّل الميكروسكوب أو اختره من القائمة أعلاه.')}
        </p>
      )}
      {dino && (
        <div className="hair-row hair-small" style={{ gap: 6, marginBottom: 8 }}>
          <label className="hair-row" style={{ gap: 6 }}>
            <b>{tr('Number on the dial', 'الرقم على العجلة')}</b>
            <input
              className="hair-dial"
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              maxLength={6}
              placeholder="50"
              value={zoomText}
              aria-invalid={Boolean(zoomText.trim()) && !zoomMm}
              onChange={(e) => typeZoom(e.target.value)}
              // Enter finishes typing, so the next Space or Enter takes a photo.
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.blur();
              }}
            />
            <span aria-hidden>×</span>
          </label>
          <span className={zoomMm ? 'dim' : 'hair-warn'}>
            {zoomMm
              ? tr(`Photo about ${zoomMm.toFixed(1)} mm wide. Change the number whenever you turn the dial.`, `عرض الصورة نحو ${zoomMm.toFixed(1)} مم. غيّر الرقم كلما أدرت العجلة.`)
              : zoomText.trim()
                ? tr(`Type a number from ${ZOOM_MIN} to ${ZOOM_MAX}.`, `اكتب رقمًا من ${ZOOM_MIN} إلى ${ZOOM_MAX}.`)
                : tr('Type the number you see on it, to measure hairs in real sizes.', 'اكتب الرقم الذي تراه عليها لقياس الشعر بأحجام حقيقية.')}
          </span>
        </div>
      )}
      <div style={{ position: 'relative' }}>
        <video ref={video} autoPlay playsInline muted onClick={() => void shoot()} style={{ width: '100%', borderRadius: 14, background: '#000', display: 'block', cursor: live ? 'pointer' : 'default', aspectRatio: '4 / 3', objectFit: 'contain' }} />
        {flash && <div aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: 14, background: '#fff', opacity: 0.6 }} />}
        {holding && (
          <div aria-live="polite" style={{ position: 'absolute', insetInline: 0, bottom: 10, textAlign: 'center' }}>
            <span style={{ background: 'rgba(0,0,0,.65)', color: '#fff', borderRadius: 999, padding: '4px 12px', fontSize: '.85rem' }}>{tr('Hold still…', 'ثبّت الجهاز…')}</span>
          </div>
        )}
        {!live && !error && (
          <div className="dim" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff' }}>
            <Loader2 className="hair-spin" size={22} aria-hidden />
          </div>
        )}
      </div>
      {live && meter && <LiveChecks meter={meter} />}
      <div className="hair-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-primary" disabled={!live || busy} onClick={() => void shoot()}>
          {busy ? <Loader2 className="hair-spin" size={16} aria-hidden /> : <Camera size={16} aria-hidden />} {busy ? tr('Saving…', 'جارٍ الحفظ…') : tr('Take photo', 'التقاط صورة')}
        </button>
        <span className="dim hair-small">
          {tr('or press Space', 'أو اضغط المسافة')}
          {count > 0 && <span className="hair-ok"> · {tr(`${count} taken`, `${count} صورة`)}</span>}
        </span>
      </div>
      <InlineError error={error} />
    </div>
  );
}

/** Focus meter and capture hints under the live view. Advice only: a photo can always be taken. */
function LiveChecks({ meter }: { meter: FrameMeasure & { peak: number } }) {
  const { tr } = useTr();
  const { level, sharp } = focusLevel(meter.focus, meter.peak);
  const hints = hintsFor(meter);
  return (
    <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
      <div className="hair-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <span className="hair-small" style={{ minWidth: 64, fontWeight: 600 }}>
          {tr('Focus', 'التركيز')}
        </span>
        <div
          className="hair-progressbar"
          role="meter"
          aria-label={tr('Focus', 'التركيز')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          style={{ flex: 1, height: 8 }}
        >
          <i style={{ width: `${Math.round(level * 100)}%`, background: sharp ? 'var(--ok)' : 'var(--warn-ink)' }} />
        </div>
        <span className="hair-small" style={{ color: sharp ? 'var(--ok)' : 'var(--warn-ink)', minWidth: 110 }}>
          {sharp ? tr('Sharp', 'واضح') : tr('Turn the focus wheel', 'أدر عجلة التركيز')}
        </span>
      </div>
      {hints.map((h) => (
        <p key={h} className="hair-warn hair-small" style={{ margin: 0 }}>
          {h === 'too_bright'
            ? tr('Too bright: the skin looks almost white, so colour and flakes can’t be judged. Turn the light dial on the microscope down.', 'الإضاءة قوية: يبدو الجلد أبيض تقريبًا فلا يمكن تقييم اللون والقشور. خفّض عجلة الإضاءة في الميكروسكوب.')
            : h === 'too_dark'
              ? tr('Too dark: turn the light dial on the microscope up.', 'الإضاءة ضعيفة: ارفع عجلة الإضاءة في الميكروسكوب.')
              : tr('Hair is covering the scalp: part the hair so the skin shows between the hairs.', 'الشعر يغطي فروة الرأس: افرق الشعر ليظهر الجلد بين الشعيرات.')}
        </p>
      ))}
    </div>
  );
}
