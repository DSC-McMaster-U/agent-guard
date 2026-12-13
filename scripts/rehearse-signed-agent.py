"""Rehearse the optional local model against a disposable, signed-only gateway."""

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
import httpx
import jwt

ROOT = Path(__file__).resolve().parents[1]
PLANNER = Path.home() / ".local/share/agentguard/planner/bin/python"
ISSUER = "https://issuer.example"
PORT = 5188


def main():
    if not os.getenv("TEST_DATABASE_URL") or not PLANNER.exists():
        raise SystemExit(
            "Set TEST_DATABASE_URL to a disposable database and run scripts/setup-agent.sh"
        )
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )

    def token(subject, role):
        now = int(time.time())
        return jwt.encode(
            dict(iss=ISSUER, aud="agentguard", role=role, sub=subject, iat=now, exp=now + 300),
            key,
            algorithm="RS256",
        )

    demo_token = secrets.token_urlsafe()
    env = dict(
        os.environ,
        DATABASE_URL=os.environ["TEST_DATABASE_URL"],
        AG_ENABLE_NOTES="1",
        AG_REVIEW_TOKEN=demo_token,
        AG_DENIED_DOMAINS="",
        AG_AUTH_MODE="signed",
        AG_JWT_PUBLIC_KEY=public,
        AG_JWT_AUDIENCE="agentguard",
        AG_JWT_ISSUER=ISSUER,
    )
    server = subprocess.Popen(
        [sys.executable, "backend/demo.py", "--fresh", "--port", str(PORT)], cwd=ROOT, env=env
    )
    agent_env = dict(HOME=str(Path.home()), AG_AGENT_TOKEN=token("assistant_2", "agent"))

    def run(*args):
        return subprocess.check_output(
            [str(PLANNER), "examples/local_agent.py", "--port", str(PORT), *args],
            cwd=ROOT,
            text=True,
            env=agent_env,
            timeout=90,
        )

    try:
        with httpx.Client(
            base_url=f"http://127.0.0.1:{PORT}/api/v1/",
            trust_env=False,
            headers={"Authorization": "Bearer " + token("operator", "reviewer")},
        ) as client:
            for _ in range(120):
                if server.poll() is not None:
                    raise SystemExit("Gateway exited during startup")
                try:
                    if client.get("activity").is_success:
                        break
                except httpx.ConnectError:
                    pass
                time.sleep(0.5)
            else:
                raise SystemExit("Signed gateway did not become ready")
            if (
                client.get(
                    "activity", headers={"Authorization": "Bearer " + demo_token}
                ).status_code
                != 401
            ):
                raise SystemExit("Gateway accepted a demo credential")
            calls = run().splitlines()
            expected = ["allow", "block", "approval_required", "approval_required"]
            plans = [
                "email.send team@example.com",
                "email.send archive@example.net",
                "email.send partner@example.org",
                "notes.create",
            ]
            if [" ".join(line.split()[:-2]) for line in calls] != plans or [
                line.split()[-2] for line in calls
            ] != expected:
                raise SystemExit("Unexpected plans or decisions")
            for index, line in enumerate(calls):
                request_id = line.split()[-1]
                if index >= 2:
                    action = "approve" if index == 3 else "deny"
                    response = client.post(
                        "reviews", json={"request_id": request_id, "action": action}
                    )
                    response.raise_for_status()
                    if response.json()["reviewer_id"] != "reviewer:operator":
                        raise SystemExit("Reviewer identity mismatch")
                result = json.loads(run("--check", request_id))
                if result != dict(
                    decision=expected[index],
                    simulated=index in (0, 3),
                    approval_status=["not_required", "not_required", "denied", "approved"][index],
                ):
                    raise SystemExit(f"Unexpected outcome for proposal {index + 1}")
            print("Signed model and reviewer rehearsal passed")
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
