import type { Anatomy } from './anatomy';
import type { FaceFrame } from './frame';
import { countMask, erode, gather, makePlane, maskedBlur, sortedQuantile, type Plane } from './raster';
import { IRIS_A, IRIS_B, IRIS_RING_A, IRIS_RING_B } from './topology';

/**
 * Skin optics. Light leaving skin is modelled in the optical-density domain
 * (Tsumura et al., JOSA A 1999; SIGGRAPH 2003): for diffuse reflection,
 *
 *   −ln(rgb_linear) = c_mel·m + c_hb·h + c_shade·(1, 1, 1) + constant
 *
 * where m and h are the camera-space density vectors of melanin and
 * hemoglobin and the (1,1,1) term carries shading (light falloff,
 * curvature, small shadows). Solving that 3×3 system per pixel gives a
 * melanin map (brown pigment), a hemoglobin map (redness) and a shading map
 * (surface relief) that are independent of overall brightness and of the
 * light's colour (a colour cast is a constant offset, removed by comparing
 * the skin with itself). Specular reflection — shine — breaks the diffuse
 * model, so it is separated first with a dichromatic reflection model.
 */

/** Density direction of epidermal melanin in linear sRGB: absorption ∝ λ^−3.33 sampled at the R/G/B bands (600/540/460 nm). */
export const MELANIN_VECTOR: readonly [number, number, number] = normalise([1, 1.42, 2.41]);
/** Density direction of dermal hemoglobin: strong green (Q bands), moderate blue, weak red absorption. */
export const HEMOGLOBIN_VECTOR: readonly [number, number, number] = normalise([0.25, 0.82, 0.52]);

function normalise(v: [number, number, number]): [number, number, number] {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
}

const LINEAR = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return t;
})();

export interface Optics {
  /** Linear luminance (0–1). */
  Y: Plane;
  /** Melanin and hemoglobin density, ×100 (relative units; only differences are meaningful). */
  melanin: Plane;
  hemoglobin: Plane;
  /** Shading density ×100 (higher = darker); carries relief and lighting, not colour. */
  shade: Plane;
  /** Specular fraction of the reflected light (0–1). */
  specular: Plane;
  /** At least one channel at or near the sensor's maximum. */
  clipped: Uint8Array;
  /** Too dark for reliable colour (shadow, nostril, lash line). */
  dark: Uint8Array;
  /** Skin pixels whose colour follows the diffuse model (not clipped, dark or shiny). */
  diffuse: Uint8Array;
  /** White-balance gains estimated from the eye whites (1,1,1 when none could be read). */
  gains: [number, number, number];
  /** How far the light's colour was from neutral (0 = neutral). */
  cast: number;
  /** Eye-white pixels found. */
  scleraPixels: number;
  /** Shading direction measured on this face (unit vector). */
  shadeVector: [number, number, number];
  /** Slopes of the melanin and hemoglobin maps on the shading map that were removed (shading leak). */
  leak: number[];
}

/** Sclera (eye-white) pixels: inside the eye opening, outside the iris, bright and not clipped. */
function scleraMask(frame: FaceFrame, anatomy: Anatomy, lum: Float32Array, rgb: Uint8Array): Uint8Array {
  const { w } = frame;
  const mask = new Uint8Array(frame.w * frame.h);
  for (const [eye, centre, ring] of [
    [anatomy.eyeA, IRIS_A, IRIS_RING_A],
    [anatomy.eyeB, IRIS_B, IRIS_RING_B],
  ] as const) {
    const cx = frame.pts[centre * 2];
    const cy = frame.pts[centre * 2 + 1];
    const r = ring.reduce((s, i) => s + Math.hypot(frame.pts[i * 2] - cx, frame.pts[i * 2 + 1] - cy), 0) / ring.length;
    // Outside the iris, not clipped, not in the lash shadow.
    const cand: number[] = [];
    for (let i = 0; i < eye.length; i++) {
      if (!eye[i]) continue;
      const x = (i % w) + 0.5;
      const y = Math.floor(i / w) + 0.5;
      const o = i * 3;
      if (Math.hypot(x - cx, y - cy) < r * 1.12 || rgb[o] >= 250 || rgb[o + 1] >= 250 || rgb[o + 2] >= 250) continue;
      cand.push(i);
    }
    if (cand.length < 12) continue;
    const lums = cand.map((i) => lum[i]).sort((a, b) => a - b);
    const floor = lums[Math.floor(lums.length * 0.3)];
    // The eye white is the least saturated part of the eye; lid margins and the inner corner are pink.
    const sat = (i: number) => {
      const o = i * 3;
      const mx = Math.max(rgb[o], rgb[o + 1], rgb[o + 2]);
      return mx > 0 ? (mx - Math.min(rgb[o], rgb[o + 1], rgb[o + 2])) / mx : 1;
    };
    const bright = cand.filter((i) => lum[i] >= floor).sort((a, b) => sat(a) - sat(b));
    for (const i of bright.slice(0, Math.ceil(bright.length * 0.35))) mask[i] = 1;
  }
  return mask;
}

