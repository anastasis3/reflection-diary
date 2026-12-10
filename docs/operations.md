# Operations: deployment, containers, monitoring and fault tolerance

How the Reflection Diary is deployed, how it is watched, what happens when
something fails, and how that was tested. Diploma criterion: **Cloud**.

## 1. Architecture

| Part | Where it runs | Described as code in |
| --- | --- | --- |
| Web service: Node 22, Express API + the built React interface | Render (web service, free plan) | `render.yaml` (Blueprint) |
| Database: PostgreSQL + Auth | Supabase (managed) | `supabase/migrations/*.sql` |
| AI analysis and personal questions | Anthropic Claude API | `src/services/claude.classifier.js`, `question.generator.js` |
| Same service in a container (local, self-hosted, CI) | Docker | `Dockerfile`, `docker-compose.yml` |
| Monitoring (self-hosted option) | Prometheus | `ops/prometheus.yml`, `ops/alerts.yml` |
| Pipeline | GitHub Actions | `.github/workflows/ci.yml` |

A push to `main` runs CI (tests, build, container check, PostgreSQL job,
OpenAPI check). Render deploys `main` automatically.

## 2. Infrastructure as code

**`render.yaml`** is a Render Blueprint. It records everything about the web
service that is not a secret: runtime, build and start commands, health check
path, auto-deploy, and the full list of environment variables. Secrets are only
named (`sync: false`). Their values are entered once in the Render dashboard
and are never in git.

- Build: `npm ci && npm run build`. The interface is built once, at deploy
  time.
- Start: `node src/server.js`. It only starts the server, so a restart after a
  crash takes seconds.
- Health check: `/api/health` (see §4 for why this is not `/api/ready`).

To apply it, go to Render → Blueprints → New Blueprint Instance, pick the
repository, and Render links the existing `reflection-diary` service by name.
After that, a change to `render.yaml` in git is a change to the service.

**`supabase/migrations/`** creates the whole database: tables, constraints,
row level security, triggers and the question bank. The CI job "Supabase driver
on PostgreSQL 16" applies the same files to an empty PostgreSQL on every push,
which proves the database can be rebuilt from the repository alone.

## 3. Containers

`Dockerfile` has two stages:

1. **build**: installs every dependency and builds the interface into `dist/`.
2. **run**: keeps only production dependencies, `src/`, `dist/`, `docs/`,
   `scripts/` and `supabase/`.

The run stage:

- runs as the unprivileged `node` user, not root;
- stores the memory driver's data under `/app/data`, declared as a volume;
- has a `HEALTHCHECK` on `/api/health`;
- starts `node` directly, not `npm`, so `SIGTERM` from `docker stop` reaches
  the server and it shuts down cleanly;
- excludes `.env`, `node_modules` and `.git` through `.dockerignore`.

```sh
docker compose up --build                     # http://localhost:3000
docker compose --profile monitoring up        # + Prometheus on http://localhost:9090
```

`docker-compose.yml` reads `.env` if it exists. It sets `restart: unless-stopped`
and `init: true`, so a crashed process is restarted by Docker. It keeps the data
in the named volume `diary-data`, so it survives a restart and a rebuild, and it
rotates logs (3 × 10 MB).

## 4. Monitoring and logging

### Health endpoints

| Endpoint | Question it answers | Who uses it |
| --- | --- | --- |
| `GET /api/health` | Is the process up? Never touches the database. | Render health check, Docker `HEALTHCHECK` |
| `GET /api/ready` | Can it work? Runs `select 1` on the database, gives up after `READY_TIMEOUT_MS` (2 s). Returns 503 + `Retry-After` when it cannot. | Uptime monitor, Prometheus |
| `GET /api/metrics` | How is it doing? Prometheus text format; protected by `METRICS_TOKEN` when that is set. | Prometheus or any compatible collector |

The split is deliberate. If the platform restarted the app whenever the
database was slow, an outage at Supabase would turn into a restart loop of a
healthy process, and a restart cannot bring a database back.

### Metrics

No metric carries a user id, an e-mail or any entry text. Routes are recorded as
patterns (`/api/history/day/:day`), not as real addresses.

