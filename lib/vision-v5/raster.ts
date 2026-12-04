/**
 * Small raster toolkit for the v5 engine: float planes, affine maps,
 * Gaussian filtering (plain and masked), polygon rasterisation, morphology,
 * robust statistics and noise estimation. Everything is deterministic and
 * allocation-conscious; nothing here knows about faces.
 */

export interface Plane {
  readonly w: number;
  readonly h: number;
  readonly d: Float32Array;
}

export function makePlane(w: number, h: number, fill = 0): Plane {
  const d = new Float32Array(w * h);
  if (fill !== 0) d.fill(fill);
  return { w, h, d };
}

/** x' = a·x + b·y + tx,  y' = c·x + d·y + ty */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export function applyAffine(m: Affine, x: number, y: number): [number, number] {
  return [m.a * x + m.b * y + m.tx, m.c * x + m.d * y + m.ty];
}

export function invertAffine(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-12) throw new Error('singular affine');
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, tx: -(a * m.tx + b * m.ty), ty: -(c * m.tx + d * m.ty) };
}

/** first ∘ second: apply `second`, then `first`. */
export function composeAffine(first: Affine, second: Affine): Affine {
  return {
    a: first.a * second.a + first.b * second.c,
    b: first.a * second.b + first.b * second.d,
    c: first.c * second.a + first.d * second.c,
    d: first.c * second.b + first.d * second.d,
    tx: first.a * second.tx + first.b * second.ty + first.tx,
    ty: first.c * second.tx + first.d * second.ty + first.ty,
  };
}

/** Similarity transform: rotate by `angle`, scale by `scale`, then translate. */
export function similarity(scale: number, angle: number, tx: number, ty: number): Affine {
  const cs = Math.cos(angle) * scale;
  const sn = Math.sin(angle) * scale;
  return { a: cs, b: -sn, c: sn, d: cs, tx, ty };
}

export function affineScale(m: Affine): number {
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

/** Bilinear sample (pixel centres at integer + 0.5), edges clamped. */
export function sample(p: Plane, x: number, y: number): number {
  const fx = Math.min(Math.max(x - 0.5, 0), p.w - 1);
  const fy = Math.min(Math.max(y - 0.5, 0), p.h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, p.w - 1);
  const y1 = Math.min(y0 + 1, p.h - 1);
  const ax = fx - x0;
  const ay = fy - y0;
  const r0 = p.d[y0 * p.w + x0] * (1 - ax) + p.d[y0 * p.w + x1] * ax;
  const r1 = p.d[y1 * p.w + x0] * (1 - ax) + p.d[y1 * p.w + x1] * ax;
  return r0 * (1 - ay) + r1 * ay;
}

// ---------------------------------------------------------------- filtering

function gaussianKernel(sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(3 * sigma));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp((-i * i) / (2 * sigma * sigma));
    k[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

function convolveRows(src: Float32Array, dst: Float32Array, w: number, h: number, k: Float32Array): void {
  const r = (k.length - 1) >> 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        acc += src[row + xx] * k[i + r];
      }
      dst[row + x] = acc;
    }
  }
}

function convolveCols(src: Float32Array, dst: Float32Array, w: number, h: number, k: Float32Array): void {
  const r = (k.length - 1) >> 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        acc += src[yy * w + x] * k[i + r];
      }
      dst[y * w + x] = acc;
    }
  }
}

/** Running-sum box filter of radius r along rows (edge-normalised). */
function boxRows(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    let n = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) {
      acc += src[row + x];
      n++;
    }
    for (let x = 0; x < w; x++) {
      dst[row + x] = acc / n;
      const add = x + r + 1;
      const drop = x - r;
      if (add < w) {
        acc += src[row + add];
        n++;
      }
      if (drop >= 0) {
        acc -= src[row + drop];
        n--;
      }
    }
  }
}

function boxCols(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const acc = new Float64Array(w);
  let n = 0;
  for (let y = 0; y <= Math.min(r, h - 1); y++) {
    for (let x = 0; x < w; x++) acc[x] += src[y * w + x];
    n++;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) dst[y * w + x] = acc[x] / n;
    const add = y + r + 1;
    const drop = y - r;
    if (add < h) {
      for (let x = 0; x < w; x++) acc[x] += src[add * w + x];
      n++;
    }
    if (drop >= 0) {
      for (let x = 0; x < w; x++) acc[x] -= src[drop * w + x];
      n--;
    }
  }
}

/** Box widths whose three-pass cascade approximates a Gaussian of `sigma` (Kovesi). */
function boxRadii(sigma: number): number[] {
  const n = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => ((i < m ? wl : wu) - 1) / 2);
}

