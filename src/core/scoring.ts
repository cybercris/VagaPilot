import type {
  EvidenceRating,
  FitVerdict,
  MatchEvidence,
  MatchScoreBreakdown,
  RequirementCriticality,
  RequirementEvidence,
  ResponsibilityEvidence,
  ResumeProfile,
  SkillEvidence,
} from './types';

function ratingToFactor(rating: EvidenceRating | undefined): number | null {
  if (rating === 'excellent') return 1.0;
  if (rating === 'good') return 0.8;
  if (rating === 'fair') return 0.5;
  if (rating === 'missing') return 0.0;
  return null;
}

function criticalityWeight(criticality: RequirementCriticality | undefined): number {
  if (criticality === 'critical') return 2.0;
  if (criticality === 'important') return 1.5;
  return 1.0;
}

/**
 * Deterministic match score calculator (OwlApply-calibrated v4.2.0).
 * LLMs only supply structured evidence; TypeScript computes all percentages and verdicts.
 *
 * Weights:
 * - Skills: 35% (graded: strong = 1.0, partial = 0.5, missing = 0.0; legacy binary matched = 1.0)
 * - Requirements: 45% (3-tier criticality: critical = 2.0x, important = 1.5x, preferred = 1.0x;
 *   4-tier ratings: excellent = 1.0, good = 0.8, fair = 0.5, missing = 0.0)
 * - Responsibilities: 20% (same 3-tier criticality & 4-tier rating weights)
 */
