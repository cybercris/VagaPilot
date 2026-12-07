import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicFallbackMatch,
  computeMatchScore,
  computeInstantLocalPreScan,
  extractJdCatalogSkills,
} from './scoring';
import { normalizeExtractedResumeText } from './atsParser';
import type { MatchEvidence } from './types';

test('computes deterministic weighted match score with 2x critical requirements', () => {
  const evidence: MatchEvidence = {
    skills: [
      { name: 'TypeScript', matched: true, evidence: '7+ years' },
      { name: 'React', matched: true, evidence: 'React 19 portal' },
      { name: 'Node.js', matched: true, evidence: 'Settlement APIs' },
      { name: 'Rust', matched: false, evidence: null },
    ],
    // skillsScore = 3/4 = 75
    requirements: [
      { text: '5+ yrs TS/React', criticality: 'critical', status: 'met', reason: 'Has 7 yrs' }, // 2 / 2
      { text: 'Web performance', criticality: 'critical', status: 'partial', reason: 'LCP improved' }, // 1 / 2
      { text: 'Rust edge runtime', criticality: 'preferred', status: 'missing', reason: 'Not on CV' }, // 0 / 1
    ],
    // reqEarned = 3, reqMax = 5 -> requirementsScore = 60
    responsibilities: [
      { text: 'Build dashboard', aligned: true },
      { text: 'Own design system', aligned: true },
      { text: 'Build Terraform', aligned: false },
      { text: 'Improve CI/CD', aligned: true },
    ],
    // responsibilitiesScore = 3/4 = 75
    summaryAdvice: 'Strong frontend foundation; clarify edge tooling adaptability.',
  };

  const result = computeMatchScore(evidence);
  assert.equal(result.skillsScore, 75);
  assert.equal(result.requirementsScore, 60);
  assert.equal(result.responsibilitiesScore, 75);
  // 0.35*75 + 0.45*60 + 0.20*75 = 26.25 + 27 + 15 = 68.25 -> 68
  assert.equal(result.overallScore, 68);
  assert.equal(result.matchedSkillsCount, 3);
  assert.equal(result.totalSkillsCount, 4);
  assert.equal(result.verdict, 'Partial Fit — Tailor CV');
  assert.equal(result.verdictTone, 'amber');
});

test('assigns Strong Fit verdict at >= 75 and Low Fit below 50', () => {
  const strong: MatchEvidence = {
    skills: [
      { name: 'React', matched: true, evidence: 'Yes' },
      { name: 'Node', matched: true, evidence: 'Yes' },
    ],
    requirements: [
      { text: 'Core stack', criticality: 'critical', status: 'met', reason: 'Exact match' },
    ],
    responsibilities: [{ text: 'Ship features', aligned: true }],
    summaryAdvice: 'Apply directly.',
  };
  const strongResult = computeMatchScore(strong);
  assert.equal(strongResult.overallScore, 100);
  assert.equal(strongResult.verdict, 'Strong Fit — Apply');
  assert.equal(strongResult.verdictTone, 'emerald');

  const low: MatchEvidence = {
    skills: [
      { name: 'COBOL', matched: false, evidence: null },
      { name: 'Mainframe', matched: false, evidence: null },
    ],
    requirements: [
      { text: '10 yrs COBOL', criticality: 'critical', status: 'missing', reason: 'None' },
    ],
    responsibilities: [{ text: 'Maintain z/OS', aligned: false }],
    summaryAdvice: 'Major stack gap.',
  };
  const lowResult = computeMatchScore(low);
  assert.equal(lowResult.overallScore, 0);
  assert.equal(lowResult.verdict, 'Low Fit — Review Gaps');
  assert.equal(lowResult.verdictTone, 'rose');
});

test('handles empty evidence arrays safely without NaN', () => {
  const empty: MatchEvidence = {
    skills: [],
    requirements: [],
    responsibilities: [],
    summaryAdvice: '',
  };
  const res = computeMatchScore(empty);
  assert.equal(res.overallScore, 0);
  assert.equal(res.skillsScore, 0);
  assert.equal(res.requirementsScore, 0);
  assert.equal(res.responsibilitiesScore, 0);
  assert.deepEqual(res.missingCriticalRequirements, []);
});

