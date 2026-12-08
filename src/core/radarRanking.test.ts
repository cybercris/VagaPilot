import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCandidateRadarProfile,
  compareByRelevance,
  computeMarketThermometer,
  detectPrimaryLanguage,
  detectRoleFamily,
  deriveAdjacentQueries,
  interleaveLanes,
  rankRadarJob,
  recordMarketObservations,
  type MarketObservation,
  type RadarLane,
} from './radarRanking';
import { mergeDailyRadarBatch, toClientRadarView } from './dailyRadarEngine';
import { harvestRadarLeads } from './dailyRadarHarvest';
import type { ExploredJobLead, ResumeProfile } from './types';

// Fictitious test profile (never shipped as app data).
const RESUME = {
  id: 'test-cv',
  label: 'Test CV',
  basics: { fullName: 'Test Person', headline: 'Senior Full-Stack Engineer (React, TypeScript, Node.js)' },
  summary: 'Full-stack engineer building React and Node.js products with TypeScript and PostgreSQL.',
  skills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'Docker', 'Jest'],
  experiences: [
    {
      company: 'Acme',
      role: 'Senior Full-Stack Engineer',
      bullets: ['Built React + TypeScript dashboards', 'Designed Node.js APIs on PostgreSQL'],
    },
  ],
} as unknown as ResumeProfile;

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-08T12:00:00Z');

function lead(partial: Partial<ExploredJobLead> & { title: string; url: string }): ExploredJobLead {
  return {
    id: partial.url,
    company: 'Co',
    location: 'Remote (LATAM)',
    salary: '',
    atsType: 'Greenhouse',
    language: 'en',
    summary: '',
    whyItFits: '',
    matchedSkills: [],
    matchEstimate: 50,
    trustScore: 90,
    trustVerdict: 'verified',
    publishedAt: new Date(NOW - 6 * 60 * 60 * 1000).toISOString(),
    ...partial,
  } as ExploredJobLead;
}

test('role family detection keeps AI as a role, not a product mention', () => {
  assert.equal(detectRoleFamily('AI Engineer'), 'ai');
  assert.equal(detectRoleFamily('Engenheiro de IA Sênior'), 'ai');
  assert.equal(detectRoleFamily('Senior LLM Engineer'), 'ai');
  assert.equal(detectRoleFamily('Senior Frontend Engineer at an AI-first startup'), 'frontend');
  assert.equal(detectRoleFamily('Full-Stack Engineer (Web & Mobile)'), 'fullstack');
  assert.equal(detectRoleFamily('Software Engineer', 'React frontend and Node.js APIs on Postgres'), 'fullstack');
  // Regressions found in a real harvest (2026-12-08): non-dev roles must not be promoted.
  assert.equal(detectRoleFamily('Senior Security Engineer AI and Cloud'), 'other');
  assert.equal(detectRoleFamily('Cloudforce One REACT Analyst'), 'other');
  assert.equal(detectRoleFamily('Community Engineer, AI & Developer Experience'), 'other');
  assert.equal(detectRoleFamily('Senior Data Analyst'), 'data');
});

test('primary language: title wins, otherwise only a clearly dominant JD language counts', () => {
  assert.equal(detectPrimaryLanguage('Senior PHP Developer')?.id, 'php');
  assert.equal(detectPrimaryLanguage('Backend Engineer', 'We use Laravel and PHP 8. PHP experience required.')?.id, 'php');
  assert.equal(detectPrimaryLanguage('Engineer', 'Java and Python and Go'), null); // no dominant one
  assert.equal(detectPrimaryLanguage('Engineer', 'javascript only'), null); // single mention is not enough
});

test('R1: off-stack primary language (PHP) is hidden for a TypeScript CV', () => {
  const profile = buildCandidateRadarProfile(RESUME);
  const r = rankRadarJob(profile, {
    title: 'Senior PHP Developer',
    description: 'Laravel, PHP, MySQL. Some React is a plus.',
    matchedSkills: ['React'],
    missingSkills: ['PHP', 'Laravel', 'MySQL'],
  });
  assert.equal(r.lane, 'off_stack');
  assert.equal(r.stackGate, 'fail');
  assert.ok(r.rankReasonsPt[0].includes('PHP'));
});

