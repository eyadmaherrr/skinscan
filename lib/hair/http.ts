import { NextResponse } from 'next/server';
import { isSameOrigin } from '@/lib/auth';
import { getHairViewer, type HairViewer } from './auth';
import { HairNotConfiguredError } from './db';

/**
 * Route helpers for /api/hair/*: one JSON error shape, no caching, a
 * same-origin check on every write (the session cookie is shared across
 * the clinic's subdomains), and errors that never echo internals.
 */

export class HairHttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'invalid') => new HairHttpError(400, code, message);
export const notFound = () => new HairHttpError(404, 'not_found', 'Not found.');
export const forbidden = () => new HairHttpError(403, 'forbidden', 'You do not have access to this.');
export const conflict = (message: string, code = 'conflict') => new HairHttpError(409, code, message);

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

export function errorResponse(error: unknown) {
  if (error instanceof HairHttpError) {
    return json({ error: { code: error.code, message: error.message } }, error.status);
  }
  if (error instanceof HairNotConfiguredError) {
    return json({ error: { code: 'not_configured', message: 'Hair Analysis is not configured on this server.' } }, 503);
  }
  console.error(
    JSON.stringify({
      event: 'hair_api',
      outcome: 'error',
      // Message only (no stack with query parameters), never request data.
      message: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    }),
  );
  return json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } }, 500);
}

type Staff = Extract<HairViewer, { kind: 'staff' }>;

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function checkOrigin(request: Request) {
  if (WRITE.has(request.method) && !isSameOrigin(request)) throw forbidden();
}

/** For doctor/admin routes. */
export async function withStaff(request: Request, fn: (staff: Staff) => Promise<Response>, opts: { admin?: boolean } = {}) {
  try {
    checkOrigin(request);
    const viewer = await getHairViewer(request);
    if (viewer.kind === 'anonymous') {
      return json(
        { error: { code: viewer.unavailable ? 'auth_unavailable' : 'sign_in', message: 'Please sign in with your clinic account.' } },
        viewer.unavailable ? 503 : 401,
      );
    }
    if (viewer.kind !== 'staff' || (opts.admin && viewer.role !== 'admin')) throw forbidden();
    return await fn(viewer);
  } catch (error) {
    return errorResponse(error);
  }
}

/** For routes that any caller may reach (patients, tracking links, phone capture). */
export async function withAny(request: Request, fn: (viewer: HairViewer) => Promise<Response>) {
  try {
    checkOrigin(request);
    return await fn(await getHairViewer(request));
  } catch (error) {
    return errorResponse(error);
  }
}

/** For routes that need no session at all (capture device, tracking code); still origin-checked. */
export async function withPublic(request: Request, fn: () => Promise<Response>) {
  try {
    checkOrigin(request);
    return await fn();
  } catch (error) {
    return errorResponse(error);
  }
}

export async function readJson<T = Record<string, unknown>>(request: Request, maxBytes = 64 * 1024): Promise<T> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new HairHttpError(413, 'too_large', 'Request is too large.');
  const text = await request.text();
  if (text.length > maxBytes) throw new HairHttpError(413, 'too_large', 'Request is too large.');
  try {
    const value = JSON.parse(text || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as T;
  } catch {
    throw badRequest('Body must be a JSON object.');
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
}
