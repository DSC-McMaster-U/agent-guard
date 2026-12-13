#!/usr/bin/env bash
# For a new, disposable showcase project only. Reviews two seeded requests.
set -euo pipefail
cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME=agentguard-showcase
export AG_ENABLE_NOTES=1
export AG_REVIEW_TOKEN
AG_REVIEW_TOKEN=$(openssl rand -hex 32)
if [[ -n "$(docker volume ls -q --filter label=com.docker.compose.project=$COMPOSE_PROJECT_NAME)" ]]; then
  echo "Use a clean Docker host for the showcase check." >&2
  exit 1
fi
scripts/showcase.sh
base=http://127.0.0.1:5173/api/v1
api() {
  curl -fsS -H "Authorization: Bearer $AG_REVIEW_TOKEN" "$@"
}
api "$base/activity" | jq -e '
  .notes_enabled and .counts.all == 4 and .counts.allow == 1 and
  .counts.block == 1 and .counts.pending == 2 and .counts.findings == 1 and .counts.outbox == 1'
for pair in external:approve source:deny; do
  api -H "Content-Type: application/json" -d "{\"request_id\":\"demo-v1-${pair%:*}\",\"action\":\"${pair#*:}\"}" "$base/reviews" >/dev/null
done
docker compose restart backend
curl -fsS --retry 12 --retry-all-errors --retry-delay 1 http://127.0.0.1:8000/ready
api "$base/activity" | jq -e '.counts.approved == 1 and .counts.denied == 1 and .counts.pending == 0'
api "$base/activity?status=outbox" | jq -e '[.items[].request_id] | sort == ["demo-v1-external","demo-v1-internal"]'
if [[ "${1:-}" == "--browser" ]]; then
  cd frontend
  npm run test:e2e
fi
