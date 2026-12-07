import type { AtsPlatform, JobLanguage } from './types';

export interface ExtractedJobPage {
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  description: string;
  sourceMethod: 'html_verbatim' | 'json_ld';
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

/**
 * Converts raw job posting HTML into clean, newline- and bullet-preserving verbatim text.
 * Preserves every <li> bullet and section heading (<h2>-<h4>) so downstream Match Analysis
 * captures 100% of Requirements & Responsibilities 1-to-1 instead of an LLM summary.
 */
export function htmlToVerbatimJobText(htmlFragment: string): string {
  const withoutScripts = String(htmlFragment || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '\n')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<form[\s\S]*?<\/form>/gi, '\n');

  const structured = withoutScripts
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|section|article|ul|ol|tr|table|h1|h2|h3|h4|h5|h6)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decodeHtmlEntities(structured)
    .replace(/\u2028|\u2029/g, '\n')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/^[ \t]*[-*•]\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function detectAtsFromUrl(url: string): AtsPlatform {
  const lower = String(url || '').toLowerCase();
  if (lower.includes('ashbyhq.com')) return 'Ashby';
  if (lower.includes('greenhouse.io') || lower.includes('gh_jid=')) return 'Greenhouse';
  if (lower.includes('lever.co')) return 'Lever';
  if (lower.includes('linkedin.com')) return 'LinkedIn';
  if (lower.includes('myworkdayjobs.com')) return 'Workday';
  if (lower.includes('gupy.io')) return 'Gupy';
  return 'Other';
}

function detectLanguage(text: string): JobLanguage {
  const ptHits = (
    text.match(
      /\b(requisitos|responsabilidades|diferenciais|experi[êe]ncia|vaga|conhecimento|desenvolvimento|candidatura|benef[íi]cios|trabalho|remoto|equipe|atribui[çc][õo]es)\b/gi
    ) || []
  ).length;
  return ptHits >= 3 ? 'pt-BR' : 'en';
}

function extractBalancedDivByClass(html: string, classRegex: RegExp): string {
  const openRx = /<div\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  let best = '';
  while ((m = openRx.exec(html)) !== null) {
    if (!classRegex.test(m[1])) continue;
    const startIdx = m.index + m[0].length;
    let depth = 1;
    const tagRx = /<\/?div\b[^>]*>/gi;
    tagRx.lastIndex = startIdx;
    let tm: RegExpExecArray | null;
    while ((tm = tagRx.exec(html)) !== null) {
      if (tm[0].startsWith('</')) depth -= 1;
      else depth += 1;
      if (depth === 0) {
        const inner = html.slice(startIdx, tm.index);
        if (inner.length > best.length) best = inner;
        break;
      }
    }
  }
  return best;
}

interface JsonLdJobPosting {
  title?: string;
  description?: string;
  hiringOrganization?: { name?: string };
  jobLocation?:
    | { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }
    | Array<{ address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }>;
  applicantLocationRequirements?: { name?: string } | Array<{ name?: string }>;
  jobLocationType?: string;
  baseSalary?: {
    currency?: string;
    value?: { minValue?: number; maxValue?: number; value?: number; unitText?: string };
  };
}

function parseJobPostingJsonLd(html: string): JsonLdJobPosting | null {
  const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of scripts) {
    const raw = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!/JobPosting/i.test(raw)) continue;
    try {
      const parsed = JSON.parse(raw);
      const candidates = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];
      const job = candidates.find(
        (c: Record<string, unknown>) =>
          c && (c['@type'] === 'JobPosting' || (Array.isArray(c['@type']) && c['@type'].includes('JobPosting')))
      );
      if (job) return job as JsonLdJobPosting;
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function formatJsonLdLocation(ld: JsonLdJobPosting | null): string {
  if (!ld) return '';
  const parts: string[] = [];
  if (ld.jobLocationType === 'TELECOMMUTE') parts.push('Remote');
  const locArr = Array.isArray(ld.jobLocation) ? ld.jobLocation : ld.jobLocation ? [ld.jobLocation] : [];
  for (const loc of locArr) {
    const addr = loc?.address;
    if (!addr) continue;
    const chunk = [addr.addressLocality, addr.addressRegion, addr.addressCountry]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(', ');
    if (chunk) parts.push(chunk);
  }
  if (parts.length === 0 && ld.applicantLocationRequirements) {
    const reqs = Array.isArray(ld.applicantLocationRequirements)
      ? ld.applicantLocationRequirements
      : [ld.applicantLocationRequirements];
    for (const r of reqs) {
      if (r?.name) parts.push(r.name);
    }
  }
  return Array.from(new Set(parts)).join(' · ').slice(0, 96);
}

