/**
 * The storage seam.
 *
 * Every service imports its repositories from here and nowhere else. Which
 * implementation answers is decided once, by DB_DRIVER:
 *
 *   memory   (default)  src/repositories/memory/    a JSON file; tests and CI
 *   supabase            src/repositories/postgres/  PostgreSQL + Supabase Auth
 *
 * Both sets export the same async functions and return the same shapes, so
 * no service, controller or route knows which one it is talking to.
 */
import config from '../config/index.js';
import { replaceCatalog } from '../data/prompts.js';

const dir = config.storage.driver === 'supabase' ? './postgres' : './memory';
// Each repository is exported as a plain object (a copy of the module), so a
// test can replace one function — e.g. Supabase Auth, which has no local
// equivalent — without touching the rest. Production code never does that.
const load = async (name) => ({ ...(await import(`${dir}/${name}.repo.js`)) });

export const accountsRepo = await load('accounts');
export const profilesRepo = await load('profiles');
export const consentsRepo = await load('consents');
export const onboardingRepo = await load('onboarding');
export const weightsRepo = await load('weights');
export const entriesRepo = await load('entries');
export const promptsShownRepo = await load('promptsShown');
export const researchRepo = await load('research');

/**
 * Start-up work for the chosen driver. For Supabase: check the connection
 * and load the question bank from the `prompts` table.
 */
export async function initStorage() {
  if (config.storage.driver !== 'supabase') return { driver: 'memory', file: config.storage.dataFile };
  const { orm } = await import('../data/db.js');
  const { prompts } = await import('../data/schema.js');
  const rows = await orm()
    .select({ id: prompts.id, zoneId: prompts.zoneId, text: prompts.text, isActive: prompts.isActive })
    .from(prompts)
    .orderBy(prompts.id);
  if (rows.length === 0) {
    throw new Error('The prompts table is empty. Run the migrations in supabase/migrations first.');
  }
  replaceCatalog(rows);
  return { driver: 'supabase', prompts: rows.length };
}

/**
 * Can the storage answer right now? Used by GET /api/ready. For Supabase it
 * runs `select 1` and gives up after READY_TIMEOUT_MS, so a hung connection
 * reads as "down" instead of hanging the check. An object with a method, so
 * a failover test can make it fail without a real database going down.
 */
export const storageHealth = {
  async check() {
    if (config.storage.driver !== 'supabase') return { driver: 'memory', ok: true };
    const { query } = await import('../data/db.js');
    const { StorageUnavailableError } = await import('../utils/outage.js');
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new StorageUnavailableError()), config.ops.readyTimeoutMs);
    });
    try {
      await Promise.race([query('select 1'), timeout]);
      return { driver: 'supabase', ok: true };
    } finally {
      clearTimeout(timer);
    }
  },
};

export default {
  storageHealth,
  accountsRepo, profilesRepo, consentsRepo, onboardingRepo, weightsRepo, entriesRepo,
  promptsShownRepo, researchRepo, initStorage,
};
