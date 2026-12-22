import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { computeInstantLocalPreScan } from './scoring';
import { evaluateJobTrust } from './scamDetector';
import {
  analyzeCandidateProfile,
  computePostedDaysAgo,
  decodeHtmlEntities,
  evaluateDomainAlignment,
  stripHtml,
  type HarvestJobsResult,
} from './liveJobHarvester';
import { assertWithinTokenBudget, recordGeminiUsage } from './tokenTracker';
import { isUrlFromSources } from './llm/claudeProvider';
import { linkedInActivityDate, type RawLinkedInPost } from './linkedinPostTriage';
import type {
  AtsPlatform,
  ExploredJobLead,
  JobLanguage,
  LinkedInApplicationChannel,
  ResumeProfile,
} from './types';

/**
 * Which engine runs the live web search (Gemini Google grounding or Claude web_search).
 * Built server-side (`src/core/llm/webSearchRouting.ts`); the Claude runner already enforces the
 * monthly USD cap and records spend.
 */
export interface WebSearchRouting {
  provider: 'gemini' | 'claude';
  autoFallback: boolean;
  claude?: (prompt: string) => Promise<{ text: string; sourceUrls: string[]; model: string }>;
}

/** Quota / rate-limit / timeout errors are the ones worth retrying on the other provider. */
export function isRetryableProviderError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /429|quota|RESOURCE_EXHAUSTED|rate.?limit|overloaded|529|timeout|timed out|AbortError|503/i.test(msg);
}

export interface HuntOrganicLinkedInOptions {
  resume: ResumeProfile;
  query?: string;
  market?: 'Both' | 'International' | 'Brazil';
  maxDaysOld?: number; // defaults to 7
  includeRecruiterPosts?: boolean;
  ai?: GoogleGenAI;
  fastModel?: string;
  webSearch?: WebSearchRouting;
}

interface RawOrganicLead {
  title: string;
  company: string;
  location: string;
  salary: string;
  url: string;
  applyUrl?: string;
  /** Original LinkedIn post URL (Channel B), kept apart from the apply link. */
  postUrl?: string;
  recruiterEmail?: string;
  description: string;
  publishedAt?: string;
  language: JobLanguage;
  sourceName: string;
}

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

function extractRecruiterEmail(text: string): string {
  const matches = String(text || '').match(EMAIL_REGEX) || [];
  for (const m of matches) {
    const lower = m.toLowerCase();
    if (
      lower.includes('example.com') ||
      lower.includes('noreply') ||
      lower.includes('no-reply') ||
      lower.includes('privacy@') ||
      lower.includes('legal@') ||
      lower.includes('support@linkedin') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg')
    ) {
      continue;
    }
    return lower;
  }
  return '';
}

function detectAtsFromUrl(url: string): AtsPlatform {
  const u = url.toLowerCase();
  if (u.includes('ashbyhq.com')) return 'Ashby';
  if (u.includes('greenhouse.io')) return 'Greenhouse';
  if (u.includes('lever.co')) return 'Lever';
  if (u.includes('gupy.io')) return 'Gupy';
  if (u.includes('workday')) return 'Workday';
  if (u.includes('linkedin.com')) return 'LinkedIn';
  return 'Other';
}

async function fetchTextSafe(url: string, timeoutMs = 7000): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,pt-BR;q=0.8',
      },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractDirectApplyUrlFromLinkedInHtml(html: string): string {
  // LinkedIn guest job posting embeds external apply link inside applyUrl code tag or href
  const codeMatch = html.match(/id="applyUrl"[^>]*><!--"(https?:\/\/[^"]+)"-->/i);
  if (codeMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(decodeHtmlEntities(codeMatch[1]));
      const u = new URL(decoded);
      const inner = u.searchParams.get('url');
      if (inner && /^https?:\/\//i.test(inner)) return inner;
      return decoded;
    } catch {
      return codeMatch[1];
    }
  }
  const atsMatch = html.match(
    /https?:\/\/(?:boards\.greenhouse\.io|job-boards\.greenhouse\.io|jobs\.ashbyhq\.com|jobs\.lever\.co|apply\.workable\.com|[a-z0-9-]+\.gupy\.io)[^\s"'<>]+/i
  );
  return atsMatch ? decodeHtmlEntities(atsMatch[0]) : '';
}

