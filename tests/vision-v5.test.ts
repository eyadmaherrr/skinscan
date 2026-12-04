import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { METRIC_KEYS, type MetricKey } from '../lib/skin-analysis/types';
import type { Anatomy } from '../lib/vision-v5/anatomy';
import { bandOf, CALIBRATION_V5, confidenceLabelOf, confidenceOf, scoreOf, WITHHOLD_BELOW } from '../lib/vision-v5/calibration';
import { ScanError } from '../lib/vision-v5/errors';
import type { FaceFrame } from '../lib/vision-v5/frame';
import { analyzeDetailedV5 } from '../lib/vision-v5';
import { computeOptics, MELANIN_VECTOR, type Optics } from '../lib/vision-v5/optics';
import type { QualityFactors } from '../lib/vision-v5/quality';
import { ENGINE_V5, METHODOLOGY_V5 } from '../lib/vision-v5/version';

/**
 * Dr Maher Vision AI v5: calibration and withholding rules, the skin-optics
 * model on synthetic skin (shading, pigment, sheen), and — when the
 * git-ignored reference photo is present — region rules, determinism and the
 * response contract on a real portrait.
 */

const OPTIONS = { maxInputPixels: 40e6, maxSide: 2560 };
const SAMPLE = path.join(process.cwd(), 'test-data', 'reference', 'kim.jpg');

function goodQuality(overrides: Partial<QualityFactors> = {}): QualityFactors {
  return {
    pxPerMm: 5,
    sharpness: 0.45,
    noise: 1.5,
    clipped: 0,
    highlight: 0.05,
    sideLight: 30,
    cast: 0.05,
    blockiness: 1,
    expression: { smile: 0, mouthOpen: 0, eyeOpen: 0.3 },
    pose: { yaw: 0, pitch: 0, roll: 0 },
    coverage: {},
    ...overrides,
  };
}

describe('v5 calibration', () => {
  it('maps each anchor to 0, 25, 50, 75 and 100 and never decreases', () => {
    for (const key of METRIC_KEYS) {
      const a = CALIBRATION_V5[key].anchors;
      for (let i = 1; i < a.length; i++) assert.ok(a[i] > a[i - 1], `${key} anchors increase`);
      a.forEach((v, i) => assert.equal(scoreOf(key, v), 25 * i, `${key} anchor ${i}`));
      let previous = -1;
      for (let raw = a[0] - 1; raw <= a[4] * 1.5; raw += (a[4] - a[0]) / 200) {
        const s = scoreOf(key, raw);
        assert.ok(s >= previous && s >= 0 && s <= 100, `${key} monotone at ${raw}`);
        previous = s;
      }
    }
  });

  it('uses the documented bands and confidence labels', () => {
    assert.deepEqual([0, 24, 25, 49, 50, 74, 75, 100].map(bandOf), ['minimal', 'minimal', 'mild', 'mild', 'moderate', 'moderate', 'pronounced', 'pronounced']);
    assert.equal(confidenceLabelOf(0.75), 'high');
    assert.equal(confidenceLabelOf(0.55), 'moderate');
    assert.equal(confidenceLabelOf(WITHHOLD_BELOW), 'low');
    assert.equal(confidenceLabelOf(0.39), 'insufficient');
  });

  it('withholds instead of guessing when the photo cannot support a result', () => {
    assert.equal(confidenceOf('texture', goodQuality({ pxPerMm: 1.5 }), 1).withheld, 'resolution');
    assert.equal(confidenceOf('redness', goodQuality(), 0.1).withheld, 'coverage');
    assert.equal(confidenceOf('underEye', goodQuality({ expression: { smile: 0, mouthOpen: 0, eyeOpen: 0.05 } }), 1).withheld, 'eyes');
    for (const key of METRIC_KEYS) {
      const ok = confidenceOf(key, goodQuality(), 0.9);
      assert.equal(ok.withheld, null, key);
      assert.ok(ok.confidence >= WITHHOLD_BELOW && ok.confidence <= 1, key);
      // Worse conditions never raise confidence.
      const worse = confidenceOf(key, goodQuality({ sideLight: 120, noise: 7, sharpness: 0.12, blockiness: 1.45 }), 0.9);
      assert.ok(worse.confidence <= ok.confidence, key);
    }
  });
});

// ---------------------------------------------------------------- synthetic skin

const SIZE = 160;
const PX_PER_MM = 4;

function toSrgb8(l: number): number {
  const v = Math.min(1, Math.max(0, l));
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(c * 255);
}

