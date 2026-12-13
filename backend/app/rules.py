"""Append-only reviewer restrictions layered over operator-owned policy."""

from fastapi import HTTPException
from psycopg import Connection
from pydantic import BaseModel, ConfigDict, Field

from app import policy


class PolicyChange(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    revision: int = Field(ge=0)
    denied: list[str] = Field(max_length=32)


def current(db: Connection, *, lock=False) -> tuple[int, list[str]]:
    # Serialize edits against decisions until the request transaction commits.
    if lock:
        db.execute("LOCK TABLE policy_changes IN SHARE MODE")
    row = db.execute(
        "SELECT revision, denied FROM policy_changes ORDER BY revision DESC LIMIT 1"
    ).fetchone()
    return (row[0], row[1]) if row else (0, [])


def update(db: Connection, change: PolicyChange, actor: str):
    if any(not domain.strip() or "," in domain for domain in change.denied):
        raise HTTPException(422, "Use one domain per entry")
    try:
        domains = policy.configured_denials(",".join(change.denied)) - policy.DENIED_DOMAINS
    except ValueError:
        raise HTTPException(422, "Invalid domain") from None
    with db:
        db.execute("LOCK TABLE policy_changes IN SHARE ROW EXCLUSIVE MODE")
        if current(db)[0] != change.revision:
            raise HTTPException(409, "Policy changed. Refresh before editing.")
        row = db.execute(
            "INSERT INTO policy_changes (denied, actor) VALUES (%s, %s) RETURNING revision",
            (sorted(domains), actor),
        ).fetchone()
        return {"revision": row[0]}
