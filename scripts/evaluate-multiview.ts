/**
 * Evaluation of the v5.5 guided face scan (front + side photos), see
 * docs/TESTING.md §3c.
 *
 * Real side photos of the reference subjects do not exist, so side views are
 * synthesised: the front photo's own Face Mesh (478 points with depth) is
 * rotated about the vertical axis and the photo is re-projected triangle by
 * triangle (far triangles first, hidden ones dropped). That tests the
 * mechanics — side photos accepted, views linked, spots matched, results
 * combined — and stability, but not real-world accuracy: a synthetic side
 * view holds no skin detail the front photo did not have.
 *
 *   npx tsx scripts/evaluate-multiview.ts [--only id1,id2] [--angle 40]
 *
 * Reports to test-data/eval/report-v55.json and prints a summary.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { addRedSpots, jpeg, meshOf, OPTIONS, rawOf, toLin, toSrgb, turnFace, type Raw } from './evaluate-multiview-lib';
import { METRIC_KEYS, type MetricKey } from '../lib/skin-analysis/types';
import { analyzeDetailedV5 } from '../lib/vision-v5';
import { ScanError } from '../lib/vision-v5/errors';

const REF = path.join(process.cwd(), 'test-data', 'reference');
const OUT = path.join(process.cwd(), 'test-data', 'eval');
const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const ONLY = arg('--only')?.split(',');
const ANGLE = Number(arg("--angle") ?? 40);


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
function gaussian(rand: () => number) {
  const u = Math.max(1e-9, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// ---------------------------------------------------------------- variants applied to each photo

type Perturb = (img: Raw, seed: number) => Promise<Buffer>;
const PERTURB: Record<string, Perturb> = {
  reencode_q80: (img) => jpeg(img, 80),
  noise_mild: (img, seed) => {
    const rand = prng(seed);
    const out = Buffer.alloc(img.data.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(img.data[i] + 4 * gaussian(rand))));
    return jpeg({ ...img, data: out });
  },
  dark_mild: (img) => {
    const out = Buffer.alloc(img.data.length);
    for (let i = 0; i < out.length; i++) out[i] = toSrgb(toLin(img.data[i]) * 0.4);
    return jpeg({ ...img, data: out });
  },
};


// ---------------------------------------------------------------- runs

interface Run {
  ok: boolean;
  error?: string;
  scores?: Record<MetricKey, number | null>;
  raw?: Record<MetricKey, number | null>;
  used?: string[];
  dropped?: string[];
  diag?: Record<string, number>;
  spots?: number | null;
  ms: number;
}

async function run(front: Buffer, sides?: Buffer[]): Promise<Run> {
  const t = Date.now();
  try {
    const d = await analyzeDetailedV5(front, { ...OPTIONS, deadline: Date.now() + 120_000, sides });
    return {
      ok: true,
      scores: Object.fromEntries(METRIC_KEYS.map((k) => [k, d.result.analysis[k].score])) as Record<MetricKey, number | null>,
      raw: Object.fromEntries(d.measurements.map((m) => [m.key, m.raw])) as Record<MetricKey, number | null>,
      used: d.views.used,
      dropped: d.views.dropped,
      diag: d.views.diagnostics,
      spots: d.result.acne?.lesionCandidateCount ?? null,
      ms: Date.now() - t,
    };
  } catch (e) {
    return { ok: false, error: e instanceof ScanError ? `${e.code}:${e.issues.map((i) => i.code).join(',')}` : String(e), ms: Date.now() - t };
  }
}

const diff = (a: Run, b: Run, k: MetricKey) => {
  const x = a.scores?.[k];
  const y = b.scores?.[k];
  return x == null || y == null ? null : Math.abs(x - y);
};

async function main() {
  const all = (await readdir(REF)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
  // evaluate.ts numbers subjects S1… in this order; its v5.0 report is the regression baseline.
  const label = new Map(all.map((f, i) => [path.parse(f).name, `S${i + 1}`]));
  const files = all.filter((f) => !ONLY || ONLY.includes(path.parse(f).name));
  const baselinePath = path.join(OUT, 'report-v5.json');
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8').catch(() => '{}'));
  const report: Record<string, unknown> = {};
  const lines: string[] = [];
  const stab: Record<string, { single: number[]; multi: number[] }> = {};

  for (const file of files) {
    const id = path.parse(file).name;
    const buffer = await readFile(path.join(REF, file));
    const single = await run(buffer);
    if (!single.ok) {
      lines.push(`${id}: front rejected (${single.error}) — skipped`);
      report[id] = { single };
      continue;
    }
    // Regression: one photo must give v5.0's raw values exactly.
    const base = baseline?.[label.get(id)!]?.original;
    const regression = base?.scores
      ? METRIC_KEYS.every((k) => {
          const a = base.raw?.[k] ?? null;
          const b = single.raw?.[k] ?? null;
          return base.scores[k] === single.scores?.[k] && (a === null ? b === null : b !== null && Math.abs(a - b) < 0.0015);
        })
      : null;

    const img = await rawOf(buffer);
    const points = await meshOf(buffer);
    const makeSides = async (src: Raw) => Promise.all([ANGLE, -ANGLE].map(async (a) => jpeg(await turnFace(src, points, a))));
    const sides = await makeSides(img);
    const multi = await run(buffer, sides);

    // Spot check: red spots painted on the front photo, carried into the side views.
    const detailed = await analyzeDetailedV5(buffer, { ...OPTIONS, deadline: Date.now() + 60_000 });
    const spotted = addRedSpots(img, detailed);
    const spottedFront = await jpeg(spotted);
    const spotSingle = await run(spottedFront);
    const spotMulti = await run(spottedFront, await makeSides(spotted));

    // Stability: the same harmless change applied independently to each photo.
    const perturbed: Record<string, { single: Run; multi: Run }> = {};
    for (const [name, f] of Object.entries(PERTURB)) {
      const pf = await f(img, 11);
      const sidesRaw = await Promise.all(sides.map(rawOf));
      const ps = await Promise.all(sidesRaw.map((s, i) => f(s, 23 + i)));
      perturbed[name] = { single: await run(pf), multi: await run(pf, ps) };
      for (const k of METRIC_KEYS) {
        const key = `${name}:${k}`;
        stab[key] ??= { single: [], multi: [] };
        const ds = diff(perturbed[name].single, single, k);
        const dm = diff(perturbed[name].multi, multi, k);
        if (ds !== null && dm !== null) {
          stab[key].single.push(ds);
          stab[key].multi.push(dm);
        }
      }
    }

    report[id] = { single, multi, regression, spotSingle, spotMulti, perturbed };
    const gains = Object.entries(multi.diag ?? {})
      .filter(([k]) => k.includes('_gain_'))
      .map(([k, v]) => `${k.replace('_gain_', ' ')} ${v === null || Number.isNaN(v) ? 'left out' : v.toFixed(2)}`)
      .join(', ');
    const fmt = (r: Run) => METRIC_KEYS.map((k) => `${k.slice(0, 4)} ${r.scores?.[k] ?? '—'}`).join(', ');
    lines.push(
      `${label.get(id)} ${id}: regression ${regression === null ? 'n/a' : regression ? 'identical' : 'DIFFERS'}; sides used ${multi.used?.join('+') || 'none'}${multi.dropped?.length ? ` (dropped ${multi.dropped.join(',')})` : ''}; yaw ${Object.entries(multi.diag ?? {})
        .filter(([k]) => k.startsWith('yaw_'))
        .map(([k, v]) => `${k.slice(4)} ${v.toFixed(0)}°`)
        .join(' ')}`,
      `   single: ${fmt(single)} | ${single.ms} ms`,
      `   multi:  ${fmt(multi)} | ${multi.ms} ms | spots ${single.spots}→${multi.spots} (confirmed ${multi.diag?.spotsConfirmed ?? 0}, dropped ${multi.diag?.spotsUnconfirmed ?? 0}, added ${multi.diag?.spotsAdded ?? 0})`,
      `   side photos tied to the front: ${gains || '—'}`,
      `   red spots: blemishes +${(spotSingle.scores?.blemishes ?? NaN) - (single.scores?.blemishes ?? NaN)} single, +${(spotMulti.scores?.blemishes ?? NaN) - (multi.scores?.blemishes ?? NaN)} multi`,
    );
    console.log(lines.slice(-5).join('\n'));
  }

  lines.push('', 'Stability (mean / max absolute score change; single photo vs three photos):');
  for (const [key, v] of Object.entries(stab)) {
    if (!v.single.length) continue;
    const mean = (a: number[]) => (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1);
    lines.push(`  ${key.padEnd(28)} single ${mean(v.single)} / ${Math.max(...v.single)}   multi ${mean(v.multi)} / ${Math.max(...v.multi)}   (n=${v.single.length})`);
  }
  console.log(lines.slice(lines.indexOf('Stability (mean / max absolute score change; single photo vs three photos):') - 1).join('\n'));
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'report-v55.json'), JSON.stringify({ angle: ANGLE, photos: report }, null, 2));
  await writeFile(path.join(OUT, 'run-v55.log'), lines.join('\n'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
