import { detectRoleFamily } from './radarRanking';
import fs from 'node:fs';
import path from 'node:path';
import { computeInstantLocalPreScan } from './scoring';
import { evaluateJobTrust } from './scamDetector';
import type { AtsPlatform, ExploredJobLead, JobLanguage, ResumeProfile } from './types';

export interface HarvestJobsOptions {
  resume: ResumeProfile;
  query?: string;
  market?: 'Both' | 'International' | 'Brazil';
  workMode?: 'Remote' | 'Hybrid' | 'Any';
  onlyBrazilEligible?: boolean;
  blockHighRiskScams?: boolean;
  maxDaysOld?: number; // e.g. 7, 14, 30, 90 (0 or undefined = any)
  excludeAppliedUrls?: string[]; // actively applied URLs from Job Tracker to hide from search
  page?: number; // 1-indexed
  pageSize?: number; // defaults to 20
  limit?: number; // legacy alias for pageSize
  /** Daily Radar adjacent lane (R3): keep AI/LLM roles that the frontend/fullstack domain filter would drop. */
  allowAdjacentAi?: boolean;
}

export interface HarvestJobsResult {
  jobs: ExploredJobLead[];
  sources: Array<{ title: string; uri: string }>;
  searchNote: string;
  page: number;
  pageSize: number;
  totalMatched: number;
  hasMore: boolean;
  candidateProfileSummary: string;
  stats: {
    scannedTotal: number;
    blockedScams: number;
    filteredUsOnly: number;
    filteredIrrelevantDomain: number;
    filteredAlreadyApplied?: number;
    sourcesQueried: number;
  };
}

interface RawHarvestedJob {
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  url: string;
  description: string;
  publishedAt?: string;
  sourceName: string;
}

export type CandidatePrimaryDomain =
  | 'frontend'
  | 'fullstack_frontend'
  | 'fullstack_backend'
  | 'backend'
  | 'mobile'
  | 'data'
  | 'devops';

export interface CandidateArchetype {
  primaryDomain: CandidatePrimaryDomain;
  summaryLabel: string;
  coreSkills: string[];
  frontendWeight: number;
  backendWeight: number;
  isSeniorOrLead: boolean;
}

const HARVEST_CACHE = new Map<string, { savedAt: number; items: RawHarvestedJob[] }>();
const HARVEST_CACHE_TTL_MS = 5 * 60 * 1000;
const HARVEST_CACHE_MAX_ENTRIES = 12;

function setHarvestCache(key: string, items: RawHarvestedJob[]): void {
  if (HARVEST_CACHE.size >= HARVEST_CACHE_MAX_ENTRIES) {
    const oldest = HARVEST_CACHE.keys().next().value;
    if (oldest) HARVEST_CACHE.delete(oldest);
  }
  HARVEST_CACHE.set(key, { savedAt: Date.now(), items });
}

export function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
}

/**
 * Decodes HTML entities FIRST (Greenhouse returns `&lt;h3&gt;...&lt;/h3&gt;`) and THEN strips
 * script/style blocks and tags cleanly so zero raw HTML markup ever leaks into job summaries.
 */
