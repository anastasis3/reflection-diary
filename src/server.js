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

// A failure nobody caught is logged as one structured line instead of a bare
// stack trace. An exception leaves the process in an unknown state, so it
// stops with code 1 and the platform starts a clean one (Render, Docker
// `restart: unless-stopped`); a rejected promise is logged and the process
// goes on.
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'unhandled promise rejection'));
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception, stopping');
  process.exit(1);
});

checkConfig();

/**
 * Connects to the storage, retrying with a growing pause: after a deploy or a
 * platform restart the database may come up a few seconds after this
 * process. If it is still out of reach after the last attempt, the process
 * stops with a clear message, and the platform tries again later.
 */
async function connectStorage() {
  const { startupRetries: attempts, startupRetryDelayMs: firstDelay } = config.ops;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await initStorage();
    } catch (error) {
      if (attempt >= attempts) {
        logger.fatal({ err: error, attempts }, 'cannot reach the storage, giving up');
        process.exit(1);
      }
      const wait = firstDelay * 2 ** (attempt - 1);
      logger.warn({ err: { message: error.message, code: error.code }, attempt, retryInMs: wait }, 'cannot reach the storage yet, retrying');
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

const storage = await connectStorage();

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