export function computeMatchScore(evidence: MatchEvidence): MatchScoreBreakdown {
  const skills = Array.isArray(evidence.skills) ? evidence.skills : [];
  const requirements = Array.isArray(evidence.requirements) ? evidence.requirements : [];
  const responsibilities = Array.isArray(evidence.responsibilities)
    ? evidence.responsibilities
    : [];

  let skillEarned = 0;
  let strongSkillsCount = 0;
  let partialSkillsCount = 0;
  for (const sk of skills) {
    if (sk.level === 'strong') {
      skillEarned += 1.0;
      strongSkillsCount += 1;
    } else if (sk.level === 'partial') {
      skillEarned += 0.5;
      partialSkillsCount += 1;
    } else if (sk.level === 'missing') {
      skillEarned += 0;
    } else if (sk.matched) {
      skillEarned += 1.0;
      strongSkillsCount += 1;
    }
  }
  const totalSkillsCount = skills.length;
  const matchedSkillsCount =
    partialSkillsCount > 0
      ? Math.round(strongSkillsCount + partialSkillsCount * 0.5)
      : strongSkillsCount;
  const skillsScore =
    totalSkillsCount > 0 ? Math.round((skillEarned / totalSkillsCount) * 100) : 0;

  let reqWeightedEarned = 0;
  let reqWeightedMax = 0;
  let matchedRequirementsCount = 0;
  let strongRequirementsCount = 0;
  for (const req of requirements) {
    const weight = criticalityWeight(req.criticality);
    reqWeightedMax += weight;
    const ratingFactor = ratingToFactor(req.rating);
    if (ratingFactor !== null) {
      reqWeightedEarned += weight * ratingFactor;
      if (req.rating !== 'missing') matchedRequirementsCount += 1;
      if (req.rating === 'excellent' || req.rating === 'good') strongRequirementsCount += 1;
    } else if (req.status === 'met') {
      reqWeightedEarned += weight;
      matchedRequirementsCount += 1;
      strongRequirementsCount += 1;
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
  let strongResponsibilitiesCount = 0;
  for (const r of responsibilities) {
    const weight = criticalityWeight(r.criticality);
    respWeightedMax += weight;
    const ratingFactor = ratingToFactor(r.rating);
    if (ratingFactor !== null) {
      respWeightedEarned += weight * ratingFactor;
      if (r.rating !== 'missing') matchedResponsibilitiesCount += 1;
      if (r.rating === 'excellent' || r.rating === 'good') strongResponsibilitiesCount += 1;
    } else if (r.status === 'aligned') {
      respWeightedEarned += weight;
      matchedResponsibilitiesCount += 1;
      strongResponsibilitiesCount += 1;
    } else if (r.status === 'partial') {
      respWeightedEarned += weight * 0.5;
      matchedResponsibilitiesCount += 1;
    } else if (r.status === 'missing') {
      respWeightedEarned += 0;
    } else if (r.aligned) {
      respWeightedEarned += weight;
      matchedResponsibilitiesCount += 1;
      strongResponsibilitiesCount += 1;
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
    strongSkillsCount,
    partialSkillsCount,
    totalSkillsCount,
    matchedRequirementsCount,
    strongRequirementsCount,
    totalRequirementsCount: requirements.length,
    matchedResponsibilitiesCount,
    strongResponsibilitiesCount,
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
  { label: 'Azure', jdAliases: ['azure', 'microsoft azure', 'azure blob storage', 'key vault', 'entra id', 'azure ad'], cvAliases: ['azure', 'microsoft azure', 'azure devops', 'azure functions'] },
  { label: 'GCP', jdAliases: ['gcp', 'google cloud', 'google cloud platform'], cvAliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { label: 'AWS Lambda', jdAliases: ['aws lambda', 'lambda'], cvAliases: ['aws lambda', 'lambda'] },
  { label: 'API Gateway', jdAliases: ['api gateway'], cvAliases: ['api gateway', 'apim'] },
  { label: 'Amazon S3', jdAliases: ['amazon s3', 'aws s3', 's3'], cvAliases: ['s3', 'amazon s3', 'aws s3'] },
  { label: 'DynamoDB', jdAliases: ['dynamodb'], cvAliases: ['dynamodb'] },
  { label: 'PostgreSQL', jdAliases: ['postgresql', 'postgres', 'rds/aurora', 'aurora'], cvAliases: ['postgresql', 'postgres'] },
  { label: 'SQL Server', jdAliases: ['sql server', 'microsoft sql server', 'mssql', 't-sql'], cvAliases: ['sql server', 'microsoft sql server', 'mssql', 't-sql'] },
  { label: 'MySQL', jdAliases: ['mysql'], cvAliases: ['mysql'] },
  { label: 'MongoDB', jdAliases: ['mongodb'], cvAliases: ['mongodb'] },
  { label: 'NoSQL', jdAliases: ['nosql'], cvAliases: ['nosql', 'mongodb', 'dynamodb', 'firebase', 'redis'] },
  { label: 'Redis', jdAliases: ['redis'], cvAliases: ['redis'] },
  { label: 'Entity Framework Core', jdAliases: ['entity framework core', 'entity framework', 'ef core'], cvAliases: ['entity framework core', 'entity framework', 'ef core'] },
  { label: 'ASP.NET Core', jdAliases: ['asp.net core', 'asp.net', 'aspnet'], cvAliases: ['asp.net core', 'asp.net', 'aspnet'] },
  { label: 'Prisma / TypeORM', jdAliases: ['prisma', 'typeorm', 'sequelize', 'drizzle'], cvAliases: ['prisma', 'typeorm', 'sequelize', 'drizzle'] },
  { label: 'Background Jobs / Queues', jdAliases: ['background jobs', 'background workers', 'job schedulers', 'quartz', 'cron', 'bullmq', 'celery'], cvAliases: ['background jobs', 'background workers', 'cron', 'bullmq', 'queues', 'sqs', 'rabbitmq', 'kafka'] },
  { label: 'SFTP / Vendor Integrations', jdAliases: ['sftp', 'payment processors', 'vendor integrations'], cvAliases: ['sftp', 'payment', 'payments', 'webhooks', 'stripe', 'integrations'] },
  { label: 'Linux / Ubuntu', jdAliases: ['linux', 'ubuntu', 'bash', 'shell scripting'], cvAliases: ['linux', 'ubuntu', 'bash', 'shell'] },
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
  { label: '.NET / C#', jdAliases: ['.net', 'c#', 'dotnet'], cvAliases: ['.net', 'c#', 'dotnet'] },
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

/**
 * Deterministic <10ms local fallback match analyzer used when Gemini hits temporary
 * Free-Tier 429/503 quota bursts so the user NEVER hits a dead-end error screen.
 * Distinguishes production experience (`experiences[].bullets`) vs skills-list-only (`skills[]`)
 * vs absent, and preserves verbatim JD bullets under Requirements & Responsibilities.
 */
export function buildDeterministicFallbackMatch(
  resume: ResumeProfile,
  job: { title?: string; company?: string; description: string },
  uiLocale: 'pt-BR' | 'en' = 'pt-BR'
): MatchEvidence {
  const isPt = uiLocale === 'pt-BR';
  const jdRaw = String(job.description || '');
  const jdNorm = normalizeSkillText(jdRaw);
  const expText = normalizeSkillText(
    [
      resume.basics?.headline || '',
      resume.summary || '',
      ...(resume.experiences || []).flatMap((e) => [e.company, e.role, ...(e.bullets || [])]),
    ].join(' ')
  );
  const skillsTagText = normalizeSkillText((resume.skills || []).join(' '));
  const fullCvText = `${expText} ${skillsTagText}`;

  const skills: SkillEvidence[] = [];
  const seenSkills = new Set<string>();
  for (const entry of SKILL_SYNONYM_CATALOG) {
    if (!textMatchesAnyAlias(jdNorm, entry.jdAliases)) continue;
    const key = entry.label.toLowerCase();
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);

    const inProdExp = textMatchesAnyAlias(expText, entry.cvAliases);
    const inSkillTags = textMatchesAnyAlias(skillsTagText, entry.cvAliases);
    if (inProdExp) {
      skills.push({
        name: entry.label,
        matched: true,
        level: 'strong',
        evidence: isPt ? 'Evidenciado na experiência profissional.' : 'Evidenced in work experience.',
      });
    } else if (inSkillTags) {
      skills.push({
        name: entry.label,
        matched: true,
        level: 'partial',
        evidence: isPt
          ? 'Listado nas skills (sem detalhe em projetos).'
          : 'Listed in skills section only.',
      });
    } else {
      skills.push({
        name: entry.label,
        matched: false,
        level: 'missing',
        evidence: null,
      });
    }
    if (skills.length >= 18) break;
  }

  // Extract verbatim bullet lines from JD and partition into Requirements vs Responsibilities
  const lines = jdRaw.replace(/\r/g, '').split('\n');
  let section: 'resp' | 'req' | 'pref' | 'other' = 'other';
  const requirements: RequirementEvidence[] = [];
  const responsibilities: ResponsibilityEvidence[] = [];

  const evaluateBullet = (text: string): { rating: EvidenceRating; reason: string } => {
    const bulletNorm = normalizeSkillText(text);
    const matchedInExp: string[] = [];
    const matchedInTags: string[] = [];
    const missingInBullet: string[] = [];

    for (const entry of SKILL_SYNONYM_CATALOG) {
      if (!textMatchesAnyAlias(bulletNorm, entry.jdAliases)) continue;
      if (textMatchesAnyAlias(expText, entry.cvAliases)) matchedInExp.push(entry.label);
      else if (textMatchesAnyAlias(skillsTagText, entry.cvAliases)) matchedInTags.push(entry.label);
      else missingInBullet.push(entry.label);
    }

    if (matchedInExp.length > 0 && missingInBullet.length === 0) {
      return {
        rating: 'excellent',
        reason: isPt
          ? `Forte experiência prática: ${matchedInExp.slice(0, 3).join(', ')}.`
          : `Strong production evidence: ${matchedInExp.slice(0, 3).join(', ')}.`,
      };
    }
    if (matchedInExp.length > 0 && missingInBullet.length > 0) {
      return {
        rating: 'fair',
        reason: isPt
          ? `Atende ${matchedInExp.slice(0, 2).join(', ')}; falta ${missingInBullet.slice(0, 2).join(', ')}.`
          : `Has ${matchedInExp.slice(0, 2).join(', ')}; missing ${missingInBullet.slice(0, 2).join(', ')}.`,
      };
    }
    if (matchedInTags.length > 0) {
      return {
        rating: 'fair',
        reason: isPt
          ? `Mencionado nas skills (${matchedInTags.slice(0, 2).join(', ')}).`
          : `Listed in skills (${matchedInTags.slice(0, 2).join(', ')}).`,
      };
    }
    if (missingInBullet.length > 0) {
      return {
        rating: 'missing',
        reason: isPt
          ? `Não mencionado no CV (${missingInBullet.slice(0, 2).join(', ')}).`
          : `Not mentioned on CV (${missingInBullet.slice(0, 2).join(', ')}).`,
      };
    }
    // General behavioral / collaboration / engineering bullet
    const hasSeniorSignals = /\b(senior|lead|architect|mentor|team|code review|ci\/cd|testing|agile|product|stakeholder)\b/i.test(
      fullCvText
    );
    return hasSeniorSignals
      ? {
          rating: 'good',
          reason: isPt
            ? 'Alinhado ao histórico sênior no currículo.'
            : 'Aligned with senior engineering background.',
        }
      : {
          rating: 'fair',
          reason: isPt
            ? 'Evidência indireta no currículo.'
            : 'Indirect evidence in resume.',
        };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.length <= 95) {
      if (/^(?:#+\s*)?(responsibilities|what you(?:'ll| will) do|your impact|duties|responsabilidades|atividades)/i.test(trimmed)) {
        section = 'resp';
        continue;
      }
      if (/^(?:#+\s*)?(preferred|nice to have|bonus|diferenciais|desej[áa]vel|plus)/i.test(trimmed)) {
        section = 'pref';
        continue;
      }
      if (/^(?:#+\s*)?(requirements|qualifications|what we(?:'re| are) looking for|who you are|must have|requisitos|qualifica[çc][õo]es)/i.test(trimmed)) {
        section = 'req';
        continue;
      }
    }

    const isBullet = /^[-*•▪◦]\s+/.test(trimmed);
    const cleanText = trimmed.replace(/^[-*•▪◦]\s+/, '').trim();
    if (!isBullet || cleanText.length < 18 || cleanText.length > 260) continue;

    const evalRes = evaluateBullet(cleanText);
    const status =
      evalRes.rating === 'excellent' || evalRes.rating === 'good'
        ? 'met'
        : evalRes.rating === 'fair'
          ? 'partial'
          : 'missing';

    if (section === 'resp' && responsibilities.length < 24) {
      responsibilities.push({
        text: cleanText,
        criticality: responsibilities.length < 5 ? 'critical' : 'important',
        rating: evalRes.rating,
        aligned: evalRes.rating === 'excellent' || evalRes.rating === 'good',
        status:
          evalRes.rating === 'excellent' || evalRes.rating === 'good'
            ? 'aligned'
            : evalRes.rating === 'fair'
              ? 'partial'
              : 'missing',
        reason: evalRes.reason,
      });
    } else if ((section === 'req' || section === 'pref') && requirements.length < 22) {
      requirements.push({
        text: cleanText,
        criticality:
          section === 'pref'
            ? 'preferred'
            : requirements.length < 6
              ? 'critical'
              : 'important',
        rating: evalRes.rating,
        status,
        reason: evalRes.reason,
      });
    }
  }

  const missingNames = skills.filter((s) => s.level === 'missing').map((s) => s.name);
  const summaryAdvice = isPt
    ? missingNames.length > 0
      ? `Análise determinística local (0 tok IA): principais lacunas reais detectadas na vaga: ${missingNames.slice(0, 4).join(', ')}. Clique em Re-auditar com IA quando a cota Gemini normalizar.`
      : 'Análise determinística local (0 tok IA): boa aderência técnica detectada na stack principal. Clique em Re-auditar com IA para análise aprofundada.'
    : missingNames.length > 0
      ? `Local deterministic analysis (0 AI tokens): key missing skills detected: ${missingNames.slice(0, 4).join(', ')}.`
      : 'Local deterministic analysis (0 AI tokens): strong stack alignment detected.';

  return {
    skills,
    requirements,
    responsibilities,
    summaryAdvice,
  };
}

