/**
 * The hair engine's image maths were rewritten for speed (2026-12-13). These
 * tests hold each fast version to the plain, obviously-correct one it
 * replaced, on random images and on the awkward sizes (window wider than the
 * image, one-pixel lines), and require the same numbers exactly: a speed-up
 * must not change any result the engine reports.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blur, dilate, grayOpen, median, percentile, type Gray } from '../lib/hair-ai/raster';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomGray(w: number, h: number, seed: number): Gray {
  const r = rng(seed);
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(r() * 2550) / 10;
  return { data, width: w, height: h };
}

// --- The plain versions (as they were before the rewrite) -----------------

function kernelRef(sigma: number): Float32Array {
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

function blurRef(src: Gray, sigma: number): Float32Array {
  const { width: w, height: h } = src;
  const k = kernelRef(sigma);
  const r = (k.length - 1) >> 1;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        acc += src.data[y * w + xx] * k[i + r];
      }
      tmp[y * w + x] = acc;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        acc += tmp[yy * w + x] * k[i + r];
      }
      out[y * w + x] = acc;
    }
  return out;
}

function rankRef(src: Float32Array, w: number, h: number, r: number, takeMax: boolean): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
        const s = src[y * w + xx];
        if (takeMax ? s > v : s < v) v = s;
      }
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
        const s = tmp[yy * w + x];
        if (takeMax ? s > v : s < v) v = s;
      }
      out[y * w + x] = v;
    }
  return out;
}

function dilateRef(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -r; dy <= r && !on; dy++)
        for (let dx = -r; dx <= r && !on; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && xx < w && yy >= 0 && yy < h && mask[yy * w + xx]) on = 1;
        }
      out[y * w + x] = on;
    }
  return out;
}

const SIZES: [number, number][] = [
  [37, 23],
  [64, 48],
  [5, 41],
  [1, 9],
  [9, 1],
  [3, 3],
];

test('blur gives exactly the plain blur, incl. kernels wider than the image', () => {
  let seed = 1;
  for (const [w, h] of SIZES)
    for (const sigma of [0.7, 1, 2, 3.4, 6.5]) {
      const g = randomGray(w, h, seed++);
      assert.deepEqual(blur(g, sigma).data, blurRef(g, sigma), `${w}x${h} sigma ${sigma}`);
    }
});

test('grey opening gives exactly the plain min-then-max filter', () => {
  let seed = 100;
  for (const [w, h] of SIZES)
    for (const r of [1, 2, 3, 5, 12]) {
      const g = randomGray(w, h, seed++);
      const expected = rankRef(rankRef(g.data, w, h, r, false), w, h, r, true);
      assert.deepEqual(grayOpen(g, r).data, expected, `${w}x${h} r ${r}`);
    }
});

test('dilate gives exactly the plain neighbourhood test', () => {
  let seed = 200;
  for (const [w, h] of SIZES)
    for (const r of [0, 1, 2, 4, 9])
      for (const density of [0.01, 0.1, 0.5]) {
        const rand = rng(seed++);
        const mask = new Uint8Array(w * h);
        for (let i = 0; i < mask.length; i++) mask[i] = rand() < density ? 1 : 0;
        assert.deepEqual(dilate(mask, w, h, r), dilateRef(mask, w, h, r), `${w}x${h} r ${r} density ${density}`);
      }
});

test('percentile and median match a full sort, with ties and odd/even counts', () => {
  for (let trial = 0; trial < 200; trial++) {
    const rand = rng(300 + trial);
    const n = 1 + Math.floor(rand() * 300);
    const levels = trial % 3 === 0 ? 5 : 100000; // many ties on every third trial
    const values = Array.from({ length: n }, () => Math.floor(rand() * levels) / 7);
    const f32 = Float32Array.from(values).sort();
    for (const p of [0, 1, 10, 25, 50, 60, 90, 99.5, 100]) {
      const idx = Math.min(n - 1, Math.max(0, Math.round((p / 100) * (n - 1))));
      assert.equal(percentile(values, p), f32[idx], `n ${n} p ${p}`);
    }
    const s = [...values].sort((a, b) => a - b);
    const m = n >> 1;
    assert.equal(median(values), n % 2 ? s[m] : (s[m - 1] + s[m]) / 2, `median n ${n}`);
  }
  assert.equal(percentile([], 50), 0);
  assert.equal(median([]), 0);
});

test('median and percentile leave the caller\'s array as it was', () => {
  const values = [5, 3, 9, 1, 7, 3, 8, 2, 6, 4, 0, 11, 10, 12, 13, 15, 14, 16, 19, 18, 17, 20, 25, 21, 22, 23, 24, 30, 29, 28, 27, 26, 31, 33, 32, 35, 34, 36, 40, 39, 38, 37, 41, 45, 44, 43, 42, 46, 50, 49, 48, 47, 51, 55, 54, 53, 52, 56, 60, 59, 58, 57, 61, 64, 63, 62];
  const copy = values.slice();
  median(values);
  percentile(values, 90);
  assert.deepEqual(values, copy);
});

test('fallback sharpness equals the old full-sort mean of the top 0.5% gradients', async () => {
  const { topGradientMean } = await import('../lib/hair-ai/quality');
  for (let trial = 0; trial < 30; trial++) {
    const w = 20 + trial * 7;
    const h = 15 + trial * 5;
    const g = randomGray(w, h, 500 + trial);
    if (trial % 4 === 0) for (let i = 0; i < g.data.length; i++) g.data[i] = Math.round(g.data[i] / 60) * 60; // many equal gradients
    const rand = rng(900 + trial);
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = rand() < 0.8 ? 1 : 0;
    const grads: number[] = [];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const gx = g.data[i + 1] - g.data[i - 1];
        const gy = g.data[i + w] - g.data[i - w];
        grads.push(Math.sqrt(gx * gx + gy * gy) / 2);
      }
    grads.sort((a, b) => b - a);
    const top = grads.slice(0, Math.max(1, Math.floor(grads.length * 0.005)));
    assert.equal(topGradientMean(g.data, mask, w, h), top.reduce((a, b) => a + b, 0) / top.length, `trial ${trial}`);
  }
  assert.ok(Number.isNaN(topGradientMean(new Float32Array(9), new Uint8Array(9), 3, 3)));
});

test('hypot2 gives exactly Math.hypot', async () => {
  const { hypot2 } = await import('../lib/hair-ai/raster');
  const rand = rng(4242);
  for (let i = 0; i < 200000; i++) {
    const scale = 10 ** (rand() * 12 - 6);
    const a = Math.fround((rand() - 0.5) * scale);
    const b = rand() < 0.05 ? 0 : Math.fround((rand() - 0.5) * scale * (rand() < 0.5 ? 1 : 1e-3));
    assert.equal(hypot2(a, b), Math.hypot(a, b), `${a}, ${b}`);
  }
  for (const [a, b] of [[3, 4], [0, 0], [-0, 5], [5, -0], [1e-300, 1e-300], [1e300, 1e300], [Infinity, 1], [NaN, 1], [-7.5, 2.25]])
    assert.ok(Object.is(hypot2(a, b), Math.hypot(a, b)), `${a}, ${b}`);
});
