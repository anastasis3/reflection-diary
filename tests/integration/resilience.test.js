/**
 * Fault tolerance inside one process: what the API does when a dependency
 * fails, and that it recovers by itself when the dependency is back.
 *
 *   the database is out of reach   → 503 + Retry-After, never a 500, never a
 *                                    logout; /health stays up, /ready says
 *                                    503, the metrics count it; back to 200
 *                                    as soon as the database answers again
 *   the AI analysis fails          → the entry is still saved; counted
 *
 * The outage is simulated by making a repository throw the error the pg
 * driver throws when PostgreSQL is unreachable (ECONNREFUSED, or the same
 * wrapped by Drizzle). The process-level failures — a stop, a crash, a
 * database that is down at start-up — are in restart.test.js.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { freshApp, registerAndOnboard, request } from '../helpers/testApp.js';
import { entriesRepo, profilesRepo, storageHealth } from '../../src/repositories/index.js';
import { isStorageOutage } from '../../src/utils/outage.js';
import { resetMetrics } from '../../src/utils/metrics.js';
import config from '../../src/config/index.js';

const { app } = freshApp('resilience');

/** What node-postgres throws when nothing listens on the database port. */
const refused = () => Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' });
/** The same, as Drizzle hands it over: its own error with the driver's as the cause. */
const wrapped = () => Object.assign(new Error('Failed query: select ...'), { name: 'DrizzleQueryError', cause: refused() });

/** Makes `repo[name]` fail like a lost database until the test ends (or `restore()`). */
function breakRepo(t, repo, name, error = refused) {
  const original = repo[name];
  repo[name] = async () => {
    throw error();
  };
  const restore = () => {
    repo[name] = original;
  };
  t.after(restore);
  return restore;
}

const metricLine = (text, prefix) => text.split('\n').find((l) => l.startsWith(prefix));

test('outage errors are told apart from bugs', () => {
  assert.equal(isStorageOutage(refused()), true);
  assert.equal(isStorageOutage(wrapped()), true);
  assert.equal(isStorageOutage(Object.assign(new Error('terminating connection'), { code: '57P01' })), true);
  assert.equal(isStorageOutage(new Error('timeout exceeded when trying to connect')), true);
  assert.equal(isStorageOutage(new TypeError("Cannot read properties of undefined (reading 'id')")), false);
  assert.equal(isStorageOutage(Object.assign(new Error('duplicate key'), { code: '23505' })), false);
});

test('database out of reach: 503 with Retry-After, then the same request works again', async (t) => {
  resetMetrics();
  const session = await registerAndOnboard(app);
  const restore = breakRepo(t, entriesRepo, 'listForUser', wrapped);

  const down = await session.auth(request(app).get('/api/entries'));
  assert.equal(down.status, 503);
  assert.equal(down.headers['retry-after'], '30');
  assert.equal(down.body.error.code, 'SERVICE_UNAVAILABLE');
  assert.match(down.body.error.message, /try again/);
  assert.equal(down.body.error.requestId, down.headers['x-request-id']);
  assert.doesNotMatch(JSON.stringify(down.body), /ECONNREFUSED|10\.0\.0\.5|select/); // no internals leak

  // the process is alive and still says so
  assert.equal((await request(app).get('/api/health')).status, 200);
  const metrics = (await request(app).get('/api/metrics')).text;
  assert.match(metricLine(metrics, 'rd_http_requests_total{method="GET",route="/api/entries",status="503"}'), / 1$/);
  assert.equal(metricLine(metrics, 'rd_storage_up'), 'rd_storage_up 0');

  // the database is back: nothing to restart, the next request just works
  restore();
  const up = await session.auth(request(app).get('/api/entries'));
  assert.equal(up.status, 200);
});

test('an outage while checking the token does not log the person out', async (t) => {
  const session = await registerAndOnboard(app);
  breakRepo(t, profilesRepo, 'findById');
  const res = await session.auth(request(app).get('/api/profile'));
  assert.equal(res.status, 503); // not 401: the session is still valid, the client keeps its token
});

