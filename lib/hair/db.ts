import { Pool, type PoolClient, type QueryResultRow } from 'pg';

/**
 * The shared clinic database (DATABASE_URL), used only by the Hair Analysis
 * module. Skin Analysis never touches it. Use Neon's pooled URL in
 * production; each server instance keeps at most a few connections.
 */

const globalPool = globalThis as unknown as { __hairPool?: Pool };

export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export class HairNotConfiguredError extends Error {
  constructor() {
    super('DATABASE_URL is not configured.');
  }
}

function pool(): Pool {
  if (!databaseConfigured()) throw new HairNotConfiguredError();
  if (!globalPool.__hairPool) {
    const url = process.env.DATABASE_URL!.trim();
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    globalPool.__hairPool = new Pool({
      connectionString: url,
      max: Number.parseInt(process.env.HAIR_DB_POOL_MAX || '3', 10) || 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 8_000,
      ssl: local || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: true },
    });
    globalPool.__hairPool.on('error', (error) => {
      console.error(JSON.stringify({ event: 'hair_db', outcome: 'pool_error', message: error.message }));
    });
  }
  return globalPool.__hairPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool().query<T>(text, params);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export type Tx = Pick<PoolClient, 'query'>;

/** Runs fn in one transaction; rolls back on any error. */
export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Test helper: closes the pool so a test process can exit. */
export async function closePool(): Promise<void> {
  await globalPool.__hairPool?.end();
  globalPool.__hairPool = undefined;
}