export function stripHtml(html: string): string {
  const decodedOnce = decodeHtmlEntities(html);
  // Some ATS APIs double-encode entities (&amp;lt;p&amp;gt;)
  const decoded = /&(?:lt|gt|quot|nbsp|#\d+);/i.test(decodedOnce)
    ? decodeHtmlEntities(decodedOnce)
    : decodedOnce;

  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div|h1|h2|h3|h4|tr|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function computePostedDaysAgo(publishedAt?: string): number | null {
  if (!publishedAt) return null;
  const ts = Date.parse(publishedAt);
  if (!Number.isFinite(ts)) return null;
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Deeply analyzes the active candidate resume (headline, recent roles, summary, skills)
 * to identify their true primary domain & stack so we surface roles with maximum approval odds.
 */
export function analyzeCandidateProfile(resume: ResumeProfile): CandidateArchetype {
  const headline = String(resume.basics?.headline || '').toLowerCase();
  const recentRoles = (resume.experiences || [])
    .slice(0, 3)
    .map((e) => String(e.role || '').toLowerCase())
    .join(' ');
  const summary = String(resume.summary || '').toLowerCase();
  const skillsLower = (resume.skills || []).map((s) => String(s || '').toLowerCase());
  const fullText = `${headline} ${recentRoles} ${summary} ${skillsLower.join(' ')}`;

  let fe = 0;
  let be = 0;
  let mob = 0;
  let data = 0;
  let devops = 0;

  if (/\b(front.?end|frontend|ui engineer|react|next\.?js|vue|angular|design system)\b/i.test(headline)) fe += 6;
  if (/\b(front.?end|frontend|react|next\.?js|ui)\b/i.test(recentRoles)) fe += 5;
  if (/\b(full.?stack|fullstack)\b/i.test(`${headline} ${recentRoles}`)) {
    fe += 3;
    be += 3;
  }
  if (/\b(back.?end|backend)\b/i.test(headline)) be += 6;
  if (/\b(back.?end|backend)\b/i.test(recentRoles)) be += 4;
  if (/\b(mobile|ios|android|flutter|react native)\b/i.test(headline)) mob += 6;
  if (/\b(data engineer|data scientist|analytics engineer|machine learning)\b/i.test(headline)) data += 6;
  if (/\b(devops|sre|site reliability|platform engineer|cloud architect)\b/i.test(headline)) devops += 6;

  // Stack signal counts
  const feTokens = ['react', 'next.js', 'nextjs', 'typescript', 'javascript', 'tailwind', 'mui', 'material ui', 'ant design', 'tanstack', 'redux', 'zustand', 'html', 'css', 'scss', 'micro frontends', 'micro-frontends', 'storybook', 'playwright', 'cypress', 'jest', 'vite', 'webpack'];
  const beTokens = ['java', 'spring', '.net', 'c#', 'golang', 'rust', 'ruby', 'rails', 'php', 'laravel', 'django', 'fastapi', 'elixir', 'scala'];
  const nodeTokens = ['node.js', 'nodejs', 'nestjs', 'express', 'graphql'];

  for (const tok of feTokens) {
    if (fullText.includes(tok)) fe += 1;
  }
  for (const tok of nodeTokens) {
    if (fullText.includes(tok)) {
      fe += 0.4;
      be += 0.9;
    }
  }
  for (const tok of beTokens) {
    if (skillsLower.some((s) => s === tok || s.includes(tok))) be += 1.2;
  }

  let primaryDomain: CandidatePrimaryDomain = 'fullstack_frontend';
  if (mob >= 6 && mob > fe && mob > be) primaryDomain = 'mobile';
  else if (data >= 6 && data > fe && data > be) primaryDomain = 'data';
  else if (devops >= 6 && devops > fe && devops > be) primaryDomain = 'devops';
  else if (fe >= be * 1.45) primaryDomain = 'frontend';
  else if (fe >= be * 0.85) primaryDomain = 'fullstack_frontend';
  else if (be >= fe * 1.45) primaryDomain = 'backend';
  else primaryDomain = 'fullstack_backend';

  const isSeniorOrLead = /\b(senior|s[êe]nior|sr\.?|staff|principal|lead|tech\s*lead|especialista|arquitet)/i.test(
    `${headline} ${recentRoles}`
  );

  // Extract high-signal core stack terms actually present in CV
  const priorityDisplay = [
    'React',
    'TypeScript',
    'Next.js',
    'JavaScript',
    'Node.js',
    'GraphQL',
    'Tailwind CSS',
    'Vue.js',
    'Angular',
    'NestJS',
    'AWS',
    'PostgreSQL',
    'Python',
    'Java',
    '.NET / C#',
    'Go',
  ];
  const coreSkills = priorityDisplay
    .filter((label) => {
      const k = label.toLowerCase().replace('/ c#', '').replace('.js', '').trim();
      return fullText.includes(k);
    })
    .slice(0, 6);

  const domainLabels: Record<CandidatePrimaryDomain, string> = {
    frontend: 'Engenheiro Frontend',
    fullstack_frontend: 'Engenheiro Frontend / Full-Stack (foco Front)',
    fullstack_backend: 'Engenheiro Full-Stack (foco Back)',
    backend: 'Engenheiro Backend',
    mobile: 'Engenheiro Mobile',
    data: 'Engenheiro de Dados / Analytics',
    devops: 'Engenheiro DevOps / Platform',
  };

  const summaryLabel = `${domainLabels[primaryDomain]}${isSeniorOrLead ? ' Sênior/Lead' : ''}${coreSkills.length ? ` · ${coreSkills.slice(0, 4).join(', ')}` : ''}`;

  return {
    primaryDomain,
    summaryLabel,
    coreSkills,
    frontendWeight: fe,
    backendWeight: be,
    isSeniorOrLead,
  };
}

interface DomainFitResult {
  allowed: boolean;
  bonus: number;
  label: string;
}

/**
 * Evaluates whether a job title & description truly fit the candidate's archetype.
 * Filters out specialist mismatches (Analytics Engineer, Cloud Governance, Partner TAM,
 * Backend-only .NET/Java/Rust/Go/PHP/C++ roles for Frontend devs) so every surfaced lead
 * has high real-world interview probability.
 */
export function evaluateDomainAlignment(
  archetype: CandidateArchetype,
  title: string,
  description: string
): DomainFitResult {
  const t = title.toLowerCase();
  const d = description.toLowerCase();

  // Always block non-software-engineering adjacent roles unless candidate matches that track
  const isAnalyticsOrData =
    /\b(analytics engineer|data engineer|data scientist|data analyst|bi engineer|business intelligence|machine learning|ml engineer|ai research scientist|applied scientist|mlops|statistician)\b/i.test(
      t
    );
  const isInfraOrGov =
    /\b(cloud governance|site reliability|\bsre\b|devops|devsecops|infrastructure engineer|network engineer|security engineer|appsec|secops|soc analyst|systems administrator|sysadmin|database administrator|\bdba\b|it support|helpdesk|finops)\b/i.test(
      t
    );
  const isSalesOrTam =
    /\b(technical account|partner technical|solutions architect|sales engineer|pre-?sales|customer engineer|support engineer|forward deployed|field engineer|developer advocate|technical writer|scrum master|agile coach|product manager|project manager|recruiter|account executive|customer success|events?\s+coordinator|virtual\s+events|product\s+designer|ux\s+designer|ui\/ux\s+designer|graphic\s+designer|brand\s+designer|operations\s+manager|executive\s+assistant)\b/i.test(
      t
    );
  const isJuniorMismatch =
    archetype.isSeniorOrLead &&
    /\b(junior|j[úu]nior|\bjr\.?\b|intern|internship|est[áa]gio|estagi[áa]rio|trainee|entry[- ]?level)\b/i.test(t) &&
    !/\b(senior|s[êe]nior|staff|lead|principal)\b/i.test(t);
  const isHardwareOrEmbedded =
    /\b(embedded|firmware|hardware|fpga|asic|robotics|kernel|bios|plc|iot hardware|automotive)\b/i.test(t);
  const isNativeMobileOnly =
    /\b(ios engineer|ios developer|android engineer|android developer|swift developer|kotlin developer|flutter)\b/i.test(
      t
    ) && !/\b(react|front.?end|full.?stack|web)\b/i.test(t);
  const isQaOnly =
    /\b(qa engineer|quality assurance|sdet|test automation|manual tester|analista de testes|analista de qa)\b/i.test(t);

  const isFrontendTitle =
    /\b(front.?end|frontend|ui engineer|ui developer|react|next\.?js|vue|angular|web engineer|web developer|design system|javascript engineer|typescript engineer)\b/i.test(
      t
    );
  const isFullstackTitle = /\b(full.?stack|fullstack|product engineer|software engineer|desenvolvedor|engenheiro de software|tech\s*lead|staff engineer)\b/i.test(
    t
  );
  const isExplicitBackendTitle =
    /\b(back.?end|backend|platform engineer|distributed systems|core systems|api engineer|server.?side|microservices engineer)\b/i.test(
      t
    ) && !/\b(full.?stack|fullstack|front.?end|frontend)\b/i.test(t);

  const jdHasStrongFrontend =
    /\b(react|next\.?js|typescript|front.?end|frontend|vue\.?js|angular|tailwind|design system|micro.?frontend|css|html)\b/i.test(
      d
    );
  const jdIsNonJsBackendStack =
    /\b(\.net|c#|asp\.net|java\b|spring boot|golang|rust\b|ruby on rails|php\b|laravel|elixir|scala|c\+\+)\b/i.test(
      `${t} ${d.slice(0, 1800)}`
    );

  if (archetype.primaryDomain === 'frontend' || archetype.primaryDomain === 'fullstack_frontend') {
    if (isAnalyticsOrData || isInfraOrGov || isSalesOrTam || isHardwareOrEmbedded || isNativeMobileOnly || isQaOnly || isJuniorMismatch) {
      return { allowed: false, bonus: -50, label: 'Fora do perfil Frontend' };
    }
    if (isFrontendTitle) {
      return { allowed: true, bonus: 22, label: 'Foco Frontend' };
    }
    if (isExplicitBackendTitle) {
      // Allow Node/TS backend ONLY if candidate is fullstack_frontend AND JD clearly uses Node/TS (not .NET/Java/Go/Rust)
      const isNodeTsBackend =
        archetype.primaryDomain === 'fullstack_frontend' &&
        /\b(node\.?js|typescript|nestjs|graphql)\b/i.test(d) &&
        !jdIsNonJsBackendStack;
      if (!isNodeTsBackend) {
        return { allowed: false, bonus: -40, label: 'Backend fora do stack' };
      }
      return { allowed: true, bonus: 2, label: 'Backend Node/TS' };
    }
    if (isFullstackTitle) {
      if (jdHasStrongFrontend) {
        return { allowed: true, bonus: 14, label: 'Full-Stack React/TS' };
      }
      if (jdIsNonJsBackendStack && !jdHasStrongFrontend) {
        return { allowed: false, bonus: -35, label: 'Stack Backend diferente' };
      }
      return { allowed: true, bonus: 4, label: 'Engenharia de Software' };
    }
    // Generic tech title without frontend signal
    if (jdHasStrongFrontend) {
      return { allowed: true, bonus: 8, label: 'Compatível com React/Web' };
    }
    return { allowed: false, bonus: -30, label: 'Baixa aderência de área' };
  }

  if (archetype.primaryDomain === 'backend' || archetype.primaryDomain === 'fullstack_backend') {
    if (isSalesOrTam || isHardwareOrEmbedded || isQaOnly) {
      return { allowed: false, bonus: -40, label: 'Fora do perfil Engenharia' };
    }
    if (isExplicitBackendTitle || isFullstackTitle) {
      return { allowed: true, bonus: 16, label: 'Foco Backend / Full-Stack' };
    }
    return { allowed: true, bonus: 4, label: 'Engenharia' };
  }

  // Mobile / Data / DevOps fallback
  if (isSalesOrTam) return { allowed: false, bonus: -40, label: 'Fora do perfil técnico' };
  return { allowed: true, bonus: 8, label: 'Perfil compatível' };
}

async function fetchJsonSafe<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'VagaPilot/3.1 Personal Job Hunter (compatible)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function detectAts(url: string): AtsPlatform {
  const u = url.toLowerCase();
  if (u.includes('ashbyhq.com')) return 'Ashby';
  if (u.includes('greenhouse.io')) return 'Greenhouse';
  if (u.includes('lever.co')) return 'Lever';
  if (u.includes('gupy.io')) return 'Gupy';
  if (u.includes('linkedin.com')) return 'LinkedIn';
  if (u.includes('workday')) return 'Workday';
  return 'Other';
}

function looksLikeTechRole(title: string): boolean {
  return /\b(engineer|developer|desenvolvedor|programador|software|front.?end|back.?end|full.?stack|tech\s*lead|architect|arquiteto|react|node|typescript|javascript|python|java|golang|devops|sre|platform|mobile|staff|principal|web|product engineer)\b/i.test(
    title
  );
}

async function fetchRemotive(query: string): Promise<RawHarvestedJob[]> {
  const q = encodeURIComponent(query.split(/\s+/).slice(0, 2).join(' '));
  const [narrow, broad] = await Promise.all([
    fetchJsonSafe<{
      jobs?: Array<{
        title?: string;
        company_name?: string;
        candidate_required_location?: string;
        salary?: string;
        url?: string;
        description?: string;
        publication_date?: string;
      }>;
    }>(`https://remotive.com/api/remote-jobs?category=software-dev&limit=50&search=${q}`),
    fetchJsonSafe<{
      jobs?: Array<{
        title?: string;
        company_name?: string;
        candidate_required_location?: string;
        salary?: string;
        url?: string;
        description?: string;
        publication_date?: string;
      }>;
    }>('https://remotive.com/api/remote-jobs?category=software-dev&limit=60'),
  ]);

  const raw = [...(narrow?.jobs || []), ...(broad?.jobs || [])];
  return raw
    .filter((j) => j.title && j.url && looksLikeTechRole(j.title))
    .slice(0, 65)
    .map((j) => ({
      title: String(j.title).trim(),
      company: String(j.company_name || 'Remote Company').trim(),
      location: String(j.candidate_required_location || 'Remote Worldwide').trim(),
      salary: String(j.salary || 'Not specified').trim() || 'Not specified',
      atsType: detectAts(String(j.url)),
      language: 'en' as JobLanguage,
      url: String(j.url).trim(),
      description: stripHtml(j.description || '').slice(0, 5000),
      publishedAt: j.publication_date,
      sourceName: 'Remotive API',
    }));
}

async function fetchJobicy(): Promise<RawHarvestedJob[]> {
  const data = await fetchJsonSafe<{
    jobs?: Array<{
      jobTitle?: string;
      companyName?: string;
      jobGeo?: string;
      annualSalaryMin?: string | number;
      annualSalaryMax?: string | number;
      salaryCurrency?: string;
      url?: string;
      jobDescription?: string;
      jobExcerpt?: string;
      pubDate?: string;
    }>;
  }>('https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev');

  return (data?.jobs || [])
    .filter((j) => j.jobTitle && j.url && looksLikeTechRole(j.jobTitle))
    .map((j) => {
      const sal =
        j.annualSalaryMin && j.annualSalaryMax
          ? `${j.salaryCurrency || 'USD'} ${j.annualSalaryMin}–${j.annualSalaryMax}/year`
          : 'Not specified';
      return {
        title: String(j.jobTitle).trim(),
        company: String(j.companyName || 'Remote Tech').trim(),
        location: String(j.jobGeo || 'Remote').trim(),
        salary: sal,
        atsType: detectAts(String(j.url)),
        language: 'en' as JobLanguage,
        url: String(j.url).trim(),
        description: stripHtml(j.jobDescription || j.jobExcerpt || '').slice(0, 5000),
        publishedAt: j.pubDate,
        sourceName: 'Jobicy API',
      };
    });
}

async function fetchRemoteOk(): Promise<RawHarvestedJob[]> {
  const data = await fetchJsonSafe<
    Array<{
      position?: string;
      company?: string;
      location?: string;
      salary_min?: number;
      salary_max?: number;
      url?: string;
      apply_url?: string;
      description?: string;
      date?: string;
      tags?: string[];
    }>
  >('https://remoteok.com/api', 6500);

  if (!Array.isArray(data)) return [];
  return data
    .slice(1) // index 0 is legal metadata object
    .filter((j) => j.position && (j.apply_url || j.url) && looksLikeTechRole(j.position))
    .slice(0, 45)
    .map((j) => {
      const sal =
        j.salary_min && j.salary_max
          ? `USD ${j.salary_min}–${j.salary_max}/year`
          : 'Not specified';
      const targetUrl = String(j.apply_url || j.url || '').trim();
      const desc = `${stripHtml(j.description || '')} ${Array.isArray(j.tags) ? `Tags: ${j.tags.join(', ')}` : ''}`.trim();
      return {
        title: String(j.position).trim(),
        company: String(j.company || 'Remote Tech').trim(),
        location: String(j.location || 'Remote Worldwide').trim() || 'Remote Worldwide',
        salary: sal,
        atsType: detectAts(targetUrl),
        language: 'en' as JobLanguage,
        url: targetUrl,
        description: desc.slice(0, 5000),
        publishedAt: j.date,
        sourceName: 'RemoteOK API',
      };
    });
}

async function fetchGupyBrazil(archetype: CandidateArchetype, query: string): Promise<RawHarvestedJob[]> {
  const defaultTerms =
    archetype.primaryDomain === 'frontend' || archetype.primaryDomain === 'fullstack_frontend'
      ? ['Desenvolvedor Front-end React', 'Desenvolvedor Full Stack TypeScript', 'Engenheiro Front-end']
      : ['Desenvolvedor Full Stack', 'Engenheiro de Software', 'Desenvolvedor Back-end'];

  const terms = Array.from(new Set([query.trim(), ...defaultTerms].filter(Boolean))).slice(0, 3);
  const batches = await Promise.all(
    terms.map(async (term) => {
      const data = await fetchJsonSafe<{
        data?: Array<{
          name?: string;
          careerPageName?: string;
          city?: string;
          state?: string;
          isRemoteWork?: boolean;
          jobUrl?: string;
          description?: string;
          publishedDate?: string;
        }>;
      }>(
        `https://portal.api.gupy.io/api/v1/jobs?jobName=${encodeURIComponent(term)}&isRemoteWork=true&limit=25`,
        7500
      );
      const list: RawHarvestedJob[] = [];
      for (const j of data?.data || []) {
        if (!j.name || !j.jobUrl || !looksLikeTechRole(j.name)) continue;
        const loc = j.isRemoteWork
          ? `Remoto · Brasil${j.city ? ` (${j.city}${j.state ? `, ${j.state}` : ''})` : ''}`
          : [j.city, j.state, 'Brasil'].filter(Boolean).join(', ') || 'Brasil';
        list.push({
          title: String(j.name).trim(),
          company: String(j.careerPageName || 'Empresa Brasil').trim(),
          location: loc,
          salary: 'Not specified',
          atsType: 'Gupy',
          language: 'pt-BR',
          url: String(j.jobUrl).trim(),
          description: stripHtml(j.description || '').slice(0, 5000),
          publishedAt: j.publishedDate,
          sourceName: 'Gupy Brasil API',
        });
      }
      return list;
    })
  );
  return batches.flat();
}

const CURATED_GREENHOUSE_BOARDS: Array<{ slug: string; company: string; isBrazil?: boolean }> = [
  // Brazil / LATAM strong tech employers
  { slug: 'nubank', company: 'Nubank', isBrazil: true },
  { slug: 'vtex', company: 'VTEX', isBrazil: true },
  { slug: 'wellhub', company: 'Wellhub (Gympass)', isBrazil: true },
  { slug: 'quintoandar', company: 'QuintoAndar', isBrazil: true },
  { slug: 'creditas', company: 'Creditas', isBrazil: true },
  { slug: 'loadsmart', company: 'Loadsmart', isBrazil: true },
  // Global / LATAM-friendly remote tech companies
  { slug: 'gitlab', company: 'GitLab' },
  { slug: 'cloudflare', company: 'Cloudflare' },
  { slug: 'brex', company: 'Brex' },
  { slug: 'twilio', company: 'Twilio' },
  { slug: 'remotecom', company: 'Remote.com' },
  { slug: 'vercel', company: 'Vercel' },
  { slug: 'figma', company: 'Figma' },
  { slug: 'elastic', company: 'Elastic' },
  { slug: 'intercom', company: 'Intercom' },
  { slug: 'duolingo', company: 'Duolingo' },
  { slug: 'gusto', company: 'Gusto' },
];

const CURATED_ASHBY_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'supabase', company: 'Supabase' },
  { slug: 'posthog', company: 'PostHog' },
  { slug: 'linear', company: 'Linear' },
  { slug: 'deel', company: 'Deel' },
  { slug: 'retool', company: 'Retool' },
  { slug: 'ramp', company: 'Ramp' },
  { slug: 'elevenlabs', company: 'ElevenLabs' },
  { slug: 'vanta', company: 'Vanta' },
  { slug: 'kraken', company: 'Kraken' },
];

