import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { coverTransform, cropFor, faceBox, judge, ovalFor, toView, TURN_MAX, TURN_MIN, type FaceReading } from '../lib/client/face-guide';
import type { V5Region } from '../lib/vision-v5/anatomy';
import { analyzeDetailedV5 } from '../lib/vision-v5';
import type { MeasureContext, Spot } from '../lib/vision-v5/measure';
import { SPOT_REGIONS } from '../lib/vision-v5/measure';
import { delaunay, facing, locate, maskFacing, project, type ViewGeometry } from '../lib/vision-v5/mesh-map';
import { areaMean, fuseRegionValues, fuseSpots, judgeSide, referenceGain, sideSourceIod, type ViewLink } from '../lib/vision-v5/multiview';
import type { QualityReport } from '../lib/vision-v5/quality';
import { FACE_OVAL, FOREHEAD_TOP, IRIS_A, IRIS_B, SUBNASALE } from '../lib/vision-v5/topology';

/**
 * Dr Maher Vision AI v5.5 — the guided face scan: linking photos through the
 * landmark mesh, combining measurements and spots, the side-photo rules, and
 * the live guide's rules. With the front photo alone, the result must be
 * exactly v5.0's.
 */

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An n×n grid over [0, size]², slightly jittered (no four points on a circle), with depth from `depth(x, y)`. */
function grid(n: number, size: number, depth: (x: number, y: number) => number = () => 0): ViewGeometry {
  const rand = prng(7);
  const pts = new Float32Array(n * n * 2);
  const d = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = (i / (n - 1)) * size + (i > 0 && i < n - 1 ? (rand() - 0.5) * 0.2 : 0);
      const y = (j / (n - 1)) * size + (j > 0 && j < n - 1 ? (rand() - 0.5) * 0.2 : 0);
      pts[k * 2] = x;
      pts[k * 2 + 1] = y;
      d[k] = depth(x, y);
    }
  }
  return { pts, depth: d };
}

describe('mesh-map: linking photos through the landmark mesh', () => {
  it('triangulates a point set completely', () => {
    const n = 8;
    const g = grid(n, 100);
    const tris = delaunay(g.pts);
    // Euler: 2N − h − 2 triangles for N points with h on the hull.
    assert.equal(tris.length / 3, 2 * n * n - 4 * (n - 1) - 2);
  });

  it('measures how squarely each triangle faces the camera', () => {
    const flat = grid(6, 100);
    const tris = delaunay(flat.pts);
    for (const c of facing(flat, tris)) assert.ok(Math.abs(c - 1) < 1e-5);
    // Depth rising by 2 per pixel across: cos = 1/√5 everywhere.
    const tilted = { pts: flat.pts, depth: Float32Array.from(flat.pts.filter((_, i) => i % 2 === 0), (x) => 2 * x) };
    for (const c of facing(tilted, tris)) assert.ok(Math.abs(c - 1 / Math.sqrt(5)) < 1e-4);
    const mask = new Uint8Array(101 * 101).fill(1);
    assert.ok(Math.abs(maskFacing(tilted, tris, facing(tilted, tris), mask, 101) - 1 / Math.sqrt(5)) < 1e-3);
  });

  it('maps a point to the same place on another photo of the face', () => {
    const a = grid(7, 120);
    const tris = delaunay(a.pts);
    // The same face twice as large and shifted: the point maps accordingly.
    const b = { pts: Float32Array.from(a.pts, (v, i) => 2 * v + (i % 2 === 0 ? 30 : 10)), depth: a.depth };
    const loc = locate(a, tris, facing(a, tris), 47.3, 81.9);
    assert.ok(loc);
    const [x, y] = project(loc, tris, b);
    assert.ok(Math.abs(x - (2 * 47.3 + 30)) < 1e-3 && Math.abs(y - (2 * 81.9 + 10)) < 1e-3);
    // Outside the mesh: nowhere.
    assert.equal(locate(a, tris, facing(a, tris), -5, 50), null);
  });
});

