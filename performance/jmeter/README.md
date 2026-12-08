# JMeter — smoke performance test as a .jmx test plan

**Status: verified** — locally (Apache JMeter 5.6.3, Java 17, Windows 11) and in CI (Ubuntu, Temurin 17) against
the production app, all thresholds passed (CI: page p95 67 ms, all p95 60 ms, 0 errors;
[run](https://github.com/RomulusMirauta/qa-toolbox/actions/runs/48113165781)). Sample output below and in [`samples/`](samples/).

## What

The [k6 smoke test](../k6/) again, as an [Apache JMeter](https://jmeter.apache.org) test plan,
[`smoke.jmx`](smoke.jmx): **5 threads at most, for under a minute**, read-only `GET`s of the pages a visitor opens
(`/`, `/cv/`) and the files crawlers read (`/robots.txt`, `/sitemap.xml`), with 1–2 s of think time before every
request (a Uniform Random Timer; about 2–3 requests per second in total).

A standard Thread Group has no ramp-down, so the k6 stages are rebuilt with loops: 5 threads start over 10 s and
each walks the four URLs 7 times (about 45 s). The scheduler stops everything at 60 s as a hard limit. A JSR223
(Groovy) assertion checks every response: status 200, the right content type, a non-empty body.

JMeter records results; it does not fail a run on slow responses or failed assertions. [`check.mjs`](check.mjs)
reads the results CSV and enforces the thresholds (exit code `1` if any is broken):

| measure | threshold | why |
| --- | --- | --- |
| `elapsed` of the `page …` samplers | p95 < 800 ms | HTML pages, whole body, from a CDN |
| `elapsed` of every sample | p95 < 1000 ms | every request |
| HTTP errors | < 1 % | a status outside 2xx/3xx, or no response |
| failed samples | < 1 % | the content checks of the assertion |

## Why

JMeter is still the load tool many QA teams and tenders ask for. The `.jmx` opens in the JMeter GUI for editing,
and the same file runs headless in CI. Keeping the profile and the thresholds identical to the k6 module makes the
two directly comparable — and shows what JMeter needs around it (a JVM, a download, a threshold script) that k6
has built in.

## How to run

Needs Java 17+ and Node 18+. [`run.mjs`](run.mjs) downloads the pinned JMeter release once into `.tools/`
(ignored by git) from the Apache CDN, falling back to archive.apache.org, and checks it against the published
SHA-512 before unpacking it.

```bash
node performance/jmeter/run.mjs                                    # production app, reports in performance/jmeter/out/
BASE_URL=https://my-preview.vercel.app node performance/jmeter/run.mjs
node performance/jmeter/check.mjs performance/jmeter/out/results.csv   # re-check a results file
```

Outputs in `out/`:

- `results.csv` — one line per request (JMeter's CSV result format)
- `dashboard/index.html` — JMeter's HTML dashboard (`-e -o`; about 3 MB with its scripts, so only its
  `statistics.json` is kept in `samples/`)
- `summary.txt`, `summary.json` — the threshold verdicts from `check.mjs`
- `jmeter.log`

Edit the plan with the GUI: `performance/jmeter/.tools/apache-jmeter-5.6.3/bin/jmeter -t performance/jmeter/smoke.jmx`
(`jmeter.bat` on Windows). Properties: `base_url`, `threads` (5), `rampup` (10), `loops` (7), `max_duration` (60).

CI: [`.github/workflows/jmeter.yml`](../../.github/workflows/jmeter.yml) runs on changes to
`performance/jmeter/**` (and on demand with any `base_url`): Temurin 17, Node 24, the JMeter download cached
between runs, then `node run.mjs`; the verdicts go to the job summary and `out/` is uploaded as an artifact.

## Sample output

Real run, 2026-12-08, from a home connection in Romania (console excerpt; the verdicts are [`samples/summary.txt`](samples/summary.txt)):

```text
summary =    140 in 00:00:54 =    2.6/s Avg:    63 Min:    34 Max:   332 Err:     0 (0.00%)
PASS  page_p95_ms < 800  (measured 184)
PASS  all_p95_ms < 1000  (measured 148)
PASS  error_rate < 0.01  (measured 0)
PASS  check_failure_rate < 0.01  (measured 0)
requests: 140  p95: 148 ms  page p95: 184 ms  page median: 66 ms  max: 332 ms  error rate: 0 %
```

Files: [`samples/results.csv`](samples/results.csv), [`samples/summary.json`](samples/summary.json),
[`samples/dashboard-statistics.json`](samples/dashboard-statistics.json).

The gate was also checked the other way: the same run against a path that does not exist (every request a 404)
printed `FAIL  error_rate` and `FAIL  check_failure_rate` with the assertion's reasons, and exited with code `1`.

## What the first run caught

JMeter's first run passed, but its pages were slower than in the other tools (page median 108 ms, p95 257 ms) and
`results.csv` showed why: the home page came back as **681 KB**. JMeter does not ask for compression unless told to;
browsers, k6, Locust and Artillery all send `Accept-Encoding: gzip`. With that header added to the plan, the same
page is 120 KB and the page median dropped to 66 ms. Without it, the test would have measured a download no real
visitor makes.