/**
 * Channel A (0 AI tokens): Queries LinkedIn's public Guest Jobs API filtered strictly to
 * recent postings (`f_TPR=r604800` = last 7 days) + Remote (`f_WT=2`) and enriches top cards
 * with full description, external ATS form URL, and any embedded recruiter email.
 */
async function fetchLinkedInGuestRecentJobs(
  keywords: string,
  market: 'Both' | 'International' | 'Brazil',
  maxDaysOld: number
): Promise<RawOrganicLead[]> {
  const secondsWindow = Math.max(86400, Math.min(30, maxDaysOld) * 86400);
  // Keep LinkedIn guest keyword query concise (2 high-signal terms) — 4+ word queries often return 0 cards!
  const compactTokens = keywords
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^(senior|s[êe]nior|engineer|developer|remote|remoto|and|or)$/i.test(w))
    .slice(0, 2);
  const compactKw = compactTokens.length > 0 ? compactTokens.join(' ') : 'Frontend React';

  const searches: Array<{ kw: string; loc: string; lang: JobLanguage }> = [];
  if (market === 'Both' || market === 'Brazil') {
    searches.push({ kw: compactKw, loc: 'Brazil', lang: 'pt-BR' });
  }
  if (market === 'Both' || market === 'International') {
    searches.push({ kw: `${compactKw} Remote`, loc: 'Latin America', lang: 'en' });
  }

  const cardPool: Array<{
    jobId: string;
    title: string;
    company: string;
    location: string;
    url: string;
    publishedAt?: string;
    lang: JobLanguage;
  }> = [];

  await Promise.all(
    searches.map(async ({ kw, loc, lang }) => {
      const url =
        `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search` +
        `?keywords=${encodeURIComponent(kw)}&location=${encodeURIComponent(loc)}` +
        `&f_TPR=r${secondsWindow}&f_WT=2&start=0`;
      const html = await fetchTextSafe(url, 7500);
      if (!html) return;

      const blocks = html.split(/<li[\s>]/i).slice(1);
      for (const blk of blocks) {
        const urnMatch = blk.match(/jobPosting:(\d+)/);
        const linkMatch = blk.match(/href="(https:\/\/[^"]*linkedin\.com\/jobs\/view\/[^"]+)"/i);
        const titleMatch = blk.match(/base-search-card__title[^>]*>([\s\S]*?)<\/h3>/i);
        const compMatch = blk.match(/base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/i);
        const locMatch = blk.match(/job-search-card__location[^>]*>([\s\S]*?)<\/span>/i);
        const dateMatch = blk.match(/datetime="(\d{4}-\d{2}-\d{2})"/i);

        const jobId = urnMatch?.[1] || (linkMatch?.[1]?.match(/-(\d{7,})/)?.[1] ?? '');
        const title = stripHtml(titleMatch?.[1] || '');
        const company = stripHtml(compMatch?.[1] || '');
        const location = stripHtml(locMatch?.[1] || loc);
        if (!jobId || !title) continue;

        cardPool.push({
          jobId,
          title,
          company: company || 'Empresa LinkedIn',
          location,
          url: `https://www.linkedin.com/jobs/view/${jobId}/`,
          publishedAt: dateMatch?.[1] ? `${dateMatch[1]}T12:00:00Z` : new Date().toISOString(),
          lang,
        });
      }
    })
  );

  // Deduplicate by jobId and enrich top 12 in parallel for description, recruiter email, and direct ATS URL
  const uniqueCards = Array.from(new Map(cardPool.map((c) => [c.jobId, c])).values()).slice(0, 12);

  const enriched = await Promise.all(
    uniqueCards.map(async (card): Promise<RawOrganicLead> => {
      const detailHtml = await fetchTextSafe(
        `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${card.jobId}`,
        6500
      );
      let description = `${card.title} at ${card.company} (${card.location}).`;
      let applyUrl = '';
      let recruiterEmail = '';
      let language: JobLanguage = card.lang;

      if (detailHtml) {
        const descBlock =
          detailHtml.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/i)?.[1] || detailHtml;
        const clean = stripHtml(descBlock).slice(0, 4500);
        if (clean.length > 80) description = clean;
        applyUrl = extractDirectApplyUrlFromLinkedInHtml(detailHtml);
        recruiterEmail = extractRecruiterEmail(description);
        if (/\b(requisitos|responsabilidades|benef[íi]cios|candidatar|experi[êe]ncia|vaga)\b/i.test(description)) {
          language = 'pt-BR';
        } else {
          language = 'en';
        }
      }

      return {
        title: card.title,
        company: card.company,
        location: card.location,
        salary: 'Not specified',
        url: applyUrl || card.url,
        applyUrl: applyUrl || undefined,
        recruiterEmail: recruiterEmail || undefined,
        description,
        publishedAt: card.publishedAt,
        language,
        sourceName: applyUrl
          ? `LinkedIn Orgânico → ${detectAtsFromUrl(applyUrl)}`
          : 'LinkedIn Orgânico (≤7d)',
      };
    })
  );

  return enriched;
}