export function computeOptics(frame: FaceFrame, anatomy: Anatomy): Optics {
  const { w, h, rgb } = frame;
  const n = w * h;
  const R = new Float32Array(n);
  const G = new Float32Array(n);
  const B = new Float32Array(n);
  const Y = makePlane(w, h);
  const clipped = new Uint8Array(n);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    R[i] = LINEAR[rgb[o]];
    G[i] = LINEAR[rgb[o + 1]];
    B[i] = LINEAR[rgb[o + 2]];
    Y.d[i] = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i];
    if (rgb[o] >= 250 || rgb[o + 1] >= 250 || rgb[o + 2] >= 250) clipped[i] = 1;
    if (G[i] < 0.006 || B[i] < 0.002) dark[i] = 1;
  }

  // Light colour from the eye whites. Sclera is slightly warm, so only a
  // departure beyond its usual tint (r/g ≈ 1.04, b/g ≈ 0.93) counts as a cast.
  const sclera = scleraMask(frame, anatomy, Y.d, rgb);
  let gains: [number, number, number] = [1, 1, 1];
  let cast = 0;
  const sR = gather(R, sclera);
  const sG = gather(G, sclera);
  const sB = gather(B, sclera);
  const sc = sG.length;
  if (sc >= 30) {
    const rg = sR.map((v, k) => v / Math.max(1e-4, sG[k]));
    const bg = sB.map((v, k) => v / Math.max(1e-4, sG[k]));
    const rgMed = sortedQuantile(rg.sort(), 0.5) / 1.04;
    const bgMed = sortedQuantile(bg.sort(), 0.5) / 0.93;
    cast = Math.hypot(Math.log(rgMed), Math.log(bgMed));
    const clampG = (v: number) => Math.min(1.4, Math.max(0.7, v));
    gains = [clampG(1 / rgMed), 1, clampG(1 / bgMed)];
  }

  // Surface reflection (dichromatic model on white-balanced linear RGB).
  // Light reflected by the skin's surface adds the same amount s to every
  // channel, which lowers the observed saturation (max − min)/max below the
  // skin's own. Even a faint, broad sheen of a few percent — too weak to see
  // as shine — lowers the blue density most and would read as "less
  // melanin", making the non-shiny skin next to it look pigmented. So the
  // skin's own saturation is estimated from its least-shiny pixels nearby
  // (upper part of the local distribution, 3 mm), s = max − (max − min)/sat,
  // and every density below is computed from the diffuse part only.
  const skin = anatomy.skin;
  const px = frame.pxPerMm;
  const sat = makePlane(w, h);
  const lumWB = makePlane(w, h);
  const r1 = new Float32Array(n);
  const g1 = new Float32Array(n);
  const b1 = new Float32Array(n);
  const mx = new Float32Array(n);
  const mn = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    r1[i] = R[i] * gains[0];
    g1[i] = G[i] * gains[1];
    b1[i] = B[i] * gains[2];
    mx[i] = Math.max(r1[i], g1[i], b1[i]);
    mn[i] = Math.min(r1[i], g1[i], b1[i]);
    sat.d[i] = mx[i] > 1e-4 ? (mx[i] - mn[i]) / mx[i] : 0;
    lumWB.d[i] = (r1[i] + g1[i] + b1[i]) / 3;
  }
  const skinW = Float32Array.from(skin, (v, i) => (v && !dark[i] && !clipped[i] ? 1 : 0));
  const localLum = maskedBlur(lumWB, skinW, 4 * px, 0);
  // "Calm" pixels: not brighter than their surroundings (least likely to carry sheen).
  const calm = Float32Array.from(skinW, (v, i) => (v && lumWB.d[i] <= localLum.d[i] ? 1 : 0));
  const satMean = maskedBlur(sat, calm, 3 * px, 0).d;
  const satSq = maskedBlur({ w, h, d: sat.d.map((v) => v * v) }, calm, 3 * px, 0).d;
  const diffuseLum = maskedBlur(lumWB, calm, 4 * px, 0);
  const specular = makePlane(w, h);
  const surface = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!skin[i]) continue;
    if (clipped[i]) {
      specular.d[i] = 0.6;
      continue;
    }
    const sd = Math.sqrt(Math.max(0, satSq[i] - satMean[i] * satMean[i]));
    const satDiffuse = Math.min(0.97, Math.max(sat.d[i], satMean[i] + sd));
    const s = satDiffuse > 1e-3 ? Math.min(0.97 * mn[i], Math.max(0, mx[i] - (mx[i] - mn[i]) / satDiffuse)) : 0;
    surface[i] = s;
    const fraction = lumWB.d[i] > 0 ? s / lumWB.d[i] : 0;
    const brighter = diffuseLum.d[i] > 0 ? lumWB.d[i] / diffuseLum.d[i] : 1;
    // Shine (what a person sees as a highlight): brighter than the nearby skin and visibly whiter.
    specular.d[i] = brighter > 1.12 && fraction > 0.05 ? Math.min(1, fraction) : 0;
  }

  // Optical densities of the diffuse part. Pixels where reflection is most
  // of the light keep too little skin colour to measure.
  const dR = makePlane(w, h);
  const dG = makePlane(w, h);
  const dB = makePlane(w, h);
  const diffuse = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = surface[i];
    dR.d[i] = -Math.log(Math.max(r1[i] - s, 0.002));
    dG.d[i] = -Math.log(Math.max(g1[i] - s, 0.002));
    dB.d[i] = -Math.log(Math.max(b1[i] - s, 0.002));
    const fraction = lumWB.d[i] > 0 ? s / lumWB.d[i] : 0;
    if (skin[i] && !clipped[i] && !dark[i] && fraction < 0.3 && specular.d[i] < 0.15) diffuse[i] = 1;
  }

  // Effective shading direction. In theory shading moves every channel's
  // density equally — (1,1,1) — but camera tone curves and light bouncing
  // inside skin folds tint shadows. Melanin's density vector lies only ~20°
  // from (1,1,1), so that tint would read as pigment. The direction is
  // measured on this face: at a 2 mm scale, how each channel's density
  // follows the mean density across the diffuse skin (dominated by the
  // face's shading), kept within 12° of (1,1,1).
  const shadeVector = estimateShadeVector(dR, dG, dB, diffuse, 2 * frame.pxPerMm);

  // Per-pixel unmixing of the diffuse, white-balanced densities.
  const U = unmixMatrix3(MELANIN_VECTOR, HEMOGLOBIN_VECTOR, shadeVector);
  const melanin = makePlane(w, h);
  const hemoglobin = makePlane(w, h);
  const shade = makePlane(w, h);
  for (let i = 0; i < n; i++) {
    const r = dR.d[i];
    const g = dG.d[i];
    const b = dB.d[i];
    melanin.d[i] = 100 * (U[0] * r + U[1] * g + U[2] * b);
    hemoglobin.d[i] = 100 * (U[3] * r + U[4] * g + U[5] * b);
    shade.d[i] = 100 * (U[6] * r + U[7] * g + U[8] * b);
  }

  // What is left of shading in the colour maps. One direction cannot hold
  // shading at every scale (the evaluation found 0–6° of drift between fine
  // and coarse scales), so whatever part of the melanin and hemoglobin maps
  // still follows the shading map at the scale of folds and curvature
  // (1.5–25 mm) is measured on this face and removed. A pigment or red spot
  // does not change the shading map, so it is unaffected.
  const leak = shadingLeak(shade, [melanin, hemoglobin], diffuse, px);
  for (let i = 0; i < n; i++) {
    melanin.d[i] -= leak[0] * shade.d[i];
    hemoglobin.d[i] -= leak[1] * shade.d[i];
  }

  return { Y, melanin, hemoglobin, shade, specular, clipped, dark, diffuse, gains, cast, scleraPixels: sc, shadeVector, leak };
}

