import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rng, synthImage } from './helpers/hair-synthetic';
import { hairCvEngine } from '@/lib/hair-ai/engine';
import { groupUnits, rejectHairBlobs, rejectSpotsInHair, scalpAround, type Opening } from '@/lib/hair-ai/follicles';
import { assessQuality, opticalField, scalpShare, EDGE_PASS, EDGE_WARN } from '@/lib/hair-ai/quality';
import { blur, grayOpen, luma, type Gray } from '@/lib/hair-ai/raster';
import {
  bridgeGaps,
  detectShafts,
  distanceToPolyline,
  edgeSharpness,
  joinParallelTraces,
  segmentShafts,
  traceShafts,
  type Hair,
} from '@/lib/hair-ai/shafts';
import type { HairAnalysisResult } from '@/lib/hair-ai/types';

/**
 * Engine 1.1: what a 640 × 480 ring-LED USB microscope showed on real frames
 * (2026-12-12, 360 frames of one scalp, kept out of git) — shiny shafts with a
 * reflection down the middle, thick shafts at high magnification, hair lying
 * flat, a bright middle and near-white skin — rebuilt as synthetic images with
 * known truth so the fixes stay fixed.
 */

const W = 640;
const H = 480;
const ones = new Uint8Array(W * H).fill(1);
const finding = (r: HairAnalysisResult, key: string) => r.findings.find((f) => f.key === key);
const analyse = (img: { rgb: Uint8Array; width: number; height: number }) =>
  hairCvEngine.analyze({ rgb: img.rgb, width: img.width, height: img.height, fieldOfViewMm: null });

describe('microscope frames: shafts', () => {
  it('reads a shiny hair with a reflection down its middle as one hair of its full width', () => {
    const img = synthImage({
      width: W,
      height: H,
      hairs: [
        { x0: 60, y0: 120, x1: 580, y1: 300, width: 12 },
        // The light's reflection: a thin bright stripe along the shaft.
        { x0: 60, y0: 120, x1: 580, y1: 300, width: 2, color: [236, 232, 228] },
      ],
    });
    const r = detectShafts(luma(img.rgb, W, H), ones);
    assert.equal(r.hairs.length, 1);
    assert.ok(Math.abs((r.hairs[0].width ?? 0) - 12) <= 2, `width ${r.hairs[0].width}`);
  });

  it('finds a thick shaft (22 px) as a whole, not just its edges', () => {
    const img = synthImage({ width: W, height: H, hairs: [{ x0: 40, y0: 240, x1: 600, y1: 200, width: 22 }] });
    const r = detectShafts(luma(img.rgb, W, H), ones);
    assert.equal(r.hairs.length, 1);
    assert.ok(Math.abs((r.hairs[0].width ?? 0) - 22) <= 3, `width ${r.hairs[0].width}`);
  });

  it('joins pieces of one hair across a short gap, but never across an opening', () => {
    const piece = (id: number, x0: number, x1: number): Hair => ({
      id,
      points: [
        { x: x0, y: 100 },
        { x: (x0 + x1) / 2, y: 100 },
        { x: x1, y: 100 },
      ],
      length: x1 - x0,
      width: 8,
      widthSpread: 0.5,
      contrast: 40,
      ends: [
        { x: x0, y: 100 },
        { x: x1, y: 100 },
      ],
      confidence: 0.6,
    });
    const joined = bridgeGaps([piece(0, 0, 100), piece(1, 120, 220)]);
    assert.equal(joined.hairs.length, 1);
    assert.deepEqual(joined.remap, [0, 0]);
    assert.ok(Math.abs(joined.hairs[0].length - 220) < 1);
    // Same pieces with an opening in the gap: hairs leaving one opening stay separate.
    assert.equal(bridgeGaps([piece(0, 0, 100), piece(1, 120, 220)], [{ x: 110, y: 100, r: 6 }]).hairs.length, 2);
    // Side by side (offset across the hair), not end to end: not joined.
    const side = piece(1, 105, 205);
    side.points = side.points.map((p) => ({ x: p.x, y: p.y + 20 }));
    side.ends = [side.points[0], side.points[2]];
    assert.equal(bridgeGaps([piece(0, 0, 100), side]).hairs.length, 2);
  });
});

