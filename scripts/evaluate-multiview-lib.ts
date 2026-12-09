/**
 * Synthetic side views for the v5.5 evaluation (scripts/evaluate-multiview.ts):
 * the front photo's own Face Mesh, turned about the vertical axis and
 * re-projected triangle by triangle.
 */
import sharp from 'sharp';
import { decodePhoto } from '../lib/vision-v5/decode';
import { detectFaces, faceMesh } from '../lib/vision-v5/face-models';
import { delaunay } from '../lib/vision-v5/mesh-map';
import type { DetailedAnalysisV5 } from '../lib/vision-v5';

export interface Raw {
  data: Buffer;
  width: number;
  height: number;
}

export const toLin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
export const toSrgb = (l: number) => {
  const c = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(Math.max(0, l), 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
};

export const OPTIONS = { maxInputPixels: 40e6, maxSide: 2560 };

export const jpeg = (img: Raw, quality = 92) => sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } }).jpeg({ quality }).toBuffer();

export async function rawOf(buffer: Buffer): Promise<Raw> {
  // As the engine decodes it (orientation applied, at most maxSide), so landmark coordinates match.
  const { data, info } = await sharp(buffer)
    .rotate()
    .resize({ width: OPTIONS.maxSide, height: OPTIONS.maxSide, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** The front photo's 478 landmarks (decoded-photo pixels, with depth). */
export async function meshOf(buffer: Buffer): Promise<Float32Array> {
  const photo = await decodePhoto(buffer, OPTIONS);
  const dets = await detectFaces(photo);
  if (!dets.length) throw new Error('no face');
  return (await faceMesh(photo, dets[0])).points;
}

export async function makeSide(buffer: Buffer, degrees: number): Promise<Buffer> {
  return jpeg(await turnFace(await rawOf(buffer), await meshOf(buffer), degrees));
}


/** Re-project the face, turned by `degrees` about the vertical axis through the face centre. */
/**
 * The photo with the head turned by `degrees` about the vertical axis.
 *
 * The head (hair, ears, sides) is modelled as a vertical cylinder through
 * the face's width, so its outline stays put while the surface slides round
 * (the far side compresses, the near side widens, the back is not shown);
 * the face inside the landmark hull is then re-projected exactly from the
 * Face Mesh's own 3D points, far triangles first, hidden ones dropped. Below
 * the chin the turn fades out over the neck. Positive degrees turn the
 * face toward image-left, so its image-right side faces the camera (negative
 * yaw in geometry.ts's convention).
 */
export async function turnFace(img: Raw, points: Float32Array, degrees: number): Promise<Raw> {
  const n = points.length / 3;
  const W = img.width;
  const H = img.height;
  const pts2 = new Float32Array(n * 2);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    pts2[i * 2] = points[i * 3];
    pts2[i * 2 + 1] = points[i * 3 + 1];
    minX = Math.min(minX, points[i * 3]);
    maxX = Math.max(maxX, points[i * 3]);
    minY = Math.min(minY, points[i * 3 + 1]);
    maxY = Math.max(maxY, points[i * 3 + 1]);
  }
  const cx = (minX + maxX) / 2;
  const R = ((maxX - minX) / 2) * 1.12;
  const faceH = maxY - minY;
  // Axis depth: where the face surface best fits the cylinder's front.
  const fits: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = points[i * 3] - cx;
    if (Math.abs(dx) < R * 0.9) fits.push(points[i * 3 + 2] + Math.sqrt(R * R - dx * dx));
  }
  fits.sort((p, q) => p - q);
  const cz = fits[Math.floor(fits.length / 2)];
  const theta = (degrees * Math.PI) / 180;
  // The head spans from about half a face height above the mesh top to the chin; the turn fades out above it and down the neck.
  const headTop = minY - 0.5 * faceH;
  const turnAt = (y: number) => {
    const below = (y - maxY) / (0.35 * faceH);
    const above = (headTop - y) / (0.1 * faceH);
    const fade = (t: number) => (t <= 0 ? 1 : t >= 1 ? 0 : 1 - t);
    return theta * fade(below) * fade(above);
  };

  const src = img.data;
  const sample = (x: number, y: number, c: number) => {
    const fx = Math.min(Math.max(x - 0.5, 0), W - 1);
    const fy = Math.min(Math.max(y - 0.5, 0), H - 1);
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const jx = Math.min(ix + 1, W - 1);
    const jy = Math.min(iy + 1, H - 1);
    const ax = fx - ix;
    const ay = fy - iy;
    return (src[(iy * W + ix) * 3 + c] * (1 - ax) + src[(iy * W + jx) * 3 + c] * ax) * (1 - ay) + (src[(jy * W + ix) * 3 + c] * (1 - ax) + src[(jy * W + jx) * 3 + c] * ax) * ay;
  };

  // 1. The head as a cylinder. The back of the head, which comes into view
  //    at the far edge, gets the hair colour above the forehead (smearing
  //    the outline instead would draw streaks the texture measurement reads).
  const hair = [0, 0, 0];
  {
    let count = 0;
    const y0 = Math.max(0, Math.round(minY - 0.25 * faceH));
    for (let y = Math.max(0, y0 - 4); y <= y0 + 4 && y < H; y++) {
      for (let x = Math.round(cx - 0.2 * R); x <= Math.round(cx + 0.2 * R); x++) {
        const o = (y * W + x) * 3;
        for (let c = 0; c < 3; c++) hair[c] += src[o + c];
        count++;
      }
    }
    for (let c = 0; c < 3; c++) hair[c] /= Math.max(1, count);
  }
  const out = Buffer.from(src);
  for (let y = 0; y < H; y++) {
    const th = turnAt(y + 0.5);
    if (th === 0) continue;
    for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(W, Math.ceil(cx + R)); x++) {
      const dx = (x + 0.5 - cx) / R;
      if (Math.abs(dx) >= 1) continue;
      // A surface point at angle φ (dx = R sin φ) is seen at φ − θ after the turn.
      const phi = Math.asin(dx) + th;
      const o = (y * W + x) * 3;
      if (Math.abs(phi) >= Math.PI / 2 - 0.02) {
        for (let c = 0; c < 3; c++) out[o + c] = Math.round(hair[c]);
        continue;
      }
      const sx = cx + R * Math.sin(phi);
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(sample(sx, y + 0.5, c));
    }
  }

  // 2. The face from its own mesh.
  const tris = delaunay(pts2);
  const X = new Float32Array(n);
  const Z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dx = points[i * 3] - cx;
    const dz = points[i * 3 + 2] - cz;
    // Same convention as the cylinder: X − cx = dx·cos θ − dz·sin θ with dz < 0 in front.
    X[i] = cx + dx * Math.cos(theta) + dz * Math.sin(theta);
    Z[i] = cz - dx * Math.sin(theta) + dz * Math.cos(theta);
  }
  const order = Array.from({ length: tris.length / 3 }, (_, k) => k).sort(
    (a, b) => Z[tris[b * 3]] + Z[tris[b * 3 + 1]] + Z[tris[b * 3 + 2]] - (Z[tris[a * 3]] + Z[tris[a * 3 + 1]] + Z[tris[a * 3 + 2]]),
  );
  for (const k of order) {
    const a = tris[k * 3];
    const b = tris[k * 3 + 1];
    const c = tris[k * 3 + 2];
    const ax = X[a];
    const ay = pts2[a * 2 + 1];
    const bx = X[b];
    const by = pts2[b * 2 + 1];
    const qx = X[c];
    const qy = pts2[c * 2 + 1];
    const area = (bx - ax) * (qy - ay) - (qx - ax) * (by - ay);
    if (area <= 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx)));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, qx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy)));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, qy)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const u = ((by - qy) * (px - qx) + (qx - bx) * (py - qy)) / area;
        const v = ((qy - ay) * (px - qx) + (ax - qx) * (py - qy)) / area;
        const w = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
        const sx = u * pts2[a * 2] + v * pts2[b * 2] + w * pts2[c * 2];
        const sy = u * pts2[a * 2 + 1] + v * pts2[b * 2 + 1] + w * pts2[c * 2 + 1];
        const o = (y * W + x) * 3;
        for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.round(sample(sx, sy, ch));
      }
    }
  }
  return { data: out, width: W, height: H };
}


