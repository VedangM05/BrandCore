import { Pool, PoolClient } from 'pg';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { seedDefaultUsers } from '../services/auth.service';

dotenv.config();

const isTest = process.env.NODE_ENV === 'test';
const connectionString = isTest ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(`Database connection string not configured for NODE_ENV=${process.env.NODE_ENV}`);
}

// Local/dev Postgres instances (e.g. localhost, docker) don't speak SSL; managed providers
// like Supabase/RDS require it. Infer from the host instead of hardcoding one or the other.
const isLocalHost = /^(localhost|127\.0\.0\.1|::1)$/i.test(new URL(connectionString).hostname);
const useSsl = process.env.DATABASE_SSL === 'true' || (!isLocalHost && process.env.DATABASE_SSL !== 'false');

export const pool = new Pool({
  connectionString,
  max: 50,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: useSsl ? { rejectUnauthorized: false } : false
});

// SECURITY/RELIABILITY (HANDOFF.md §22): node-postgres emits 'error' on the
// pool itself when an *idle* client in the pool hits a network-level
// problem (a dropped connection, a transient DNS/network blip like
// ENETDOWN) - with no listener attached, Node's default behavior for an
// unhandled EventEmitter 'error' event is to crash the entire process.
// Confirmed this crashed a real running instance of this app during this
// session's testing (a genuine, if transient, network hiccup killed the
// whole server, not just the one in-flight request that happened to be
// using that connection). This listener doesn't change how errors on a
// request's own query are handled (those still reject their own promise
// normally, via `query()`/`getClient()` above) - it only stops a problem
// with an *idle, unused* pooled connection from taking the whole app down.
pool.on('error', (err) => {
  console.error('[DB] Unexpected error on idle pool client (connection will be replaced automatically):', err.message);
});

export async function query(text: string, params?: any[]) {
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;
  if (duration > 100) {
    console.warn(`[DB] Slow Query: ${text} took ${duration}ms`);
  }
  return res;
}

export async function getClient(): Promise<PoolClient> {
  return await pool.connect();
}

const MIGRATIONS_DIR = path.join(process.cwd(), 'src/db/migrations');

/**
 * Applies the numbered .sql files in src/db/migrations that this database
 * hasn't had yet, in order, and returns their names. All in one transaction:
 * if any fails, none are kept. The lock makes simultaneous starts take turns.
 * To change the schema, add a new file; never edit one that has been applied.
 */
export async function runMigrations(dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('brandcore_migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    await client.query('ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY'); // see 0001_initial.sql on why
    const applied = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const pending = files.filter((f) => !applied.has(f));
    for (const file of pending) {
      try {
        await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
      } catch (err: any) {
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    }
    await client.query('COMMIT');
    return pending;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Brings the database up to date. Called when the server or local worker starts. */
export async function initializeDatabase() {
  const applied = await runMigrations();
  console.log(applied.length ? `[DB] Applied migrations: ${applied.join(', ')}` : '[DB] Database schema is up to date.');
}

/**
 * Helper to clean tables (useful in testing)
 */
export async function cleanDatabase() {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('cleanDatabase can only be called in test mode!');
  }
  await query('TRUNCATE users, refresh_tokens, crawl_jobs, crawl_results, campaigns, usage_logs, assets RESTART IDENTITY CASCADE;');
  await seedDefaultUsers();
}

/**
 * Closes the connection pool
 */
export async function closeDatabase() {
  await pool.end();
  console.log('[DB] Database connection pool closed.');
}