/**
 * Channel B (live web search: Gemini Google grounding or Claude web_search): Hunts organic LinkedIn hiring posts from the past 7 days
 * where recruiters/hiring managers directly share an application email or ATS form link.
 */
async function fetchOrganicLinkedInRecruiterPosts(params: {
  ai?: GoogleGenAI;
  model: string;
  query: string;
  market: 'Both' | 'International' | 'Brazil';
  coreSkills: string[];
  maxDaysOld: number;
  onError?: (message: string) => void;
  webSearch?: WebSearchRouting;
}): Promise<RawOrganicLead[]> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const marketText =
    params.market === 'Brazil'
      ? 'Brazil remote (CLT/PJ, Portuguese or English)'
      : params.market === 'International'
        ? 'Remote Worldwide or Remote LATAM / Brazil eligible (USD/EUR)'
        : 'Brazil remote AND International Remote LATAM/Worldwide (USD/EUR)';

  const prompt = `Today is ${todayIso}. Search the live web for REAL, RECENT (posted within the last ${params.maxDaysOld} days) organic LinkedIn hiring posts (site:linkedin.com/posts OR site:linkedin.com/feed/update OR recent tech recruiter job announcements) matching a "${params.query}" developer (${params.coreSkills.join(', ')}).
Target market: ${marketText}.
RULES:
1. Prioritize posts that explicitly include either a recruiter corporate email address OR a direct application form URL (Greenhouse, Ashby, Lever, Workable, Gupy, company careers).
2. NEVER invent URLs, emails, or companies. Only return items actually grounded in live search results from the last ${params.maxDaysOld} days.
3. Exclude scams, unpaid tests, crypto schemes, and strictly US/EU-only residency jobs.
4. Return ONLY a valid JSON block wrapped in \`\`\`json ... \`\`\` matching this exact shape (no markdown prose outside the JSON):
\`\`\`json
{
  "leads": [
    {
      "title": "Senior Frontend Engineer",
      "company": "Company Name",
      "location": "Remote - LATAM / Brazil",
      "salary": "Not specified",
      "postUrl": "https://www.linkedin.com/posts/...",
      "applyUrl": "https://boards.greenhouse.io/...",
      "recruiterEmail": "recruiter@company.com",
      "publishedAt": "${todayIso}",
      "language": "en",
      "description": "Concise factual summary of stack & role"
    }
  ]
}
\`\`\``;

  const parseLeads = (rawText: string): RawOrganicLead[] => {
    const fence = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fence ? fence[1].trim() : rawText;
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    const jsonStr = startObj >= 0 && endObj > startObj ? candidate.slice(startObj, endObj + 1) : '{"leads":[]}';
    const parsed = JSON.parse(jsonStr) as {
      leads?: Array<{
        title?: string;
        company?: string;
        location?: string;
        salary?: string;
        postUrl?: string;
        applyUrl?: string;
        recruiterEmail?: string;
        publishedAt?: string;
        language?: JobLanguage;
        description?: string;
      }>;
    };

    return (parsed.leads || [])
      .filter((l) => l.title && (l.postUrl || l.applyUrl || l.recruiterEmail))
      .map((l): RawOrganicLead => {
        const email = extractRecruiterEmail(l.recruiterEmail || l.description || '');
        const applyUrl = l.applyUrl && /^https?:\/\//i.test(l.applyUrl) ? l.applyUrl.trim() : '';
        const postUrl = l.postUrl && /^https?:\/\//i.test(l.postUrl) ? l.postUrl.trim() : '';
        return {
          title: String(l.title).trim(),
          company: String(l.company || 'Recrutador LinkedIn').trim(),
          location: String(l.location || 'Remote / LATAM').trim(),
          salary: String(l.salary || 'Not specified').trim() || 'Not specified',
          url: applyUrl || postUrl || 'https://www.linkedin.com/jobs/',
          applyUrl: applyUrl || undefined,
          postUrl: postUrl || undefined,
          recruiterEmail: email || undefined,
          description: stripHtml(l.description || ''),
          // Prefer the date encoded in the LinkedIn URL over the model's claim.
          publishedAt: (linkedInActivityDate(postUrl) || '').slice(0, 10) || l.publishedAt || todayIso,
          language: l.language === 'pt-BR' ? 'pt-BR' : 'en',
          sourceName: email ? 'Post Orgânico LinkedIn (E-mail)' : 'Post Orgânico LinkedIn (Link)',
        };
      })
      .filter((lead) => {
        const t = Date.parse(lead.publishedAt || '');
        return !Number.isFinite(t) || Date.now() - t <= (params.maxDaysOld + 1) * 86_400_000;
      });
  };

  const runGemini = async (): Promise<RawOrganicLead[]> => {
    if (!params.ai) throw new Error('Gemini indisponível (sem chave).');
    assertWithinTokenBudget();
    // Note: Gemini googleSearch tool cannot be combined with responseMimeType: 'application/json'; parse JSON fence safely.
    const resp = await params.ai.models.generateContent({
      model: params.model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        tools: [{ googleSearch: {} }],
        abortSignal: AbortSignal.timeout(8_500),
      },
    });

    recordGeminiUsage({
      model: params.model,
      usageMetadata: resp.usageMetadata,
      fallbackAction: {
        actionKey: 'linkedin_organic',
        actionLabel: 'Caçador LinkedIn Orgânico (≤7 dias)',
      },
    });
    return parseLeads((resp.text || '').trim());
  };

  const runClaude = async (): Promise<RawOrganicLead[]> => {
    const claude = params.webSearch?.claude;
    if (!claude) throw new Error('Claude indisponível (sem chave ou limite mensal atingido).');
    const result = await claude(prompt);
    // Anti-fabrication: keep only links Claude actually received from a web_search result.
    return parseLeads(result.text.trim())
      .map((lead): RawOrganicLead | null => {
        const postOk = isUrlFromSources(lead.postUrl, result.sourceUrls);
        const applyOk = isUrlFromSources(lead.applyUrl, result.sourceUrls);
        if (!postOk && !applyOk) return null;
        const postUrl = postOk ? lead.postUrl : undefined;
        const applyUrl = applyOk ? lead.applyUrl : undefined;
        return { ...lead, postUrl, applyUrl, url: applyUrl || postUrl || lead.url };
      })
      .filter((lead): lead is RawOrganicLead => lead !== null);
  };

  const routing = params.webSearch;
  const claudeAvailable = Boolean(routing?.claude);
  const order: Array<'gemini' | 'claude'> =
    routing?.provider === 'claude' && claudeAvailable ? ['claude', 'gemini'] : ['gemini', 'claude'];
  const errors: string[] = [];
  for (let i = 0; i < order.length; i += 1) {
    const engine = order[i];
    if (engine === 'gemini' && !params.ai) continue;
    if (engine === 'claude' && !claudeAvailable) continue;
    // The second engine only runs when allowed: auto-fallback on, and either the first failed with
    // a retryable error or the first engine was unavailable.
    if (errors.length > 0 && !routing?.autoFallback) break;
    try {
      return engine === 'claude' ? await runClaude() : await runGemini();
    } catch (err) {
      const message = `${engine}: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`;
      errors.push(message);
      if (!isRetryableProviderError(err)) break;
    }
  }
  if (errors.length) params.onError?.(errors.join(' | '));
  return [];
}