describe('microscope frames: quality', () => {
  it('passes resolution at 640 × 480 when hairs are several pixels wide', () => {
    const img = synthImage({ width: W, height: H, hairs: [{ x0: 40, y0: 100, x1: 600, y1: 380, width: 10 }] });
    const l = luma(img.rgb, W, H);
    const field = opticalField(l);
    const wide = assessQuality(l, field, { hairCoverage: 0.1, processedMinSide: 480, medianShaftWidthPx: 10 });
    const thin = assessQuality(l, field, { hairCoverage: 0.1, processedMinSide: 480, medianShaftWidthPx: 2 });
    assert.equal(wide.checks.find((c) => c.key === 'resolution')?.status, 'pass');
    assert.equal(thin.checks.find((c) => c.key === 'resolution')?.status, 'warn');
  });

  it('does not count the reflection along shiny shafts as glare', () => {
    const hairs = [];
    for (let k = 0; k < 14; k++) {
      const y = 30 + k * 32;
      hairs.push({ x0: 0, y0: y, x1: W, y1: y + 20, width: 10 });
      hairs.push({ x0: 0, y0: y, x1: W, y1: y + 20, width: 3, color: [255, 255, 255] as [number, number, number] });
    }
    const img = synthImage({ width: W, height: H, hairs });
    const l = luma(img.rgb, W, H);
    const q = assessQuality(l, opticalField(l), { hairCoverage: 0.3, processedMinSide: 480, medianShaftWidthPx: 10 });
    assert.equal(q.checks.find((c) => c.key === 'glare')?.status, 'pass');
  });

  it('tells hair lying flat over the scalp from parted hair with scalp showing', () => {
    const mat = [];
    for (let k = 0; k < 60; k++) mat.push({ x0: -50, y0: k * 9 - 40, x1: W + 50, y1: k * 9 + 10, width: 7 });
    const flat = synthImage({ width: W, height: H, hairs: mat });
    const parted = synthImage({
      width: W,
      height: H,
      hairs: [
        { x0: 40, y0: 60, x1: 600, y1: 140, width: 10 },
        { x0: 60, y0: 400, x1: 580, y1: 300, width: 10 },
        { x0: 320, y0: 20, x1: 300, y1: 460, width: 8 },
      ],
    });
    const share = (img: { rgb: Uint8Array }) => scalpShare(luma(img.rgb, W, H), ones);
    assert.ok(share(flat) < 0.06, `flat ${share(flat)}`);
    assert.ok(share(parted) >= 0.15, `parted ${share(parted)}`);
  });
});

describe('microscope frames: openings and scalp', () => {
  it('drops round spots whose surroundings are hair, keeps spots in skin', () => {
    const mask = new Uint8Array(W * H);
    // A band of hair across y 100–160.
    for (let y = 100; y < 160; y++) for (let x = 0; x < W; x++) mask[y * W + x] = 1;
    const spot = (x: number, y: number): Opening => ({ x, y, r: 5, type: 'dark', contrast: 20, confidence: 0.5 });
    const kept = rejectSpotsInHair([spot(300, 130), spot(300, 300)], mask, W, H);
    assert.deepEqual(
      kept.map((o) => o.y),
      [300],
    );
  });

  it('drops spots on textured, untraced hair when the skin test is given', () => {
    const like = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) like[y * W + x] = 1; // left half smooth skin
    const spot = (x: number): Opening => ({ x, y: 240, r: 5, type: 'dark', contrast: 20, confidence: 0.5 });
    const kept = rejectSpotsInHair([spot(150), spot(500)], new Uint8Array(W * H), W, H, like);
    assert.deepEqual(
      kept.map((o) => o.x),
      [150],
    );
  });

  it('reports no scale on clean scalp lit brighter in the middle (ring light)', async () => {
    const img = synthImage({
      width: W,
      height: H,
      scalp: [196, 160, 142],
      hairs: [
        { x0: 40, y0: 80, x1: 600, y1: 160, width: 10 },
        { x0: 60, y0: 420, x1: 580, y1: 320, width: 10 },
      ],
    });
    // Brighten towards the middle, as a ring-LED microscope does.
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const k = 1 + 0.22 * Math.max(0, 1 - Math.hypot(x - W / 2, y - H / 2) / 240);
        for (let c = 0; c < 3; c++) {
          const i = (y * W + x) * 3 + c;
          img.rgb[i] = Math.min(255, Math.round(img.rgb[i] * k));
        }
      }
    const r = await analyse(img);
    assert.equal(r.refused, false);
    assert.ok(Number(finding(r, 'scaling')?.value.value) < 1, `scale ${finding(r, 'scaling')?.value.value}%`);
  });

  it('does not report scale or colour on scalp lit almost white, and says why', async () => {
    const img = synthImage({
      width: W,
      height: H,
      // Skin at L* ≈ 89, as the microscope gave on auto exposure; hairs keep
      // the frame's mean brightness inside the exposure check, as on real frames.
      scalp: [236, 220, 216],
      noise: 2,
      hairs: [
        { x0: 40, y0: 80, x1: 600, y1: 160, width: 10 },
        { x0: 60, y0: 420, x1: 580, y1: 320, width: 10 },
        { x0: 120, y0: 20, x1: 200, y1: 460, width: 10 },
        { x0: 460, y0: 30, x1: 520, y1: 470, width: 10 },
      ],
    });
    const r = await analyse(img);
    assert.equal(r.refused, false);
    for (const key of ['scaling', 'scalp_redness']) {
      const f = finding(r, key);
      assert.equal(f?.value.value, null, key);
      assert.match(f?.value.display.en ?? '', /lit so brightly/);
      assert.ok(f?.value.display.ar);
    }
    assert.equal(r.detections.filter((d) => d.kind === 'finding' && String(d.attrs.finding).endsWith('scale')).length, 0);
  });
});

