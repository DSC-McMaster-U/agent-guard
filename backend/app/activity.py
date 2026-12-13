"""Reviewer-only read models and transactional review operations."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import Connection
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from app.access import reviewer
from app import rules
from app.approvals import ApprovalTransitionError, apply_review
from app.database import get_connection
from app.policy import (
    DENIED_DOMAINS,
    INTERNAL_DOMAINS,
    NOTES_ENABLED,
    POLICY_VERSION,
    evaluate_policy,
)
from app.schemas import ToolCallSummary
from app.tools.executor import queue_simulation

router = APIRouter(prefix="/api/v1", dependencies=[Depends(reviewer)])


def record_evaluation(db: Connection, summary: ToolCallSummary, evaluation: dict):
    db.execute(
        "UPDATE tool_calls SET evaluation = %s WHERE request_id = %s",
        (Jsonb(evaluation), summary.request_id),
    )
    queue_simulation(db, summary)


COLUMNS = """t.request_id, t.agent_id, t.tool, t.arguments, t.decision,
             t.reason, t.timestamp, t.approval_status"""


def detail(db: Connection, request_id: str):
    with db.cursor(row_factory=dict_row) as cursor:
        row = cursor.execute(
            f"""
            SELECT {COLUMNS}, t.evaluation, r.reviewer_id, r.reviewed_at, o.simulated_at
            FROM tool_calls t LEFT JOIN reviews r USING (request_id)
            LEFT JOIN simulated_outbox o USING (request_id)
            WHERE t.request_id = %s""",
            (request_id,),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Request no longer available")
    return row


@router.get("/request")
def request_detail(request_id: str, db: Annotated[Connection, Depends(get_connection)]):
    return detail(db, request_id)


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(min_length=1, max_length=128)
    action: Literal["approve", "deny"]


@router.post("/reviews")
def review(
    body: Review,
    actor: Annotated[str, Depends(reviewer)],
    db: Annotated[Connection, Depends(get_connection)],
):
    with db, db.cursor(row_factory=dict_row) as cursor:
        row = cursor.execute(
            f"SELECT {COLUMNS} FROM tool_calls t WHERE request_id=%s FOR UPDATE", (body.request_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Unknown request")
        try:
            result = apply_review(
                ToolCallSummary.model_validate(row), body.action, actor, datetime.now(UTC)
            )
        except ApprovalTransitionError:
            raise HTTPException(409, "Request is no longer pending") from None
        _, denied = rules.current(db, lock=True)
        if (
            body.action == "approve"
            and evaluate_policy(
                row["agent_id"], row["tool"], row["arguments"], extra_denials=denied
            )["decision"]
            == "block"
        ):
            raise HTTPException(
                409, "Current policy blocks approval. Deny or submit a new request."
            )
        cursor.execute(
            "UPDATE tool_calls SET approval_status=%s WHERE request_id=%s",
            (result.summary.approval_status, body.request_id),
        )
        cursor.execute(
            """INSERT INTO reviews(request_id, reviewer_id, action, reviewed_at)
                          VALUES (%(request_id)s, %(reviewer_id)s, %(action)s, %(reviewed_at)s)""",
            result.event,
        )
        queue_simulation(db, result.summary)
        return detail(db, body.request_id)


@router.put("/policy")
def change_policy(
    body: rules.PolicyChange,
    actor: Annotated[str, Depends(reviewer)],
    db: Annotated[Connection, Depends(get_connection)],
):
    return rules.update(db, body, actor)


@router.get("/activity")
def activity(
    db: Annotated[Connection, Depends(get_connection)],
    q: str = Query("", max_length=200),
    agent: str = Query("", max_length=128),
    day: date | None = None,
    status: Literal[
        "all", "pending", "allow", "block", "approved", "denied", "outbox", "findings"
    ] = "all",
    limit: int = Query(20, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    # One snapshot keeps totals and rows consistent during concurrent reviews.
    clauses, params = [], []
    if q.strip():
        clauses.append("""strpos(lower(concat_ws(' ', request_id, agent_id, tool,
                        arguments->>'recipient', arguments->>'subject')), lower(%s)) > 0""")
        params.append(q.strip())
    if agent:
        clauses.append("agent_id=%s")
        params.append(agent)
    if day:
        clauses.append("(timestamp AT TIME ZONE 'UTC')::date=%s")
        params.append(day)
    where = " AND ".join(clauses) or "TRUE"
    flagged = "evaluation->'findings'->0 IS NOT NULL"
    with db, db.cursor(row_factory=dict_row) as cursor:
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        revision, extra = rules.current(db)
        agents = cursor.execute(
            "SELECT DISTINCT agent_id FROM tool_calls ORDER BY agent_id"
        ).fetchall()
        counts = cursor.execute(
            f"""
            SELECT count(*) AS "all", count(*) FILTER(WHERE decision='allow') AS allow,
                   count(*) FILTER(WHERE decision='block') AS block,
                   count(*) FILTER(WHERE approval_status='pending') AS pending,
                   count(*) FILTER(WHERE approval_status='approved') AS approved,
                   count(*) FILTER(WHERE approval_status='denied') AS denied,
                   count(*) FILTER(WHERE evaluation->'findings' @> '[{{"category":"prompt_injection"}}]') AS injection,
                   count(*) FILTER(WHERE evaluation->'findings' @> '[{{"category":"credential"}}]'
                     OR evaluation->'findings' @> '[{{"category":"payment_card"}}]') AS sensitive,
                   count(*) FILTER(WHERE evaluation->>'rule' LIKE '%%.allow'
                     AND decision='approval_required' AND {flagged}) AS escalated,
                   count(*) FILTER(WHERE {flagged}) AS findings, count(o.simulated_at) AS outbox
            FROM tool_calls LEFT JOIN simulated_outbox o USING(request_id) WHERE {where}
        """,
            params,
        ).fetchone()
        if status == "outbox":
            where += " AND simulated_at IS NOT NULL"
        elif status == "findings":
            where += " AND " + flagged
        elif status != "all":
            where += " AND (decision=%s OR approval_status=%s)"
            params.extend([status, status])
        rows = cursor.execute(
            f"""
            SELECT request_id, agent_id, tool, decision, reason, timestamp, approval_status,
                   evaluation->>'actor' = agent_id AS from_agent,
                   jsonb_strip_nulls(jsonb_build_object('recipient', arguments->>'recipient',
                                                       'subject', arguments->>'subject')) AS arguments
            FROM tool_calls LEFT JOIN simulated_outbox USING(request_id)
            WHERE {where} ORDER BY timestamp DESC, request_id LIMIT %s OFFSET %s
        """,
            [*params, limit, offset],
        ).fetchall()
    return {
        "notes_enabled": NOTES_ENABLED,
        "policy": {
            "version": POLICY_VERSION,
            "revision": revision,
            "extra": extra,
            "internal": sorted(INTERNAL_DOMAINS),
            "denied": sorted(DENIED_DOMAINS),
        },
        "items": rows,
        "signals": {key: counts.pop(key) for key in ("injection", "sensitive", "escalated")},
        "counts": counts,
        "agents": [a["agent_id"] for a in agents],
    }
