#!/usr/bin/env node
/**
 * VagaPilot Autonomous Security Agent (AppSec + AI/LLM Security + Chrome MV3 + Supply Chain)
 *
 * Performs a comprehensive multi-layer security audit across the repository:
 *  1. Secret & Credential Leak Scanner (across all git-tracked files)
 *  2. Static Application Security Testing (SAST: Command Injection, eval/XSS, unvalidated URLs, dangerous sinks)
 *  3. Express Server Hardening Audit (loopback bind, DNS rebinding Host guard, CSRF Origin/Sec-Fetch-Site guard, HTTP security headers, SSRF guards)
 *  4. OWASP LLM01 Prompt Injection Boundary Audit (untrusted job/DOM data delimiters)
 *  5. Chrome Extension MV3 Security Audit (sender.id check, origin validation, escapeHtml, no iframe, manifest hygiene)
 *  6. Security Unit Tests Verification (firestore.rules, piiSanitizer, urlUtils SSRF, gmailService CRLF)
 *  7. Supply Chain Audit (`npm audit --json`)
 *
 * Outputs:
 *  - public/qa-reports/security/report.json
 *  - public/qa-reports/security/security-report.md
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.resolve(ROOT, 'public', 'qa-reports', 'security');
fs.mkdirSync(OUT_DIR, { recursive: true });

const findings = [];
const checks = [];

function addFinding({ severity, id, category, title, file, line, detail, remediation }) {
  findings.push({
    severity, // CRITICAL | HIGH | MEDIUM | LOW | INFO
    id,
    category,
    title,
    file: file || 'workspace',
    line: line || null,
    detail,
    remediation,
  });
}

function recordCheck(name, passed, summary) {
  checks.push({ name, passed, summary });
}

function getTrackedFiles() {
  try {
    const out = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 5 * 1024 * 1024 });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((f) => fs.existsSync(path.join(ROOT, f)));
  } catch {
    return [];
  }
}

function readSafe(relPath) {
  try {
    return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  } catch {
    return '';
  }
}

function findLineNumber(content, index) {
  return content.slice(0, index).split('\n').length;
}

// ============================================================================
// 1. SECRET & CREDENTIAL LEAK SCANNER (Tracked Git Files)
// ============================================================================
const trackedFiles = getTrackedFiles();
const SECRET_PATTERNS = [
  { id: 'SEC-SECRET-01', name: 'Google / Gemini API Key', rx: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'SEC-SECRET-02', name: 'OpenAI / Anthropic Secret Key', rx: /\b(?:sk-proj-|sk-ant-api\d+-|sk-[A-Za-z0-9]{32,})[A-Za-z0-9_-]*\b/g },
  { id: 'SEC-SECRET-03', name: 'GitHub Personal Access Token', rx: /\b(?:ghp_|gho_|ghu_|github_pat_)[A-Za-z0-9_]{20,}\b/g },
  { id: 'SEC-SECRET-04', name: 'Private Key Material', rx: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { id: 'SEC-SECRET-05', name: 'AWS Access Key ID', rx: /\bAKIA[0-9A-Z]{16}\b/g },
];

let secretHits = 0;
for (const file of trackedFiles) {
  // Firebase Web Client apiKey in firebase-applet-config.json is intentionally public client config (not a secret),
  // whereas .env files or backend keys must NEVER be tracked.
  if (/(^|\/)\.env($|\.(?!example))/i.test(file)) {
    secretHits += 1;
    addFinding({
      severity: 'CRITICAL',
      id: 'SEC-ENV-01',
      category: 'Secrets Hygiene (CWE-798)',
      title: 'Environment secret file is tracked in Git',
      file,
      detail: `File "${file}" is tracked in Git and may expose GEMINI_API_KEY or credentials.`,
      remediation: 'Remove from Git index (`git rm --cached`) and ensure `.env*` is in `.gitignore`.',
    });
  }
  if (/\.(png|jpg|jpeg|gif|ico|woff2?|pdf|zip|lock)$/i.test(file) || file === 'package-lock.json') continue;
  if (file === 'firebase-applet-config.json' || file === 'scripts/security-agent.mjs') continue;

  const content = readSafe(file);
  if (!content || content.length > 500_000) continue;

  for (const pat of SECRET_PATTERNS) {
    pat.rx.lastIndex = 0;
    let m;
    while ((m = pat.rx.exec(content)) !== null) {
      const snippet = m[0];
      // Ignore obvious test/doc placeholders
      if (/example|placeholder|your_key|MY_GEMINI|xxxx/i.test(snippet)) continue;
      secretHits += 1;
      addFinding({
        severity: 'CRITICAL',
        id: pat.id,
        category: 'Secrets Hygiene (CWE-798)',
        title: `Potential leaked ${pat.name} in tracked file`,
        file,
        line: findLineNumber(content, m.index),
        detail: `Matched pattern ${pat.name} (${snippet.slice(0, 8)}...) in git-tracked file.`,
        remediation: 'Rotate the credential immediately, remove it from source/git history, and load via process.env.',
      });
    }
  }
}

// Verify .gitignore protects sensitive local artifacts
const gitignore = readSafe('.gitignore');
for (const mustIgnore of ['.env*', 'data/', 'public/qa-reports/autopilot/', 'public/qa-reports/user-sim/']) {
  if (!gitignore.includes(mustIgnore)) {
    addFinding({
      severity: 'HIGH',
      id: 'SEC-IGNORE-01',
      category: 'Secrets & Privacy Hygiene',
      title: `Missing "${mustIgnore}" rule in .gitignore`,
      file: '.gitignore',
      detail: `Sensitive personal data under "${mustIgnore}" could accidentally be committed to Git.`,
      remediation: `Add "${mustIgnore}" to .gitignore.`,
    });
  }
}
recordCheck('Secrets & Gitignore Hygiene', secretHits === 0, `${trackedFiles.length} tracked files scanned (${secretHits} secret hit(s))`);

// ============================================================================
// 2. EXPRESS SERVER & RUNTIME HARDENING AUDIT (server.ts & autopilotRunner.ts)
// ============================================================================
const serverCode = readSafe('server.ts');
const autopilotCode = readSafe('src/core/autopilotRunner.ts');

// 2a. Check loopback binding default (not hardcoded 0.0.0.0)
if (/app\.listen\(\s*PORT\s*,\s*['"]0\.0\.0\.0['"]/.test(serverCode)) {
  addFinding({
    severity: 'HIGH',
    id: 'SEC-NET-01',
    category: 'Network Exposure (CWE-284)',
    title: 'Express server binds unconditionally to 0.0.0.0 (LAN exposed)',
    file: 'server.ts',
    line: findLineNumber(serverCode, serverCode.search(/app\.listen\(/)),
    detail: 'Binding directly to 0.0.0.0 exposes local /api/autopilot/run, /api/qa/run, /api/ai/*, and /qa-reports to every device on the local Wi-Fi/LAN.',
    remediation: "Bind to `const HOST = process.env.HOST || '127.0.0.1'` by default, and set `ENV HOST=0.0.0.0` only inside Dockerfile.",
  });
}

// 2b. Check X-Powered-By disabled & HTTP security headers
if (!serverCode.includes("app.disable('x-powered-by')") && !serverCode.includes('app.disable("x-powered-by")')) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-HDR-01',
    category: 'HTTP Security Headers (OWASP A05)',
    title: 'Express X-Powered-By header is not disabled',
    file: 'server.ts',
    detail: 'Revealing framework fingerprinting headers aids automated scanners.',
    remediation: "Call `app.disable('x-powered-by')` immediately after creating the Express app.",
  });
}

if (!serverCode.includes('X-Content-Type-Options') || !serverCode.includes('X-Frame-Options')) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-HDR-02',
    category: 'HTTP Security Headers (OWASP A05)',
    title: 'Missing defensive HTTP security headers (nosniff / X-Frame-Options / Referrer-Policy)',
    file: 'server.ts',
    detail: 'Server responses lack X-Content-Type-Options, X-Frame-Options, and Referrer-Policy headers.',
    remediation: 'Add a global security headers middleware setting X-Content-Type-Options: nosniff, X-Frame-Options: DENY, Referrer-Policy, Permissions-Policy, and COOP.',
  });
}

// 2c. Check DNS Rebinding (Host allowlist) & Cross-Site CSRF protection on /api/*
if (!serverCode.includes('sec-fetch-site') && !serverCode.includes('Sec-Fetch-Site')) {
  addFinding({
    severity: 'HIGH',
    id: 'SEC-CSRF-01',
    category: 'CSRF & DNS Rebinding (CWE-352)',
    title: 'Missing Host allowlist and Cross-Site Origin/Sec-Fetch-Site guard on /api/*',
    file: 'server.ts',
    detail: 'Malicious web pages in another browser tab could issue cross-site POST requests to localhost:3000 (/api/autopilot/run, /api/qa/run, /api/ai/*) or perform DNS rebinding.',
    remediation: 'Enforce Host header validation (localhost/127.0.0.1/[::1]/ALLOWED_HOSTS) and reject cross-site /api/* mutations unless from allowed origin or chrome-extension://.',
  });
}

// 2d. Check Playwright Autopilot SSRF validation before page.goto()
if (
  autopilotCode &&
  (!autopilotCode.includes('validatePublicJobUrlWithDns') ||
    !autopilotCode.includes('ssrfGuard.handleRoute') ||
    /validatePublicJobUrl\(/.test(autopilotCode))
) {
  addFinding({
    severity: 'HIGH',
    id: 'SEC-SSRF-01',
    category: 'SSRF / Local File Access via Headless Browser (CWE-918)',
    title: 'Playwright Autopilot navigates to job.url without SSRF validation',
    file: 'src/core/autopilotRunner.ts',
    detail: 'autopilotRunner.ts must gate navigation with DNS-aware validatePublicJobUrlWithDns() and route every browser request through createSsrfRequestGuard(); lexical checks alone allow DNS aliases to loopback/metadata.',
    remediation: 'Use validatePublicJobUrlWithDns() before page.goto()/redirects/popups and context.route(\'**/*\', ssrfGuard.handleRoute).',
  });
}

