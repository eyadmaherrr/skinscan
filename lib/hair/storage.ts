import { promises as fs } from 'node:fs';
import path from 'node:path';
import { del, get, put } from '@vercel/blob';

/**
 * Private storage for hair images. Production: a private Vercel Blob store
 * (HAIR_BLOB_READ_WRITE_TOKEN). Development only: a local folder
 * (HAIR_LOCAL_MEDIA_DIR), never used when NODE_ENV is production.
 *
 * Files are only ever served through /api/hair/media, which checks who is
 * asking. Paths contain random ids only — no names or phone numbers.
 */

const PATH_PATTERN = /^hair\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[a-z0-9-]{1,40}\.(jpg|png|webp)$/;

export function isStoragePath(value: string): boolean {
  return PATH_PATTERN.test(value);
}

export function storagePath(patientId: string, imageId: string, name: string, ext: 'jpg' | 'png' | 'webp'): string {
  const p = `hair/${patientId}/${imageId}/${name}.${ext}`;
  if (!isStoragePath(p)) throw new Error('Invalid storage path.');
  return p;
}

function blobToken(): string | null {
  return process.env.HAIR_BLOB_READ_WRITE_TOKEN?.trim() || null;
}

function localDir(): string | null {
  if (process.env.NODE_ENV === 'production') return null;
  return process.env.HAIR_LOCAL_MEDIA_DIR?.trim() || null;
}

export function storageConfigured(): boolean {
  return Boolean(blobToken() || localDir());
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super('Hair image storage is not configured.');
  }
}

// The local folder is for development only (never used in production), so
// these dynamic paths are kept out of the build's file tracing: otherwise the
// whole project would be bundled with the hair API routes.
function localFile(p: string): string {
  const dir = localDir()!;
  const full = path.resolve(/*turbopackIgnore: true*/ dir, p);
  if (!full.startsWith(path.resolve(/*turbopackIgnore: true*/ dir) + path.sep)) throw new Error('Invalid storage path.');
  return full;
}

export async function putFile(p: string, bytes: Buffer, contentType: string): Promise<void> {
  if (!isStoragePath(p)) throw new Error('Invalid storage path.');
  const token = blobToken();
  if (token) {
    await put(p, bytes, { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType, token });
    return;
  }
  if (localDir()) {
    const file = localFile(p);
    await fs.mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    await fs.writeFile(/*turbopackIgnore: true*/ file, bytes, { flag: 'wx' });
    return;
  }
  throw new StorageNotConfiguredError();
}

export async function readFile(p: string): Promise<Buffer | null> {
  if (!isStoragePath(p)) return null;
  const token = blobToken();
  if (token) {
    const file = await get(p, { access: 'private', token });
    if (!file || file.statusCode !== 200 || !file.stream) return null;
    return Buffer.from(await new Response(file.stream).arrayBuffer());
  }
  if (localDir()) {
    try {
      return await fs.readFile(/*turbopackIgnore: true*/ localFile(p));
    } catch {
      return null;
    }
  }
  throw new StorageNotConfiguredError();
}

/** Used only when an upload fails half-way (no stored image row points at the files yet). */
export async function removeFiles(paths: string[]): Promise<void> {
  const valid = paths.filter(isStoragePath);
  if (!valid.length) return;
  const token = blobToken();
  if (token) {
    await del(valid, { token }).catch(() => {});
    return;
  }
  if (localDir()) {
    await Promise.all(valid.map((p) => fs.rm(/*turbopackIgnore: true*/ localFile(p), { force: true }).catch(() => {})));
  }
}

export function contentTypeOf(p: string): string {
  return p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
}
