'use client';

import { AlertCircle, ArrowLeft, ArrowRight, Check, ImageUp, Loader2, RotateCcw, Sun, SunDim, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cameraErrorMessage, openCamera } from '@/lib/client/camera';
import { coverTransform, cropFor, judge, motion, ovalFor, readFace, STILL, type GuideTip, type ScanPhase } from '@/lib/client/face-guide';
import { grabFrame, loadFaceTracker, type FaceTracker } from '@/lib/client/face-tracker';
import type { PreparedImage } from '@/lib/client/prepare-image';
import { fill, useI18n } from './LocaleProvider';

/**
 * The live face scan (v5.5): three photos taken automatically while a guide
 * on the device watches the camera — the face straight on, then turned to
 * the left, then to the right. The guide (lib/client/face-guide.ts,
 * face-tracker.ts) says what to change ("move closer", "turn a little
 * more") and takes each photo once everything is right and the face has
 * held still for a moment. The camera frames stay on the device; only the
 * three photos are handed on (cropped around the face, mirrored as seen).
 *
 * If the guide can't load (an old browser), the simple camera takes over;
 * if a side photo just won't come, it can be skipped and the scan goes on
 * with what it has.
 */

const PHASES: ScanPhase[] = ['front', 'left', 'right'];
/** All tips met and holding still for this long (ms) takes the photo. */
const HOLD_MS: Record<ScanPhase, number> = { front: 900, left: 600, right: 600 };
/** After this long on one photo, offer to take it anyway (front) or skip it (sides). */
const STUCK_MS = 20_000;
/**
 * Use the simple camera if the guide hasn't loaded by then. First use downloads about 6 MB (ORT WASM and
 * both models, compressed): 15 s on a slow connection in the production check. "Use the simple camera"
 * stays visible meanwhile, so a slow load never traps anyone.
 */
const LOAD_TIMEOUT_MS = 45_000;
/** A new tip shows once it has lasted this long, so the text doesn't flicker. */
const TIP_SETTLE_MS = 350;
/** Pause after each photo, so the next instruction is read before anything happens. */
const AFTER_CAPTURE_MS = 1000;
/** Photo size limit: the three together must stay well inside the upload limit. */
const MAX_PHOTO_BYTES = 1.2 * 1024 * 1024;

interface Props {
  onComplete: (front: PreparedImage, sides: PreparedImage[]) => void;
  onCancel: () => void;
  /** The guide could not start (old browser, no WebAssembly): use the simple camera. */
  onFallback: () => void;
  onUseDeviceCamera: () => void;
  onUpload: () => void;
}

interface LastReading {
  points: Float32Array;
  /** Camera-frame pixels per guide-frame pixel. */
  toVideo: number;
  smile: number;
}

/** The photo: a square around the face from the full camera frame, mirrored the way the person saw it. */
async function takePhoto(video: HTMLVideoElement, last: LastReading | null): Promise<PreparedImage | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  let crop: { x: number; y: number; size: number; scale: number };
  if (last) {
    const points = last.points.map((v) => v * last.toVideo);
    crop = cropFor(points, vw, vh);
  } else {
    const size = Math.min(vw, vh);
    crop = { x: Math.round((vw - size) / 2), y: Math.round((vh - size) / 2), size, scale: Math.min(1, 1600 / size) };
  }
  const out = Math.round(crop.size * crop.scale);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.translate(out, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, crop.x, crop.y, crop.size, crop.size, 0, 0, out, out);
  for (const quality of [0.92, 0.86, 0.8]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && (blob.size <= MAX_PHOTO_BYTES || quality === 0.8)) return { blob, url: URL.createObjectURL(blob), width: out, height: out };
  }
  return null;
}

