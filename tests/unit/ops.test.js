/**
 * The pieces of fault tolerance that need no running server: the readiness
 * check against an unreachable or hanging PostgreSQL, the pool surviving a
 * dropped connection, and the metrics' route patterns.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import config from '../../src/config/index.js';
import { storageHealth } from '../../src/repositories/index.js';
import { getPool, close } from '../../src/data/db.js';
import { routeOf, render, recordRequest, resetMetrics } from '../../src/utils/metrics.js';
import { isStorageOutage } from '../../src/utils/outage.js';

/** Points the Supabase driver at `url` for one test. */
function useDatabase(t, url) {
  const saved = { driver: config.storage.driver, url: config.storage.databaseUrl, timeout: config.ops.readyTimeoutMs };
  config.storage.driver = 'supabase';
  config.storage.databaseUrl = url;
  config.ops.readyTimeoutMs = 300;
  t.after(async () => {
    await close();
    config.storage.driver = saved.driver;
    config.storage.databaseUrl = saved.url;
    config.ops.readyTimeoutMs = saved.timeout;
  });
}

const listen = (onConnection) =>
  new Promise((resolve) => {
    const server = net.createServer(onConnection).listen(0, '127.0.0.1', () => resolve(server));
  });

test('readiness: PostgreSQL refusing connections reads as an outage', async (t) => {
  const server = await listen(() => {});
  const { port } = server.address();
  await new Promise((r) => server.close(r)); // now nothing listens on that port
  useDatabase(t, `postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
  await assert.rejects(storageHealth.check(), (error) => isStorageOutage(error));
});

test('readiness: a database that accepts but never answers times out instead of hanging', async (t) => {
  const sockets = [];
  const server = await listen((socket) => sockets.push(socket)); // silent
  t.after(() => {
    sockets.forEach((s) => s.destroy());
    server.close();
  });
  useDatabase(t, `postgres://postgres:postgres@127.0.0.1:${server.address().port}/postgres`);
  const startedAt = Date.now();
  await assert.rejects(storageHealth.check(), (error) => error.name === 'StorageUnavailableError' && isStorageOutage(error));
  assert.ok(Date.now() - startedAt < 2000, 'gave up after READY_TIMEOUT_MS');
});

test('a connection dropped by the database does not stop the process', async (t) => {
  useDatabase(t, 'postgres://postgres:postgres@127.0.0.1:1/postgres');
  const pool = getPool();
  // what pg emits when PostgreSQL restarts under an idle connection; without a
  // listener this would be an unhandled 'error' event and crash Node
  assert.doesNotThrow(() => pool.emit('error', Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' })));
});

test('metrics: route patterns and the histogram', () => {
  assert.equal(routeOf('/api/history/day/2026-12-01'), '/api/history/day/:day');
  assert.equal(routeOf('/api/history/calendar?month=2026-12'), '/api/history/calendar');
  assert.equal(routeOf('/api/prompts/3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90/choose'), '/api/prompts/:id/choose');
  assert.equal(routeOf('/api/prompts/42/rate'), '/api/prompts/:n/rate');
  assert.equal(routeOf('/assets/index-abc.js'), 'static');
  assert.equal(routeOf('/docs/openapi.yaml'), '/docs');

  resetMetrics();
  recordRequest({ method: 'GET', path: '/api/zones', status: 200, ms: 30 });
  recordRequest({ method: 'GET', path: '/api/zones', status: 200, ms: 700 });
  const text = render();
  assert.match(text, /^rd_http_requests_total\{method="GET",route="\/api\/zones",status="200"\} 2$/m);
  assert.match(text, /^rd_http_request_duration_seconds_bucket\{le="0.05"\} 1$/m);
  assert.match(text, /^rd_http_request_duration_seconds_bucket\{le="1"\} 2$/m);
  assert.match(text, /^rd_http_request_duration_seconds_count 2$/m);
});

test('entry encryption (NFR-6): round trip, a fresh IV each time, tampering is detected', async (t) => {
  const { encrypt, decrypt } = await import('../../src/utils/crypto.js');
  const saved = config.encryptionKey;
  config.encryptionKey = 'a'.repeat(64);
  t.after(() => {
    config.encryptionKey = saved;
  });
  const a = encrypt('Dear diary, the database is down again.');
  const b = encrypt('Dear diary, the database is down again.');
  assert.match(a, /^v1:/);
  assert.notEqual(a, b, 'the same text never gives the same ciphertext');
  assert.equal(decrypt(a), 'Dear diary, the database is down again.');

  const raw = Buffer.from(a.slice(3), 'base64');
  raw[raw.length - 1] ^= 1;
  assert.throws(() => decrypt(`v1:${raw.toString('base64')}`));
  assert.throws(() => decrypt('v2:abc'), /Unknown encryption format/);
  config.encryptionKey = 'short';
  assert.throws(() => encrypt('x'), /64 hex characters/);
});