/** Gaussian blur of a raw array (exact kernel for small sigma, 3-box cascade above). */
export function blurArray(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma <= 0.05) return Float32Array.from(src);
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  if (sigma <= 3) {
    const k = gaussianKernel(sigma);
    convolveRows(src, tmp, w, h, k);
    convolveCols(tmp, out, w, h, k);
    return out;
  }
  let cur = Float32Array.from(src);
  for (const r of boxRadii(sigma)) {
    boxRows(cur, tmp, w, h, r);
    boxCols(tmp, out, w, h, r);
    cur = Float32Array.from(out);
  }
  return cur;
}

export function blur(p: Plane, sigma: number): Plane {
  return { w: p.w, h: p.h, d: blurArray(p.d, p.w, p.h, sigma) };
}

/**
 * Normalised convolution: Gaussian average of `p` over the pixels where
 * `weight` > 0 (weights may be fractional). Pixels with almost no weighted
 * support get `fallback`.
 */
export function maskedBlur(p: Plane, weight: Float32Array, sigma: number, fallback = 0): Plane {
  const num = new Float32Array(p.d.length);
  for (let i = 0; i < num.length; i++) num[i] = p.d[i] * weight[i];
  const bn = blurArray(num, p.w, p.h, sigma);
  const bw = blurArray(weight, p.w, p.h, sigma);
  const out = new Float32Array(p.d.length);
  for (let i = 0; i < out.length; i++) out[i] = bw[i] > 1e-3 ? bn[i] / bw[i] : fallback;
  return { w: p.w, h: p.h, d: out };
}

/** Binary mask morphology with a square structuring element of radius r. */
export function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return Uint8Array.from(mask);
  const f = Float32Array.from(mask);
  const tmp = new Float32Array(f.length);
  const out = new Float32Array(f.length);
  boxRows(f, tmp, w, h, r);
  boxCols(tmp, out, w, h, r);
  const res = new Uint8Array(mask.length);
  for (let i = 0; i < res.length; i++) res[i] = out[i] > 0.9999 ? 1 : 0;
  return res;
}

export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return Uint8Array.from(mask);
  const f = Float32Array.from(mask);
  const tmp = new Float32Array(f.length);
  const out = new Float32Array(f.length);
  boxRows(f, tmp, w, h, r);
  boxCols(tmp, out, w, h, r);
  const res = new Uint8Array(mask.length);
  for (let i = 0; i < res.length; i++) res[i] = out[i] > 1e-4 ? 1 : 0;
  return res;
}

// ---------------------------------------------------------------- polygons

/** Even–odd scanline fill of a polygon (pixel centres), clipped to the raster. */
export function fillPolygon(w: number, h: number, pts: readonly (readonly [number, number])[], into?: Uint8Array): Uint8Array {
  const mask = into ?? new Uint8Array(w * h);
  if (pts.length < 3) return mask;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(h - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) mask[y * w + x] = 1;
    }
  }
  return mask;
}

export function polygonArea(pts: readonly (readonly [number, number])[]): number {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(s) / 2;
}

export function countMask(mask: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < mask.length; i++) n += mask[i];
  return n;
}

export function andMask(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] & b[i];
  return out;
}

// ---------------------------------------------------------------- statistics

/** Values of `p` where `mask` is set. */
export function gather(p: Plane | Float32Array, mask: Uint8Array): Float32Array {
  const d = p instanceof Float32Array ? p : p.d;
  const out = new Float32Array(countMask(mask));
  let k = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) out[k++] = d[i];
  return out;
}

/** Quantile of an already sorted array (linear interpolation). */
export function sortedQuantile(sorted: Float32Array, q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = Math.min(Math.max(q, 0), 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function quantile(values: Float32Array, q: number): number {
  return sortedQuantile(Float32Array.from(values).sort(), q);
}

export function median(values: Float32Array): number {
  return quantile(values, 0.5);
}

export function mean(values: ArrayLike<number>): number {
  if (values.length === 0) return NaN;
  let s = 0;
  for (let i = 0; i < values.length; i++) s += values[i];
  return s / values.length;
}

/** Robust standard deviation from the median absolute deviation. */
export function robustSigma(values: Float32Array): number {
  if (values.length === 0) return NaN;
  const m = median(values);
  const dev = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) dev[i] = Math.abs(values[i] - m);
  return 1.4826 * median(dev);
}

/**
 * Immerkær's fast noise estimate (CVIU 1996): standard deviation of white
 * noise from the response to a Laplacian-difference kernel, averaged over
 * interior pixels of `mask`.
 */
export function noiseSigma(p: Plane, mask: Uint8Array): number {
  const { w, h, d } = p;
  let acc = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i] || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) continue;
      const v =
        d[i - w - 1] - 2 * d[i - w] + d[i - w + 1] - 2 * d[i - 1] + 4 * d[i] - 2 * d[i + 1] + d[i + w - 1] - 2 * d[i + w] + d[i + w + 1];
      acc += Math.abs(v);
      n++;
    }
  }
  return n > 0 ? (Math.sqrt(Math.PI / 2) * acc) / (6 * n) : NaN;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 0 below `lo`, 1 above `hi`, smooth in between. */
export function smoothstep(v: number, lo: number, hi: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}