test('supports tri-state responsibilities and surfaces missing critical must-haves', () => {
  const evidence: MatchEvidence = {
    skills: [
      { name: 'Python', matched: true, evidence: 'Backend services' },
      { name: 'TypeScript', matched: true, evidence: 'Full-stack apps' },
      { name: 'React', matched: true, evidence: 'Production UI' },
      { name: 'Temporal', matched: false, evidence: null },
    ],
    // skills = 75
    requirements: [
      { text: '5+ years production software', criticality: 'critical', status: 'met', reason: '7+ yrs' }, // 2/2
      { text: 'Live published SaaS with payments', criticality: 'critical', status: 'missing', reason: 'No link' }, // 0/2
      { text: 'React Native experience', criticality: 'preferred', status: 'met', reason: '4 apps' }, // 1/1
    ],
    // reqs = 3/5 = 60
    responsibilities: [
      { text: 'Build web and mobile features', aligned: true, status: 'aligned', reason: 'React + RN' }, // 1
      { text: 'Build AI agents & evals', aligned: false, status: 'partial', reason: 'Internal bot only' }, // 0.5
      { text: 'HIPAA PHI compliance', aligned: false, status: 'missing', reason: 'No HIPAA' }, // 0
    ],
    // resp = 1.5/3 = 50
    summaryAdvice: 'Add a live published SaaS link to address the missing must-have.',
  };

  const res = computeMatchScore(evidence);
  assert.equal(res.skillsScore, 75);
  assert.equal(res.requirementsScore, 60);
  assert.equal(res.responsibilitiesScore, 50);
  // 0.35*75 + 0.45*60 + 0.20*50 = 26.25 + 27 + 10 = 63.25 -> 63
  assert.equal(res.overallScore, 63);
  assert.deepEqual(res.missingCriticalRequirements, ['Live published SaaS with payments']);
  assert.equal(res.verdict, 'Partial Fit — Tailor CV');
});

test('computeInstantLocalPreScan extracts matched and missing JD stack in 0ms', () => {
  const pre = computeInstantLocalPreScan(
    ['TypeScript', 'React', 'Node.js', 'AWS'],
    'Senior Full-Stack Engineer experienced in PostgreSQL and Docker.',
    'We need strong TypeScript, React, Node.js, PostgreSQL, Rust, and Kubernetes skills.'
  );
  assert.ok(pre.matchedSkills.includes('TypeScript'));
  assert.ok(pre.matchedSkills.includes('React'));
  assert.ok(pre.matchedSkills.includes('Node.js'));
  assert.ok(pre.matchedSkills.includes('PostgreSQL'));
  assert.ok(pre.missingSkills.includes('Rust'));
  assert.ok(pre.missingSkills.includes('Kubernetes'));
  assert.equal(pre.estimatedSkillsPercent, Math.round((4 / 6) * 100));
});

test('extractJdCatalogSkills and pre-scan detect Event-driven and MUI/Ant Design/TanStack with synonym matching (AssureSoft regression)', () => {
  const assuresoftJd = `
    Senior Tech Lead — AssureSoft
    Requirements:
    - 7+ years of backend development experience with Node.js, microservices and serverless architectures.
    - Strong fullstack development experience with React and TypeScript on the frontend and Node.js and GraphQL on the backend.
    - Solid expertise in GraphQL APIs, REST APIs, event-driven architectures, and Micro Frontends.
    - Strong hands-on experience with AWS services, including Lambda, API Gateway, S3, DynamoDB, and RDS/Aurora.
    - Experience with NoSQL databases (DynamoDB) and relational databases (PostgreSQL on RDS/Aurora).
    - Strong experience with unit testing using Jest and React Testing Library, TDD, CI/CD pipelines.
    - Experience evaluating and leveraging AI-assisted coding tools, including Claude Code, Amazon Q, GitHub Copilot, and MCP.
    Nice to have:
    - Experience with Frontend UI libraries (MUI / Ant Design / TanStack).
  `;

  const detected = extractJdCatalogSkills(assuresoftJd, 25);
  assert.ok(detected.includes('Event-driven architectures'));
  assert.ok(detected.includes('MUI / Material UI'));
  assert.ok(detected.includes('Ant Design'));
  assert.ok(detected.includes('TanStack'));
  assert.ok(detected.includes('Micro Frontends'));
  assert.ok(detected.includes('DynamoDB'));
  assert.ok(detected.includes('AWS Lambda'));

  const pre = computeInstantLocalPreScan(
    [
      'React',
      'TypeScript',
      'Micro-Frontends',
      'Material UI',
      'Ant Design',
      'TanStack Query',
      'Node.js',
      'GraphQL',
      'REST',
      'Kafka',
      'RabbitMQ',
      'Event-Driven',
      'PostgreSQL',
      'Jest',
      'CI/CD',
      'AWS (ECS, S3, CloudFront, SQS, SNS, CloudWatch)',
    ],
    'Daily use of Claude, Cursor and GitHub Copilot, MCP, microservices.',
    assuresoftJd
  );

  // Must match via synonym & hyphen normalization
  assert.ok(pre.matchedSkills.includes('Event-driven architectures'));
  assert.ok(pre.matchedSkills.includes('MUI / Material UI'));
  assert.ok(pre.matchedSkills.includes('Ant Design'));
  assert.ok(pre.matchedSkills.includes('TanStack'));
  assert.ok(pre.matchedSkills.includes('Micro Frontends'));
  assert.ok(pre.matchedSkills.includes('AWS'));

  // Must honestly flag real sub-service gaps not present in the CV
  assert.ok(pre.missingSkills.includes('DynamoDB'));
  assert.ok(pre.missingSkills.includes('AWS Lambda'));
});

