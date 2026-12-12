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

/** Separable Gaussian blur with clamped edges. */
export function blur(src: Gray, sigma: number): Gray {
  if (sigma <= 0) return { ...src, data: src.data.slice() };
  const { width: w, height: h } = src;
  const k = kernel(sigma);
  const r = (k.length - 1) >> 1;
  const tmp = new Float32Array(w * h);
  const out = gray(w, h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        acc += src.data[row + xx] * k[i + r];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        acc += tmp[yy * w + x] * k[i + r];
      }
      out.data[y * w + x] = acc;
    }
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

export function percentile(values: ArrayLike<number>, p: number): number {
  const n = values.length;
  if (!n) return 0;
  const copy = Float32Array.from(values as ArrayLike<number>);
  copy.sort();
  const idx = Math.min(n - 1, Math.max(0, Math.round((p / 100) * (n - 1))));
  return copy[idx];
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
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

/** Separable min (take = Math.min) or max filter over a (2r+1)² square, clamped edges. */
function rankFilter(src: Gray, r: number, takeMax: boolean): Gray {
  const { width: w, height: h } = src;
  const tmp = new Float32Array(w * h);
  const out = gray(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = src.data[y * w + x];
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
        const s = src.data[y * w + xx];
        if (takeMax ? s > v : s < v) v = s;
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
        const s = tmp[yy * w + x];
        if (takeMax ? s > v : s < v) v = s;
      }
      out.data[y * w + x] = v;
    }
  }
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

/** Dilates a mask by r pixels (square). */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dx = -r; dx <= r && !on; dx++) {
        const xx = x + dx;
        if (xx >= 0 && xx < w && mask[y * w + xx]) on = 1;
      }
      tmp[y * w + x] = on;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -r; dy <= r && !on; dy++) {
        const yy = y + dy;
        if (yy >= 0 && yy < h && tmp[yy * w + x]) on = 1;
      }
      out[y * w + x] = on;
    }
  }
  return out;
}

/** sRGB (0–255) to CIELAB (D65). */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
