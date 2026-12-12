import { blur, dilate, hessianEigen, rgbToLab, type Gray } from './raster';
import type { Hair, Fan } from './shafts';

/**
 * Follicular openings and follicular units.
 *
 * Openings: round spots found by scale-normalised blob detection (Hessian
 * determinant with both eigenvalues of the same sign and similar size, so
 * hair shafts — lines — are rejected). Dark round spots are "dark
 * openings" (an opening, black-dot-like or a cut hair seen end-on); lighter
 * yellowish ones are "yellow-dot-like". Their clinical meaning is for the
 * doctor; the engine only reports what it sees.
 *
 * Units: hairs whose visible ends meet at one point — a junction they fan
 * out from, a dark opening, or ends that lie together. A hair whose exit
 * point is not visible is not assigned to a unit (it is not guessed).
 */

export interface Opening {
  x: number;
  y: number;
  r: number;
  type: 'dark' | 'yellow';
  contrast: number;
  confidence: number;
}

export interface Unit {
  x: number;
  y: number;
  r: number;
  hairIds: number[];
  basis: 'fan' | 'opening' | 'ends';
  confidence: number;
}

/**
 * medianHairWidth (px), when known, sets the blob scales: openings are about
 * 1–3× the width of the shafts leaving them, and both grow with the
 * device's magnification, not with the image's pixel count.
 */
export function detectOpenings(l: Gray, rgb: Uint8Array, field: Uint8Array, medianHairWidth: number | null = null): Opening[] {
  const { width: w, height: h } = l;
  const sigmas =
    medianHairWidth && medianHairWidth > 1.5
      ? [0.4, 0.55, 0.75, 1.0].map((k) => Math.max(1, medianHairWidth * k))
      : [2, 3, 4.5, 6.5];
  type Cand = Opening & { strength: number };
  const cands: Cand[] = [];

  for (const sigma of sigmas) {
    const s = blur(l, sigma);
    const { lambdaMax, lambdaMin } = hessianEigen(s, sigma);
    const step = Math.max(1, Math.floor(sigma / 2));
    const margin = Math.ceil(sigma * 2);
    for (let y = margin; y < h - margin; y += step) {
      for (let x = margin; x < w - margin; x += step) {
        const i = y * w + x;
        if (!field[i]) continue;
        const a = lambdaMax[i];
        const b = lambdaMin[i];
        // Dark blob: both curvatures positive. Bright blob: both negative.
        const dark = b > 0;
        const bright = a < 0;
        if (!dark && !bright) continue;
        const big = dark ? a : -b;
        const small = dark ? b : -a;
        // Elongated → a shaft, not an opening. Hairs leaving an opening stretch
        // its blob (ratio ~0.43 measured), so the bar is 0.4, not 1.
        if (small / big < 0.4) continue;
        const strength = (a + b) / 2;
        if (Math.abs(strength) < 4) continue;
        // Local maximum in a 3×3 neighbourhood at this scale.
        let isMax = true;
        for (let dy = -step; dy <= step && isMax; dy += step) {
          for (let dx = -step; dx <= step; dx += step) {
            if (!dx && !dy) continue;
            const j = i + dy * w + dx;
            const sj = (lambdaMax[j] + lambdaMin[j]) / 2;
            if (dark ? sj > strength : sj < strength) {
              isMax = false;
              break;
            }
          }
        }
        if (!isMax) continue;
        const r = sigma * Math.SQRT2;
        const colour = discVsRing(rgb, w, h, x, y, r);
        if (!colour) continue;
        if (dark) {
          if (colour.dL > -10) continue;
          cands.push({ x, y, r, type: 'dark', contrast: -colour.dL, confidence: conf(-colour.dL), strength: Math.abs(strength) });
        } else {
          // Light spots: keep only yellowish ones (white specks are usually scale or glare).
          if (colour.dL < 6 || colour.db < 6) continue;
          cands.push({ x, y, r, type: 'yellow', contrast: colour.dL, confidence: Math.min(0.45, conf(colour.dL)), strength: Math.abs(strength) });
        }
      }
    }
  }

  // Non-maximum suppression across scales.
  cands.sort((p, q) => q.strength - p.strength);
  const kept: Opening[] = [];
  for (const c of cands) {
    if (kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < Math.max(k.r, c.r))) continue;
    kept.push({ x: c.x, y: c.y, r: round(c.r), type: c.type, contrast: round(c.contrast), confidence: round(c.confidence) });
  }
  return kept;
}

