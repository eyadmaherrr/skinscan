import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { synthImage } from './helpers/hair-synthetic';
import { hairCvEngine } from '@/lib/hair-ai/engine';
import { rejectSpotsInHair, type Opening } from '@/lib/hair-ai/follicles';
import { assessQuality, opticalField, scalpShare } from '@/lib/hair-ai/quality';
import { grayOpen, luma, type Gray } from '@/lib/hair-ai/raster';
import { bridgeGaps, detectShafts, type Hair } from '@/lib/hair-ai/shafts';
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
