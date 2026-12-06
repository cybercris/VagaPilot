import type { EvidenceRating, FitVerdict, MatchEvidence, MatchScoreBreakdown } from './types';

function ratingToFactor(rating: EvidenceRating | undefined): number | null {
  if (rating === 'excellent') return 1.0;
  if (rating === 'good') return 0.8;
  if (rating === 'fair') return 0.5;
  if (rating === 'missing') return 0.0;
  return null;
}

/**
 * Deterministic match score calculator.
 * LLMs only supply structured evidence; TypeScript computes all percentages and verdicts.
 *
 * Weights:
 * - Skills: 35%
 * - Requirements: 45% (critical = 2x weight, preferred = 1x weight;
 *   4-tier ratings: excellent = 1.0, good = 0.8, fair = 0.5, missing = 0.0;
 *   legacy fallback: met = 1.0, partial = 0.5, missing = 0.0)
 * - Responsibilities: 20% (same 4-tier rating weights, critical = 2x if specified)
 */
export function computeMatchScore(evidence: MatchEvidence): MatchScoreBreakdown {
  const skills = Array.isArray(evidence.skills) ? evidence.skills : [];
  const requirements = Array.isArray(evidence.requirements) ? evidence.requirements : [];
  const responsibilities = Array.isArray(evidence.responsibilities)
    ? evidence.responsibilities
    : [];

  const matchedSkillsCount = skills.filter((s) => Boolean(s.matched)).length;
  const totalSkillsCount = skills.length;
  const skillsScore =
    totalSkillsCount > 0
      ? Math.round((matchedSkillsCount / totalSkillsCount) * 100)
      : 0;

  let reqWeightedEarned = 0;
  let reqWeightedMax = 0;
  let matchedRequirementsCount = 0;
  for (const req of requirements) {
    const weight = req.criticality === 'critical' ? 2 : 1;
    reqWeightedMax += weight;
    const ratingFactor = ratingToFactor(req.rating);
    if (ratingFactor !== null) {
      reqWeightedEarned += weight * ratingFactor;
      if (req.rating !== 'missing') matchedRequirementsCount += 1;
    } else if (req.status === 'met') {
      reqWeightedEarned += weight;
      matchedRequirementsCount += 1;
    } else if (req.status === 'partial') {
      reqWeightedEarned += weight * 0.5;
      matchedRequirementsCount += 1;
    }
  }
  const requirementsScore =
    reqWeightedMax > 0
      ? Math.round((reqWeightedEarned / reqWeightedMax) * 100)
      : 0;

  let respWeightedEarned = 0;
  let respWeightedMax = 0;
  let matchedResponsibilitiesCount = 0;
  for (const r of responsibilities) {
    const weight = r.criticality === 'critical' ? 2 : 1;
    respWeightedMax += weight;
    const ratingFactor = ratingToFactor(r.rating);
    if (ratingFactor !== null) {
      respWeightedEarned += weight * ratingFactor;
      if (r.rating !== 'missing') matchedResponsibilitiesCount += 1;
    } else if (r.status === 'aligned') {
      respWeightedEarned += weight;
      matchedResponsibilitiesCount += 1;
    } else if (r.status === 'partial') {
      respWeightedEarned += weight * 0.5;
      matchedResponsibilitiesCount += 1;
    } else if (r.status === 'missing') {
      respWeightedEarned += 0;
    } else if (r.aligned) {
      respWeightedEarned += weight;
      matchedResponsibilitiesCount += 1;
    }
  }
  const responsibilitiesScore =
    respWeightedMax > 0
      ? Math.round((respWeightedEarned / respWeightedMax) * 100)
      : 0;

  const missingCriticalRequirements = requirements
    .filter((req) => {
      const isMissing = req.rating ? req.rating === 'missing' : req.status === 'missing';
      return req.criticality === 'critical' && isMissing;
    })
    .map((req) => req.text);

  const rawOverall =
    0.35 * skillsScore + 0.45 * requirementsScore + 0.2 * responsibilitiesScore;
  const overallScore = Math.max(0, Math.min(100, Math.round(rawOverall)));

  let verdict: FitVerdict;
  let verdictTone: 'emerald' | 'amber' | 'rose';

  if (overallScore >= 75 && missingCriticalRequirements.length === 0) {
    verdict = 'Strong Fit — Apply';
    verdictTone = 'emerald';
  } else if (overallScore >= 50) {
    verdict = 'Partial Fit — Tailor CV';
    verdictTone = 'amber';
  } else {
    verdict = 'Low Fit — Review Gaps';
    verdictTone = 'rose';
  }

  return {
    overallScore,
    skillsScore,
    requirementsScore,
    responsibilitiesScore,
    matchedSkillsCount,
    totalSkillsCount,
    matchedRequirementsCount,
    totalRequirementsCount: requirements.length,
    matchedResponsibilitiesCount,
    totalResponsibilitiesCount: responsibilities.length,
    missingCriticalRequirements,
    verdict,
    verdictTone,
  };
}

