#!/usr/bin/env node
/**
 * VagaPilot Zero-Dependency LCOV Test Coverage Gate
 *
 * Runs the deterministic unit test suite using Node's native V8 coverage + LCOV reporter,
 * parses coverage/lcov.info, enforces a minimum line-coverage threshold (default 75%),
 * emits JSON + Markdown reports, and writes a crisp summary table to $GITHUB_STEP_SUMMARY.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const COVERAGE_DIR = path.join(ROOT, 'coverage');
const LCOV_PATH = path.join(COVERAGE_DIR, 'lcov.info');
const SUMMARY_JSON_PATH = path.join(COVERAGE_DIR, 'coverage-summary.json');
const REPORT_DIR = path.join(ROOT, 'public', 'qa-reports', 'coverage');
const REPORT_MD_PATH = path.join(REPORT_DIR, 'coverage-report.md');

const MIN_LINE_PCT = Number(process.env.VP_MIN_LINE_COVERAGE || 75);

const TEST_FILES = [
  'src/core/scoring.test.ts',
  'src/core/piiSanitizer.test.ts',
  'src/core/autofillEngine.test.ts',
  'src/core/urlUtils.test.ts',
  'src/core/serverSsrf.test.ts',
  'src/core/gmailService.test.ts',
  'src/core/scamDetector.test.ts',
  'src/core/liveJobHarvester.test.ts',
  'src/core/tokenTracker.test.ts',
  'src/core/tokenBudget.test.ts',
  'mcp/runTool.test.ts',
  'src/core/liveAgentsEngine.test.ts',
  'src/core/expressQueueEngine.test.ts',
  'src/core/dailyRadarEngine.test.ts',
  'src/core/jobPageExtractor.test.ts',
  'src/core/interviewSyncEngine.test.ts',
  'src/core/tailorGuards.test.ts',
  'src/core/linkedinConversation.test.ts',
  'src/core/linkedinPostTriage.test.ts',
  'src/core/postSignals.test.ts',
  'src/core/applicationJournal.test.ts',
  'src/core/trackedJobsImport.test.ts',
  'src/core/resumePdfGenerator.test.ts',
  'src/core/googleWorkspaceService.test.ts',
  'src/core/radarRanking.test.ts',
  'src/core/llm/claudeProvider.test.ts',
  'src/core/llm/webSearchRouting.test.ts',
  'src/core/trackedJobDoc.test.ts',
  'src/core/apiAccessGuard.test.ts',
  'src/core/serverBundle.test.ts',
  'firestore.rules.test.ts',
];

fs.mkdirSync(COVERAGE_DIR, { recursive: true });
fs.mkdirSync(REPORT_DIR, { recursive: true });

const tsxCliPath = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

const args = [
  tsxCliPath,
  '--test',
  '--experimental-test-coverage',
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  '--test-reporter=lcov',
  `--test-reporter-destination=${LCOV_PATH}`,
  ...TEST_FILES,
];

const res = spawnSync(process.execPath, args, {
  cwd: ROOT,
  encoding: 'utf8',
  stdio: 'inherit',
  shell: false,
});

if (res.status !== 0) {
  console.error(`Unit tests failed with exit code ${res.status}`);
  process.exit(res.status || 1);
}

if (!fs.existsSync(LCOV_PATH)) {
  console.error(`Expected LCOV file was not generated at ${LCOV_PATH}`);
  process.exit(1);
}

function parseLcov(content) {
  const files = [];
  let cur = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('SF:')) {
      const filePath = line.slice(3).replace(/\\/g, '/');
      const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
      cur = {
        file: rel.startsWith('..') ? filePath : rel,
        linesFound: 0,
        linesHit: 0,
        branchesFound: 0,
        branchesHit: 0,
        funcsFound: 0,
        funcsHit: 0,
      };
    } else if (cur && line.startsWith('LF:')) {
      cur.linesFound = Number(line.slice(3)) || 0;
    } else if (cur && line.startsWith('LH:')) {
      cur.linesHit = Number(line.slice(3)) || 0;
    } else if (cur && line.startsWith('BRF:')) {
      cur.branchesFound = Number(line.slice(4)) || 0;
    } else if (cur && line.startsWith('BRH:')) {
      cur.branchesHit = Number(line.slice(4)) || 0;
    } else if (cur && line.startsWith('FNF:')) {
      cur.funcsFound = Number(line.slice(4)) || 0;
    } else if (cur && line.startsWith('FNH:')) {
      cur.funcsHit = Number(line.slice(4)) || 0;
    } else if (line === 'end_of_record' && cur) {
      // Only track production source files (exclude *.test.ts files from coverage score)
      if (!cur.file.endsWith('.test.ts') && !cur.file.includes('node_modules')) {
        cur.linePct = cur.linesFound > 0 ? Number(((cur.linesHit / cur.linesFound) * 100).toFixed(2)) : 100;
        cur.branchPct = cur.branchesFound > 0 ? Number(((cur.branchesHit / cur.branchesFound) * 100).toFixed(2)) : 100;
        cur.funcPct = cur.funcsFound > 0 ? Number(((cur.funcsHit / cur.funcsFound) * 100).toFixed(2)) : 100;
        files.push(cur);
      }
      cur = null;
    }
  }

  const totals = files.reduce(
    (acc, f) => {
      acc.linesFound += f.linesFound;
      acc.linesHit += f.linesHit;
      acc.branchesFound += f.branchesFound;
      acc.branchesHit += f.branchesHit;
      acc.funcsFound += f.funcsFound;
      acc.funcsHit += f.funcsHit;
      return acc;
    },
    { linesFound: 0, linesHit: 0, branchesFound: 0, branchesHit: 0, funcsFound: 0, funcsHit: 0 }
  );

  const linePct = totals.linesFound > 0 ? Number(((totals.linesHit / totals.linesFound) * 100).toFixed(2)) : 0;
  const branchPct = totals.branchesFound > 0 ? Number(((totals.branchesHit / totals.branchesFound) * 100).toFixed(2)) : 0;
  const funcPct = totals.funcsFound > 0 ? Number(((totals.funcsHit / totals.funcsFound) * 100).toFixed(2)) : 0;

  return {
    generatedAt: new Date().toISOString(),
    threshold: { minLinePct: MIN_LINE_PCT },
    passed: linePct >= MIN_LINE_PCT,
    totals: { ...totals, linePct, branchPct, funcPct },
    files: files.sort((a, b) => a.file.localeCompare(b.file)),
  };
}

const summary = parseLcov(fs.readFileSync(LCOV_PATH, 'utf8'));

// Honest scope: V8 coverage only knows files that some test actually loaded. List every
// production source file under src/ so the report shows what the percentage does NOT cover.
function listSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|d)\.ts$/.test(entry.name)) {
      out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
    }
  }
  return out;
}
const allSourceFiles = listSourceFiles(path.join(ROOT, 'src')).sort();
const loadedFiles = new Set(summary.files.map((f) => f.file));
const notLoaded = allSourceFiles.filter((f) => !loadedFiles.has(f));
summary.scope = {
  description: 'Line coverage of the modules loaded by the unit tests (not of every file in src/).',
  srcFilesTotal: allSourceFiles.length,
  srcFilesLoadedByTests: allSourceFiles.length - notLoaded.length,
  srcFilesNotLoaded: notLoaded,
};
fs.writeFileSync(SUMMARY_JSON_PATH, JSON.stringify(summary, null, 2), 'utf8');

const mdLines = [
  `## VagaPilot Test Coverage Gate (${summary.passed ? 'PASS' : 'FAIL'})`,
  '',
  `- **Scope:** coverage of tested modules — ${summary.scope.srcFilesLoadedByTests} of ${summary.scope.srcFilesTotal} files under \`src/\` are loaded by tests (React components and browser/SDK glue are not unit-tested).`,
  `- **Line Coverage (tested modules):** **${summary.totals.linePct}%** (${summary.totals.linesHit}/${summary.totals.linesFound}) — threshold: \`>= ${MIN_LINE_PCT}%\``,
  `- **Branch Coverage:** **${summary.totals.branchPct}%** (${summary.totals.branchesHit}/${summary.totals.branchesFound})`,
  `- **Function Coverage:** **${summary.totals.funcPct}%** (${summary.totals.funcsHit}/${summary.totals.funcsFound})`,
  '',
  '| File | Lines | Branches | Functions |',
  '| --- | ---: | ---: | ---: |',
  ...summary.files.map(
    (f) => `| \`${f.file}\` | ${f.linePct}% (${f.linesHit}/${f.linesFound}) | ${f.branchPct}% | ${f.funcPct}% |`
  ),
  '',
  `### Files under src/ not loaded by any test (${notLoaded.length})`,
  '',
  ...notLoaded.map((f) => `- \`${f}\``),
  '',
];

const md = mdLines.join('\n');
fs.writeFileSync(REPORT_MD_PATH, md, 'utf8');

if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, 'utf8');
}

console.log(
  `\n[Coverage Gate] Scope: ${summary.scope.srcFilesLoadedByTests}/${summary.scope.srcFilesTotal} src files loaded by tests | Lines (tested modules): ${summary.totals.linePct}% (${summary.totals.linesHit}/${summary.totals.linesFound}) | Branches: ${summary.totals.branchPct}% | Functions: ${summary.totals.funcPct}% | Threshold: >= ${MIN_LINE_PCT}% => ${summary.passed ? 'PASS' : 'FAIL'}`
);

if (!summary.passed) {
  console.error(
    `Coverage gate FAILED: line coverage ${summary.totals.linePct}% is below minimum threshold ${MIN_LINE_PCT}%.`
  );
  process.exit(1);
}
