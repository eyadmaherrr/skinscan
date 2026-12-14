import { beyondDist, blur, dilate, hessianEigen, rgbToLab, withinDist, type Gray } from './raster';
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
  // Sums and orders exactly as before (disc in scan order; ring sorted by L*,
  // ties in scan order), so the results are bit-for-bit the same: only the
  // lists of [L, a, b] arrays are gone.
  let discL = 0;
  let discB = 0;
  let discN = 0;
  const ringL: number[] = [];
  const ringB: number[] = [];
  const outer = r * 2;
  const inner = r * 0.7;
  const ringIn = r * 1.4;
  for (let y = Math.floor(cy - outer); y <= Math.ceil(cy + outer); y++) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - outer); x <= Math.ceil(cx + outer); x++) {
      if (x < 0 || x >= w) continue;
      const dx = x - cx;
      const dy = y - cy;
      const p = (y * w + x) * 3;
      if (withinDist(dx, dy, inner)) {
        const lab = rgbToLab(rgb[p], rgb[p + 1], rgb[p + 2]);
        discL += lab[0];
        discB += lab[2];
        discN++;
      } else if (beyondDist(dx, dy, ringIn) && withinDist(dx, dy, outer)) {
        const lab = rgbToLab(rgb[p], rgb[p + 1], rgb[p + 2]);
        ringL.push(lab[0]);
        ringB.push(lab[2]);
      }
    }
  }
  if (discN < 3 || ringL.length < 8) return null;
  const order = ringL.map((_, i) => i);
  order.sort((a, b) => ringL[b] - ringL[a]); // stable: ties keep scan order
  const k = Math.max(4, Math.ceil(ringL.length * 0.6));
  let brightL = 0;
  let brightB = 0;
  for (let i = 0; i < k; i++) {
    brightL += ringL[order[i]];
    brightB += ringB[order[i]];
  }
  return { dL: discL / discN - brightL / k, db: discB / discN - brightB / k };
}

/**
 * Drops blobs that are just part of a hair: the rounded tip of a shaft, or a
 * kink along it. An opening is wider than the hair leaving it (a hair tip
 * measures ~0.75× the shaft width); a blob on a hair and not clearly wider
 * than it (1.15×) is the hair itself.
 *
 * On a grey hair (rebuilt from its two edges) a looser rule applies away
 * from its ends: its light, grainy middle is full of dark specks, so a spot
 * mostly over it (centre within half its radius of the shaft's edge, up to
 * twice the shaft's width) is a speck on the hair, not a follicle. Only grey
 * hairs: these traces come before the openings are known, so two dark hairs
 * leaving one opening in opposite directions can look like one hair running
 * through it — and that opening must stay.
 */
