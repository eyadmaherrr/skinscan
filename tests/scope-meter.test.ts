import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { focusLevel, hintsFor, measureFrame, nextPeak, FRAME_H, FRAME_W } from '@/lib/hair/scope-meter';

/** Live checks of the microscope view (lib/hair/scope-meter.ts) on painted frames. */

// Camera frames always carry a little sensor noise (the thresholds were set on real frames).
const noise = (x: number, y: number) => ((x * 7919 + y * 104729) % 5) - 2;
const frame = (paint: (x: number, y: number) => number) => {
  const rgba = new Uint8ClampedArray(FRAME_W * FRAME_H * 4);
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      const v = paint(x, y) + noise(x, y);
      const p = (y * FRAME_W + x) * 4;
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
  return measureFrame(rgba, FRAME_W, FRAME_H);
};
// Skin of a given brightness with three dark hairs across it.
const scalpWithHairs = (skin: number) => frame((x, y) => ([60, 120, 180].some((c) => Math.abs(y - c - x * 0.1) < 6) ? 50 : skin));

describe('microscope live checks', () => {
  it('says nothing for well-lit scalp with hairs', () => {
    assert.deepEqual(hintsFor(scalpWithHairs(200)), []);
  });

  it('asks to turn the light down when the skin is nearly white, and up when dark', () => {
    assert.deepEqual(hintsFor(scalpWithHairs(240)), ['too_bright']);
    assert.deepEqual(hintsFor(scalpWithHairs(90)), ['too_dark']);
  });

  it('asks to part the hair when hair lying flat covers the view', () => {
    // Dense stripes: no smooth skin anywhere.
    const mat = frame((x, y) => ((y + Math.floor(x / 14)) % 8 < 4 ? 60 : 190));
    assert.ok(hintsFor(mat).includes('part_hair'));
  });

  it('scores a sharp frame above a blurred copy of it, whatever the light level', () => {
    const sharp = frame((x) => (x % 8 < 4 ? 60 : 200));
    const soft = frame((x) => 130 + 70 * Math.sin((x / 8) * 2 * Math.PI) * 0.3);
    assert.ok(sharp.focus > soft.focus * 3, `${sharp.focus} vs ${soft.focus}`);
    // Same sharp pattern at half the contrast: about the same score.
    const dim = frame((x) => (x % 8 < 4 ? 95 : 165));
    assert.ok(Math.abs(dim.focus - sharp.focus) / sharp.focus < 0.25, `${dim.focus} vs ${sharp.focus}`);
  });

  it('is not fooled by glints: bright specks on a blurred frame stay out of focus', () => {
    // Defocus leaves only broad shapes.
    const soft = (x: number) => 130 + 60 * Math.sin((x / 40) * 2 * Math.PI);
    const plain = frame((x) => soft(x));
    const glinty = frame((x, y) => ((x * 31 + y * 17) % 97 === 0 ? 255 : soft(x)));
    assert.ok(glinty.focus < plain.focus * 1.5, `${glinty.focus} vs ${plain.focus}`);
    assert.equal(focusLevel(glinty.focus, glinty.focus).sharp, false);
  });

  it('meter: full only near the recent peak and above the floor; the peak fades', () => {
    assert.deepEqual(focusLevel(0.5, 0.5), { level: 1, sharp: true });
    assert.equal(focusLevel(0.3, 0.5).sharp, false);
    // Blurred all the time: near its own peak, but the bar stays low.
    assert.deepEqual(focusLevel(0.0375, 0.04), { level: 0.25, sharp: false });
    let peak = 10000;
    for (let k = 0; k < 40; k++) peak = nextPeak(peak, 0);
    assert.ok(peak > 5000 && peak < 6000, `peak ${peak}`);
  });
});
