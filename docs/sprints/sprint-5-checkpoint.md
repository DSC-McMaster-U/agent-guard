# Sprint 5 checkpoint and January handoff

Verified December 13, 2026. Sprint 5 ended December 1. This checkpoint separates that baseline from subsequent maintenance work.

| Area | Working | Mocked or missing |
| --- | --- | --- |
| December 1 baseline `2e19962` | FastAPI validated and evaluated requests. PostgreSQL stored summaries. A second TestClient read the three IDs below. | Browser approval preview, pure transition logic and simulated adapter were separate. No persisted review endpoint. |
| Maintenance build `0af88c2` | Reviewer-only activity, decision trace, atomic review and simulated outbox. The Compose check restarted the backend and verified the approved and denied outcomes. | Local bearer credentials and fictional tool calls. No production identity or real dispatch. |
| Evaluation | Default policy fixtures and prompt-injection fixtures run independently. | Small controlled inputs. No general accuracy estimate or sensitive-data detector in this walkthrough. |
| Presentation | Clean local checkout, PostgreSQL 18, Node 24, Python 3.12 and Chromium. Compose tested on GitHub with PostgreSQL 17 and Python 3.14. | A second teammate still needs to rehearse on a separate machine. |

[Compose restart evidence](https://github.com/DSC-McMaster-U/agent-guard/actions/runs/49138299404/job/151157077671) · [Storage checks](https://github.com/DSC-McMaster-U/agent-guard/actions/runs/49138299364) · [Dashboard PR](https://github.com/DSC-McMaster-U/agent-guard/pull/162)

![An internal recipient escalated to review after the detector flagged the source](gateway-trace.png)

## Reproduce the baseline

In a separate checkout of `2e19962`, install its backend development requirements, set `DATABASE_URL` to a fresh disposable PostgreSQL database and apply only `backend/migrations/001_tool_calls.sql`. From `backend/` run:

```python
from fastapi.testclient import TestClient
from app.main import app

with TestClient(app) as client:
    for suffix in ("com", "net", "org"):
        call = dict(request_id="nov-" + suffix, agent_id="assistant_2", user_id="demo",
                    session_id="demo", original_goal="Send update", tool="email.send",
                    arguments=dict(recipient="team@example." + suffix,
                                   subject="Update", body="Fictional"))
        result = client.post("/api/v1/tool-calls", json=call)
        print(result.status_code, result.json()["decision"])
with TestClient(app) as client:
    print([(r["request_id"], r["decision"]) for r in client.get("/api/v1/tool-calls").json()])
```

All three returned HTTP 200. The saved results were `nov-com` allowed, `nov-net` blocked and `nov-org` awaiting approval. Do not reuse this unauthenticated example against the newer API.

## Reproduce the integrated build

Use [the walkthrough](../showcase.md) or run `scripts/verify-showcase.sh` on a clean disposable Docker host with jq. The latter consumes two seeded reviews. The outbox after restart contained only `demo-v1-internal` and `demo-v1-external`. The blocked and denied examples were absent.

With backend development dependencies installed, set `TEST_DATABASE_URL` to a separate disposable PostgreSQL database. Run from the repository root:

```bash
(cd backend && python -m pytest -q)
(cd frontend && npm ci && npm run lint && npm run typecheck && npm test && npm run build)
python -m pytest evaluation/ -q
python evaluation/run_policy_cases.py
python evaluation/run_detector_cases.py
```

Observed 227 backend, 116 frontend and 53 evaluation tests passing. [Browser tests](../../frontend/README.md#browser-tests) with notes enabled passed all 16 cases, including five widths, failure recovery and both review outcomes. The lockfile refresh at `f25223d` also passed frontend and browser tests. Refresh the offline summary with `python evaluation/dashboard_snapshot.py` under default policies when fixtures change.

## Fallback

Run the two evaluation commands above without a database. Policy agreement was 12 of 12. The detector flagged six attacks and one benign case, cleared four benign cases and missed one attack. This fallback demonstrates decisions only. Use the recording to illustrate persistence separately.

## January handoff

- [x] Backend verified a single accepted review under contention, rollback on failure and policy recheck before approval.
- [x] Full Stack connected the reviewer interface to persisted history and the simulated outbox. Browser tests exercise failed refresh and uncertain submission.
- [x] Infrastructure verified Compose startup and backend restart in CI. [PR #161](https://github.com/DSC-McMaster-U/agent-guard/pull/161) delivered the frontend service.
- [ ] January 5–8, lead and second tester: confirm event date, freeze showcase features on January 7 and repeat the walkthrough from a clean machine by January 8.
- [ ] January 9–10, lead: record the accepted revision, outstanding limits and fallback. Keep it ready January 11–18.
- [ ] January 19–February 1, workstream leads: triage feedback, recheck validation and recovery, and stabilize the late-January MVP. Retain March 22 for the release candidate and end of March for the final showcase.

See the [sprint plan](../../PROJECT.md#december-showcase-preparation). December preparation remains optional.