test('R1: a JD mentioning a single known skill never scores like a full match', () => {
  const profile = buildCandidateRadarProfile(RESUME);
  const thin = rankRadarJob(profile, {
    title: 'Senior Frontend Engineer',
    description: 'React',
    matchedSkills: ['React'],
    missingSkills: [],
  });
  const rich = rankRadarJob(profile, {
    title: 'Senior Frontend Engineer',
    description: 'React TypeScript Node.js PostgreSQL Docker Jest',
    matchedSkills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'Docker', 'Jest'],
    missingSkills: [],
  });
  assert.equal(thin.lane, 'cv_fit');
  assert.ok(thin.relevanceScore < rich.relevanceScore, `${thin.relevanceScore} < ${rich.relevanceScore}`);
  assert.ok(thin.skillCoverage < 0.7);
});

test('R1: senior CV never gets junior roles; R3: TS AI role lands in the adjacent lane', () => {
  const profile = buildCandidateRadarProfile(RESUME);
  assert.equal(profile.primaryFamily, 'fullstack');
  assert.ok(profile.languages.has('typescript'));
  const junior = rankRadarJob(profile, {
    title: 'Junior Frontend Developer',
    description: 'React TypeScript',
    matchedSkills: ['React', 'TypeScript'],
    missingSkills: [],
  });
  assert.equal(junior.lane, 'off_stack');

  const ai = rankRadarJob(profile, {
    title: 'Senior AI Engineer',
    description: 'Build LLM features with TypeScript and Node.js, RAG and embeddings.',
    matchedSkills: ['TypeScript', 'Node.js'],
    missingSkills: ['RAG'],
  });
  assert.equal(ai.lane, 'adjacent');
  assert.equal(ai.roleFamily, 'ai');
  assert.deepEqual(deriveAdjacentQueries(profile), ['AI Engineer TypeScript']);
});

test('relevance first, freshness only breaks ties; lanes interleave at the given share', () => {
  const items = [
    { id: 'old-strong', relevanceScore: 90, postedHoursAgo: 40 },
    { id: 'fresh-weak', relevanceScore: 60, postedHoursAgo: 1 },
    { id: 'fresh-strong', relevanceScore: 91, postedHoursAgo: 2 },
  ];
  const sorted = [...items].sort(compareByRelevance).map((i) => i.id);
  assert.deepEqual(sorted, ['fresh-strong', 'old-strong', 'fresh-weak']);

  const cv: Array<{ id: string; lane: RadarLane }> = Array.from({ length: 6 }, (_, i) => ({ id: `cv${i}`, lane: 'cv_fit' }));
  const adj: Array<{ id: string; lane: RadarLane }> = Array.from({ length: 6 }, (_, i) => ({ id: `ad${i}`, lane: 'adjacent' }));
  const mixed = interleaveLanes(cv, adj, 0.25).slice(0, 8);
  assert.equal(mixed.filter((m) => m.lane === 'adjacent').length, 2);
  assert.equal(interleaveLanes(cv, [], 0.5).length, 6);
});

test('R4: thermometer counts first sightings, needs 14 days for deltas, and grows the adjacent share', () => {
  const profile = buildCandidateRadarProfile(RESUME);
  const fresh = recordMarketObservations(undefined, [{ key: 'a', title: 'AI Engineer', skills: ['Python'] }], NOW);
  const again = recordMarketObservations(fresh, [{ key: 'a', title: 'AI Engineer' }], NOW + DAY);
  assert.equal(again.length, 1, 'same job is counted once');

  const early = computeMarketThermometer(fresh, profile, NOW);
  assert.equal(early.hasBaseline7, false);
  assert.equal(early.families[0].delta7Pct, null);
  assert.equal(early.adjacentShare, 0.25);

  const obs: MarketObservation[] = [];
  const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
  for (let i = 0; i < 4; i += 1) obs.push({ key: `p${i}`, family: 'ai', skills: ['LLM'], seenAt: at(10) });
  for (let i = 0; i < 8; i += 1) obs.push({ key: `n${i}`, family: 'ai', skills: ['LLM'], seenAt: at(2) });
  obs.push({ key: 'f1', family: 'frontend', skills: ['React'], seenAt: at(3) });
  obs.push({ key: 'f0', family: 'frontend', skills: ['React'], seenAt: at(9) });
  const thermo = computeMarketThermometer(obs, profile, NOW);
  const aiTrend = thermo.families.find((f) => f.family === 'ai');
  assert.equal(thermo.hasBaseline7, false, 'only 10 days of history');

  obs.push({ key: 'old', family: 'frontend', skills: [], seenAt: at(20) });
  const thermo2 = computeMarketThermometer(obs, profile, NOW);
  const ai2 = thermo2.families.find((f) => f.family === 'ai');
  assert.equal(thermo2.hasBaseline7, true);
  assert.equal(ai2?.delta7Pct, 100);
  assert.equal(thermo2.adjacentShare, 0.45);
  assert.equal(aiTrend?.last7, 8);
  assert.equal(thermo2.topSkills30[0].skill, 'LLM');
});

