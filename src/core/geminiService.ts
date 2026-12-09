import type { LinkedInPostsStore, PostBucket, PostSource, RawLinkedInPost } from './linkedinPostTriage';
import { sanitizePiiPayload } from './piiSanitizer';
import type {
  AtsAuditResult,
  AutofillMapping,
  AutopilotRunState,
  BulletOptimizationResult,
  ChatMessage,
  CoverLetterTone,
  DailyRadarAction,
  DailyRadarStore,
  InterviewSuggestion,
  InterviewSuggestionsStore,
  RawInterviewEmailInput,
  TrackedJobSnapshot,
  ExploredJobLead,
  ExploreJobsResult,
  ExpressQueueItemStatus,
  ExpressQueueState,
  FollowUpChannel,
  FollowUpMessageResult,
  HonestTailoredResumeResult,
  InterviewAnswer,
  InterviewQuestion,
  InterviewReport,
  InterviewType,
  JobLanguage,
  JobPosting,
  LinkedInEmailApplicationDraft,
  MatchEvidence,
  ResumeProfile,
  SimulatorFormField,
  UserSettings,
} from './types';

export interface GeminiClientOptions {
  lgpdAutoRedact: boolean;
  onPiiRedacted?: (count: number) => void;
}

const BYOK_KEY_STORAGE = 'vagapilot_byok_gemini_key';

export function getStoredByokGeminiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(BYOK_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setStoredByokGeminiKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = key.trim();
    if (trimmed) window.localStorage.setItem(BYOK_KEY_STORAGE, trimmed);
    else window.localStorage.removeItem(BYOK_KEY_STORAGE);
  } catch {
    // Ignore storage error
  }
}