export interface InstantPreScanResult {
  matchedSkills: string[];
  missingSkills: string[];
  estimatedSkillsPercent: number;
}

export interface SkillCatalogEntry {
  label: string;
  jdAliases: string[];
  cvAliases: string[];
}

export const SKILL_SYNONYM_CATALOG: SkillCatalogEntry[] = [
  { label: 'TypeScript', jdAliases: ['typescript'], cvAliases: ['typescript'] },
  { label: 'JavaScript', jdAliases: ['javascript'], cvAliases: ['javascript'] },
  { label: 'React', jdAliases: ['react', 'react.js', 'reactjs'], cvAliases: ['react', 'react.js', 'reactjs'] },
  { label: 'Next.js', jdAliases: ['next.js', 'nextjs'], cvAliases: ['next.js', 'nextjs'] },
  { label: 'Node.js', jdAliases: ['node.js', 'nodejs'], cvAliases: ['node.js', 'nodejs'] },
  { label: 'GraphQL', jdAliases: ['graphql'], cvAliases: ['graphql', 'apollo'] },
  { label: 'REST APIs', jdAliases: ['rest apis', 'rest api', 'restful', 'rest'], cvAliases: ['rest', 'rest apis', 'rest api', 'restful'] },
  {
    label: 'Event-driven architectures',
    jdAliases: ['event-driven architectures', 'event-driven architecture', 'event driven architectures', 'event driven architecture', 'event-driven', 'event driven'],
    cvAliases: ['event-driven', 'event driven', 'kafka', 'rabbitmq', 'sqs', 'sns'],
  },
  {
    label: 'Micro Frontends',
    jdAliases: ['micro frontends', 'micro-frontends', 'microfrontend', 'microfrontends', 'mfe'],
    cvAliases: ['micro frontends', 'micro-frontends', 'microfrontend', 'microfrontends', 'mfe'],
  },
  {
    label: 'Microservices',
    jdAliases: ['microservices', 'micro-services', 'microsserviços'],
    cvAliases: ['microservices', 'micro-services', 'microsserviços'],
  },
  {
    label: 'Serverless',
    jdAliases: ['serverless'],
    cvAliases: ['serverless', 'aws lambda', 'lambda', 'cloud functions', 'azure functions'],
  },
  {
    label: 'MUI / Material UI',
    jdAliases: ['mui', 'material ui', 'material-ui'],
    cvAliases: ['mui', 'material ui', 'material-ui'],
  },
  {
    label: 'Ant Design',
    jdAliases: ['ant design', 'antd'],
    cvAliases: ['ant design', 'antd'],
  },
  {
    label: 'TanStack',
    jdAliases: ['tanstack', 'tanstack query', 'tanstack table', 'tanstack router'],
    cvAliases: ['tanstack', 'tanstack query', 'tanstack table', 'tanstack router', 'react query'],
  },
  { label: 'AWS', jdAliases: ['aws', 'amazon web services'], cvAliases: ['aws', 'amazon web services'] },
  { label: 'AWS Lambda', jdAliases: ['aws lambda', 'lambda'], cvAliases: ['aws lambda', 'lambda'] },
  { label: 'API Gateway', jdAliases: ['api gateway'], cvAliases: ['api gateway', 'apim'] },
  { label: 'Amazon S3', jdAliases: ['amazon s3', 'aws s3', 's3'], cvAliases: ['s3', 'amazon s3', 'aws s3'] },
  { label: 'DynamoDB', jdAliases: ['dynamodb'], cvAliases: ['dynamodb'] },
  { label: 'PostgreSQL', jdAliases: ['postgresql', 'postgres', 'rds/aurora', 'aurora'], cvAliases: ['postgresql', 'postgres'] },
  { label: 'MySQL', jdAliases: ['mysql'], cvAliases: ['mysql'] },
  { label: 'MongoDB', jdAliases: ['mongodb'], cvAliases: ['mongodb'] },
  { label: 'NoSQL', jdAliases: ['nosql'], cvAliases: ['nosql', 'mongodb', 'dynamodb', 'firebase', 'redis'] },
  { label: 'Redis', jdAliases: ['redis'], cvAliases: ['redis'] },
  { label: 'Docker', jdAliases: ['docker'], cvAliases: ['docker'] },
  { label: 'Kubernetes', jdAliases: ['kubernetes', 'k8s'], cvAliases: ['kubernetes', 'k8s'] },
  { label: 'CI/CD', jdAliases: ['ci/cd', 'ci cd', 'github actions', 'azure devops'], cvAliases: ['ci/cd', 'ci cd', 'github actions', 'azure devops'] },
  { label: 'GitHub Actions', jdAliases: ['github actions'], cvAliases: ['github actions'] },
  { label: 'Bitrise', jdAliases: ['bitrise'], cvAliases: ['bitrise'] },
  { label: 'Jest', jdAliases: ['jest'], cvAliases: ['jest'] },
  { label: 'React Testing Library', jdAliases: ['react testing library'], cvAliases: ['react testing library'] },
  { label: 'React Native Testing Library', jdAliases: ['react native testing library', 'rntl'], cvAliases: ['react native testing library', 'rntl', 'react testing library'] },
  { label: 'Maestro', jdAliases: ['maestro'], cvAliases: ['maestro'] },
  { label: 'Vitest', jdAliases: ['vitest'], cvAliases: ['vitest'] },
  { label: 'Playwright', jdAliases: ['playwright'], cvAliases: ['playwright'] },
  { label: 'Cypress', jdAliases: ['cypress'], cvAliases: ['cypress'] },
  { label: 'TDD', jdAliases: ['tdd', 'test-driven development'], cvAliases: ['tdd', 'test-driven development', 'unit testing', 'unit, integration'] },
  {
    label: 'AI-assisted development',
    jdAliases: ['ai-assisted', 'ai assisted', 'claude code', 'github copilot', 'amazon q', 'mcp', 'ia assistida', 'ia no desenvolvimento', 'assistentes de ia', 'ferramentas de ia', 'copilotos de código', 'copilotos de codigo'],
    cvAliases: ['ai-assisted', 'ai assisted', 'claude', 'cursor', 'github copilot', 'copilot', 'mcp', 'llm', 'ia'],
  },
  { label: 'Tailwind CSS', jdAliases: ['tailwind', 'tailwind css'], cvAliases: ['tailwind', 'tailwind css'] },
  { label: 'HTML / CSS', jdAliases: ['html5', 'css3', 'scss', 'sass', 'styled-components', 'css-in-js'], cvAliases: ['html', 'html5', 'css', 'css3', 'scss', 'sass', 'styled-components'] },
  { label: 'Redux / Zustand', jdAliases: ['redux', 'redux toolkit', 'zustand'], cvAliases: ['redux', 'redux toolkit', 'zustand'] },
  { label: 'Design Systems', jdAliases: ['design system', 'design systems', 'storybook', 'radix ui', 'shadcn'], cvAliases: ['design system', 'design systems', 'storybook', 'radix', 'shadcn'] },
  { label: 'Vite / Webpack', jdAliases: ['vite', 'webpack', 'turbopack', 'esbuild'], cvAliases: ['vite', 'webpack', 'turbopack', 'esbuild'] },
  { label: 'Vue.js', jdAliases: ['vue.js', 'vuejs', 'nuxt', 'nuxt.js'], cvAliases: ['vue', 'vue.js', 'vuejs', 'nuxt'] },
  { label: 'Angular', jdAliases: ['angular'], cvAliases: ['angular'] },
  { label: 'React Native', jdAliases: ['react native'], cvAliases: ['react native'] },
  { label: 'Android', jdAliases: ['android', 'google play', 'play store'], cvAliases: ['android', 'google play', 'play store'] },
  { label: 'iOS', jdAliases: ['ios', 'app store', 'xcode', 'swift'], cvAliases: ['ios', 'app store', 'xcode', 'swift'] },
  { label: 'Firebase', jdAliases: ['firebase', 'crashlytics', 'remote config'], cvAliases: ['firebase', 'firestore', 'crashlytics'] },
  {
    label: 'Sentry / New Relic',
    jdAliases: ['sentry', 'new relic', 'datadog', 'crashlytics', 'observabilidade', 'observability'],
    cvAliases: ['sentry', 'new relic', 'datadog', 'crashlytics', 'observability', 'monitoring', 'observabilidade'],
  },
  {
    label: 'Push Notifications (FCM / Salesforce Marketing Cloud)',
    jdAliases: ['push notification', 'notificações push', 'notificacoes push', 'firebase cloud messaging', 'fcm', 'salesforce marketing cloud', 'apns'],
    cvAliases: ['push notification', 'notificações push', 'fcm', 'firebase cloud messaging', 'apns', 'onesignal', 'salesforce marketing cloud'],
  },
  {
    label: 'Re.Pack / Module Federation',
    jdAliases: ['re.pack', 'module federation', 'mini apps'],
    cvAliases: ['re.pack', 'module federation', 'micro-frontends', 'micro frontends'],
  },
  { label: 'Accessibility (a11y)', jdAliases: ['wcag', 'a11y', 'web accessibility', 'acessibilidade'], cvAliases: ['wcag', 'a11y', 'accessibility', 'acessibilidade'] },
  { label: 'NestJS', jdAliases: ['nestjs'], cvAliases: ['nestjs'] },
  { label: 'Express', jdAliases: ['express.js', 'expressjs'], cvAliases: ['express', 'express.js', 'expressjs'] },
  { label: 'Python', jdAliases: ['python'], cvAliases: ['python'] },
  { label: 'Go', jdAliases: ['golang', 'go language', 'go backend', 'go microservices'], cvAliases: ['golang', 'go language'] },
  { label: 'Rust', jdAliases: ['rust'], cvAliases: ['rust'] },
  { label: 'Java', jdAliases: ['java', 'spring boot'], cvAliases: ['java', 'spring boot'] },
  { label: '.NET / C#', jdAliases: ['.net', 'c#', 'asp.net', 'dotnet'], cvAliases: ['.net', 'c#', 'asp.net', 'dotnet'] },
  { label: 'Kafka', jdAliases: ['kafka'], cvAliases: ['kafka'] },
  { label: 'RabbitMQ', jdAliases: ['rabbitmq'], cvAliases: ['rabbitmq'] },
  { label: 'Terraform', jdAliases: ['terraform'], cvAliases: ['terraform'] },
  { label: 'SQL', jdAliases: ['sql'], cvAliases: ['sql', 'postgresql', 'mysql'] },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeSkillText(input: string): string {
  return String(input || '')
    .replace(/[\u00AD\u2010\u2011\u2012\u2013\u2014\u2212]/g, '-')
    .replace(/([A-Za-zÀ-ÿ])\uFFFD([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/([A-Za-zÀ-ÿ])-\s+([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function textContainsSkill(haystack: string, skill: string): boolean {
  const normalizedHaystack = normalizeSkillText(haystack);
  const normalizedSkill = normalizeSkillText(skill);
  const escaped = escapeRegExp(normalizedSkill).replace(/-/g, '[-\\s]?');
  const leftBoundary = normalizedSkill.startsWith('.') ? '(^|[^a-z0-9+#])' : '(^|[^a-z0-9+#.])';
  const rx = new RegExp(`${leftBoundary}${escaped}(?=$|[^a-z0-9+#.]|\\.(?!\\w))`, 'i');
  return rx.test(normalizedHaystack);
}

function textMatchesAnyAlias(haystack: string, aliases: string[]): boolean {
  return aliases.some((alias) => textContainsSkill(haystack, alias));
}

/**
 * Extracts canonical technical skills detected in a job description (0ms deterministic).
 * Used both for 0ms pre-scan and as a recall checklist hint for /api/ai/match so
 * architectural patterns (Event-driven) and UI library groups (MUI / Ant Design / TanStack) are never omitted.
 */
export function extractJdCatalogSkills(jobDescription: string, maxCount = 20): string[] {
  const jd = normalizeSkillText(jobDescription);
  if (!jd) return [];
  const found: string[] = [];
  for (const entry of SKILL_SYNONYM_CATALOG) {
    if (textMatchesAnyAlias(jd, entry.jdAliases)) {
      found.push(entry.label);
      if (found.length >= maxCount) break;
    }
  }
  return found;
}

/**
 * 0ms deterministic pre-scan run locally before Gemini finishes the reasoning pass.
 * Gives immediate visual feedback of matched/missing tech stack with synonym & hyphen normalization.
 */
export function computeInstantLocalPreScan(
  resumeSkills: string[],
  resumeTextBlob: string,
  jobDescription: string
): InstantPreScanResult {
  const jd = normalizeSkillText(jobDescription || '');
  const cvBlob = normalizeSkillText(`${resumeSkills.join(' ')} ${resumeTextBlob || ''}`);

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const seenLabels = new Set<string>();

  for (const entry of SKILL_SYNONYM_CATALOG) {
    if (!textMatchesAnyAlias(jd, entry.jdAliases)) continue;
    const key = entry.label.toLowerCase();
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);

    if (textMatchesAnyAlias(cvBlob, entry.cvAliases)) {
      matchedSkills.push(entry.label);
    } else {
      missingSkills.push(entry.label);
    }
    if (matchedSkills.length + missingSkills.length >= 18) break;
  }

  // Common English/PT words that appear in CVs (e.g. "Less" CSS, "Go", "Flow", "Make", "Core")
  // MUST NEVER match arbitrary prose in job descriptions.
  const AMBIGUOUS_PROSE_WORDS = new Set([
    'less',
    'go',
    'flow',
    'make',
    'base',
    'grid',
    'box',
    'core',
    'edge',
    'act',
    'echo',
    'next',
    'rest',
    'express',
    'spark',
    'swift',
    'spring',
    'fiber',
    'bun',
    'dart',
    'solid',
    'native',
    'agile',
    'clean',
    'design',
    'test',
    'testing',
    'web',
    'cloud',
    'data',
    'code',
    'api',
    'apis',
  ]);

  // Also check any custom resume skills explicitly mentioned in the JD
  for (const rawSkill of resumeSkills) {
    if (matchedSkills.length + missingSkills.length >= 18) break;
    const trimmed = String(rawSkill || '').trim();
    if (trimmed.length < 3 || trimmed.length > 32) continue;
    const lower = trimmed.toLowerCase();
    if (AMBIGUOUS_PROSE_WORDS.has(lower)) continue;
    if (
      seenLabels.has(lower) ||
      SKILL_SYNONYM_CATALOG.some(
        (e) =>
          e.label.toLowerCase() === lower ||
          e.jdAliases.includes(lower) ||
          e.cvAliases.includes(lower)
      )
    ) {
      continue;
    }
    if (textContainsSkill(jd, trimmed)) {
      seenLabels.add(lower);
      matchedSkills.push(trimmed);
    }
  }

  const total = matchedSkills.length + missingSkills.length;
  const estimatedSkillsPercent =
    total > 0 ? Math.round((matchedSkills.length / total) * 100) : 0;

  return {
    matchedSkills,
    missingSkills,
    estimatedSkillsPercent,
  };
}