/** Least-squares slope of each map on the shading map, band-passed to 1.5–25 mm, over diffuse skin. */
function shadingLeak(shade: Plane, maps: Plane[], diffuse: Uint8Array, px: number): number[] {
  const { w, h } = shade;
  const inner = erode(diffuse, w, h, Math.round(px));
  const weight = Float32Array.from(inner);
  if (countMask(inner) < 2000) return maps.map(() => 0);
  const band = (p: Plane) => {
    const a = maskedBlur(p, weight, 1.5 * px).d;
    const b = maskedBlur(p, weight, 25 * px).d;
    return a.map((v, i) => v - b[i]);
  };
  const s = band(shade);
  let ss = 0;
  for (let i = 0; i < s.length; i++) if (inner[i]) ss += s[i] * s[i];
  return maps.map((m) => {
    const b = band(m);
    let sm = 0;
    for (let i = 0; i < s.length; i++) if (inner[i]) sm += s[i] * b[i];
    // Bounded: a slope this large would mean the model, not shading, is wrong.
    return ss > 0 ? Math.max(-0.5, Math.min(0.5, sm / ss)) : 0;
  });
}

const GREY: [number, number, number] = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
const MAX_SHADE_ANGLE = (12 * Math.PI) / 180;

function estimateShadeVector(dR: Plane, dG: Plane, dB: Plane, mask: Uint8Array, sigma: number): [number, number, number] {
  const weight = Float32Array.from(mask);
  const r = maskedBlur(dR, weight, sigma).d;
  const g = maskedBlur(dG, weight, sigma).d;
  const b = maskedBlur(dB, weight, sigma).d;
  let n = 0;
  let mr = 0;
  let mg = 0;
  let mb = 0;
  for (let i = 0; i < mask.length; i += 3) {
    if (!mask[i]) continue;
    mr += r[i];
    mg += g[i];
    mb += b[i];
    n++;
  }
  if (n < 500) return GREY;
  mr /= n;
  mg /= n;
  mb /= n;
  let vl = 0;
  let cr = 0;
  let cg = 0;
  let cb = 0;
  for (let i = 0; i < mask.length; i += 3) {
    if (!mask[i]) continue;
    const l = (r[i] - mr + g[i] - mg + b[i] - mb) / 3;
    vl += l * l;
    cr += (r[i] - mr) * l;
    cg += (g[i] - mg) * l;
    cb += (b[i] - mb) * l;
  }
  if (vl <= 1e-9) return GREY;
  let v: [number, number, number] = normalise([cr / vl, cg / vl, cb / vl]);
  const cos = v[0] * GREY[0] + v[1] * GREY[1] + v[2] * GREY[2];
  const angle = Math.acos(Math.min(1, cos));
  if (!Number.isFinite(angle)) return GREY;
  if (angle > MAX_SHADE_ANGLE) {
    // Rotate back towards grey until the angle is at the limit.
    const t = Math.sin(MAX_SHADE_ANGLE) / Math.sin(angle);
    const u = Math.sin(angle - MAX_SHADE_ANGLE) / Math.sin(angle);
    v = normalise([GREY[0] * u + v[0] * t, GREY[1] * u + v[1] * t, GREY[2] * u + v[2] * t]);
  }
  return v;
}

/** Inverse of the 3×3 matrix with columns m, h, s. */
function unmixMatrix3(m: readonly number[], h: readonly number[], s: readonly number[]): number[] {
  const [a, b, c, d, e, f, g, hh, i] = [m[0], h[0], s[0], m[1], h[1], s[1], m[2], h[2], s[2]];
  const det = a * (e * i - f * hh) - b * (d * i - f * g) + c * (d * hh - e * g);
  return [
    (e * i - f * hh) / det,
    (c * hh - b * i) / det,
    (b * f - c * e) / det,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    (d * hh - e * g) / det,
    (b * g - a * hh) / det,
    (a * e - b * d) / det,
  ];
}
