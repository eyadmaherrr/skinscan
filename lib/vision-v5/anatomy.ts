import type { CoreRegionKey, RegionKey } from '../skin-analysis/types';
import type { Parsing } from './face-models';
import { pt, type FaceFrame } from './frame';
import { andMask, applyAffine, countMask, dilate, fillPolygon, invertAffine, makePlane, sample, type Plane } from './raster';
import {
  ALA_A,
  ALA_B,
  BROW_A,
  BROW_B,
  BROW_UPPER_A,
  BROW_UPPER_B,
  CHIN_BOTTOM,
  EYE_A,
  EYE_B,
  FACE_OVAL,
  FOREHEAD_TOP,
  IRIS_A,
  IRIS_B,
  LIPS_OUTER,
  LOWER_LID_A,
  LOWER_LID_B,
  LOWER_LIP_BOTTOM,
  MOUTH_CORNER_A,
  MOUTH_CORNER_B,
  NOSE_BRIDGE,
  NOSE_TIP,
  NOSTRILS,
} from './topology';

/**
 * Where v5 measures. Regions are built in the canonical frame from the
 * landmarks with margins in units of the eye distance (IOD), and follow the
 * clinic's region rules: the under-eye band runs 0.06–0.26 IOD below the
 * lower lid; the cheeks start below that band and stop at the mouth
 * corners, staying clear of the nasolabial fold; nothing is measured on the
 * eyes, brows, lips or nostrils. "A"/"L" is the left side of the image.
 */

export const V5_REGIONS = ['forehead', 'nose', 'cheekL', 'cheekR', 'chin', 'underEyeL', 'underEyeR', 'jawL', 'jawR'] as const satisfies readonly RegionKey[];
export type V5Region = (typeof V5_REGIONS)[number];
export const CORE_REGIONS = ['forehead', 'nose', 'cheekL', 'cheekR', 'chin', 'underEyeL', 'underEyeR'] as const satisfies readonly CoreRegionKey[];

export const UNDER_EYE_TOP = 0.06;
export const UNDER_EYE_BOTTOM = 0.26;
/** Gap between the under-eye band and the top of the cheek, in IOD. */
const CHEEK_GAP = 0.05;

export interface RegionGeometry {
  key: V5Region;
  polygon: [number, number][];
  /** Polygon pixels (before removing hidden skin). */
  shape: Uint8Array;
  shapeArea: number;
}

export interface Anatomy {
  regions: Record<V5Region, RegionGeometry>;
  /** Face silhouette (slightly inset). */
  oval: Uint8Array;
  /** Eyes, brows, lips and nostrils with margins. */
  features: Uint8Array;
  /** Pixels the parser confidently calls hair, accessory, background or clothes. */
  veto: Uint8Array;
  /** Per-pixel probabilities mapped from the parser. */
  hairProb: Plane;
  accessoryProb: Plane;
  /** Eye openings (for sclera colour and sharpness). */
  eyeA: Uint8Array;
  eyeB: Uint8Array;
  /** Skin that can be measured: oval − features − veto − outside the photo. */
  skin: Uint8Array;
}

type P = [number, number];

function pts(frame: FaceFrame, ids: readonly number[]): P[] {
  return ids.map((i) => pt(frame, i));
}

/** x where the closed polygon crosses the horizontal line y (sorted). */
function crossings(poly: P[], y: number): number[] {
  const xs: number[] = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
  }
  return xs.sort((a, b) => a - b);
}

/** Polygon made of row spans [x0(y), x1(y)] sampled from yTop to yBottom. */
function rowPolygon(yTop: number, yBottom: number, step: number, span: (y: number) => [number, number] | null): P[] {
  const left: P[] = [];
  const right: P[] = [];
  const n = Math.max(2, Math.ceil((yBottom - yTop) / step));
  for (let i = 0; i <= n; i++) {
    const y = yTop + ((yBottom - yTop) * i) / n;
    const s = span(y);
    if (!s || s[1] - s[0] < 1) continue;
    left.push([s[0], y]);
    right.push([s[1], y]);
  }
  return left.length < 2 ? [] : [...left, ...right.reverse()];
}

function offsetCurve(curve: P[], dy: number, trim: number): P[] {
  const n = curve.length;
  const start = Math.round(trim * (n - 1));
  const end = n - 1 - start;
  return curve.slice(start, end + 1).map(([x, y]) => [x, y + dy] as P);
}

