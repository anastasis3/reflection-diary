/**
 * The central error handler and the request log.
 *
 * Every error leaves the API in one shape; an unexpected one becomes a flat
 * 500 that carries only the request id, and is logged as one structured line
 * with that id. Each response carries X-Request-Id.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pino from 'pino';
import request from 'supertest';

import { freshApp } from '../helpers/testApp.js';
import errorHandler from '../../src/middleware/errorHandler.js';
import requestLogger, { levelFor } from '../../src/middleware/requestLogger.js';
import { logger } from '../../src/utils/logger.js';
import ApiError from '../../src/utils/ApiError.js';

const { app } = freshApp('errors-and-logging');

/** A tiny app with the real middleware and routes that fail on purpose. */
function failingApp() {
  const a = express();
  a.use(requestLogger);
  a.use(express.json());
  a.get('/known', () => {
    throw ApiError.conflict('SOMETHING', 'A known problem.');
  });
  a.get('/bug', () => {
    throw new Error('select * from secrets where entry = "my diary"');
  });
  a.use(errorHandler);
  return a;
}

/** Collects what is logged while `fn` runs. */
async function captureLog(t, fn) {
  const lines = [];
  const saved = logger.level;
  logger.level = 'info';
  const stream = logger[pino.symbols.streamSym];
  const write = stream.write;
  stream.write = (line) => lines.push(JSON.parse(line));
  t.after(() => {
    logger.level = saved;
    stream.write = write;
  });
  await fn();
  return lines;
}

test('every response carries a request id; a sane incoming one is kept', async () => {
  const fresh = await request(app).get('/api/health');
  assert.match(fresh.headers['x-request-id'], /^[0-9a-f-]{36}$/);

  const kept = await request(app).get('/api/health').set('x-request-id', 'proxy-42.a');
  assert.equal(kept.headers['x-request-id'], 'proxy-42.a');

  const replaced = await request(app).get('/api/health').set('x-request-id', 'bad id with spaces <script>');
  assert.match(replaced.headers['x-request-id'], /^[0-9a-f-]{36}$/);
});

test('a known error keeps its status, code and message', async () => {
  const r = await request(failingApp()).get('/known');
  assert.equal(r.status, 409);
  assert.deepEqual(r.body, { error: { code: 'SOMETHING', message: 'A known problem.' } });
});

test('malformed JSON is a 400 with its own code', async () => {
  const r = await request(app).post('/api/auth/login').set('content-type', 'application/json').send('{"email":');
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'MALFORMED_JSON');
});

test('an unexpected error is a flat 500 with the request id, logged with its stack', async (t) => {
  let r;
  const lines = await captureLog(t, async () => {
    r = await request(failingApp()).get('/bug').set('x-request-id', 'bug-1');
  });
  assert.equal(r.status, 500);
  assert.equal(r.body.error.code, 'INTERNAL_ERROR');
  assert.equal(r.body.error.requestId, 'bug-1');
  assert.ok(!JSON.stringify(r.body).includes('secrets'), 'the internal message is not sent');

  const error = lines.find((l) => l.msg === 'unhandled error');
  assert.equal(error.level, 'error');
  assert.equal(error.reqId, 'bug-1');
  assert.match(error.err.stack, /select \* from secrets/);

  const access = lines.find((l) => l.msg === 'request');
  assert.deepEqual(
    { level: access.level, method: access.method, path: access.path, status: access.status },
    { level: 'error', method: 'GET', path: '/bug', status: 500 },
  );
  assert.equal(typeof access.ms, 'number');
});

test('the request log holds no body, no query string and no token', async (t) => {
  const lines = await captureLog(t, async () => {
    await request(app)
      .post('/api/auth/login?email=x@example.test')
      .set('authorization', 'Bearer secret-token')
      .send({ email: 'x@example.test', password: 'my password' });
  });
  const text = JSON.stringify(lines);
  assert.ok(lines.some((l) => l.path === '/api/auth/login'));
  for (const secret of ['my password', 'secret-token', 'x@example.test']) {
    assert.ok(!text.includes(secret), `"${secret}" must not be logged`);
  }
});

test('levels follow the status: 5xx error, 4xx warn, otherwise info', () => {
  assert.equal(levelFor(503), 'error');
  assert.equal(levelFor(404), 'warn');
  assert.equal(levelFor(201), 'info');
});

test('the logger redacts passwords and tokens in logged objects', async (t) => {
  const lines = await captureLog(t, async () => {
    logger.info({ password: 'p', token: 't', user: { password: 'q' }, headers: { authorization: 'Bearer z' } }, 'x');
  });
  assert.equal(lines[0].password, '[redacted]');
  assert.equal(lines[0].token, '[redacted]');
  assert.equal(lines[0].user.password, '[redacted]');
  assert.equal(lines[0].headers.authorization, '[redacted]');
});