export function rejectHairBlobs(openings: Opening[], hairs: Hair[], distanceToHair: (p: { x: number; y: number }, h: Hair) => number): Opening[] {
  return openings.filter((o) => {
    for (const hair of hairs) {
      if (hair.width === null) continue;
      const d = distanceToHair(o, hair);
      if (d <= hair.width / 2 + 1 && o.r * 2 < hair.width * 1.15) return false;
      if (!hair.pale) continue;
      const clear = 2 * hair.width + o.r;
      const midShaft = hair.ends.every((e) => Math.hypot(e.x - o.x, e.y - o.y) >= clear);
      if (midShaft && d <= hair.width / 2 + 0.5 * o.r && o.r * 2 < hair.width * 2) return false;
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
 * 60%. The bar is 50%. With scalpLike given, the spot must also sit on bare
 * scalp (scalpAround).
 */
export function rejectSpotsInHair(
  openings: Opening[],
  hairMask: Uint8Array,
  w: number,
  h: number,
  scalpLike: Uint8Array | null = null,
): Opening[] {
  const around = scalpLike ? scalpAround(hairMask, scalpLike, w, h) : null;
  return openings.filter((o) => {
    const hair = ringShare(o.x, o.y, o.r * 1.4, Math.max(o.r * 2.2, o.r + 3), hairMask, null, w, h);
    if (hair !== null && hair > 0.5) return false;
    // The ring is taken a little further out so the spot's own edge does not
    // count as texture.
    return !around || around(o.x, o.y, o.r * 2, Math.max(o.r * 3.2, o.r + 6));
  });
}

/** Share of a ring's pixels that are set in `mask`, leaving out `skip`; null with fewer than 8. */
function ringShare(cx: number, cy: number, inner: number, outer: number, mask: Uint8Array, skip: Uint8Array | null, w: number, h: number) {
  let total = 0;
  let on = 0;
  for (let y = Math.floor(cy - outer); y <= Math.ceil(cy + outer); y++) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - outer); x <= Math.ceil(cx + outer); x++) {
      if (x < 0 || x >= w) continue;
      const i = y * w + x;
      if (skip && skip[i]) continue;
      if (!beyondDist(x - cx, y - cy, inner) || !withinDist(x - cx, y - cy, outer)) continue;
      total++;
      on += mask[i];
    }
  }
  return total < 8 ? null : on / total;
}

/**
 * Whether a point is on bare scalp: hairs grow out of skin, so an opening or
 * a unit needs skin around it. Asks that a ring around the point, away from
 * traced hairs, looks like skin (smooth) — at least 35% of it — and that some
 * of the ring (15%) is away from traced hairs at all. That second test is
 * new in engine 1.2: on hair lying flat every ring pixel is beside a hair,
 * the skin share could not be measured, and the crossings there were counted
 * as openings and units (the counts then jumped by up to 2× when the same
 * view moved 6 px).
 */
export function scalpAround(hairMask: Uint8Array, scalpLike: Uint8Array, w: number, h: number) {
  // Pixels beside a traced hair are textured because of the hair's edge; they
  // say nothing about whether the rest of the ring is skin.
  const nearHair = dilate(hairMask, w, h, Math.max(2, Math.round(Math.min(w, h) / 80)));
  const ones = new Uint8Array(w * h).fill(1);
  return (x: number, y: number, inner: number, outer: number): boolean => {
    const free = ringShare(x, y, inner, outer, ones, null, w, h) === null ? null : 1 - (ringShare(x, y, inner, outer, nearHair, null, w, h) ?? 0);
    if (free !== null && free < 0.15) return false;
    const skin = ringShare(x, y, inner, outer, scalpLike, nearHair, w, h);
    return skin === null || skin >= 0.35;
  };
}

/**
 * A trace that stops at the edge of the picture (or of the optical field) has
 * not ended there: the hair goes on out of view. Such ends say nothing about
 * where the hair grows from.
 */
export type CutEnd = (p: { x: number; y: number }) => boolean;

/** Whether a unit centred at (x, y) sits on bare scalp (scalpAround with a ring of r–2r). */
export type OnScalp = (x: number, y: number, r: number) => boolean;

export function groupUnits(
  hairs: Hair[],
  fans: Fan[],
  openings: Opening[],
  medianWidth: number,
  isCut: CutEnd = () => false,
  onScalp: OnScalp = () => true,
): Unit[] {
  const r = Math.max(6, medianWidth * 1.5);
  const units: Unit[] = [];
  const assigned = new Set<number>();
  const endsNear = (hair: Hair, x: number, y: number, radius: number) =>
    hair.ends.some((e) => !isCut(e) && Math.hypot(e.x - x, e.y - y) <= radius);

  // 1. Junctions hairs fan out from (only hairs that END there, so crossings don't count).
  for (const fan of fans) {
    const ids = fan.hairIds.filter((id) => !assigned.has(id) && endsNear(hairs[id], fan.x, fan.y, r * 1.5));
    if (ids.length < 2 || !onScalp(fan.x, fan.y, r)) continue;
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
      if (isCut(end)) continue;
      const ids = [free[i].id];
      for (let j = 0; j < free.length; j++) {
        if (j === i || assigned.has(free[j].id)) continue;
        if (endsNear(free[j], end.x, end.y, r)) ids.push(free[j].id);
      }
      if (ids.length >= 2 && onScalp(end.x, end.y, r)) {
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
  // (Ends at the frame edge are not excluded here: an opening near the edge
  // with a hair end at it is given the benefit of the doubt.)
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
