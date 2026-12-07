import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blurRgb, standardScene, synthImage } from './helpers/hair-synthetic';
import { hairCvEngine } from '@/lib/hair-ai/engine';
import { luma } from '@/lib/hair-ai/raster';
import { detectShafts } from '@/lib/hair-ai/shafts';
import { WITHHOLD_BELOW, type HairAnalysisResult } from '@/lib/hair-ai/types';

/**
 * Hair engine on synthetic images with known ground truth
 * (tests/helpers/hair-synthetic.ts). Real trichoscopy images must still be
 * evaluated before clinical use (docs/HAIR_AI.md); these tests pin the
 * behaviour the engine is designed to have.
 */

const scene = standardScene();
const analyse = (rgb: Uint8Array, fov: number | null = null, size = scene.image) =>
  hairCvEngine.analyze({ rgb, width: size.width, height: size.height, fieldOfViewMm: fov });
const finding = (r: HairAnalysisResult, key: string) => r.findings.find((f) => f.key === key);

describe('hair shafts', () => {
  const l = luma(scene.image.rgb, scene.image.width, scene.image.height);
  const field = new Uint8Array(scene.image.width * scene.image.height).fill(1);
  const result = detectShafts(l, field, [{ x: scene.truth.unit.x, y: scene.truth.unit.y, r: 7 }]);

  it('finds every hair once: crossing hairs stay whole, hairs leaving one opening stay separate', () => {
    assert.equal(result.hairs.length, scene.truth.hairs);
  });

  it('measures shaft widths to within half a pixel', () => {
    const widths = result.hairs.map((h) => h.width ?? 0);
    for (const expected of [12, 8, 4, 10]) {
      assert.ok(widths.some((w) => Math.abs(w - expected) < 0.5), `no hair measured ≈ ${expected}px (got ${widths.join(', ')})`);
    }
  });
});

describe('hair engine', () => {
  it('reports the three-hair follicular unit at its opening, and the two empty openings', async () => {
    const r = await analyse(scene.image.rgb);
    assert.equal(r.refused, false);
    const units = r.detections.filter((d) => d.kind === 'unit');
    assert.equal(units.length, 1);
    const g = units[0].geometry;
    assert.ok(g.type === 'point' && Math.hypot(g.x - scene.truth.unit.x, g.y - scene.truth.unit.y) < 10);
    assert.equal(units[0].attrs.hairs, 3);
    assert.equal(finding(r, 'openings_without_hair')?.value.value, 2);
    // Hair tips are not openings.
    assert.equal(r.detections.filter((d) => d.kind === 'follicle').length, 3);
  });

  it('keeps sizes in pixels and gives no density per cm² without a field of view', async () => {
    const r = await analyse(scene.image.rgb);
    assert.equal(finding(r, 'hair_density_cm2'), undefined);
    assert.equal(finding(r, 'shaft_thickness')?.value.unit, 'px');
    assert.equal(r.scale.mmPerPx, null);
  });

  it('converts to micrometres and hairs/cm² only from a stated field of view', async () => {
    const r = await analyse(scene.image.rgb, 8); // 8 mm across 800 px = 10 µm/px
    const thickness = finding(r, 'shaft_thickness');
    assert.equal(thickness?.value.unit, 'µm');
    assert.ok(Math.abs(Number(thickness?.value.value) - 100) <= 2);
    const density = finding(r, 'hair_density_cm2');
    // 12 hairs over 8 × 6 mm = 0.48 cm² → 25 hairs/cm².
    assert.ok(density && Math.abs(Number(density.value.value) - 25) <= 1, `density ${density?.value.value}`);
    assert.match(r.scale.basis.en, /stated field of view/);
  });

  it('refuses a blurred image, says why, and returns no measurements', async () => {
    const r = await analyse(blurRgb(scene.image.rgb, scene.image.width, scene.image.height, 3));
    assert.equal(r.refused, true);
    assert.equal(r.quality.checks.find((c) => c.key === 'sharpness')?.status, 'fail');
    assert.equal(r.findings.length, 0);
    assert.equal(r.detections.length, 0);
  });

  it('refuses an image that is mostly outside the lens field', async () => {
    const img = synthImage({ hairs: [{ x0: 300, y0: 280, x1: 500, y1: 320, width: 8 }] });
    const rgb = img.rgb.slice();
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (Math.hypot(x - 400, y - 300) > 160) rgb.fill(0, (y * img.width + x) * 3, (y * img.width + x) * 3 + 3);
      }
    }
    const r = await analyse(rgb, null, img);
    assert.equal(r.quality.checks.find((c) => c.key === 'field')?.status, 'fail');
    assert.equal(r.refused, true);
  });

  it('finds pale scale patches and redder areas', async () => {
    const img = synthImage({
      hairs: [{ x0: 50, y0: 50, x1: 700, y1: 500, width: 10 }],
      flakes: [{ x: 200, y: 400, r: 14 }, { x: 600, y: 150, r: 10 }, { x: 400, y: 300, r: 12 }],
      redPatch: { x: 400, y: 300, r: 250, strength: 30 },
    });
    const r = await analyse(img.rgb, null, img);
    assert.equal(r.detections.filter((d) => d.kind === 'finding' && String(d.attrs.finding).endsWith('scale')).length, 3);
    assert.ok(Number(finding(r, 'scaling')?.value.value) > 0);
    assert.match(finding(r, 'scalp_redness')?.value.display.en ?? '', /% of the scalp markedly redder/);
  });

  it('labels every finding with a kind, a confidence and its limits, and withholds low-confidence values', async () => {
    const r = await analyse(scene.image.rgb);
    assert.ok(r.findings.length >= 6);
    for (const f of r.findings) {
      assert.ok(['observation', 'estimate', 'measurement'].includes(f.kind));
      assert.ok(f.confidence >= 0 && f.confidence <= 0.9);
      assert.ok(f.limitations.en && f.limitations.ar);
      assert.ok(f.name.en && f.name.ar && f.value.display.en && f.value.display.ar);
      if (f.confidence < WITHHOLD_BELOW) assert.equal(f.value.value, null);
    }
    assert.ok(r.limitations.some((x) => /not a diagnosis/.test(x.en)));
  });

  it('is deterministic', async () => {
    const a = await analyse(scene.image.rgb);
    const b = await analyse(scene.image.rgb);
    assert.deepEqual(
      a.findings.map((f) => f.value.value),
      b.findings.map((f) => f.value.value),
    );
  });
});
