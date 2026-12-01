# Issue #134 validation — December 1, 2026

Validated the merged #144 integration on main `2e3dc3b` plus the App.tsx follow-up
that clears an old refresh error when retrying and labels retained results as
last known activity. The implementation PR changes only App.tsx. App.css already
contains the shared form/history integration styling from #144. The original ZIP
workspace was left untouched; work used a fresh checkout and feature branch.
No root or nested AGENTS.md exists in the checkout (the GitHub root lookup also
returned 404). PROJECT.md, CONTRIBUTING.md, the Sprint 2 shared contract, actual
form/client/backend code, issues #103/#106/#107/#134/#135/#140 and #134's review
handoff were read before editing.

## Real API/browser walkthrough

The actual FastAPI application and PostgreSQL 17 ran through Docker Compose under
the separate `agentguard134` project and named volume. Migration 001 was applied
to the initially empty database. Vite forwarded `/api` to port 8000; no mock
responses were used in the browser. Initial screenshots used local Chrome at 80%
zoom. Subsequent screenshots used the in-app browser's default narrow viewport.
The activity table scrolls horizontally at that width; screenshots show its
decision/details columns. Screenshots are unedited.

1. **Empty:** GET `/api/v1/tool-calls` returned HTTP 200 with `[]`. The dashboard
   showed “No activity yet.” (`01-empty-history.png`).
2. **Submit:** Clicking Internal filled the shared form without submitting.
   Evaluate email made a real POST; request
   `238fba5a-f0f6-4866-9dc7-47f4bd643145` returned allow/not_required, appeared
   once, and selected its details (`02-successful-submission.png`).
3. **Restart:** Restarted only the backend using `docker compose -p agentguard134
   restart backend`, preserving its PostgreSQL volume. A new browser page fetched
   and displayed that same request from GET, with empty form values and no
   in-memory submitted results (`03-persisted-after-restart.jpg`).
4. **Other decisions:** Denied returned block/not_required for
   `711bbcd9-2c23-4b30-93cb-ce8721e1f1c2`; External returned
   approval_required/pending for `78ee08bd-bb75-4d9e-8db6-70ec9b7acb8b`.
5. **Local preview:** Clicking Approve displayed “Local preview: Approved (not
   saved)” while the activity row and selected server record remained Pending
   approval. A subsequent real GET still returned pending
   (`04-unsaved-local-preview.jpg`, `history-after-restart.json`). No approval
   or execution endpoint was called. The source imports only the GET/POST
   evaluation client functions; no execution UI or calls were added.
6. **Real DB outage:** Stopped only the isolated DB (`docker compose -p
   agentguard134 stop db`). GET returned HTTP 503 with
   `{"detail":"Database unavailable"}`; `/health` remained HTTP 200. During
   Refresh activity, the loading indicator appeared and all three activity rows
   stayed visible (`05-refresh-loading.jpg`). On failure, the UI showed the
   HTTP 503 alert plus “Showing last known activity.” The same three rows,
   selected external request, unsaved preview and typed form values remained
   visible (`06-db-unavailable-preserves-activity.jpg`, `db-unavailable.json`).
7. **Recovery:** Started PostgreSQL again; Refresh activity succeeded and removed
   the error without reloading the page or losing those records. The initial
   outage waited for libpq's default connection timeout. A runtime-only Compose
   override subsequently set `PGCONNECT_TIMEOUT=3` for quicker local checks;
   backend source and committed Compose configuration were not changed.
8. **Saved review precedence:** Because #103 exposes no approval mutation API,
   directly updated only the isolated external record's database fixture to
   approval_status=approved. Clicking Refresh activity fetched that real saved
   state: the unsaved preview disappeared, the row became Approved and details
   said “A reviewer approved this request.” (`07-authoritative-server-approval.jpg`).
   This fixture change verifies reconciliation, not an implemented approval
   workflow. No tool executed and no email was sent.

## Automated validation

- Node 24.20.0, locked frontend install (`npm ci`).
- `npm run lint`: passed.
- `npm test`: 3 files, 58 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed (Vite 8.3.5).
- `git diff --check`: passed; only App.tsx changed in the implementation branch.
- Backend syntax check (`python -m compileall -q app`): passed.
- Backend plus evaluation tests: **251 passed**, no skips, including the four
  actual PostgreSQL storage tests. A separate `agentguard134_test` database was
  used so the test suite did not truncate walkthrough history. One existing
  Starlette/httpx deprecation warning was emitted.
- Six temporary Vitest/Testing Library App integration checks passed: initial
  loading/empty/refresh; record retention on 503 and clearing error during retry;
  rapid-submit guard and fresh POST versus stale GET with deduplication; local
  previews and saved approval precedence without preview resurrection; failed
  POST preserving results/values; aborted initial GET/late completion.
  The temporary file was removed from the checkout after validation. No test
  files, frameworks, public form props, dependencies or lockfiles were changed.
  Durable form tests remain #135's responsibility and App.test.tsx remains #140's.

The host Python/py launchers could not start, so backend checks used the project's
Python 3.14 Docker image with the repository mounted read-only and caches in
`/tmp`. Initial container attempts were corrected to include evaluation fixtures
and allow temporary bytecode caches. The final complete run passed above.

## Handoff for #140

Observable behavior: Refresh activity is disabled while GET is pending; the
loading status is independent of the retained table; retry clears an old history
error; failures show an alert while retaining known GET/POST records. Fresh POST
responses beat older GET snapshots for matching IDs. Saved final review state
removes a local preview; previews never alter stored decision/approval_status or
call a review/execution API. Aborted GET responses are ignored. ToolCallForm's
onSubmit/busy/error contract is unchanged for #135.

All #134 acceptance criteria were verified; no remaining #134 implementation or
walkthrough gaps were found. Approval APIs, execution, polling, routing and
redesign remain outside this issue.
