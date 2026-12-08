/**
 * Daily Radar relevance ranking + market thermometer (backlog Phase 2: R1, R3, R4).
 *
 * Pure, deterministic, 0 LLM tokens, browser-safe (no node:fs).
 *
 * R1 — relevance = role-family fit + primary-stack gate + skill coverage (with a minimum
 *      sample size) + seniority fit. Freshness is only a tie-breaker.
 * R3 — every job lands in one lane: `cv_fit`, `adjacent` (growing families such as AI/LLM
 *      that the CV partially covers) or `off_stack` (hidden, counted). CV fit is never
 *      inflated to make a job qualify.
 * R4 — rolling observations of harvested jobs → 7/30-day counts per family and top skills.
 */
import type { ResumeProfile } from './types';

export type RoleFamily =
  | 'frontend'
  | 'fullstack'
  | 'backend'
  | 'mobile'
  | 'ai'
  | 'data'
  | 'devops'
  | 'qa'
  | 'other';

export type RadarLane = 'cv_fit' | 'adjacent' | 'off_stack';
export type Seniority = 'junior' | 'mid' | 'senior' | 'staff';
export type StackGate = 'pass' | 'partial' | 'neutral' | 'fail';

export const ROLE_FAMILY_LABELS: Record<RoleFamily, { pt: string; en: string }> = {
  frontend: { pt: 'Frontend', en: 'Frontend' },
  fullstack: { pt: 'Full-Stack', en: 'Full-Stack' },
  backend: { pt: 'Backend', en: 'Backend' },
  mobile: { pt: 'Mobile', en: 'Mobile' },
  ai: { pt: 'IA / LLM', en: 'AI / LLM' },
  data: { pt: 'Dados', en: 'Data' },
  devops: { pt: 'DevOps / Cloud', en: 'DevOps / Cloud' },
  qa: { pt: 'QA', en: 'QA' },
  other: { pt: 'Outras', en: 'Other' },
};

// Ordered: the first matching rule wins (AI before data so "AI Engineer" is not "data").
const TITLE_FAMILY_RULES: Array<{ family: RoleFamily; rx: RegExp }> = [
  {
    family: 'data',
    rx: /\b(data engineer|data scientist|data analyst|analytics engineer|bi engineer|business intelligence|engenheir[oa] de dados|cientista de dados|analista de dados)\b/i,
  },
  {
    // Non-development roles first, so words like "AI" or "React" in them (e.g. "Security
    // Engineer AI and Cloud", "Cloudforce One REACT Analyst") never promote them.
    family: 'other',
    rx: /\b(security engineer|security analyst|appsec|secops|soc|threat|analyst|analista|community engineer|developer advocate|devrel|solutions? (?:architect|engineer)|sales engineer|pre-?sales|support engineer|customer engineer|forward deployed|technical writer|recruiter|product manager|project manager|designer|scrum master)\b/i,
  },
  {
    // AI must be the role itself ("AI Engineer", "Engenheiro de IA", "LLM"), not a product
    // mention like "Frontend Engineer at an AI startup".
    family: 'ai',
    rx: /\b(llm|genai|gen ai|generative ai|ia generativa|applied ai|machine learning engineer|ml engineer|prompt engineer|ai agents?|agentes? de ia)\b|\b(ai|a\.i\.|ia)\s+(engineer|developer|software engineer|full.?stack|specialist|architect|product engineer|engenheir[oa]|desenvolvedor[a]?)\b|\b(engenheir[oa]|desenvolvedor[a]?|developer|engineer)\s+(de\s+)?(ia|ai)\b|\bengineer,\s*(ai|llm)\b/i,
  },
  {
    family: 'devops',
    rx: /\b(devops|devsecops|sre|site reliability|platform engineer|cloud engineer|infrastructure engineer|infraestrutura)\b/i,
  },
  { family: 'qa', rx: /\b(qa|quality assurance|sdet|test automation|analista de testes)\b/i },
  { family: 'fullstack', rx: /\b(full.?stack|fullstack)\b/i },
  {
    family: 'mobile',
    rx: /\b(mobile|ios|android|react native|flutter|swift developer|kotlin developer)\b/i,
  },
  {
    family: 'frontend',
    rx: /\b(front.?end|frontend|ui engineer|ui developer|web developer|web engineer|react|next\.?js|vue|angular|design system)\b/i,
  },
  {
    family: 'backend',
    rx: /\b(back.?end|backend|api engineer|server.?side|distributed systems|microservices|node\.?js|java developer|php developer|\.net developer|python developer|golang)\b/i,
  },
];

