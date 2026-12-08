#!/usr/bin/env node
// Runs the JMeter smoke test against BASE_URL, builds the HTML dashboard and enforces the thresholds.
//
//   node performance/jmeter/run.mjs                    # default target, reports in performance/jmeter/out/
//   BASE_URL=https://preview.example.app node performance/jmeter/run.mjs
//
// Needs Java 17+ on the PATH (or JAVA_HOME). The pinned Apache JMeter release is downloaded once into
// .tools/ (ignored by git) and checked against its published SHA-512 before it is unpacked.
// Exit code: 0 = every threshold passed, 1 = a threshold broke, 3 = JMeter could not run.
// Outputs in out/: results.csv (one line per request), dashboard/ (JMeter's HTML report), summary.txt/json.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '5.6.3';
// From https://downloads.apache.org/jmeter/binaries/apache-jmeter-5.6.3.tgz.sha512
const SHA512 =
  '5978a1a35edb5a7d428e270564ff49d2b1b257a65e17a759d259a9283fc17093e522fe46f474a043864aea6910683486340706d745fcdf3db1505fd71e689083';
// The Apache CDN is fast but keeps only current releases; archive.apache.org keeps every release but is slow.
const MIRRORS = [
  `https://dlcdn.apache.org/jmeter/binaries/apache-jmeter-${VERSION}.tgz`,
  `https://archive.apache.org/dist/jmeter/binaries/apache-jmeter-${VERSION}.tgz`,
];

const here = dirname(fileURLToPath(import.meta.url));
const target = (process.env.BASE_URL || 'https://romulus-mirauta.vercel.app').replace(/\/+$/, '');
const tools = join(here, '.tools');
const home = join(tools, `apache-jmeter-${VERSION}`);
const out = join(here, 'out');
const win = process.platform === 'win32';

if (!existsSync(join(home, 'bin', 'ApacheJMeter.jar'))) {
  mkdirSync(tools, { recursive: true });
  let buf;
  for (const url of MIRRORS) {
    console.log(`downloading ${url}`);
    const res = await fetch(url).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) {
      buf = Buffer.from(await res.arrayBuffer());
      break;
    }
    console.error(`download failed: HTTP ${res.status}`);
  }
  if (!buf) process.exit(3);
  const sum = createHash('sha512').update(buf).digest('hex');
  if (sum !== SHA512) {
    console.error(`SHA-512 mismatch for apache-jmeter-${VERSION}.tgz: got ${sum}`);
    process.exit(3);
  }
  const tgz = `apache-jmeter-${VERSION}.tgz`;
  writeFileSync(join(tools, tgz), buf);
  // tar ships with Linux, macOS and Windows 10+.
  const untar = spawnSync('tar', ['-xzf', tgz], { cwd: tools, stdio: 'inherit' });
  rmSync(join(tools, tgz));
  if (untar.status !== 0) process.exit(3);
}

// JMeter refuses to write a dashboard into a folder that is not empty, so every run starts clean.
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

console.log(`JMeter ${VERSION} smoke -> ${target}\nreports: ${out}`);
const jmeter = join(home, 'bin', win ? 'jmeter.bat' : 'jmeter');
const run = spawnSync(
  jmeter,
  [
    '-n', '-t', 'smoke.jmx',
    `-Jbase_url=${target}`,
    '-l', 'out/results.csv',
    '-j', 'out/jmeter.log',
    '-Jjmeter.save.saveservice.output_format=csv',
    '-e', '-o', 'out/dashboard',
  ],
  { cwd: here, stdio: 'inherit', shell: win },
);
if (run.error || run.status !== 0) {
  console.error(`jmeter failed: ${run.error?.message || `exit code ${run.status}`} (see out/jmeter.log)`);
  process.exit(3);
}

// JMeter itself does not fail on slow responses or failed assertions: check.mjs does.
const check = spawnSync(process.execPath, [join(here, 'check.mjs'), join(out, 'results.csv')], { stdio: 'inherit' });
process.exit(check.status ?? 3);
