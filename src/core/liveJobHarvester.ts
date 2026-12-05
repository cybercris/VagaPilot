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
  limit?: number;
}

export interface HarvestJobsResult {
  jobs: ExploredJobLead[];
  sources: Array<{ title: string; uri: string }>;
  searchNote: string;
  stats: {
    scannedTotal: number;
    blockedScams: number;
    filteredUsOnly: number;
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

const HARVEST_CACHE = new Map<string, { savedAt: number; items: RawHarvestedJob[] }>();
const HARVEST_CACHE_TTL_MS = 5 * 60 * 1000;

function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div|h1|h2|h3|h4)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchJsonSafe<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'VagaPilot/3.0 Personal Job Hunter',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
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
  return /\b(engineer|developer|desenvolvedor|programador|software|front.?end|back.?end|full.?stack|tech\s*lead|architect|arquiteto|react|node|typescript|javascript|python|java|golang|devops|sre|platform|mobile|qa|staff|principal|web)\b/i.test(
    title
  );
}

async function fetchRemotive(query: string): Promise<RawHarvestedJob[]> {
  const q = encodeURIComponent(query.split(/\s+/).slice(0, 2).join(' '));
  const data = await fetchJsonSafe<{
    jobs?: Array<{
      title?: string;
      company_name?: string;
      candidate_required_location?: string;
      salary?: string;
      url?: string;
      description?: string;
      publication_date?: string;
    }>;
  }>(`https://remotive.com/api/remote-jobs?category=software-dev&limit=35&search=${q}`);

  // Fallback without narrow search if filtered query returns too few
  let raw = data?.jobs || [];
  if (raw.length < 6) {
    const broad = await fetchJsonSafe<{ jobs?: typeof raw }>(
      'https://remotive.com/api/remote-jobs?category=software-dev&limit=35'
    );
    if (broad?.jobs?.length) raw = [...raw, ...broad.jobs];
  }

  return raw
    .filter((j) => j.title && j.url && looksLikeTechRole(j.title))
    .slice(0, 30)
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
  }>('https://jobicy.com/api/v2/remote-jobs?count=30&industry=dev');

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

async function fetchGupyBrazil(query: string): Promise<RawHarvestedJob[]> {
  const terms = [
    query.trim() || 'Desenvolvedor Full Stack',
    'Desenvolvedor React Node',
  ];
  const out: RawHarvestedJob[] = [];
  for (const term of Array.from(new Set(terms)).slice(0, 2)) {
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
      `https://portal.api.gupy.io/api/v1/jobs?jobName=${encodeURIComponent(term)}&isRemoteWork=true&limit=18`,
      7500
    );
    for (const j of data?.data || []) {
      if (!j.name || !j.jobUrl || !looksLikeTechRole(j.name)) continue;
      const loc = j.isRemoteWork
        ? `Remoto · Brasil${j.city ? ` (${j.city}${j.state ? `, ${j.state}` : ''})` : ''}`
        : [j.city, j.state, 'Brasil'].filter(Boolean).join(', ') || 'Brasil';
      out.push({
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
  }
  return out;
}

const CURATED_GREENHOUSE_BOARDS: Array<{ slug: string; company: string; isBrazil?: boolean }> = [
  { slug: 'gitlab', company: 'GitLab' },
  { slug: 'cloudflare', company: 'Cloudflare' },
  { slug: 'brex', company: 'Brex' },
  { slug: 'twilio', company: 'Twilio' },
  { slug: 'nubank', company: 'Nubank', isBrazil: true },
  { slug: 'vtex', company: 'VTEX', isBrazil: true },
  { slug: 'wellhub', company: 'Wellhub (Gympass)', isBrazil: true },
  { slug: 'loadsmart', company: 'Loadsmart' },
];

const CURATED_ASHBY_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'supabase', company: 'Supabase' },
  { slug: 'posthog', company: 'PostHog' },
  { slug: 'linear', company: 'Linear' },
  { slug: 'deel', company: 'Deel' },
  { slug: 'retool', company: 'Retool' },
];

