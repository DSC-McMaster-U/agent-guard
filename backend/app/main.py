import json
import logging
import time
from datetime import UTC, datetime
from typing import Annotated

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import Connection
from pydantic import ValidationError

from app.access import identity, reviewer, is_reviewer
from app import rules
from app.security.sensitive import categories, inspect_payload
from app.activity import record_evaluation, router
from app.database import get_connection
from app.decision import combine_decision
from app.policy import NOTES_ENABLED, POLICY_VERSION, evaluate_policy
from app.schemas import NoteArguments, ToolCallRequest, ToolCallSummary
from app.security.prompt_injection import detect_prompt_injection
from app.storage import DuplicateRequestError, list_summaries, save_summary
from app.validation import validate_email_arguments

app = FastAPI()
app.include_router(router)


@app.middleware("http")
async def log_route(request: Request, call_next):
    started = time.monotonic()
    response = await call_next(request)
    route = request.scope.get("route")
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
        logging.getLogger("uvicorn.error").info(
            json.dumps(
                {
                    "route": getattr(route, "path", "unknown"),
                    "method": request.method,
                    "status": response.status_code,
                    "duration_ms": round((time.monotonic() - started) * 1000),
                }
            )
        )
    return response


@app.exception_handler(psycopg.Error)
async def database_error(_request: Request, _error: psycopg.Error):
    return JSONResponse(status_code=503, content={"detail": "Database unavailable"})


@app.get("/ready")
def readiness(connection: Annotated[Connection, Depends(get_connection)]):
    connection.execute(
        "SELECT evaluation FROM tool_calls JOIN reviews USING(request_id) JOIN simulated_outbox USING(request_id) LIMIT 0"
    )
    connection.execute("SELECT revision FROM policy_changes LIMIT 0")
    return {"status": "ready"}


@app.exception_handler(RequestValidationError)
async def validation_error_response(_request: Request, exc: RequestValidationError):
    # Missing fields can include the entire submitted email in the input value.
    details = [{key: error[key] for key in ("type", "loc", "msg")} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": details})


@app.get("/health")
def get_health():
    return {"status": "ok"}


@app.post("/api/v1/tool-calls", response_model=ToolCallSummary)
def create_tool_call(
    request: ToolCallRequest,
    actor: Annotated[str, Depends(identity)],
    connection: Annotated[Connection, Depends(get_connection)],
):
    if not is_reviewer(actor) and actor != request.agent_id:
        raise HTTPException(403, "Agent identity mismatch")
    if any(categories(field) for field in (request.request_id, request.agent_id, request.tool)):
        raise HTTPException(422, "Do not include sensitive information in identifiers")
    note = NOTES_ENABLED and request.tool == "notes.create"
    if request.tool == "email.send" or note:
        try:
            validate = NoteArguments.model_validate if note else validate_email_arguments
            request.arguments = validate(request.arguments).model_dump()
        except ValidationError as exc:
            errors = [
                {
                    **error,
                    "loc": ("body", "arguments") + tuple(error["loc"]),
                }
                for error in exc.errors(include_input=False)
            ]
            raise RequestValidationError(errors) from None

    revision, denied = rules.current(connection, lock=True)
    result = evaluate_policy(
        request.agent_id, request.tool, request.arguments, extra_denials=denied
    )

    if request.trigger_source is None:
        findings = []
    else:
        findings = detect_prompt_injection(
            request.trigger_source.content, request.trigger_source.type
        )
    sensitive = inspect_payload(request.arguments, request.original_goal)
    findings.extend(sensitive)
    final = combine_decision(result, findings)
    if sensitive:
        # A redacted payload cannot be meaningfully reviewed or executed.
        request.arguments = {"body": "[Content withheld]"}
        request.original_goal = "[Content withheld]"

    summary = ToolCallSummary(
        request_id=request.request_id,
        agent_id=request.agent_id,
        tool=request.tool,
        arguments=request.arguments,
        decision=final["decision"],
        reason=final["reason"],
        timestamp=datetime.now(UTC),
        approval_status="pending" if final["decision"] == "approval_required" else "not_required",
    )

    try:
        with connection:
            save_summary(connection, summary)
            record_evaluation(
                connection,
                summary,
                {
                    "goal": request.original_goal,
                    "sensitive_checked": True,
                    "policy": "demo-notes-v1" if note else f"{POLICY_VERSION}/r{revision}",
                    "rule": request.tool + "." + result["decision"]
                    if note or request.tool == "email.send"
                    else "tool.unsupported",
                    "policy_reason": result["reason"],
                    "actor": actor,
                    "source": request.trigger_source.type
                    if request.trigger_source and request.trigger_source.content.strip()
                    else None,
                    "findings": [
                        {"category": f["category"], "severity": f["severity"]} for f in findings
                    ],
                },
            )
    except DuplicateRequestError:
        raise HTTPException(
            status_code=409, detail="A request with this ID already exists"
        ) from None
    except psycopg.Error:
        raise HTTPException(status_code=503, detail="Database unavailable") from None
    return summary


@app.get(
    "/api/v1/tool-calls", response_model=list[ToolCallSummary], dependencies=[Depends(reviewer)]
)
def list_tool_calls(connection: Annotated[Connection, Depends(get_connection)]):
    try:
        return list_summaries(connection, limit=20)
    except psycopg.Error:
        raise HTTPException(status_code=503, detail="Database unavailable") from None


@app.get("/api/v1/outcome")
def outcome(
    request_id: str,
    actor: Annotated[str, Depends(identity)],
    connection: Annotated[Connection, Depends(get_connection)],
):
    """An agent can read only the disposition of a call it originally submitted."""
    if is_reviewer(actor):
        raise HTTPException(403, "Agent access required")
    record = connection.execute(
        """SELECT t.decision, t.approval_status, o.simulated_at IS NOT NULL
           FROM tool_calls t LEFT JOIN simulated_outbox o USING(request_id)
           WHERE request_id=%s AND agent_id=%s AND evaluation->>'actor'=%s""",
        (request_id, actor, actor),
    ).fetchone()
    if not record:
        raise HTTPException(404, "Unknown request")
    return {"decision": record[0], "approval_status": record[1], "simulated": record[2]}
