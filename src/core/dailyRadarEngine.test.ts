import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyDailyRadarAction,
  canonicalJobKey,
  computePostedHoursAgo,
  createEmptyDailyRadarStore,
  formatFreshnessLabels,
  isWithinFreshnessWindow,
  loadDailyRadarStore,
  mergeDailyRadarBatch,
  saveDailyRadarStore,
} from './dailyRadarEngine';
import type { ExploredJobLead, ResumeProfile } from './types';

const SAMPLE_CV: ResumeProfile = {
  id: 'cv-radar-1',
  label: 'Cristiano Soares CV',
  language: 'en',
  template: 'technical',
  updatedAt: '2026-12-08T00:00:00.000Z',
  basics: {
    fullName: 'Cristiano Soares',
    headline: 'Senior Frontend & Full-Stack Engineer',
    email: 'candidate.demo@gmail.com',
    phone: '+55 81 99999-0000',
    location: 'Recife, Brazil',
    linkedin: 'https://linkedin.com/in/cristianosoares',
    github: 'https://github.com/cybercris',
    portfolio: '',
  },
  summary: 'Senior Engineer with 10+ years in React, TypeScript, Next.js, Node.js, and GraphQL.',
  skills: ['React', 'TypeScript', 'Next.js', 'Node.js', 'GraphQL', 'Tailwind CSS'],
  experiences: [
    {
      id: 'exp-1',
      company: 'NTT Data',
      role: 'Senior Front-End Developer',
      location: 'Remote',
      startDate: '2022-01',
      endDate: 'Present',
      current: true,
      bullets: ['Built high-scale React + TypeScript micro-frontends.'],
    },
  ],
  education: [
    {
      id: 'edu-1',
      institution: 'UNINASSAU',
      degree: 'Associate Degree',
      field: 'Systems Analysis and Development',
      startDate: '2023-01',
      endDate: '2026-06',
    },
  ],
  languages: [
    { id: 'lang-1', name: 'Portuguese', proficiency: 'Native' },
    { id: 'lang-2', name: 'English', proficiency: 'Advanced' },
  ],
};

test('freshness helpers accurately identify jobs posted within 48h window', () => {
  const nowMs = Date.parse('2026-12-08T10:00:00.000Z');
  const sixHoursAgo = '2026-12-08T04:00:00.000Z';
  const fiveDaysAgo = '2026-12-03T10:00:00.000Z';

  assert.equal(computePostedHoursAgo({ publishedAt: sixHoursAgo }, nowMs), 6);
  assert.equal(isWithinFreshnessWindow({ publishedAt: sixHoursAgo }, 48, nowMs), true);
  assert.equal(isWithinFreshnessWindow({ publishedAt: fiveDaysAgo }, 48, nowMs), false);
  assert.equal(formatFreshnessLabels(6).pt, 'Há 6h');
  assert.equal(formatFreshnessLabels(26).pt, 'Ontem (~24h)');
  assert.equal(formatFreshnessLabels(null).pt, 'Recente');
});