| Metric | Meaning |
| --- | --- |
| `rd_http_requests_total{method,route,status}` | requests by route pattern and status |
| `rd_http_request_duration_seconds` | request duration histogram (50 ms … 10 s) |
| `rd_entry_analysis_total{outcome}` | AI analyses: `classified`, `failed`, `skipped` (no consent) |
| `rd_storage_up` | 1 when the last check reached the database, 0 when not |
| `process_uptime_seconds`, `process_resident_memory_bytes`, `nodejs_heap_used_bytes`, `nodejs_eventloop_lag_p99_seconds` | the process itself |

### Alerts (`ops/alerts.yml`)

| Alert | Condition | Severity |
| --- | --- | --- |
| DiaryDown | the metrics endpoint does not answer for 2 min | critical |
| DatabaseUnreachable | `rd_storage_up == 0` for 2 min | critical |
| HighErrorRate | more than 5 % of API requests are 5xx over 5 min | warning |
| SlowResponses | p95 latency above 2 s for 10 min | warning |
| AiAnalysisFailing | 3 or more failed analyses and none succeeded in 30 min | warning |

On Render (free plan), the same watching is done by:

- **An uptime monitor on `/api/ready`.** For example, UptimeRobot or Better
  Stack (free), checking every 5 minutes and sending an e-mail on failure. It
  also keeps the free instance from going to sleep during the pilot.