/** A flat patch of skin (linear RGB per pixel from `colour`) wrapped as a canonical frame. */
function syntheticSkin(colour: (x: number, y: number) => [number, number, number]): Optics {
  const n = SIZE * SIZE;
  const rgb = new Uint8Array(n * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = colour(x, y);
      for (let k = 0; k < 3; k++) rgb[(y * SIZE + x) * 3 + k] = toSrgb8(c[k]);
    }
  }
  const frame = {
    w: SIZE,
    h: SIZE,
    iod: 63 * PX_PER_MM,
    sourceIod: 63 * PX_PER_MM,
    pxPerMm: PX_PER_MM,
    roll: 0,
    toPhoto: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
    rgb,
    inside: new Uint8Array(n).fill(1),
    pts: new Float32Array(478 * 2),
    depth: new Float32Array(478),
  } as unknown as FaceFrame;
  const anatomy = { skin: new Uint8Array(n).fill(1), eyeA: new Uint8Array(n), eyeB: new Uint8Array(n) } as unknown as Anatomy;
  return computeOptics(frame, anatomy);
}

const BASE: [number, number, number] = [0.42, 0.27, 0.19];
const meanIn = (p: Float32Array, pick: (x: number, y: number) => boolean) => {
  let s = 0;
  let k = 0;
  for (let y = 8; y < SIZE - 8; y++) {
    for (let x = 8; x < SIZE - 8; x++) {
      if (!pick(x, y)) continue;
      s += p[y * SIZE + x];
      k++;
    }
  }
  return s / k;
};

describe('v5 skin optics', () => {
  it('does not read shading as pigment or redness', () => {
    // Left half fully lit, right half in a 2× shadow, with a soft edge.
    const shade = (x: number) => 1 - 0.5 / (1 + Math.exp(-(x - SIZE / 2) / 4));
    const optics = syntheticSkin((x) => [BASE[0] * shade(x), BASE[1] * shade(x), BASE[2] * shade(x)]);
    const lit = (x: number) => x < SIZE / 2 - 20;
    const dark = (x: number) => x > SIZE / 2 + 20;
    const dMel = meanIn(optics.melanin.d, (x) => dark(x)) - meanIn(optics.melanin.d, (x) => lit(x));
    const dHb = meanIn(optics.hemoglobin.d, (x) => dark(x)) - meanIn(optics.hemoglobin.d, (x) => lit(x));
    const dShade = meanIn(optics.shade.d, (x) => dark(x)) - meanIn(optics.shade.d, (x) => lit(x));
    assert.ok(Math.abs(dMel) < 3, `melanin moved by ${dMel.toFixed(2)}`);
    assert.ok(Math.abs(dHb) < 3, `hemoglobin moved by ${dHb.toFixed(2)}`);
    assert.ok(dShade > 60, `shading carried the shadow (${dShade.toFixed(1)})`);
  });

  it('reads a brown spot as melanin', () => {
    const c = 0.3; // 30 units of melanin density
    const inSpot = (x: number, y: number) => Math.hypot(x - 80, y - 80) < 14;
    const optics = syntheticSkin((x, y) => {
      if (!inSpot(x, y)) return BASE;
      return [0, 1, 2].map((k) => BASE[k] * Math.exp(-c * MELANIN_VECTOR[k])) as [number, number, number];
    });
    const centre = (x: number, y: number) => Math.hypot(x - 80, y - 80) < 9;
    const around = (x: number, y: number) => Math.hypot(x - 80, y - 80) > 25;
    const dMel = meanIn(optics.melanin.d, centre) - meanIn(optics.melanin.d, around);
    const dHb = meanIn(optics.hemoglobin.d, centre) - meanIn(optics.hemoglobin.d, around);
    assert.ok(dMel > 20 && dMel < 40, `melanin excess ${dMel.toFixed(1)}`);
    assert.ok(Math.abs(dHb) < 8, `hemoglobin moved by ${dHb.toFixed(1)}`);
  });

  it('removes a small highlight before measuring colour', () => {
    const inGlint = (x: number, y: number) => Math.hypot(x - 80, y - 80) < 6;
    const optics = syntheticSkin((x, y) => (inGlint(x, y) ? [BASE[0] + 0.05, BASE[1] + 0.05, BASE[2] + 0.05] : BASE));
    const centre = (x: number, y: number) => Math.hypot(x - 80, y - 80) < 3;
    const around = (x: number, y: number) => Math.hypot(x - 80, y - 80) > 20;
    const dMel = meanIn(optics.melanin.d, centre) - meanIn(optics.melanin.d, around);
    assert.ok(Math.abs(dMel) < 5, `melanin moved by ${dMel.toFixed(2)} under the highlight`);
    assert.ok(meanIn(optics.specular.d, centre) > 0.05, 'the highlight is reported as shine');
  });
});

// ---------------------------------------------------------------- real portrait

