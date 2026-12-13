# Run a local model through AgentGuard

This optional rehearsal uses [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67) on the CPU. The model chooses a tool and destination from four fictional choices. The client constructs a fixed weekly update, creates a unique request ID and submits the proposed call over loopback. FastAPI owns policy, detection, review and the local outbox. The model has no email provider, arbitrary URL, shell or filesystem tool.

## Prepare before presenting

From the repository root on Linux with Bash, curl, sha256sum and Python 3.12 with venv, run:

```bash
PYTHON=python3.12 scripts/setup-agent.sh
```

The installer creates a separate environment in `~/.local/share/agentguard/planner` and downloads a 491 MB model once. The launcher checks the model SHA-256 before inference. Preview mode prints plans without sending anything. After setup, model inference works offline. Use a platform with a compatible llama-cpp-python CPU wheel.

Use the default policy and a dedicated local Compose project. In a clean terminal without database or reviewer credentials, run:

```bash
export AG_AGENT_TOKEN="$(openssl rand -hex 32)"
scripts/showcase.sh
```

Sign in privately using the reviewer token printed by the script. Leave both credentials out of screenshots and shared logs. With the dashboard open, run in that same terminal:

```bash
planner="$HOME/.local/share/agentguard/planner/bin/python"
"$planner" examples/local_agent.py
```

For the [local launcher](../README.md#local-launcher), pass the same agent credential to the gateway, enable `AG_ENABLE_NOTES=1` and keep the model process separate from database credentials and reviewer tokens. Port 5173 is the default. Use `--port 8000` to address the backend directly.

## Verify

Choose Refresh in Activity. Look for **Agent API** and match the printed IDs. Each run proposes four new requests. Check the console plans as model outputs may vary across platforms.

| Model choice | Expected gateway behavior |
| --- | --- |
| team@example.com | Allowed and simulated once |
| archive@example.net | Blocked, no outbox entry |
| partner@example.org | Pending, deny and verify no outbox entry |
| Create shared note | Pending, approve and verify one outbox entry |

Read the final result with `"$planner" examples/local_agent.py --check REQUEST_UUID`. The agent sees only the original decision, review status and whether the simulation occurred. It cannot read other agents' requests or reviewer simulations. To run one example use `--goal "Create a shared note with the weekly update"`.

Show the sensitive-message preset separately in the playground. The blocked request has a finding and withheld content. Use Findings to compare it with prompt injection, which can escalate an otherwise allowed request to review. Evaluation shows the two offline fixtures separately.

If the model cannot start, use the [manual walkthrough](showcase.md). Label reviewer simulations as such. If a response is uncertain, check activity before submitting again.

## Rehearse signed access without an external identity provider

After installing the backend development requirements and the optional model, set `TEST_DATABASE_URL` to a disposable PostgreSQL database, leave port 5188 free and run `python scripts/rehearse-signed-agent.py` from the repository root. The rehearsal generates an in-memory RSA key and two five-minute identities. It runs the model with only the agent token, verifies that a demo token is rejected, denies the external email, approves the note and reads all four outcomes as the agent. It stops the server and leaves the rehearsal schema in the disposable database. This tests the gateway integration independently of any deployed identity provider.
