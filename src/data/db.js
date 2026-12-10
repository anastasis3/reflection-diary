/**
 * The PostgreSQL connection and the ORM (Supabase driver only).
 *
 * `orm()` is the Drizzle ORM instance every repository uses; the tables are
 * described in ./schema.js. `query()` runs plain SQL and is kept for the
 * migration script and the tests, which set up data the ORM does not model
 * (the Supabase Auth stand-in).
 *
 * One pool for the whole process. The server connects with the connection
 * string from Supabase (role `postgres`), which bypasses row level security:
 * the API is the only client, and it enforces "your own rows only" itself by
 * always filtering on the id from the signed token (see middleware/
 * authenticate.js). RLS stays on as the second line of defence for anything
 * that reaches the database through Supabase's own REST API.
 */
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import config from '../config/index.js';
import { logger } from '../utils/logger.js';
import * as schema from './schema.js';

// numeric(4,3) comes back from pg as a string by default ("0.430"), because a
// JavaScript number cannot hold every numeric exactly. Three decimals fit
// easily, so weights and scores are parsed as numbers.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => (v === null ? null : Number(v)));
// `date` columns stay as 'YYYY-MM-DD' strings instead of becoming a Date at
// local midnight, which would shift the day in some time zones.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
// timestamptz as an ISO string ("2026-11-18T08:00:00.000Z"), the same shape
// the memory driver stores, so the services never see two kinds of time.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) =>
  v === null ? null : new Date(v).toISOString(),
);

let pool = null;
let db = null;

export function getPool() {
  if (!pool) {
    const url = config.storage.databaseUrl;
    pool = new pg.Pool({
      connectionString: url,
      max: 5,
      // Supabase requires TLS; a local PostgreSQL usually has none.
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
      // Fail a request in seconds when the database is out of reach, instead
      // of letting it wait for ever: the person gets a 503 and can retry.
      connectionTimeoutMillis: 5000,
      query_timeout: 15000,
      idleTimeoutMillis: 30000,
    });
    // An idle connection that the database drops (a restart, a failover on
    // Supabase's side) raises an error on the pool. Without a listener Node
    // would treat it as unhandled and stop the whole process; with it, the
    // pool discards that connection and opens a new one on the next query.
    pool.on('error', (error) => logger.warn({ err: { code: error.code, message: error.message } }, 'database connection lost; the pool will reconnect'));
  }
  return pool;
}

/** The Drizzle ORM instance over the shared pool. */
export function orm() {
  if (!db) db = drizzle(getPool(), { schema });
  return db;
}

/** Runs one plain SQL query and returns the rows. */
export async function query(text, params = []) {
  const result = await getPool().query(text, params);
  return result.rows;
}

export async function close() {
  if (pool) await pool.end();
  pool = null;
  db = null;
}

export default { getPool, orm, query, close };
