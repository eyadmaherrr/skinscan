/**
 * Image maths for the hair engine. Plain typed arrays, row-major, no I/O.
 * Separate from lib/vision-v5/raster.ts on purpose: the two engines must stay
 * independently replaceable.
 */

export interface Gray {
  data: Float32Array;
  width: number;
  height: number;
}

export function gray(width: number, height: number): Gray {
  return { data: new Float32Array(width * height), width, height };
}

/** Rec. 601 luma, 0–255. */
export function luma(rgb: Uint8Array, width: number, height: number): Gray {
  const out = gray(width, height);
  for (let i = 0, p = 0; i < out.data.length; i++, p += 3) {
    out.data[i] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2];
  }
  return out;
}

function kernel(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

/**
 * Separable Gaussian blur with clamped edges.
 *
 * Speed (2026-12-13), with the same result bit for bit (tests/hair-raster.test.ts):
 * - horizontal pass: each row is copied once, as float64 and padded with its
 *   end values, so the loop has no edge tests and no float32 conversions;
 *   four pixels are summed side by side (each its own sum, same terms in the
 *   same order), which lets the processor overlap their additions;
 * - vertical pass: whole rows (contiguous memory) are added into a float64
 *   row of sums instead of walking down a column per pixel.
 */
export function blur(src: Gray, sigma: number): Gray {
  if (sigma <= 0) return { ...src, data: src.data.slice() };
  const { width: w, height: h } = src;
  const k = Float64Array.from(kernel(sigma));
  const taps = k.length;
  const r = (taps - 1) >> 1;
  const d = src.data;
  const tmp = new Float32Array(w * h);
  const out = gray(w, h);
  const line = new Float64Array(w + 2 * r);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = d[row];
    const last = d[row + w - 1];
    for (let i = 0; i < r; i++) {
      line[i] = first;
      line[r + w + i] = last;
    }
    for (let x = 0; x < w; x++) line[r + x] = d[row + x];
    let x = 0;
    for (; x + 3 < w; x += 4) {
      let a0 = 0;
      let a1 = 0;
      let a2 = 0;
      let a3 = 0;
      for (let j = 0; j < taps; j++) {
        const kj = k[j];
        const q = x + j;
        a0 += line[q] * kj;
        a1 += line[q + 1] * kj;
        a2 += line[q + 2] * kj;
        a3 += line[q + 3] * kj;
      }
      tmp[row + x] = a0;
      tmp[row + x + 1] = a1;
      tmp[row + x + 2] = a2;
      tmp[row + x + 3] = a3;
    }
    for (; x < w; x++) {
      let acc = 0;
      for (let j = 0; j < taps; j++) acc += line[x + j] * k[j];
      tmp[row + x] = acc;
    }
  }
  const acc = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    acc.fill(0);
    for (let i = -r; i <= r; i++) {
      const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
      const kv = k[i + r];
      const srow = yy * w;
      for (let x = 0; x < w; x++) acc[x] += tmp[srow + x] * kv;
    }
    const orow = y * w;
    for (let x = 0; x < w; x++) out.data[orow + x] = acc[x];
  }
  return out;
}