describe('multiview: combining measurements', () => {
  const front = { values: { forehead: 1, cheekL: 2, chin: 1 }, areas: { forehead: 100, cheekL: 50, chin: 40 }, facing: { forehead: 0.9, cheekL: 0.6, chin: 0.9 } };

  it('with the front photo alone, gives the front photo’s values', () => {
    const fused = fuseRegionValues([front], ['forehead', 'cheekL', 'chin']);
    assert.deepEqual(fused.values, front.values);
    assert.deepEqual(fused.areas, front.areas);
    assert.equal(areaMean(fused.values, fused.areas), areaMean(front.values, front.areas));
  });

  it('weights each photo by how squarely it saw the region, and ignores oblique side views', () => {
    const side = { values: { cheekL: 4, chin: 1 }, areas: { cheekL: 150, chin: 40 }, facing: { cheekL: 0.9, chin: 0.3 } };
    const fused = fuseRegionValues([front, side], ['forehead', 'cheekL', 'chin']);
    const w0 = 0.6 * 0.6 * 50;
    const w1 = 0.9 * 0.9 * 150;
    assert.ok(Math.abs(fused.values.cheekL! - (2 * w0 + 4 * w1) / (w0 + w1)) < 1e-9);
    assert.equal(fused.areas.cheekL, 150);
    // cos 0.3 < 0.5: the side photo's chin does not count.
    assert.equal(fused.values.chin, 1);
    assert.equal(fused.areas.chin, 40);
  });

  it('ties a side photo to the front on the regions both see squarely', () => {
    const f = { values: { forehead: 1, chin: 1, nose: 1 }, areas: { forehead: 100, chin: 50, nose: 20 }, facing: { forehead: 0.9, chin: 0.9, nose: 0.6 } };
    const same = { ...f };
    assert.equal(referenceGain(f, same, 0.25), 1);
    const brighter = { ...f, values: { forehead: 1.5, chin: 1.5, nose: 1.5 } };
    assert.ok(Math.abs(referenceGain(f, brighter, 0.25)! - 1.25 / 1.75) < 1e-9);
    // Four times the front's reading on the same skin: the photos disagree; left out.
    assert.equal(referenceGain(f, { ...f, values: { forehead: 4, chin: 4, nose: 4 } }, 0.25), null);
    // No reference region seen squarely by the side photo: cannot be checked; left out.
    assert.equal(referenceGain(f, { ...f, facing: { forehead: 0.3, chin: 0.2, nose: 0.1 } }, 0.25), null);
  });
});

describe('multiview: side photos', () => {
  const report = (pose: { yaw: number; pitch?: number }, extra: Partial<{ issues: QualityReport['issues']; smile: number; cheek: number }> = {}) =>
    ({
      issues: extra.issues ?? [],
      factors: {
        pose: { yaw: pose.yaw, pitch: pose.pitch ?? 0, roll: 0 },
        expression: { smile: extra.smile ?? 0.2, mouthOpen: 0, eyeOpen: 0.3 },
        coverage: { cheekL: extra.cheek ?? 0.8, cheekR: extra.cheek ?? 0.8 },
      },
      diagnostics: {},
    }) as unknown as QualityReport;

  it('names the side from the turn and keeps only usable photos', () => {
    assert.deepEqual(judgeSide(report({ yaw: 30 }), 0.2), { side: 'L' });
    assert.deepEqual(judgeSide(report({ yaw: -30 }), 0.2), { side: 'R' });
    // A side photo is turned by design: the front photo's angle rule does not apply.
    assert.deepEqual(judgeSide(report({ yaw: 30 }, { issues: ['face_angle', 'uneven_lighting'] }), 0.2), { side: 'L' });
    assert.deepEqual(judgeSide(report({ yaw: 10 }), 0.2), { drop: 'angle' });
    assert.deepEqual(judgeSide(report({ yaw: 70 }), 0.2), { drop: 'angle' });
    assert.deepEqual(judgeSide(report({ yaw: 30, pitch: 30 }), 0.2), { drop: 'angle' });
    assert.deepEqual(judgeSide(report({ yaw: 30 }, { issues: ['blurry'] }), 0.2), { drop: 'quality' });
    assert.deepEqual(judgeSide(report({ yaw: 30 }, { smile: 0.9 }), 0.2), { drop: 'expression' });
    assert.deepEqual(judgeSide(report({ yaw: 30 }, { smile: 0.9 }), 1), { side: 'L' });
    assert.deepEqual(judgeSide(report({ yaw: 30 }, { cheek: 0.2 }), 0.2), { drop: 'covered' });
  });

  it('takes a side photo’s scale from the face’s height, which a turn does not change', () => {
    // Front (frame, eyes level): eye distance 100, forehead-to-nose 150.
    const front = new Float32Array(478 * 2);
    front[IRIS_A * 2] = 100;
    front[IRIS_B * 2] = 200;
    front[IRIS_A * 2 + 1] = front[IRIS_B * 2 + 1] = 300;
    front[FOREHEAD_TOP * 2 + 1] = 200;
    front[SUBNASALE * 2 + 1] = 350;
    // Side photo at 0.8× the size, turned 40°: the eyes look closer together, the height does not.
    const side = new Float32Array(478 * 3);
    const k = 0.8;
    side[IRIS_A * 3] = 100;
    side[IRIS_B * 3] = 100 + 100 * k * Math.cos((40 * Math.PI) / 180);
    side[IRIS_A * 3 + 1] = side[IRIS_B * 3 + 1] = 300;
    side[FOREHEAD_TOP * 3 + 1] = 200;
    side[SUBNASALE * 3 + 1] = 200 + 150 * k;
    assert.ok(Math.abs(sideSourceIod(front, 100, side) - 100 * k) < 1e-3);
    // Never below what the photo shows, never above twice that.
    side[SUBNASALE * 3 + 1] = 210;
    assert.ok(Math.abs(sideSourceIod(front, 100, side) - 100 * k * Math.cos((40 * Math.PI) / 180)) < 1e-3);
  });
});

