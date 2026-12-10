/**
 * Metrics for monitoring, in the Prometheus text format (GET /api/metrics).
 *
 * The log (utils/logger.js) answers "what happened to this request"; the
 * metrics answer "how is the service doing": how many requests, how many
 * failed, how slow, is the database reachable, is the AI analysis working.
 * Any Prometheus-compatible collector can scrape them (ops/prometheus.yml),
 * and the alert rules in ops/alerts.yml are written against these names.
 *
 * Kept by hand, without a client library: a few counters and one histogram
 * are all the service needs, and every number stays in this one process.
 * The values start from zero when the process restarts, which Prometheus
 * expects (it reads counters as rates).
 *
 * No metric carries a user id, an e-mail or any text: the labels are the
 * method, the route pattern (/api/history/day/:day, not the date itself) and
 * the status code.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';

const BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]; // seconds

const requests = new Map(); // `${method} ${route} ${status}` -> count
const duration = { buckets: BUCKETS.map(() => 0), sum: 0, count: 0 };
const analyses = new Map(); // outcome -> count
const gauges = { storageUp: 1 };

const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();

/**
 * The route pattern of a path, so that one label value stands for many
 * requests: ids, dates and months become placeholders, and everything that
 * is not the API (the interface, its files, the docs) is one value.
 */
export function routeOf(path) {
  if (!path.startsWith('/api')) return path.startsWith('/docs') ? '/docs' : 'static';
  return path
    .split('?')[0]
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/\d{4}-\d{2}-\d{2}\b/g, '/:day')
    .replace(/\/\d{4}-\d{2}\b/g, '/:month')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .replace(/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g, '/:id');
}

/** Called by the request logger when a response has been sent. */
export function recordRequest({ method, path, status, ms }) {
  const key = `${method} ${routeOf(path)} ${status}`;
  requests.set(key, (requests.get(key) ?? 0) + 1);
  const seconds = ms / 1000;
  duration.sum += seconds;
  duration.count += 1;
  BUCKETS.forEach((le, i) => {
    if (seconds <= le) duration.buckets[i] += 1;
  });
}

/** One AI analysis of an entry: classified | failed | skipped. */
export function recordAnalysis(outcome) {
  analyses.set(outcome, (analyses.get(outcome) ?? 0) + 1);
}

/** The result of the latest storage check (GET /api/ready). */
export function setStorageUp(up) {
  gauges.storageUp = up ? 1 : 0;
}

const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** Everything, as Prometheus text exposition format 0.0.4. */
export function render() {
  const lines = [];
  const metric = (name, type, help) => lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);

  metric('rd_http_requests_total', 'counter', 'HTTP requests by method, route pattern and status code.');
  for (const [key, count] of [...requests].sort()) {
    const [method, route, status] = key.split(' ');
    lines.push(`rd_http_requests_total{method="${esc(method)}",route="${esc(route)}",status="${status}"} ${count}`);
  }

  metric('rd_http_request_duration_seconds', 'histogram', 'Time to answer an HTTP request.');
  BUCKETS.forEach((le, i) => lines.push(`rd_http_request_duration_seconds_bucket{le="${le}"} ${duration.buckets[i]}`));
  lines.push(`rd_http_request_duration_seconds_bucket{le="+Inf"} ${duration.count}`);
  lines.push(`rd_http_request_duration_seconds_sum ${duration.sum.toFixed(3)}`);
  lines.push(`rd_http_request_duration_seconds_count ${duration.count}`);

  metric('rd_entry_analysis_total', 'counter', 'AI analyses of entries by outcome (classified, failed, skipped).');
  for (const outcome of ['classified', 'failed', 'skipped']) {
    lines.push(`rd_entry_analysis_total{outcome="${outcome}"} ${analyses.get(outcome) ?? 0}`);
  }

  metric('rd_storage_up', 'gauge', '1 if the last storage check reached the database, 0 if not.');
  lines.push(`rd_storage_up ${gauges.storageUp}`);

  const mem = process.memoryUsage();
  metric('process_uptime_seconds', 'gauge', 'Seconds since the process started.');
  lines.push(`process_uptime_seconds ${Math.round(process.uptime())}`);
  metric('process_resident_memory_bytes', 'gauge', 'Resident memory of the process.');
  lines.push(`process_resident_memory_bytes ${mem.rss}`);
  metric('nodejs_heap_used_bytes', 'gauge', 'V8 heap in use.');
  lines.push(`nodejs_heap_used_bytes ${mem.heapUsed}`);
  metric('nodejs_eventloop_lag_p99_seconds', 'gauge', '99th percentile of event loop delay since the last scrape.');
  lines.push(`nodejs_eventloop_lag_p99_seconds ${(loopDelay.percentile(99) / 1e9).toFixed(4)}`);
  loopDelay.reset();

  return `${lines.join('\n')}\n`;
}

/** Back to zero (tests). */
export function resetMetrics() {
  requests.clear();
  analyses.clear();
  duration.buckets.fill(0);
  duration.sum = 0;
  duration.count = 0;
  gauges.storageUp = 1;
}

export default { routeOf, recordRequest, recordAnalysis, setStorageUp, render, resetMetrics };
