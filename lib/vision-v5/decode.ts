import sharp, { type Metadata } from 'sharp';
import { ScanError } from './errors';

/** 8-bit sRGB image, RGB interleaved. */
export interface Rgb8 {
  width: number;
  height: number;
  data: Uint8Array;
}

export type ImageKind = 'jpeg' | 'png' | 'webp';

export const SUPPORTED_MIME_TYPES: Record<string, ImageKind> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/pjpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Identify the format from its magic bytes (never from the file name or declared type). */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  const ascii = (o: number, n: number) => String.fromCharCode(...bytes.subarray(o, o + n));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  return null;
}

export interface DecodeOptions {
  maxInputPixels: number;
  /** Longest side after decoding; larger images are downscaled. */
  maxSide: number;
}

export interface DecodedImage extends Rgb8 {
  kind: ImageKind;
  /** JPEG quality estimate is not available from sharp; true when the source was a JPEG. */
  lossy: boolean;
}

/**
 * Safe decode: magic-byte check, pixel limit before decoding (decompression
 * bombs), EXIF orientation applied, colour profile converted to sRGB, alpha
 * flattened on white, metadata dropped, downscaled to `maxSide`.
 */
export async function decodePhoto(buffer: Buffer, options: DecodeOptions): Promise<DecodedImage> {
  const kind = sniffImage(buffer);
  if (!kind) throw new ScanError('unsupported_type');
  let meta: Metadata;
  try {
    meta = await sharp(buffer, { failOn: 'error', limitInputPixels: false }).metadata();
  } catch {
    throw new ScanError('image_unreadable');
  }
  if (!meta.width || !meta.height) throw new ScanError('image_unreadable');
  if (meta.width * meta.height > options.maxInputPixels) throw new ScanError('file_too_large');
  try {
    const { data, info } = await sharp(buffer, { failOn: 'error', limitInputPixels: options.maxInputPixels })
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: options.maxSide, height: options.maxSide, fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    let rgb: Uint8Array;
    if (info.channels === 3) rgb = new Uint8Array(data.buffer, data.byteOffset, data.length);
    else {
      rgb = new Uint8Array(info.width * info.height * 3);
      for (let i = 0, n = info.width * info.height; i < n; i++) {
        const o = i * info.channels;
        const g = data[o];
        rgb[i * 3] = info.channels >= 3 ? data[o] : g;
        rgb[i * 3 + 1] = info.channels >= 3 ? data[o + 1] : g;
        rgb[i * 3 + 2] = info.channels >= 3 ? data[o + 2] : g;
      }
    }
    return { width: info.width, height: info.height, data: rgb, kind, lossy: kind === 'jpeg' };
  } catch (error) {
    if (error instanceof ScanError) throw error;
    const message = error instanceof Error ? error.message : '';
    if (/pixel limit/i.test(message)) throw new ScanError('file_too_large');
    throw new ScanError('image_unreadable');
  }
}

/** Uniformly rescale an image with sharp (Lanczos, antialiased). */
export async function rescale(image: Rgb8, factor: number): Promise<Rgb8> {
  const width = Math.max(1, Math.round(image.width * factor));
  const height = Math.max(1, Math.round(image.height * factor));
  const { data, info } = await sharp(Buffer.from(image.data.buffer, image.data.byteOffset, image.data.length), {
    raw: { width: image.width, height: image.height, channels: 3 },
  })
    .resize(width, height, { kernel: 'lanczos3', fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}
