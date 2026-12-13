"""Mutually exclusive local demo and signed bearer access."""

import os
import secrets
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.policy import AGENT_PERMISSIONS

bearer = HTTPBearer(auto_error=False)


def is_reviewer(actor: str) -> bool:
    return actor == "local-reviewer" or actor.startswith("reviewer:")


def signed_actor(token: str) -> str | None:
    issuer = os.getenv("AG_JWT_ISSUER")
    audience = os.getenv("AG_JWT_AUDIENCE")
    key = os.getenv("AG_JWT_PUBLIC_KEY")
    if not issuer or not audience or not key:
        raise HTTPException(503, "Incomplete signed access configuration")
    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            issuer=issuer,
            audience=audience,
            options={"require": ["exp", "iat", "sub", "role"], "strict_aud": True},
        )
        start, end = claims["iat"], claims["exp"]
        if type(start) is not int or type(end) is not int or not 0 < end - start <= 900:
            return None
        subject = claims["sub"]
        if not isinstance(subject, str) or not subject.strip() or len(subject) > 128 or not subject.isprintable():
            return None
        if claims["role"] == "reviewer":
            return "reviewer:" + subject
        if claims["role"] == "agent" and subject in AGENT_PERMISSIONS:
            return subject
    except (jwt.PyJWTError, TypeError, ValueError, OverflowError):
        return None
    return None


def identity(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> str:
    token = credentials.credentials if credentials else ""
    mode = os.getenv("AG_AUTH_MODE", "local")
    if mode not in ("local", "signed"):
        raise HTTPException(503, "Unknown authentication mode")
    if mode == "signed" or any(
        os.getenv(name) for name in ("AG_JWT_ISSUER", "AG_JWT_AUDIENCE", "AG_JWT_PUBLIC_KEY")
    ):
        actor = signed_actor(token)
        if actor:
            return actor
    else:
        reviewer = os.getenv("AG_REVIEW_TOKEN", "")
        agent = os.getenv("AG_AGENT_TOKEN", "")
        if not reviewer.strip() or reviewer == agent:
            raise HTTPException(503, "Configure separate local credentials")
        if secrets.compare_digest(token.encode(), reviewer.encode()):
            return "local-reviewer"
        if agent.strip() and secrets.compare_digest(token.encode(), agent.encode()):
            return "assistant_2"
    raise HTTPException(401, "Sign in to AgentGuard", headers={"WWW-Authenticate": "Bearer"})


def reviewer(actor: Annotated[str, Depends(identity)]) -> str:
    if not is_reviewer(actor):
        raise HTTPException(403, "Reviewer access required")
    return actor