/** Mean over a (2r+1)² box, via an integral image. */
export function boxMean(src: Gray, r: number): Gray {
  const { width: w, height: h } = src;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += src.data[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const out = gray(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const s =
        integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      out.data[y * w + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/**
 * Hessian eigenvalues of a smoothed image (scale-normalised by sigma²).
 * Returns the larger (lambdaMax) and smaller (lambdaMin) eigenvalue per pixel.
 * A dark line on a lighter background has lambdaMax >> 0 and |lambdaMin| small.
 */
export function hessianEigen(smoothed: Gray, sigma: number): { lambdaMax: Float32Array; lambdaMin: Float32Array } {
  const { width: w, height: h, data: d } = smoothed;
  const lambdaMax = new Float32Array(w * h);
  const lambdaMin = new Float32Array(w * h);
  const norm = sigma * sigma;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const dxx = d[i - 1] - 2 * d[i] + d[i + 1];
      const dyy = d[i - w] - 2 * d[i] + d[i + w];
      const dxy = (d[i - w - 1] + d[i + w + 1] - d[i - w + 1] - d[i + w - 1]) / 4;
      const tr = dxx + dyy;
      const disc = Math.sqrt((dxx - dyy) * (dxx - dyy) + 4 * dxy * dxy);
      lambdaMax[i] = ((tr + disc) / 2) * norm;
      lambdaMin[i] = ((tr - disc) / 2) * norm;
    }
  }
  return { lambdaMax, lambdaMin };
}

/**
 * The k-th smallest value (0-based) of a, partially reordering a in place
 * (Hoare's quickselect, median-of-three pivot): O(n) on average instead of a
 * full sort, and exactly the value a sorted copy would have at k.
 */
export function selectKth(a: Float32Array | Float64Array, k: number): number {
  let lo = 0;
  let hi = a.length - 1;
  while (hi > lo) {
    const mid = (lo + hi) >> 1;
    // Median of three as the pivot value.
    let x = a[lo], y = a[mid], z = a[hi];
    if (x > y) [x, y] = [y, x];
    if (y > z) [y, z] = [z, y];
    if (x > y) [x, y] = [y, x];
    const pivot = y;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) {
        const t = a[i];
        a[i] = a[j];
        a[j] = t;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return a[k];
  }
  return a[k];
}

/** Smallest value of a[from..] (after selectKth(a, from - 1), the next order statistic). */
function minFrom(a: Float32Array | Float64Array, from: number): number {
  let m = a[from];
  for (let i = from + 1; i < a.length; i++) if (a[i] < m) m = a[i];
  return m;
}

export function percentile(values: ArrayLike<number>, p: number): number {
  const n = values.length;
  if (!n) return 0;
  const copy = Float32Array.from(values as ArrayLike<number>);
  const idx = Math.min(n - 1, Math.max(0, Math.round((p / 100) * (n - 1))));
  // A sorted Float32Array puts NaN last; so must this (the engine's values have none).
  return selectKth(copy, idx);
}

export function median(values: number[]): number {
  const n = values.length;
  if (!n) return 0;
  if (n < 64) {
    const s = [...values].sort((a, b) => a - b);
    const m = n >> 1;
    return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  const copy = Float64Array.from(values);
  const m = n >> 1;
  if (n % 2) return selectKth(copy, m);
  const below = selectKth(copy, m - 1);
  return (below + minFrom(copy, m)) / 2;
}

/** Otsu threshold of values in [lo, hi] over 256 bins. */
export function otsu(values: ArrayLike<number>, lo: number, hi: number): number {
  const bins = new Float64Array(256);
  const span = hi - lo || 1;
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!(v >= lo)) continue;
    const b = Math.min(255, Math.floor(((v - lo) / span) * 255));
    bins[b]++;
    total++;
  }
  if (!total) return hi;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * bins[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestT = 0;
  for (let t = 0; t < 256; t++) {
    wB += bins[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * bins[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return lo + ((bestT + 0.5) / 255) * span;
}

/** 8-connected components of a mask. Returns labels (0 = background) and component sizes (index = label). */
export function components(mask: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h);
  const sizes = [0];
  const stack: number[] = [];
  let next = 1;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]) continue;
    labels[start] = next;
    stack.push(start);
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || (!dx && !dy)) continue;
          const j = yy * w + xx;
          if (mask[j] && !labels[j]) {
            labels[j] = next;
            stack.push(j);
          }
        }
      }
    }
    sizes.push(size);
    next++;
  }
  return { labels, sizes };
}

/** Removes components smaller than minSize (in place). */
export function removeSmall(mask: Uint8Array, w: number, h: number, minSize: number): void {
  const { labels, sizes } = components(mask, w, h);
  for (let i = 0; i < mask.length; i++) if (mask[i] && sizes[labels[i]] < minSize) mask[i] = 0;
}

