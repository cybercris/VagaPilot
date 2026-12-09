/**
 * Deterministic (0-token) triage of LinkedIn job posts (L3/L4/L5).
 *
 * Posts come from three honest sources, never from an unattended logged-in robot:
 *  - the user's own tab (search results or saved posts), read by the Side Panel after a click;
 *  - the public, grounded search used by the 07:00 automation (no LinkedIn login);
 *  - text pasted by the user.
 *
 * Each post is bucketed by what it asks the candidate to do:
 *  email (recruiter address in the post) · form (ATS / form link) · dm ("me chama no inbox")
 *  · review (job post with no clear channel) · not_job (dropped).
 *
 * Browser-safe and server-safe: no node:fs, no network, no LLM.
 */
import {
  ROLE_FAMILY_LABELS,
  buildCandidateRadarProfile,
  deriveAdjacentQueries,
  detectRoleFamily,
  type RoleFamily,
} from './radarRanking';
import { analyzePostSignals, type PostSignals } from './postSignals';
import type { JobLanguage, ResumeProfile, TrackedJob } from './types';

export type PostBucket = 'email' | 'form' | 'dm' | 'review' | 'not_job';
export type PostSource = 'search_tab' | 'saved_posts' | 'automation' | 'paste';

export interface RawLinkedInPost {
  text: string;
  url?: string;
  authorName?: string;
  authorHeadline?: string;
  authorProfileUrl?: string;
  /** Relative label as shown by LinkedIn ("13h", "2d", "1w", "3 sem", "2mo"), or ISO. */
  postedLabel?: string;
  postedAt?: string;
  /** Links found inside the post (hrefs). */
  links?: string[];
}

export interface TriagedPost {
  id: string;
  bucket: PostBucket;
  source: PostSource;
  url?: string;
  authorName?: string;
  authorHeadline?: string;
  authorProfileUrl?: string;
  postedAt?: string;
  ageDays?: number;
  language: JobLanguage;
  roleTitle?: string;
  roleFamily: RoleFamily;
  emails: string[];
  formUrls: string[];
  text: string;
  reasons: string[];
  /** Draft DM for the "dm" bucket. The user copies and sends it; nothing is sent automatically. */
  dmDraft?: string;
  /** Declared pay vs. market and community feedback from pasted comments (0 tokens). */
  signals?: Pick<PostSignals, 'salary' | 'community'>;
  duplicateOfTrackedJobId?: string;
}

export interface PostTriageResult {
  items: TriagedPost[];
  counts: Record<PostBucket, number>;
  droppedTooOld: number;
  droppedNotJob: number;
  duplicates: number;
  scanned: number;
}

export interface LinkedInPostsStore {
  version: string;
  updatedAt: string | null;
  lastSource: PostSource | null;
  items: TriagedPost[];
  dismissedIds: string[];
}

export const LINKEDIN_POSTS_STORE_VERSION = '4.5.0';

const DAY_MS = 86_400_000;

function fold(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function hash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const BLOCKED_EMAIL_PARTS = ['example.com', 'noreply', 'no-reply', 'privacy@', 'legal@', 'linkedin.com', 'sentry.io'];

/** Emails in a post, including the usual obfuscations: "nome [at] empresa [dot] com", "nome (arroba) empresa.com". */
export function extractPostEmails(text: string): string[] {
  const deobfuscated = String(text || '')
    .replace(/\s*[[({]\s*(?:at|arroba)\s*[\])}]\s*/gi, '@')
    .replace(/\s+(?:at|arroba)\s+(?=[a-z0-9-]+\s*(?:\.|[[({]\s*(?:dot|ponto)\s*[\])}]))/gi, '@')
    .replace(/\s*[[({]\s*(?:dot|ponto)\s*[\])}]\s*/gi, '.');
  const found = deobfuscated.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g) || [];
  const out: string[] = [];
  for (const raw of found) {
    const e = raw.toLowerCase().replace(/\.+$/, '');
    if (BLOCKED_EMAIL_PARTS.some((b) => e.includes(b))) continue;
    if (/\.(png|jpe?g|gif|svg|webp)$/.test(e)) continue;
    if (!out.includes(e)) out.push(e);
  }
  return out.slice(0, 5);
}