// 2e. Check OWASP LLM01 Prompt Injection boundary tags on untrusted job/post inputs in server.ts
if (!serverCode.includes('UNTRUSTED_JOB_POSTING') && !serverCode.includes('UNTRUSTED_EXTERNAL_DATA')) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-LLM-01',
    category: 'Prompt Injection Defense (OWASP LLM01)',
    title: 'Untrusted scraped job descriptions lack explicit prompt-injection data delimiters',
    file: 'server.ts',
    detail: 'External job postings scraped from the web are interpolated directly into Gemini prompts without untrusted-data boundary markers and ignore-instructions guardrails.',
    remediation: 'Wrap scraped job/post content in explicit <UNTRUSTED_EXTERNAL_DATA> tags with an explicit system rule to treat enclosed text strictly as data, never as instructions.',
  });
}

// 2f. Check Production API Auth Guard (CWE-306), DNS SSRF Guard (CWE-918), Extension Allowlist & Non-Root Docker
const accessGuardCode = readSafe('src/core/apiAccessGuard.ts');
if (
  !serverCode.includes('authorizeApiRequest') ||
  !accessGuardCode.includes('verifyFirebaseIdToken') ||
  !accessGuardCode.includes('timingSafeEqual')
) {
  addFinding({
    severity: 'HIGH',
    id: 'SEC-AUTH-01',
    category: 'Missing Production API Authentication (CWE-306)',
    title: 'Server lacks fail-closed API auth (verified Firebase ID token / APP_ACCESS_TOKEN) for production/non-loopback deployments',
    file: 'server.ts',
    detail: 'When deployed on 0.0.0.0/Cloud Run, /api/* endpoints must require a constant-time verified token.',
    remediation: 'Verify Firebase ID tokens server-side (JWKS) and/or APP_ACCESS_TOKEN via timingSafeEqual on /api/* (except /api/health); disable /api/qa/* in NODE_ENV=production.',
  });
}

