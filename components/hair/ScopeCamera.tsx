'use client';

import { Camera, Loader2, Microscope, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { upload, useTr } from './client';
import { InlineError } from './ui';

/**
 * Live capture from a USB trichoscope / dermatoscope on the clinic computer.
 * These scopes present themselves to Windows and the browser as an ordinary
 * webcam, so no vendor software is needed. The scope is picked by itself
 * (the last one used, else the first camera that is not the laptop's own),
 * and each photo uploads straight away as source "camera".
 *
 * The SNAP button on the scope body cannot reach a web page (it is a UVC
 * still-image trigger the browser does not expose), so the photo is taken
 * with the on-screen button or the space bar / Enter, which also lets a USB
 * foot pedal set to send a key work as a trigger.
 */

const SAVED_KEY = 'hair-scope-camera';
// Labels of cameras that are not a scope: the laptop's own, IR, phone links, virtual.
const NOT_SCOPE = /integrated|built-?in|facetime|front|rear|back camera|\bir\b|infrared|windows studio|virtual|obs|droidcam|phone link|continuity/i;

function chooseScope(list: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(SAVED_KEY);
  } catch {
    /* storage blocked */
  }
  return list.find((d) => d.deviceId === saved) ?? list.find((d) => d.label && !NOT_SCOPE.test(d.label));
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
  const [error, setError] = useState<string | null>(null);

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
            ? tr('The microscope is busy. Close any other program using it (Camera, Digital Viewer, Zoom…), or unplug it and plug it back in.', 'الميكروسكوب مشغول. أغلق أي برنامج آخر يستخدمه (الكاميرا، Digital Viewer، Zoom…) أو افصله وأعد توصيله.')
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
        const scope = chooseScope(list);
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
      try {
        window.localStorage.setItem(SAVED_KEY, id);
      } catch {
        /* storage blocked */
      }
    } catch (e) {
      fail(e);
    }
  };

  const shoot = useCallback(async () => {
    const v = video.current;
    const s = streamRef.current;
    if (!v || !s || !v.videoWidth || busy) return;
    setBusy(true);
    setError(null);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 140);
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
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
    form.set('captureMeta', JSON.stringify({ device: track?.label?.slice(0, 100) ?? null, width: canvas.width, height: canvas.height, scope: true }));
    try {
      await upload(`/assessments/${assessmentId}/images`, form, () => {});
      // Remember the camera that took a photo, so it opens first next time.
      try {
        if (track?.getSettings().deviceId) window.localStorage.setItem(SAVED_KEY, track.getSettings().deviceId!);
      } catch {
        /* storage blocked */
      }
      setCount((c) => c + 1);
      onAdded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [assessmentId, region, onAdded, busy]);

  // Space or Enter takes a photo (keyboard or a foot pedal), unless typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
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
      <div style={{ position: 'relative' }}>
        <video ref={video} autoPlay playsInline muted onClick={() => void shoot()} style={{ width: '100%', borderRadius: 14, background: '#000', display: 'block', cursor: live ? 'pointer' : 'default', aspectRatio: '4 / 3', objectFit: 'contain' }} />
        {flash && <div aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: 14, background: '#fff', opacity: 0.6 }} />}
        {!live && !error && (
          <div className="dim" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff' }}>
            <Loader2 className="hair-spin" size={22} aria-hidden />
          </div>
        )}
      </div>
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
