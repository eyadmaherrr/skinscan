import { badRequest } from './http';
import { isUuid } from './tokens';

/** Small, strict readers for request fields. Every API input goes through one. */

export function text(value: unknown, field: string, max: number, opts: { required?: boolean } = {}): string | null {
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw badRequest(`${field} is required.`);
    return null;
  }
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`);
  // Strip control characters except newlines and tabs.
  const clean = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!clean) {
    if (opts.required) throw badRequest(`${field} is required.`);
    return null;
  }
  if (clean.length > max) throw badRequest(`${field} must be ${max} characters or fewer.`);
  return clean;
}

export function int(value: unknown, field: string, min: number, max: number, opts: { required?: boolean } = {}): number | null {
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw badRequest(`${field} is required.`);
    return null;
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${field} must be a whole number from ${min} to ${max}.`);
  return n;
}

export function num(value: unknown, field: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw badRequest(`${field} must be a number from ${min} to ${max}.`);
  return n;
}

export function bool(value: unknown, field: string): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') throw badRequest(`${field} must be true or false.`);
  return value;
}

export function id(value: unknown, field = 'id'): string {
  if (!isUuid(value)) throw badRequest(`${field} is not valid.`);
  return value.toLowerCase();
}

export function optionalId(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  return id(value, field);
}

export function ids(value: unknown, field: string, max = 200): string[] {
  if (!Array.isArray(value)) throw badRequest(`${field} must be a list.`);
  if (value.length > max) throw badRequest(`${field} has too many items.`);
  return [...new Set(value.map((v) => id(v, field)))];
}

/** YYYY-MM-DD, a real date between 2000 and 2100. */
export function date(value: unknown, field: string, opts: { required?: boolean } = {}): string | null {
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw badRequest(`${field} is required.`);
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw badRequest(`${field} must be a date (YYYY-MM-DD).`);
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) {
    throw badRequest(`${field} is not a valid date.`);
  }
  return value;
}

export function timestamp(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest(`${field} must be a date and time.`);
  const d = new Date(value);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getTime() > Date.now() + 24 * 3600_000) {
    throw badRequest(`${field} is not a valid date and time.`);
  }
  return d;
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[], opts: { required?: boolean } = {}): T | null {
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw badRequest(`${field} is required.`);
    return null;
  }
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw badRequest(`${field} is not valid.`);
  return value as T;
}

/** Cairo calendar date, YYYY-MM-DD (the clinic's day). */
export function cairoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