async function postAi<TResponse, TPayload>(
  endpoint: string,
  payload: TPayload,
  options: GeminiClientOptions
): Promise<TResponse> {
  let finalPayload = payload;
  if (options.lgpdAutoRedact) {
    const result = sanitizePiiPayload(payload);
    finalPayload = result.sanitized;
    if (result.redactedCount > 0 && options.onPiiRedacted) {
      options.onPiiRedacted(result.redactedCount);
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const byok = getStoredByokGeminiKey();
  if (byok) headers['X-Gemini-Api-Key'] = byok;

  const response = await fetch(`/api/ai/${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(finalPayload as Record<string, unknown>),
      autoRedact: options.lgpdAutoRedact,
    }),
  });

  const data = await response.json().catch(() => ({ error: 'Invalid JSON response from server' }));

  if (!response.ok) {
    const message =
      typeof data?.error === 'string'
        ? data.error
        : `AI request failed (${response.status})`;
    throw new Error(message);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vagapilot:tokens-updated'));
  }

  return data as TResponse;
}

export async function analyzeJobMatch(
  resume: ResumeProfile,
  job: JobPosting,
  options: GeminiClientOptions,
  forceRefresh = false,
  mode: 'fast' | 'deep' = 'deep'
): Promise<MatchEvidence> {
  return postAi<
    MatchEvidence,
    { resume: ResumeProfile; job: JobPosting; forceRefresh?: boolean; mode?: 'fast' | 'deep' }
  >('match', { resume, job, forceRefresh, mode }, options);
}

export async function extractJobDetails(
  rawText: string,
  url: string | undefined,
  options: GeminiClientOptions
): Promise<{
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: JobPosting['atsType'];
  language: JobLanguage;
  cleanedDescription: string;
}> {
  return postAi(
    'extract-job',
    { rawText, url: url || '' },
    options
  );
}

export async function resolveAutofillQuestions(
  resume: ResumeProfile,
  job: JobPosting,
  settings: UserSettings,
  unresolvedFields: SimulatorFormField[],
  options: GeminiClientOptions
): Promise<AutofillMapping[]> {
  const res = await postAi<
    { mappings: Array<{ fieldId: string; value: string; reasoning: string }> },
    {
      resume: ResumeProfile;
      job: JobPosting;
      settings: UserSettings;
      fields: SimulatorFormField[];
    }
  >('autofill', { resume, job, settings, fields: unresolvedFields }, options);

  const labelMap = new Map(unresolvedFields.map((f) => [f.id, f.label]));
  return (res.mappings || []).map((m) => ({
    fieldId: m.fieldId,
    label: labelMap.get(m.fieldId) || m.fieldId,
    value: m.value,
    source: 'ai' as const,
    reasoning: m.reasoning || 'Resolved from active resume & job context',
  }));
}

export async function generateCoverLetter(
  resume: ResumeProfile,
  job: JobPosting,
  language: JobLanguage,
  tone: CoverLetterTone,
  options: GeminiClientOptions
): Promise<{ letter: string }> {
  return postAi('cover-letter', { resume, job, language, tone }, options);
}

export async function sendCareerChat(
  resume: ResumeProfile,
  job: JobPosting,
  settings: UserSettings,
  history: ChatMessage[],
  message: string,
  options: GeminiClientOptions
): Promise<{ reply: string }> {
  return postAi('chat', { resume, job, settings, history, message }, options);
}

export async function parseResumeFromRawText(
  rawText: string,
  sourcePdfName: string | undefined,
  options: GeminiClientOptions
): Promise<Omit<ResumeProfile, 'id' | 'template' | 'updatedAt'>> {
  return postAi('parse-resume', { rawText, sourcePdfName: sourcePdfName || '' }, options);
}

export async function auditResumeAts(
  resume: ResumeProfile,
  job: JobPosting | null,
  options: GeminiClientOptions
): Promise<AtsAuditResult> {
  return postAi('ats-audit', { resume, job }, options);
}

export async function optimizeResumeBulletOrSummary(
  resume: ResumeProfile,
  job: JobPosting,
  targetType: 'summary' | 'bullet',
  originalText: string,
  missingKeywords: string[],
  options: GeminiClientOptions
): Promise<BulletOptimizationResult> {
  return postAi(
    'optimize-bullet',
    { resume, job, targetType, originalText, missingKeywords },
    options
  );
}

export async function translateResumeCopy(
  resume: ResumeProfile,
  targetLanguage: string,
  options: GeminiClientOptions
): Promise<Omit<ResumeProfile, 'id' | 'template' | 'updatedAt'>> {
  return postAi('translate-resume', { resume, targetLanguage }, options);
}

export async function generateFollowUpMessage(
  resume: ResumeProfile,
  job: {
    title: string;
    company: string;
    appliedAt?: string;
    notes?: string;
  },
  channel: FollowUpChannel,
  language: JobLanguage,
  options: GeminiClientOptions
): Promise<FollowUpMessageResult> {
  return postAi('follow-up', { resume, job, channel, language }, options);
}

export async function generateInterviewQuestions(
  resume: ResumeProfile,
  job: { title: string; company: string; description: string },
  interviewType: InterviewType,
  language: JobLanguage,
  questionCount: 3 | 5,
  options: GeminiClientOptions
): Promise<{ questions: InterviewQuestion[] }> {
  return postAi(
    'interview-questions',
    { resume, job, interviewType, language, questionCount },
    options
  );
}

export async function evaluateInterviewSession(
  resume: ResumeProfile,
  job: { title: string; company: string; description: string },
  interviewType: InterviewType,
  language: JobLanguage,
  answers: InterviewAnswer[],
  options: GeminiClientOptions
): Promise<Omit<InterviewReport, 'id' | 'createdAt' | 'jobTitle' | 'company' | 'resumeLabel' | 'interviewType' | 'language'>> {
  return postAi(
    'interview-evaluate',
    { resume, job, interviewType, language, answers },
    options
  );
}

export async function fetchJobFromUrl(
  url: string,
  options: GeminiClientOptions
): Promise<{
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: JobPosting['atsType'];
  language: JobLanguage;
  description: string;
  url: string;
}> {
  return postAi('fetch-job-url', { url }, options);
}

export async function exploreJobsWithAi(
  resume: ResumeProfile,
  query: string,
  market: 'Both' | 'International' | 'Brazil',
  workMode: 'Remote' | 'Hybrid' | 'Any',
  options: GeminiClientOptions
): Promise<ExploreJobsResult> {
  return postAi('explore-jobs', { resume, query, market, workMode }, options);
}

export async function analyzeLinkedInPostForEmail(
  params: {
    postUrl?: string;
    postText?: string;
    resume: ResumeProfile;
    settings: UserSettings;
    languageOverride?: 'auto' | 'pt-BR' | 'en';
    includeSalary?: boolean;
  },
  options: GeminiClientOptions
): Promise<LinkedInEmailApplicationDraft> {
  return postAi('linkedin-email-draft', params, options);
}

export async function generateHonestTailoredResume(
  params: {
    resume: ResumeProfile;
    jobTitle: string;
    company: string;
    jobDescription: string;
    language: JobLanguage;
  },
  options: GeminiClientOptions
): Promise<HonestTailoredResumeResult> {
  return postAi('tailor-resume-honest', params, options);
}

export interface HarvestLiveJobsResponse extends ExploreJobsResult {
  page?: number;
  pageSize?: number;
  totalMatched?: number;
  hasMore?: boolean;
  candidateProfileSummary?: string;
  stats?: {
    scannedTotal: number;
    blockedScams: number;
    filteredUsOnly: number;
    filteredIrrelevantDomain?: number;
    filteredAlreadyApplied?: number;
    sourcesQueried: number;
  };
}

export async function harvestLiveJobs(params: {
  resume: ResumeProfile;
  query: string;
  market: 'Both' | 'International' | 'Brazil';
  workMode: 'Remote' | 'Hybrid' | 'Any';
  onlyBrazilEligible?: boolean;
  blockHighRiskScams?: boolean;
  maxDaysOld?: number;
  excludeAppliedUrls?: string[];
  page?: number;
  pageSize?: number;
  limit?: number;
}): Promise<HarvestLiveJobsResponse> {
  const res = await fetch('/api/jobs/harvest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Failed to parse live harvest response' }));
  if (!res.ok) throw new Error(data?.error || `Live harvest failed (${res.status})`);
  return data as HarvestLiveJobsResponse;
}

export async function huntOrganicLinkedInJobs(params: {
  resume: ResumeProfile;
  query?: string;
  market?: 'Both' | 'International' | 'Brazil';
  maxDaysOld?: number;
  includeRecruiterPosts?: boolean;
}): Promise<HarvestLiveJobsResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const byok = getStoredByokGeminiKey();
  if (byok) headers['X-Gemini-Api-Key'] = byok;

  const res = await fetch('/api/jobs/linkedin-organic', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Failed to parse LinkedIn organic response' }));
  if (!res.ok) throw new Error(data?.error || `LinkedIn organic hunt failed (${res.status})`);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vagapilot:tokens-updated'));
  }
  return data as HarvestLiveJobsResponse;
}

export async function fetchTokenUsage() {
  const res = await fetch('/api/tokens/usage');
  if (!res.ok) throw new Error(`Failed to fetch token usage (${res.status})`);
  return res.json();
}

export async function updateTokenBudgetApi(payload: {
  dailyTokenLimit?: number;
  weeklyTokenLimit?: number;
  monthlyTokenLimit?: number;
  resetStats?: boolean;
  claudeMonthlyCapUsd?: number;
  providers?: { deepAudit?: 'gemini' | 'claude'; webSearch?: 'gemini' | 'claude'; autoFallback?: boolean };
}) {
  const res = await fetch('/api/tokens/budget', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Failed to update token budget (${res.status})`);
  return res.json();
}

export async function startAutopilotRun(params: {
  jobs: ExploredJobLead[];
  resume: ResumeProfile;
  settings: UserSettings;
  mode: 'dry_run' | 'auto_submit';
  maxPerDay: number;
}): Promise<AutopilotRunState> {
  const res = await fetch('/api/autopilot/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Invalid autopilot response' }));
  if (!res.ok) throw new Error(data?.error || `Autopilot failed (${res.status})`);
  return data as AutopilotRunState;
}

