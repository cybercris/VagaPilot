import type { ResumeProfile } from './types';

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
];

export function validatePublicJobUrl(
  rawUrl: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste a public job posting URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Invalid URL format. Include https:// (for example, https://jobs.ashbyhq.com/...).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// job URLs are allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !hostname.includes('.') || PRIVATE_IP_PATTERNS.some((re) => re.test(hostname))) {
    return {
      ok: false,
      error: 'Private, loopback, or local network addresses cannot be fetched.',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }

  return { ok: true, url: parsed.toString() };
}

export function buildHiringCafeUrl(searchQuery: string): string {
  const cleaned = searchQuery.trim() || 'front end';
  const searchState = JSON.stringify({ searchQuery: cleaned });
  return `https://hiringcafe.com/classic?searchState=${encodeURIComponent(searchState)}`;
}

export function suggestSearchQueryFromResume(resume: ResumeProfile): string {
  const headline = (resume.basics?.headline || '').trim();
  if (headline) {
    const firstPart = headline.split(/[|·—(]/)[0]?.trim();
    if (firstPart && firstPart.length >= 4 && firstPart.length <= 48) {
      return firstPart;
    }
  }
  const topSkills = (resume.skills || []).slice(0, 3).join(' ');
  return topSkills || 'Senior Frontend Engineer';
}

const NON_JOB_HOSTS = [
  'web.whatsapp.com',
  'whatsapp.com',
  'mail.google.com',
  'gmail.com',
  'calendar.google.com',
  'docs.google.com',
  'drive.google.com',
  'meet.google.com',
  'youtube.com',
  'www.youtube.com',
  'netflix.com',
  'spotify.com',
  'open.spotify.com',
  'discord.com',
  'slack.com',
  'app.slack.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'facebook.com',
  'reddit.com',
  'github.com',
  'chatgpt.com',
  'claude.ai',
  'aistudio.google.com',
  'localhost',
];

const JOB_ATS_HOST_PATTERNS = [
  /(^|\.)ashbyhq\.com$/i,
  /(^|\.)greenhouse\.io$/i,
  /(^|\.)lever\.co$/i,
  /(^|\.)breezy\.hr$/i,
  /(^|\.)gupy\.io$/i,
  /(^|\.)myworkdayjobs\.com$/i,
  /(^|\.)smartrecruiters\.com$/i,
  /(^|\.)recruitee\.com$/i,
  /(^|\.)pinpointhq\.com$/i,
  /(^|\.)teamtailor\.com$/i,
  /(^|\.)workable\.com$/i,
  /(^|\.)applytojob\.com$/i,
  /(^|\.)icims\.com$/i,
  /(^|\.)jobvite\.com$/i,
  /(^|\.)rippling-ats\.com$/i,
  /(^|\.)dover\.com$/i,
  /^jobs\.gem\.com$/i,
  /(^|\.)hiring\.cafe$/i,
  /(^|\.)hiringcafe\.com$/i,
  /(^|\.)programathor\.com\.br$/i,
  /(^|\.)geekhunter\.com\.br$/i,
  /(^|\.)revelo\.com$/i,
  /(^|\.)remoteok\.com$/i,
  /(^|\.)weworkremotely\.com$/i,
  /(^|\.)remotive\.com$/i,
];

const JOB_PATH_HOSTS: Array<{ host: RegExp; path: RegExp }> = [
  { host: /(^|\.)linkedin\.com$/i, path: /^\/jobs(\/|$)/i },
  { host: /(^|\.)indeed\.com(\.br)?$/i, path: /\/(viewjob|jobs|rc\/clk)/i },
  { host: /(^|\.)glassdoor\.(com|com\.br)$/i, path: /\/(job-listing|Job|Vaga)/i },
  { host: /(^|\.)wellfound\.com$/i, path: /^\/(jobs|l\/)/i },
  { host: /(^|\.)bamboohr\.com$/i, path: /^\/careers/i },
  { host: /(^|\.)catho\.com\.br$/i, path: /^\/vagas/i },
  { host: /(^|\.)infojobs\.com\.br$/i, path: /^\/vaga/i },
];

/**
 * Returns true ONLY for recognized job boards, ATS platforms, or explicit career/job-posting URLs.
 * Explicitly returns false for non-job web apps such as WhatsApp Web, Gmail, YouTube, Slack, etc.
 */
export function isJobApplicationUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  if (
    NON_JOB_HOSTS.some((h) => host === h || host.endsWith('.' + h)) ||
    host.endsWith('.run.app')
  ) {
    return false;
  }

  if (JOB_ATS_HOST_PATTERNS.some((re) => re.test(host))) {
    return true;
  }

  if (JOB_PATH_HOSTS.some((rule) => rule.host.test(host) && rule.path.test(pathname))) {
    return true;
  }

  // Embedded ATS job board query params on company sites (e.g. company.com/careers?...&gh_jid=4730866006)
  if (
    parsed.searchParams.has('gh_jid') ||
    parsed.searchParams.has('ashby_jid') ||
    parsed.searchParams.has('lever-source') ||
    parsed.searchParams.has('job_id') ||
    parsed.searchParams.has('jobId')
  ) {
    return true;
  }

  // Generic company career/job posting pages (e.g. company.com/careers/open-positions/jobs/...)
  if (
    /\/(jobs|careers|vagas|open-positions|openings|positions|opportunities|carreiras|trabalhe-conosco|apply)\/[^/]+/i.test(
      pathname
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Normalizes a job posting URL into a stable cache key so Overview & Application tabs
 * (e.g. Ashby /application) and tracking query params (utm_*, gh_src, ref) map to the same job.
 */
export function normalizeJobUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const trackingParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'ref',
      'source',
      'gh_src',
      'ashby_jid',
      'lever-origin',
      'lever-source',
      'trk',
    ];
    for (const p of trackingParams) {
      parsed.searchParams.delete(p);
    }
    parsed.hash = '';
    // Treat Ashby /application or generic /apply sub-tab as the same job posting
    parsed.pathname = parsed.pathname
      .replace(/\/(application|apply)\/?$/i, '')
      .replace(/\/+$/, '');
    return parsed.toString();
  } catch {
    return rawUrl.split('#')[0].replace(/\/+$/, '');
  }
}

import {
  buildNativeChromeExtensionFiles,
  createZipBytes,
  type ChromeExtensionBuildOptions,
  type ChromeExtensionStarterFile,
} from './chromeExtensionBuilder.ts';

export type { ChromeExtensionBuildOptions, ChromeExtensionStarterFile };
export { createZipBytes };

export function buildChromeExtensionFiles(
  appOriginOrOptions: string | ChromeExtensionBuildOptions
): ChromeExtensionStarterFile[] {
  if (typeof appOriginOrOptions === 'string') {
    return buildNativeChromeExtensionFiles({ appOrigin: appOriginOrOptions });
  }
  return buildNativeChromeExtensionFiles(appOriginOrOptions);
}


