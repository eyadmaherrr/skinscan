import type * as OrtWeb from 'onnxruntime-web';
import type { Rgb8 } from '../vision-v5/decode';
import {
  cropTensor,
  decodeDetections,
  decodeMesh,
  DET_INPUT,
  MESH_INPUT,
  MESH_POINTS,
  roiFromDetection,
  roiFromMesh,
  wholeImageRoi,
  type Roi,
} from '../vision-v5/face-core';

/**
 * The live face scan's face tracker (browser only). It runs the same two
 * MediaPipe models as the server (BlazeFace detection and Face Mesh, with
 * the same pre- and post-processing from lib/vision-v5/face-core.ts) on
 * small copies of the camera frames, with ONNX Runtime Web's WebAssembly
 * build. Everything is served from this site (/vendor, copied there by
 * scripts/copy-face-tracker.mjs): the camera frames never leave the device;
 * only the three photos the person takes are uploaded for analysis.
 *
 * Like MediaPipe's own face landmarker, it detects the face once and then
 * follows it with the landmarks of the previous frame, re-running the
 * detector every few frames to notice a second face.
 */

type Ort = typeof OrtWeb;
type Session = OrtWeb.InferenceSession;

const BASE = '/vendor';
/** The detector also runs every this many frames while following a face. */
const DETECT_EVERY = 12;
/** Longest side of the frames the guide reads (pixels). */
export const TRACK_SIDE = 480;

export interface Tracked {
  /** 478 landmarks, x, y, z in the frame's pixels. */
  points: Float32Array;
  /** Faces the detector found the last time it ran. */
  faces: number;
}

export class FaceTracker {
  private last: Float32Array | null = null;
  private frames = 0;
  private faces = 0;

  constructor(
    private readonly ort: Ort,
    private readonly detector: Session,
    private readonly mesh: Session,
  ) {}

  /** Start again from detection (for example after the camera restarts). */
  reset(): void {
    this.last = null;
    this.frames = 0;
  }

  private async run(session: Session, data: Float32Array, n: number) {
    const input = new this.ort.Tensor('float32', data, [1, n, n, 3]);
    return Object.values(await session.run({ [session.inputNames[0]]: input }));
  }

  async track(frame: Rgb8): Promise<Tracked | null> {
    const detect = !this.last || this.frames % DETECT_EVERY === 0;
    this.frames++;
    let roi: Roi | null = this.last ? roiFromMesh(this.last) : null;
    if (detect) {
      const whole = wholeImageRoi(frame);
      const out = await this.run(this.detector, cropTensor(frame, whole, DET_INPUT, -1, 1), DET_INPUT);
      const reg = out.find((t) => t.dims[t.dims.length - 1] === 16)?.data as Float32Array | undefined;
      const cls = out.find((t) => t.dims[t.dims.length - 1] === 1)?.data as Float32Array | undefined;
      const dets = reg && cls ? decodeDetections(reg, cls, whole, 0.5).sort((a, b) => b.w * b.h - a.w * a.h) : [];
      this.faces = dets.length;
      if (!dets.length) {
        this.last = null;
        return null;
      }
      roi ??= roiFromDetection(dets[0]);
    }
    if (!roi) return null;
    const out = await this.run(this.mesh, cropTensor(frame, roi, MESH_INPUT, 0, 1), MESH_INPUT);
    const lm = out.find((t) => t.data.length === MESH_POINTS * 3)?.data as Float32Array | undefined;
    const flag = out.find((t) => t.dims.length === 4 && t.data.length === 1);
    if (!lm) return null;
    const mesh = decodeMesh(lm, flag ? (flag.data as Float32Array)[0] : 10, roi);
    if (mesh.presence < 0.5) {
      this.last = null;
      return null;
    }
    this.last = mesh.points;
    return { points: mesh.points, faces: this.faces };
  }
}

let loading: Promise<FaceTracker> | null = null;

/**
 * Load ONNX Runtime Web and the two models (about 6.5 MB compressed the
 * first time, then from the browser cache). One copy per page.
 */
export function loadFaceTracker(): Promise<FaceTracker> {
  if (!loading) {
    loading = (async () => {
      const runtime = `${BASE}/ort/ort.wasm.min.mjs`;
      // Served as it is from /vendor: not bundled (the bundlers would otherwise try to resolve it).
      const ort = (await import(/* webpackIgnore: true */ runtime)) as Ort;
      ort.env.wasm.wasmPaths = `${BASE}/ort/`;
      // One thread: several need cross-origin isolation, which the site does not have.
      ort.env.wasm.numThreads = 1;
      const options: OrtWeb.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      const [detector, mesh] = await Promise.all([
        ort.InferenceSession.create(`${BASE}/face/face_detector.onnx`, options),
        ort.InferenceSession.create(`${BASE}/face/face_landmarks.onnx`, options),
      ]);
      return new FaceTracker(ort, detector, mesh);
    })();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** The video's current frame, at most TRACK_SIDE pixels on its longest side, as RGB (not mirrored). */
export function grabFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): Rgb8 | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const k = Math.min(1, TRACK_SIDE / Math.max(vw, vh));
  const width = Math.round(vw * k);
  const height = Math.round(vh * k);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
    data[o] = rgba[i];
    data[o + 1] = rgba[i + 1];
    data[o + 2] = rgba[i + 2];
  }
  return { width, height, data };
}