test('mergeDailyRadarBatch filters high-risk scams, suppresses dismissed & applied jobs forever, and prevents skill fabrication', () => {
  const nowMs = Date.parse('2026-12-08T10:00:00.000Z');
  const leads: ExploredJobLead[] = [
    {
      id: 'fresh-gh',
      title: 'Senior Frontend Engineer',
      company: 'VTEX',
      location: 'Remote - Brazil',
      salary: 'R$ 22.000',
      atsType: 'Greenhouse',
      language: 'en',
      url: 'https://job-boards.greenhouse.io/vtex/jobs/999111',
      summary: 'React, TypeScript, Next.js, Kubernetes, Rust.',
      whyItFits: 'Strong React fit',
      matchedSkills: ['React', 'TypeScript'],
      matchEstimate: 92,
      trustScore: 95,
      trustVerdict: 'verified',
      eligibility: 'latam_brazil_friendly',
      publishedAt: '2026-12-08T02:00:00.000Z',
    },
    {
      id: 'fresh-email',
      title: 'Engenheiro Full-Stack Sênior',
      company: 'TechBR',
      location: 'Remoto Brasil',
      salary: 'R$ 19.000',
      atsType: 'LinkedIn',
      language: 'pt-BR',
      url: 'https://www.linkedin.com/posts/techbr-99',
      recruiterEmail: 'talentos@techbr.com.br',
      summary: 'React, TypeScript, Node.js.',
      whyItFits: 'Stack direta',
      matchedSkills: ['React', 'Node.js'],
      matchEstimate: 94,
      trustScore: 90,
      trustVerdict: 'verified',
      eligibility: 'brazil_only',
      publishedAt: '2026-12-07T22:00:00.000Z',
    },
    {
      id: 'scam-job',
      title: 'Crypto Telegram Role',
      company: 'FakeCorp',
      location: 'Remote',
      salary: '$500k',
      atsType: 'Other',
      language: 'en',
      url: 'https://bit.ly/scam-99',
      summary: 'Pay upfront equipment fee.',
      whyItFits: 'none',
      matchedSkills: [],
      matchEstimate: 80,
      trustScore: 15,
      trustVerdict: 'high_risk',
      publishedAt: '2026-12-08T05:00:00.000Z',
    },
    {
      id: 'already-applied',
      title: 'Staff React Engineer',
      company: 'AppliedCo',
      location: 'Remote LATAM',
      salary: '$120k',
      atsType: 'Ashby',
      language: 'en',
      url: 'https://jobs.ashbyhq.com/appliedco/abc-123',
      summary: 'React, TypeScript.',
      whyItFits: 'Great fit',
      matchedSkills: ['React'],
      matchEstimate: 90,
      trustScore: 92,
      trustVerdict: 'verified',
      publishedAt: '2026-12-08T01:00:00.000Z',
    },
  ];

  const batch1 = mergeDailyRadarBatch({
    existingStore: createEmptyDailyRadarStore(48),
    leads,
    resume: SAMPLE_CV,
    query: 'Senior Frontend Engineer',
    windowHours: 48,
    source: 'automation',
    appliedUrls: ['https://jobs.ashbyhq.com/appliedco/abc-123/'],
    nowMs,
  });

  assert.equal(batch1.version, '4.5.3');
  assert.equal(batch1.items.length, 2, 'Should exclude high_risk scam and already-applied URL');
  assert.equal(batch1.stats.pendingCount, 2);
  assert.equal(batch1.stats.skippedAlreadyApplied, 1);

  const vtex = batch1.items.find((i) => i.company === 'VTEX');
  assert.ok(vtex);
  assert.equal(vtex.routeType, 'assisted_sidepanel');
  assert.ok(!vtex.preComputedPitch.includes('Rust'), 'Must NEVER fabricate missing skills into pitch');
  assert.ok(!vtex.preComputedPitch.includes('Kubernetes'), 'Must NEVER fabricate missing skills into pitch');

  // Dismiss VTEX and Like TechBR
  const afterDismiss = applyDailyRadarAction(batch1, { jobId: vtex.id, action: 'dismiss', nowMs });
  assert.equal(afterDismiss.stats.dismissedCount, 1);
  assert.ok(afterDismiss.dismissedKeys.includes(canonicalJobKey(vtex)));

  const techbr = afterDismiss.items.find((i) => i.company === 'TechBR')!;
  const afterLike = applyDailyRadarAction(afterDismiss, { jobId: techbr.id, action: 'like', nowMs });
  assert.equal(afterLike.stats.likedCount, 1);
  assert.equal(afterLike.stats.pendingCount, 0);

  // Next morning crawl with the exact same leads MUST NOT resurface dismissed VTEX as pending
  const nextMorning = mergeDailyRadarBatch({
    existingStore: afterLike,
    leads,
    resume: SAMPLE_CV,
    query: 'Senior Frontend Engineer',
    windowHours: 48,
    source: 'automation',
    nowMs: nowMs + 24 * 60 * 60 * 1000,
  });
  assert.equal(nextMorning.stats.skippedDismissed, 1);
  assert.equal(nextMorning.stats.pendingCount, 0);

  // Undo restores dismissed item cleanly back to pending
  const afterUndo = applyDailyRadarAction(afterDismiss, { jobId: vtex.id, action: 'undo', nowMs });
  assert.equal(afterUndo.stats.dismissedCount, 0);
  assert.equal(afterUndo.stats.pendingCount, 2);
});

test('saveDailyRadarStore and loadDailyRadarStore round-trip cleanly on disk', () => {
  const tmpFile = path.join(os.tmpdir(), `vp-daily-radar-test-${Date.now()}.json`);
  try {
    const store = createEmptyDailyRadarStore(48);
    store.query = 'React Senior';
    saveDailyRadarStore(store, tmpFile);
    const loaded = loadDailyRadarStore(tmpFile);
    assert.equal(loaded.query, 'React Senior');
    assert.equal(loaded.windowHours, 48);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
