import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCoverage } from './coverage-gate.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const results = join(root, 'test-results');
const reports = join(results, 'coverage');
const tools = join(results, 'coverage-tools');
const npm = process.env.npm_execpath;
const packages = {
  'istanbul-lib-instrument': '6.0.3',
  'istanbul-lib-coverage': '3.2.2',
  'istanbul-lib-report': '3.0.1',
  'istanbul-reports': '3.1.7',
};

function run(args, cwd, env = process.env) {
  const child = spawnSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`${args.join(' ')} failed (${child.signal ?? child.status})`);
}

function loadTools() {
  const require = createRequire(join(tools, 'package.json'));
  const installed = Object.entries(packages).every(([name, version]) => {
    try { return require(name + '/package.json').version === version; }
    catch { return false; }
  });
  if (!installed) {
    if (!npm || !existsSync(npm)) throw new Error('Run npm run test:coverage so the coverage tools can be installed.');
    mkdirSync(tools, { recursive: true });
    run([npm, 'install', '--prefix', tools, '--no-save', '--no-package-lock', '--ignore-scripts',
      '--no-audit', '--no-fund', ...Object.entries(packages).map(([name, version]) => name + '@' + version)], root);
  }
  return Object.keys(packages).map(name => require(name));
}

function ranges(lines) {
  const groups = [];
  for (const line of lines) {
    const previous = groups.at(-1);
    if (previous && previous[1] + 1 === line) previous[1] = line;
    else groups.push([line, line]);
  }
  return groups.map(([start, end]) => start === end ? String(start) : `${start}-${end}`).join(', ') || '-';
}

function cell({ covered, total, pct }) {
  return total ? `${covered}/${total} (${pct}%)` : '0/0';
}

function mergeCounters(target, captured) {
  // Each document can report more than once. Use hit indicators so duplicate snapshots
  // do not inflate counts in the merged JSON and LCOV reports.
  for (const kind of ['s', 'f']) {
    for (const key of Object.keys(target[kind])) {
      if (captured[kind][key] > 0) target[kind][key] = 1;
    }
  }
  for (const [key, branches] of Object.entries(target.b)) {
    for (let index = 0; index < branches.length; index++) {
      if (captured.b[key][index] > 0) branches[index] = 1;
    }
  }
}

function executeCoverage(work) {
  const [instrument, coverage, report, reporters] = loadTools();
  const baseline = {};
  for (const directory of ['app', 'src', 'tests', 'scripts']) cpSync(join(root, directory), join(work, directory), { recursive: true });
  for (const file of ['package.json', 'tsconfig.json', 'vitest.config.ts']) cpSync(join(root, file), join(work, file));

  for (const directory of ['app', 'src']) {
    for (const file of readdirSync(join(root, directory), { recursive: true })) {
      if (!/\.tsx?$/.test(file) || /\.(?:test|spec|d)\.tsx?$/.test(file)) continue;
      const name = [directory, ...file.split(sep)].join('/');
      // Instrument TypeScript syntax before esbuild or Node strip types, keeping source
      // coordinates stable even when the Chromium bundle is minified.
      const instrumenter = instrument.createInstrumenter({
        parserPlugins: ['typescript', 'jsx'],
        coverageGlobalScope: 'globalThis',
        coverageGlobalScopeFunc: false,
        coverageVariable: '__lifePlannerCoverage__',
        compact: false,
      });
      const source = readFileSync(join(root, name), 'utf8');
      writeFileSync(join(work, name), instrumenter.instrumentSync(source, name), 'utf8');
      baseline[name] = instrumenter.lastFileCoverage();
    }
  }

  const raw = join(work, 'coverage-raw');
  mkdirSync(raw);
  const env = { ...process.env, PLANNER_COVERAGE_RAW: raw };
  // Use the same test scripts, test files, PostgreSQL service and Playwright Chromium as the normal run.
  const nodeOptions = [env.NODE_OPTIONS, '--import=./scripts/coverage-node.mjs'].filter(Boolean).join(' ');
  run([npm, 'run', 'test:unit'], work, { ...env, NODE_OPTIONS: nodeOptions, PLANNER_COVERAGE_SUITE: 'unit' });
  run([npm, 'run', 'test:properties'], work, { ...env, NODE_OPTIONS: nodeOptions, PLANNER_COVERAGE_SUITE: 'properties' });
  // The work directory is inside the project so imports resolve through its installed dependencies.
  run([join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run'], work, env);

  const hitFiles = new Map();
  const snapshotCounts = new Map();
  for (const file of readdirSync(raw)) {
    const source = file.split('-')[0];
    if (!hitFiles.has(source)) hitFiles.set(source, new Set());
    snapshotCounts.set(source, (snapshotCounts.get(source) ?? 0) + 1);
    for (const [name, counters] of Object.entries(JSON.parse(readFileSync(join(raw, file), 'utf8')))) {
      mergeCounters(baseline[name], counters);
      if (Object.values(counters.s).some(Boolean)) hitFiles.get(source).add(name);
    }
  }
  for (const [source, expected] of [['unit', 'src/overlaps.ts'], ['properties', 'src/overlaps.ts'],
    ['vitest', 'app/server.ts'], ['browser', 'app/client.tsx']]) {
    if (!hitFiles.get(source)?.has(expected)) throw new Error(`Missing ${source} coverage of ${expected}`);
  }

  const map = coverage.createCoverageMap(baseline);
  const totals = map.getCoverageSummary();
  const header = [
    'Life Planner TypeScript coverage',
    'Scope: app/ and src/ TypeScript excluding tests and declaration files. Metrics use Istanbul instrumentation.',
    'Node unit + property tests, Vitest PostgreSQL integration, and Playwright Chromium merged by hit.',
    `Overall lines: ${cell(totals.lines)} | branches: ${cell(totals.branches)}`,
    `Overall statements: ${cell(totals.statements)} | functions: ${cell(totals.functions)}`,
    ...['unit', 'properties', 'vitest', 'browser'].map(source =>
      `${source}: ${snapshotCounts.get(source)} snapshots; ${hitFiles.get(source).size} source files with statement hits`),
    '',
    'File | Lines | Branches | Uncovered executable lines',
  ];
  const rows = map.files().sort().map(name => {
    const file = map.fileCoverageFor(name);
    const summary = file.toSummary();
    const missed = ranges(file.getUncoveredLines().map(Number).sort((a, b) => a - b));
    return `${name} | ${cell(summary.lines)} | ${cell(summary.branches)} | ${missed}`;
  });
  const summary = [...header, ...rows, ''].join('\n');
  mkdirSync(reports, { recursive: true });
  writeFileSync(join(reports, 'summary.txt'), summary);
  const context = report.createContext({ dir: reports, coverageMap: map });
  reporters.create('json').execute(context);
  reporters.create('lcovonly', { projectRoot: root }).execute(context);
  console.log(summary);
  // Leave the reports available for inspection even if a threshold fails.
  checkCoverage(totals);
}

if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL test database.');
if (!npm || !existsSync(npm)) throw new Error('Run npm run test:coverage.');
if (!existsSync(join(root, 'node_modules'))) throw new Error('Install dependencies with npm ci before running coverage.');
mkdirSync(results, { recursive: true });
const work = mkdtempSync(join(results, 'cov-'));
try {
  executeCoverage(work);
} finally {
  const traces = join(work, 'test-results', 'traces');
  try {
    if (existsSync(traces)) cpSync(traces, join(results, 'traces'), { recursive: true });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