describe('multiview: spots seen in more than one photo', () => {
  const W = 120;
  const size = 100;
  const shape = new Uint8Array(W * W);
  for (let y = 10; y < 90; y++) for (let x = 10; x < 90; x++) shape[y * W + x] = 1;
  const regions = Object.fromEntries(SPOT_REGIONS.map((k) => [k, { shape: k === 'cheekL' ? shape : new Uint8Array(W * W) }]));

  function view(depth?: (x: number, y: number) => number): ViewLink {
    const geom = grid(9, size, depth);
    const tris = delaunay(grid(9, size).pts);
    const ctx = { frame: { w: W, h: W, pxPerMm: 5 }, anatomy: { regions } } as unknown as MeasureContext;
    return { geom, cos: facing(geom, tris), ctx, mask: new Uint8Array(W * W).fill(1) };
  }
  const tris = delaunay(grid(9, size).pts);
  const spot = (x: number, y: number, strength: number): Spot => ({ x, y, r: 6, tone: 'red', strength, region: 'cheekL' as V5Region });

  it('confirms a spot both photos found, at the mean strength', () => {
    const { spots, diagnostics } = fuseSpots([view(), view()], [[spot(50, 50, 1.6)], [spot(52, 49, 2.0)]], tris);
    assert.equal(spots.length, 1);
    assert.ok(Math.abs(spots[0].strength - 1.8) < 1e-9);
    assert.equal(diagnostics.spotsConfirmed, 1);
  });

  it('drops a faint spot the other photo saw clearly but did not find', () => {
    const { spots } = fuseSpots([view(), view()], [[spot(50, 50, 1.4)], []], tris);
    assert.equal(spots.length, 0);
  });

  it('keeps a clear spot found once, at a lower strength', () => {
    const { spots } = fuseSpots([view(), view()], [[spot(50, 50, 3)], []], tris);
    assert.equal(spots.length, 1);
    assert.equal(spots[0].strength, 2);
  });

  it('adds a spot only a side photo found', () => {
    const { spots, diagnostics } = fuseSpots([view(), view()], [[], [spot(30, 60, 2.6)]], tris);
    assert.equal(diagnostics.spotsAdded, 1);
    assert.equal(spots.length, 1);
    assert.equal(spots[0].region, 'cheekL');
  });

  it('keeps a front spot unchanged where the side photo saw the skin too obliquely', () => {
    // Depth rising 2 per pixel: cos ≈ 0.45 < 0.5, so the side photo is no evidence either way.
    const { spots } = fuseSpots([view(), view((x) => 2 * x)], [[spot(50, 50, 1.4)], []], tris);
    assert.equal(spots.length, 1);
    assert.equal(spots[0].strength, 1.4);
  });
});

