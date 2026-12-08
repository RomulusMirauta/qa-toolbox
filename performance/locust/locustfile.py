"""Locust smoke-performance test for a static site (the Python twin of performance/k6/smoke.js).

Polite by design: at most 5 simulated users for at most 1 minute, with think time between requests,
read-only GET requests to the public pages listed in the sitemap. Nothing is posted, no auth.

    cd performance/locust
    locust                                              # settings from locust.conf, default target
    BASE_URL=https://preview.example.app locust

Locust itself only fails a run on errors; the thresholds below (same as the k6 module) are checked when the
run ends, printed as PASS/FAIL lines, and turn into exit code 1 if any is broken. Outputs go to $OUT_DIR
(default: out/): Locust's CSV files and HTML report, plus summary.json and summary.txt from this file.
"""

import json
import math
import os
import random
import time
from pathlib import Path

from locust import HttpUser, LoadTestShape, constant, events, task

BASE_URL = os.environ.get("BASE_URL", "https://romulus-mirauta.vercel.app").rstrip("/")
OUT_DIR = Path(os.environ.get("OUT_DIR", "out"))

# Pages a visitor actually opens, plus the two files crawlers read.
PAGES = [
    {"name": "home", "path": "/", "expect": "text/html"},
    {"name": "cv", "path": "/cv/", "expect": "text/html"},
    {"name": "robots", "path": "/robots.txt", "expect": "text/plain"},
    {"name": "sitemap", "path": "/sitemap.xml", "expect": "xml"},
]

# Same budget as the k6 module. The run fails if any is broken (every check is "measured < limit").
THRESHOLDS = {
    "page_p95_ms": 800,  # HTML pages, whole body, from a CDN
    "all_p95_ms": 1000,  # every request
    "error_rate": 0.01,  # non-2xx/3xx responses or network errors
    "check_failure_rate": 0.01,  # status 200, the right content type, a non-empty body
}

# Raw samples, so the percentiles are exact (Locust's own stats round response times into buckets).
durations = {"page": [], "file": []}
counts = {"requests": 0, "errors": 0, "checks": 0, "check_failures": 0}
started = time.time()


def percentile(values, p):
    """Nearest-rank percentile; 0 for an empty list."""
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[max(0, math.ceil(p / 100 * len(ordered)) - 1)]


def stats(values):
    return {k: round(v, 2) for k, v in
            {"median": percentile(values, 50), "p95": percentile(values, 95), "max": max(values, default=0)}.items()}


class Visitor(HttpUser):
    host = BASE_URL

    def on_start(self):
        # Identify the test honestly in the target's logs.
        self.client.headers["User-Agent"] = "qa-toolbox-locust-smoke/1.0 (+https://github.com/RomulusMirauta)"

    @task
    def visit(self):
        for page in PAGES:
            kind = "page" if page["expect"] == "text/html" else "file"
            with self.client.get(page["path"], name=f"{kind}: {page['path']}", catch_response=True) as res:
                problems = []
                if res.status_code != 200:
                    problems.append(f"status {res.status_code}")
                if page["expect"] not in res.headers.get("Content-Type", ""):
                    problems.append(f"content type {res.headers.get('Content-Type', '(none)')!r}")
                if not res.content:
                    problems.append("empty body")
                counts["checks"] += 1
                if problems:
                    counts["check_failures"] += 1
                    res.failure("check failed: " + ", ".join(problems))
                else:
                    res.success()
            time.sleep(1 + random.random())  # think time, as in k6 (gevent-patched): keeps the request rate low

    wait_time = constant(0)  # the think time is inside the task, after every request


class Smoke(LoadTestShape):
    """1 user at start, ramp to 5 over 10 s, hold 30 s, ramp down over 10 s (the k6 stages)."""

    def tick(self):
        t = self.get_run_time()
        if t < 10:
            return max(1, math.ceil(5 * t / 10)), 1
        if t < 40:
            return 5, 1
        if t < 50:
            return max(1, math.ceil(5 * (50 - t) / 10)), 1
        return None  # stop the run


@events.request.add_listener
def on_request(request_type, name, response_time, response_length, exception, context, response=None, **kwargs):
    counts["requests"] += 1
    durations["page" if name.startswith("page:") else "file"].append(response_time)
    # An HTTP error is a non-2xx/3xx status or a network failure, not a failed content check.
    status = getattr(response, "status_code", 0) or 0
    if not (200 <= status < 400):
        counts["errors"] += 1


@events.quitting.add_listener
def on_quitting(environment, **kwargs):
    all_ms = durations["page"] + durations["file"]
    n = counts["requests"] or 1
    measured = {
        "page_p95_ms": percentile(durations["page"], 95),
        "all_p95_ms": percentile(all_ms, 95),
        "error_rate": counts["errors"] / n,
        "check_failure_rate": counts["check_failures"] / (counts["checks"] or 1),
    }
    results = {
        k: {"value": round(v, 2) if k.endswith("_ms") else round(v, 4), "limit": THRESHOLDS[k], "ok": v < THRESHOLDS[k]}
        for k, v in measured.items()
    }
    elapsed = time.time() - started
    lines = [f"{'PASS' if r['ok'] else 'FAIL'}  {k} < {r['limit']}  (measured {r['value']})" for k, r in results.items()]
    lines.append(
        f"requests: {counts['requests']} ({counts['requests'] / elapsed:.2f}/s)  "
        f"p95: {measured['all_p95_ms']:.2f} ms  page p95: {measured['page_p95_ms']:.2f} ms  "
        f"page median: {percentile(durations['page'], 50):.2f} ms  error rate: {measured['error_rate'] * 100:.2f} %"
    )
    text = "\n".join(lines) + "\n"
    print(text, end="")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.txt").write_text(text, encoding="utf-8")
    summary = {
        "target": BASE_URL,
        "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "counts": counts,
        "thresholds": results,
        "page_ms": stats(durations["page"]),
        "all_ms": stats(all_ms),
    }
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    if not all(r["ok"] for r in results.values()):
        environment.process_exit_code = 1