describe('v5 on a reference portrait', { skip: !existsSync(SAMPLE) && 'test-data/reference/kim.jpg not downloaded' }, () => {
  const run = () => analyzeDetailedV5(readFileSync(SAMPLE), { ...OPTIONS, deadline: Date.now() + 60_000 });

  it('returns the documented response, and identical results for the same photo', async () => {
    const [a, b] = [await run(), await run()];
    const strip = (r: typeof a.result) => JSON.stringify({ ...r, scanId: '', createdAt: '' });
    assert.equal(strip(a.result), strip(b.result));
    const r = a.result;
    assert.equal(r.engine, ENGINE_V5);
    assert.equal(r.methodologyVersion, METHODOLOGY_V5);
    assert.equal(r.landmarks?.length, 478);
    assert.ok(r.regions.length >= 7);
    for (const key of METRIC_KEYS as readonly MetricKey[]) {
      const m = r.analysis[key];
      if (m.score === null) {
        assert.ok(m.confidence < WITHHOLD_BELOW || a.measurements.find((x) => x.key === key)?.raw === null, key);
        assert.equal(m.band, null);
      } else {
        assert.ok(m.confidence >= WITHHOLD_BELOW, key);
        assert.ok(m.score >= 0 && m.score <= 100, key);
        assert.equal(m.band, bandOf(m.score), key);
      }
      assert.ok(m.explanation.length > 20, key);
    }
    for (const uri of Object.values(r.heatmaps ?? {})) assert.match(uri, /^data:image\/png;base64,/);
    assert.ok(r.analysisQuality?.limitations.length);
  });

  it('keeps the under-eye band, cheeks and fold where the region rules put them', async () => {
    const { buildAnatomy } = await import('../lib/vision-v5/anatomy');
    const { buildFrame, pt } = await import('../lib/vision-v5/frame');
    const { decodePhoto } = await import('../lib/vision-v5/decode');
    const { detectFaces, faceMesh, parseFace, roiFromMesh } = await import('../lib/vision-v5/face-models');
    const { LOWER_LID_A, LOWER_LID_B, MOUTH_CORNER_A, MOUTH_CORNER_B } = await import('../lib/vision-v5/topology');
    const photo = await decodePhoto(readFileSync(SAMPLE), OPTIONS);
    const mesh = await faceMesh(photo, (await detectFaces(photo))[0]);
    const frame = await buildFrame(photo, mesh.points);
    const anatomy = buildAnatomy(frame, await parseFace(photo, roiFromMesh(mesh.points, 2)));
    const { w, iod } = frame;
    const rows = (shape: Uint8Array) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < shape.length; i++) {
        if (!shape[i]) continue;
        const y = Math.floor(i / w);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      return [lo, hi];
    };
    for (const [band, cheek, lid, mouth] of [
      ['underEyeL', 'cheekL', LOWER_LID_A, MOUTH_CORNER_A],
      ['underEyeR', 'cheekR', LOWER_LID_B, MOUTH_CORNER_B],
    ] as const) {
      const lidYs = lid.map((i) => pt(frame, i)[1]);
      const [bandTop, bandBottom] = rows(anatomy.regions[band].shape);
      // Band: 0.06–0.26 IOD below the lid (offset along the lid's normal, so allow a small slant).
      assert.ok(bandTop >= Math.min(...lidYs) + 0.04 * iod, `${band} starts below the lid`);
      assert.ok(bandBottom <= Math.max(...lidYs) + 0.28 * iod, `${band} ends 0.26 IOD below the lid`);
      const [cheekTop, cheekBottom] = rows(anatomy.regions[cheek].shape);
      assert.ok(cheekTop > bandBottom, `${cheek} starts below the under-eye band`);
      assert.ok(cheekBottom <= pt(frame, mouth)[1] + 0.02 * iod, `${cheek} stops at the mouth corner`);
    }
    // No pixel belongs to two regions.
    const seen = new Uint8Array(anatomy.skin.length);
    for (const r of Object.values(anatomy.regions)) {
      for (let i = 0; i < r.shape.length; i++) {
        if (!r.shape[i]) continue;
        assert.equal(seen[i], 0, `pixel ${i} is in two regions`);
        seen[i] = 1;
      }
    }
  });

  it('gives similar results for the mirrored photo', async () => {
    const base = await run();
    const mirrored = await sharp(readFileSync(SAMPLE)).rotate().flop().jpeg({ quality: 95 }).toBuffer();
    const m = await analyzeDetailedV5(mirrored, { ...OPTIONS, deadline: Date.now() + 60_000 });
    for (const key of METRIC_KEYS) {
      const a = base.result.analysis[key].score;
      const b = m.result.analysis[key].score;
      if (a !== null && b !== null) assert.ok(Math.abs(a - b) <= 15, `${key}: ${a} vs ${b}`);
    }
  });
});

describe('v5 quality gate', () => {
  it('asks for a retake when there is no face', async () => {
    const blank = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#c9b39c' } }).jpeg().toBuffer();
    await assert.rejects(analyzeDetailedV5(blank, { ...OPTIONS, deadline: Date.now() + 60_000 }), (e: unknown) => {
      assert.ok(e instanceof ScanError);
      assert.equal(e.code, 'image_quality');
      assert.equal(e.issues[0].code, 'no_face');
      return true;
    });
  });

  it('refuses files that are not images, whatever their name says', async () => {
    await assert.rejects(analyzeDetailedV5(Buffer.from('%PDF-1.7 not an image'), { ...OPTIONS, deadline: Date.now() + 60_000 }), (e: unknown) => {
      assert.ok(e instanceof ScanError);
      assert.equal(e.code, 'unsupported_type');
      return true;
    });
  });
});
