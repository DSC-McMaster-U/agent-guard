"""Local demo credentials. Tokens are never accepted from the tool-call body."""

import os
import secrets
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

bearer = HTTPBearer(auto_error=False)


def identity(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> str:
    reviewer = os.getenv("AG_REVIEW_TOKEN", "")
    agent = os.getenv("AG_AGENT_TOKEN", "")
    if not reviewer.strip() or reviewer == agent:
        raise HTTPException(503, "Configure separate local credentials")
    if credentials:
        token = credentials.credentials.encode()
        if secrets.compare_digest(token, reviewer.encode()):
            return "local-reviewer"
        if agent.strip() and secrets.compare_digest(token, agent.encode()):
            return "assistant_2"
    raise HTTPException(401, "Sign in to AgentGuard", headers={"WWW-Authenticate": "Bearer"})


def reviewer(actor: Annotated[str, Depends(identity)]) -> str:
    if actor != "local-reviewer":
        raise HTTPException(403, "Reviewer access required")
    return actor
