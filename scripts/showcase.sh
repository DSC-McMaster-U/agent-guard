#!/usr/bin/env bash
# Use a dedicated Compose project. A repeat run preserves earlier decisions.
set -euo pipefail
cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME=agentguard-showcase
export AG_ENABLE_NOTES=1
if [[ -z "${AG_REVIEW_TOKEN:-}" ]]; then
  AG_REVIEW_TOKEN=$(openssl rand -hex 32)
  export AG_REVIEW_TOKEN
  printf 'Private reviewer token for this run: %s\n' "$AG_REVIEW_TOKEN" >/dev/tty
fi
docker compose build backend frontend
docker compose up -d --wait db
docker compose run --rm --no-deps backend python -c 'import os, demo; demo.prepare(os.environ["DATABASE_URL"], True)'
docker compose up -d --wait frontend
curl -fsS http://127.0.0.1:8000/ready
printf '\nOpen http://127.0.0.1:5173 and sign in with your reviewer token.\n'