const CURATED_LEVER_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'spotify', company: 'Spotify' },
  { slug: 'palantir', company: 'Palantir' },
  { slug: 'ro', company: 'Ro' },
  { slug: 'plaid', company: 'Plaid' },
];

const CURATED_WORKABLE_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'n8n', company: 'n8n' },
  { slug: 'prisma', company: 'Prisma' },
  { slug: 'safetywing', company: 'SafetyWing' },
  { slug: 'kinsta', company: 'Kinsta' },
  { slug: 'hotjar', company: 'Hotjar' },
];

async function fetchGreenhouseBoards(market: string): Promise<RawHarvestedJob[]> {
  const boards =
    market === 'Brazil'
      ? CURATED_GREENHOUSE_BOARDS.filter((b) => b.isBrazil)
      : CURATED_GREENHOUSE_BOARDS;

  const results = await Promise.all(
    boards.map(async (b) => {
      const data = await fetchJsonSafe<{
        jobs?: Array<{
          title?: string;
          absolute_url?: string;
          location?: { name?: string };
          updated_at?: string;
          first_published?: string;
          content?: string;
        }>;
      }>(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`, 7500);

      return (data?.jobs || [])
        .filter((j) => j.title && j.absolute_url && looksLikeTechRole(j.title))
        .slice(0, 25)
        .map((j) => ({
          title: String(j.title).trim(),
          company: b.company,
          location: String(j.location?.name || (b.isBrazil ? 'Brazil / Remote' : 'Remote')).trim(),
          salary: 'Not specified',
          atsType: 'Greenhouse' as AtsPlatform,
          language: (b.isBrazil && /desenvolvedor|engenheiro|vaga|requisitos/i.test(`${j.title} ${j.content || ''}`)
            ? 'pt-BR'
            : 'en') as JobLanguage,
          url: String(j.absolute_url).trim(),
          description: stripHtml(j.content || j.title || '').slice(0, 5000),
          publishedAt: j.first_published || j.updated_at,
          sourceName: `Greenhouse (${b.company})`,
        }));
    })
  );
  return results.flat();
}

async function fetchAshbyBoards(): Promise<RawHarvestedJob[]> {
  const results = await Promise.all(
    CURATED_ASHBY_BOARDS.map(async (b) => {
      const data = await fetchJsonSafe<{
        jobs?: Array<{
          title?: string;
          location?: string;
          isRemote?: boolean;
          applyUrl?: string;
          jobUrl?: string;
          descriptionPlain?: string;
          publishedAt?: string;
        }>;
      }>(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}`, 7000);

      return (data?.jobs || [])
        .filter((j) => j.title && (j.applyUrl || j.jobUrl) && looksLikeTechRole(j.title))
        .slice(0, 18)
        .map((j) => ({
          title: String(j.title).trim(),
          company: b.company,
          location: String(j.location || (j.isRemote ? 'Remote' : 'Unspecified')).trim(),
          salary: 'Not specified',
          atsType: 'Ashby' as AtsPlatform,
          language: 'en' as JobLanguage,
          url: String(j.applyUrl || j.jobUrl).trim(),
          description: stripHtml(j.descriptionPlain || j.title || '').slice(0, 5000),
          publishedAt: j.publishedAt,
          sourceName: `Ashby (${b.company})`,
        }));
    })
  );
  return results.flat();
}

