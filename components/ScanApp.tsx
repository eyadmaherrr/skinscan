'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { prepareImage, type PreparedImage } from '@/lib/client/prepare-image';
import { requestScan } from '@/lib/client/scan-api';
import { trackEvent } from '@/lib/posthog';
import { useAuth } from '@/lib/client/use-auth';
import type { ScanFailure, ScanSuccess } from '@/lib/skin-analysis/types';
import Analyzing from './Analyzing';
import BrandHeader from './BrandHeader';
import CameraCapture from './CameraCapture';
import FaceScan from './FaceScan';
import Landing from './Landing';
import { useI18n } from './LocaleProvider';
import PhotoPreview from './PhotoPreview';
import PhotoStep from './PhotoStep';
import Results from './Results';
import RetakeNotice from './RetakeNotice';
import SiteFooter from './SiteFooter';

/** `sides`: the face scan's photos of the head turned left and right (v5.5); none for an uploaded photo. */
type Step =
  | { name: 'landing' }
  | { name: 'photo'; error?: string }
  | { name: 'camera' }
  | { name: 'preview'; photo: PreparedImage; sides: PreparedImage[] }
  | { name: 'analyzing'; photo: PreparedImage; sides: PreparedImage[] }
  | { name: 'retake'; photo: PreparedImage; sides: PreparedImage[]; failure: ScanFailure }
  | { name: 'results'; photo: PreparedImage; sides: PreparedImage[]; result: ScanSuccess };

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

