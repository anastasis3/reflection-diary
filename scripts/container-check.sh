#!/usr/bin/env sh
# Runs the container image the way production would, and breaks it on purpose.
#
#   sh scripts/container-check.sh [image]      (default image: reflection-diary:ci)
#
# 1. starts the image with a volume, --init and a restart policy
# 2. checks: ready, healthy (Docker HEALTHCHECK), not root, JSON logs, metrics
# 3. writes an account and an entry
# 4. crash: kills the server process with SIGKILL inside the container
#    → Docker restarts the container by itself; the entry is still there
# 5. graceful stop: docker stop → exit code 0 (SIGTERM reached the server)
# 6. a new container on the same volume serves the same data (a redeploy)
#
# Used by CI (.github/workflows/ci.yml, job "container") and by hand.
# The results are recorded in docs/operations.md (Failover tests).
set -eu

IMAGE="${1:-reflection-diary:ci}"
NAME=rd-check
VOLUME=rd-check-data
PORT="${PORT:-3999}"
BASE="http://127.0.0.1:$PORT"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

step() { printf '\n--- %s\n' "$1"; }
fail() { echo "FAIL: $1"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }

wait_ready() {
  i=0
  until curl -sf "$BASE/api/ready" >/dev/null 2>&1; do
    i=$((i + 1)); [ "$i" -gt 60 ] && fail "not ready after 30 s"
    sleep 0.5
  done
}

run() {
  docker run -d --name "$NAME" --init --restart unless-stopped \
    -p "$PORT:3000" -v "$VOLUME:/app/data" \
    -e JWT_SECRET=container-check-secret -e LOG_LEVEL=info \
    "$IMAGE" >/dev/null
}

json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const v=JSON.parse(s);console.log($1)})"; }

step "start"
docker volume create "$VOLUME" >/dev/null
run
wait_ready
curl -sf "$BASE/api/ready"; echo

step "not running as root"
[ "$(docker exec "$NAME" id -u)" != "0" ] || fail "the server runs as root"
echo "uid $(docker exec "$NAME" id -u)"

step "Docker health check"
i=0
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME")" = healthy ]; do
  i=$((i + 1)); [ "$i" -gt 90 ] && fail "the container never became healthy"
  sleep 1
done
echo healthy

step "an account and an entry"
TOKEN=$(curl -sf -X POST "$BASE/api/auth/register" -H 'content-type: application/json' \
  -d '{"email":"container@example.test","password":"correct horse battery","acceptPrivacyNotice":true,"acceptAiProcessing":true}' | json 'v.token')
curl -sf -X POST "$BASE/api/entries" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"text":"Written before the crash."}' >/dev/null
echo saved

step "logs are one JSON object per line"
docker logs "$NAME" 2>/dev/null | tail -1 | json '"level=" + v.level + " msg=" + v.msg'

step "metrics"
curl -sf "$BASE/api/metrics" | grep -E '^rd_(storage_up|http_requests_total\{method="POST",route="/api/entries")' || fail "no metrics"

step "crash: SIGKILL to the server process inside the container"
docker exec "$NAME" node -e "
  const fs = require('fs');
  for (const p of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      const cmd = fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0');
      if (cmd[0].endsWith('node') && cmd[1] === 'src/server.js') { process.kill(+p, 'SIGKILL'); console.log('killed pid ' + p); }
    } catch {}
  }" || true
i=0
until [ "$(docker inspect -f '{{.RestartCount}}' "$NAME")" -ge 1 ]; do
  i=$((i + 1)); [ "$i" -gt 30 ] && fail "Docker did not restart the container"
  sleep 0.5
done
wait_ready
echo "restarted by Docker (RestartCount=$(docker inspect -f '{{.RestartCount}}' "$NAME"))"
curl -sf "$BASE/api/entries" -H "authorization: Bearer $TOKEN" | json 'v.entries.map(e=>e.text).join(" | ")' | grep -q "Written before the crash." \
  || fail "the entry was lost in the crash"
echo "the entry survived the crash"

step "graceful stop"
docker stop -t 10 "$NAME" >/dev/null
CODE=$(docker inspect -f '{{.State.ExitCode}}' "$NAME")
[ "$CODE" = 0 ] || fail "docker stop ended with exit code $CODE, expected 0"
docker logs "$NAME" 2>/dev/null | grep -q '"shutting down"' || fail "no shutdown line in the log"
echo "exit code 0, shut down cleanly"

step "a new container on the same volume (a redeploy)"
docker rm "$NAME" >/dev/null
run
wait_ready
LOGIN=$(curl -sf -X POST "$BASE/api/auth/login" -H 'content-type: application/json' \
  -d '{"email":"container@example.test","password":"correct horse battery"}' | json 'v.token')
curl -sf "$BASE/api/entries" -H "authorization: Bearer $LOGIN" | json 'v.entries.length' | grep -qx 1 || fail "data missing after redeploy"
echo "same account, same entry"

printf '\nAll container checks passed.\n'
