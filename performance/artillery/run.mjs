#!/usr/bin/env node
// Runs the Artillery smoke test against BASE_URL and writes the reports, from any working directory.
//
//   node performance/artillery/run.mjs                 # default target, reports in performance/artillery/out/
//   BASE_URL=https://preview.example.app node performance/artillery/run.mjs
//
// Exit code is Artillery's: 0 = every ensure threshold and condition passed, 1 = at least one broke.
// Outputs in out/: report.json (Artillery's full JSON), summary.txt, and report.html (a small self-contained
// page; `artillery report` is deprecated in Artillery 2 and points to their cloud service instead).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const target = (process.env.BASE_URL || 'https://romulus-mirauta.vercel.app').replace(/\/+$/, '');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });

console.log(`Artillery smoke -> ${target}\nreports: ${out}`);
const run = spawnSync('npx', ['--no-install', 'artillery', 'run', '--target', target, '--output', 'out/report.json', 'smoke.yml'], {
  cwd: here,
  stdio: 'inherit',
  env: { ...process.env, ARTILLERY_DISABLE_TELEMETRY: 'true' },
  shell: process.platform === 'win32', // npx is npx.cmd on Windows
});
if (run.error || run.status === null) {
  console.error(`could not start artillery: ${run.error?.message || run.signal}`);
  process.exit(3);
}

// ---------- summary: text (console + summary.txt) and a small HTML page, from the aggregate ----------

const r = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : '-');
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
let report;
try {
  report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
} catch (e) {
  console.error(`no report.json: ${e.message}`);
  process.exit(run.status || 3);
}
const { counters: c = {}, summaries: s = {} } = report.aggregate || {};
const passed = run.status === 0;
const timing = (name) => `median ${r(s[name]?.median)} ms  p95 ${r(s[name]?.p95)} ms  max ${r(s[name]?.max)} ms`;
const codes = Object.entries(c).filter(([k]) => k.startsWith('http.codes.')).map(([k, v]) => `${k.slice(11)}=${v}`).join(' ');

const lines = [
  `${passed ? 'PASS' : 'FAIL'}  ensure: page p95 < 800 ms, all p95 < 1000 ms, error rate < 1 %, check failures < 1 %, no failed VUs`,
  `requests: ${c['http.requests'] || 0}  codes: ${codes || 'none'}  vusers: ${c['vusers.created'] || 0} created, ${c['vusers.failed'] || 0} failed`,
  `all requests (whole response): ${timing('qa.response_time')}`,
  `pages (whole response):        ${timing('qa.page.response_time')}`,
  `all requests (first byte):     ${timing('http.response_time')}`,
  `http errors: ${c['qa.http_errors'] ?? 0}  check failures: ${c['qa.check_failures'] ?? 0}`,
];
writeFileSync(join(out, 'summary.txt'), lines.join('\n') + '\n');
console.log(`\n${lines.join('\n')}`);

const rows = Object.entries(s)
  .filter(([name]) => name.startsWith('qa.') || name === 'http.response_time')
  .map(([name, v]) => `<tr><td><code>${esc(name)}</code></td><td>histogram (ms)</td><td>${['min', 'median', 'mean', 'p95', 'p99', 'max'].map((k) => `${k}=${r(v[k])}`).join(' &middot; ')}</td></tr>`)
  .concat(Object.entries(c).map(([name, v]) => `<tr><td><code>${esc(name)}</code></td><td>counter</td><td>${v}</td></tr>`))
  .join('\n');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Artillery smoke summary</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:14px/1.5 system-ui,sans-serif;margin:24px;color:#1b1f24;background:#fff}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d0d7de;padding:4px 8px;text-align:left;vertical-align:top}
.ok{color:#1a7f37}.bad{color:#cf222e;font-weight:600}code{font-size:13px}pre{background:#f6f8fa;padding:8px}</style></head><body>
<h1>Artillery smoke summary &mdash; <span class="${passed ? 'ok' : 'bad'}">${passed ? 'all ensure checks passed' : 'ENSURE CHECKS FAILED'}</span></h1>
<p>Target: <code>${esc(target)}</code> &middot; generated ${new Date().toISOString()}</p>
<pre>${esc(lines.join('\n'))}</pre>
<table><thead><tr><th>metric</th><th>type</th><th>values</th></tr></thead><tbody>
${rows}
</tbody></table></body></html>
`;
writeFileSync(join(out, 'report.html'), html);
process.exit(run.status);
