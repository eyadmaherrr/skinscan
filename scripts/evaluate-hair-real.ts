/**
 * Runs the hair engine on real microscope frames and draws what it found.
 *
 *   npx tsx scripts/evaluate-hair-real.ts <frames folder> [out folder] [--all]
 *
 * Frames come from a capture session (test-data/hair-scope/<session>/, git-
 * ignored: they are photos of a person's scalp and are never committed).
 * By default it keeps the sharpest frame of every 10 (frames.csv focus, else
 * measured here) whose focus is above the session's median, so a session of
 * 360 frames gives a few dozen distinct, usable views. Each frame goes
 * through the app's own processing (lib/hair/images.ts) so the engine sees
 * exactly what production would. Writes <out>/<frame>.png overlays and
 * <out>/summary.json, and prints a table.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { hairCvEngine } from '../lib/hair-ai/engine';
import type { HairAnalysisResult } from '../lib/hair-ai/types';
import { processImage, standardInput } from '../lib/hair/images';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const all = process.argv.includes('--all');
const src = args[0];
if (!src) {
  console.error('usage: npx tsx scripts/evaluate-hair-real.ts <frames folder> [out folder] [--all]');
  process.exit(1);
}
const out = args[1] ?? join(src, 'eval');
mkdirSync(out, { recursive: true });

async function focusOf(file: string): Promise<number> {
  const { data, info } = await sharp(file).greyscale().resize(200, 150, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let s = 0, s2 = 0, c = 0;
  for (let y = 1; y < info.height - 1; y++)
    for (let x = 1; x < info.width - 1; x++) {
      const i = y * info.width + x;
      const lap = 4 * data[i] - data[i - 1] - data[i + 1] - data[i - info.width] - data[i + info.width];
      s += lap; s2 += lap * lap; c++;
    }
  return s2 / c - (s / c) ** 2;
}

async function pickFrames(): Promise<{ file: string; focus: number }[]> {
  const files = readdirSync(src).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort();
  const csvPath = join(src, 'frames.csv');
  const fromCsv = new Map<string, number>();
  if (existsSync(csvPath)) {
    for (const line of readFileSync(csvPath, 'utf8').split('\n').slice(1)) {
      const [n, phase, focus] = line.split(',');
      if (n && phase) fromCsv.set(`${phase}_${n}`, Number(focus));
    }
  }
  const scored = [];
  for (const f of files) scored.push({ file: join(src, f), focus: fromCsv.get(basename(f).replace(/\.\w+$/, '')) ?? (await focusOf(join(src, f))) });
  if (all) return scored;
  const med = [...scored].map((s) => s.focus).sort((a, b) => a - b)[Math.floor(scored.length / 2)] ?? 0;
  const picked = [];
  for (let i = 0; i < scored.length; i += 10) {
    const best = scored.slice(i, i + 10).sort((a, b) => b.focus - a.focus)[0];
    if (best && best.focus > med) picked.push(best);
  }
  return picked;
}

function overlaySvg(r: HairAnalysisResult, w: number, h: number): string {
  const col = { thin: '#ff4fd8', intermediate: '#ffd400', thick: '#00e5ff' } as Record<string, string>;
  const parts: string[] = [];
  for (const d of r.detections) {
    const g = d.geometry;
    if (d.kind === 'shaft' && g.type === 'polyline') {
      parts.push(`<polyline fill="none" stroke="${col[String(d.attrs.category)] ?? '#ffffff'}" stroke-width="1.5" stroke-opacity="0.9" points="${g.points.map((p) => `${p.x},${p.y}`).join(' ')}"/>`);
    } else if (d.kind === 'follicle' && g.type === 'point') {
      parts.push(`<circle cx="${g.x}" cy="${g.y}" r="${Math.max(3, g.r)}" fill="none" stroke="${d.attrs.type === 'yellow' ? '#ffb000' : d.attrs.withHair ? '#3cff6e' : '#ff3030'}" stroke-width="1.5"/>`);
    } else if (d.kind === 'unit' && g.type === 'point') {
      parts.push(`<circle cx="${g.x}" cy="${g.y}" r="${Math.max(6, g.r)}" fill="none" stroke="#3cff6e" stroke-dasharray="3 2" stroke-width="2"/>`);
    } else if (d.kind === 'finding' && g.type === 'rect') {
      const c = d.attrs.finding === 'reduced_coverage' ? '#8a8aff' : '#ffffff';
      parts.push(`<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="4 3"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${parts.join('')}</svg>`;
}

const fmt = (r: HairAnalysisResult, key: string) => {
  const f = r.findings.find((x) => x.key === key);
  return f ? (f.value.value === null ? '–' : String(f.value.value)) : '';
};

(async () => {
  const frames = await pickFrames();
  console.log(`${frames.length} frames from ${src}`);
  const rows: Record<string, unknown>[] = [];
  for (const { file, focus } of frames) {
    const { processed, width, height } = await processImage(readFileSync(file));
    const std = await standardInput(processed);
    // Forced, so every frame shows what the engine would detect; the quality verdict is kept separately.
    const r = await hairCvEngine.analyze({ ...std, fieldOfViewMm: null }, { force: true });
    const fails = r.quality.checks.filter((c) => c.status !== 'pass').map((c) => `${c.key}:${c.status}(${c.value})`);
    const name = basename(file).replace(/\.\w+$/, '');
    await sharp(processed).composite([{ input: Buffer.from(overlaySvg(r, width, height)) }]).png().toFile(join(out, `${name}.png`));
    const row = {
      frame: name,
      focus: Math.round(focus),
      ok: !r.forced,
      q: r.quality.score,
      hairs: fmt(r, 'visible_hair_count'),
      cover: fmt(r, 'hair_coverage'),
      widthPx: fmt(r, 'shaft_thickness'),
      thin: fmt(r, 'thin_shaft_share'),
      units: fmt(r, 'follicular_units'),
      empty: fmt(r, 'openings_without_hair'),
      scale: fmt(r, 'scaling'),
      redness: fmt(r, 'scalp_redness'),
      ms: r.durationMs,
      issues: fails.join(' '),
    };
    rows.push(row);
    console.log(Object.values(row).join('\t'));
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(rows, null, 2));
})();