const AI_JD_TERMS =
  /\b(llms?|large language models?|genai|generative ai|ia generativa|rag|retrieval.augmented|embeddings?|vector (?:db|database|store)|openai|anthropic|claude|gemini|langchain|llamaindex|prompt engineering|ai agents?|agentic|fine.?tuning)\b/gi;

export function detectRoleFamily(title: string, description = ''): RoleFamily {
  const t = String(title || '');
  for (const rule of TITLE_FAMILY_RULES) {
    if (rule.rx.test(t)) return rule.family;
  }
  const d = String(description || '').slice(0, 4000);
  const aiTerms = new Set((d.match(AI_JD_TERMS) || []).map((m) => m.toLowerCase()));
  if (aiTerms.size >= 3) return 'ai';
  const fe = /\b(react|next\.?js|vue|angular|front.?end|css|tailwind)\b/i.test(d);
  const be = /\b(node\.?js|nestjs|express|api|postgres|mysql|mongodb|microservices|back.?end)\b/i.test(d);
  if (/\b(software engineer|software developer|desenvolvedor|engenheir[oa] de software|product engineer|staff engineer|tech lead)\b/i.test(t)) {
    if (fe && be) return 'fullstack';
    if (fe) return 'frontend';
    if (be) return 'backend';
    return 'fullstack';
  }
  return 'other';
}

interface PrimaryLanguageRule {
  id: string;
  label: string;
  rx: RegExp;
}

