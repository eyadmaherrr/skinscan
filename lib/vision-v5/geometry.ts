import { clamp, smoothstep } from './raster';
import {
  CHEEK_EDGE_A,
  CHEEK_EDGE_B,
  EYE_INNER_A,
  EYE_INNER_B,
  EYE_OUTER_A,
  EYE_OUTER_B,
  INNER_LIP_BOTTOM,
  INNER_LIP_TOP,
  IRIS_A,
  IRIS_B,
  LID_BOTTOM_A,
  LID_BOTTOM_B,
  LID_TOP_A,
  LID_TOP_B,
  MOUTH_CORNER_A,
  MOUTH_CORNER_B,
  NOSE_TIP,
} from './topology';

/**
 * Head pose and expression from the 478 Face Mesh landmarks. Shared by the
 * server's quality gate (quality.ts, on the canonical face frame) and the
 * browser's live face guide (lib/client/face-tracker.ts, on raw landmarks),
 * so "facing forward", "turned enough" and "smiling" mean the same on both.
 */

/** Landmarks with the eyes level: x, y pairs, depth per point, iris distance and the eye-line angle in the source. */
export interface LandmarkGeometry {
  pts: Float32Array;
  depth: Float32Array;
  iod: number;
  /** Radians. */
  roll: number;
}

export interface Expression {
  /** 0 (neutral) … 1 (broad smile). */
  smile: number;
  /** Lip gap in IOD. */
  mouthOpen: number;
  /** Eye opening (lid gap / eye width), the smaller of the two eyes. */
  eyeOpen: number;
}

export interface Pose {
  /**
   * Degrees. Positive when the image-left side of the face (the person's
   * right cheek, region "…L") is turned towards the camera.
   */
  yaw: number;
  pitch: number;
  roll: number;
}

const point = (g: LandmarkGeometry, i: number): [number, number] => [g.pts[i * 2], g.pts[i * 2 + 1]];

/** Raw landmarks (x, y, z per point, any pixel scale) → eyes-level geometry. */
export function geometryFromMesh(points: Float32Array): LandmarkGeometry {
  const ax = points[IRIS_A * 3];
  const ay = points[IRIS_A * 3 + 1];
  const bx = points[IRIS_B * 3];
  const by = points[IRIS_B * 3 + 1];
  const roll = Math.atan2(by - ay, bx - ax);
  const iod = Math.hypot(bx - ax, by - ay);
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const cs = Math.cos(-roll);
  const sn = Math.sin(-roll);
  const n = points.length / 3;
  const pts = new Float32Array(n * 2);
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = points[i * 3] - mx;
    const y = points[i * 3 + 1] - my;
    pts[i * 2] = x * cs - y * sn;
    pts[i * 2 + 1] = x * sn + y * cs;
    depth[i] = points[i * 3 + 2];
  }
  return { pts, depth, iod, roll };
}

export function measureExpression(g: LandmarkGeometry): Expression {
  const P = (i: number) => point(g, i);
  const d = (a: number, b: number) => Math.hypot(P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]);
  const iod = g.iod;
  const mouthWidth = d(MOUTH_CORNER_A, MOUTH_CORNER_B) / iod;
  const lipMidY = (P(INNER_LIP_TOP)[1] + P(INNER_LIP_BOTTOM)[1]) / 2;
  const cornerLift = (lipMidY - (P(MOUTH_CORNER_A)[1] + P(MOUTH_CORNER_B)[1]) / 2) / iod;
  const smile = clamp(Math.max(smoothstep(mouthWidth, 0.84, 1.02), smoothstep(cornerLift, 0.0, 0.07)), 0, 1);
  const eye = (top: number, bottom: number, outer: number, inner: number) => d(top, bottom) / Math.max(1e-6, d(outer, inner));
  const eyeOpen = Math.min(eye(LID_TOP_A, LID_BOTTOM_A, EYE_OUTER_A, EYE_INNER_A), eye(LID_TOP_B, LID_BOTTOM_B, EYE_OUTER_B, EYE_INNER_B));
  return { smile, mouthOpen: d(INNER_LIP_TOP, INNER_LIP_BOTTOM) / iod, eyeOpen };
}

export function measurePose(g: LandmarkGeometry): Pose {
  const P = (i: number) => point(g, i);
  const z = (i: number) => g.depth[i];
  const a = P(CHEEK_EDGE_A);
  const b = P(CHEEK_EDGE_B);
  const yaw = (Math.atan2(z(CHEEK_EDGE_B) - z(CHEEK_EDGE_A), b[0] - a[0]) * 180) / Math.PI;
  // Pitch from where the nose tip sits between the eye line and the mouth, relative to a frontal face (≈0.52).
  const eyeY = (P(IRIS_A)[1] + P(IRIS_B)[1]) / 2;
  const mouthY = (P(MOUTH_CORNER_A)[1] + P(MOUTH_CORNER_B)[1]) / 2;
  const t = (P(NOSE_TIP)[1] - eyeY) / Math.max(1e-6, mouthY - eyeY);
  const pitch = ((t - 0.6) / 0.3) * 30;
  return { yaw, pitch, roll: (g.roll * 180) / Math.PI };
}