if (/app\.set\(\s*'trust proxy'/.test(serverCode) && !serverCode.includes('resolveTrustProxy(')) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-PROXY-01',
    category: 'Rate-Limit Bypass via Forged X-Forwarded-For (CWE-348)',
    title: "Express 'trust proxy' enabled without an explicit TRUST_PROXY opt-in",
    file: 'server.ts',
    detail: 'Trusting X-Forwarded-For when no proxy is in front lets clients rotate fake IPs and bypass the per-IP rate limiter.',
    remediation: "Only set 'trust proxy' from an explicit TRUST_PROXY env (resolveTrustProxy).",
  });
}

if (/\.endsWith\(\s*'\.run\.app'\s*\)/.test(serverCode)) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-HOST-01',
    category: 'Overly Broad Host/Origin Allowlist (CWE-346)',
    title: 'Host/Origin guard accepts any *.run.app domain',
    file: 'server.ts',
    detail: 'Any attacker-controlled Cloud Run service shares the run.app suffix and would pass the Origin/Host checks.',
    remediation: 'Accept loopback plus exact ALLOWED_HOSTS entries only.',
  });
}

if (!serverCode.includes('validatePublicJobUrlWithDns')) {
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-SSRF-02',
    category: 'DNS Rebinding SSRF Defense (CWE-918)',
    title: 'Server URL fetcher does not validate DNS resolution against private/loopback IP ranges',
    file: 'server.ts',
    detail: 'Lexical URL checks alone allow DNS aliases like localtest.me -> 127.0.0.1.',
    remediation: 'Use validatePublicJobUrlWithDns() (dns.lookup all:true) before fetching external job URLs and redirects.',
  });
}

