import sharp from 'sharp';
import type { Rgb8 } from './decode';
import { MESH_POINTS } from './face-models';
import { applyAffine, composeAffine, invertAffine, type Affine } from './raster';
import { IRIS_A, IRIS_B } from './topology';

/**
 * The canonical face frame. Every measurement in v5 happens on a crop in
 * which the eyes are level, the iris centres are `iod` pixels apart and the
 * eye midpoint sits at a fixed place. Physical scale comes from the mean
 * adult interpupillary distance (63 mm). The scale is never enlarged beyond
 * the photo's own resolution, so `pxPerMm` reports the detail really there.
 */

export const MEAN_IPD_MM = 63;
/** Largest analysed eye distance (≈ 5.1 px/mm): fine skin detail without slow scans. */
export const MAX_IOD = 320;

/** Canonical extent in units of the eye distance. */
const LEFT = 1.4;
const RIGHT = 1.4;
const TOP = 1.3;
const BOTTOM = 2.3;
/** Left/right extent for a turned head (5.5 side views): the cheek turned to the camera reaches further out. */
const SIDE_EXTENT = 1.9;

export interface FrameOptions {
  /**
   * Side view (v5.5): widen the frame so the near cheek is not cut off, and
   * do not take the scale from the eye distance on the photo, which turning
   * the head shortens by about cos(yaw). Front views keep the v5.0 frame
   * exactly.
   */
  side?: boolean;
  /**
   * The eye distance (photo pixels) the face would show if it faced the
   * camera, worked out by the caller (multiview.ts: from a vertical face
   * distance, which a head turn hardly changes, against the front photo).
   * Without it a side view uses the landmark model's 3D eye distance, whose
   * depth part is unreliable (it read 13–25% short on turned faces).
   */
  sourceIod?: number;
}

export interface FaceFrame {
  w: number;
  h: number;
  /** Iris-centre distance in canonical pixels. */
  iod: number;
  /** Iris-centre distance in the decoded photo. */
  sourceIod: number;
  pxPerMm: number;
  /** Eye-line angle in the photo (radians; roll). */
  roll: number;
  /** Canonical pixel → decoded photo pixel. */
  toPhoto: Affine;
  /** Canonical RGB, 8-bit interleaved. */
  rgb: Uint8Array;
  /** 1 where the pixel came from inside the photo. */
  inside: Uint8Array;
  /** Landmarks in canonical pixels (x, y) and depth (canonical pixels). */
  pts: Float32Array;
  depth: Float32Array;
}

export function eyeCentres(points: Float32Array): { a: [number, number]; b: [number, number] } {
  return {
    a: [points[IRIS_A * 3], points[IRIS_A * 3 + 1]],
    b: [points[IRIS_B * 3], points[IRIS_B * 3 + 1]],
  };
}

export async function buildFrame(photo: Rgb8, points: Float32Array, options: FrameOptions = {}): Promise<FaceFrame> {
  const { a, b } = eyeCentres(points);
  const dz = options.side ? points[IRIS_B * 3 + 2] - points[IRIS_A * 3 + 2] : 0;
  const sourceIod = options.sourceIod ?? Math.hypot(b[0] - a[0], b[1] - a[1], dz);
  const roll = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const iod = Math.min(MAX_IOD, sourceIod);
  const k = iod / sourceIod;
  const left = options.side ? SIDE_EXTENT : LEFT;
  const right = options.side ? SIDE_EXTENT : RIGHT;
  const w = Math.round((left + right) * iod);
  const h = Math.round((TOP + BOTTOM) * iod);
  const ox = left * iod;
  const oy = TOP * iod;
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const cs = Math.cos(roll) / k;
  const sn = Math.sin(roll) / k;
  // photo = mid + R(roll)/k · (canonical − origin), canonical pixel centres at integer + 0.5
  const toPhoto: Affine = { a: cs, b: -sn, c: sn, d: cs, tx: mid[0] - cs * ox + sn * oy, ty: mid[1] - sn * ox - cs * oy };

  // Crop the photo area the frame covers; downscale it with sharp (antialiased) when needed.
  const corners = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ].map(([x, y]) => applyAffine(toPhoto, x, y));
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - 2);
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - 2);
  const x1 = Math.min(photo.width, Math.ceil(Math.max(...corners.map((c) => c[0]))) + 2);
  const y1 = Math.min(photo.height, Math.ceil(Math.max(...corners.map((c) => c[1]))) + 2);
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);
  let local: Rgb8;
  let photoToLocal: Affine;
  const pipeline = sharp(Buffer.from(photo.data.buffer, photo.data.byteOffset, photo.data.length), {
    raw: { width: photo.width, height: photo.height, channels: 3 },
  }).extract({ left: x0, top: y0, width: cw, height: ch });
  if (k < 0.97) {
    const rw = Math.max(1, Math.round(cw * k));
    const rh = Math.max(1, Math.round(ch * k));
    const { data } = await pipeline.resize(rw, rh, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    local = { width: rw, height: rh, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
    photoToLocal = { a: rw / cw, b: 0, c: 0, d: rh / ch, tx: (-x0 * rw) / cw, ty: (-y0 * rh) / ch };
  } else {
    const { data } = await pipeline.raw().toBuffer({ resolveWithObject: true });
    local = { width: cw, height: ch, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
    photoToLocal = { a: 1, b: 0, c: 0, d: 1, tx: -x0, ty: -y0 };
  }
  const toLocal = composeAffine(photoToLocal, toPhoto);

  const rgb = new Uint8Array(w * h * 3);
  const inside = new Uint8Array(w * h);
  const L = local.data;
  const LW = local.width;
  const LH = local.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [lx, ly] = applyAffine(toLocal, x + 0.5, y + 0.5);
      // Inside the real photo?
      const [px, py] = applyAffine(toPhoto, x + 0.5, y + 0.5);
      if (px < 0 || py < 0 || px >= photo.width || py >= photo.height) continue;
      const fx = Math.min(Math.max(lx - 0.5, 0), LW - 1);
      const fy = Math.min(Math.max(ly - 0.5, 0), LH - 1);
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const jx = Math.min(ix + 1, LW - 1);
      const jy = Math.min(iy + 1, LH - 1);
      const ax = fx - ix;
      const ay = fy - iy;
      const o = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v =
          (L[(iy * LW + ix) * 3 + c] * (1 - ax) + L[(iy * LW + jx) * 3 + c] * ax) * (1 - ay) +
          (L[(jy * LW + ix) * 3 + c] * (1 - ax) + L[(jy * LW + jx) * 3 + c] * ax) * ay;
        rgb[o + c] = Math.round(v);
      }
      inside[y * w + x] = 1;
    }
  }

  const fromPhoto = invertAffine(toPhoto);
  const pts = new Float32Array(MESH_POINTS * 2);
  const depth = new Float32Array(MESH_POINTS);
  for (let i = 0; i < MESH_POINTS; i++) {
    const [x, y] = applyAffine(fromPhoto, points[i * 3], points[i * 3 + 1]);
    pts[i * 2] = x;
    pts[i * 2 + 1] = y;
    depth[i] = points[i * 3 + 2] * k;
  }
  return { w, h, iod, sourceIod, pxPerMm: iod / MEAN_IPD_MM, roll, toPhoto, rgb, inside, pts, depth };
}

export function pt(frame: FaceFrame, i: number): [number, number] {
  return [frame.pts[i * 2], frame.pts[i * 2 + 1]];
}