test('a write during an outage is refused cleanly and can be sent again', async (t) => {
  const session = await registerAndOnboard(app);
  const restore = breakRepo(t, entriesRepo, 'create');
  const text = 'Wrote this while the database was down.';

  const failed = await session.auth(request(app).post('/api/entries').send({ text }));
  assert.equal(failed.status, 503);
  restore();
  const again = await session.auth(request(app).post('/api/entries').send({ text }));
  assert.equal(again.status, 201);
  const { body } = await session.auth(request(app).get('/api/entries'));
  assert.equal(body.entries.filter((e) => e.text === text).length, 1); // saved once, not lost, not doubled
});

test('readiness follows the database; liveness does not', async (t) => {
  const ok = await request(app).get('/api/ready');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'ready');

  const original = storageHealth.check;
  storageHealth.check = async () => {
    throw refused();
  };
  t.after(() => {
    storageHealth.check = original;
  });
  const down = await request(app).get('/api/ready');
  assert.equal(down.status, 503);
  assert.equal(down.body.status, 'unavailable');
  assert.equal((await request(app).get('/api/health')).status, 200);

  storageHealth.check = original;
  assert.equal((await request(app).get('/api/ready')).status, 200);
  assert.equal(metricLine((await request(app).get('/api/metrics')).text, 'rd_storage_up'), 'rd_storage_up 1');
});

test('the AI analysis failing keeps the entry and is counted', async (t) => {
  resetMetrics();
  const saved = config.classifier;
  config.classifier = 'failing';
  t.after(() => {
    config.classifier = saved;
  });
  const session = await registerAndOnboard(app);
  const res = await session.auth(request(app).post('/api/entries').send({ text: 'The analysis is down today.' }));
  assert.equal(res.status, 201);
  assert.equal(res.body.analysis, 'failed');
  const metrics = (await request(app).get('/api/metrics')).text;
  assert.equal(metricLine(metrics, 'rd_entry_analysis_total{outcome="failed"}'), 'rd_entry_analysis_total{outcome="failed"} 1');
});

test('metrics use route patterns, never ids or dates, and can be protected by a token', async (t) => {
  const session = await registerAndOnboard(app);
  await session.auth(request(app).get('/api/history/day/2026-12-01'));
  await session.auth(request(app).get('/api/history/calendar?month=2026-12'));
  const text = (await request(app).get('/api/metrics')).text;
  assert.match(text, /route="\/api\/history\/day\/:day"/);
  assert.match(text, /route="\/api\/history\/calendar"/);
  assert.doesNotMatch(text, /2026-12-01|@example\.test/);
  assert.match(text, /^rd_http_request_duration_seconds_count \d+$/m);

  const savedToken = config.ops.metricsToken;
  config.ops.metricsToken = 'scrape-me';
  t.after(() => {
    config.ops.metricsToken = savedToken;
  });
  assert.equal((await request(app).get('/api/metrics')).status, 401);
  const allowed = await request(app).get('/api/metrics').set('authorization', 'Bearer scrape-me');
  assert.equal(allowed.status, 200);
  assert.match(allowed.headers['content-type'], /text\/plain/);
});

test('the public parts answer without a session: zones, the interface, the API docs', async () => {
  const zones = await request(app).get('/api/zones');
  assert.equal(zones.status, 200);
  assert.equal(zones.body.zones?.length ?? zones.body.length, 9);

  // any other address is the single-page interface (or a hint to build it first)
  const page = await request(app).get('/history');
  assert.ok([200, 404].includes(page.status));
  if (page.status === 200) {
    assert.match(page.headers['content-type'], /html/);
    const index = await request(app).get('/index.html');
    assert.equal(index.headers['cache-control'], 'no-cache'); // a new deploy is picked up at once
  } else {
    assert.match(page.text, /npm run build/);
  }
  assert.equal((await request(app).get('/docs/openapi.yaml')).status, 200);
});