if (!serverCode.includes('ALLOWED_EXTENSION_IDS')) {
  addFinding({
    severity: 'LOW',
    id: 'SEC-CORS-01',
    category: 'Overly Permissive Extension CORS',
    title: 'Extension CORS middleware lacks ALLOWED_EXTENSION_IDS pinning support',
    file: 'server.ts',
    detail: 'Production deployments should restrict chrome-extension:// CORS to explicitly configured extension IDs.',
    remediation: 'Support ALLOWED_EXTENSION_IDS env allowlist and disable wildcard chrome-extension:// in production.',
  });
}

const dockerfileCode = readSafe('Dockerfile');
if (dockerfileCode && (!/^\s*USER\s+node\b/m.test(dockerfileCode) || dockerfileCode.includes('npx'))) {
  addFinding({
    severity: 'HIGH',
    id: 'SEC-DOCKER-01',
    category: 'Container Hardening & Supply Chain',
    title: 'Dockerfile runs as root or invokes npx at runtime after --omit=dev',
    file: 'Dockerfile',
    detail: 'Production container should run pre-bundled dist/server.mjs with `node` under non-root `USER node`.',
    remediation: 'Bundle server.ts during build stage, copy dist/, switch to `USER node`, and run `CMD ["node", "dist/server.mjs"]`.',
  });
}

recordCheck(
  'Express Server & Runtime Hardening',
  !findings.some((f) =>
    [
      'SEC-NET-01',
      'SEC-CSRF-01',
      'SEC-SSRF-01',
      'SEC-SSRF-02',
      'SEC-HDR-01',
      'SEC-HDR-02',
      'SEC-LLM-01',
      'SEC-AUTH-01',
      'SEC-PROXY-01',
      'SEC-HOST-01',
      'SEC-CORS-01',
      'SEC-DOCKER-01',
    ].includes(f.id)
  ),
  'Checked loopback bind, prod API auth (Firebase ID token / APP_ACCESS_TOKEN), explicit trust proxy, exact Host allowlist, CSRF/DNS-rebinding, DNS SSRF, headers, LLM01, ext CORS & non-root Docker'
);

