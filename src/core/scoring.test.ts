import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMatchScore, computeInstantLocalPreScan } from './scoring';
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