test('normalizeExtractedResumeText repairs broken PDF hyphens and replacement characters', () => {
  const broken = 'Backend: Kafka, RabbitMQ, Event\uFFFDDriven, Micro-\nFrontends, Event- Driven, AWS\u2013S3';
  const cleaned = normalizeExtractedResumeText(broken);
  assert.ok(cleaned.includes('Event-Driven'));
  assert.ok(cleaned.includes('Micro-Frontends'));
  assert.ok(cleaned.includes('AWS-S3'));
});

test('computes 4-tier OwlApply-grade ratings (excellent/good/fair/missing) and X/Y requirement/responsibility counters', () => {
  const evidence: MatchEvidence = {
    skills: [
      { name: 'React', matched: true, evidence: '5+ yrs' },
      { name: 'TypeScript', matched: true, evidence: '5+ yrs' },
      { name: 'Next.js', matched: true, evidence: 'Production apps' },
      { name: 'Rust', matched: false, evidence: null },
    ],
    // skills = 75
    requirements: [
      { text: '5+ yrs React', criticality: 'critical', rating: 'excellent', status: 'met', reason: 'Strong production React' }, // 2.0/2
      { text: 'Accessibility standards', criticality: 'critical', rating: 'good', status: 'met', reason: 'WCAG work' }, // 1.6/2
      { text: 'Offline sync persistence', criticality: 'critical', rating: 'fair', status: 'partial', reason: 'Basic caching' }, // 1.0/2
      { text: 'Rust WASM modules', criticality: 'preferred', rating: 'missing', status: 'missing', reason: 'Not mentioned' }, // 0/1
    ],
    // reqEarned = 4.6, reqMax = 7 -> round(65.71) = 66; matchedRequirementsCount = 3/4
    responsibilities: [
      { text: 'Build UI components', criticality: 'critical', rating: 'excellent', aligned: true, status: 'aligned', reason: 'Core role' }, // 2.0/2
      { text: 'Optimize rendering', criticality: 'critical', rating: 'good', aligned: true, status: 'aligned', reason: 'Good fit' }, // 1.6/2
      { text: 'On-call Rust SRE', criticality: 'preferred', rating: 'missing', aligned: false, status: 'missing', reason: 'Absent' }, // 0/1
    ],
    // respEarned = 3.6, respMax = 5 -> 72; matchedResponsibilitiesCount = 2/3
    summaryAdvice: 'Ótima aderência em React e TypeScript.',
  };

  const score = computeMatchScore(evidence);
  assert.equal(score.skillsScore, 75);
  assert.equal(score.requirementsScore, 66);
  assert.equal(score.responsibilitiesScore, 72);
  assert.equal(score.matchedRequirementsCount, 3);
  assert.equal(score.totalRequirementsCount, 4);
  assert.equal(score.matchedResponsibilitiesCount, 2);
  assert.equal(score.totalResponsibilitiesCount, 3);
  assert.deepEqual(score.missingCriticalRequirements, []);
  // 0.35*75 + 0.45*66 + 0.20*72 = 26.25 + 29.7 + 14.4 = 70.35 -> 70
  assert.equal(score.overallScore, 70);
});