describe('grey opening', () => {
  it('removes bright lines narrower than 2r + 1 and keeps wider bright areas', () => {
    const g: Gray = { data: new Float32Array(40 * 10).fill(50), width: 40, height: 10 };
    for (let y = 0; y < 10; y++) {
      for (const x of [5, 6]) g.data[y * 40 + x] = 220; // 2 px stripe
      for (let x = 20; x < 30; x++) g.data[y * 40 + x] = 220; // 10 px band
    }
    const o = grayOpen(g, 1);
    assert.equal(o.data[5 * 40 + 5], 50);
    assert.equal(o.data[5 * 40 + 25], 220);
  });
});

/** Paints an anti-aliased band whose colour may vary per pixel. */
function paintBand(
  rgb: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  color: () => [number, number, number],
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
      const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
      const cov = Math.min(1, Math.max(0, width / 2 - d + 0.5));
      if (!cov) continue;
      const c = color();
      const i = (y * W + x) * 3;
      for (let k = 0; k < 3; k++) rgb[i + k] = Math.round(rgb[i + k] * (1 - cov) + c[k] * cov);
    }
  }
}

/**
 * A grey (silver) hair as the ring-lit microscope shows it: a light, grainy
 * middle darker than skin, with a thin dark line along each edge.
 */
function greyHair(rgb: Uint8Array, x0: number, y0: number, x1: number, y1: number, width: number) {
  const r = rng(3);
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  paintBand(rgb, x0, y0, x1, y1, width, () => {
    const g = 150 + (r() - 0.5) * 90;
    return [g, g - 2, g + 4];
  });
  for (const side of [-1, 1]) {
    const o = side * (width / 2 - 1);
    paintBand(rgb, x0 + nx * o, y0 + ny * o, x1 + nx * o, y1 + ny * o, 2, () => [78, 70, 72]);
  }
}

const straight = (id: number, x0: number, x1: number, y: number, width: number | null, y1 = y): Hair => {
  const points = [
    { x: x0, y },
    { x: (x0 + x1) / 2, y: (y + y1) / 2 },
    { x: x1, y: y1 },
  ];
  return {
    id,
    points,
    length: Math.hypot(x1 - x0, y1 - y),
    width,
    widthSpread: 0.2,
    contrast: 40,
    ends: [points[0], points[2]],
    confidence: 0.6,
  };
};