export async function fetchAutopilotStatus(): Promise<AutopilotRunState> {
  const res = await fetch('/api/autopilot/status');
  if (!res.ok) throw new Error(`Failed to fetch autopilot status (${res.status})`);
  return (await res.json()) as AutopilotRunState;
}

export async function stopAutopilotRunApi(): Promise<{ stopped: boolean; status: AutopilotRunState }> {
  const res = await fetch('/api/autopilot/stop', { method: 'POST' });
  if (!res.ok) throw new Error(`Failed to stop autopilot (${res.status})`);
  return (await res.json()) as { stopped: boolean; status: AutopilotRunState };
}

export async function prepareExpressQueueApi(params: {
  jobs: ExploredJobLead[];
  resume: ResumeProfile;
  settings?: UserSettings;
}): Promise<ExpressQueueState> {
  const res = await fetch('/api/express-queue/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Failed to prepare Express Queue' }));
  if (!res.ok) throw new Error(data?.error || `Express Queue preparation failed (${res.status})`);
  return data as ExpressQueueState;
}

export async function advanceExpressQueueApi(params: {
  jobId: string;
  status: ExpressQueueItemStatus;
}): Promise<ExpressQueueState | null> {
  const res = await fetch('/api/express-queue/advance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) return null;
  return (await res.json()) as ExpressQueueState;
}

export async function fetchDailyRecommendationsApi(): Promise<DailyRadarStore> {
  const res = await fetch('/api/recommendations/daily');
  if (!res.ok) throw new Error(`Falha ao carregar Radar Matinal (${res.status})`);
  return (await res.json()) as DailyRadarStore;
}

export async function syncDailyRadarProfileApi(params: {
  resume: ResumeProfile;
  query?: string;
  appliedUrls?: string[];
}): Promise<void> {
  try {
    await fetch('/api/recommendations/sync-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    // Silent background sync
  }
}

export async function refreshDailyRecommendationsApi(params: {
  resume: ResumeProfile;
  query?: string;
  windowHours?: number;
  appliedUrls?: string[];
}): Promise<DailyRadarStore> {
  const res = await fetch('/api/recommendations/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao atualizar Radar Matinal.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao atualizar Radar Matinal (${res.status})`);
  return data as DailyRadarStore;
}

export async function loadMoreDailyRecommendationsApi(params: {
  appliedUrls?: string[];
}): Promise<DailyRadarStore & { loadMoreExhausted?: boolean }> {
  const res = await fetch('/api/recommendations/load-more', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao carregar mais vagas.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao carregar mais vagas (${res.status})`);
  return data as DailyRadarStore & { loadMoreExhausted?: boolean };
}

export async function actOnDailyRecommendationApi(params: {
  jobId: string;
  action: DailyRadarAction;
}): Promise<DailyRadarStore> {
  const res = await fetch('/api/recommendations/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao registrar ação na vaga.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao registrar ação (${res.status})`);
  return data as DailyRadarStore;
}

export async function fetchInterviewSuggestionsApi(): Promise<InterviewSuggestionsStore> {
  const res = await fetch('/api/interviews/suggestions');
  if (!res.ok) throw new Error(`Falha ao carregar Radar de Entrevistas (${res.status})`);
  return (await res.json()) as InterviewSuggestionsStore;
}

export async function syncInterviewTrackerSnapshotApi(trackedJobs: TrackedJobSnapshot[]): Promise<void> {
  try {
    await fetch('/api/interviews/sync-tracker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackedJobs }),
    });
  } catch {
    // Silent background sync
  }
}

export async function ingestInterviewEmailsApi(params: {
  messages: RawInterviewEmailInput[];
  trackedJobs: TrackedJobSnapshot[];
}): Promise<InterviewSuggestionsStore> {
  const res = await fetch('/api/interviews/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, source: 'manual' }),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao analisar e-mails.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao analisar e-mails (${res.status})`);
  return data as InterviewSuggestionsStore;
}

export interface ConversationInterviewResult {
  store: InterviewSuggestionsStore;
  suggestion: InterviewSuggestion | null;
  alreadyDismissed: boolean;
  summary: {
    counterpartName: string | null;
    company: string | null;
    roleTitle: string | null;
    recruiterAgency: string | null;
    viaHunter: boolean;
    messageCount: number;
    proposalText: string | null;
  };
}

export async function detectInterviewFromConversationApi(params: {
  text: string;
  sourceUrl?: string;
  trackedJobs: TrackedJobSnapshot[];
}): Promise<ConversationInterviewResult> {
  const res = await fetch('/api/interviews/from-conversation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao analisar a conversa.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao analisar a conversa (${res.status})`);
  return data as ConversationInterviewResult;
}

export interface LinkedInPostsTriageSummary {
  counts: Record<PostBucket, number>;
  droppedTooOld: number;
  droppedNotJob: number;
  duplicates: number;
  scanned: number;
  kept: number;
}

export async function fetchLinkedInPostsApi(): Promise<LinkedInPostsStore> {
  const res = await fetch('/api/linkedin/posts', { signal: AbortSignal.timeout(15_000) });
  const data = await res.json().catch(() => ({ error: 'Falha ao carregar os posts.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao carregar os posts (${res.status})`);
  return data as LinkedInPostsStore;
}

export async function triageLinkedInPostsApi(params: {
  posts: RawLinkedInPost[];
  source: PostSource;
  windowDays?: number;
  dmWindowDays?: number;
  trackedJobs?: Array<{ id: string; url?: string; notes?: string; title: string; company: string }>;
  candidate?: { name?: string; headline?: string };
}): Promise<{ store: LinkedInPostsStore; result: LinkedInPostsTriageSummary }> {
  const res = await fetch('/api/linkedin/posts/triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao analisar os posts.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao analisar os posts (${res.status})`);
  return data as { store: LinkedInPostsStore; result: LinkedInPostsTriageSummary };
}

export async function dismissLinkedInPostApi(id: string): Promise<LinkedInPostsStore> {
  const res = await fetch('/api/linkedin/posts/dismiss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao ignorar o post.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao ignorar o post (${res.status})`);
  return data as LinkedInPostsStore;
}

export async function decideInterviewSuggestionApi(params: {
  id: string;
  decision: 'approved' | 'dismissed';
  calendarEventLink?: string;
  proposedStartIso?: string;
  proposedEndIso?: string;
}): Promise<InterviewSuggestionsStore> {
  const res = await fetch('/api/interviews/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Falha ao registrar decisão.' }));
  if (!res.ok) throw new Error(data?.error || `Falha ao registrar decisão (${res.status})`);
  return data as InterviewSuggestionsStore;
}