test('mergeDailyRadarBatch ranks, hides off-stack, appends on load-more and records the market', () => {
  const leads = [
    lead({ title: 'Senior Full-Stack Engineer', url: 'https://x.test/fs', summary: 'React TypeScript Node.js PostgreSQL Docker' }),
    lead({ title: 'Senior PHP Developer', url: 'https://x.test/php', summary: 'PHP Laravel MySQL' }),
    lead({ title: 'Senior AI Engineer', url: 'https://x.test/ai', summary: 'LLM RAG embeddings with TypeScript and Node.js' }),
  ];
  const first = mergeDailyRadarBatch({
    leads,
    resume: RESUME,
    query: 'Senior Full-Stack',
    source: 'manual',
    nowMs: NOW,
    feedCursor: { query: 'q', adjacentQueries: [], nextPage: 2, hasMore: true, updatedAt: new Date(NOW).toISOString() },
  });
  const urls = first.items.map((i) => i.url);
  assert.ok(!urls.includes('https://x.test/php'), 'PHP job hidden');
  assert.equal(first.stats.skippedOffStack, 1);
  assert.equal(first.items.find((i) => i.url === 'https://x.test/ai')?.lane, 'adjacent');
  assert.equal(first.items.find((i) => i.url === 'https://x.test/fs')?.lane, 'cv_fit');
  assert.equal(first.marketObservations?.length, 3, 'hidden jobs still count for the market');

  const more = mergeDailyRadarBatch({
    existingStore: first,
    leads: [lead({ title: 'Senior Frontend Engineer', url: 'https://x.test/fe', summary: 'React TypeScript' })],
    resume: RESUME,
    query: 'Senior Full-Stack',
    source: 'manual',
    nowMs: NOW + 60_000,
    mode: 'append',
  });
  const moreUrls = more.items.map((i) => i.url);
  assert.ok(moreUrls.includes('https://x.test/fs') && moreUrls.includes('https://x.test/fe'), 'append keeps pending items');
  assert.equal(more.lastRunAt, first.lastRunAt, 'load-more does not fake a new daily run');
  assert.equal(more.feedCursor?.nextPage, 2, 'cursor carried over when not provided');

  const view = toClientRadarView(more, NOW);
  assert.equal((view as { marketObservations?: unknown }).marketObservations, undefined);
  assert.equal(view.thermometer?.totalObservations, 4);
});

test('harvestRadarLeads adds the adjacent AI query with the domain filter relaxed', async () => {
  const calls: Array<{ query?: string; allowAdjacentAi?: boolean; page?: number }> = [];
  const result = await harvestRadarLeads({
    resume: RESUME,
    query: 'Senior Full-Stack',
    windowHours: 48,
    appliedUrls: [],
    page: 3,
    harvest: async (options) => {
      calls.push({ query: options.query, allowAdjacentAi: options.allowAdjacentAi, page: options.page });
      return {
        jobs: [],
        sources: [],
        searchNote: '',
        page: options.page || 1,
        pageSize: 25,
        totalMatched: 0,
        hasMore: options.query === 'AI Engineer TypeScript',
        candidateProfileSummary: '',
        stats: { scannedTotal: 7, blockedScams: 0, filteredUsOnly: 0, filteredIrrelevantDomain: 0, sourcesQueried: 1 },
      };
    },
  });
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.page === 3));
  assert.deepEqual(calls.filter((c) => c.allowAdjacentAi).map((c) => c.query), ['AI Engineer TypeScript']);
  assert.equal(result.hasMore, true);
  assert.equal(result.totalScanned, 7);
});

test('stack gate: a language only in the skills list counts less than one backed by experience', () => {
  const resume = { ...RESUME, skills: [...(RESUME.skills || []), 'Python'] } as ResumeProfile;
  const profile = buildCandidateRadarProfile(resume);
  assert.ok(profile.languages.has('python'));
  assert.ok(!profile.strongLanguages.has('python'));
  const base = { description: 'Django services', matchedSkills: ['Docker'], missingSkills: ['Django'] };
  const py = rankRadarJob(profile, { ...base, title: 'Senior Full-Stack Engineer (Python)' });
  const ts = rankRadarJob(profile, { ...base, title: 'Senior Full-Stack Engineer (TypeScript)' });
  assert.equal(py.stackGate, 'partial');
  assert.equal(ts.stackGate, 'pass');
  assert.ok(py.relevanceScore < ts.relevanceScore);
  assert.ok(py.rankReasonsPt.some((r) => r.includes('só aparece na sua lista de skills')));
});
