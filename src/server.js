/**
 * The entry point: configuration check, storage, port, shutdown.
 *
 * Everything that is about *running* the process lives here, and nothing that
 * is about handling a request. See src/app.js for the application itself.
 */
import config, { checkConfig } from './config/index.js';
import { initStorage } from './repositories/index.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

checkConfig();
const storage = await initStorage();

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      env: config.env,
      storage: storage.driver,
      ...(storage.driver === 'supabase' ? { questions: storage.prompts } : { dataFile: storage.file }),
      classifier: config.classifier,
      questionsSource: config.questions,
    },
    storage.driver === 'supabase'
      ? `listening on port ${config.port}; storage Supabase (PostgreSQL + Auth), ${storage.prompts} questions loaded`
      : `listening on http://localhost:${config.port}; storage memory driver, data file ${storage.file}`,
  );
});

/** Stop cleanly so that an in-flight request finishes first. */
function shutdown(signal) {
  logger.info({ signal }, 'shutting down');
  server.close(async () => {
    if (config.storage.driver === 'supabase') {
      const { close } = await import('./data/db.js');
      await close();
    } else {
      const { default: store } = await import('./data/store.js');
      store.save();
    }
    process.exit(0);
  });
  // Do not hang for ever on a stuck connection.
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export default server;
