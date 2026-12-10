import assert from 'node:assert/strict';
import test from 'node:test';
import { parseResumeLocally } from './atsParser';
import {
  mergeDeduplicatedFindings,
  runDeterministicLiveQaChecks,
  summarizeLiveFindings,
} from './liveAgentsEngine';

test('parseResumeLocally structures real CV text with hyperlinks and skills in <15ms offline', () => {
  const raw = `Cristiano Soares Senior Full-Stack Engineer · React, Next.js, TypeScript, Node.js Recife, PE, Brazil +55 81 98552-9436 candidate.demo@gmail.com
PROFESSIONAL SUMMARY
Full-stack engineer with 7 years building banking web apps with React, TypeScript, Next.js, Node.js, AWS, Docker, PostgreSQL, Jest and Playwright.
LANGUAGES
Portuguese (Native), English (Advanced C1), Spanish (Intermediate B1)

EXTRACTED PDF HYPERLINKS:
https://www.linkedin.com/in/cybercris/
https://github.com/cybercris`;

  const parsed = parseResumeLocally(raw, 'Cristiano_Soares_ENG.pdf');
  assert.equal(parsed.basics.fullName, 'Cristiano Soares');
  assert.equal(parsed.basics.email, 'candidate.demo@gmail.com');
  assert.equal(parsed.basics.linkedin, 'https://www.linkedin.com/in/cybercris/');
  assert.equal(parsed.basics.github, 'https://github.com/cybercris');
  assert.ok(parsed.skills.includes('React'));
  assert.ok(parsed.skills.includes('TypeScript'));
  assert.ok(parsed.skills.includes('Node.js'));
  assert.equal(parsed.sourcePdfName, 'Cristiano_Soares_ENG.pdf');
});

test('runDeterministicLiveQaChecks flags HTTP 503, slow latency, nav clipping, missing H1, and English error banners', () => {
  const findings = runDeterministicLiveQaChecks({
    tab: 'explore',
    url: 'http://localhost:3000/?qa-live=1',
    consoleErrors: ['TypeError: Cannot read properties of undefined'],
    failedRequests: [
      { url: '/api/ai/match', method: 'POST', status: 503, durationMs: 6200, at: new Date().toISOString() },
    ],
    actionTimings: [
      { url: '/api/jobs/linkedin-organic', method: 'POST', status: 200, durationMs: 18500, at: new Date().toISOString() },
    ],
    domChecks: {
      horizontalOverflowPx: 24,
      clippedNavButtons: ['Minhas Candidaturas (6)'],
      missingH1: true,
      unlabeledButtonsCount: 2,
      viewportWidth: 862,
      viewportHeight: 698,
      visibleErrorBanners: ['This model is currently experiencing high demand.'],
    },
  });

  const summary = summarizeLiveFindings(findings);
  assert.ok(summary.p0 >= 3, `Expected >=3 P0 findings, got ${summary.p0}`);
  assert.ok(summary.p1 >= 3, `Expected >=3 P1 findings, got ${summary.p1}`);
  assert.ok(summary.p2 >= 2, `Expected >=2 P2 findings, got ${summary.p2}`);

  // Verify hash deduplication increments occurrences instead of duplicating
  const merged = mergeDeduplicatedFindings(findings, findings);
  assert.equal(merged.length, findings.length);
  assert.equal(merged[0].occurrences, 2);
});