function conf(contrast: number): number {
  return Math.min(0.55, 0.25 + contrast / 120);
}

/**
 * Centre vs surroundings, in CIELAB. The surroundings are the brighter 60% of
 * the ring: hairs leaving an opening cross its ring and would otherwise make
 * the background look as dark as the opening.
 */
function discVsRing(rgb: Uint8Array, w: number, h: number, cx: number, cy: number, r: number) {
  const disc: [number, number, number][] = [];
  const ring: [number, number, number][] = [];
  const outer = r * 2;
  for (let y = Math.floor(cy - outer); y <= Math.ceil(cy + outer); y++) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - outer); x <= Math.ceil(cx + outer); x++) {
      if (x < 0 || x >= w) continue;
      const dist = Math.hypot(x - cx, y - cy);
      const p = (y * w + x) * 3;
      if (dist <= r * 0.7) disc.push(rgbToLab(rgb[p], rgb[p + 1], rgb[p + 2]));
      else if (dist >= r * 1.4 && dist <= outer) ring.push(rgbToLab(rgb[p], rgb[p + 1], rgb[p + 2]));
    }
  }
  if (disc.length < 3 || ring.length < 8) return null;
  ring.sort((a, b) => b[0] - a[0]);
  const bright = ring.slice(0, Math.max(4, Math.ceil(ring.length * 0.6)));
  const mean = (list: [number, number, number][], k: number) => list.reduce((s, v) => s + v[k], 0) / list.length;
  return { dL: mean(disc, 0) - mean(bright, 0), db: mean(disc, 2) - mean(bright, 2) };
}

/**
 * Drops blobs that are just part of a hair: the rounded tip of a shaft, or a
 * kink along it. An opening is wider than the hair leaving it (a hair tip
 * measures ~0.75× the shaft width); a blob on a hair and not clearly wider
 * than it (1.15×) is the hair itself.
 */
export function rejectHairBlobs(openings: Opening[], hairs: Hair[], distanceToHair: (p: { x: number; y: number }, h: Hair) => number): Opening[] {
  return openings.filter((o) => {
    for (const hair of hairs) {
      if (hair.width === null) continue;
      if (distanceToHair(o, hair) <= hair.width / 2 + 1 && o.r * 2 < hair.width * 1.15) return false;
    }
    return true;
  });
}

/**
 * Drops spots that sit inside hair rather than on scalp. An opening is a
 * spot in the skin: hairs may leave it, but most of the ring around it is
 * scalp. On hair lying flat or a shiny shaft, the gaps and dark patches
 * between reflections look like round spots; their ring is mostly hair.
 * Measured: the three hairs leaving a unit cover about a quarter of its ring;
 * spots found on hair lying flat in the 2026-12-12 microscope frames, over
 * 60%. The bar is 50%. With scalpLike given, at least 35% of a ring further
 * out must also look like bare skin.
 */
