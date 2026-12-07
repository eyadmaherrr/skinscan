import { createHash } from 'node:crypto';
import { rateLimit } from '@/lib/rate-limit';
import { queryOne } from './db';
import { HairHttpError } from './http';

/**
 * Request limits shared by every server instance, in the website's
 * rate_limits table (same atomic upsert as the website's
 * lib/rateLimitStore.ts; keys are SHA-256 hashes and prefixed "skinscan-hair:"
 * so they never collide with the website's). The website deletes expired
 * rows. If the database fails, this instance's memory counts instead.
 */

export const LIMITS = {
  upload: { max: 120, windowSeconds: 600 },
  analyse: { max: 60, windowSeconds: 600 },
  codeSend: { max: 3, windowSeconds: 900 },
  codeCheck: { max: 10, windowSeconds: 900 },
  trackingOpen: { max: 30, windowSeconds: 600 },
  capture: { max: 200, windowSeconds: 600 },
  search: { max: 240, windowSeconds: 600 },
} as const;

export type LimitName = keyof typeof LIMITS;

export async function enforceLimit(name: LimitName, subject: string): Promise<void> {
  const { max, windowSeconds } = LIMITS[name];
  const key = createHash('sha256').update(`skinscan-hair:${name}:${subject}`).digest('hex');
  let count: number;
  let retryAfter: number;
  try {
    const row = await queryOne<{ count: number; retry_after: number }>(
      `INSERT INTO rate_limits (key, count, reset_at)
       VALUES ($1, 1, now() + make_interval(secs => $2::double precision))
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
       RETURNING count, CEIL(EXTRACT(EPOCH FROM (reset_at - now())))::int AS retry_after`,
      [key, windowSeconds],
    );
    count = Number(row?.count ?? 1);
    retryAfter = Math.max(1, Number(row?.retry_after ?? windowSeconds));
  } catch {
    const local = rateLimit(key, max, windowSeconds * 1000);
    if (local.allowed) return;
    count = max + 1;
    retryAfter = local.retryAfterSeconds;
  }
  if (count > max) {
    throw new HairHttpError(429, 'rate_limited', `Too many requests. Try again in ${Math.ceil(retryAfter / 60)} min.`);
  }
}
