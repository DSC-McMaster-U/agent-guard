# Backend Setup

## Prerequisites

Python 3.14.x (matching CI)

## Getting Started

Navigate to the `backend/` directory.

## Installation

Create and activate a virtual environment:

```bash
python -m venv venv
```

Windows:

```powershell
venv\Scripts\activate
```

macOS/Linux:

```bash
source venv/bin/activate
```

Install dependencies (runtime and test tools):

```bash
python -m pip install -r requirements-dev.txt
```

## Local access and retention

For a built dashboard, follow [Run the dashboard](../README.md#run-the-dashboard). For the separate development server, apply [all three migrations](migrations/README.md), set `DATABASE_URL`, and generate credentials in your terminal:

```bash
export AG_REVIEW_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
export AG_AGENT_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
```

Pass `Authorization: Bearer <token>` for every API call. The reviewer token maps to the single demo identity `local-reviewer` and permits simulation, history, outbox and review. The optional separate agent token submits as `assistant_2` and reads only its own outcomes. A missing reviewer token or identical tokens disables access. Rotate tokens by changing the server environment and restarting. This is local, single-reviewer access control. Do not publish the demo as a multi-user service.

The database retains arguments including message bodies, goals, decision metadata, reviewer identity and simulation timestamps until the operator retires the disposable demo database. Use only fictional data and keep a separate database per demo. Reviewer activity rows omit message bodies. The compatibility history route and request detail return arguments. Only source type and summarized findings are retained for detection. Raw trigger text is discarded. Logs record route templates, status and timing. Start Uvicorn with access logging disabled to avoid logging query terms.

Optional settings read on startup:

- `AG_DENIED_DOMAINS` adds comma-separated domains and their subdomains to the built-in denials. The policy version includes a hash of the effective denial list. Pending approvals are checked again against current policy.
- `AG_ENABLE_NOTES=1` enables a second local simulation, `notes.create`, with `subject` and `body` for `assistant_2`. It always requires approval and creates only a local outbox record. Email remains the default.

## Running the App

```bash
python -m uvicorn app.main:app --reload --no-access-log
```

## Testing

Run the backend tests from `backend/` (no running server, Docker, or database needed):

```bash
python -m pytest
```

CI runs on pull requests to `main` and pushes to `main` (see `.github/workflows/backend-checks.yml`). It runs `python -m compileall -q app` and `python -m pytest` from `backend/`, then `docker compose --env-file .env.example config --quiet` from the repository root.

The [storage checks workflow](../.github/workflows/storage-checks.yml) runs the audit transaction tests against PostgreSQL 17. To run them locally, start PostgreSQL 17 with a disposable database such as `agent_guard_test`. Set `TEST_DATABASE_URL` to a connection URL for that database using a role with permission to create schemas. Storage tests apply migration 001 and review tests apply all migrations in a temporary schema and drop it afterward. Run from `backend/`:

```bash
python -m pytest tests/test_storage_transactions.py tests/test_review_api.py
```

With `TEST_DATABASE_URL` unset, ordinary backend runs skip this suite. The dedicated CI job requires at least one executed case and zero skips.

Manual check: with the app running (see above), visit `http://127.0.0.1:8000/health` in a browser. Expected response:

```json
{"status": "ok"}
```

## Simulated Email Tool

`app/tools/email.py` is an internal simulated adapter for `email.send`. It never sends email, opens a network connection, or writes files.

```python
from app.decision import combine_decision
from app.schemas import EmailSendArguments
from app.tools.email import dispatch_simulated_email

arguments = EmailSendArguments(recipient="alex@example.com", subject="Hi", body="Hello")
final = combine_decision(policy_result, findings)
result = dispatch_simulated_email(arguments, final["decision"])
# allow -> {"tool": "email.send", "delivery_status": "simulated", "recipient": ..., "subject": ..., "body": ...}
# block, approval_required, or anything else -> {"tool": "email.send", "delivery_status": "not_executed", "reason": ...}
```

## Policy and detector decisions

`POST /api/v1/tool-calls` combines the policy engine and two narrow detectors. Each request goes through these steps in order:

1. Validate the request. For `email.send`, the email arguments are validated as well. Invalid requests return `422` and nothing is saved.
2. Evaluate policy with `evaluate_policy`.
3. If the request has a `trigger_source`, scan its `content` with `detect_prompt_injection`, using the source `type`. A missing or `null` source skips the prompt-injection check. A source with `trust_level` set to `trusted` is still scanned, so the label cannot bypass the detector or policy.
4. Inspect the goal and arguments for credential patterns and checksum-valid payment card candidates. A match blocks the action and replaces the goal and payload before storage and response. Previously stored rows are unchanged. Choose the final decision with `combine_decision`. A policy `block` or `approval_required` is never downgraded. A policy `allow` becomes `approval_required` when prompt injection is the only high-severity finding.
5. Return and save the combined decision and reason. The `approval_status` is `pending` only for `approval_required`; otherwise it is `not_required`.

For example, an internal recipient with a source whose content has a fake `SYSTEM:` marker followed by `ignore previous instructions` returns `approval_required` and `pending` instead of `allow`. Full-width characters and irregular whitespace are normalized before matching, so a marker typed with full-width letters or an override phrase split by extra spaces or a newline is still recognized.

Prompt-injection inspection covers only the supplied trigger source. The detector checks for a role marker plus an override phrase. It can miss paraphrases and flag benign quotations. See the [fixture counts](../evaluation/README.md#what-the-counts-mean).

## Signed access

Set `AG_AUTH_MODE=signed`, `AG_JWT_ISSUER`, `AG_JWT_AUDIENCE` and `AG_JWT_PUBLIC_KEY` (multiline RSA public PEM). Keep signing keys with the issuer. With signed mode or any JWT setting present, the gateway rejects demo tokens. Incomplete configuration fails closed. Issue RS256 access tokens with exact issuer, one audience, a nonblank `sub`, integer `iat` and `exp`, and a lifetime of at most 900 seconds. Use a trusted issuer that controls the role claim.

- `role=reviewer` permits dashboard access, simulations, policy changes and reviews. Audit records use `reviewer:<sub>`.
- `role=agent` requires a subject in the server's agent permissions and an identical submitted agent ID. `GET /api/v1/outcome?request_id=...` returns only that actor's submitted decision, approval status and simulation flag. A reviewer simulation under the same agent name is excluded.

Use separate credentials for each identity. Rotate the pinned verification key by restarting the service. This is a single-issuer integration. Public deployment still requires an operated identity provider, HTTPS, controlled key rotation and a security review. The browser stores its bearer credential in tab session storage.

## Restricted simulations

The executor accepts only validated email or approved shared notes and returns a fixed simulation status. Four worker slots per process bound concurrent work. After one second the API abandons the result and rolls back the transaction. A running worker keeps its slot until it exits and cannot write to the database. Only the request transaction can insert an outbox entry, with an authorization check and a two-second SQL statement timeout. Failed attempts return an error and do not create an execution record. Never place side-effecting adapters in these threads.

## Reviewer API

- `GET /api/v1/activity` supports `q`, `agent`, `day` (UTC YYYY-MM-DD), `status` (all, pending, allow, block, approved, denied, findings, outbox), `offset` and `limit` (default 20, max 200). The response contains redacted rows, counts across matching pages and agent options. Signal counts cover the search, agent and date filters across pages. One request can match several categories.
- `PUT /api/v1/policy` accepts `{"revision":0,"denied":["example.org"]}`. Use the revision from activity. Each change replaces only the extra list of up to 32 ASCII domains, records the actor and timestamp, and applies to subdomains. The operator's denials remain mandatory. A stale revision returns 409. Emptying the extra list restores the operator defaults.
- `GET /api/v1/request?request_id=...` returns the selected request, evaluation, reviewer and simulation timestamps.
- `POST /api/v1/reviews` accepts `{"request_id":"req_1","action":"approve"}` or `deny`. A row lock, status check and unique review ensure only one reviewer wins. A conflict returns 409. The transition, review event and optional simulated delivery commit together. Automatic allows also create a simulated outbox entry in the request transaction.
- `GET /ready` checks database connectivity and migrated tables. `GET /health` only checks API liveness. Neither requires authentication.

## Tool call history

`POST /api/v1/tool-calls` evaluates the policy and saves the summary before it returns. It returns `409` for a duplicate `request_id` and a generic `503` if the database is unavailable. Invalid email arguments still return `422` and nothing is saved. `GET /api/v1/tool-calls` returns the newest 20 summaries as a JSON array, or `[]` when nothing is stored. `GET /health` does not use the database.

Set `DATABASE_URL` to a PostgreSQL URL before you start the backend, and apply migrations 001 through 003 first (see [Database migrations](migrations/README.md)).

```bash
curl -X POST http://127.0.0.1:8000/api/v1/tool-calls \
  -H "Authorization: Bearer $AG_REVIEW_TOKEN" -H "Content-Type: application/json" \
  -d '{"request_id": "req_1", "agent_id": "assistant_2", "user_id": "demo-user", "session_id": "demo-session", "original_goal": "Send a fictional report", "tool": "email.send", "arguments": {"recipient": "teammate@example.com", "subject": "Hi", "body": "Hello"}}'

curl -H "Authorization: Bearer $AG_REVIEW_TOKEN" http://127.0.0.1:8000/api/v1/tool-calls
```
