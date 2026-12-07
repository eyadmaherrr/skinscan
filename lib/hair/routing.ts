import type { NextResponse } from 'next/server';
import { badRequest, HairHttpError } from './http';
import { MAX_UPLOAD_BYTES } from './images';
import type { ImageMeta } from './repo/assessments';
import { isRegion } from './regions';
import { isToken } from './tokens';
import { int, num, optionalId, text, timestamp } from './validate';

/** Cookie names. Both httpOnly; neither is a login. */
export const TRACK_COOKIE = 'hair_track';
export const DEVICE_COOKIE = 'hair_device';

export type Params<K extends string> = { params: Promise<Record<K, string>> };

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      const value = decodeURIComponent(part.slice(i + 1).trim());
      return isToken(value) ? value : null;
    }
  }
  return null;
}

export function setCookie(response: NextResponse, request: Request, name: string, value: string, maxAgeSeconds: number) {
  response.cookies.set(name, value, {
    httpOnly: true,
    secure: new URL(request.url).protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSeconds,
  });
}

export function origin(request: Request): string {
  return new URL(request.url).origin;
}

export function locale(value: unknown): 'en' | 'ar' {
  return value === 'ar' ? 'ar' : 'en';
}

/** Reads a multipart upload: the file plus the image details the doctor gave. */
export async function readUpload(request: Request): Promise<{ bytes: Buffer; fields: FormData }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_UPLOAD_BYTES + 256 * 1024) throw new HairHttpError(413, 'too_large', 'Images must be 15 MB or smaller.');
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest('Send the image as a form upload.');
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') throw badRequest('Choose an image to upload.');
  if (file.size > MAX_UPLOAD_BYTES) throw new HairHttpError(413, 'too_large', 'Images must be 15 MB or smaller.');
  return { bytes: Buffer.from(await file.arrayBuffer()), fields: form };
}

export function imageMetaFrom(fields: FormData): Omit<ImageMeta, 'source'> & { source: string } {
  const get = (k: string) => {
    const v = fields.get(k);
    return typeof v === 'string' && v !== '' ? v : null;
  };
  const region = get('region') ?? '';
  if (!isRegion(region)) throw badRequest('Choose the scalp region for this image.');
  let captureMeta: Record<string, string | number | boolean | null> = {};
  const rawMeta = get('captureMeta');
  if (rawMeta) {
    try {
      const parsed = JSON.parse(rawMeta) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed ?? {}).slice(0, 20)) {
        if (!/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k)) continue;
        if (typeof v === 'number' || typeof v === 'boolean' || v === null) captureMeta[k] = v;
        else if (typeof v === 'string') captureMeta[k] = v.slice(0, 120);
      }
    } catch {
      captureMeta = {};
    }
  }
  const source = get('source') ?? 'upload';
  if (!/^(upload|camera|phone|device:[a-z0-9-]{1,30})$/.test(source)) throw badRequest('Unknown capture source.');
  return {
    region,
    customRegion: text(get('customRegion'), 'custom region', 60),
    source,
    capturedAt: timestamp(get('capturedAt'), 'capture time'),
    fieldOfViewMm: num(get('fieldOfViewMm'), 'field of view', 1, 200),
    treatmentMonth: int(get('treatmentMonth'), 'treatment month', 0, 240),
    label: text(get('label'), 'label', 80),
    note: text(get('note'), 'note', 1000),
    captureMeta,
    replaces: optionalId(get('replaces'), 'image to replace'),
  };
}

/** Only known numeric/boolean view settings are kept (zoom, pan, rotation, overlays, mode). */
export function viewState(value: unknown): Record<string, unknown> {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ['zoom', 'panX', 'panY', 'rotateBefore', 'rotateAfter', 'split', 'opacity']) {
    if (typeof v[k] === 'number' && Number.isFinite(v[k])) out[k] = v[k];
  }
  for (const k of ['sync', 'overlays', 'difference']) if (typeof v[k] === 'boolean') out[k] = v[k];
  if (typeof v.mode === 'string' && ['side', 'slider', 'difference'].includes(v.mode)) out.mode = v.mode;
  return out;
}