function formatJsonLdSalary(ld: JsonLdJobPosting | null): string {
  const bs = ld?.baseSalary;
  if (!bs?.value) return '';
  const cur = bs.currency || 'USD';
  const { minValue, maxValue, value, unitText } = bs.value;
  if (minValue && maxValue) {
    return `${cur} ${minValue.toLocaleString('en-US')}–${maxValue.toLocaleString('en-US')}${unitText ? `/${unitText.toLowerCase()}` : ''}`;
  }
  if (value) {
    return `${cur} ${value.toLocaleString('en-US')}${unitText ? `/${unitText.toLowerCase()}` : ''}`;
  }
  return '';
}

/**
 * Deterministically extracts full verbatim job details from public job board HTML
 * (RemoteOK, Greenhouse, Ashby, Lever, Jobicy, Remotive, Gupy, Workable) with 0 AI tokens.
 * Returns null if the page is an empty JS shell / bot-walled so caller can fall back to Gemini urlContext.
 */
export function extractJobPostingFromHtml(html: string, url: string): ExtractedJobPage | null {
  if (!html || html.length < 300) return null;

  const ld = parseJobPostingJsonLd(html);
  const ldDesc = ld?.description ? htmlToVerbatimJobText(ld.description) : '';

  // Try richest dedicated job description containers (beats truncated JSON-LD on RemoteOK!)
  const containerPatterns: RegExp[] = [
    /\bclass=["'][^"']*\bmarkdown\b[^"']*["']/i,
    /\bid=["'](?:grnhse_app|job-description|content)["']/i,
    /\bclass=["'][^"']*\b(?:job-post-content|job-description|posting-page|ashby-job-posting-brief-description|job_description|entry-content)\b[^"']*["']/i,
  ];
  let bestHtmlDesc = '';
  for (const rx of containerPatterns) {
    const fragment = extractBalancedDivByClass(html, rx);
    if (!fragment) continue;
    const text = htmlToVerbatimJobText(fragment);
    if (text.length > bestHtmlDesc.length) bestHtmlDesc = text;
  }

  // Fallback to <main> or <article>
  if (bestHtmlDesc.length < 500) {
    const mainMatch = html.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i);
    if (mainMatch?.[1]) {
      const text = htmlToVerbatimJobText(mainMatch[1]);
      if (text.length > bestHtmlDesc.length) bestHtmlDesc = text;
    }
  }

  const useHtml = bestHtmlDesc.length >= Math.max(400, ldDesc.length * 1.15);
  const description = (useHtml ? bestHtmlDesc : ldDesc || bestHtmlDesc).slice(0, 14000).trim();
  if (description.length < 280) return null;

  const titleFromTag =
    decodeHtmlEntities((html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim() ||
    decodeHtmlEntities((html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

  const title = (ld?.title ? decodeHtmlEntities(ld.title).trim() : '') || titleFromTag || 'Untitled Role';
  const parsedUrl = new URL(url);
  const hostSlugCompany = (() => {
    const host = parsedUrl.hostname.toLowerCase();
    const firstSeg = parsedUrl.pathname.split('/').filter(Boolean)[0] || '';
    if (
      (host.includes('greenhouse.io') || host.includes('ashbyhq.com') || host.includes('lever.co')) &&
      firstSeg &&
      !/^(jobs|embed|careers)$/i.test(firstSeg)
    ) {
      return firstSeg
        .split(/[-_]+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    if (title.includes(' | ')) {
      return title.split(' | ')[0].trim();
    }
    return host.replace(/^www\./, '');
  })();
  const company =
    (ld?.hiringOrganization?.name ? decodeHtmlEntities(ld.hiringOrganization.name).trim() : '') ||
    hostSlugCompany;

  const location = formatJsonLdLocation(ld) || 'Remote / Not specified';
  const salary = formatJsonLdSalary(ld) || 'Not specified';

  return {
    title: title.slice(0, 160),
    company: company.slice(0, 100),
    location,
    salary,
    atsType: detectAtsFromUrl(url),
    language: detectLanguage(description),
    description,
    sourceMethod: useHtml ? 'html_verbatim' : 'json_ld',
  };
}