export default function ScanApp() {
  const { t, locale } = useI18n();
  const { authenticated, required, loading, openSignIn, whenReady, onResume } = useAuth();
  const [step, setStep] = useState<Step>({ name: 'landing' });
  /** The face scan's guide could not start here (or was declined): use the simple camera. */
  const [simpleCamera, setSimpleCamera] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const deviceCameraRef = useRef<HTMLInputElement>(null);
  const photoUrlsRef = useRef<string[]>([]);
  const mainRef = useRef<HTMLElement>(null);
  /** "Start" was pressed before the sign-in check finished. */
  const startWhenReady = useRef(false);

  const allowed = authenticated || !required;

  // Free the previous photos' memory whenever they are replaced, and on unmount.
  const trackPhoto = useCallback((photo: PreparedImage | null, sides: PreparedImage[] = []) => {
    const keep = new Set([photo, ...sides].filter((p): p is PreparedImage => p !== null).map((p) => p.url));
    for (const url of photoUrlsRef.current) if (!keep.has(url)) URL.revokeObjectURL(url);
    photoUrlsRef.current = [...keep];
  }, []);
  useEffect(() => () => trackPhoto(null), [trackPhoto]);

  useEffect(() => {
    if (step.name !== 'camera') {
      window.scrollTo({ top: 0 });
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [step.name]);

  const goToPhotoStep = useCallback(() => {
    trackPhoto(null);
    setStep({ name: 'photo' });
  }, [trackPhoto]);

  /** Every way into the scan goes through here: signed-out patients are asked to sign in first. */
  const requireSignIn = useCallback(() => {
    if (allowed) return false;
    trackEvent('blocked', { reason: 'signed_out', where: 'scan' });
    openSignIn(true);
    return true;
  }, [allowed, openSignIn]);

  const handleStartScan = useCallback(() => {
    if (loading) {
      startWhenReady.current = true;
      return;
    }
    if (!requireSignIn()) goToPhotoStep();
  }, [loading, requireSignIn, goToPhotoStep]);

  // After the sign-in check: continue a start that was pressed early, or a scan
  // started before signing in on the clinic website (it returns with ?scan=1).
  useEffect(
    () =>
      whenReady(({ allowed: ok }) => {
        const params = new URLSearchParams(window.location.search);
        const resume = params.get('scan') === '1';
        if (resume) {
          params.delete('scan');
          const query = params.toString();
          window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
        }
        if (!resume && !startWhenReady.current) return;
        startWhenReady.current = false;
        if (ok) goToPhotoStep();
        else openSignIn(true);
      }),
    [whenReady, goToPhotoStep, openSignIn],
  );

  // Signed in through the pop-up window after pressing Start: go on to the photo.
  useEffect(() => onResume(goToPhotoStep), [onResume, goToPhotoStep]);

  const handleFile = useCallback(
    async (file: Blob | undefined | null) => {
      if (!file || requireSignIn()) return;
      try {
        const photo = await prepareImage(file);
        trackPhoto(photo);
        setStep({ name: 'preview', photo, sides: [] });
      } catch {
        setStep({ name: 'photo', error: t.photo.unreadable });
      }
    },
    [requireSignIn, trackPhoto, t],
  );

  const goHome = useCallback(() => {
    if (step.name === 'analyzing') return;
    trackPhoto(null);
    setStep({ name: 'landing' });
  }, [step.name, trackPhoto]);

  const openUpload = useCallback(() => {
    if (!requireSignIn()) uploadRef.current?.click();
  }, [requireSignIn]);

  const openDeviceCamera = useCallback(() => {
    if (!requireSignIn()) deviceCameraRef.current?.click();
  }, [requireSignIn]);

  const takePhoto = useCallback(() => {
    if (requireSignIn()) return;
    const liveCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
    if (liveCamera) setStep({ name: 'camera' });
    else openDeviceCamera();
  }, [requireSignIn, openDeviceCamera]);

  const handleFaceScan = useCallback(
    (photo: PreparedImage, sides: PreparedImage[]) => {
      trackPhoto(photo, sides);
      setStep({ name: 'preview', photo, sides });
    },
    [trackPhoto],
  );

  const switchToSimpleCamera = useCallback(() => setSimpleCamera(true), []);

  const analyze = useCallback(
    async (photo: PreparedImage, sides: PreparedImage[]) => {
      if (requireSignIn()) return;
      setStep({ name: 'analyzing', photo, sides });
      trackEvent('scan_started', { photos: 1 + sides.length });
      const started = Date.now();
      const [response] = await Promise.all([
        requestScan(photo.blob, locale, undefined, sides.map((s) => s.blob)),
        // Keep the progress view on screen briefly so the transition is not jarring.
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
      // Analytics get counts and reason codes only, never scores (lib/posthog.ts).
      if (response.success) {
        trackEvent('scan_completed', {
          withheld: Object.values(response.analysis).filter((m) => m.score === null).length,
          seconds: Math.round((Date.now() - started) / 1000),
        });
        setStep({ name: 'results', photo, sides, result: response });
      } else if (response.error.code === 'unauthenticated') {
        // The session ended meanwhile: sign in again, then the photo step opens.
        trackEvent('blocked', { reason: 'signed_out', where: 'scan' });
        setStep({ name: 'landing' });
        openSignIn(true);
      } else {
        if (response.error.code === 'image_quality') {
          trackEvent('retake_requested', { reasons: (response.imageQuality?.issues ?? []).map((i) => i.code).join(',') || 'unknown' });
        } else trackEvent('scan_failed', { reason: response.error.code });
        setStep({ name: 'retake', photo, sides, failure: response });
      }
    },
    [requireSignIn, openSignIn, locale],
  );

  return (
    <>
      <BrandHeader onHome={goHome} />
      <main ref={mainRef} tabIndex={-1} className={`page page-${step.name}`}>
        {step.name === 'landing' ? <Landing onStart={handleStartScan} signInNeeded={required} /> : null}
        {step.name === 'photo' ? <PhotoStep onTakePhoto={takePhoto} onUpload={openUpload} error={step.error} /> : null}
        {step.name === 'preview' ? (
          <PhotoPreview
            url={step.photo.url}
            sideUrls={step.sides.map((s) => s.url)}
            onAnalyze={() => analyze(step.photo, step.sides)}
            onRetake={goToPhotoStep}
          />
        ) : null}
        {step.name === 'analyzing' ? <Analyzing url={step.photo.url} /> : null}
        {step.name === 'retake' ? (
          <RetakeNotice failure={step.failure} onRetake={takePhoto} onUpload={openUpload} />
        ) : null}
        {step.name === 'results' ? (
          <Results
            result={step.result}
            photo={step.photo}
            onScanAgain={() => {
              if (!requireSignIn()) goToPhotoStep();
            }}
          />
        ) : null}
      </main>

      {step.name === 'camera' && !simpleCamera ? (
        <FaceScan
          onComplete={handleFaceScan}
          onCancel={goToPhotoStep}
          onFallback={switchToSimpleCamera}
          onUseDeviceCamera={openDeviceCamera}
          onUpload={openUpload}
        />
      ) : null}
      {step.name === 'camera' && simpleCamera ? (
        <CameraCapture
          onCapture={handleFile}
          onCancel={goToPhotoStep}
          onUseDeviceCamera={openDeviceCamera}
          onUpload={openUpload}
        />
      ) : null}

      <input
        ref={uploadRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={deviceCameraRef}
        type="file"
        accept="image/*"
        capture="user"
        hidden
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <SiteFooter />
    </>
  );
}