async function fetchLeverBoards(): Promise<RawHarvestedJob[]> {
  const results = await Promise.all(
    CURATED_LEVER_BOARDS.map(async (b) => {
      const data = await fetchJsonSafe<
        Array<{
          text?: string;
          categories?: { location?: string };
          applyUrl?: string;
          hostedUrl?: string;
          descriptionPlain?: string;
          createdAt?: number;
        }>
      >(`https://api.lever.co/v0/postings/${b.slug}?mode=json`, 7000);

      return (Array.isArray(data) ? data : [])
        .filter((j) => j.text && (j.applyUrl || j.hostedUrl) && looksLikeTechRole(j.text))
        .slice(0, 15)
        .map((j) => ({
          title: String(j.text).trim(),
          company: b.company,
          location: String(j.categories?.location || 'Remote').trim(),
          salary: 'Not specified',
          atsType: 'Lever' as AtsPlatform,
          language: 'en' as JobLanguage,
          url: String(j.applyUrl || `${j.hostedUrl}/apply`).trim(),
          description: stripHtml(j.descriptionPlain || j.text || '').slice(0, 5000),
          publishedAt: j.createdAt ? new Date(j.createdAt).toISOString() : undefined,
          sourceName: `Lever (${b.company})`,
        }));
    })
  );
  return results.flat();
}