describe('face guide (live face scan)', () => {
  /** Landmarks with the face outline as an ellipse at (cx, cy), `h` tall, in frame pixels. */
  function face(cx: number, cy: number, h: number): Float32Array {
    const p = new Float32Array(478 * 3);
    FACE_OVAL.forEach((i, k) => {
      const a = (k / FACE_OVAL.length) * 2 * Math.PI;
      p[i * 3] = cx + 0.37 * h * Math.sin(a);
      p[i * 3 + 1] = cy - 0.5 * h * Math.cos(a);
    });
    return p;
  }
  const W = 270;
  const H = 480;
  const view = coverTransform(W, H, 270, 480, true);
  const oval = ovalFor(270, 480);
  const reading = (over: Partial<FaceReading> & { h?: number; cx?: number } = {}): FaceReading => ({
    faces: 1,
    points: face(over.cx ?? oval.cx, oval.cy, over.h ?? 0.85 * 2 * oval.ry),
    pose: { yaw: 0, pitch: 0, roll: 0 },
    expression: { smile: 0.1, mouthOpen: 0, eyeOpen: 0.3 },
    iod: 60,
    brightness: 140,
    clipped: 0,
    evenness: 1.1,
    ...over,
  });

  it('maps the camera frame onto the mirrored viewfinder', () => {
    const t = coverTransform(640, 480, 300, 600, true);
    const [x, y] = toView(t, 320, 240);
    assert.ok(Math.abs(x - 150) < 1e-9 && Math.abs(y - 300) < 1e-9);
    const [lx] = toView(t, 0, 240);
    assert.ok(lx > 150, 'the frame’s left edge shows on the right');
  });

  it('asks for one change at a time, then says the photo can be taken', () => {
    assert.equal(judge('front', null, view, oval), 'no_face');
    assert.equal(judge('front', reading({ faces: 2 }), view, oval), 'one_face');
    assert.equal(judge('front', reading({ h: 0.5 * 2 * oval.ry }), view, oval), 'closer');
    assert.equal(judge('front', reading({ h: 1.2 * 2 * oval.ry }), view, oval), 'back');
    assert.equal(judge('front', reading({ cx: oval.cx + 0.5 * oval.rx }), view, oval), 'centre');
    assert.equal(judge('front', reading({ brightness: 40 }), view, oval), 'dark');
    assert.equal(judge('front', reading({ pose: { yaw: 20, pitch: 0, roll: 0 } }), view, oval), 'straight');
    assert.equal(judge('front', reading({ evenness: 2 }), view, oval), 'uneven');
    assert.equal(judge('front', reading({ expression: { smile: 0.9, mouthOpen: 0, eyeOpen: 0.3 } }), view, oval), 'relax');
    assert.equal(judge('front', reading(), view, oval), 'ok');
  });

  it('asks for a turn the server will accept, in the right direction', () => {
    const turned = (yaw: number) => reading({ pose: { yaw, pitch: 0, roll: 0 } });
    assert.equal(judge('left', turned(0), view, oval, 0.1), 'turn_left');
    assert.equal(judge('left', turned(-30), view, oval, 0.1), 'turn_left');
    assert.equal(judge('left', turned(30), view, oval, 0.1), 'ok');
    assert.equal(judge('left', turned(50), view, oval, 0.1), 'turn_less');
    assert.equal(judge('right', turned(-30), view, oval, 0.1), 'ok');
    assert.equal(judge('right', turned(30), view, oval, 0.1), 'turn_right');
    // Inside the range the server accepts (multiview.ts: 18–55°).
    assert.ok(TURN_MIN >= 18 && TURN_MAX <= 55);
    // The expression must stay as in the front photo.
    assert.equal(judge('left', reading({ pose: { yaw: 30, pitch: 0, roll: 0 }, expression: { smile: 0.9, mouthOpen: 0, eyeOpen: 0.3 } }), view, oval, 0.1), 'relax');
  });

  it('crops a square around the face, inside the frame', () => {
    const p = face(400, 600, 300);
    const box = faceBox(p);
    const c = cropFor(p, 1080, 1920);
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.size <= 1080 && c.y + c.size <= 1920);
    assert.ok(c.x <= box.x0 && c.y <= box.y0 && c.x + c.size >= box.x1 && c.y + c.size >= box.y1);
    assert.ok(c.size * c.scale <= 1600);
  });
});

const SAMPLE = path.join(process.cwd(), 'test-data', 'reference', 'kim.jpg');

describe('v5.5 with real photos', () => {
  it('leaves out an unusable side photo and gives exactly the one-photo result', { skip: !existsSync(SAMPLE) && 'reference photo not present' }, async () => {
    const OPTIONS = { maxInputPixels: 40e6, maxSide: 2560 };
    const front = readFileSync(SAMPLE);
    const blank = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#a0a0a0' } }).jpeg().toBuffer();
    const single = await analyzeDetailedV5(front, { ...OPTIONS, deadline: Date.now() + 60_000 });
    // The same front photo as a "side" is not turned, so it is left out too.
    const withSides = await analyzeDetailedV5(front, { ...OPTIONS, deadline: Date.now() + 60_000, sides: [blank, front] });
    assert.deepEqual(withSides.views.used, []);
    assert.deepEqual(withSides.views.dropped, ['no_face', 'angle']);
    assert.deepEqual(withSides.measurements, single.measurements);
    assert.equal(withSides.result.views?.photos, 1);
    assert.deepEqual(
      Object.fromEntries(Object.entries(withSides.result.analysis).map(([k, m]) => [k, m.score])),
      Object.fromEntries(Object.entries(single.result.analysis).map(([k, m]) => [k, m.score])),
    );
  });
});
