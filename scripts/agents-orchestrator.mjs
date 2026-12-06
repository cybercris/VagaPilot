#!/usr/bin/env node
/**
 * VagaPilot Parallel Multi-Agent Quality Gate Orchestrator
 *
 * Follows the 2025/2026 Industry Orchestrator-Worker Pattern:
 *  - Launches 4 isolated, zero-shared-context specialist agents IN PARALLEL:
 *      1. Security Guardian Agent (`scripts/security-agent.mjs`)
 *      2. Dependency & Supply-Chain Guardian (`scripts/dep-guardian-agent.mjs`)
 *      3. TypeScript & Deterministic Unit Test Gate (`tsc --noEmit` + `npm test`)
 *      4. Clean-Room Black-Box QA Agent (`scripts/qa-cleanroom-agent.mjs` — when local server is reachable)
 *  - Enforces per-agent timeout ceilings & aggregates structured JSON into a unified Fleet Scorecard:
 *      public/qa-reports/fleet/fleet-report.md & report.json
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';
const OUT_DIR = path.resolve(ROOT, 'public', 'qa-reports', 'fleet');
fs.mkdirSync(OUT_DIR, { recursive: true });

function runAgentProcess(name, command, args, timeoutMs = 120_000) {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: { ...process.env, QA_BASE_URL: BASE_URL },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const elapsedMs = Date.now() - startedAt;
      let parsed = null;
      try {
        const trimmed = stdout.trim();
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
        }
      } catch {
        parsed = null;
      }
      resolve({
        name,
        exitCode: code ?? 1,
        passed: code === 0 && (parsed?.passed !== false),
        score: typeof parsed?.score === 'number' ? parsed.score : typeof parsed?.securityScore === 'number' ? parsed.securityScore : code === 0 ? 100 : 0,
        elapsedMs,
        summary: parsed
          ? JSON.stringify({
              passed: parsed.passed,
              score: parsed.score ?? parsed.securityScore,
              counts: parsed.countsBySeverity ?? parsed.vulnerabilities ?? `${parsed.passedProbes ?? ''}/${parsed.totalProbes ?? ''}`,
            })
          : (stdout.trim().split(/\r?\n/).slice(-2).join(' | ') || stderr.trim().slice(0, 180) || `exit=${code}`),
      });
    });
  });
}

async function isServerAlive() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2000);
    const res = await fetch(`${BASE_URL}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const startedAt = Date.now();
  const skipLiveQa = process.argv.includes('--ci') || !(await isServerAlive());

  const tsxCli = path.resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const tscBin = path.resolve(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

  const agentTasks = [
    runAgentProcess('Security Guardian Agent', process.execPath, ['scripts/security-agent.mjs', '--strict']),
    runAgentProcess('Dependency & Supply-Chain Guardian', process.execPath, ['scripts/dep-guardian-agent.mjs', '--strict']),
    runAgentProcess('TypeScript Typecheck Gate', process.execPath, [tscBin, '--noEmit']),
    runAgentProcess('Deterministic Unit Test Suite', process.execPath, [
      tsxCli,
      '--test',
      'src/core/scoring.test.ts',
      'src/core/piiSanitizer.test.ts',
      'src/core/autofillEngine.test.ts',
      'src/core/urlUtils.test.ts',
      'src/core/serverSsrf.test.ts',
      'src/core/gmailService.test.ts',
      'src/core/scamDetector.test.ts',
      'src/core/liveJobHarvester.test.ts',
      'src/core/tokenTracker.test.ts',
      'firestore.rules.test.ts',
    ]),
  ];

  if (!skipLiveQa) {
    agentTasks.push(
      runAgentProcess('Clean-Room Black-Box QA Agent', process.execPath, ['scripts/qa-cleanroom-agent.mjs', '--strict'])
    );
  }

  const agents = await Promise.all(agentTasks);
  const allPassed = agents.every((a) => a.passed);
  const avgScore = Math.round(agents.reduce((s, a) => s + a.score, 0) / Math.max(1, agents.length));
  const totalElapsedMs = Date.now() - startedAt;

  const report = {
    generatedAt: new Date().toISOString(),
    mode: skipLiveQa ? 'ci-static-and-unit' : 'full-live-fleet',
    passed: allPassed,
    fleetScore: avgScore,
    totalElapsedMs,
    agents,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  const md = [
    '# VagaPilot Multi-Agent Fleet Quality Gate',
    '',
    `- **Generated At:** ${report.generatedAt}`,
    `- **Mode:** \`${report.mode}\``,
    `- **Overall Fleet Status:** **${allPassed ? 'PASS' : 'BLOCKED'}** (${avgScore}/100 in ${(totalElapsedMs / 1000).toFixed(1)}s parallel)`,
    '',
    '| Specialist Agent | Status | Score | Duration | Summary |',
    '| --- | --- | --- | --- | --- |',
    ...agents.map(
      (a) =>
        `| ${a.name} | ${a.passed ? 'PASS' : 'FAIL'} | ${a.score}/100 | ${(a.elapsedMs / 1000).toFixed(1)}s | \`${a.summary.replace(/\|/g, '/').slice(0, 140)}\` |`
    ),
  ].join('\n');
  fs.writeFileSync(path.join(OUT_DIR, 'fleet-report.md'), md, 'utf8');

  console.log(JSON.stringify(report, null, 2));
  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