describe('microscope frames: grey hairs and doubled traces (engine 1.2)', () => {
  it('reads a grey hair as one hair of its full width, not its two dark edges', () => {
    const img = synthImage({ width: W, height: H, hairs: [] });
    greyHair(img.rgb, 60, 140, 580, 320, 14);
    const r = detectShafts(luma(img.rgb, W, H), ones);
    assert.equal(r.hairs.length, 1, r.hairs.map((hh) => hh.width).join(','));
    assert.ok(Math.abs((r.hairs[0].width ?? 0) - 14) <= 3, `width ${r.hairs[0].width}`);
  });

  it('keeps two thin hairs with skin between them as two hairs', () => {
    const img = synthImage({
      width: W,
      height: H,
      hairs: [
        { x0: 60, y0: 140, x1: 580, y1: 320, width: 3 },
        { x0: 60, y0: 154, x1: 580, y1: 334, width: 3 },
      ],
    });
    const r = detectShafts(luma(img.rgb, W, H), ones);
    assert.equal(r.hairs.length, 2);
    for (const hh of r.hairs) assert.ok((hh.width ?? 0) <= 5, `width ${hh.width}`);
  });

  it('reads a grey hair lying against a dark hair as two hairs, the grey one at its own width', () => {
    const img = synthImage({ width: W, height: H, hairs: [] });
    greyHair(img.rgb, 60, 140, 580, 320, 14);
    const len = Math.hypot(520, 180);
    const o = 12; // dark hair centre: grey hair's half width + its own half width
    paintBand(img.rgb, 60 - (180 / len) * o, 140 + (520 / len) * o, 580 - (180 / len) * o, 320 + (520 / len) * o, 10, () => [55, 38, 30]);
    const r = detectShafts(luma(img.rgb, W, H), ones);
    assert.equal(r.hairs.length, 2);
    const widths = r.hairs.map((hh) => hh.width ?? 0).sort((a, b) => a - b);
    assert.ok(widths[0] >= 9, `grey hair width ${widths[0]} (its edge alone would be ~2)`);
  });

  it('joins a loop of one dark hair around a crossing, but not a hair crossing it at a shallow angle', () => {
    const l = { width: 400, height: 300, data: new Float32Array(400 * 300).fill(180) };
    const mask = new Uint8Array(400 * 300);
    const main = straight(0, 20, 380, 150, 10);
    // Leaves the main trace, stays inside its 10 px band on one side, rejoins.
    const loop: Hair = { ...straight(1, 100, 220, 150, 10), points: [{ x: 100, y: 151 }, { x: 130, y: 155 }, { x: 190, y: 155 }, { x: 220, y: 151 }] };
    loop.ends = [loop.points[0], loop.points[3]];
    loop.length = 125;
    const joined = joinParallelTraces([main, loop], l, mask, null, 400, 300);
    assert.equal(joined.hairs.length, 1);
    assert.deepEqual(joined.remap, [0, 0]);
    // A hair crossing at ~4°: inside the band only near the crossing, on both sides.
    const crossing = straight(1, 100, 260, 144, 10, 156);
    assert.equal(joinParallelTraces([main, crossing], l, mask, null, 400, 300).hairs.length, 2);
  });

  it('absorbs a short scrap lying inside a wider hair', () => {
    const l = { width: 400, height: 300, data: new Float32Array(400 * 300).fill(180) };
    const scrap: Hair = { ...straight(1, 150, 165, 153, null), points: [{ x: 150, y: 153 }, { x: 158, y: 147 }, { x: 165, y: 152 }] };
    const joined = joinParallelTraces([straight(0, 20, 380, 150, 14), scrap], l, new Uint8Array(400 * 300), null, 400, 300);
    assert.equal(joined.hairs.length, 1);
    assert.equal(joined.hairs[0].width, 14);
  });
});

describe('microscope frames: openings and units (engine 1.2)', () => {
  const opening = (x: number, y: number, r: number): Opening => ({ x, y, r, type: 'dark', contrast: 30, confidence: 0.5 });

  it('drops a speck over the middle of a grey hair, keeps a spot at the end it grows from', () => {
    const grey = { ...straight(0, 50, 350, 150, 10), pale: true };
    const mid = opening(200, 153, 6.5); // wider than the hair, but mid-shaft
    const atEnd = opening(46, 150, 6.5); // where the hair starts
    const near = (p: { x: number; y: number }, hh: Hair) => distanceToPolyline(p, hh.points);
    assert.deepEqual(rejectHairBlobs([mid, atEnd], [grey], near), [atEnd]);
    // On a dark trace the same spot may be an opening two hairs leave in opposite directions: kept.
    assert.equal(rejectHairBlobs([mid], [straight(0, 50, 350, 150, 10)], near).length, 1);
  });

  it('does not group hairs whose traces stop together at the edge of the picture', () => {
    const a = straight(0, 0, 200, 100, 8, 140);
    const b = straight(1, 0, 200, 108, 8, 60);
    const atEdge = (p: { x: number; y: number }) => p.x < 6;
    assert.equal(groupUnits([a, b], [], [], 8, atEdge).length, 0);
    // The same two ends inside the picture lie together: grouped.
    assert.equal(groupUnits([a, b], [], [], 8).length, 1);
  });
});