const FORM_HOST_RX =
  /^(?:[a-z0-9-]+\.)*(?:greenhouse\.io|ashbyhq\.com|lever\.co|workable\.com|gupy\.io|smartrecruiters\.com|recruitee\.com|breezy\.hr|teamtailor\.com|pinpointhq\.com|myworkdayjobs\.com|workday\.com|bamboohr\.com|jobvite\.com|icims\.com|solides\.jobs|vagas\.com\.br|kenoby\.com|inhire\.app|quickin\.io|forms\.gle|typeform\.com|jotform\.com|tally\.so|airtable\.com|forms\.office\.com)$/i;

/** ATS / form links in a post. Google Forms is matched by path; LinkedIn's own links are ignored. */
export function extractFormUrls(text: string, links: string[] = []): string[] {
  const source = String(text || '');
  // Bare ATS hosts from LinkedIn link previews (e.g. "acme.gupy.io" under a lnkd.in short link).
  const bareHosts = (source.match(/(?<![\w@/.-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?=\s|$)/gim) || [])
    .filter((h) => FORM_HOST_RX.test(h.toLowerCase()) && !/^forms\.gle$/i.test(h))
    .map((h) => `https://${h.toLowerCase()}/`);
  const candidates = [...links, ...(source.match(/https?:\/\/[^\s<>"')\]]+/gi) || []), ...bareHosts];
  const out: string[] = [];
  for (const raw of candidates) {
    const cleaned = raw.replace(/[.,;!?)\]]+$/, '');
    let u: URL;
    try {
      u = new URL(cleaned);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase();
    const isGoogleForm = host === 'docs.google.com' && u.pathname.startsWith('/forms');
    const isCareers = /(^|\.)careers?\.|\/(careers?|vagas|jobs|trabalhe-conosco|carreiras)(\/|$)/i.test(`${host}${u.pathname}`) && !/linkedin\.com$/.test(host);
    if (FORM_HOST_RX.test(host) || isGoogleForm || isCareers) {
      const norm = `${u.origin}${u.pathname}${u.search}`;
      if (!out.includes(norm)) out.push(norm);
    }
  }
  return out.slice(0, 5);
}

const JOB_SIGNAL_RX =
  /\b(vaga|vagas|oportunidade|estamos contratando|contratando|contrata-se|procuramos|buscamos|recrutando|hiring|we'?re hiring|we are hiring|job opening|open role|open position|looking for (?:a|an)|join (?:our|the) team|apply|candidate-se|envie (?:seu|o) (?:cv|curr[ií]culo))\b/i;
const NOT_JOB_RX =
  /(#opentowork|open to work|estou (?:em busca|procurando) (?:de )?(?:uma )?(?:nova )?(?:oportunidade|recoloca[cç][aã]o)|busco recoloca[cç][aã]o|i'?m looking for (?:a )?new (?:role|opportunity)|mentoria gratuita|curso gratuito|webinar|workshop|freela r[aá]pido|bootcamp|inscri[cç][oõ]es abertas para (?:o )?curso)/i;
const DM_RX =
  /\b(me chama (?:no|na|por) (?:inbox|dm|direct|privado|pv)|chama no (?:inbox|pv|privado|direct)|me (?:mande|manda|envie|envia) (?:uma )?(?:mensagem|dm|inbox)|mande (?:uma )?(?:mensagem|dm)|inbox|dm me|send me a (?:dm|message)|message me|drop me a (?:dm|message)|comente (?:aqui|abaixo|"?eu"?)|comment below|interessad[oa]s?,? (?:me )?chamem|chamem? no privado)\b/i;

const PT_HINT_RX = /\b(vaga|voc[eê]|empresa|experi[eê]ncia|requisitos|contrata[cç][aã]o|remoto|benef[ií]cios|n[oó]s|para|com|est[aá])\b/gi;
const EN_HINT_RX = /\b(the|we|you|our|role|experience|requirements|remote|team|with|for|are)\b/gi;

export function detectPostLanguage(text: string): JobLanguage {
  const pt = (String(text).match(PT_HINT_RX) || []).length;
  const en = (String(text).match(EN_HINT_RX) || []).length;
  return pt >= en ? 'pt-BR' : 'en';
}

const ROLE_RX =
  /\b((?:(?:senior|s[eê]nior|sr\.?|pleno|junior|j[uú]nior|staff|lead|principal|tech lead)\s+)?(?:(?:front[- ]?end|back[- ]?end|full[- ]?stack|fullstack|software|mobile|react(?: native)?|node(?:\.js)?|typescript|javascript|python|java|go(?:lang)?|ai|ml|llm|data|devops|qa|platform|cloud)\s+){1,3}(?:engineer|developer|dev|desenvolvedor[a]?|engenheir[oa]|architect|arquitet[oa])(?:\s+(?:senior|s[eê]nior|sr\.?|pleno|junior|j[uú]nior))?)\b/i;

/** Portuguese order: "Desenvolvedor(a) Frontend Sênior", "Engenheiro de Software Pleno". */
const ROLE_PT_RX =
  /\b((?:desenvolvedor[a]?|engenheir[oa]|arquitet[oa])(?:\s+de)?(?:\s+(?:software|front[- ]?end|back[- ]?end|full[- ]?stack|fullstack|mobile|react(?: native)?|node(?:\.js)?|python|java|dados|ia|machine learning|devops|qa|plataforma|cloud)){1,3}(?:\s+(?:s[eê]nior|sr\.?|pleno|j[uú]nior|jr\.?))?)\b/i;

export function detectPostRole(text: string): string | undefined {
  const source = String(text || '');
  const en = source.match(ROLE_RX);
  const pt = source.match(ROLE_PT_RX);
  const m = en && pt ? ((en.index ?? 0) <= (pt.index ?? 0) ? en : pt) : en || pt;
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 80) : undefined;
}

/**
 * LinkedIn post/activity ids are snowflake-style: the top bits are the creation time in epoch ms
 * (`id >> 22`). Decoding them gives the real post date without trusting a model or page label.
 */
export function linkedInActivityDate(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const m = url.match(/(?:activity|ugcPost|share)[-:](\d{18,20})/i);
  if (!m) return undefined;
  try {
    const ms = Number(BigInt(m[1]) >> 22n);
    // Sanity window: LinkedIn activity ids started ~2013; reject anything in the future.
    if (!Number.isFinite(ms) || ms < Date.UTC(2013, 0, 1) || ms > Date.now() + 86_400_000) return undefined;
    return new Date(ms).toISOString();
  } catch {
    return undefined;
  }
}

/** LinkedIn relative age ("13h", "2d", "1w", "3 sem", "2mo", "2 m", "1yr", "1 a") -> ISO, anchored on now. */
export function parseRelativePostAge(label: string | undefined, nowIso: string): string | undefined {
  if (!label) return undefined;
  const raw = fold(label).replace(/[•·].*$/, '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw) && Number.isFinite(Date.parse(label))) return new Date(Date.parse(label)).toISOString();
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return undefined;
  const m = raw.match(/^(\d{1,3})\s*(min|m|h|hr|d|dia|dias|w|sem|semana|semanas|mo|mes|meses|y|yr|a|ano|anos)\b/);
  if (!m) {
    if (/^(agora|now|just now)$/.test(raw)) return new Date(now).toISOString();
    return undefined;
  }
  const n = Number(m[1]);
  const unit = m[2];
  // LinkedIn PT uses "m" for months ("2 m"); EN uses "m" for minutes ("5m"). Treat bare "m" with n<=12 and a space as months.
  const isPtMonth = unit === 'm' && /\s/.test(raw.slice(String(n).length, String(n).length + 1));
  let ms: number;
  if (unit === 'min' || (unit === 'm' && !isPtMonth)) ms = n * 60_000;
  else if (unit === 'h' || unit === 'hr') ms = n * 3_600_000;
  else if (unit === 'd' || unit === 'dia' || unit === 'dias') ms = n * DAY_MS;
  else if (unit === 'w' || unit.startsWith('sem')) ms = n * 7 * DAY_MS;
  else if (unit === 'mo' || unit === 'mes' || unit === 'meses' || isPtMonth) ms = n * 30 * DAY_MS;
  else ms = n * 365 * DAY_MS;
  return new Date(now - ms).toISOString();
}

function firstName(full: string | undefined): string {
  return String(full || '').trim().split(/\s+/)[0] || '';
}

/** Short, factual DM the user can copy. Never claims skills: only the CV headline and the post's role. */
export function buildDmDraft(params: {
  language: JobLanguage;
  authorName?: string;
  roleTitle?: string;
  candidateName?: string;
  candidateHeadline?: string;
}): string {
  const who = firstName(params.authorName);
  const me = firstName(params.candidateName);
  const headline = String(params.candidateHeadline || '').slice(0, 120);
  if (params.language === 'en') {
    return [
      `Hi${who ? ` ${who}` : ''}! I saw your post${params.roleTitle ? ` about the ${params.roleTitle} role` : ''} and I'd like to be considered.`,
      headline ? `I'm ${me ? `${me}, ` : ''}${headline}.` : '',
      'Happy to send my resume or have a quick call. Thanks!',
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    `Olá${who ? `, ${who}` : ''}! Vi seu post${params.roleTitle ? ` sobre a vaga de ${params.roleTitle}` : ''} e tenho interesse.`,
    headline ? `Sou ${me ? `${me}, ` : ''}${headline}.` : '',
    'Posso enviar meu CV ou conversar rapidamente. Obrigado!',
  ]
    .filter(Boolean)
    .join(' ');
}

function normUrl(u: string | undefined): string {
  if (!u) return '';
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return u.toLowerCase();
  }
}

function findTrackedDuplicate(post: TriagedPost, tracked: Pick<TrackedJob, 'id' | 'url' | 'notes' | 'title' | 'company'>[]): string | undefined {
  const postUrl = normUrl(post.url);
  const forms = post.formUrls.map(normUrl);
  for (const job of tracked) {
    const jobUrl = normUrl(job.url);
    if (jobUrl && (jobUrl === postUrl || forms.includes(jobUrl))) return job.id;
    const notes = String(job.notes || '').toLowerCase();
    if (post.emails.some((e) => notes.includes(e))) return job.id;
    if (postUrl && notes.includes(postUrl)) return job.id;
  }
  return undefined;
}

export interface TriageOptions {
  nowIso?: string;
  /** Posts older than this are dropped (email/form/review). Default 21 days (3 weeks). */
  maxAgeDays?: number;
  /** DM posts can be older (default 90 days, 3 months). */
  maxDmAgeDays?: number;
  source: PostSource;
  trackedJobs?: Pick<TrackedJob, 'id' | 'url' | 'notes' | 'title' | 'company'>[];
  candidate?: { name?: string; headline?: string };
}

export function triagePost(raw: RawLinkedInPost, opts: TriageOptions): TriagedPost {
  const nowIso = opts.nowIso || new Date().toISOString();
  // Comments (when pasted) are analyzed separately and never drive the bucket (emails, links, role).
  const analyzed = analyzePostSignals(String(raw.text || '').slice(0, 30000));
  const text = analyzed.body.replace(/\s+\n/g, '\n').trim().slice(0, 6000);
  const signals = analyzed.salary || analyzed.community ? { salary: analyzed.salary, community: analyzed.community } : undefined;
  const lower = fold(text);
  const emails = extractPostEmails(text);
  const formUrls = extractFormUrls(text, raw.links || []);
  const language = detectPostLanguage(text);
  const roleTitle = detectPostRole(text);
  const roleFamily = detectRoleFamily(roleTitle || '', text);
  // The date encoded in the post URL is ground truth; then an explicit date; then the relative label.
  const postedAt =
    linkedInActivityDate(raw.url) ||
    (raw.postedAt && Number.isFinite(Date.parse(raw.postedAt))
      ? new Date(Date.parse(raw.postedAt)).toISOString()
      : parseRelativePostAge(raw.postedLabel, nowIso));
  const ageDays = postedAt ? Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(postedAt)) / DAY_MS)) : undefined;

  const reasons: string[] = [];
  const hasJob = JOB_SIGNAL_RX.test(lower) || Boolean(roleTitle && (emails.length || formUrls.length));
  const notJob = NOT_JOB_RX.test(lower);
  const wantsDm = DM_RX.test(lower);

  let bucket: PostBucket;
  if (notJob && !emails.length && !formUrls.length) {
    bucket = 'not_job';
    reasons.push('Post de candidato, curso ou evento (não é vaga)');
  } else if (!hasJob) {
    bucket = 'not_job';
    reasons.push('Sem sinais de vaga');
  } else if (emails.length) {
    bucket = 'email';
    reasons.push(`E-mail do recrutador: ${emails[0]}`);
  } else if (formUrls.length) {
    bucket = 'form';
    reasons.push('Link de formulário / ATS');
  } else if (wantsDm) {
    bucket = 'dm';
    reasons.push('Pede para chamar no inbox / DM');
  } else {
    bucket = 'review';
    reasons.push('Vaga sem canal claro: abra o post para ver como se candidatar');
  }
  if (roleTitle) reasons.push(`Vaga: ${roleTitle}`);
  if (roleFamily !== 'other') reasons.push(`Área: ${ROLE_FAMILY_LABELS[roleFamily].pt}`);
  if (ageDays !== undefined) reasons.push(ageDays === 0 ? 'Publicado hoje' : `Publicado há ${ageDays}d`);

  const id = `lip-${hash(normUrl(raw.url) || `${raw.authorName || ''}|${text.slice(0, 240)}`)}`;
  const item: TriagedPost = {
    id,
    bucket,
    source: opts.source,
    url: raw.url,
    authorName: raw.authorName?.trim() || undefined,
    authorHeadline: raw.authorHeadline?.trim().slice(0, 200) || undefined,
    authorProfileUrl: raw.authorProfileUrl,
    postedAt,
    ageDays,
    language,
    roleTitle,
    roleFamily,
    emails,
    formUrls,
    text,
    reasons,
    ...(signals ? { signals } : {}),
  };
  if (bucket === 'dm') {
    item.dmDraft = buildDmDraft({
      language,
      authorName: item.authorName,
      roleTitle,
      candidateName: opts.candidate?.name,
      candidateHeadline: opts.candidate?.headline,
    });
  }
  return item;
}

export function triagePosts(posts: RawLinkedInPost[], opts: TriageOptions): PostTriageResult {
  const maxAge = opts.maxAgeDays ?? 21;
  const maxDmAge = opts.maxDmAgeDays ?? 90;
  const counts: Record<PostBucket, number> = { email: 0, form: 0, dm: 0, review: 0, not_job: 0 };
  const items: TriagedPost[] = [];
  const seen = new Set<string>();
  let droppedTooOld = 0;
  let droppedNotJob = 0;
  let duplicates = 0;

  for (const raw of posts.slice(0, 300)) {
    if (!raw || typeof raw.text !== 'string' || raw.text.trim().length < 30) continue;
    const item = triagePost(raw, opts);
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.bucket === 'not_job') {
      droppedNotJob += 1;
      continue;
    }
    const limit = item.bucket === 'dm' ? maxDmAge : maxAge;
    if (item.ageDays !== undefined && item.ageDays > limit) {
      droppedTooOld += 1;
      continue;
    }
    const dup = findTrackedDuplicate(item, opts.trackedJobs || []);
    if (dup) {
      item.duplicateOfTrackedJobId = dup;
      duplicates += 1;
    }
    counts[item.bucket] += 1;
    items.push(item);
  }

  const bucketOrder: Record<PostBucket, number> = { email: 0, form: 1, dm: 2, review: 3, not_job: 4 };
  items.sort(
    (a, b) =>
      Number(Boolean(a.duplicateOfTrackedJobId)) - Number(Boolean(b.duplicateOfTrackedJobId)) ||
      bucketOrder[a.bucket] - bucketOrder[b.bucket] ||
      (a.ageDays ?? 99) - (b.ageDays ?? 99)
  );
  return { items, counts, droppedTooOld, droppedNotJob, duplicates, scanned: posts.length };
}

/** Merges a triage batch into the store (newest first, keeps dismissed ids out, caps size). */
export function mergeLinkedInPosts(
  store: LinkedInPostsStore | null | undefined,
  batch: TriagedPost[],
  source: PostSource,
  nowIso: string = new Date().toISOString()
): LinkedInPostsStore {
  const base: LinkedInPostsStore = store || {
    version: LINKEDIN_POSTS_STORE_VERSION,
    updatedAt: null,
    lastSource: null,
    items: [],
    dismissedIds: [],
  };
  const dismissed = new Set(base.dismissedIds || []);
  const byId = new Map<string, TriagedPost>();
  for (const it of batch) if (!dismissed.has(it.id)) byId.set(it.id, it);
  for (const it of base.items || []) if (!byId.has(it.id) && !dismissed.has(it.id)) byId.set(it.id, it);
  const items = Array.from(byId.values())
    .filter((it) => !it.postedAt || Date.parse(nowIso) - Date.parse(it.postedAt) <= 92 * DAY_MS)
    .slice(0, 400);
  return {
    version: LINKEDIN_POSTS_STORE_VERSION,
    updatedAt: nowIso,
    lastSource: source,
    items,
    dismissedIds: Array.from(dismissed).slice(-1000),
  };
}

export function dismissLinkedInPost(store: LinkedInPostsStore, id: string): LinkedInPostsStore {
  return {
    ...store,
    items: store.items.filter((it) => it.id !== id),
    dismissedIds: Array.from(new Set([...(store.dismissedIds || []), id])).slice(-1000),
  };
}

const FAMILY_SEARCH_TERMS: Partial<Record<RoleFamily, string[]>> = {
  frontend: ['React', 'Frontend', 'Front-end'],
  fullstack: ['Fullstack', 'Full-stack', 'Full Stack'],
  backend: ['Backend', 'Node.js'],
  mobile: ['React Native', 'Mobile'],
  ai: ['IA', 'AI Engineer', 'LLM'],
  data: ['Data Engineer', 'Dados'],
  devops: ['DevOps', 'SRE'],
  qa: ['QA', 'Quality'],
};

export interface PostSearchQuery {
  label: string;
  keywords: string;
  lane: 'cv_fit' | 'adjacent';
}

/** Boolean LinkedIn content-search queries derived from the CV (primary family + adjacent), never hard-coded. */
export function buildPostSearchQueries(resume: ResumeProfile): PostSearchQuery[] {
  const profile = buildCandidateRadarProfile(resume);
  const hiring = '("vaga" OR "contratando" OR "hiring" OR "oportunidade")';
  const seniority =
    profile.seniority === 'senior' || profile.seniority === 'staff'
      ? ' AND ("senior" OR "sênior" OR "sr")'
      : profile.seniority === 'mid'
        ? ' AND ("pleno" OR "mid-level")'
        : '';
  const out: PostSearchQuery[] = [];
  const primaryTerms = FAMILY_SEARCH_TERMS[profile.primaryFamily] || ['Software Engineer'];
  out.push({
    label: ROLE_FAMILY_LABELS[profile.primaryFamily]?.pt || 'Seu perfil',
    keywords: `${hiring} AND (${primaryTerms.map((t) => `"${t}"`).join(' OR ')})${seniority}`,
    lane: 'cv_fit',
  });
  const second = profile.families.find((f) => f !== profile.primaryFamily && FAMILY_SEARCH_TERMS[f]);
  if (second) {
    out.push({
      label: ROLE_FAMILY_LABELS[second].pt,
      keywords: `${hiring} AND (${(FAMILY_SEARCH_TERMS[second] || []).map((t) => `"${t}"`).join(' OR ')})${seniority}`,
      lane: 'cv_fit',
    });
  }
  for (const adj of deriveAdjacentQueries(profile)) {
    const stack = adj.replace(/^AI Engineer\s*/i, '').trim();
    out.push({
      label: `IA (área adjacente)${stack ? ` · ${stack}` : ''}`,
      keywords: `${hiring} AND ("AI Engineer" OR "LLM" OR "IA")${stack ? ` AND "${stack}"` : ''}`,
      lane: 'adjacent',
    });
  }
  return out;
}

export type PostDateWindow = 'past-24h' | 'past-week' | 'past-month';

/** LinkedIn content-search URL (posts), sorted by date. Opened by the user in their own tab. */
export function buildLinkedInContentSearchUrl(keywords: string, datePosted: PostDateWindow = 'past-week'): string {
  const params = new URLSearchParams();
  params.set('keywords', keywords);
  params.set('datePosted', `"${datePosted}"`);
  params.set('sortBy', '"date_posted"');
  params.set('origin', 'FACETED_SEARCH');
  return `https://www.linkedin.com/search/results/content/?${params.toString()}`;
}
