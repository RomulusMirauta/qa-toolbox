#!/usr/bin/env node
// Enforces the smoke thresholds on a JMeter results CSV (the same budget as the k6 module):
//
//   pages ("page ..." samplers)  p95 < 800 ms    whole response (JMeter's "elapsed")
//   every request                p95 < 1000 ms
//   HTTP errors                  rate < 1 %      a status outside 2xx/3xx, or no response at all
//   check failures               rate < 1 %      the JSR223 assertion in smoke.jmx failed
//                                                (status 200, content type, non-empty body)
//
//   node check.mjs out/results.csv    # prints PASS/FAIL lines, writes summary.txt/json next to the CSV
//
// Exit code 0 = all thresholds passed, 1 = at least one broke (or the CSV has no samples).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const file = process.argv[2] || 'out/results.csv';

// A small CSV parser: JMeter quotes fields that contain commas, quotes or newlines (failure messages).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const [header, ...data] = parseCsv(readFileSync(file, 'utf8')).filter((r) => r.length > 1);
const col = (name) => header.indexOf(name);
const samples = data.map((r) => ({
  label: r[col('label')],
  elapsed: Number(r[col('elapsed')]),
  code: r[col('responseCode')],
  success: r[col('success')] === 'true',
  message: r[col('failureMessage')],
}));

// Nearest-rank percentile, the same as the Locust module.
const pct = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
};
const all = samples.map((s) => s.elapsed);
const pages = samples.filter((s) => s.label.startsWith('page ')).map((s) => s.elapsed);
const httpErrors = samples.filter((s) => !/^[23]\d\d$/.test(s.code)).length;
const checkFailures = samples.filter((s) => !s.success).length;
const n = samples.length || 1;

const thresholds = [
  ['page_p95_ms', pct(pages, 95), 800],
  ['all_p95_ms', pct(all, 95), 1000],
  ['error_rate', httpErrors / n, 0.01],
  ['check_failure_rate', checkFailures / n, 0.01],
].map(([name, value, limit]) => ({ name, value: Math.round(value * 10000) / 10000, limit, ok: value < limit }));
const ok = samples.length > 0 && thresholds.every((t) => t.ok);

const lines = thresholds.map((t) => `${t.ok ? 'PASS' : 'FAIL'}  ${t.name} < ${t.limit}  (measured ${t.value})`);
lines.push(
  `requests: ${samples.length}  p95: ${pct(all, 95)} ms  page p95: ${pct(pages, 95)} ms  ` +
    `page median: ${pct(pages, 50)} ms  max: ${Math.max(0, ...all)} ms  error rate: ${Math.round((httpErrors / n) * 10000) / 100} %`,
);
const reasons = [...new Set(samples.filter((s) => !s.success).map((s) => `${s.label}: ${s.message || s.code}`))].slice(0, 5);
if (reasons.length) lines.push('first failures:', ...reasons.map((r) => `  ${r}`));
if (!samples.length) lines.push('FAIL  no samples in the results file');
console.log(lines.join('\n'));

const dir = dirname(file);
writeFileSync(join(dir, 'summary.txt'), lines.join('\n') + '\n');
const summary = {
  generated: new Date().toISOString(),
  requests: samples.length,
  httpErrors,
  checkFailures,
  thresholds,
  pageMs: { median: pct(pages, 50), p95: pct(pages, 95), max: Math.max(0, ...pages) },
  allMs: { median: pct(all, 50), p95: pct(all, 95), max: Math.max(0, ...all) },
};
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
process.exit(ok ? 0 : 1);