export function buildAnatomy(frame: FaceFrame, parsing: Parsing | null): Anatomy {
  const { w, h, iod } = frame;
  const fill = (poly: P[]) => fillPolygon(w, h, poly);
  const P0 = (i: number) => pt(frame, i);
  const oval = pts(frame, FACE_OVAL);
  const ovalShape = fill(oval);

  // --- features to exclude
  const eyeA = fill(pts(frame, EYE_A));
  const eyeB = fill(pts(frame, EYE_B));
  let features = new Uint8Array(w * h);
  const orInto = (m: Uint8Array) => {
    for (let i = 0; i < m.length; i++) features[i] |= m[i];
  };
  orInto(dilate(eyeA, w, h, Math.round(0.07 * iod)));
  orInto(dilate(eyeB, w, h, Math.round(0.07 * iod)));
  orInto(dilate(fill(pts(frame, BROW_A)), w, h, Math.round(0.045 * iod)));
  orInto(dilate(fill(pts(frame, BROW_B)), w, h, Math.round(0.045 * iod)));
  orInto(dilate(fill(pts(frame, LIPS_OUTER)), w, h, Math.round(0.04 * iod)));
  orInto(dilate(fill(pts(frame, NOSTRILS)), w, h, Math.round(0.03 * iod)));
  features = Uint8Array.from(features);

  // --- parser veto, mapped into the canonical frame
  const hairProb = makePlane(w, h);
  const accessoryProb = makePlane(w, h);
  const veto = new Uint8Array(w * h);
  if (parsing) {
    const toParse = invertAffine(parsing.toPhoto);
    const n = parsing.size;
    const planeOf = (d: Float32Array): Plane => ({ w: n, h: n, d });
    const hair = planeOf(parsing.probs.hair);
    const acc = planeOf(parsing.probs.accessory);
    const bg = planeOf(parsing.probs.background);
    const cl = planeOf(parsing.probs.clothes);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [px, py] = applyAffine(frame.toPhoto, x + 0.5, y + 0.5);
        const [u, v] = applyAffine(toParse, px, py);
        if (u < 0 || v < 0 || u >= n || v >= n) continue;
        const i = y * w + x;
        const ph = sample(hair, u, v);
        const pa = sample(acc, u, v);
        hairProb.d[i] = ph;
        accessoryProb.d[i] = pa;
        if (ph + pa + sample(bg, u, v) + sample(cl, u, v) > 0.6) veto[i] = 1;
      }
    }
  }

  // Inset silhouette (the extreme edge of the face is foreshortened and often hair-lined).
  const ovalInset = (y: number, inset: number): [number, number] | null => {
    const xs = crossings(oval, y);
    if (xs.length < 2) return null;
    return [xs[0] + inset * iod, xs[xs.length - 1] - inset * iod];
  };
  const ovalCore = new Uint8Array(w * h);
  {
    const poly = rowPolygon(
      Math.min(...oval.map((p) => p[1])),
      Math.max(...oval.map((p) => p[1])),
      0.01 * iod,
      (y) => ovalInset(y, 0.025),
    );
    fillPolygon(w, h, poly, ovalCore);
  }

  const skin = new Uint8Array(w * h);
  for (let i = 0; i < skin.length; i++) skin[i] = ovalCore[i] && !features[i] && !veto[i] && frame.inside[i] ? 1 : 0;

  // --- regions
  const step = 0.015 * iod;
  const lidA = pts(frame, LOWER_LID_A);
  const lidB = pts(frame, LOWER_LID_B);
  const underEye = (lid: P[]): P[] => {
    const top = offsetCurve(lid, UNDER_EYE_TOP * iod, 0.08);
    const bottom = offsetCurve(lid, UNDER_EYE_BOTTOM * iod, 0.08);
    return [...top, ...bottom.reverse()];
  };
  const lowestLid = (lid: P[]) => Math.max(...lid.map((p) => p[1]));

  const [mouthA, mouthB] = [P0(MOUTH_CORNER_A), P0(MOUTH_CORNER_B)];
  const [alaA, alaB] = [P0(ALA_A), P0(ALA_B)];
  const midX = (P0(NOSE_BRIDGE)[0] + P0(NOSE_TIP)[0] + P0(CHIN_BOTTOM)[0]) / 3;

  // Inner cheek boundary: the ala → mouth-corner line, moved outward 0.08 IOD,
  // and never closer to the midline than 0.22 IOD (side of the nose).
  const cheek = (side: 'A' | 'B'): P[] => {
    const lid = side === 'A' ? lidA : lidB;
    const ala = side === 'A' ? alaA : alaB;
    const mouth = side === 'A' ? mouthA : mouthB;
    const sign = side === 'A' ? -1 : 1;
    const yTop = lowestLid(lid) + (UNDER_EYE_BOTTOM + CHEEK_GAP) * iod;
    const yBottom = mouth[1];
    return rowPolygon(yTop, yBottom, step, (y) => {
      const o = ovalInset(y, 0.1);
      if (!o) return null;
      const t = (y - ala[1]) / (mouth[1] - ala[1] || 1);
      const lineX = ala[0] + t * (mouth[0] - ala[0]) + sign * 0.08 * iod;
      const inner = sign < 0 ? Math.min(lineX, midX - 0.22 * iod) : Math.max(lineX, midX + 0.22 * iod);
      return sign < 0 ? [o[0], inner] : [inner, o[1]];
    });
  };

  const browTop = Math.min(...pts(frame, [...BROW_UPPER_A, ...BROW_UPPER_B]).map((p) => p[1]));
  const browSpan: [number, number] = [P0(BROW_UPPER_A[0])[0], P0(BROW_UPPER_B[0])[0]];
  const forehead = rowPolygon(P0(FOREHEAD_TOP)[1] + 0.05 * iod, browTop - 0.07 * iod, step, (y) => {
    const o = ovalInset(y, 0.1);
    if (!o) return null;
    return [Math.max(o[0], Math.min(browSpan[0], browSpan[1]) + 0.04 * iod), Math.min(o[1], Math.max(browSpan[0], browSpan[1]) - 0.04 * iod)];
  });

  const bridge = P0(NOSE_BRIDGE);
  const tip = P0(NOSE_TIP);
  const alaHalf = Math.abs(alaB[0] - alaA[0]) / 2;
  const eyeY = (P0(IRIS_A)[1] + P0(IRIS_B)[1]) / 2;
  const noseTop = Math.max(bridge[1], eyeY + 0.12 * iod);
  const nose = rowPolygon(noseTop, tip[1] + 0.02 * iod, step, (y) => {
    const t = Math.min(Math.max((y - noseTop) / (tip[1] - noseTop || 1), 0), 1);
    const cx = bridge[0] + t * (tip[0] - bridge[0]);
    const half = 0.085 * iod + t * (0.62 * alaHalf - 0.085 * iod);
    return [cx - half, cx + half];
  });

  const chinTop = P0(LOWER_LIP_BOTTOM)[1] + 0.1 * iod;
  const chinBottom = P0(CHIN_BOTTOM)[1] - 0.1 * iod;
  const chin = rowPolygon(chinTop, chinBottom, step, (y) => {
    const o = ovalInset(y, 0.1);
    if (!o) return null;
    return [Math.max(o[0], mouthA[0] + 0.02 * iod), Math.min(o[1], mouthB[0] - 0.02 * iod)];
  });

  const jaw = (side: 'A' | 'B'): P[] => {
    const mouth = side === 'A' ? mouthA : mouthB;
    return rowPolygon(mouth[1] + 0.04 * iod, chinBottom, step, (y) => {
      const o = ovalInset(y, 0.14);
      if (!o) return null;
      return side === 'A' ? [o[0], mouth[0] - 0.12 * iod] : [mouth[0] + 0.12 * iod, o[1]];
    });
  };

  const polys: Record<V5Region, P[]> = {
    forehead,
    nose,
    cheekL: cheek('A'),
    cheekR: cheek('B'),
    chin,
    underEyeL: underEye(lidA),
    underEyeR: underEye(lidB),
    jawL: jaw('A'),
    jawR: jaw('B'),
  };

  // Regions never overlap: earlier keys win.
  const taken = new Uint8Array(w * h);
  const regions = {} as Record<V5Region, RegionGeometry>;
  for (const key of V5_REGIONS) {
    const shape = andMask(fill(polys[key]), ovalShape);
    for (let i = 0; i < shape.length; i++) {
      if (taken[i]) shape[i] = 0;
      else if (shape[i]) taken[i] = 1;
    }
    regions[key] = { key, polygon: polys[key], shape, shapeArea: countMask(shape) };
  }

  return { regions, oval: ovalShape, features, veto, hairProb, accessoryProb, eyeA, eyeB, skin };
}