/** Zhang–Suen thinning; returns a one-pixel-wide skeleton. */
export function thin(mask: Uint8Array, w: number, h: number): Uint8Array {
  const img = mask.slice();
  const remove: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      remove.length = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!img[i]) continue;
          const p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
          const p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) a++;
          if (a !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          remove.push(i);
        }
      }
      if (remove.length) changed = true;
      for (const i of remove) img[i] = 0;
    }
  }
  return img;
}

/** Bilinear sample with clamped edges. */
export function sample(g: Gray, x: number, y: number): number {
  const { width: w, height: h, data } = g;
  const cx = Math.min(w - 1.001, Math.max(0, x));
  const cy = Math.min(h - 1.001, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const i = y0 * w + x0;
  return (
    data[i] * (1 - fx) * (1 - fy) + data[i + 1] * fx * (1 - fy) + data[i + w] * (1 - fx) * fy + data[i + w + 1] * fx * fy
  );
}

/**
 * Running min or max over windows of 2r+1 values along one line (van Herk /
 * Gil-Werman: a few comparisons per value whatever r is). The line is padded
 * with r copies of each end value, which is what the clamped edges did.
 * line[i] = src[off + i*stride] for n values; pad, g and hh are scratch of
 * length >= n + 2r.
 */
function runningRank(src: Float32Array, off: number, stride: number, n: number, r: number, takeMax: boolean, dst: Float32Array, pad: Float32Array, g: Float32Array, hh: Float32Array) {
  const win = 2 * r + 1;
  const m = n + 2 * r;
  const first = src[off];
  const last = src[off + (n - 1) * stride];
  for (let i = 0; i < r; i++) {
    pad[i] = first;
    pad[r + n + i] = last;
  }
  for (let i = 0; i < n; i++) pad[r + i] = src[off + i * stride];
  // Extrema from each block's start (g) and to each block's end (hh).
  for (let b = 0; b < m; b += win) {
    const end = Math.min(m, b + win);
    let v = pad[b];
    g[b] = v;
    for (let i = b + 1; i < end; i++) {
      const s = pad[i];
      if (takeMax ? s > v : s < v) v = s;
      g[i] = v;
    }
    v = pad[end - 1];
    hh[end - 1] = v;
    for (let i = end - 2; i >= b; i--) {
      const s = pad[i];
      if (takeMax ? s > v : s < v) v = s;
      hh[i] = v;
    }
  }
  // Window [i, i + 2r] of the padded line = output i: suffix of one block + prefix of the next.
  for (let i = 0; i < n; i++) {
    const u = hh[i];
    const t = g[i + 2 * r];
    dst[off + i * stride] = takeMax ? (u > t ? u : t) : u < t ? u : t;
  }
}

/** Separable min or max filter over a (2r+1)² square, clamped edges. */
function rankFilter(src: Gray, r: number, takeMax: boolean): Gray {
  const { width: w, height: h } = src;
  const tmp = new Float32Array(w * h);
  const out = gray(w, h);
  const n = Math.max(w, h) + 2 * r;
  const pad = new Float32Array(n);
  const g = new Float32Array(n);
  const hh = new Float32Array(n);
  for (let y = 0; y < h; y++) runningRank(src.data, y * w, 1, w, r, takeMax, tmp, pad, g, hh);
  for (let x = 0; x < w; x++) runningRank(tmp, x, w, h, r, takeMax, out.data, pad, g, hh);
  return out;
}

/**
 * Grey-level opening (min filter, then max filter): removes bright details
 * narrower than 2r+1 pixels and keeps dark ones and broad bright areas. Used
 * to take the light's reflection stripe off shiny hair shafts, so a shaft is
 * one dark band rather than two dark edges.
 */
export function grayOpen(src: Gray, r: number): Gray {
  return r < 1 ? src : rankFilter(rankFilter(src, r, false), r, true);
}

/** Local standard deviation (Gaussian window of the given sigma). */
export function localSd(src: Gray, sigma: number): Float32Array {
  const sq = gray(src.width, src.height);
  for (let i = 0; i < sq.data.length; i++) sq.data[i] = src.data[i] * src.data[i];
  const m = blur(src, sigma);
  const m2 = blur(sq, sigma);
  const out = new Float32Array(src.data.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(Math.max(0, m2.data[i] - m.data[i] * m.data[i]));
  return out;
}

/**
 * Dilates a mask by r pixels (square). A running count of set pixels in the
 * window, so each pixel costs the same whatever r is; same result as testing
 * every neighbour.
 */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let x = 0; x <= r && x < w; x++) if (mask[row + x]) count++;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = count > 0 ? 1 : 0;
      const add = x + r + 1;
      const drop = x - r;
      if (add < w && mask[row + add]) count++;
      if (drop >= 0 && mask[row + drop]) count--;
    }
  }
  const count = new Int32Array(w);
  for (let y = 0; y <= r && y < h; y++) for (let x = 0; x < w; x++) count[x] += tmp[y * w + x];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) out[row + x] = count[x] > 0 ? 1 : 0;
    const add = y + r + 1;
    const drop = y - r;
    if (add < h) for (let x = 0; x < w; x++) count[x] += tmp[add * w + x];
    if (drop >= 0) for (let x = 0; x < w; x++) count[x] -= tmp[drop * w + x];
  }
  return out;
}