export function rejectSpotsInHair(
  openings: Opening[],
  hairMask: Uint8Array,
  w: number,
  h: number,
  scalpLike: Uint8Array | null = null,
): Opening[] {
  // Pixels beside a traced hair are textured because of the hair's edge; they
  // say nothing about whether the rest of the ring is skin.
  const nearHair = scalpLike ? dilate(hairMask, w, h, Math.max(2, Math.round(Math.min(w, h) / 80))) : hairMask;
  const ringShare = (o: Opening, inner: number, outer: number, mask: Uint8Array, skip: Uint8Array | null) => {
    let total = 0;
    let on = 0;
    for (let y = Math.floor(o.y - outer); y <= Math.ceil(o.y + outer); y++) {
      if (y < 0 || y >= h) continue;
      for (let x = Math.floor(o.x - outer); x <= Math.ceil(o.x + outer); x++) {
        if (x < 0 || x >= w) continue;
        const d = Math.hypot(x - o.x, y - o.y);
        const i = y * w + x;
        if (d < inner || d > outer || (skip && skip[i])) continue;
        total++;
        on += mask[i];
      }
    }
    return total < 8 ? null : on / total;
  };
  return openings.filter((o) => {
    const hair = ringShare(o, o.r * 1.4, Math.max(o.r * 2.2, o.r + 3), hairMask, null);
    if (hair !== null && hair > 0.5) return false;
    // Shiny hair lying flat is often missing from the hair mask, so also ask
    // that the ring around the spot, away from traced hairs, looks like skin
    // (smooth). The ring is taken a little further out so the spot's own
    // edge does not count as texture.
    if (scalpLike) {
      const skin = ringShare(o, o.r * 2, Math.max(o.r * 3.2, o.r + 6), scalpLike, nearHair);
      if (skin !== null && skin < 0.35) return false;
    }
    return true;
  });
}

export function groupUnits(hairs: Hair[], fans: Fan[], openings: Opening[], medianWidth: number): Unit[] {
  const r = Math.max(6, medianWidth * 1.5);
  const units: Unit[] = [];
  const assigned = new Set<number>();
  const endsNear = (hair: Hair, x: number, y: number, radius: number) =>
    hair.ends.some((e) => Math.hypot(e.x - x, e.y - y) <= radius);

  // 1. Junctions hairs fan out from (only hairs that END there, so crossings don't count).
  for (const fan of fans) {
    const ids = fan.hairIds.filter((id) => !assigned.has(id) && endsNear(hairs[id], fan.x, fan.y, r * 1.5));
    if (ids.length < 2) continue;
    ids.forEach((id) => assigned.add(id));
    const onOpening = openings.some((o) => o.type === 'dark' && Math.hypot(o.x - fan.x, o.y - fan.y) <= o.r + r);
    units.push({ x: fan.x, y: fan.y, r, hairIds: ids, basis: 'fan', confidence: onOpening ? 0.55 : 0.45 });
  }

  // 2. Dark openings with hair ends at them.
  for (const o of openings) {
    if (o.type !== 'dark') continue;
    if (units.some((u) => Math.hypot(u.x - o.x, u.y - o.y) <= u.r + o.r)) continue;
    const ids = hairs.filter((hh) => !assigned.has(hh.id) && endsNear(hh, o.x, o.y, o.r + r)).map((hh) => hh.id);
    if (!ids.length) continue;
    ids.forEach((id) => assigned.add(id));
    units.push({ x: o.x, y: o.y, r: Math.max(r, o.r), hairIds: ids, basis: 'opening', confidence: 0.5 });
  }

  // 3. Hair ends lying together with no visible opening.
  const free = hairs.filter((hh) => !assigned.has(hh.id));
  for (let i = 0; i < free.length; i++) {
    if (assigned.has(free[i].id)) continue;
    for (const end of free[i].ends) {
      const ids = [free[i].id];
      for (let j = 0; j < free.length; j++) {
        if (j === i || assigned.has(free[j].id)) continue;
        if (endsNear(free[j], end.x, end.y, r)) ids.push(free[j].id);
      }
      if (ids.length >= 2) {
        ids.forEach((id) => assigned.add(id));
        units.push({ x: end.x, y: end.y, r, hairIds: ids, basis: 'ends', confidence: 0.35 });
        break;
      }
    }
  }
  return units;
}

/** Openings without any hair end near them (look empty in this image). */
export function emptyOpenings(openings: Opening[], hairs: Hair[], units: Unit[], medianWidth: number): Opening[] {
  const r = Math.max(6, medianWidth * 1.5);
  return openings.filter(
    (o) =>
      !units.some((u) => Math.hypot(u.x - o.x, u.y - o.y) <= u.r + o.r) &&
      !hairs.some((hh) => hh.ends.some((e) => Math.hypot(e.x - o.x, e.y - o.y) <= o.r + r)),
  );
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