async function fetchWorkableBoards(): Promise<RawHarvestedJob[]> {
  const results = await Promise.all(
    CURATED_WORKABLE_BOARDS.map(async (b) => {
      const data = await fetchJsonSafe<{
        jobs?: Array<{
          title?: string;
          shortcode?: string;
          url?: string;
          city?: string;
          country?: string;
          telecommuting?: boolean;
          published_on?: string;
        }>;
      }>(`https://apply.workable.com/api/v1/widget/accounts/${b.slug}`, 7000);

      return (data?.jobs || [])
        .filter((j) => j.title && (j.shortcode || j.url) && looksLikeTechRole(j.title))
        .slice(0, 12)
        .map((j) => ({
          title: String(j.title).trim(),
          company: b.company,
          location: j.telecommuting
            ? `Remote${j.country ? ` (${j.country})` : ' Worldwide'}`
            : [j.city, j.country].filter(Boolean).join(', ') || 'Remote',
          salary: 'Not specified',
          atsType: 'Other' as AtsPlatform,
          language: 'en' as JobLanguage,
          url: j.shortcode
            ? `https://apply.workable.com/${b.slug}/j/${j.shortcode}/apply/`
            : String(j.url).trim(),
          description: `${j.title} at ${b.company} (${j.telecommuting ? 'Remote' : j.country || ''}). Apply directly via official Workable ATS.`,
          publishedAt: j.published_on,
          sourceName: `Workable (${b.company})`,
        }));
    })
  );
  return results.flat();
}