export default function FaceScan({ onComplete, onCancel, onFallback, onUseDeviceCamera, onUpload }: Props) {
  const { t } = useI18n();
  const f = t.faceScan;
  const maskId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<FaceTracker | null>(null);

  const [status, setStatus] = useState<'starting' | 'running' | 'error'>('starting');
  const [error, setError] = useState<string | null>(null);
  /** Bumped by "Try again" to restart the camera. */
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState(0);
  const [tip, setTip] = useState<GuideTip>('no_face');
  const [hold, setHold] = useState(0);
  const [justTook, setJustTook] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [light, setLight] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** The camera stream, once open (attached to the video element when both exist). */
  const [live, setLive] = useState<MediaStream | null>(null);

  // The guide loop reads these between renders.
  const phaseRef = useRef(0);
  const photosRef = useRef<(PreparedImage | null)[]>([]);
  const sizeRef = useRef({ w: 0, h: 0 });
  const frontSmileRef = useRef(0);
  const lastRef = useRef<LastReading | null>(null);
  const steadySinceRef = useRef<number | null>(null);
  const phaseStartRef = useRef(0);
  const pausedUntilRef = useRef(0);
  const tipRef = useRef<{ tip: GuideTip; since: number }>({ tip: 'no_face', since: 0 });
  const stuckRef = useRef(false);
  const busyRef = useRef(false);
  const doneRef = useRef(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  // Photos taken but never handed on (the scan was closed): free them.
  useEffect(
    () => () => {
      if (!doneRef.current) for (const p of photosRef.current) if (p) URL.revokeObjectURL(p.url);
    },
    [],
  );

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      sizeRef.current = { w: width, h: height };
      setSize({ w: width, h: height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Camera and guide, started together.
  useEffect(() => {
    let cancelled = false;
    async function start() {
      setStatus('starting');
      setError(null);
      setLive(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t.camera.unavailable);
        setStatus('error');
        return;
      }
      const tracker = Promise.race([
        loadFaceTracker(),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('face guide timed out')), LOAD_TIMEOUT_MS)),
      ]);
      tracker.catch(() => undefined);
      let stream: MediaStream;
      try {
        stop();
        stream = await openCamera('user', () => cancelled);
      } catch (e) {
        if (!cancelled) {
          setError(cameraErrorMessage(e, t.camera));
          setStatus('error');
        }
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setLive(stream);
      try {
        trackerRef.current = await tracker;
        trackerRef.current.reset();
      } catch {
        if (!cancelled) {
          stop();
          onFallback();
        }
        return;
      }
      if (!cancelled) {
        phaseStartRef.current = performance.now();
        setStatus('running');
      }
    }
    start();
    return () => {
      cancelled = true;
      stop();
    };
    // Restarts on "Try again" only, not when the language object is recreated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, stop]);

  // The video element comes back only once the error screen has gone (after "Try again"), which can be after the stream opened.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !live) return;
    if (video.srcObject !== live) video.srcObject = live;
    video.play().catch(() => undefined);
  }, [live, error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  /** On to the next photo (or finish), with or without a photo for this one. */
  const advance = useCallback(
    (took: boolean) => {
      const now = performance.now();
      steadySinceRef.current = null;
      stuckRef.current = false;
      pausedUntilRef.current = now + AFTER_CAPTURE_MS;
      phaseStartRef.current = now + AFTER_CAPTURE_MS;
      tipRef.current = { tip: 'no_face', since: now };
      setStuck(false);
      setHold(0);
      if (took) {
        setJustTook(true);
        window.setTimeout(() => setJustTook(false), AFTER_CAPTURE_MS);
      }
      const next = phaseRef.current + 1;
      if (next < PHASES.length) {
        phaseRef.current = next;
        setPhase(next);
        return;
      }
      const [front, ...sides] = photosRef.current;
      if (!front) return;
      doneRef.current = true;
      stop();
      onComplete(front, sides.filter((p): p is PreparedImage => p !== null));
    },
    [onComplete, stop],
  );

  const capture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || busyRef.current) return;
    busyRef.current = true;
    try {
      const last = lastRef.current;
      const photo = await takePhoto(video, last);
      const i = phaseRef.current;
      if (!photo) return;
      if (i === 0) frontSmileRef.current = last?.smile ?? 0;
      photosRef.current[i] = photo;
      advance(true);
    } finally {
      busyRef.current = false;
    }
  }, [advance]);

  const skip = useCallback(() => {
    photosRef.current[phaseRef.current] = null;
    advance(false);
  }, [advance]);

  // The guide: read each frame, pick the tip, take the photo when ready.
  useEffect(() => {
    if (status !== 'running') return;
    let stopped = false;
    let raf = 0;
    const canvas = document.createElement('canvas');

    const showTip = (next: GuideTip, now: number) => {
      if (tipRef.current.tip !== next) tipRef.current = { tip: next, since: now };
      else if (next === 'ok' || now - tipRef.current.since >= TIP_SETTLE_MS) setTip(next);
    };

    const step = async () => {
      const video = videoRef.current;
      const tracker = trackerRef.current;
      const p = PHASES[phaseRef.current];
      if (!video || !tracker || !p || busyRef.current || doneRef.current) return;
      const frame = grabFrame(video, canvas);
      if (!frame) return;
      const tracked = await tracker.track(frame);
      if (stopped) return;
      const now = performance.now();
      const { w, h } = sizeRef.current;
      const reading = tracked ? readFace(frame, tracked.points, tracked.faces) : null;
      const previous = lastRef.current?.points;
      lastRef.current = reading ? { points: reading.points, toVideo: video.videoWidth / frame.width, smile: reading.expression.smile } : null;
      if (now < pausedUntilRef.current) return;

      let next = judge(p, reading, coverTransform(frame.width, frame.height, w, h, true), ovalFor(w, h), frontSmileRef.current);
      const still = reading && previous ? motion(previous, reading.points, reading.iod) <= STILL : false;
      if (next === 'ok' && !still) next = 'hold';
      if (next === 'ok') {
        steadySinceRef.current ??= now;
        const progress = Math.min(1, (now - steadySinceRef.current) / HOLD_MS[p]);
        setHold(Math.round(progress * 20) / 20);
        if (progress >= 1) {
          await capture();
          return;
        }
      } else {
        steadySinceRef.current = null;
        setHold(0);
      }
      showTip(next, now);
      if (!stuckRef.current && now - phaseStartRef.current > STUCK_MS) {
        stuckRef.current = true;
        setStuck(true);
      }
    };

    const loop = async () => {
      if (stopped) return;
      try {
        await step();
      } catch {
        // One unreadable frame: carry on with the next.
      }
      if (!stopped) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [status, capture]);

  const current = PHASES[Math.min(phase, PHASES.length - 1)];
  const oval = size.w ? ovalFor(size.w, size.h) : null;
  const ready = tip === 'ok' && hold > 0;
  const message = justTook ? f.captured : status === 'starting' ? f.preparing : f.tips[tip];
  const arrow = !justTook && tip === 'turn_left' ? 'left' : !justTook && tip === 'turn_right' ? 'right' : null;

  return (
    <div className="cameraOverlay" role="dialog" aria-modal="true" aria-label={f.dialog}>
      <div ref={frameRef} className={`cameraFrame faceScan${light ? ' lit' : ''}`}>
        {error ? (
          <div className="cameraError">
            <AlertCircle size={36} aria-hidden />
            <p>{error}</p>
            <div className="actions center">
              <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                <RotateCcw size={18} aria-hidden /> {t.camera.retry}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onUseDeviceCamera}>
                {t.camera.deviceCamera}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onUpload}>
                <ImageUp size={18} aria-hidden /> {t.camera.upload}
              </button>
            </div>
            <button type="button" className="iconBtn faceScanErrorClose" onClick={onCancel} aria-label={f.close}>
              <X size={20} aria-hidden />
            </button>
          </div>
        ) : (
          <>
            <video ref={videoRef} className="mirrored" playsInline muted autoPlay />
            {oval ? (
              <svg className="faceScanOverlay" viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden>
                <defs>
                  <mask id={maskId}>
                    <rect width={size.w} height={size.h} fill="white" />
                    <ellipse cx={oval.cx} cy={oval.cy} rx={oval.rx} ry={oval.ry} fill="black" />
                  </mask>
                </defs>
                <rect className="faceScanSurround" width={size.w} height={size.h} mask={`url(#${maskId})`} />
                <ellipse className={`faceScanOval${ready || justTook ? ' ready' : ''}`} cx={oval.cx} cy={oval.cy} rx={oval.rx} ry={oval.ry} />
                <ellipse
                  className="faceScanProgress"
                  visibility={hold > 0 || justTook ? 'visible' : 'hidden'}
                  cx={oval.cx}
                  cy={oval.cy}
                  rx={oval.rx}
                  ry={oval.ry}
                  pathLength={100}
                  strokeDasharray={`${(justTook ? 1 : hold) * 100} 100`}
                  transform={`rotate(-90 ${oval.cx} ${oval.cy})`}
                />
              </svg>
            ) : null}

            <div className="cameraTopBar">
              <button
                type="button"
                className={`iconBtn${light ? ' faceScanLightOn' : ''}${tip === 'dark' && !light ? ' attention' : ''}`}
                onClick={() => setLight((on) => !on)}
                aria-pressed={light}
                aria-label={light ? f.lightOff : f.lightOn}
                title={light ? f.lightOff : f.lightOn}
              >
                {light ? <Sun size={20} aria-hidden /> : <SunDim size={20} aria-hidden />}
              </button>
              <ol className="faceScanSteps">
                {PHASES.map((p, i) => (
                  <li key={p} className={i < phase ? 'done' : i === phase ? 'current' : undefined} aria-current={i === phase ? 'step' : undefined}>
                    <span className="faceScanStepMark" aria-hidden>
                      {i < phase ? <Check size={12} /> : i + 1}
                    </span>
                    <span className="faceScanStepLabel">{f.steps[p]}</span>
                  </li>
                ))}
              </ol>
              <button type="button" className="iconBtn" onClick={onCancel} aria-label={f.close}>
                <X size={20} aria-hidden />
              </button>
            </div>

            <div
              className={`faceScanTip${ready || justTook ? ' good' : ''}`}
              style={oval ? { top: Math.min(size.h - 170, oval.cy + oval.ry + 14) } : undefined}
              aria-hidden
            >
              {status === 'starting' ? <Loader2 className="spin" size={18} /> : null}
              {justTook ? <Check size={18} /> : null}
              {arrow === 'left' ? <ArrowLeft size={20} /> : null}
              <span>{message}</span>
              {arrow === 'right' ? <ArrowRight size={20} /> : null}
            </div>
            <p className="srOnly" aria-live="polite">
              {fill(f.progress, { n: String(Math.min(phase + 1, PHASES.length)) })}. {message}
            </p>

            <div className="faceScanBottom">
              {stuck && status === 'running' ? (
                current === 'front' ? (
                  <button type="button" className="btn btn-primary" onClick={capture}>
                    {f.takeNow}
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost faceScanSkip" onClick={skip}>
                    {f.skipSide}
                  </button>
                )
              ) : null}
              <p className="faceScanPrivacy">{f.privacy}</p>
              <button
                type="button"
                className="faceScanLink"
                onClick={() => {
                  stop();
                  onFallback();
                }}
              >
                {f.simpleCamera}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