test('extractJdCatalogSkills detects complete Grupo Boticario Gupy React Native stack including Diferenciais', () => {
  const gupyJd = `
    REQUISITOS E QUALIFICAÇÕES
    Desenvolvimento mobile: React Native, TypeScript, GraphQL.
    Plataformas nativas e lojas: Android e iOS, App Store e Google Play Store.
    Notificações push: push notification, Firebase Cloud Messaging (FCM), Salesforce Marketing Cloud.
    Testes: Jest / React Native Testing Library, Maestro.
    Observabilidade e release: Sentry e New Relic, Bitrise, CI/CD (GitHub Actions), Firebase.
    Arquitetura: mini apps usando Re.Pack e Module Federation.
    IA no desenvolvimento: assistentes de IA para codificação.
  `;
  const skills = extractJdCatalogSkills(gupyJd, 24);
  for (const expected of [
    'React Native',
    'TypeScript',
    'GraphQL',
    'Android',
    'iOS',
    'Jest',
    'React Native Testing Library',
    'Maestro',
    'Sentry / New Relic',
    'Bitrise',
    'CI/CD',
    'GitHub Actions',
    'Firebase',
    'Push Notifications (FCM / Salesforce Marketing Cloud)',
    'Re.Pack / Module Federation',
    'AI-assisted development',
  ]) {
    assert.ok(skills.includes(expected), `Expected skill "${expected}" to be detected in Gupy JD, got: ${skills.join(', ')}`);
  }
});

