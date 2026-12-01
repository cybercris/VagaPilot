import { sanitizePiiPayload } from './piiSanitizer';
import type {
  AtsAuditResult,
  AutofillMapping,
  BulletOptimizationResult,
  ChatMessage,
  CoverLetterTone,
  ExploreJobsResult,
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

  const response = await fetch(`/api/ai/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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

  return data as TResponse;
}

export async function analyzeJobMatch(
  resume: ResumeProfile,
  job: JobPosting,
  options: GeminiClientOptions,
  forceRefresh = false,
  mode: 'fast' | 'deep' = 'fast'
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


