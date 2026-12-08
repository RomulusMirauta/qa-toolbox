# QA toolbox — small, modular, reusable proofs

by **Romulus Mirăuță** · MIT license

[![k6](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/k6.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/k6.yml) [![locust](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/locust.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/locust.yml) [![artillery](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/artillery.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/artillery.yml) [![jmeter](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/jmeter.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/jmeter.yml) [![zap](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/zap.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/zap.yml) [![docker](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/docker.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/docker.yml) [![test-agents](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/test-agents.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/test-agents.yml) [![promptfoo](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/promptfoo.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/promptfoo.yml) [![dependency-scanning](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/dependency-scanning.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/dependency-scanning.yml) [![cypress-component](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/cypress-component.yml/badge.svg)](https://github.com/RomulusMirauta/qa-toolbox/actions/workflows/cypress-component.yml)

Ten small, self-contained QA modules. Each one answers one question about a web app, runs locally with one
command, and runs in GitHub Actions through its own path-filtered workflow. The runtime modules point at the same
target, the public production app <https://romulus-mirauta.vercel.app> — **read-only and polite**: low request rates, no
authentication, passive security checks only. To use them on another app, change one URL (each module takes
`BASE_URL`, `TARGET_URL` or an argument). `security/dependency-scanning/` and `functional/cypress-component/` need no target: one scans
code and dependencies, the other mounts UI components in a browser inside the runner.

Modules are grouped by the kind of question they answer: `performance/`, `security/`, `functional/` (E2E and
component tests) and `ai/` (AI-assisted testing and testing of AI features).

| module | question it answers | tool | local command | CI workflow | status |
| --- | --- | --- | --- | --- | --- |
| [performance/k6/](performance/k6/) | Is it still fast and error-free under light concurrency? | k6 2.4 | `k6 run performance/k6/smoke.js` | [k6.yml](.github/workflows/k6.yml) | verified |
| [performance/locust/](performance/locust/) | The same smoke gate, in Python: same profile, same thresholds | Locust 2.48 | `cd performance/locust && locust` (in a venv) | [locust.yml](.github/workflows/locust.yml) | partial (CI pending) |
| [performance/artillery/](performance/artillery/) | The same smoke gate, as a YAML scenario with `ensure` checks | Artillery 2.0 | `cd performance/artillery && npm ci --ignore-scripts && npm test` | [artillery.yml](.github/workflows/artillery.yml) | partial (CI pending) |
| [performance/jmeter/](performance/jmeter/) | The same smoke gate, as a JMeter test plan with the HTML dashboard | Apache JMeter 5.6 | `node performance/jmeter/run.mjs` | [jmeter.yml](.github/workflows/jmeter.yml) | partial (CI pending) |
| [security/zap/](security/zap/) | Are the security headers still there? Any new passive findings? | OWASP ZAP 2.17 baseline | `node security/zap/run.mjs` | [zap.yml](.github/workflows/zap.yml) | verified |
| [functional/docker/](functional/docker/) | Does the full E2E suite pass in a clean, reproducible container? | Playwright 1.65 image + Compose | `docker compose -f functional/docker/compose.yaml run --rm tests` | [docker.yml](.github/workflows/docker.yml) | verified |
| [ai/test-agents/](ai/test-agents/) | Can AI agents plan, write and heal tests — and how are their proposals reviewed? | Playwright Test Agents + MCP | `node probe-mcp.mjs` / an AI client | [test-agents.yml](.github/workflows/test-agents.yml) | partial (agent loop TODO) |
| [ai/promptfoo/](ai/promptfoo/) | Does an LLM prompt keep its format and never leak personal data? | promptfoo 0.125 | `npm run eval:dry` / `npm run eval` | [promptfoo.yml](.github/workflows/promptfoo.yml) | verified (live eval 4/4) |
| [security/dependency-scanning/](security/dependency-scanning/) | Do our dependencies or our code carry known vulnerabilities? | npm audit, Semgrep 1.186, Snyk | `npm ci && npm run audit` | [dependency-scanning.yml](.github/workflows/dependency-scanning.yml) | verified |
| [functional/cypress-component/](functional/cypress-component/) | Does a UI component render, validate, stay accessible and call back correctly — in isolation? | Cypress 16.3 component testing (React + Vite) | `npm ci && npm run test:component` | [cypress-component.yml](.github/workflows/cypress-component.yml) | verified |

Every module folder has a README with **what / why / how to run / sample output**, and a `samples/` folder with
small, real outputs from a run (promptfoo keeps both: a labeled dry run and a live run). Statuses are honest:
"partial" means a part was not run, and the module README says which part and why.

## How the modules plug together

They are independent — copy one folder and its workflow into another repo and it works — but they are designed as
stages of one release pipeline for a web app:

```mermaid
flowchart LR
  D[deploy / preview URL] --> S[functional/docker/: E2E suite<br>functional + a11y]
  D --> K[performance/k6/: smoke performance<br>p95 + error rate]
  D -. same gate, alternatives .-> L[performance/locust/:<br>the gate in Python]
  D -.-> AR[performance/artillery/:<br>the gate in YAML]
  D -.-> J[performance/jmeter/:<br>the gate as a .jmx plan]
  D --> Z[security/zap/: passive baseline<br>security headers]
  A[ai/test-agents/: AI-assisted<br>test authoring] -. reviewed tests .-> S
  P[ai/promptfoo/: prompt evals] -. for LLM features .-> R
  C[commit / PR] --> V[security/dependency-scanning/:<br>npm audit + Semgrep + Snyk]
  C --> U[functional/cypress-component/:<br>components in isolation]
  V --> R
  U --> R
  S --> R{release gate}
  K --> R
  L -.-> R
  AR -.-> R
  J -.-> R
  Z --> R
```

- **Same input.** Every runtime module takes the URL of a deployment, so a preview deployment can be gated before
  it is promoted: run `functional/docker/`, `performance/k6/` and `security/zap/` against the preview URL in parallel.
- **Same contract.** Exit code `0` = pass, non-zero = the gate failed; every module writes its reports into
  `<module>/out/`, and every workflow uploads them as an artifact.
- **Authoring vs. gating.** `ai/test-agents/` produces tests (after human review) that end up in the suite
  `functional/docker/` runs; `ai/promptfoo/` gates prompts the way the suite gates UI changes.
- **Before the deploy.** `security/dependency-scanning/` gates the commit itself (dependencies and source, SARIF into code
  scanning) and re-runs weekly, because new advisories appear while the code stands still. Dependabot keeps every
  module's pinned versions current with one monthly pull request per ecosystem.
- **Fast feedback first.** `functional/cypress-component/` tests single components on the commit, before any deployment
  exists: seconds per run, no network, no target app — the cheap layer below the E2E suite.
- **One gate, four tools.** `performance/` holds the same smoke test four times — k6, Locust, Artillery and
  JMeter — with the same URLs, profile (5 users, under a minute, 1–2 s think time) and thresholds (pages p95 <
  800 ms, all requests p95 < 1000 ms, errors and failed checks < 1 %). Pick the one that fits the team's language;
  the differences between their results are the tools', not the tests'. Each one was also run once against a
  missing path to prove its gate fails.

## Running everything locally

| need | for | install (Windows) |
| --- | --- | --- |
| Node 24 | artillery, jmeter (runner script), zap, test-agents, promptfoo, dependency-scanning, cypress-component | `winget install OpenJS.NodeJS.LTS` |
| k6 | k6 | `winget install GrafanaLabs.k6` |
| Python 3.12 | locust | `winget install Python.Python.3.12` |
| Java 17+ | jmeter (JMeter itself is downloaded by `run.mjs`) | `winget install EclipseAdoptium.Temurin.17.JDK` |
| Docker Desktop | zap, docker | `winget install Docker.DockerDesktop` (needs WSL 2) |

```bash
k6 run performance/k6/smoke.js
(cd performance/locust && py -m venv .venv && .venv/Scripts/pip install -r requirements.txt && .venv/Scripts/locust)
(cd performance/artillery && npm ci --ignore-scripts && npm test)
node performance/jmeter/run.mjs
node security/zap/run.mjs
docker compose -f functional/docker/compose.yaml run --rm tests
(cd ai/test-agents && npm ci && npx playwright install chromium && npx playwright test && node probe-mcp.mjs)
(cd ai/promptfoo && npm install && npm run eval:dry; node check-dry-run.mjs)
(cd security/dependency-scanning && npm ci && npm test && npm run audit:summary && npm run audit)
(cd functional/cypress-component && npm ci && npx cypress install && npm run test:summary)
```

## Ground rules

- **Target etiquette.** At most 5 virtual users for under a minute (k6, Locust, Artillery, JMeter); a one-minute spider and passive rules only
  (ZAP); a modest worker count for the E2E suite. Nothing here sends attack payloads or writes data. Scan only what
  you own or have permission to test.
- **No secrets in the repo.** API keys come from the environment or from repository secrets; `.env*` is ignored.
  Samples were checked for personal data and secrets before they were saved.
- **Pinned tools.** GitHub Actions are pinned to a commit SHA (with the version in a comment), Docker images to an
  exact version tag, npm packages to exact versions.

## License

[MIT](LICENSE) © 2026 Romulus Mirăuță