/**
 * L3(a): grounded public search for recent LinkedIn hiring posts (no LinkedIn login), returned as
 * raw posts for the deterministic triage in `linkedinPostTriage.ts`. Only posts with a real post URL,
 * apply link or recruiter email survive (the model is told never to invent them).
 */
export async function huntLinkedInPostsForTriage(params: {
  ai?: GoogleGenAI;
  webSearch?: WebSearchRouting;
  resume: ResumeProfile;
  query: string;
  maxDaysOld?: number;
  market?: 'Both' | 'International' | 'Brazil';
  model?: string;
  /** Called when the grounded search fails (quota, timeout), so callers can report it honestly. */
  onError?: (message: string) => void;
}): Promise<RawLinkedInPost[]> {
  const archetype = analyzeCandidateProfile(params.resume);
  const leads = await fetchOrganicLinkedInRecruiterPosts({
    ai: params.ai,
    model: params.model || 'gemini-3.1-flash-lite',
    query: params.query,
    market: params.market || 'Both',
    coreSkills: archetype.coreSkills,
    maxDaysOld: Math.max(1, Math.min(21, params.maxDaysOld || 7)),
    onError: params.onError,
    webSearch: params.webSearch,
  });
  return leads
    .filter((l) => l.postUrl || l.applyUrl || l.recruiterEmail)
    .map((l) => ({
      text: [
        `${l.title} — ${l.company} (${l.location})`,
        l.description,
        l.recruiterEmail ? `E-mail: ${l.recruiterEmail}` : '',
        l.applyUrl ? `Candidatura: ${l.applyUrl}` : '',
        'Vaga encontrada via busca pública (hiring).',
      ]
        .filter(Boolean)
        .join('\n'),
      url: l.postUrl || l.applyUrl,
      postedAt: l.publishedAt,
      links: l.applyUrl ? [l.applyUrl] : [],
    }));
}

