# Artillery — smoke performance test in YAML

**Status: verified** — locally (Artillery 2.0.34, Node 26, Windows 11) and in CI (Ubuntu, Node 24) against the
production app, all five ensure checks passed (CI: page p95 63 ms, all p95 63 ms, 0 errors;
[run](https://github.com/RomulusMirauta/qa-toolbox/actions/runs/48113165748)). Sample output below and in [`samples/`](samples/).

## What

The [k6 smoke test](../k6/) again, written for [Artillery](https://www.artillery.io): **5 virtual users at most,
for about 50 seconds**, read-only `GET`s of the pages a visitor opens (`/`, `/cv/`) and the files crawlers read
(`/robots.txt`, `/sitemap.xml`), with 1–2 s of think time after every request (about 2–3 requests per second in
total). The scenario is [`smoke.yml`](smoke.yml); [`checks.cjs`](checks.cjs) does the content checks.

Artillery starts virtual users at an *arrival rate* and has no "hold 5 users" mode, so the k6 stages are rebuilt
from the other side: 5 users arrive over the first 10 s and each walks the four URLs 7 times (about 40 s). That
gives a ramp-up, a plateau of 5 and a natural ramp-down; `maxVusers: 5` is the hard cap.

Thresholds, as Artillery `ensure` checks (the run exits with `1` if any is broken):

| ensure check | threshold | why |
| --- | --- | --- |
| `qa.page.response_time.p95` | < 800 ms | HTML pages, whole body, from a CDN |
| `qa.response_time.p95` | < 1000 ms | every request |
| `qa.http_errors / http.requests` | < 1 % | non-2xx/3xx responses |
| `vusers.failed == 0` | — | network errors and timeouts end a virtual user |
| `qa.check_failures / http.requests` | < 1 % | status 200, the right content type, a non-empty body |

The `qa.*` metrics come from [`checks.cjs`](checks.cjs), an `afterResponse` hook. Artillery's own
`http.response_time` stops at the **first byte**; k6 measures the whole response, so the hook records the total
time (`timings.phases.total`) to keep the budgets comparable. Both are in the report.

## Why

The same gate as `k6/`, in the tool a JavaScript/YAML team would pick: the scenario is declarative and short, and
the `ensure` block turns a load test into a pass/fail CI step without extra scripting. Keeping the profile and the
thresholds identical to the k6 module makes the two directly comparable.

## How to run

```bash
cd performance/artillery
npm ci --ignore-scripts                            # the install scripts only fetch a Chromium Artillery's Playwright engine would use
npm test                                           # = node run.mjs: production app, reports in out/
BASE_URL=https://my-preview.vercel.app npm test    # any deployment
```

[`run.mjs`](run.mjs) runs `artillery run --target $BASE_URL --output out/report.json smoke.yml` with telemetry off,
then writes `out/summary.txt` and `out/report.html` (a small self-contained page). `artillery report`, which used to
build the HTML report, is deprecated in Artillery 2 and only points to Artillery's cloud service.

CI: [`.github/workflows/artillery.yml`](../../.github/workflows/artillery.yml) runs on changes to
`performance/artillery/**` (and on demand with any `base_url`): Node 24, `npm ci --ignore-scripts`, then
`node run.mjs`; the summary goes to the job summary and `out/` is uploaded as an artifact.

## Sample output

Real run, 2026-12-08, from a home connection in Romania ([`samples/console.txt`](samples/console.txt)):

```text
Checks:
ok: qa.check_failures / http.requests < 0.01
ok: vusers.failed == 0
ok: qa.http_errors / http.requests < 0.01
ok: qa.response_time.p95 < 1000
ok: qa.page.response_time.p95 < 800

requests: 140  codes: 200=140  vusers: 5 created, 0 failed
all requests (whole response): median 54.1 ms  p95 94.6 ms  max 229 ms
pages (whole response):        median 57.4 ms  p95 156 ms  max 229 ms
all requests (first byte):     median 44.3 ms  p95 64.7 ms  max 163 ms
```

Files: [`samples/summary.txt`](samples/summary.txt), [`samples/report.html`](samples/report.html).

The gate was also checked the other way: the same run against a path that does not exist (every request a 404)
printed `fail: qa.http_errors / ...` and `fail: qa.check_failures / ...` and exited with code `1`.

## What the first run caught

The first run printed no checks at all and passed against 404s: `config.ensure` alone is silently ignored in
Artillery 2.0.34 — the bundled plugin is only loaded when it is listed under `config.plugins` as well
(`ensure: {}`). A gate that never runs looks exactly like a gate that passes, which is why every module here is also
run once against a broken target.