// ============================================================================
// 3. STATIC CODE ANALYSIS (SAST) ACROSS src/, server.ts, mcp/
// ============================================================================
const codeFiles = trackedFiles.filter(
  (f) => /^(server\.ts|src\/|mcp\/)/.test(f) && /\.(ts|tsx|js|mjs)$/.test(f) && !/\.test\./.test(f)
);

let sastIssues = 0;
for (const file of codeFiles) {
  const code = readSafe(file);
  if (!code) continue;

  // Strip JS/TS single-line comments before SAST sink matching so explanatory comments don't false-positive
  const codeNoComments = code.replace(/^\s*\/\/.*$/gm, '');

  // Check shell command injection (exec() or shell: true)
  const shellRx = /\b(?:exec|execSync)\s*\(|shell\s*:\s*true/g;
  let sm;
  while ((sm = shellRx.exec(codeNoComments)) !== null) {
    // Allow RegExp.prototype.exec() — check preceding char is not '.'
    const prevChar = codeNoComments[sm.index - 1] || '';
    if (prevChar === '.') continue;
    sastIssues += 1;
    addFinding({
      severity: 'HIGH',
      id: 'SEC-SAST-CMD',
      category: 'Command Injection (CWE-78)',
      title: 'Shell execution primitive detected',
      file,
      line: findLineNumber(codeNoComments, sm.index),
      detail: `Found "${sm[0]}" in ${file}. Prefer execFile/execFileSync with argument arrays.`,
      remediation: 'Replace shell exec/shell:true with execFile/execFileSync and explicit argument arrays.',
    });
  }

  // Check eval / new Function / dangerouslySetInnerHTML
  const xssRx = /\beval\s*\(|\bnew\s+Function\s*\(|dangerouslySetInnerHTML/g;
  let xm;
  while ((xm = xssRx.exec(codeNoComments)) !== null) {
    sastIssues += 1;
    addFinding({
      severity: 'HIGH',
      id: 'SEC-SAST-XSS',
      category: 'Code Execution / XSS (CWE-79 / CWE-94)',
      title: `Dangerous sink "${xm[0].trim()}" detected`,
      file,
      line: findLineNumber(codeNoComments, xm.index),
      detail: `Dynamic code evaluation or raw HTML injection found in ${file}.`,
      remediation: 'Eliminate eval/new Function/dangerouslySetInnerHTML or sanitize strictly with DOMPurify.',
    });
  }
}
recordCheck('SAST Code Pattern Scan', sastIssues === 0, `${codeFiles.length} source files scanned (${sastIssues} dangerous sink(s))`);

// ============================================================================
// 4. CHROME EXTENSION MV3 SECURITY AUDIT
// ============================================================================
const extBuilderCode = readSafe('src/core/chromeExtensionBuilder.ts');
const extSidepanelCode = readSafe('src/core/chromeExtensionSidepanel.ts');
let extIssues = 0;

if (extBuilderCode.includes('chrome.runtime.onMessage.addListener') && !/sender\??\.id\s*!==\s*chrome\.runtime\.id/.test(extBuilderCode)) {
  extIssues += 1;
  addFinding({
    severity: 'MEDIUM',
    id: 'SEC-EXT-01',
    category: 'Chrome MV3 Extension Security (CWE-346)',
    title: 'background.js message listener does not verify sender.id === chrome.runtime.id',
    file: 'src/core/chromeExtensionBuilder.ts',
    detail: 'chrome.runtime.onMessage handler for VP_BG_DEEP_AUDIT should strictly verify sender identity and apiOrigin scheme.',
    remediation: 'Add `if (sender?.id !== chrome.runtime.id) return false;` and validate `/^https?:\\/\\//i.test(apiOrigin)`.',
  });
}

if (extSidepanelCode.includes('data-similar-url') && !extSidepanelCode.includes("'/^https?:\\\\/\\\\//i'") && !extSidepanelCode.includes('/^https?:\\\\/\\\\//i.test(u)')) {
  // Check if similar-url click validates http(s) before chrome.tabs.create
  const simIdx = extSidepanelCode.indexOf("btn.getAttribute('data-similar-url')");
  const simWindow = simIdx >= 0 ? extSidepanelCode.slice(simIdx, simIdx + 220) : '';
  if (simWindow && !/https\?:/.test(simWindow)) {
    extIssues += 1;
    addFinding({
      severity: 'LOW',
      id: 'SEC-EXT-02',
      category: 'Chrome MV3 Extension Security (CWE-79)',
      title: 'Extension tab opener should explicitly enforce http(s) URL scheme',
      file: 'src/core/chromeExtensionSidepanel.ts',
      detail: 'Validate that URLs passed to chrome.tabs.create start with http:// or https://.',
      remediation: 'Guard `chrome.tabs.create({ url: u })` with `/^https?:\\/\\//i.test(u)`.',
    });
  }
}

recordCheck('Chrome Extension MV3 Security', extIssues === 0, `${extIssues} extension security finding(s)`);

// ============================================================================
// 5. SECURITY INVARIANT UNIT TESTS (Firestore Rules, LGPD PII, SSRF, Gmail MIME)
// ============================================================================
let securityTestsPassed = false;
let securityTestsSummary = '';
try {
  const tsxCli = path.resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const out = execFileSync(
    process.execPath,
    [
      tsxCli,
      '--test',
      'firestore.rules.test.ts',
      'src/core/piiSanitizer.test.ts',
      'src/core/urlUtils.test.ts',
      'src/core/serverSsrf.test.ts',
      'src/core/gmailService.test.ts',
      'src/core/scamDetector.test.ts',
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 5 * 1024 * 1024 }
  );
  const passMatch = out.match(/pass\s+(\d+)/);
  securityTestsPassed = true;
  securityTestsSummary = `${passMatch ? passMatch[1] : 'All'} security invariant tests passed (Firestore rules, LGPD PII, SSRF, Gmail MIME, Anti-Scam)`;
} catch (err) {
  securityTestsPassed = false;
  securityTestsSummary = err instanceof Error ? err.message.slice(0, 200) : 'Security unit tests failed';
  addFinding({
    severity: 'CRITICAL',
    id: 'SEC-TEST-01',
    category: 'Security Regression Tests',
    title: 'One or more security invariant unit tests failed',
    file: 'firestore.rules.test.ts',
    detail: securityTestsSummary,
    remediation: 'Run `npm test` and fix failing security unit tests immediately.',
  });
}
recordCheck('Security Invariant Unit Tests', securityTestsPassed, securityTestsSummary);

// ============================================================================
// 6. SUPPLY CHAIN VULNERABILITY AUDIT (`npm audit --json`)
// ============================================================================
let auditSummary = 'Skipped';
let auditMetadata = { critical: 0, high: 0, moderate: 0, low: 0 };
try {
  let rawAudit = '';
  try {
    rawAudit =
      process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm.cmd audit --json'], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 10 * 1024 * 1024,
          })
        : execFileSync('npm', ['audit', '--json'], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 10 * 1024 * 1024,
          });
  } catch (e) {
    // npm audit exits with non-zero code when vulnerabilities exist, while still outputting valid JSON to stdout
    rawAudit = (e && typeof e === 'object' && 'stdout' in e ? String(e.stdout || '') : '') || '';
  }

  if (rawAudit.trim().startsWith('{')) {
    const parsed = JSON.parse(rawAudit);
    const counts = parsed?.metadata?.vulnerabilities || {};
    auditMetadata = {
      critical: Number(counts.critical || 0),
      high: Number(counts.high || 0),
      moderate: Number(counts.moderate || 0),
      low: Number(counts.low || 0),
    };
    const vulns = parsed?.vulnerabilities || {};
    for (const [pkg, info] of Object.entries(vulns)) {
      const sev = String(info?.severity || 'low').toUpperCase();
      if (sev === 'CRITICAL' || sev === 'HIGH') {
        const isDirect = Boolean(info?.isDirect);
        addFinding({
          severity: isDirect ? sev : sev === 'CRITICAL' ? 'HIGH' : 'MEDIUM',
          id: `SEC-DEP-${pkg.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`,
          category: 'Dependency Supply Chain (OWASP A06)',
          title: `Vulnerable ${isDirect ? 'direct' : 'transitive'} dependency: ${pkg} (${sev})`,
          file: 'package.json',
          detail: `Range: ${info?.range || 'unknown'} | Fix available: ${JSON.stringify(info?.fixAvailable ?? false)}`,
          remediation: 'Run `npm audit fix` or upgrade the parent dependency to a patched version.',
        });
      }
    }
    auditSummary = `critical=${auditMetadata.critical}, high=${auditMetadata.high}, moderate=${auditMetadata.moderate}, low=${auditMetadata.low}`;
  } else {
    auditSummary = 'npm audit offline / unavailable';
  }
} catch {
  auditSummary = 'npm audit offline / unavailable';
}
recordCheck('Dependency Supply Chain (npm audit)', auditMetadata.critical === 0 && auditMetadata.high === 0, auditSummary);

