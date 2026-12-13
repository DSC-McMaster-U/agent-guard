"""Only pure local simulations run in workers. The caller owns the database transaction."""

from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore

from fastapi import HTTPException
from psycopg import Connection

from app.schemas import NoteArguments, ToolCallSummary
from app.security.sensitive import inspect_payload
from app.tools.email import dispatch_simulated_email
from app.validation import validate_email_arguments

LIMIT = 4
TIMEOUT = 1.0
_workers = ThreadPoolExecutor(max_workers=LIMIT)
_slots = BoundedSemaphore(LIMIT)


def _simulate(summary: ToolCallSummary) -> str:
    if inspect_payload(summary.arguments, ""):
        raise ValueError("Restricted content")
    if summary.tool == "email.send":
        validated = validate_email_arguments(summary.arguments)
        result = dispatch_simulated_email(validated, "allow")
        if result.get("delivery_status") == "simulated" and result.get("tool") == summary.tool:
            return "simulated"
    elif summary.tool == "notes.create" and summary.approval_status == "approved":
        NoteArguments.model_validate(summary.arguments)
        return "simulated"
    raise ValueError("Unsupported simulation")


def queue_simulation(db: Connection, summary: ToolCallSummary):
    if not (
        (summary.decision == "allow" and summary.approval_status == "not_required")
        or (summary.decision == "approval_required" and summary.approval_status == "approved")
    ):
        return
    if not _slots.acquire(blocking=False):
        raise HTTPException(503, "Simulation capacity reached")
    try:
        task = _workers.submit(_simulate, summary)
    except RuntimeError:
        _slots.release()
        raise HTTPException(503, "Simulation unavailable") from None
    # A timed-out task cannot write or deliver anything. Hold its slot until it exits.
    task.add_done_callback(lambda _: _slots.release())
    try:
        status = task.result(timeout=TIMEOUT)
    except TimeoutError:
        raise HTTPException(504, "Simulation timed out") from None
    except Exception:
        raise HTTPException(409, "Unable to simulate this request") from None
    if status != "simulated":
        raise HTTPException(409, "Invalid simulation result")
    db.execute("SET LOCAL statement_timeout = '2s'")
    saved = db.execute(
        """INSERT INTO simulated_outbox(request_id)
           SELECT t.request_id FROM tool_calls t LEFT JOIN reviews r USING(request_id)
           WHERE t.request_id = %s AND t.tool = %s AND t.evaluation IS NOT NULL
           AND ((t.decision='allow' AND t.approval_status='not_required')
             OR (t.decision='approval_required' AND t.approval_status='approved' AND r.action='approve'))
           RETURNING request_id""",
        (summary.request_id, summary.tool),
    ).fetchone()
    if not saved:
        raise HTTPException(409, "No authorized action")