export async function huntOrganicLinkedInJobs(
  opts: HuntOrganicLinkedInOptions
): Promise<HarvestJobsResult> {
  const archetype = analyzeCandidateProfile(opts.resume);
  const maxDaysOld = Math.max(1, Math.min(30, opts.maxDaysOld || 7));
  const market = opts.market || 'Both';
  const query = String(
    opts.query ||
      (archetype.primaryDomain === 'frontend'
        ? 'Frontend Engineer React TypeScript'
        : 'Full Stack Engineer React Node TypeScript')
  ).trim();

  const tasks: Array<Promise<RawOrganicLead[]>> = [
    fetchLinkedInGuestRecentJobs(query, market, maxDaysOld),
  ];
  if (opts.includeRecruiterPosts !== false && (opts.ai || opts.webSearch?.claude)) {
    tasks.push(
      fetchOrganicLinkedInRecruiterPosts({
        ai: opts.ai,
        model: opts.fastModel || 'gemini-3.1-flash-lite',
        query,
        market,
        coreSkills: archetype.coreSkills,
        maxDaysOld,
        webSearch: opts.webSearch,
      })
    );
  }

  const batches = await Promise.all(tasks);
  const rawPool = batches.flat();

  const resumeBlob = [
    opts.resume.basics?.headline || '',
    opts.resume.summary || '',
    ...(opts.resume.experiences || []).map((e) => `${e.role} ${(e.bullets || []).join(' ')}`),
  ].join(' ');
  const resumeSkills = opts.resume.skills || [];

  const seen = new Set<string>();
  let blockedScams = 0;
  let filteredUsOnly = 0;
  let filteredIrrelevantDomain = 0;
  const scored: Array<{ lead: ExploredJobLead; rankScore: number }> = [];

  for (let i = 0; i < rawPool.length; i += 1) {
    const item = rawPool[i];
    const dedupKey = `${item.title.toLowerCase()}::${item.company.toLowerCase()}::${item.recruiterEmail || item.url}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const domainFit = evaluateDomainAlignment(archetype, item.title, item.description);
    if (!domainFit.allowed) {
      filteredIrrelevantDomain += 1;
      continue;
    }

    const trust = evaluateJobTrust({
      title: item.title,
      company: item.company,
      url: item.url,
      recruiterEmail: item.recruiterEmail,
      location: item.location,
      salary: item.salary,
      description: item.description,
      publishedAt: item.publishedAt,
      sourceVerified: item.url.includes('linkedin.com') || Boolean(item.applyUrl),
    });

    if (trust.verdict === 'high_risk') {
      blockedScams += 1;
      continue;
    }
    if (!trust.isEligibleForBrazil) {
      filteredUsOnly += 1;
      continue;
    }

    const preScan = computeInstantLocalPreScan(
      resumeSkills,
      resumeBlob,
      `${item.title}\n${item.description}`
    );
    const matchedCount = preScan.matchedSkills.length;
    const totalSkills = matchedCount + preScan.missingSkills.length;
    const smoothedPct =
      totalSkills > 0 ? Math.round(((matchedCount + 1.2) / (totalSkills + 3.2)) * 100) : 55;
    const matchEstimate = Math.max(35, Math.min(96, Math.round(smoothedPct * 0.65 + Math.max(0, domainFit.bonus) * 1.1)));

    const hasEmail = Boolean(item.recruiterEmail);
    const hasExternalForm = Boolean(item.applyUrl && !item.applyUrl.includes('linkedin.com'));
    const channel: LinkedInApplicationChannel =
      hasEmail && hasExternalForm
        ? 'both'
        : hasEmail
          ? 'email'
          : hasExternalForm
            ? 'form_link'
            : 'form_link';

    const postedDaysAgo = computePostedDaysAgo(item.publishedAt);
    // Boost leads that have a direct recruiter email OR direct external ATS form (100% auto-applicable!)
    const actionabilityBonus = hasEmail ? 16 : hasExternalForm ? 14 : 0;
    const rankScore = matchEstimate * 0.6 + trust.trustScore * 0.25 + domainFit.bonus + actionabilityBonus;

    const channelLabel =
      channel === 'both'
        ? 'E-mail + Formulário ATS'
        : channel === 'email'
          ? `E-mail direto (${item.recruiterEmail})`
          : hasExternalForm
            ? `Formulário ${detectAtsFromUrl(item.applyUrl || item.url)}`
            : 'Vaga LinkedIn';

    scored.push({
      rankScore,
      lead: {
        id: `li-org-${Date.now()}-${i}`,
        title: item.title,
        company: item.company,
        location: item.location,
        salary: item.salary,
        atsType: detectAtsFromUrl(item.applyUrl || item.url),
        language: item.language,
        url: item.applyUrl || item.url,
        summary: item.description.slice(0, 300),
        fullDescription: item.description,
        whyItFits: `${domainFit.label} · ${channelLabel}${postedDaysAgo !== null ? ` · há ${postedDaysAgo}d` : ''}`,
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
        recruiterEmail: item.recruiterEmail,
        applicationChannel: channel,
      },
    });
  }

  scored.sort((a, b) => b.rankScore - a.rankScore);
  const jobs = scored.slice(0, 20).map((x) => x.lead);

  return {
    jobs,
    sources: [
      { title: 'LinkedIn Public Jobs (≤7d)', uri: 'https://www.linkedin.com/jobs/' },
      { title: 'LinkedIn Organic Posts Radar', uri: 'https://www.linkedin.com/feed/' },
    ],
    page: 1,
    pageSize: 20,
    totalMatched: jobs.length,
    hasMore: false,
    candidateProfileSummary: archetype.summaryLabel,
    searchNote: `LinkedIn Orgânico (últimos ${maxDaysOld} dias): ${rawPool.length} vagas/posts encontrados → ${jobs.length} aderentes ao seu perfil (${jobs.filter((j) => j.recruiterEmail).length} com e-mail direto · ${jobs.filter((j) => j.url && !j.url.includes('linkedin.com')).length} com formulário ATS direto · ${filteredUsOnly} US-only ocultadas · ${blockedScams} suspeitas bloqueadas).`,
    stats: {
      scannedTotal: rawPool.length,
      blockedScams,
      filteredUsOnly,
      filteredIrrelevantDomain,
      sourcesQueried: tasks.length,
    },
  };
}