describe('microscope frames: focus on hair edges (engine 1.2)', () => {
  const hairs = [
    { x0: 40, y0: 60, x1: 600, y1: 140, width: 9 },
    { x0: 60, y0: 420, x1: 580, y1: 300, width: 9 },
    { x0: 320, y0: 20, x1: 290, y1: 460, width: 8 },
    { x0: 120, y0: 30, x1: 200, y1: 470, width: 7 },
  ];
  const edgeOf = (l: Gray) => {
    const seg = segmentShafts(l, ones);
    return edgeSharpness(seg.toned, traceShafts(l, seg).hairs);
  };
  const sharpness = (l: Gray, edge: number | null) =>
    assessQuality(l, opticalField(l), { hairCoverage: 0.1, processedMinSide: 480, medianShaftWidthPx: 9, edgeSharpness: edge }).checks.find(
      (c) => c.key === 'sharpness',
    )!;

  it('scores sharp hairs as in focus and the same hairs blurred as out of focus', () => {
    const l = luma(synthImage({ width: W, height: H, hairs }).rgb, W, H);
    const sharpEdge = edgeOf(l);
    const softEdge = edgeOf(blur(l, 3));
    assert.ok(sharpEdge !== null && sharpEdge >= EDGE_PASS, `sharp ${sharpEdge}`);
    assert.ok(softEdge !== null && softEdge < EDGE_WARN, `blurred ${softEdge}`);
  });

  it('is not fooled by the light\'s glints on a blurred frame', () => {
    const soft = blur(luma(synthImage({ width: W, height: H, hairs }).rgb, W, H), 3);
    const r = rng(11);
    for (let k = 0; k < 400; k++) {
      const x = 2 + Math.floor(r() * (W - 4));
      const y = 2 + Math.floor(r() * (H - 4));
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) soft.data[(y + dy) * W + x + dx] = 255;
    }
    // The picture-wide measure sees the glints' steep edges and passes the frame…
    assert.equal(sharpness(soft, null).status, 'pass');
    // …the hairs' own edges show it is blurred.
    assert.equal(sharpness(soft, edgeOf(soft)).status, 'fail');
  });
});

describe('microscope frames: exit points need bare scalp (engine 1.2)', () => {
  it('counts no opening or unit among hair lying flat, keeps one on bare skin', () => {
    // Left half: hair lying flat (7 px hairs, 3 px gaps). Right half: bare skin with one hair.
    const hairMask = new Uint8Array(W * H);
    const smooth = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const hair = x < W / 2 ? y % 10 < 7 : Math.abs(y - 240) < 5;
        hairMask[i] = hair ? 1 : 0;
        smooth[i] = hair ? 0 : 1;
      }
    const around = scalpAround(hairMask, smooth, W, H);
    assert.equal(around(160, 243, 12, 24), false);
    assert.equal(around(480, 252, 12, 24), true);
    const spots = [
      { x: 160, y: 243, r: 5, type: 'dark' as const, contrast: 30, confidence: 0.5 },
      { x: 480, y: 252, r: 5, type: 'dark' as const, contrast: 30, confidence: 0.5 },
    ];
    assert.deepEqual(
      rejectSpotsInHair(spots, hairMask, W, H, smooth).map((o) => o.x),
      [480],
    );
    // Two hair ends meeting on the mat are a crossing, not a unit.
    const a = straight(0, 60, 160, 243, 8, 243);
    const b = straight(1, 160, 260, 245, 8, 330);
    const onScalp = (x: number, y: number, rr: number) => around(x, y, rr, 2 * rr);
    assert.equal(groupUnits([a, b], [], [], 8, () => false, onScalp).length, 0);
    assert.equal(groupUnits([a, b], [], [], 8).length, 1);
  });
});

