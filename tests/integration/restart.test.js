/**
 * Fault tolerance of the process: the real server (node src/server.js) is
 * started, used, stopped and killed, and started again.
 *
 *   a graceful stop (SIGTERM, what Render and Docker send on a deploy)
 *       → the request in progress finishes, the process exits with 0
 *   a crash (SIGKILL: out of memory, a host failure)
 *       → nothing that was confirmed to the client is lost; a new process
 *         starts and serves the same data
 *   the database is out of reach at start-up
 *       → the process retries with a growing pause, then stops with code 1
 *         and a clear log line, so the platform tries again; it never sits
 *         half-started
 *
 * The memory driver writes every change to its file before it answers, which
 * is what the crash test relies on. On Supabase the same guarantee comes from
 * PostgreSQL's commit.
 *
 * Windows has no SIGTERM: there, stopping a child process always ends it at
 * once, like SIGKILL, so no shutdown handler can run. On Windows the "stop"
 * step is therefore a second crash, and only that data survives is checked;
 * the clean exit with code 0 is checked on Linux (CI, and the container in
 * scripts/container-check.sh), which is where the service runs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../helpers/testApp.js';

const POSIX_SIGNALS = process.platform !== 'win32';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataFile = path.join(tmpDir, 'restart.json');

/** A free TCP port on this machine. */
const freePort = () =>
  new Promise((resolve) => {
    const srv = net.createServer().listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

/** Starts `node src/server.js` and collects its log lines. */
function start(env) {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      JWT_SECRET: 'restart-test-secret',
      DB_DRIVER: 'memory',
      DATA_FILE: dataFile,
      LOG_LEVEL: 'info',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.lines = [];
  child.stdout.on('data', (b) => child.lines.push(...b.toString().split('\n').filter(Boolean)));
  child.stderr.on('data', (b) => child.lines.push(...b.toString().split('\n').filter(Boolean)));
  child.exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  return child;
}

async function waitReady(base, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${base}/api/ready`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the server did not become ready');
}

const json = (base, method, p, body, token) =>
  fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

test('a stop finishes cleanly, a crash loses nothing confirmed, and a new process serves the same data', async (t) => {
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.rmSync(dataFile, { force: true });
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const account = { email: `restart.${Date.now()}@example.test`, password: 'correct horse battery staple' };

  // 1. first process: an account and an entry
  let server = start({ PORT: String(port) });
  t.after(() => server.kill('SIGKILL'));
  await waitReady(base);
  const reg = await json(base, 'POST', '/api/auth/register', {
    ...account,
    acceptPrivacyNotice: true,
    acceptAiProcessing: true,
  });
  assert.equal(reg.status, 201);
  assert.equal((await json(base, 'POST', '/api/entries', { text: 'Before the stop.' }, reg.body.token)).status, 201);

  // 2. graceful stop, as on a deploy (on Windows: an abrupt stop, see above)
  server.kill('SIGTERM');
  const stopped = await server.exited;
  if (POSIX_SIGNALS) {
    assert.equal(stopped.code, 0, 'SIGTERM ends with exit code 0');
    assert.ok(server.lines.some((l) => l.includes('"shutting down"')));
  }

  // 3. second process: the data is there; one more entry; then a crash
  server = start({ PORT: String(port) });
  await waitReady(base);
  const login = await json(base, 'POST', '/api/auth/login', account);
  assert.equal(login.status, 200, 'the account survived the restart');
  const second = await json(base, 'POST', '/api/entries', { text: 'Confirmed just before the crash.' }, login.body.token);
  assert.equal(second.status, 201);
  server.kill('SIGKILL'); // no shutdown handler runs
  assert.equal((await server.exited).signal, 'SIGKILL');

  // 4. third process, as the platform would start it after the crash
  server = start({ PORT: String(port) });
  await waitReady(base);
  const { body } = await json(base, 'GET', '/api/entries', null, login.body.token);
  const texts = body.entries.map((e) => e.text);
  assert.ok(texts.includes('Before the stop.'));
  assert.ok(texts.includes('Confirmed just before the crash.'), 'a confirmed entry survives a crash');
  server.kill('SIGTERM');
  await server.exited;
});

test('the database out of reach at start-up: retries, then stops with code 1 and says why', async () => {
  const port = await freePort();
  const closed = await freePort(); // nothing listens here: connection refused
  const startedAt = Date.now();
  const server = start({
    PORT: String(port),
    DB_DRIVER: 'supabase',
    SUPABASE_DB_URL: `postgres://postgres:postgres@127.0.0.1:${closed}/postgres`,
    SUPABASE_URL: 'http://127.0.0.1:9',
    SUPABASE_SECRET_KEY: 'test-only',
    ENTRY_ENCRYPTION_KEY: '0'.repeat(64),
    STARTUP_RETRIES: '3',
    STARTUP_RETRY_DELAY_MS: '100',
  });
  const { code } = await server.exited;
  assert.equal(code, 1);
  const retries = server.lines.filter((l) => l.includes('cannot reach the storage yet, retrying'));
  assert.equal(retries.length, 2, 'two retries before the third and last attempt');
  assert.ok(server.lines.some((l) => l.includes('"level":"fatal"') && l.includes('giving up')));
  assert.ok(Date.now() - startedAt >= 300, 'it waited 100 ms, then 200 ms between attempts');
});
