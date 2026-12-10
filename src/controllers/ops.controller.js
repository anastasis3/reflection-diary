/**
 * Endpoints for running the service, not for the diary itself.
 *
 *   GET /api/health   liveness. The process is up and answers. It never
 *                     touches the database, so the platform (Render, the
 *                     Docker HEALTHCHECK) does not restart a healthy process
 *                     just because the database had a bad minute — a restart
 *                     would not bring the database back.
 *   GET /api/ready    readiness. The process can do its work: the storage
 *                     answers within READY_TIMEOUT_MS. 503 when it does not.
 *                     This is what uptime monitoring watches.
 *   GET /api/metrics  counters for Prometheus (utils/metrics.js). Protected by
 *                     METRICS_TOKEN when that is set.
 */
import config from '../config/index.js';
import { storageHealth } from '../repositories/index.js';
import { render, setStorageUp } from '../utils/metrics.js';
import { RETRY_AFTER } from '../middleware/errorHandler.js';

export function health(_req, res) {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()), time: new Date().toISOString() });
}

export async function ready(req, res) {
  const startedAt = Date.now();
  try {
    const { driver } = await storageHealth.check();
    setStorageUp(true);
    res.json({ status: 'ready', storage: { driver, ok: true, ms: Date.now() - startedAt } });
  } catch (error) {
    setStorageUp(false);
    req.log?.warn({ err: { type: error.name, code: error.code } }, 'readiness check failed');
    res.setHeader('Retry-After', String(RETRY_AFTER));
    res.status(503).json({ status: 'unavailable', storage: { ok: false, ms: Date.now() - startedAt } });
  }
}

export function metrics(req, res) {
  const expected = config.ops.metricsToken;
  if (expected && req.get('authorization') !== `Bearer ${expected}`) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Metrics need the metrics token.' } });
  }
  res.type('text/plain; version=0.0.4').send(render());
}