/** Dino-Lite frames (2026-12-27): moderately lit, greyish skin with pale, slightly green flakes. */
describe('engine 1.3: Dino-Lite frames', () => {
  const SKIN: [number, number, number] = [134, 117, 119];
  const FLAKE: [number, number, number] = [138, 156, 148];
  const hairs = [
    { x0: 40, y0: 30, x1: 600, y1: 120, width: 7 },
    { x0: 30, y0: 450, x1: 610, y1: 400, width: 7 },
    { x0: 60, y0: 250, x1: 200, y1: 170, width: 7 },
    { x0: 420, y0: 330, x1: 600, y1: 300, width: 7 },
  ];
  /** Flakes over the middle of the picture, with small gaps of plain skin between them. */
  const flaky = (color: [number, number, number]) => {
    const img = synthImage({ width: 640, height: 480, scalp: SKIN, noise: 3, hairs, seed: 5 });
    for (let y = 190; y < 290; y++)
      for (let x = 220; x < 400; x++) {
        const gx = (x - 220) % 26;
        const gy = (y - 190) % 26;
        if (Math.hypot(gx - 13, gy - 13) < 5) continue; // skin showing through
        const i = (y * 640 + x) * 3;
        for (let c = 0; c < 3; c++) img.rgb[i + c] = color[c] + ((x * 7 + y * 13) % 5) - 2;
      }
    return img;
  };
  const run = (img: { rgb: Uint8Array; width: number; height: number }, fov: number | null = null) => hairCvEngine.analyze({ ...img, fieldOfViewMm: fov }, { force: true });
  const val = (r: Awaited<ReturnType<typeof run>>, key: string) => r.findings.find((f) => f.key === key)?.value;

  it('finds flakes that are only a little lighter than the skin but clearly less red', async () => {
    const share = Number(val(await run(flaky(FLAKE)), 'scaling')?.value);
    assert.ok(share >= 3 && share <= 9, `flakes cover about 5.5% of the scalp, got ${share}%`);
  });

  it('does not call a lighter patch of the same skin colour flakes', async () => {
    const lit = SKIN.map((c) => Math.round(c * 1.12)) as [number, number, number];
    assert.ok(Number(val(await run(flaky(lit)), 'scaling')?.value) < 0.5);
  });

  it('does not count skin showing between flakes as empty openings', async () => {
    const r = await run(flaky(FLAKE));
    const inFlakes = r.detections.filter((d) => d.kind === 'follicle' && d.geometry.type === 'point' && d.geometry.x > 215 && d.geometry.x < 405 && d.geometry.y > 185 && d.geometry.y < 295);
    assert.equal(inFlakes.length, 0);
  });

  it('keeps two dark hairs side by side apart, also in a darker corner of the picture', async () => {
    const pair = [
      { x0: 60, y0: 60, x1: 60 + 200, y1: 60 + 90, width: 6.5 },
      { x0: 52, y0: 79, x1: 52 + 200, y1: 79 + 90, width: 6.5 },
    ];
    const img = synthImage({ width: 640, height: 480, scalp: SKIN, noise: 3, hairs: [...pair, ...hairs.slice(1)], seed: 9 });
    // The light falls off towards the corner the pair lies in.
    for (let y = 0; y < 480; y++)
      for (let x = 0; x < 640; x++) {
        const k = 0.72 + 0.28 * Math.min(1, Math.hypot(x, y) / 420);
        for (let c = 0; c < 3; c++) img.rgb[(y * 640 + x) * 3 + c] = Math.round(img.rgb[(y * 640 + x) * 3 + c] * k);
      }
    const r = await run(img);
    const shafts = r.detections.filter((d) => d.kind === 'shaft' && d.geometry.type === 'polyline' && d.geometry.points.every((p) => p.x < 280 && p.y < 200));
    assert.equal(shafts.length, 2);
    for (const s of shafts) assert.ok(Number(s.attrs.widthPx) < 9, `one hair's width, got ${s.attrs.widthPx}`);
  });

  it('does not say "0% thin" in micrometres where 30 µm is under 4 pixels', async () => {
    const some = [...hairs, { x0: 300, y0: 200, x1: 560, y1: 180, width: 3 }, { x0: 80, y0: 330, x1: 330, y1: 360, width: 3 }];
    const img = synthImage({ width: 640, height: 480, scalp: SKIN, noise: 3, hairs: some, seed: 3 });
    const far = val(await run(img, 8), 'thin_shaft_share'); // 50×: 30 µm = 2.4 px
    assert.match(far!.display.en, /relative to the thickest/);
    assert.ok(Number(far!.value) > 0);
    const close = val(await run(img, 2), 'thin_shaft_share'); // 200×: 30 µm = 9.6 px
    assert.match(close!.display.en, /µm/);
  });
});
