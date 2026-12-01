import type { FitVerdict, MatchEvidence, MatchScoreBreakdown } from './types';

/**
 * Deterministic match score calculator.
 * LLMs only supply structured evidence; TypeScript computes all percentages and verdicts.
 *
 * Weights:
 * - Skills: 35%
 * - Requirements: 45% (critical = 2x weight, preferred = 1x weight; met = 1.0, partial = 0.5, missing = 0.0)
 * - Responsibilities: 20%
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
  for (const req of requirements) {
    const weight = req.criticality === 'critical' ? 2 : 1;
    reqWeightedMax += weight;
    if (req.status === 'met') {
      reqWeightedEarned += weight;
    } else if (req.status === 'partial') {
      reqWeightedEarned += weight * 0.5;
    }
  }
  const requirementsScore =
    reqWeightedMax > 0
      ? Math.round((reqWeightedEarned / reqWeightedMax) * 100)
      : 0;

  let respEarned = 0;
  for (const r of responsibilities) {
    if (r.status === 'aligned') {
      respEarned += 1;
    } else if (r.status === 'partial') {
      respEarned += 0.5;
    } else if (r.status === 'missing') {
      respEarned += 0;
    } else if (r.aligned) {
      respEarned += 1;
    }
  }
  const responsibilitiesScore =
    responsibilities.length > 0
      ? Math.round((respEarned / responsibilities.length) * 100)
      : 0;

  const missingCriticalRequirements = requirements
    .filter((req) => req.criticality === 'critical' && req.status === 'missing')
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

const TECH_KEYWORD_CATALOG = [
  'TypeScript',
  'JavaScript',
  'React',
  'Next.js',
  'Node.js',
  'GraphQL',
  'REST',
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'DynamoDB',
  'Redis',
  'AWS',
  'Lambda',
  'Docker',
  'Kubernetes',
  'CI/CD',
  'GitHub Actions',
  'Jest',
  'Playwright',
  'Cypress',
  'Tailwind',
  'NestJS',
  'Express',
  'Python',
  'Go',
  'Rust',
  'Java',
  'Kafka',
  'RabbitMQ',
  'Micro Frontends',
  'Microservices',
  'Terraform',
  'TDD',
  'SQL',
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textContainsSkill(haystack: string, skill: string): boolean {
  const escaped = escapeRegExp(skill.toLowerCase());
  const rx = new RegExp(`(^|[^a-z0-9+#.])${escaped}([^a-z0-9+#.]|$)`, 'i');
  return rx.test(haystack);
}

/**
 * 0ms deterministic pre-scan run locally before Gemini 4 Hydrogen finishes the deep audit.
 * Gives immediate visual feedback of matched/missing tech stack without waiting on the LLM.
 */
export function computeInstantLocalPreScan(
  resumeSkills: string[],
  resumeTextBlob: string,
  jobDescription: string
): InstantPreScanResult {
  const jd = (jobDescription || '').toLowerCase();
  const cvBlob = `${resumeSkills.join(' ')} ${resumeTextBlob || ''}`.toLowerCase();

  const candidatePool = Array.from(
    new Set([...TECH_KEYWORD_CATALOG, ...resumeSkills.filter((s) => s.length >= 2 && s.length <= 28)])
  );

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const skill of candidatePool) {
    if (!textContainsSkill(jd, skill)) continue;
    if (textContainsSkill(cvBlob, skill)) {
      matchedSkills.push(skill);
    } else {
      missingSkills.push(skill);
    }
    if (matchedSkills.length + missingSkills.length >= 12) break;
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