- **Render's own notifications.** They report a failed deploy and a failed
  health check by e-mail (set in the Render dashboard's notification settings).

### Logs

Every line is one JSON object (pino) on stdout. Render collects them in the
service's **Logs** tab, and a log stream can forward them elsewhere.

- Every request writes one line: `reqId`, `method`, `path`, `status`, `ms`
  and, when signed in, `userId`.
- 5xx responses are logged at `error`, 4xx at `warn`, and a database outage at
  `warn` with the message `storage unavailable`.
- The `X-Request-Id` response header matches the line's `reqId`. An error the
  participant sees shows the same id (`requestId`), so their report can be
  matched to one log line.
- Request bodies, passwords, tokens and entry text are never logged. A redact
  list is a second line of defence (`src/utils/logger.js`).
- At start-up the log says which storage, classifier and question source are
  in use. Each retry to reach the database is logged (`warn`), and so is
  giving up (`fatal`).

## 5. Fault tolerance: what happens when something fails

| Failure | What the service does | What the participant sees |
| --- | --- | --- |
| Database out of reach during a request | The pool gives up after 5 s (`connectionTimeoutMillis`). The error is recognised as an outage, not a bug (`src/utils/outage.js`) and answered with **503 + `Retry-After: 30`**. `rd_storage_up` becomes 0. | "The diary cannot reach its database right now. Nothing was lost — please try again in a minute." The entry draft stays on the device. |
| Database out of reach while checking the session | 503, **not** 401 | They stay logged in. An outage never logs anyone out. |
| Database drops an idle connection (restart, failover at Supabase) | The pool's `error` listener logs it and the pool reconnects on the next query. Without the listener Node would crash. | Nothing |
| Database down when the process starts | Retries with backoff (1, 2, 4, 8 s; `STARTUP_RETRIES`). If it is still down, the process stops with code 1 and a `fatal` log line, and the platform starts it again later. | The previous version keeps serving during a deploy |
| Claude API down or slow | Calls time out (`CLAUDE_TIMEOUT_MS`) with one retry. The entry is saved anyway, marked `classification_failed`, and counted in `rd_entry_analysis_total{outcome="failed"}`. | The entry is saved. The interface says the analysis is pending. |
| The process crashes | Docker (`restart: unless-stopped`, `init: true`) or Render starts a new one. Every confirmed write is already stored: the memory driver writes its file before it answers, and PostgreSQL commits before it answers. | A few seconds of "No connection". Nothing confirmed is lost. |
| Deploy or `docker stop` | `SIGTERM`: requests in progress finish, the storage is closed, and the process exits 0. It is forced after 5 s. | Nothing |
| Session expired | Any signed-in request that gets 401 sends the interface to the login page with a message. After logging in, they return to the screen they were on. | "Your session has ended. Please log in again." |

## 6. Failover tests

Every test below runs automatically: the first four with `npm test`, the
container test in CI on every push. The results are from the run on
9 December 2026.

| Test | How the failure is caused | Expected | Result |
| --- | --- | --- | --- |
| Database outage during requests (`tests/integration/resilience.test.js`) | The repository throws what `pg` throws when PostgreSQL is unreachable (`ECONNREFUSED`, also wrapped by Drizzle) | 503 + Retry-After, no internals in the body; `/health` 200; `rd_storage_up 0`; the next request after recovery gets 200 with no restart | passed |
| Outage while checking the token | `profiles.findById` fails | 503, not 401 (no logout) | passed |
| Write during an outage | `entries.create` fails, then works | 503, then 201 on resend; the entry is stored exactly once | passed |
| Readiness | The storage check fails, then recovers | `/ready` 503, then 200; `/health` 200 throughout | passed |
| AI analysis down | Classifier set to always fail | Entry 201, `analysis: failed`, counted in metrics | passed |
| Unreachable PostgreSQL (`tests/unit/ops.test.js`) | Real `pg` pool pointed at a closed port | Rejected as an outage | passed |
| Hanging PostgreSQL | A TCP server that accepts and never answers | `/ready` gives up after the timeout (≈ 0.3 s in the test) instead of hanging | passed |
| Dropped idle connection | The pool emits `57P01` (admin shutdown) | The process keeps running | passed |
| Graceful stop (`tests/integration/restart.test.js`) | `SIGTERM` to the real `node src/server.js` | Exit code 0; "shutting down" logged | passed |
| Crash | `SIGKILL` right after an entry was confirmed | A new process serves the account and both entries | passed |
| Database down at start-up | `DB_DRIVER=supabase` pointed at a closed port, 3 attempts | 2 retries (100 ms, 200 ms), then exit code 1 with a `fatal` line | passed |
| Container (`scripts/container-check.sh`, CI job "container") | The image run with a volume, `--init` and a restart policy; then `SIGKILL` to the server inside the container; then `docker stop`; then a new container on the same volume | Healthy; uid 1000 (not root); JSON logs; metrics; **Docker restarted it by itself** (RestartCount 1) and the entry survived; stop exit code 0; the redeployed container serves the same account and entry | passed (≈ 9 s) |

Run them yourself:

```sh
npm test                                     # every test above but the container one
docker build -t reflection-diary:ci . && sh scripts/container-check.sh
```

## 7. Runbook

### The diary does not answer

1. Render → service → **Events**: was there a failed deploy? If so, roll back
   with **Rollback** on the last good deploy.
2. **Logs**: look for `fatal` lines. `cannot reach the storage, giving up`
   means go to the next section. `Invalid configuration` means an environment
   variable is wrong or missing.
3. If the free instance was asleep, the first request takes about 30 s. The
   uptime monitor keeps it awake.

### The database is unreachable

1. Check `status.supabase.com` and the project's dashboard. The project may be
   paused after a week without activity on the free plan; press **Restore**.
2. Nothing to restart on Render: once the database answers, the next request
   works (tested above). `/api/ready` returns to 200 and `rd_storage_up` to 1.

### Errors in the log

Filter by `"level":"error"` and take the `reqId`. Every line of that request
carries it. A participant's error message shows the same id.

### Slow responses

Check `rd_http_request_duration_seconds` by route. `POST /api/entries` waits
for the AI analysis (up to `CLAUDE_TIMEOUT_MS`), so slowness there usually
means the Claude API is slow.

### The AI analysis fails

Entries are still saved. Check the Anthropic status page and the API key's
credit. When it works again, new entries are analysed as usual; the
participant can see which old entries are "topics pending".

## 8. Configuration for running the service

| Variable | Default | Meaning |
| --- | --- | --- |
| `METRICS_TOKEN` | empty (open) | Bearer token required by `/api/metrics` |
| `READY_TIMEOUT_MS` | 2000 | How long `/api/ready` waits for the database |
| `STARTUP_RETRIES` | 5 | Attempts to reach the database at start-up |
| `STARTUP_RETRY_DELAY_MS` | 1000 | First pause between attempts; doubles each time |
| `LOG_LEVEL` | info | pino level |
