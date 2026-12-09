import type { Messages } from '../messages';

/** Camera helpers shared by the face scan (components/FaceScan.tsx) and the simple camera (components/CameraCapture.tsx). */

export type Facing = 'user' | 'environment';

export const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * Opens the camera, from the best request to the most basic. Some laptop
 * cameras can't start at a high resolution or with a facing mode, and on
 * Windows a camera stays busy for a moment after a failed (or just closed)
 * request, which shows up as "NotReadableError" — so each step waits a bit
 * longer before asking again.
 */
export async function openCamera(facing: Facing, cancelled: () => boolean): Promise<MediaStream> {
  const requests: (MediaTrackConstraints | true)[] = [
    { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } },
    { facingMode: facing },
    true,
    true,
  ];
  let lastError: unknown;
  for (let i = 0; i < requests.length; i++) {
    if (i) await wait(350 * i);
    if (cancelled()) throw new DOMException('Camera request cancelled', 'AbortError');
    try {
      return await navigator.mediaDevices.getUserMedia({ video: requests[i], audio: false });
    } catch (error) {
      lastError = error;
      const name = error instanceof Error ? error.name : '';
      // Asking again can't help when access is refused or there is no camera.
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') throw error;
    }
  }
  throw lastError;
}

export function cameraErrorMessage(error: unknown, t: Messages['camera']): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return t.blocked;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t.notFound;
  if (name === 'NotReadableError') return t.inUse;
  return t.failed;
}