/** sRGB (0–255) to CIELAB (D65). */
// sRGB 0–255 → linear, once per level: the same float64 values the formula
// gives, without a Math.pow per channel per pixel.
const SRGB_TO_LINEAR = (() => {
  const t = new Float64Array(256);
  for (let c = 0; c < 256; c++) {
    const v = c / 255;
    t[c] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  return t;
})();

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const R = SRGB_TO_LINEAR[r], G = SRGB_TO_LINEAR[g], B = SRGB_TO_LINEAR[b];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const fx = labF(X), fy = labF(Y), fz = labF(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * √(a² + b²), computed step for step as V8 computes Math.hypot for two finite
 * numbers (scaled by the larger, Kahan-compensated sum, then the root), so
 * the result is the same number (tests/hair-raster.test.ts checks it against
 * Math.hypot). Math.hypot itself is a slow, uninlined call; this is about
 * 2.5× faster in the engine's per-pixel loops.
 */
export function hypot2(a: number, b: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  const max = x > y ? x : y;
  if (max === 0) return 0;
  if (max === Infinity || x !== x || y !== y) return Math.hypot(a, b);
  let sum = 0;
  let comp = 0;
  let n = x / max;
  let summand = n * n - comp;
  let pre = sum + summand;
  comp = pre - sum - summand;
  sum = pre;
  n = y / max;
  summand = n * n - comp;
  pre = sum + summand;
  comp = pre - sum - summand;
  sum = pre;
  return Math.sqrt(sum) * max;
}

/**
 * Whether the distance √(dx² + dy²) is at most t, deciding exactly as
 * Math.hypot(dx, dy) <= t would. Math.hypot is slow; the squared distance
 * settles every case except those within a hair's breadth (1e-12) of t, and
 * those still go to Math.hypot.
 */
export function withinDist(dx: number, dy: number, t: number): boolean {
  const d2 = dx * dx + dy * dy;
  const t2 = t * t;
  if (d2 < t2 * (1 - 1e-12)) return true;
  if (d2 > t2 * (1 + 1e-12)) return false;
  return Math.hypot(dx, dy) <= t;
}

/** Whether √(dx² + dy²) is at least t, exactly as Math.hypot(dx, dy) >= t (see withinDist). */
export function beyondDist(dx: number, dy: number, t: number): boolean {
  const d2 = dx * dx + dy * dy;
  const t2 = t * t;
  if (d2 > t2 * (1 + 1e-12)) return true;
  if (d2 < t2 * (1 - 1e-12)) return false;
  return Math.hypot(dx, dy) >= t;
}
