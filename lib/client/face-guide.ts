import type { Rgb8 } from '../vision-v5/decode';
import { geometryFromMesh, measureExpression, measurePose, type Expression, type Pose } from '../vision-v5/geometry';
import { ALA_A, ALA_B, CHEEK_EDGE_A, CHEEK_EDGE_B, FACE_OVAL, IRIS_A, IRIS_B, NOSE_TIP } from '../vision-v5/topology';

/**
 * The live face scan's guide (components/FaceScan.tsx): what the camera sees
 * right now, and the one tip that would most improve it, for each of the
 * three photos — the face straight on, then turned left, then right.
 *
 * Pose and expression use the server's own formulas (lib/vision-v5/
 * geometry.ts), so "turned enough" means the same here as in the analysis
 * (lib/vision-v5/multiview.ts accepts 18–55°; the guide asks for 22–45°).
 * The light checks are a little stricter than the server's quality gate,
 * so a photo the guide takes is not then turned down for its light.
 *
 * Pure functions on numbers: the browser-only parts are in face-tracker.ts.
 */

export type ScanPhase = 'front' | 'left' | 'right';

export type GuideTip =
  | 'no_face'
  | 'one_face'
  | 'closer'
  | 'back'
  | 'centre'
  | 'dark'
  | 'bright'
  | 'uneven'
  | 'straight'
  | 'level'
  | 'upright'
  | 'relax'
  | 'turn_left'
  | 'turn_right'
  | 'turn_less'
  | 'hold'
  | 'ok';

/** Turn asked for in a side photo (degrees of yaw). */
export const TURN_MIN = 22;
export const TURN_MAX = 45;
/** Front photo: facing the camera within this (degrees). */
const FRONT_YAW = 10;
const FRONT_PITCH = 15;
const SIDE_PITCH = 20;
const MAX_ROLL = 12;
/** Smile above this in the front photo: "relax your face". Side photos keep within SMILE_DRIFT of the front's. */
const FRONT_SMILE = 0.55;
const SMILE_DRIFT = 0.3;
/** Face height (forehead to chin) as a share of the oval's height. */
const SIZE_MIN = 0.72;
const SIZE_MAX = 1.02;
/** Mean face brightness (sRGB 0–255) and clipped share; the server rejects below 28 / above 12 %. */
const DARK = 60;
const CLIPPED = 0.08;
/** Brighter cheek / darker cheek (sRGB); the server's limit is about 1.85. */
const UNEVEN = 1.6;
/** Landmark movement per reading (in eye distances) still counted as holding still. */
export const STILL = 0.025;

/** The guide oval, in screen pixels of the viewfinder. */
export interface Oval {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** The oval for a viewfinder of this size: upright, a little above centre, as large as fits. */
export function ovalFor(width: number, height: number): Oval {
  let ry = 0.31 * height;
  let rx = 0.74 * ry;
  if (rx > 0.42 * width) {
    rx = 0.42 * width;
    ry = rx / 0.74;
  }
  return { cx: width / 2, cy: 0.46 * height, rx, ry };
}

/**
 * Camera-frame pixels → viewfinder pixels: the video fills the viewfinder
 * (object-fit: cover) and the front camera's preview is mirrored.
 */
export interface ViewTransform {
  scale: number;
  ox: number;
  oy: number;
  width: number;
  mirrored: boolean;
}

export function coverTransform(frameW: number, frameH: number, viewW: number, viewH: number, mirrored: boolean): ViewTransform {
  const scale = Math.max(viewW / frameW, viewH / frameH);
  return { scale, ox: (viewW - frameW * scale) / 2, oy: (viewH - frameH * scale) / 2, width: viewW, mirrored };
}

export function toView(t: ViewTransform, x: number, y: number): [number, number] {
  const vx = t.ox + x * t.scale;
  return [t.mirrored ? t.width - vx : vx, t.oy + y * t.scale];
}

/** What the camera sees in one reading. */
export interface FaceReading {
  /** Faces the detector found (0 when it last ran and found none). */
  faces: number;
  /** 478 landmarks, x, y, z in camera-frame pixels. */
  points: Float32Array;
  pose: Pose;
  expression: Expression;
  /** Iris distance in camera-frame pixels. */
  iod: number;
  /** Median face brightness, sRGB 0–255. */
  brightness: number;
  /** Share of face pixels at the top of the range. */
  clipped: number;
  /** Brighter cheek / darker cheek, ≥ 1. */
  evenness: number;
}

/** Pose, expression and light of the face in this frame. */
export function readFace(frame: Rgb8, points: Float32Array, faces: number): FaceReading {
  const g = geometryFromMesh(points);
  const box = faceBox(points);
  const { median, clipped } = brightnessIn(frame, box);
  const iod = Math.hypot(points[IRIS_B * 3] - points[IRIS_A * 3], points[IRIS_B * 3 + 1] - points[IRIS_A * 3 + 1]);
  const cheek = (edge: number, ala: number) => {
    const x = (points[edge * 3] + points[ala * 3]) / 2;
    const y = (points[edge * 3 + 1] + points[ala * 3 + 1]) / 2;
    const r = 0.18 * iod;
    return brightnessIn(frame, { x0: x - r, y0: y - r, x1: x + r, y1: y + r }).median;
  };
  const a = cheek(CHEEK_EDGE_A, ALA_A);
  const b = cheek(CHEEK_EDGE_B, ALA_B);
  const evenness = a > 0 && b > 0 ? Math.max(a, b) / Math.min(a, b) : 1;
  return { faces, points, pose: measurePose(g), expression: measureExpression(g), iod, brightness: median, clipped, evenness };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Bounding box of the face outline (forehead to chin, cheek to cheek), in the points' pixels. */
export function faceBox(points: Float32Array): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of FACE_OVAL) {
    x0 = Math.min(x0, points[i * 3]);
    x1 = Math.max(x1, points[i * 3]);
    y0 = Math.min(y0, points[i * 3 + 1]);
    y1 = Math.max(y1, points[i * 3 + 1]);
  }
  return { x0, y0, x1, y1 };
}