function computeQueryRelevance(query: string, title: string, desc: string): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter(
      (tok) =>
        tok.length >= 2 &&
        !['senior', 'engineer', 'developer', 'remote', 'remoto', 'vaga', 'and', 'or', 'de', 'da', 'em'].includes(tok)
    );
  if (tokens.length === 0) return 0.5;
  const hayTitle = title.toLowerCase();
  const hayDesc = desc.toLowerCase();
  let hits = 0;
  for (const tok of tokens) {
    if (hayTitle.includes(tok)) hits += 1.6;
    else if (hayDesc.includes(tok)) hits += 0.7;
  }
  return Math.min(1, hits / Math.max(1, tokens.length));
}

/**
 * Applies company diversity ordering so no single employer (e.g. VTEX) monopolizes page 1.
 * Distributes up to `maxPerCompanyPerWave` jobs per company per 20-item wave while preserving rank order.
 */
function diversifyByCompany<T extends { lead: ExploredJobLead; rankScore: number }>(
  sorted: T[],
  maxPerCompanyPerWave = 3
): T[] {
  const remaining = [...sorted];
  const ordered: T[] = [];
  while (remaining.length > 0) {
    const waveCounts = new Map<string, number>();
    const nextWave: T[] = [];
    for (const item of remaining) {
      const key = item.lead.company.toLowerCase();
      const count = waveCounts.get(key) || 0;
      if (count < maxPerCompanyPerWave) {
        waveCounts.set(key, count + 1);
        ordered.push(item);
      } else {
        nextWave.push(item);
      }
    }
    if (nextWave.length === remaining.length) {
      ordered.push(...nextWave);
      break;
    }
    remaining.length = 0;
    remaining.push(...nextWave);
  }
  return ordered;
}

/**
 * Harvests LIVE, active, non-expired developer jobs across 8 official API ecosystems
 * (Greenhouse 17 boards, Ashby 9 boards, Lever 4 boards, Workable 5 boards, Gupy Brasil,
 * Remotive, Jobicy, RemoteOK), deeply profiles the candidate CV, filters scams, US-only traps,
 * and irrelevant specialist tracks, ranks by Profile Fit + Recency + Trust, diversifies by company,
 * and paginates (default 20 jobs/page).
 */
