import fs from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema';
import { BOOTSTRAP_SQL } from './bootstrap';

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

interface GlobalDbState {
  db?: AppDatabase;
  pglite?: PGlite;
  pool?: Pool;
  bootstrapPromise?: Promise<AppDatabase>;
  bootstrapped?: boolean;
  driver?: 'pg' | 'pglite';
}

const g = globalThis as unknown as { __kaffaDbState?: GlobalDbState };
if (!g.__kaffaDbState) {
  g.__kaffaDbState = {};
}
const state = g.__kaffaDbState;

function resolveDriver(): { driver: 'pg' | 'pglite'; target: string } {
  const url = process.env.DATABASE_URL?.trim();
  if (process.env.DB_MODE === 'memory') {
    return { driver: 'pglite', target: 'memory://' };
  }
  if (url && (url.startsWith('postgres://') || url.startsWith('postgresql://'))) {
    return { driver: 'pg', target: url };
  }
  if (url && url.startsWith('pglite://')) {
    const dir = url.slice('pglite://'.length) || './.data/pglite';
    return { driver: 'pglite', target: path.resolve(process.cwd(), dir) };
  }
  return { driver: 'pglite', target: path.resolve(process.cwd(), '.data/pglite') };
}

export async function createMemoryDatabase(): Promise<{ db: AppDatabase; pglite: PGlite }> {
  const [{ PGlite: PGliteCtor }, { drizzle: drizzlePglite }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
  ]);
  const pglite = new PGliteCtor();
  await pglite.exec(BOOTSTRAP_SQL);
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  return { db, pglite };
}

async function initGlobalDb(): Promise<AppDatabase> {
  if (state.db && state.bootstrapped) return state.db;

  const { driver, target } = resolveDriver();
  state.driver = driver;

  if (driver === 'pg') {
    const pool = new Pool({
      connectionString: target,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl:
        process.env.NODE_ENV === 'production' && !target.includes('localhost')
          ? { rejectUnauthorized: true }
          : undefined,
    });
    state.pool = pool;
    const db = drizzleNodePg(pool, { schema }) as unknown as AppDatabase;
    // Ensure triggers/schema exist only in non-managed bootstrap or via explicit migrations
    if (process.env.AUTO_BOOTSTRAP_DB === 'true') {
      await pool.query(BOOTSTRAP_SQL);
    }
    state.db = db;
    state.bootstrapped = true;
    return db;
  }

  // PGlite (local dev or memory) — dynamically imported so DATABASE_URL=postgres:// never loads WASM
  const [{ PGlite: PGliteCtor }, { drizzle: drizzlePglite }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
  ]);
  let pglite: PGlite;
  if (target === 'memory://') {
    pglite = new PGliteCtor();
  } else {
    fs.mkdirSync(target, { recursive: true });
    pglite = new PGliteCtor(target);
  }
  await pglite.exec(BOOTSTRAP_SQL);
  state.pglite = pglite;
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  state.db = db;
  state.bootstrapped = true;
  return db;
}

export async function getDb(): Promise<AppDatabase> {
  if (state.db && state.bootstrapped) return state.db;
  if (!state.bootstrapPromise) {
    state.bootstrapPromise = initGlobalDb().catch((err) => {
      state.bootstrapPromise = undefined;
      throw err;
    });
  }
  return state.bootstrapPromise;
}

export function getDbDriver(): 'pg' | 'pglite' {
  return state.driver ?? resolveDriver().driver;
}

/**
 * Test helper: inject an isolated in-memory database into global state.
 */
export function setDbForTesting(db: AppDatabase, pglite?: PGlite): void {
  state.db = db;
  state.pglite = pglite;
  state.driver = 'pglite';
  state.bootstrapped = true;
  state.bootstrapPromise = Promise.resolve(db);
}

export async function closeDbForTesting(): Promise<void> {
  if (state.pglite) {
    await state.pglite.close();
  }
  if (state.pool) {
    await state.pool.end();
  }
  state.db = undefined;
  state.pglite = undefined;
  state.pool = undefined;
  state.bootstrapped = undefined;
  state.bootstrapPromise = undefined;
}