// "typescript" groups the JS/TS ecosystem: a React/Node CV covers a TS or JS job.
export const PRIMARY_LANGUAGE_RULES: PrimaryLanguageRule[] = [
  { id: 'typescript', label: 'TypeScript/JavaScript', rx: /\b(typescript|javascript|node\.?js|nestjs|react|next\.?js|vue(?:\.js)?|angular)\b/gi },
  { id: 'php', label: 'PHP', rx: /\b(php|laravel|symfony|wordpress)\b/gi },
  { id: 'java', label: 'Java', rx: /\b(java|spring boot|spring)\b/gi },
  { id: 'csharp', label: 'C#/.NET', rx: /(?:\bc#|\.net\b|\basp\.net\b|\bdotnet\b)/gi },
  { id: 'python', label: 'Python', rx: /\b(python|django|fastapi|flask)\b/gi },
  { id: 'go', label: 'Go', rx: /\b(golang|go developer|go engineer)\b/gi },
  { id: 'ruby', label: 'Ruby', rx: /\b(ruby|rails)\b/gi },
  { id: 'elixir', label: 'Elixir', rx: /\b(elixir|phoenix)\b/gi },
  { id: 'scala', label: 'Scala', rx: /\bscala\b/gi },
  { id: 'rust', label: 'Rust', rx: /\brust\b/gi },
  { id: 'kotlin', label: 'Kotlin', rx: /\bkotlin\b/gi },
  { id: 'swift', label: 'Swift', rx: /\bswift\b/gi },
  { id: 'cpp', label: 'C++', rx: /c\+\+/gi },
];

function countMatches(rx: RegExp, text: string): number {
  rx.lastIndex = 0;
  const m = text.match(rx);
  return m ? m.length : 0;
}

/** Primary language of a job: title mention wins; otherwise the clearly dominant one in the JD. */
export function detectPrimaryLanguage(title: string, description = ''): PrimaryLanguageRule | null {
  const t = String(title || '');
  for (const rule of PRIMARY_LANGUAGE_RULES) {
    if (countMatches(rule.rx, t) > 0) return rule;
  }
  const d = String(description || '').slice(0, 3500);
  const counts = PRIMARY_LANGUAGE_RULES.map((rule) => ({ rule, n: countMatches(rule.rx, d) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (counts.length === 0) return null;
  const [top, second] = counts;
  if (top.n < 2) return null;
  if (second && top.n < second.n * 1.5) return null; // no clear primary → neutral
  return top.rule;
}

export function detectSeniority(text: string): Seniority | null {
  const t = String(text || '');
  if (/\b(staff|principal|lead|tech lead|l[íi]der t[ée]cnico|architect|arquitet[oa])\b/i.test(t)) return 'staff';
  if (/\b(senior|s[êe]nior|sr\.?)\b/i.test(t)) return 'senior';
  if (/\b(pleno|mid|mid-level|intermediate)\b/i.test(t)) return 'mid';
  if (/\b(junior|j[úu]nior|jr\.?|intern|internship|est[áa]gio|trainee|entry.?level)\b/i.test(t)) return 'junior';
  return null;
}

export interface CandidateRadarProfile {
  families: RoleFamily[];
  primaryFamily: RoleFamily;
  /** Every language the CV mentions (skills list included). */
  languages: Set<string>;
  /** Languages backed by real experience (headline, summary, roles, bullets). */
  strongLanguages: Set<string>;
  seniority: Seniority | null;
}

function resumeText(resume: ResumeProfile): string {
  return [
    resume.basics?.headline || '',
    resume.summary || '',
    (resume.skills || []).join(' '),
    ...(resume.experiences || []).flatMap((e) => [e.role || '', ...(e.bullets || [])]),
  ].join('\n');
}

export function buildCandidateRadarProfile(resume: ResumeProfile): CandidateRadarProfile {
  const headline = resume.basics?.headline || '';
  const text = resumeText(resume);
  const familyVotes = new Map<RoleFamily, number>();
  const vote = (f: RoleFamily, w: number) => {
    if (f === 'other') return;
    familyVotes.set(f, (familyVotes.get(f) || 0) + w);
  };
  vote(detectRoleFamily(headline, text), 3);
  for (const exp of resume.experiences || []) {
    vote(detectRoleFamily(exp.role || '', (exp.bullets || []).join(' ')), 1);
  }
  const ranked = Array.from(familyVotes.entries()).sort((a, b) => b[1] - a[1]);
  const primaryFamily: RoleFamily = ranked[0]?.[0] || 'fullstack';
  const families = ranked.map(([f]) => f);
  if (!families.includes(primaryFamily)) families.unshift(primaryFamily);

  const languages = new Set<string>();
  const strongLanguages = new Set<string>();
  const experienceText = [
    headline,
    resume.summary || '',
    ...(resume.experiences || []).flatMap((e) => [e.role || '', ...(e.bullets || [])]),
  ].join('\n');
  for (const rule of PRIMARY_LANGUAGE_RULES) {
    if (countMatches(rule.rx, text) > 0) languages.add(rule.id);
    if (countMatches(rule.rx, experienceText) > 0) strongLanguages.add(rule.id);
  }

  let seniority = detectSeniority(headline);
  if (!seniority) {
    const roles = (resume.experiences || []).slice(0, 2).map((e) => e.role || '').join(' ');
    seniority = detectSeniority(roles);
  }
  return { families, primaryFamily, languages, strongLanguages, seniority };
}

// How well a job family matches what the CV has actually done (1 = same track).
const FAMILY_COMPAT: Partial<Record<RoleFamily, Partial<Record<RoleFamily, number>>>> = {
  fullstack: { fullstack: 1, frontend: 0.9, backend: 0.75 },
  frontend: { frontend: 1, fullstack: 0.75, mobile: 0.3 },
  backend: { backend: 1, fullstack: 0.8, devops: 0.3 },
  mobile: { mobile: 1, frontend: 0.5 },
  ai: { ai: 1, backend: 0.5, data: 0.5 },
  data: { data: 1, ai: 0.5, backend: 0.4 },
  devops: { devops: 1, backend: 0.4 },
  qa: { qa: 1 },
};

// Growing families a CV can reasonably move into (R3 adjacent lane).
const ADJACENT_FAMILIES: Partial<Record<RoleFamily, RoleFamily[]>> = {
  fullstack: ['ai', 'mobile'],
  frontend: ['ai', 'mobile', 'fullstack'],
  backend: ['ai', 'data', 'devops'],
  mobile: ['frontend', 'ai'],
  data: ['ai'],
};

export function familyFitFor(profile: CandidateRadarProfile, jobFamily: RoleFamily): number {
  let best = 0;
  for (const cvFamily of profile.families) {
    const compat = FAMILY_COMPAT[cvFamily]?.[jobFamily] ?? (cvFamily === jobFamily ? 1 : 0);
    const weight = cvFamily === profile.primaryFamily ? 1 : 0.85;
    best = Math.max(best, compat * weight);
  }
  return best;
}

export function isAdjacentFamily(profile: CandidateRadarProfile, jobFamily: RoleFamily): boolean {
  return (ADJACENT_FAMILIES[profile.primaryFamily] || []).includes(jobFamily);
}

function seniorityFit(cv: Seniority | null, job: Seniority | null): number {
  if (!cv || !job) return 0.75;
  const order: Seniority[] = ['junior', 'mid', 'senior', 'staff'];
  const diff = order.indexOf(job) - order.indexOf(cv);
  if (diff === 0) return 1;
  if (diff === 1) return 0.85; // one step up (senior → staff) is a fair stretch
  if (diff === -1) return 0.55;
  if (diff > 1) return 0.4;
  return 0; // senior applying to junior
}

export interface RadarRankInput {
  title: string;
  description: string;
  matchedSkills: string[];
  missingSkills: string[];
}

export interface RadarRankResult {
  lane: RadarLane;
  relevanceScore: number;
  roleFamily: RoleFamily;
  primaryStack: string | null;
  stackGate: StackGate;
  skillCoverage: number;
  rankReasonsPt: string[];
  rankReasonsEn: string[];
}

export function rankRadarJob(profile: CandidateRadarProfile, job: RadarRankInput): RadarRankResult {
  const roleFamily = detectRoleFamily(job.title, job.description);
  const primary = detectPrimaryLanguage(job.title, job.description);
  const stackGate: StackGate = !primary
    ? 'neutral'
    : profile.strongLanguages.has(primary.id)
      ? 'pass'
      : profile.languages.has(primary.id)
        ? 'partial'
        : 'fail';

  const matched = job.matchedSkills.length;
  const total = matched + job.missingSkills.length;
  const rawCoverage = total > 0 ? matched / total : 0;
  // Minimum sample size: with fewer than 5 detected skills, shrink toward a neutral 0.4
  // so a JD that mentions a single known skill never scores 100%.
  const confidence = Math.min(1, total / 5);
  const skillCoverage = confidence * rawCoverage + (1 - confidence) * 0.4;

  const famFit = familyFitFor(profile, roleFamily);
  const senFit = seniorityFit(profile.seniority, detectSeniority(job.title));
  const gatePoints = stackGate === 'pass' ? 25 : stackGate === 'neutral' ? 15 : stackGate === 'partial' ? 10 : 0;
  const relevanceScore = Math.round(famFit * 25 + gatePoints + skillCoverage * 35 + senFit * 15);

  const pt: string[] = [];
  const en: string[] = [];
  const famLabel = ROLE_FAMILY_LABELS[roleFamily];

  let lane: RadarLane;
  if (stackGate === 'fail') {
    lane = 'off_stack';
    pt.push(`Stack principal (${primary?.label}) fora do seu CV`);
    en.push(`Primary stack (${primary?.label}) not in your CV`);
  } else if (senFit === 0) {
    lane = 'off_stack';
    pt.push('Nível abaixo da sua senioridade');
    en.push('Below your seniority');
  } else if (famFit >= 0.7) {
    lane = 'cv_fit';
    pt.push(`Área ${famLabel.pt} alinhada ao seu histórico`);
    en.push(`${famLabel.en} matches your track`);
  } else if (isAdjacentFamily(profile, roleFamily) && skillCoverage >= 0.35) {
    lane = 'adjacent';
    pt.push(`Área adjacente em alta: ${famLabel.pt}`);
    en.push(`Growing adjacent area: ${famLabel.en}`);
  } else {
    lane = 'off_stack';
    pt.push(`Área ${famLabel.pt} distante do seu histórico`);
    en.push(`${famLabel.en} is far from your track`);
  }

  if (total > 0) {
    pt.push(`Cobre ${matched}/${total} requisitos técnicos detectados`);
    en.push(`Covers ${matched}/${total} detected technical requirements`);
  } else {
    pt.push('Poucos requisitos técnicos detectados na descrição');
    en.push('Few technical requirements detected in the description');
  }
  if (stackGate === 'pass' && primary) {
    pt.push(`Stack principal ${primary.label} presente na sua experiência`);
    en.push(`Primary stack ${primary.label} backed by your experience`);
  } else if (stackGate === 'partial' && primary) {
    pt.push(`${primary.label} só aparece na sua lista de skills, não na experiência`);
    en.push(`${primary.label} is only in your skills list, not in your experience`);
  }
  if (senFit > 0 && senFit < 0.75) {
    pt.push('Senioridade diferente da sua');
    en.push('Seniority differs from yours');
  }

  return {
    lane,
    relevanceScore,
    roleFamily,
    primaryStack: primary?.label || null,
    stackGate,
    skillCoverage: Math.round(skillCoverage * 100) / 100,
    rankReasonsPt: pt,
    rankReasonsEn: en,
  };
}

/** Relevance first (5-point buckets), freshness as the tie-breaker only. */
export function compareByRelevance(
  a: { relevanceScore?: number; postedHoursAgo: number | null },
  b: { relevanceScore?: number; postedHoursAgo: number | null }
): number {
  const aBucket = Math.floor((a.relevanceScore ?? 0) / 5);
  const bBucket = Math.floor((b.relevanceScore ?? 0) / 5);
  if (aBucket !== bBucket) return bBucket - aBucket;
  return (a.postedHoursAgo ?? 999) - (b.postedHoursAgo ?? 999);
}

/** Interleaves the adjacent lane into the CV-fit lane at the given share (0..1). */
export function interleaveLanes<T extends { lane?: RadarLane }>(cvFit: T[], adjacent: T[], adjacentShare: number): T[] {
  const share = Math.max(0, Math.min(0.6, adjacentShare));
  const out: T[] = [];
  let i = 0;
  let j = 0;
  while (i < cvFit.length || j < adjacent.length) {
    const takenAdjacent = j;
    const wantAdjacent = (out.length + 1) * share > takenAdjacent + 0.5;
    if ((wantAdjacent && j < adjacent.length) || i >= cvFit.length) {
      out.push(adjacent[j++]);
    } else {
      out.push(cvFit[i++]);
    }
  }
  return out;
}

// ---------------- R4: market thermometer ----------------

export interface MarketObservation {
  key: string;
  family: RoleFamily;
  skills: string[];
  seenAt: string;
}

export interface MarketFamilyTrend {
  family: RoleFamily;
  last7: number;
  prev7: number;
  last30: number;
  prev30: number;
  delta7Pct: number | null;
  delta30Pct: number | null;
}

export interface MarketThermometer {
  generatedAt: string;
  totalObservations: number;
  historyDays: number;
  hasBaseline7: boolean;
  hasBaseline30: boolean;
  families: MarketFamilyTrend[];
  topSkills30: Array<{ skill: string; count: number }>;
  adjacentShare: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const OBSERVATION_RETENTION_DAYS = 62;
const OBSERVATION_CAP = 5000;

export function recordMarketObservations(
  prev: MarketObservation[] | undefined,
  jobs: Array<{ key: string; title: string; description?: string; skills?: string[] }>,
  nowMs = Date.now()
): MarketObservation[] {
  const cutoff = nowMs - OBSERVATION_RETENTION_DAYS * DAY_MS;
  const kept = (prev || []).filter((o) => {
    const t = Date.parse(o.seenAt);
    return Number.isFinite(t) && t >= cutoff;
  });
  const seen = new Set(kept.map((o) => o.key));
  const nowIso = new Date(nowMs).toISOString();
  for (const job of jobs) {
    if (!job.key || seen.has(job.key)) continue; // count each job once (first time seen)
    seen.add(job.key);
    kept.push({
      key: job.key,
      family: detectRoleFamily(job.title, job.description || ''),
      skills: (job.skills || []).slice(0, 12),
      seenAt: nowIso,
    });
  }
  return kept.slice(-OBSERVATION_CAP);
}

function pctDelta(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

export function computeMarketThermometer(
  observations: MarketObservation[] | undefined,
  profile?: CandidateRadarProfile | null,
  nowMs = Date.now()
): MarketThermometer {
  const obs = observations || [];
  let oldest = nowMs;
  const byFamily = new Map<RoleFamily, MarketFamilyTrend>();
  const skillCounts = new Map<string, number>();
  for (const o of obs) {
    const t = Date.parse(o.seenAt);
    if (!Number.isFinite(t)) continue;
    oldest = Math.min(oldest, t);
    const ageDays = (nowMs - t) / DAY_MS;
    const trend =
      byFamily.get(o.family) ||
      { family: o.family, last7: 0, prev7: 0, last30: 0, prev30: 0, delta7Pct: null, delta30Pct: null };
    if (ageDays < 7) trend.last7 += 1;
    else if (ageDays < 14) trend.prev7 += 1;
    if (ageDays < 30) {
      trend.last30 += 1;
      for (const s of o.skills) skillCounts.set(s, (skillCounts.get(s) || 0) + 1);
    } else if (ageDays < 60) trend.prev30 += 1;
    byFamily.set(o.family, trend);
  }
  const historyDays = Math.floor((nowMs - oldest) / DAY_MS);
  const hasBaseline7 = historyDays >= 14;
  const hasBaseline30 = historyDays >= 60;
  const families = Array.from(byFamily.values())
    .map((f) => ({
      ...f,
      delta7Pct: hasBaseline7 ? pctDelta(f.last7, f.prev7) : null,
      delta30Pct: hasBaseline30 ? pctDelta(f.last30, f.prev30) : null,
    }))
    .sort((a, b) => b.last30 - a.last30);

  // Adjacent lane share: 25% by default; grows when an adjacent family is trending up.
  let adjacentShare = 0.25;
  if (profile) {
    const adjacentTrends = families.filter((f) => isAdjacentFamily(profile, f.family));
    const bestDelta = adjacentTrends
      .map((f) => f.delta30Pct ?? f.delta7Pct)
      .filter((d): d is number => typeof d === 'number')
      .sort((a, b) => b - a)[0];
    if (typeof bestDelta === 'number') {
      if (bestDelta >= 50) adjacentShare = 0.45;
      else if (bestDelta >= 20) adjacentShare = 0.35;
      else if (bestDelta <= -20) adjacentShare = 0.15;
    }
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    totalObservations: obs.length,
    historyDays,
    hasBaseline7,
    hasBaseline30,
    families,
    topSkills30: Array.from(skillCounts.entries())
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    adjacentShare,
  };
}

/** Queries for the adjacent lane, derived from the CV primary family (not hard-coded per user). */
export function deriveAdjacentQueries(profile: CandidateRadarProfile): string[] {
  const adj = ADJACENT_FAMILIES[profile.primaryFamily] || [];
  const out: string[] = [];
  if (adj.includes('ai')) {
    out.push(profile.languages.has('typescript') ? 'AI Engineer TypeScript' : profile.languages.has('python') ? 'AI Engineer Python' : 'AI Engineer');
  }
  return out;
}
