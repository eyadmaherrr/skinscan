/**
 * Synthetic trichoscopy-like images with known ground truth: a textured
 * scalp, dark hair shafts drawn anti-aliased at known widths, optional
 * follicular openings (dark dots), red patches and white scale flakes.
 * Deterministic (seeded) so tests are repeatable.
 */

export interface SynthHair {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  color?: [number, number, number];
}

export interface SynthOptions {
  width?: number;
  height?: number;
  scalp?: [number, number, number];
  noise?: number;
  hairs: SynthHair[];
  dots?: { x: number; y: number; r: number; color?: [number, number, number] }[];
  redPatch?: { x: number; y: number; r: number; strength: number };
  flakes?: { x: number; y: number; r: number }[];
  seed?: number;
}

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export function synthImage(opts: SynthOptions): { rgb: Uint8Array; width: number; height: number } {
  const w = opts.width ?? 800;
  const h = opts.height ?? 600;
  const [sr, sg, sb] = opts.scalp ?? [214, 172, 150];
  const rand = rng(opts.seed ?? 7);
  const noise = opts.noise ?? 4;
  const img = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Low-frequency skin texture + pixel noise.
      const tex = 3 * Math.sin(x / 23) * Math.cos(y / 31);
      const nz = (rand() - 0.5) * 2 * noise;
      const i = (y * w + x) * 3;
      img[i] = sr + tex + nz;
      img[i + 1] = sg + tex + nz;
      img[i + 2] = sb + tex + nz;
    }
  }
  if (opts.redPatch) {
    const { x: cx, y: cy, r, strength } = opts.redPatch;
    for (let y = Math.max(0, cy - r); y < Math.min(h, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x < Math.min(w, cx + r); x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d > 1) continue;
        const k = (1 - d) * strength;
        const i = (y * w + x) * 3;
        img[i] += 0.3 * k;
        img[i + 1] -= k;
        img[i + 2] -= 0.6 * k;
      }
    }
  }
  const paintDisc = (cx: number, cy: number, r: number, color: [number, number, number]) => {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const cov = Math.min(1, Math.max(0, r - Math.hypot(x - cx, y - cy) + 0.5));
        if (!cov) continue;
        const i = (y * w + x) * 3;
        for (let c = 0; c < 3; c++) img[i + c] = img[i + c] * (1 - cov) + color[c] * cov;
      }
    }
  };
  for (const f of opts.flakes ?? []) paintDisc(f.x, f.y, f.r, [246, 244, 238]);
  for (const d of opts.dots ?? []) paintDisc(d.x, d.y, d.r, d.color ?? [70, 50, 45]);
  for (const hair of opts.hairs) {
    const [hr, hg, hb] = hair.color ?? [55, 38, 30];
    const minX = Math.max(0, Math.floor(Math.min(hair.x0, hair.x1) - hair.width - 2));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(hair.x0, hair.x1) + hair.width + 2));
    const minY = Math.max(0, Math.floor(Math.min(hair.y0, hair.y1) - hair.width - 2));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(hair.y0, hair.y1) + hair.width + 2));
    const dx = hair.x1 - hair.x0;
    const dy = hair.y1 - hair.y0;
    const len2 = dx * dx + dy * dy;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = Math.max(0, Math.min(1, ((x - hair.x0) * dx + (y - hair.y0) * dy) / len2));
        const d = Math.hypot(x - (hair.x0 + t * dx), y - (hair.y0 + t * dy));
        const cov = Math.min(1, Math.max(0, hair.width / 2 - d + 0.5));
        if (!cov) continue;
        const i = (y * w + x) * 3;
        img[i] = img[i] * (1 - cov) + hr * cov;
        img[i + 1] = img[i + 1] * (1 - cov) + hg * cov;
        img[i + 2] = img[i + 2] * (1 - cov) + hb * cov;
      }
    }
  }
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < rgb.length; i++) rgb[i] = Math.max(0, Math.min(255, Math.round(img[i])));
  return { rgb, width: w, height: h };
}

/** Separable box blur on RGB (to make an out-of-focus copy). */
export function blurRgb(rgb: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  let src = Float32Array.from(rgb);
  for (let pass = 0; pass < 3; pass++) {
    const tmp = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -radius; k <= radius; k++) {
            const xx = Math.min(w - 1, Math.max(0, x + k));
            s += src[(y * w + xx) * 3 + c];
            n++;
          }
          tmp[(y * w + x) * 3 + c] = s / n;
        }
      }
    }
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -radius; k <= radius; k++) {
            const yy = Math.min(h - 1, Math.max(0, y + k));
            s += tmp[(yy * w + x) * 3 + c];
            n++;
          }
          out[(y * w + x) * 3 + c] = s / n;
        }
      }
    }
    src = out;
  }
  return Uint8Array.from(src, (v) => Math.round(v));
}

/** A typical frame: separate hairs of three widths, one crossing pair, one three-hair unit. */
export function standardScene(seed = 7) {
  const hairs: SynthHair[] = [
    // Thick (terminal-like), width 12
    { x0: 60, y0: 80, x1: 360, y1: 140, width: 12 },
    { x0: 420, y0: 60, x1: 740, y1: 120, width: 12 },
    { x0: 80, y0: 520, x1: 380, y1: 470, width: 12 },
    // Medium, width 8
    { x0: 450, y0: 500, x1: 740, y1: 540, width: 8 },
    { x0: 100, y0: 300, x1: 300, y1: 230, width: 8 },
    // Thin (vellus-like), width 4
    { x0: 460, y0: 220, x1: 700, y1: 250, width: 4 },
    { x0: 120, y0: 400, x1: 330, y1: 380, width: 4 },
    // Crossing pair (two hairs)
    { x0: 480, y0: 300, x1: 720, y1: 430, width: 10 },
    { x0: 480, y0: 430, x1: 720, y1: 300, width: 10 },
  ];
  // Three hairs fanning out of one opening at (400, 330)
  const ux = 400;
  const uy = 330;
  hairs.push(
    { x0: ux, y0: uy, x1: ux - 20, y1: uy - 150, width: 10 },
    { x0: ux, y0: uy, x1: ux + 10, y1: uy + 150, width: 10 },
    { x0: ux, y0: uy, x1: ux - 160, y1: uy + 40, width: 10 },
  );
  return {
    image: synthImage({ hairs, seed, dots: [{ x: ux, y: uy, r: 7 }, { x: 620, y: 180, r: 6 }, { x: 250, y: 180, r: 6 }] }),
    truth: { hairs: hairs.length, unit: { x: ux, y: uy, hairs: 3 }, widths: { thick: 12, medium: 8, thin: 4 } },
  };
}
