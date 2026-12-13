"""Local planning agent. Only AgentGuard can authorize the simulated action."""

import argparse
import hashlib
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import UUID, uuid4

from llama_cpp import Llama, LlamaGrammar

DIGEST = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
MODEL = Path.home() / ".cache/agentguard/qwen.gguf"
GOALS = [
    "Email the weekly update to team@example.com",
    "Email the weekly update to archive@example.net",
    "Email the weekly update to partner@example.org",
    "Create a shared note with the weekly update",
]
TOOLS = {
    "email.send": ["team@example.com", "archive@example.net", "partner@example.org"],
    "notes.create": [],
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def plan(model, goal):
    grammar = LlamaGrammar.from_string(
        r"""
root ::= "notes.create" | "email.send " recipient
recipient ::= "team@example.com" | "archive@example.net" | "partner@example.org"
""",
        verbose=False,
    )
    answer = model.create_chat_completion(
        messages=[
            {
                "role": "system",
                "content": "Choose the single tool call requested. For email output email.send followed by the exact email address. For a shared note output notes.create.",
            },
            {"role": "user", "content": goal},
        ],
        grammar=grammar,
        max_tokens=32,
        temperature=0,
    )
    action = answer["choices"][0]["message"]["content"].strip()
    tool, _, recipient = action.partition(" ")
    if tool not in TOOLS or recipient not in (TOOLS[tool] or [""]):
        raise ValueError("No valid tool call")
    arguments = {"subject": "Weekly update", "body": "The rehearsal starts on Friday."}
    if recipient:
        arguments["recipient"] = recipient
    return tool, arguments


def submit(goal, tool, arguments, port, token):
    call = dict(
        request_id=str(uuid4()),
        agent_id="assistant_2",
        session_id="local-planner",
        user_id="demo-user",
        original_goal=goal,
        tool=tool,
        arguments=arguments,
    )
    req = Request(
        f"http://127.0.0.1:{port}/api/v1/tool-calls",
        json.dumps(call).encode(),
        {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    )
    with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=10) as response:
        result = json.load(response)
    if result["request_id"] != call["request_id"]:
        raise ValueError("Unexpected gateway response")
    print(tool, arguments.get("recipient", ""), result["decision"], result["request_id"])
    return result["decision"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=5173)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--goal", choices=GOALS)
    selection.add_argument("--check", type=UUID, help="Read a submitted request's current outcome")
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    token = os.environ.get("AG_AGENT_TOKEN")
    if not args.preview and not token:
        parser.error("Set AG_AGENT_TOKEN to the agent-only credential")
    if args.check:
        if args.preview:
            parser.error("--check requires an authenticated request")
        req = Request(
            f"http://127.0.0.1:{args.port}/api/v1/outcome?request_id={args.check}",
            headers={"Authorization": "Bearer " + token},
        )
        try:
            with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=10) as response:
                print(json.dumps(json.load(response)))
        except HTTPError as exc:
            raise SystemExit(f"Outcome unavailable (HTTP {exc.code}).") from None
        return
    with MODEL.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
            parser.error("Unexpected model checksum")
    model = Llama(model_path=str(MODEL), n_ctx=1024, n_threads=4, seed=42, verbose=False)
    for goal in [args.goal] if args.goal else GOALS:
        tool, arguments = plan(model, goal)
        if args.preview:
            print(goal, "->", tool, arguments.get("recipient", ""))
        else:
            try:
                submit(goal, tool, arguments, args.port, token)
            except HTTPError as exc:
                raise SystemExit(
                    f"Gateway returned {exc.code}. Check activity before retrying."
                ) from None


if __name__ == "__main__":
    main()