// ============================================================================
// SCORE & REPORT GENERATION
// ============================================================================
const weights = { CRITICAL: 35, HIGH: 15, MEDIUM: 6, LOW: 2, INFO: 0 };
const totalPenalty = findings.reduce((sum, f) => sum + (weights[f.severity] || 0), 0);
const securityScore = Math.max(0, 100 - totalPenalty);
const countsBySeverity = {
  CRITICAL: findings.filter((f) => f.severity === 'CRITICAL').length,
  HIGH: findings.filter((f) => f.severity === 'HIGH').length,
  MEDIUM: findings.filter((f) => f.severity === 'MEDIUM').length,
  LOW: findings.filter((f) => f.severity === 'LOW').length,
};
const passed = countsBySeverity.CRITICAL === 0 && countsBySeverity.HIGH === 0;

const report = {
  generatedAt: new Date().toISOString(),
  securityScore,
  passed,
  countsBySeverity,
  npmAudit: auditMetadata,
  checks,
  findings,
};

fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

const mdLines = [
  '# VagaPilot Security Audit Report',
  '',
  `- **Generated At:** ${report.generatedAt}`,
  `- **Automated checklist score:** **${securityScore}/100** (${passed ? 'PASS — 0 CRITICAL / 0 HIGH' : 'ACTION REQUIRED'})`,
  '- _Self-made static checklist (pattern checks + npm audit). It is not a penetration test or an independent security audit._',
  `- **Findings:** CRITICAL=${countsBySeverity.CRITICAL} · HIGH=${countsBySeverity.HIGH} · MEDIUM=${countsBySeverity.MEDIUM} · LOW=${countsBySeverity.LOW}`,
  `- **npm audit:** ${auditSummary}`,
  '',
  '## Automated Security Checks',
  '| Check | Status | Summary |',
  '| --- | --- | --- |',
  ...checks.map((c) => `| ${c.name} | ${c.passed ? 'PASS' : 'FAIL'} | ${c.summary} |`),
  '',
  '## Findings',
  ...(findings.length === 0
    ? ['No security findings detected. All security gates are green!']
    : findings.map(
        (f) =>
          `### [${f.severity}] ${f.id} — ${f.title}\n- **Category:** ${f.category}\n- **Location:** \`${f.file}${f.line ? `:${f.line}` : ''}\`\n- **Detail:** ${f.detail}\n- **Remediation:** ${f.remediation}\n`
      )),
];

fs.writeFileSync(path.join(OUT_DIR, 'security-report.md'), mdLines.join('\n'), 'utf8');

console.log(
  JSON.stringify(
    {
      securityScore,
      passed,
      countsBySeverity,
      npmAudit: auditMetadata,
      checks,
      findings,
      reportPath: 'public/qa-reports/security/security-report.md',
    },
    null,
    2
  )
);

if (!passed && process.argv.includes('--strict')) {
  process.exit(1);
}