const CURATED_LEVER_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'spotify', company: 'Spotify' },
  { slug: 'palantir', company: 'Palantir' },
  { slug: 'ro', company: 'Ro' },
];

const CURATED_WORKABLE_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'n8n', company: 'n8n' },
  { slug: 'prisma', company: 'Prisma' },
  { slug: 'safetywing', company: 'SafetyWing' },
  { slug: 'kinsta', company: 'Kinsta' },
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
          content?: string;
        }>;
      }>(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`, 7500);

      return (data?.jobs || [])
        .filter((j) => j.title && j.absolute_url && looksLikeTechRole(j.title))
        .slice(0, 8)
        .map((j) => ({
          title: String(j.title).trim(),
          company: b.company,
          location: String(j.location?.name || (b.isBrazil ? 'Brazil / Remote' : 'Remote')).trim(),
          salary: 'Not specified',
          atsType: 'Greenhouse' as AtsPlatform,
          language: (b.isBrazil && /desenvolvedor|engenheiro|vaga/i.test(`${j.title} ${j.content || ''}`)
            ? 'pt-BR'
            : 'en') as JobLanguage,
          url: String(j.absolute_url).trim(),
          description: stripHtml(j.content || j.title || '').slice(0, 5000),
          publishedAt: j.updated_at,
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
        .slice(0, 6)
        .map((j) => ({
          title: String(j.title).trim(),
          company: b.company,
          location: String(j.location || (j.isRemote ? 'Remote' : 'Unspecified')).trim(),
          salary: 'Not specified',
          atsType: 'Ashby' as AtsPlatform,
          language: 'en' as JobLanguage,
          url: String(j.applyUrl || j.jobUrl).trim(),
          description: String(j.descriptionPlain || j.title || '').slice(0, 5000),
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
        .slice(0, 5)
        .map((j) => ({
          title: String(j.text).trim(),
          company: b.company,
          location: String(j.categories?.location || 'Remote').trim(),
          salary: 'Not specified',
          atsType: 'Lever' as AtsPlatform,
          language: 'en' as JobLanguage,
          url: String(j.applyUrl || `${j.hostedUrl}/apply`).trim(),
          description: String(j.descriptionPlain || j.text || '').slice(0, 5000),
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
        .slice(0, 5)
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
    .filter((tok) => tok.length >= 2 && !['senior', 'engineer', 'developer', 'remote', 'remoto', 'vaga', 'and', 'or'].includes(tok));
  if (tokens.length === 0) return 0.6;
  const hayTitle = title.toLowerCase();
  const hayDesc = desc.toLowerCase();
  let hits = 0;
  for (const tok of tokens) {
    if (hayTitle.includes(tok)) hits += 1.5;
    else if (hayDesc.includes(tok)) hits += 0.8;
  }
  return Math.min(1, hits / Math.max(1, tokens.length));
}

/**
 * Harvests LIVE, active, non-expired developer jobs across multiple official ATS APIs
 * (Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive, Jobicy), scores them
 * against the active CV, and filters out scams and US-only restrictions.
 */
export async function harvestLiveVerifiedJobs(
  options: HarvestJobsOptions
): Promise<HarvestJobsResult> {
  const query = String(options.query || options.resume.basics?.headline || 'Senior Full-Stack React Node').trim();
  const market = options.market || 'Both';
  const workMode = options.workMode || 'Remote';
  const onlyBrazilEligible = options.onlyBrazilEligible !== false;
  const blockHighRiskScams = options.blockHighRiskScams !== false;
  const limit = Math.max(6, Math.min(40, options.limit || 24));

  const cacheKey = `${market}::${query.toLowerCase().slice(0, 40)}`;
  const cached = HARVEST_CACHE.get(cacheKey);
  let rawPool: RawHarvestedJob[] = [];
  let sourcesQueried = 0;

  if (cached && Date.now() - cached.savedAt < HARVEST_CACHE_TTL_MS) {
    rawPool = cached.items;
    sourcesQueried = 7;
  } else {
    const fetchers: Array<Promise<RawHarvestedJob[]>> = [];
    if (market === 'Both' || market === 'International') {
      fetchers.push(
        fetchRemotive(query),
        fetchJobicy(),
        fetchAshbyBoards(),
        fetchLeverBoards(),
        fetchWorkableBoards()
      );
    }
    fetchers.push(fetchGreenhouseBoards(market));
    if (market === 'Both' || market === 'Brazil') {
      fetchers.push(fetchGupyBrazil(query));
    }
    sourcesQueried = fetchers.length;
    const batches = await Promise.all(fetchers);
    rawPool = batches.flat();
    HARVEST_CACHE.set(cacheKey, { savedAt: Date.now(), items: rawPool });
  }

  const resumeBlob = [
    options.resume.basics?.headline || '',
    options.resume.summary || '',
    ...(options.resume.experiences || []).map((e) => `${e.role} ${(e.bullets || []).join(' ')}`),
  ].join(' ');
  const resumeSkills = options.resume.skills || [];

  const seenUrls = new Set<string>();
  let blockedScams = 0;
  let filteredUsOnly = 0;
  const scoredLeads: Array<{ lead: ExploredJobLead; rankScore: number }> = [];

  for (let i = 0; i < rawPool.length; i += 1) {
    const item = rawPool[i];
    const normUrl = item.url.split('#')[0].split('?utm_')[0].replace(/\/+$/, '');
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    if (workMode === 'Remote' && /on-?site|presencial/i.test(item.location) && !/remote|remoto|hybrid|h[íi]brido/i.test(item.location)) {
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

    if (market === 'Brazil' && trust.eligibility !== 'brazil_only' && trust.eligibility !== 'latam_brazil_friendly' && item.language !== 'pt-BR') {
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
    const hasSkillSignal = preScan.matchedSkills.length + preScan.missingSkills.length > 0;
    const matchEstimate = hasSkillSignal
      ? Math.max(25, Math.min(98, Math.round(preScan.estimatedSkillsPercent * 0.65 + queryRel * 35)))
      : Math.max(40, Math.min(85, Math.round(45 + queryRel * 40)));

    // Boost Brazil/LATAM friendly international roles slightly
    const geoBonus =
      trust.eligibility === 'latam_brazil_friendly'
        ? 8
        : trust.eligibility === 'global_remote' || trust.eligibility === 'brazil_only'
          ? 4
          : 0;
    const rankScore = matchEstimate * 0.65 + trust.trustScore * 0.35 + geoBonus;

    const shortSummary =
      item.description.length > 320
        ? `${item.description.slice(0, 320).trim()}...`
        : item.description || `${item.title} @ ${item.company} (${item.location})`;

    const whyItFits =
      preScan.matchedSkills.length > 0
        ? `Match estimado ~${matchEstimate}%: compatível com ${preScan.matchedSkills.slice(0, 5).join(', ')} no seu CV.`
        : `Alinhada ao cargo buscado ("${query}") via ${item.sourceName}.`;

    scoredLeads.push({
      rankScore,
      lead: {
        id: `live-${Date.now()}-${i}`,
        title: item.title,
        company: item.company,
        location: item.location,
        salary: item.salary,
        atsType: item.atsType,
        language: item.language,
        url: item.url,
        summary: shortSummary,
        fullDescription: item.description,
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
        sourceName: item.sourceName,
      },
    });
  }

  scoredLeads.sort((a, b) => b.rankScore - a.rankScore);
  const topJobs = scoredLeads.slice(0, limit).map((x) => x.lead);

  const uniqueSources = Array.from(
    new Map(
      topJobs.map((j) => {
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
    jobs: topJobs,
    sources: uniqueSources,
    searchNote: `Varredura ao vivo concluída em ${sourcesQueried} fontes oficiais (${rawPool.length} vagas analisadas · ${topJobs.length} válidas exibidas · ${filteredUsOnly} restritas a US/EU ocultadas · ${blockedScams} suspeitas bloqueadas).`,
    stats: {
      scannedTotal: rawPool.length,
      blockedScams,
      filteredUsOnly,
      sourcesQueried,
    },
  };
}
