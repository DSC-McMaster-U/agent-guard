# January showcase

## Start privately

Use fictional data. On a clean Docker host with Compose v2, Bash, OpenSSL and curl, leave ports 5432, 8000 and 5173 free. Use the default demo policy. From the repository root run:

```bash
scripts/showcase.sh
```

The script builds the services, applies all three migrations, adds four examples once and enables the optional note tool. Open http://127.0.0.1:5173 and paste the private reviewer token from the terminal before sharing the screen. If you exported `AG_REVIEW_TOKEN`, use that value. Keep it distinct from any agent token. Repeating startup preserves decisions. Stop with `docker compose -p agentguard-showcase down`. The database volume remains.

For a new run without deleting previous records, use a dedicated PostgreSQL database and the [local launcher prerequisites](../README.md#local-launcher). After installing dependencies and setting `DATABASE_URL`, run:

```bash
AG_ENABLE_NOTES=1 python backend/demo.py --fresh
```

Each fresh run creates a separate schema and prints its name. It requires permission to create schemas. To return to a previous run, use the same database with `PGOPTIONS='-c search_path=rehearsal_...'` set to the printed schema name and omit `--fresh`. Use the default unmodified connection string without conflicting options. For offline use, install dependencies and run the launcher successfully before disconnecting. Keep a local screen recording of a successful rehearsal, starting after sign-in.

## Three-minute walkthrough

| Time | What to show |
| --- | --- |
| 0:00–0:25 | Explain that an agent proposes a tool call and the gateway checks it before anything enters the simulated outbox. Open Policies. |
| 0:25–0:55 | Use Simulate request, Safe internal email, Evaluate email. Show the allowed decision and the local outbox. |
| 0:55–1:15 | Open the blocked archive example. Show the denied domain and absence of an outbox event. |
| 1:15–1:55 | Choose Findings and open the external document example. The recipient is internal, but source inspection raises a high severity finding. Deny it. |
| 1:55–2:30 | Choose Pending. Approve the external partner request. Reload and show its history and single simulated outbox entry. |
| 2:30–3:00 | Open Evaluation. Explain the harmless quotation that triggered a false alarm and the paraphrase the detector missed. |

Optional audience interaction: select Create shared note in the playground, load the example and show that it requires review. Invalid address demonstrates browser validation before submission. The playground simulates proposals. Use the [local model walkthrough](agent-walkthrough.md) to demonstrate an independent agent. All tool effects remain local.

If the server fails, use the [checkpoint fallback](sprints/sprint-5-checkpoint.md#fallback) or play the offline recording. State which steps are recorded. Use the [rehearsal checklist](../december-verification.md) to log the revision, machine, results and remaining gaps.