/** Six red 3 mm spots on the cheeks, painted on the front photo before the side views are made. */
export function addRedSpots(img: Raw, d: DetailedAnalysisV5): Raw {
  const mmPx = d.face.sourceIod / 63;
  const centre = (region: string) => {
    const pts = d.result.regions.find((r) => r.region === region)!.points;
    return [(pts.reduce((s, p) => s + p[0], 0) / pts.length) * img.width, (pts.reduce((s, p) => s + p[1], 0) / pts.length) * img.height];
  };
  const [lx, ly] = centre('cheekL');
  const [rx, ry] = centre('cheekR');
  const s = 6 * mmPx;
  const disks = [
    [lx - s, ly - s],
    [lx + s, ly],
    [lx, ly + s],
    [rx + s, ry - s],
    [rx - s, ry],
    [rx, ry + s],
  ];
  const radius = 1.6 * mmPx;
  const factor = [0.95, 0.62, 0.66];
  const out = Buffer.from(img.data);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let wgt = 0;
      for (const [cx, cy] of disks) {
        const dd = Math.hypot(x - cx, y - cy) / radius;
        wgt = Math.max(wgt, dd >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * dd));
      }
      if (!wgt) continue;
      const i = (y * img.width + x) * 3;
      for (let c = 0; c < 3; c++) out[i + c] = toSrgb(toLin(img.data[i + c]) * (1 - wgt + wgt * factor[c]));
    }
  }
  return { ...img, data: out };
}
