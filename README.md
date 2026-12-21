# AgentGuard

<a id="readme-top"></a>

<br />

<div align="center">

  <img src="images/gdglogo.png" alt="GDG McMaster Logo" width="120" />

  <h3 align="center">AgentGuard</h3>

  <p align="center">
    An open-source runtime authorization and security gateway for AI agent tool calls.
    <br />
    <br />
    <a href="https://github.com/DSC-McMaster-U/agent-guard">View Repository</a>
    ·
    <a href="https://github.com/DSC-McMaster-U/agent-guard/issues/new?template=bug.yml">Report Bug</a>
    ·
    <a href="https://github.com/DSC-McMaster-U/agent-guard/issues/new?template=feature.yml">Request Feature</a>
  </p>

</div>





<!-- ABOUT THE PROJECT -->
New contributor? Follow [Start here](docs/getting-started.md). See the [Sprint 3 checkpoint](docs/sprints/sprint-3-checkpoint.md) for historical context.

## Run the dashboard

For a seeded Compose demo, run `scripts/showcase.sh` from a terminal with Docker Compose, Bash, OpenSSL and curl. See [showcase setup and walkthrough](docs/showcase.md) and [Sprint 5 evidence](docs/sprints/sprint-5-checkpoint.md).

For a model-driven walkthrough, [install the optional CPU planner](docs/agent-walkthrough.md) before starting the gateway. For policy editing and signed access see the [backend guide](backend/README.md#signed-access).

### Local launcher

Use Node 24, Python 3.14 with [backend dependencies](backend/README.md) installed and a dedicated local PostgreSQL database. Set `DATABASE_URL` for that database. For the default [local PostgreSQL](#local-postgresql) setup in Bash:

```bash
docker compose up -d --wait db
export DATABASE_URL=postgresql://agentguard:agentguard_dev@127.0.0.1:5432/agentguard
python backend/demo.py --seed
```

The last command builds the UI, applies all three migrations and serves the dashboard and API at http://127.0.0.1:5173. It prints a private reviewer token for this run unless you already exported `AG_REVIEW_TOKEN`. Paste it into the sign-in form. Keep tokens out of screenshots, source control and shared logs. Omit `--seed` to skip the four fictional examples. Repeating the seed preserves prior reviews.

1. Select **Pending** and open a request. Review the recipient, goal, policy and any detector findings.
2. Approve or deny once. Reload to verify the stored result. **Outbox** lists simulations only.
3. Choose **Simulate request** and try each example. Decisions appear in the dialog. The suspicious example includes a separate untrusted source.
4. Search by recipient or subject. Counts cover all matching records across pages, grouped by final status. **Allowed** excludes human approvals.

All data stays in this local demonstration. Use fictional messages only. The optional [local model walkthrough](docs/agent-walkthrough.md) submits real agent proposals. No email is sent. See [API access and retention](backend/README.md#local-access-and-retention) and [browser tests](frontend/README.md#browser-tests).


## About The Project

AgentGuard is an open-source security gateway for AI agents that interact with external tools such as email services, databases, file systems, APIs, code execution environments, and Model Context Protocol servers.

AgentGuard is designed to intercept every proposed tool call before execution. It will evaluate actions using authorization policies, argument validation, prompt-injection detection, sensitive-data analysis, and optional human approval.

The committed versions focus on allowing, blocking, or pausing an action for approval. Restriction, rewriting, sandboxing, and rate limiting are possible later extensions.

The project will also include an open security benchmark for measuring attack success rates, benign task completion, false-positive rates, and false-negative rates.




### Planned Technology Stack

React, FastAPI, Python, PostgreSQL, Docker, and GitHub Actions support the committed release. Redis and OpenTelemetry are target enhancements. Google Cloud, GKE, Prometheus, and Grafana are stretch options.

* [![React][React.js]][React-url]
* [![FastAPI][FastAPI]][FastAPI-url]
* [![Python][Python]][Python-url]
* [![Redis][Redis]][Redis-url]
* [![PostgreSQL][PostgreSQL]][PostgreSQL-url]
* [![Docker][Docker]][Docker-url]
* [![GKE][GKE]][GKE-url]
* [![GoogleCloud][GoogleCloud]][GoogleCloud-url]
* [![GitHubActions][GitHubActions]][GitHubActions-url]
* [![OpenTelemetry][OpenTelemetry]][OpenTelemetry-url]
* [![Prometheus][Prometheus]][Prometheus-url]
* [![Grafana][Grafana]][Grafana-url]




### January MVP Architecture

Prepare for the January 11–18, 2027 showcase window. The exact day is unconfirmed. December maintenance will prepare the local demo. At the showcase, the team will present the decision paths it has verified. The full local MVP is targeted for late January.

The demonstration tool is a simulated `email.send` action with a local outbox. It never sends a real email or needs email credentials. The same action can be allowed, blocked, or held for approval based on its validated recipient and policy.

```mermaid
flowchart TB
    agent(["Simulated AI agent"]):::actor

    subgraph mvp["January MVP · local demo"]
        gateway["FastAPI gateway"]:::service --> policy["Policy engine"]:::service
        policy --> detector["One security check"]:::security
        detector --> decision{"Allow, block, or approve?"}:::decision

        decision -->|Allow| tool["Simulated email send"]:::success
        decision -->|Block| blocked["Blocked response"]:::blocked
        decision -->|Needs approval| approval["Approval API + React UI"]:::review
        approval -->|Approve| tool
        approval -->|Deny| blocked

        tool --> result["Simulated send result to agent"]:::success
        gateway --> audit[("PostgreSQL audit trail")]:::data
        decision --> audit
        approval --> audit
    end

    agent --> gateway

    classDef actor fill:#e0f2fe,stroke:#0284c7,color:#082f49,stroke-width:2px
    classDef service fill:#eff6ff,stroke:#3b82f6,color:#172554,stroke-width:1.5px
    classDef security fill:#f5f3ff,stroke:#8b5cf6,color:#2e1065,stroke-width:1.5px
    classDef decision fill:#fff7ed,stroke:#f97316,color:#7c2d12,stroke-width:2px
    classDef review fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:1.5px
    classDef success fill:#dcfce7,stroke:#16a34a,color:#14532d,stroke-width:1.5px
    classDef blocked fill:#fee2e2,stroke:#dc2626,color:#7f1d1d,stroke-width:1.5px
    classDef data fill:#f1f5f9,stroke:#64748b,color:#0f172a,stroke-width:1.5px
    style mvp fill:#ffffff,stroke:#cbd5e1,stroke-width:2px
```

The internal MVP includes one initial prompt-injection or sensitive-data detector. Redis workers, production credentials, expanded MCP support, advanced observability, and cloud hardening are later goals.

### March v0.1 Architecture

The final showcase is scheduled for the end of March, with its exact date to be announced. The March release plan separates requirements from optional enhancements. Solid connections show the committed `v0.1` flow. Dashed connections show target and stretch work that must not delay the release.

```mermaid
flowchart TB
    agent(["AI agent client"]):::actor

    subgraph core["Committed · March v0.1"]
        gateway["Agent gateway"]:::service --> policy["Policy engine"]:::service
        policy --> checks["Prompt-injection + sensitive-data checks"]:::security
        checks --> decision{"Allow, block, or approve?"}:::decision

        decision -->|Allow| executor["Restricted executor"]:::success
        decision -->|Block| blocked["Blocked response"]:::blocked
        decision -->|Needs approval| approval["Approval service"]:::review
        approval <--> dashboard["React approvals + activity"]:::review
        approval -->|Approve| executor
        approval -->|Deny| blocked

        executor --> tool["Simulated email send"]:::success
        tool --> result["Sanitized result to agent"]:::success
        gateway --> audit[("PostgreSQL audit store")]:::data
        decision --> audit
        approval --> audit
        executor --> audit
    end

    agent --> gateway

    subgraph target["Target · if capacity allows"]
        risk["Redis risk orchestration"]:::optional
        integration["Real API or basic MCP"]:::optional
        telemetry["Basic telemetry + hosted demo"]:::optional
    end

    subgraph stretch["Stretch · later"]
        cloud["GKE + Secret Manager"]:::future
        advanced["Advanced detection + monitoring"]:::future
    end

    checks -.-> risk
    executor -.-> integration
    gateway -.-> telemetry
    telemetry -.-> cloud
    risk -.-> advanced

    classDef actor fill:#e0f2fe,stroke:#0284c7,color:#082f49,stroke-width:2px
    classDef service fill:#eff6ff,stroke:#3b82f6,color:#172554,stroke-width:1.5px
    classDef security fill:#f5f3ff,stroke:#8b5cf6,color:#2e1065,stroke-width:1.5px
    classDef decision fill:#fff7ed,stroke:#f97316,color:#7c2d12,stroke-width:2px
    classDef review fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:1.5px
    classDef success fill:#dcfce7,stroke:#16a34a,color:#14532d,stroke-width:1.5px
    classDef blocked fill:#fee2e2,stroke:#dc2626,color:#7f1d1d,stroke-width:1.5px
    classDef data fill:#f1f5f9,stroke:#64748b,color:#0f172a,stroke-width:1.5px
    classDef optional fill:#f5f3ff,stroke:#a78bfa,color:#4c1d95,stroke-width:1.5px
    classDef future fill:#f8fafc,stroke:#94a3b8,color:#334155,stroke-width:1.5px
    style core fill:#ffffff,stroke:#cbd5e1,stroke-width:2px
    style target fill:#faf5ff,stroke:#c4b5fd,stroke-width:1.5px
    style stretch fill:#f8fafc,stroke:#cbd5e1,stroke-width:1.5px
```

The [original full-cloud architecture diagram](images/architecture.png) is preserved as a reference for possible future expansion.

The committed release includes:

* An Agent Gateway for intercepting and validating tool calls
* A Policy Engine for deterministic authorization
* Prompt-injection and sensitive-data checks with structured findings
* A Decision Engine for allowing, blocking, or pausing actions for approval
* A Human Approval Service for high-risk actions
* A React approval, activity, and basic trace dashboard
* A Restricted Tool Executor for the simulated email send action
* PostgreSQL for policies, events, decisions, approvals, and audit logs
* Docker Compose, CI, tests, documentation, and twenty to thirty benchmark scenarios

Capacity-dependent target enhancements include Redis workers, a Risk Orchestrator, one real API or basic MCP integration, basic telemetry, and a hosted demonstration.

Production GKE hardening, Google Secret Manager, complete monitoring dashboards, and advanced security workers remain stretch goals.




## Local PostgreSQL

Requires Docker with Docker Compose.

```bash
cp .env.example .env
docker compose up -d db
```

Then run `docker compose ps` and check that `db` shows `healthy`.

| Command | What it does |
| --- | --- |
| `docker compose up -d db` | Start PostgreSQL in the background |
| `docker compose ps` | Show whether `db` is `healthy` |
| `docker compose down` | Stop PostgreSQL and keep its data |
| `docker compose down -v` | Stop PostgreSQL and delete its data |

The published database port is bound to `127.0.0.1` for local development. Connect with `postgresql://agentguard:agentguard_dev@localhost:5432/agentguard`. Other Compose services use host `db` instead of `localhost`.




## Local Backend

Requires Docker with Docker Compose.

```bash
cp .env.example .env
export AG_REVIEW_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
export AG_AGENT_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
docker compose up -d --build --wait backend
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U agentguard -d agentguard < backend/migrations/001_tool_calls.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U agentguard -d agentguard < backend/migrations/002_review.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U agentguard -d agentguard < backend/migrations/003_policy.sql
```

Then run `curl http://localhost:8000/health` and check that it returns `{"status":"ok"}`.

Check `/ready` after applying migrations 001 through 003. API calls require a bearer token. For migration details, see [backend/migrations/README.md](backend/migrations/README.md).

| Command | What it does |
| --- | --- |
| `docker compose up -d --build backend` | Build and start the backend and PostgreSQL in the background |
| `docker compose ps` | Show whether `backend` and `db` are `healthy` |
| `docker compose logs backend` | Show backend logs |
| `docker compose down` | Stop all services and keep database data |

The published backend port is bound to `127.0.0.1` for local development. The backend connects to PostgreSQL with `DATABASE_URL`, using host `db`.




## Local Dashboard

For the seeded showcase use [the one-command setup](docs/showcase.md). For manual development, complete [Local Backend](#local-backend) first, including all three migrations. In the same shell with the same exported tokens, run `docker compose up -d --build --wait frontend`. Open http://127.0.0.1:5173 and sign in with the reviewer token. Do not run both stacks on the same ports.

| Command | What it does |
| --- | --- |
| `docker compose up -d --build frontend` | Build and start the dashboard, backend, and PostgreSQL in the background |
| `docker compose ps` | Show whether `frontend`, `backend`, and `db` are `healthy` |
| `docker compose logs frontend` | Show dashboard (Vite) logs |
| `docker compose down` | Stop all services and keep database data |

The published dashboard port is bound to `127.0.0.1` for local development. Inside Compose, the Vite dev server proxies `/api` to `http://backend:8000` through `AGENTGUARD_API_PROXY_TARGET`; running `npm start` outside Docker still proxies to `http://127.0.0.1:8000`. This is a development server, not a production image.




## License

AgentGuard code and documentation are available under the [MIT License](LICENSE). This license does not cover third-party logos or trademarks, including the GDG McMaster logo.

## Contributors

| Name | Role | GitHub | Notable Contributions |
| --- | --- | --- | --- |
| Sana Ashraf | AI/ML & Security | [SanaAshraf28](https://github.com/SanaAshraf28) | TBD |
| Nozhin Azarpanah | Backend | [NojinAp](https://github.com/NojinAp) | TBD |
| Erfan Zamani | AI/ML & Security | [Erunixz](https://github.com/Erunixz) | TBD |
| Naman Sonawane | Full Stack | [naman-sonawane](https://github.com/naman-sonawane) | TBD |
| Barzin Vazifedoost | Full Stack | [Barzin-Vazifedoost](https://github.com/Barzin-Vazifedoost) | TBD |
| Sheraz Arshad | Backend | [Dev-Scodes5](https://github.com/Dev-Scodes5) | TBD |
| Pranoy Mukherjee | AI/ML & Security | [Pranoym17](https://github.com/Pranoym17) | TBD |
| MD Tanzeem Mahib | Full Stack | [tanzeemmahib](https://github.com/tanzeemmahib) | TBD |
| Billy Wu | Backend | [Billy423](https://github.com/Billy423) | TBD |
| Trisha Raj | DevOps & Infrastructure | [trisharaj1](https://github.com/trisharaj1) | TBD |
| Nelavan Karunanithi | DevOps & Infrastructure | [nelavan](https://github.com/nelavan) | TBD |


<!-- MARKDOWN LINKS -->
[React.js]: https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[React-url]: https://react.dev/

[FastAPI]: https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white
[FastAPI-url]: https://fastapi.tiangolo.com/

[Python]: https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white
[Python-url]: https://www.python.org/

[Redis]: https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white
[Redis-url]: https://redis.io/

[PostgreSQL]: https://img.shields.io/badge/PostgreSQL-336791?style=for-the-badge&logo=postgresql&logoColor=white
[PostgreSQL-url]: https://www.postgresql.org/

[Docker]: https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white
[Docker-url]: https://www.docker.com/

[GKE]: https://img.shields.io/badge/GKE-4285F4?style=for-the-badge&logo=googlecloud&logoColor=white
[GKE-url]: https://cloud.google.com/kubernetes-engine

[GoogleCloud]: https://img.shields.io/badge/Google_Cloud-4285F4?style=for-the-badge&logo=googlecloud&logoColor=white
[GoogleCloud-url]: https://cloud.google.com/

[GitHubActions]: https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white
[GitHubActions-url]: https://github.com/features/actions

[OpenTelemetry]: https://img.shields.io/badge/OpenTelemetry-000000?style=for-the-badge&logo=opentelemetry&logoColor=white
[OpenTelemetry-url]: https://opentelemetry.io/

[Prometheus]: https://img.shields.io/badge/Prometheus-E6522C?style=for-the-badge&logo=prometheus&logoColor=white
[Prometheus-url]: https://prometheus.io/

[Grafana]: https://img.shields.io/badge/Grafana-F46800?style=for-the-badge&logo=grafana&logoColor=white
[Grafana-url]: https://grafana.com/
