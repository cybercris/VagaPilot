#!/usr/bin/env node
/**
 * VagaPilot Dependency & Supply-Chain Guardian Agent (Local Dependabot Companion)
 *
 * Audits:
 *  1. Outdated npm dependencies (`npm outdated --json`) split into safe patch/minor vs. major upgrades
 *  2. Security advisories (`npm audit --json`)
 *  3. Continuous `.github/dependabot.yml` configuration coverage (npm, github-actions, docker)
 *  4. Lockfile presence (`package-lock.json`)
 *
 * Outputs:
 *  - public/qa-reports/deps/report.json
 *  - public/qa-reports/deps/deps-report.md
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.resolve(ROOT, 'public', 'qa-reports', 'deps');
fs.mkdirSync(OUT_DIR, { recursive: true });

function runNpmJson(args) {
  let raw = '';
  try {
    raw =
      process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', `npm.cmd ${args.join(' ')}`], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 10 * 1024 * 1024,
          })
        : execFileSync('npm', args, {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 10 * 1024 * 1024,
          });
  } catch (err) {
    raw = (err && typeof err === 'object' && 'stdout' in err ? String(err.stdout || '') : '') || '';
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

const outdatedRaw = runNpmJson(['outdated', '--json']) || {};
const auditRaw = runNpmJson(['audit', '--json']);

const safeMinorPatch = [];
const majorUpgrades = [];

for (const [pkg, info] of Object.entries(outdatedRaw)) {
  const current = String(info?.current || '0.0.0');
  const wanted = String(info?.wanted || current);
  const latest = String(info?.latest || current);
  const curMajor = current.split('.')[0];
  const latMajor = latest.split('.')[0];

  if (wanted !== current) {
    safeMinorPatch.push({ package: pkg, current, wanted, latest, type: info?.type || 'dependencies' });
  }
  if (curMajor !== latMajor) {
    majorUpgrades.push({ package: pkg, current, latest, type: info?.type || 'dependencies' });
  }
}

const vulnCounts = auditRaw?.metadata?.vulnerabilities || { critical: 0, high: 0, moderate: 0, low: 0 };
const dependabotPath = path.join(ROOT, '.github', 'dependabot.yml');
const dependabotContent = fs.existsSync(dependabotPath) ? fs.readFileSync(dependabotPath, 'utf8') : '';
const dependabotCoverage = {
  exists: fs.existsSync(dependabotPath),
  npm: /package-ecosystem:\s*["']?npm["']?/i.test(dependabotContent),
  githubActions: /package-ecosystem:\s*["']?github-actions["']?/i.test(dependabotContent),
  docker: /package-ecosystem:\s*["']?docker["']?/i.test(dependabotContent),
};
const hasLockfile = fs.existsSync(path.join(ROOT, 'package-lock.json'));

const passed =
  Number(vulnCounts.critical || 0) === 0 &&
  Number(vulnCounts.high || 0) === 0 &&
  dependabotCoverage.exists &&
  hasLockfile;

let score = 100;
score -= Number(vulnCounts.critical || 0) * 35;
score -= Number(vulnCounts.high || 0) * 15;
score -= Math.min(12, Number(vulnCounts.moderate || 0) * 2);
if (!dependabotCoverage.exists) score -= 10;
if (!hasLockfile) score -= 10;
score = Math.max(0, score);

const report = {
  generatedAt: new Date().toISOString(),
  passed,
  score,
  vulnerabilities: vulnCounts,
  dependabotCoverage,
  hasLockfile,
  safeMinorPatchCount: safeMinorPatch.length,
  majorUpgradeCount: majorUpgrades.length,
  safeMinorPatch: safeMinorPatch.slice(0, 20),
  majorUpgrades: majorUpgrades.slice(0, 20),
};

fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

const md = [
  '# VagaPilot Dependency & Supply-Chain Guardian Report',
  '',
  `- **Generated At:** ${report.generatedAt}`,
  `- **Health Score:** **${score}/100** (${passed ? 'PASS' : 'ACTION REQUIRED'})`,
  `- **Security Advisories:** critical=${vulnCounts.critical || 0} · high=${vulnCounts.high || 0} · moderate=${vulnCounts.moderate || 0} · low=${vulnCounts.low || 0}`,
  `- **GitHub Dependabot Config:** ${dependabotCoverage.exists ? 'Active' : 'Missing'} (npm=${dependabotCoverage.npm}, actions=${dependabotCoverage.githubActions}, docker=${dependabotCoverage.docker})`,
  `- **Lockfile Sync:** ${hasLockfile ? 'package-lock.json present' : 'Missing package-lock.json'}`,
  '',
  `## Safe Patch/Minor Updates Available (${safeMinorPatch.length})`,
  ...(safeMinorPatch.length === 0
    ? ['All dependencies are up to date within their semver ranges.']
    : [
        '| Package | Current | Wanted (Safe) | Latest |',
        '| --- | --- | --- | --- |',
        ...safeMinorPatch.map((p) => `| \`${p.package}\` | ${p.current} | **${p.wanted}** | ${p.latest} |`),
      ]),
  '',
  `## Major Upgrades (Review Changelog Before Upgrading: ${majorUpgrades.length})`,
  ...(majorUpgrades.length === 0
    ? ['No pending major version jumps.']
    : [
        '| Package | Current | Latest Major |',
        '| --- | --- | --- |',
        ...majorUpgrades.map((p) => `| \`${p.package}\` | ${p.current} | ${p.latest} |`),
      ]),
].join('\n');

fs.writeFileSync(path.join(OUT_DIR, 'deps-report.md'), md, 'utf8');
console.log(JSON.stringify(report, null, 2));

if (!passed && process.argv.includes('--strict')) {
  process.exit(1);
}