function brightnessIn(frame: Rgb8, box: Box): { median: number; clipped: number } {
  const hist = new Uint32Array(256);
  const x0 = Math.max(0, Math.floor(box.x0));
  const x1 = Math.min(frame.width - 1, Math.ceil(box.x1));
  const y0 = Math.max(0, Math.floor(box.y0));
  const y1 = Math.min(frame.height - 1, Math.ceil(box.y1));
  const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 60));
  let n = 0;
  let clipped = 0;
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const o = (y * frame.width + x) * 3;
      const l = Math.round(0.2126 * frame.data[o] + 0.7152 * frame.data[o + 1] + 0.0722 * frame.data[o + 2]);
      hist[l]++;
      n++;
      if (frame.data[o] >= 250 || frame.data[o + 1] >= 250 || frame.data[o + 2] >= 250) clipped++;
    }
  }
  if (!n) return { median: 0, clipped: 0 };
  let acc = 0;
  let median = 0;
  for (; median < 256; median++) {
    acc += hist[median];
    if (acc >= n / 2) break;
  }
  return { median, clipped: clipped / n };
}

/** Landmark movement between two readings, in eye distances (nose tip and both irises). */
export function motion(a: Float32Array, b: Float32Array, iod: number): number {
  let s = 0;
  for (const i of [NOSE_TIP, IRIS_A, IRIS_B]) s += Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1]);
  return s / 3 / Math.max(1, iod);
}

/**
 * The most useful tip for this photo, or 'ok' when it can be taken (the
 * caller then waits for the face to hold still for a moment).
 *
 * @param frontSmile the front photo's smile, for the side photos (the photos
 *   are matched up through the face's shape, which a change of expression alters).
 */
export function judge(phase: ScanPhase, r: FaceReading | null, view: ViewTransform, oval: Oval, frontSmile = 0): GuideTip {
  if (!r) return 'no_face';
  if (r.faces > 1) return 'one_face';

  const box = faceBox(r.points);
  const [ax, ay] = toView(view, box.x0, box.y0);
  const [bx, by] = toView(view, box.x1, box.y1);
  const height = Math.abs(by - ay) / (2 * oval.ry);
  if (height < SIZE_MIN) return 'closer';
  if (height > SIZE_MAX) return 'back';
  const dx = ((ax + bx) / 2 - oval.cx) / oval.rx;
  const dy = ((ay + by) / 2 - oval.cy) / oval.ry;
  if (Math.abs(dy) > 0.18 || Math.abs(dx) > (phase === 'front' ? 0.22 : 0.4)) return 'centre';

  if (r.brightness < DARK) return 'dark';
  if (r.clipped > CLIPPED) return 'bright';

  const { yaw, pitch, roll } = r.pose;
  if (phase === 'front') {
    if (Math.abs(yaw) > FRONT_YAW) return 'straight';
    if (Math.abs(pitch) > FRONT_PITCH) return 'level';
    if (Math.abs(roll) > MAX_ROLL) return 'upright';
    if (r.evenness > UNEVEN) return 'uneven';
    if (r.expression.smile > FRONT_SMILE) return 'relax';
  } else {
    // Turning to one's own left brings the right cheek (image-left on the camera's unmirrored frame) round: positive yaw.
    const turn = phase === 'left' ? yaw : -yaw;
    if (turn < TURN_MIN) return phase === 'left' ? 'turn_left' : 'turn_right';
    if (turn > TURN_MAX) return 'turn_less';
    if (Math.abs(pitch) > SIDE_PITCH) return 'level';
    if (Math.abs(roll) > MAX_ROLL) return 'upright';
    if (Math.abs(r.expression.smile - frontSmile) > SMILE_DRIFT) return 'relax';
  }
  return 'ok';
}

/**
 * The part of the camera frame to keep for a photo: a square about 2.2 face
 * heights wide around the face (room for the forehead, jaw and turned
 * cheek), inside the frame, at most `maxSide` pixels after scaling.
 */
export function cropFor(points: Float32Array, frameW: number, frameH: number, maxSide = 1600): { x: number; y: number; size: number; scale: number } {
  const box = faceBox(points);
  const side = Math.min(frameW, frameH, 2.2 * Math.max(box.x1 - box.x0, box.y1 - box.y0));
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const x = Math.round(Math.min(Math.max(0, cx - side / 2), frameW - side));
  const y = Math.round(Math.min(Math.max(0, cy - side / 2), frameH - side));
  const size = Math.round(side);
  return { x, y, size, scale: Math.min(1, maxSide / size) };
}