export async function harvestLiveVerifiedJobs(
  options: HarvestJobsOptions
): Promise<HarvestJobsResult> {
  const archetype = analyzeCandidateProfile(options.resume);
  const query = String(
    options.query ||
      options.resume.basics?.headline ||
      (archetype.primaryDomain === 'frontend' ? 'Senior Frontend React TypeScript' : 'Senior Full-Stack React Node')
  ).trim();
  const market = options.market || 'Both';
  const workMode = options.workMode || 'Remote';
  const onlyBrazilEligible = options.onlyBrazilEligible !== false;
  const blockHighRiskScams = options.blockHighRiskScams !== false;
  const maxDaysOld = typeof options.maxDaysOld === 'number' && options.maxDaysOld > 0 ? options.maxDaysOld : 0;
  const pageSize = Math.max(10, Math.min(40, options.pageSize || options.limit || 20));
  const page = Math.max(1, Math.floor(options.page || 1));

  const cacheKey = `${market}::${archetype.primaryDomain}::${query.toLowerCase().slice(0, 40)}`;
  const cached = HARVEST_CACHE.get(cacheKey);
  let rawPool: RawHarvestedJob[] = [];
  let sourcesQueried = 0;

  if (cached && Date.now() - cached.savedAt < HARVEST_CACHE_TTL_MS) {
    rawPool = cached.items;
    sourcesQueried = 8;
  } else {
    const fetchers: Array<Promise<RawHarvestedJob[]>> = [];
    if (market === 'Both' || market === 'International') {
      fetchers.push(
        fetchRemotive(query),
        fetchJobicy(),
        fetchRemoteOk(),
        fetchAshbyBoards(),
        fetchLeverBoards(),
        fetchWorkableBoards()
      );
    }
    fetchers.push(fetchGreenhouseBoards(market));
    if (market === 'Both' || market === 'Brazil') {
      fetchers.push(fetchGupyBrazil(archetype, query));
    }
    sourcesQueried = fetchers.length;
    const batches = await Promise.all(fetchers);
    rawPool = batches.flat();
    setHarvestCache(cacheKey, rawPool);
  }

  const resumeBlob = [
    options.resume.basics?.headline || '',
    options.resume.summary || '',
    ...(options.resume.experiences || []).map((e) => `${e.role} ${(e.bullets || []).join(' ')}`),
  ].join(' ');
  const resumeSkills = options.resume.skills || [];

  const normalizeAppliedKey = (u: string) =>
    String(u || '')
      .trim()
      .toLowerCase()
      .split('#')[0]
      .split('?utm_')[0]
      .replace(/\/(apply|application)\/?$/i, '')
      .replace(/\/+$/, '');

  // Build exclusion set from BOTH client tracked applied URLs AND server autopilot-history.json
  const appliedUrlSet = new Set<string>(
    (options.excludeAppliedUrls || []).map(normalizeAppliedKey).filter(Boolean)
  );
  try {
    const histPath = path.resolve(process.cwd(), 'data', 'autopilot-history.json');
    if (fs.existsSync(histPath)) {
      const parsed = JSON.parse(fs.readFileSync(histPath, 'utf8')) as {
        appliedByUrl?: Record<string, { status?: string }>;
      };
      for (const [k, v] of Object.entries(parsed.appliedByUrl || {})) {
        if (!v || v.status === 'submitted') appliedUrlSet.add(normalizeAppliedKey(k));
      }
    }
  } catch {
    // Non-fatal
  }

  const seenUrls = new Set<string>();
  let blockedScams = 0;
  let filteredUsOnly = 0;
  let filteredIrrelevantDomain = 0;
  let filteredAlreadyApplied = 0;
  const scoredLeads: Array<{ lead: ExploredJobLead; rankScore: number }> = [];

  for (let i = 0; i < rawPool.length; i += 1) {
    const item = rawPool[i];
    const normUrl = item.url.split('#')[0].split('?utm_')[0].replace(/\/+$/, '');
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    if (appliedUrlSet.has(normalizeAppliedKey(item.url))) {
      filteredAlreadyApplied += 1;
      continue;
    }

    if (
      workMode === 'Remote' &&
      /on-?site|presencial/i.test(item.location) &&
      !/remote|remoto|hybrid|h[íi]brido/i.test(item.location)
    ) {
      continue;
    }

    const postedDaysAgo = computePostedDaysAgo(item.publishedAt);
    if (maxDaysOld > 0 && postedDaysAgo !== null && postedDaysAgo > maxDaysOld) {
      continue;
    }

    // Deep candidate archetype alignment filter (prevents Analytics/Cloud Governance/Backend-.NET noise for Frontend devs!)
    const domainFit =
      options.allowAdjacentAi && detectRoleFamily(item.title, item.description) === 'ai'
        ? { allowed: true, bonus: 6, label: 'IA (área adjacente)' }
        : evaluateDomainAlignment(archetype, item.title, item.description);
    if (!domainFit.allowed) {
      filteredIrrelevantDomain += 1;
      continue;
    }

    const trust = evaluateJobTrust({
      title: item.title,
      company: item.company,
      url: item.url,
      location: item.location,
      salary: item.salary,
      description: item.description,
      publishedAt: item.publishedAt,
      sourceVerified: true,
    });

    if (blockHighRiskScams && trust.verdict === 'high_risk') {
      blockedScams += 1;
      continue;
    }

    if (onlyBrazilEligible && !trust.isEligibleForBrazil) {
      filteredUsOnly += 1;
      continue;
    }

    if (
      market === 'Brazil' &&
      trust.eligibility !== 'brazil_only' &&
      trust.eligibility !== 'latam_brazil_friendly' &&
      item.language !== 'pt-BR'
    ) {
      continue;
    }
    if (market === 'International' && trust.eligibility === 'brazil_only') {
      continue;
    }

    const preScan = computeInstantLocalPreScan(
      resumeSkills,
      resumeBlob,
      `${item.title}\n${item.description}`
    );
    const queryRel = computeQueryRelevance(query, item.title, item.description);

    // Bayesian smoothing so 1/1 or 2/2 accidental skill matches NEVER inflate to 93%+
    const matchedCount = preScan.matchedSkills.length;
    const totalSkills = matchedCount + preScan.missingSkills.length;
    const smoothedSkillPct =
      totalSkills > 0 ? Math.round(((matchedCount + 1.2) / (totalSkills + 3.2)) * 100) : 45;
    const coreHitBonus = preScan.matchedSkills.filter((s) =>
      archetype.coreSkills.some((cs) => cs.toLowerCase() === s.toLowerCase())
    ).length * 4;

    const matchEstimate = Math.max(
      28,
      Math.min(97, Math.round(smoothedSkillPct * 0.58 + queryRel * 24 + Math.max(0, domainFit.bonus) * 0.75 + Math.min(16, coreHitBonus)))
    );

    // Recency bonus: fresher jobs have much higher recruiter reply rates!
    const recencyBonus =
      postedDaysAgo === null
        ? 0
        : postedDaysAgo <= 3
          ? 12
          : postedDaysAgo <= 7
            ? 8
            : postedDaysAgo <= 14
              ? 4
              : postedDaysAgo > 45
                ? -8
                : 0;

    const geoBonus =
      trust.eligibility === 'latam_brazil_friendly'
        ? 8
        : trust.eligibility === 'global_remote' || trust.eligibility === 'brazil_only'
          ? 4
          : 0;

    const rankScore = matchEstimate * 0.62 + trust.trustScore * 0.25 + domainFit.bonus + recencyBonus + geoBonus;

    const cleanDesc = stripHtml(item.description);
    const shortSummary =
      cleanDesc.length > 300
        ? `${cleanDesc.slice(0, 300).trim()}...`
        : cleanDesc || `${item.title} @ ${item.company} (${item.location})`;

    const recencyText =
      postedDaysAgo === null
        ? ''
        : postedDaysAgo === 0
          ? ' · postada hoje'
          : postedDaysAgo === 1
            ? ' · há 1 dia'
            : ` · há ${postedDaysAgo} dias`;

    const whyItFits =
      preScan.matchedSkills.length > 0
        ? `${domainFit.label} (~${matchEstimate}%): compatível com ${preScan.matchedSkills.slice(0, 5).join(', ')}${recencyText}.`
        : `${domainFit.label} alinhada ao seu perfil via ${item.sourceName}${recencyText}.`;

    scoredLeads.push({
      rankScore,
      lead: {
        id: `live-${i}-${normUrl.slice(-10).replace(/[^a-z0-9]/gi, '')}`,
        title: item.title,
        company: item.company,
        location: item.location,
        salary: item.salary,
        atsType: item.atsType,
        language: item.language,
        url: item.url,
        summary: shortSummary,
        fullDescription: cleanDesc,
        whyItFits,
        matchedSkills: preScan.matchedSkills.slice(0, 8),
        matchEstimate,
        trustScore: trust.trustScore,
        trustVerdict: trust.verdict,
        eligibility: trust.eligibility,
        isEligibleForBrazil: trust.isEligibleForBrazil,
        positiveSignals: trust.positiveSignals,
        redFlags: trust.redFlags,
        publishedAt: item.publishedAt,
        postedDaysAgo,
        domainFitLabel: domainFit.label,
        sourceName: item.sourceName,
        applicationChannel: 'form_link',
      },
    });
  }

  scoredLeads.sort((a, b) => b.rankScore - a.rankScore);
  const diversified = diversifyByCompany(scoredLeads, 3);
  const totalMatched = diversified.length;
  const startIdx = (page - 1) * pageSize;
  const pageJobs = diversified.slice(startIdx, startIdx + pageSize).map((x) => x.lead);
  const hasMore = startIdx + pageSize < totalMatched;

  const uniqueSources = Array.from(
    new Map(
      pageJobs.map((j) => {
        let origin = j.url;
        try {
          origin = new URL(j.url).origin;
        } catch {
          // Keep raw
        }
        return [j.sourceName || origin, { title: j.sourceName || j.company, uri: origin }];
      })
    ).values()
  );

  return {
    jobs: pageJobs,
    sources: uniqueSources,
    page,
    pageSize,
    totalMatched,
    hasMore,
    candidateProfileSummary: archetype.summaryLabel,
    searchNote: `Perfil detectado: ${archetype.summaryLabel}. Varredura ao vivo em ${sourcesQueried} ecossistemas (${rawPool.length} vagas analisadas · ${totalMatched} aderentes ao seu perfil · exibindo ${pageJobs.length} na página ${page} · ${filteredIrrelevantDomain} fora de área filtradas · ${filteredUsOnly} US/EU-Only ocultadas${filteredAlreadyApplied > 0 ? ` · ${filteredAlreadyApplied} já aplicadas ocultadas` : ''} · ${blockedScams} suspeitas bloqueadas).`,
    stats: {
      scannedTotal: rawPool.length,
      blockedScams,
      filteredUsOnly,
      filteredIrrelevantDomain,
      filteredAlreadyApplied,
      sourcesQueried,
    },
  };
}
