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