test('calibrates 3-tier criticality (critical/important/preferred) and graded skills (strong/partial/missing) to OwlApply BHG Financial benchmark', () => {
  const bhgJd = `
    Software Engineer — BHG Financial
    Requirements:
    - Practical experience building backend applications with C# and .NET, including ASP.NET Core APIs
    - Strong working knowledge of SQL and Microsoft SQL Server
    - Experience with Entity Framework Core or a comparable ORM
    - Experience with Azure, particularly Blob Storage, Key Vault, and Microsoft Entra ID
    - Experience with React, TypeScript, Docker, Kubernetes, Redis, CI/CD, GitHub Actions, Playwright
  `;
  const detected = extractJdCatalogSkills(bhgJd, 24);
  for (const expected of ['Azure', 'SQL Server', 'Entity Framework Core', 'ASP.NET Core', '.NET / C#', 'React', 'TypeScript']) {
    assert.ok(detected.includes(expected), `Expected "${expected}" to be detected in BHG JD, got: ${detected.join(', ')}`);
  }

  // Exact OwlApply BHG Financial evidence distribution:
  // Skills: 5 strong + 3 partial + 2 missing = 6.5/10 -> 65%
  // Requirements: 6 critical (3 exc, 2 fair, 1 miss), 5 important (2 exc, 1 good, 2 fair), 7 preferred (4 exc, 3 fair) -> 10/18 strong, 72%
  const bhgEvidence: MatchEvidence = {
    skills: [
      { name: 'C#', matched: true, level: 'strong', evidence: 'XP & Nutcache' },
      { name: 'ASP.NET Core', matched: true, level: 'strong', evidence: 'Production APIs' },
      { name: 'React / TypeScript', matched: true, level: 'strong', evidence: 'NTT Data' },
      { name: 'REST APIs', matched: true, level: 'strong', evidence: 'Production' },
      { name: 'CI/CD', matched: true, level: 'strong', evidence: 'GitHub Actions' },
      { name: 'SQL Server', matched: true, level: 'partial', evidence: 'Generic SQL only' },
      { name: 'Azure', matched: true, level: 'partial', evidence: 'No Key Vault/Entra ID' },
      { name: 'Kubernetes / Docker', matched: true, level: 'partial', evidence: 'Skills list only' },
      { name: 'Entity Framework Core', matched: false, level: 'missing', evidence: null },
      { name: 'Redis', matched: false, level: 'missing', evidence: null },
    ],
    requirements: [
      { text: 'Degree or 3-5 yrs', criticality: 'critical', rating: 'excellent', status: 'met', reason: 'BSc + 7y' },
      { text: 'C# / ASP.NET Core', criticality: 'critical', rating: 'excellent', status: 'met', reason: 'XP' },
      { text: 'SQL Server', criticality: 'critical', rating: 'fair', status: 'partial', reason: 'SQL only' },
      { text: 'React / TypeScript', criticality: 'critical', rating: 'excellent', status: 'met', reason: 'NTT Data' },
      { text: 'Entity Framework Core', criticality: 'critical', rating: 'missing', status: 'missing', reason: 'Absent' },
      { text: 'Azure Blob/KeyVault/Entra', criticality: 'critical', rating: 'fair', status: 'partial', reason: 'Azure generic' },
      { text: 'Urgency & comm', criticality: 'important', rating: 'fair', status: 'partial', reason: 'Indirect' },
      { text: 'Autonomy', criticality: 'important', rating: 'good', status: 'met', reason: 'End-to-end ownership' },
      { text: 'Analytical problem-solving', criticality: 'important', rating: 'excellent', status: 'met', reason: 'Lead role' },
      { text: 'Resilience under pressure', criticality: 'important', rating: 'fair', status: 'partial', reason: 'Indirect' },
      { text: 'Mentoring team', criticality: 'important', rating: 'excellent', status: 'met', reason: 'Mentoring' },
      { text: 'Kubernetes', criticality: 'preferred', rating: 'fair', status: 'partial', reason: 'Skill tag' },
      { text: 'Redis / queues', criticality: 'preferred', rating: 'fair', status: 'partial', reason: 'Skill tag' },
      { text: 'Docker / CI/CD', criticality: 'preferred', rating: 'fair', status: 'partial', reason: 'Partial' },
      { text: 'Playwright', criticality: 'preferred', rating: 'excellent', status: 'met', reason: 'E2E at NTT' },
      { text: 'Financial / regulated', criticality: 'preferred', rating: 'excellent', status: 'met', reason: 'XP Bank' },
      { text: 'Bachelors degree', criticality: 'preferred', rating: 'excellent', status: 'met', reason: 'Degree' },
      { text: 'Leadership skills', criticality: 'preferred', rating: 'excellent', status: 'met', reason: 'Tech lead' },
    ],
    responsibilities: [
      { text: 'Implement backlog', criticality: 'critical', rating: 'excellent', aligned: true, status: 'aligned' },
      { text: 'Write unit tests', criticality: 'critical', rating: 'good', aligned: true, status: 'aligned' },
      { text: 'File processing reconciliation', criticality: 'important', rating: 'missing', aligned: false, status: 'missing' },
      { text: 'Write SQL & EF Core', criticality: 'important', rating: 'fair', aligned: false, status: 'partial' },
    ],
    summaryAdvice: 'Strong .NET + React fit; highlight EF Core/SQL Server readiness.',
  };

  const score = computeMatchScore(bhgEvidence);
  assert.equal(score.skillsScore, 65);
  assert.equal(score.strongSkillsCount, 5);
  assert.equal(score.partialSkillsCount, 3);
  assert.equal(score.requirementsScore, 72);
  assert.equal(score.strongRequirementsCount, 10);
  assert.equal(score.totalRequirementsCount, 18);
  assert.equal(score.strongResponsibilitiesCount, 2);
  assert.deepEqual(score.missingCriticalRequirements, ['Entity Framework Core']);

  // Verify zero-token local fallback produces graded evidence without fabricating missing skills
  const fallback = buildDeterministicFallbackMatch(
    {
      id: 'cv-1',
      label: 'CV',
      language: 'en',
      template: 'technical',
      updatedAt: '2026-12-08T00:00:00.000Z',
      basics: { fullName: 'Cristiano', headline: 'Senior Engineer', email: '', phone: '', location: 'Recife', linkedin: '', github: '', portfolio: '' },
      summary: 'React and TypeScript engineer',
      skills: ['React', 'TypeScript', 'Kubernetes'],
      experiences: [{ id: 'e1', company: 'NTT', role: 'Senior', location: 'Remote', startDate: '2022', endDate: 'Present', current: true, bullets: ['Built React and TypeScript apps.'] }],
      education: [],
      languages: [],
    },
    { title: 'Software Engineer', company: 'BHG', description: bhgJd },
    'pt-BR'
  );
  const reactSkill = fallback.skills.find((s) => s.name === 'React');
  const k8sSkill = fallback.skills.find((s) => s.name === 'Kubernetes');
  const efSkill = fallback.skills.find((s) => s.name === 'Entity Framework Core');
  assert.equal(reactSkill?.level, 'strong');
  assert.equal(k8sSkill?.level, 'partial');
  assert.equal(efSkill?.level, 'missing');
});



