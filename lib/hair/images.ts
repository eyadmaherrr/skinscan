import { createHash } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { badRequest, HairHttpError } from './http';

/**
 * Image intake for every capture source (upload, browser camera, phone
 * session, future device adapters): validate, keep the original bytes,
 * and make the processed copy and thumbnail the rest of the module uses.
 * The AI engine only ever sees the processed copy (standardInput()).
 */

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const MIN_SIDE = 200;
export const PROCESSED_SIDE = 2048;
const THUMB_SIDE = 480;

const FORMATS = { jpeg: 'jpg', png: 'png', webp: 'webp' } as const;
type Format = keyof typeof FORMATS;

/** Crop as fractions (0–1) of the original after EXIF orientation and the chosen rotation. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IntakeResult {
  format: Format;
  ext: 'jpg' | 'png' | 'webp';
  contentType: string;
  original: Buffer;
  sha256: string;
}

/** Checks the real format by decoding the header, not the file name or the browser's claim. */
export async function validateOriginal(bytes: Buffer): Promise<IntakeResult> {
  if (bytes.length === 0) throw badRequest('The file is empty.');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new HairHttpError(413, 'too_large', 'Images must be 15 MB or smaller.');
  let meta: Metadata;
  try {
    meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw badRequest('This file is not a readable JPEG, PNG or WebP image.', 'invalid_image');
  }
  const format = meta.format as string;
  if (!(format in FORMATS)) throw badRequest('Only JPEG, PNG and WebP images are accepted.', 'invalid_image');
  if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_SIDE) {
    throw badRequest(`The image is too small (at least ${MIN_SIDE} px on each side).`, 'invalid_image');
  }
  if (meta.pages && meta.pages > 1) throw badRequest('Animated images are not accepted.', 'invalid_image');
  const f = format as Format;
  return {
    format: f,
    ext: FORMATS[f],
    contentType: `image/${f}`,
    original: bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

/**
 * Processed copy: camera orientation applied, then the doctor's rotation and
 * crop (on the oriented original), at most 2048 px, sRGB JPEG, all metadata
 * (EXIF, GPS, device serials) removed. Thumbnail likewise at 480 px.
 */
export async function processImage(original: Buffer, rotation: 0 | 90 | 180 | 270 = 0, crop: Crop | null = null) {
  let pipeline = sharp(original, { limitInputPixels: MAX_PIXELS }).rotate(); // EXIF orientation
  if (crop || rotation) {
    // Rotate first, then crop in the rotated frame: the doctor draws the crop
    // on the turned image, exactly as shown in the editor.
    // (sharp allows one rotate per pipeline: EXIF first, then the doctor's turn.)
    const upright = await pipeline.toBuffer();
    const oriented = await sharp(upright, { limitInputPixels: MAX_PIXELS }).rotate(rotation).toBuffer({ resolveWithObject: true });
    pipeline = sharp(oriented.data, { limitInputPixels: MAX_PIXELS });
    if (crop) {
      const W = oriented.info.width;
      const H = oriented.info.height;
      const x = clampInt(crop.x * W, 0, W - 1);
      const y = clampInt(crop.y * H, 0, H - 1);
      const w = clampInt(crop.w * W, 1, W - x);
      const h = clampInt(crop.h * H, 1, H - y);
      if (w < MIN_SIDE || h < MIN_SIDE) throw badRequest('The crop is too small.');
      pipeline = pipeline.extract({ left: x, top: y, width: w, height: h });
    }
  }
  const processed = await pipeline
    .resize({ width: PROCESSED_SIDE, height: PROCESSED_SIDE, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const thumb = await sharp(processed.data)
    .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return { processed: processed.data, width: processed.info.width, height: processed.info.height, thumb };
}

/** The engine's StandardImage from a stored processed copy. */
export async function standardInput(processed: Buffer) {
  const { data, info } = await sharp(processed).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgb: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.round(Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo)));
}
