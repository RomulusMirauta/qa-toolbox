# Locust — smoke performance test in Python

**Status: verified** — locally (Locust 2.48.0, Python 3.12, Windows 11) and in CI (Ubuntu, Python 3.12) against the
production app, all thresholds passed (CI: page p95 54 ms, all p95 54 ms, 0 errors;
[run](https://github.com/RomulusMirauta/qa-toolbox/actions/runs/48113165901)). Sample output below and in [`samples/`](samples/).

## What

The [k6 smoke test](../k6/) again, written for [Locust](https://locust.io): up to **5 simulated users for 50
seconds**, read-only `GET`s of the pages a visitor opens (`/`, `/cv/`) and the files crawlers read
(`/robots.txt`, `/sitemap.xml`), with 1–2 s of think time after every request (about 2–3 requests per second in
total). The load profile is a `LoadTestShape` in [`locustfile.py`](locustfile.py) with the k6 stages: ramp to 5
users over 10 s, hold 30 s, ramp down over 10 s.

Thresholds (the run fails if any is broken):

| measure | threshold | why |
| --- | --- | --- |
| response time of the HTML pages | p95 < 800 ms | whole body, from a CDN |
| response time of every request | p95 < 1000 ms | |
| HTTP error rate | < 1 % | non-2xx/3xx or network errors |
| content-check failure rate | < 1 % | status 200, the right content type, a non-empty body |

Locust has no threshold feature of its own: it only fails a run on errors. A `quitting` event hook in the
locustfile computes the four numbers from the raw response times (exact nearest-rank percentiles, not Locust's
rounded buckets), prints PASS/FAIL lines and sets exit code `1` when one breaks. A failed content check is also
reported as a Locust failure, so it shows up in Locust's own tables and report.

## Why

The same gate as `k6/`, in the tool a Python team would pick: scenarios are plain Python classes, so the test can
reuse the team's own helpers, and Locust's web UI is handy for exploratory runs. Keeping the profile and the
thresholds identical to the k6 module makes the two directly comparable — the differences you see are the tool's,
not the test's.

## How to run

```bash
cd performance/locust
py -m venv .venv                                  # python3 -m venv .venv on macOS/Linux
.venv/Scripts/pip install -r requirements.txt     # .venv/bin/pip on macOS/Linux
.venv/Scripts/locust                              # settings from locust.conf: headless, CSV + HTML
BASE_URL=https://my-preview.vercel.app .venv/Scripts/locust
```

`.venv/` is ignored by git. Outputs in `out/` (`OUT_DIR` changes where the summary goes):

- `summary.txt`, `summary.json` — the threshold verdicts and the numbers behind them
- `locust_stats.csv`, `locust_stats_history.csv`, `locust_failures.csv`, `locust_exceptions.csv` — Locust's CSVs
- `report.html` — Locust's own HTML report (charts and tables; about 1 MB, so not kept in `samples/`)

CI: [`.github/workflows/locust.yml`](../../.github/workflows/locust.yml) runs on changes to
`performance/locust/**` (and on demand with any `base_url`): Python 3.12, `pip install -r requirements.txt`, then
`locust`; the verdicts go to the job summary and `out/` is uploaded as an artifact.

## Sample output

Real run, 2026-12-08, from a home connection in Romania ([`samples/console.txt`](samples/console.txt)):

```text
PASS  page_p95_ms < 800  (measured 140.73)
PASS  all_p95_ms < 1000  (measured 77.53)
PASS  error_rate < 0.01  (measured 0.0)
PASS  check_failure_rate < 0.01  (measured 0.0)
requests: 138 (2.73/s)  p95: 77.53 ms  page p95: 140.73 ms  page median: 56.70 ms  error rate: 0.00 %
```

Files: [`samples/summary.json`](samples/summary.json), [`samples/locust_stats.csv`](samples/locust_stats.csv).

The gate was also checked the other way: the same run against a path that does not exist (every request a 404)
printed `FAIL  error_rate` and `FAIL  check_failure_rate` and exited with code `1`.

## Notes

- Locust stops the run itself when the shape returns `None`; `-u`, `-r` and `-t` are ignored while a shape class
  exists, so the profile cannot be raised by accident from the command line.
- `requirements.txt` pins Locust exactly; its own dependencies follow Locust's ranges. Dependabot (pip) proposes
  updates monthly.
