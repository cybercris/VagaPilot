import type { MarketObservation, MarketThermometer, RadarLane, RoleFamily } from './radarRanking';

export type ResumeTemplate = 'simple' | 'modern' | 'technical';

export type AtsPlatform =
  | 'Ashby'
  | 'Greenhouse'
  | 'Lever'
  | 'LinkedIn'
  | 'Workday'
  | 'Gupy'
  | 'Other';

export type JobLanguage = 'en' | 'pt-BR';

export interface ResumeBasics {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  github: string;
  portfolio: string;
}

export interface WorkExperience {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  current: boolean;
  bullets: string[];
}

export interface EducationItem {
  id: string;
  institution: string;
  degree: string;
  field: string;
  startDate: string;
  endDate: string;
}

export interface LanguageItem {
  id: string;
  name: string;
  proficiency: string;
}

export interface ResumeProfile {
  id: string;
  label: string;
  language: string;
  template: ResumeTemplate;
  updatedAt: string;
  sourcePdfName?: string;
  rawPdfBase64?: string;
  /** Set on translated copies: match analysis always evaluates the source CV (PT-BR = EN results). */
  sourceResumeId?: string;
  basics: ResumeBasics;
  summary: string;
  experiences: WorkExperience[];
  skills: string[];
  education: EducationItem[];
  languages: LanguageItem[];
}

export type SimulatorFieldType =
  | 'text'
  | 'email'
  | 'tel'
  | 'url'
  | 'select'
  | 'textarea'
  | 'file';

export interface SimulatorFormField {
  id: string;
  name: string;
  label: string;
  type: SimulatorFieldType;
  required: boolean;
  options?: string[];
  placeholder?: string;
  semanticHint?: string;
}

export interface JobPosting {
  id: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  url?: string;
  description: string;
  customQuestions?: string[];
  isSimulator?: boolean;
  simulatorKey?: 'ashby' | 'gupy';
  applicationFields?: SimulatorFormField[];
}

export type SkillMatchLevel = 'strong' | 'partial' | 'missing';

export interface SkillEvidence {
  name: string;
  matched: boolean;
  level?: SkillMatchLevel;
  evidence: string | null;
}

export type RequirementCriticality = 'critical' | 'important' | 'preferred';
export type EvidenceRating = 'excellent' | 'good' | 'fair' | 'missing';

export interface RequirementEvidence {
  text: string;
  criticality: RequirementCriticality;
  status: 'met' | 'partial' | 'missing';
  rating?: EvidenceRating;
  reason: string;
}

export interface ResponsibilityEvidence {
  text: string;
  aligned: boolean;
  criticality?: RequirementCriticality;
  status?: 'aligned' | 'partial' | 'missing';
  rating?: EvidenceRating;
  reason?: string;
}

export interface MatchEvidence {
  skills: SkillEvidence[];
  requirements: RequirementEvidence[];
  responsibilities: ResponsibilityEvidence[];
  summaryAdvice: string;
  cached?: boolean;
  elapsedMs?: number;
  modelUsed?: string;
  tier?: 'fast' | 'deep' | 'local_fallback';
}

export type FitVerdict =
  | 'Strong Fit — Apply'
  | 'Partial Fit — Tailor CV'
  | 'Low Fit — Review Gaps';

export interface MatchScoreBreakdown {
  overallScore: number;
  skillsScore: number;
  requirementsScore: number;
  responsibilitiesScore: number;
  matchedSkillsCount: number;
  strongSkillsCount: number;
  partialSkillsCount: number;
  totalSkillsCount: number;
  matchedRequirementsCount: number;
  strongRequirementsCount: number;
  totalRequirementsCount: number;
  matchedResponsibilitiesCount: number;
  strongResponsibilitiesCount: number;
  totalResponsibilitiesCount: number;
  missingCriticalRequirements: string[];
  verdict: FitVerdict;
  verdictTone: 'emerald' | 'amber' | 'rose';
}

export type AutofillSource = 'heuristic' | 'ai' | 'file';

export interface AutofillMapping {
  fieldId: string;
  label: string;
  value: string;
  source: AutofillSource;
  reasoning?: string;
}

export type JobStage = 'Bookmarked' | 'Applied' | 'Interview' | 'Offer' | 'Closed';

export type ClosedSubStatus = 'Rejected' | 'No response' | 'Withdrawn';

export interface TrackedJob {
  id: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  url?: string;
  description: string;
  stage: JobStage;
  closedSubStatus?: ClosedSubStatus;
  matchScore?: number;
  matchEvidence?: MatchEvidence;
  resumeIdUsed?: string;
  resumeLabelUsed?: string;
  createdAt: string;
  appliedAt?: string;
  applyByDate?: string;
  followUpDate?: string;
  notes: string;
  simulatorKey?: 'ashby' | 'gupy';
  /** Recruiter or hunter who brought the opportunity (e.g. via LinkedIn DM). */
  recruiterName?: string;
  /** Agency / consultancy when the recruiter is an external hunter. */
  recruiterAgency?: string;
  viaHunter?: boolean;
}

export type CoverLetterTone =
  | 'Direct & Technical'
  | 'Warm & Authentic'
  | 'Executive';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface AtsAuditIssue {
  id: string;
  severity: 'critical' | 'warning' | 'suggestion';
  category: 'Structure' | 'Keywords' | 'Quantified Impact' | 'Readability';
  title: string;
  detail: string;
  targetField: 'summary' | 'experience' | 'skills';
  targetExpId?: string;
  targetBulletIndex?: number;
  originalText?: string;
  suggestedFix?: string;
}

export interface AtsAuditResult {
  overallScore: number;
  structureScore: number;
  keywordsScore: number;
  impactScore: number;
  readabilityScore: number;
  summary: string;
  issues: AtsAuditIssue[];
}

export interface BulletOptimizationResult {
  original: string;
  optimized: string;
  addedKeywords: string[];
  rationale: string;
}

export type InterviewType =
  | 'Recruiter Screen'
  | 'Technical / System Design'
  | 'Behavioral — STAR Method'
  | 'Hiring Manager';

export interface InterviewQuestion {
  id: string;
  question: string;
  focusArea: string;
  tip: string;
}

export interface InterviewAnswer {
  questionId: string;
  question: string;
  transcript: string;
  inputMode: 'voice' | 'text';
}

export interface InterviewQuestionReview {
  questionId: string;
  question: string;
  score: number;
  whatWorked: string;
  missingElements: string;
  sampleRewrite: string;
}

export interface InterviewReport {
  id: string;
  createdAt: string;
  jobTitle: string;
  company: string;
  resumeLabel: string;
  interviewType: InterviewType;
  language: JobLanguage;
  overallScore: number;
  executiveSummary: string;
  questionReviews: InterviewQuestionReview[];
}

export type ContractPreference = 'CLT' | 'PJ' | 'Both' | 'International';

export interface UserSettings {
  contractType: ContractPreference;
  salaryBrlMonthly: string;
  salaryUsdYearly: string;
  noticePeriod: string;
  workAuthorization: string;
  defaultLanguages: string;
  lgpdAutoRedact: boolean;
  redactedCount: number;
  theme: 'dark' | 'light';
  copilotSide: 'right' | 'left';
  /**
   * Application profile (device-local; not synced to Firestore until the rules
   * whitelist these keys). Answers screening questions so the user is never asked twice.
   */
  currentSalaryBrlMonthly?: string;
  /** Free text range, e.g. "12000-14000" or "R$ 12.000 a R$ 14.000". */
  expectedSalaryRangeBrl?: string;
  /** Comma-separated motivations, e.g. "Crescimento profissional, cultura, inovação". */
  applicationMotivations?: string;
}

export type FollowUpChannel = 'Email' | 'LinkedIn DM' | 'WhatsApp';

export interface FollowUpMessageResult {
  channel: FollowUpChannel;
  subject?: string;
  body: string;
}

export interface AppExportBundle {
  version: number;
  exportedAt: string;
  resumes: ResumeProfile[];
  activeResumeId: string;
  trackedJobs: TrackedJob[];
  interviewHistory: InterviewReport[];
  settings: UserSettings;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export type TrustVerdict = 'verified' | 'caution' | 'high_risk';

export type GeoEligibility =
  | 'latam_brazil_friendly'
  | 'global_remote'
  | 'brazil_only'
  | 'us_eu_restricted'
  | 'unknown';

export interface ExploredJobLead {
  id: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  url: string;
  summary: string;
  whyItFits: string;
  matchedSkills: string[];
  matchEstimate?: number;
  trustScore?: number;
  trustVerdict?: TrustVerdict;
  eligibility?: GeoEligibility;
  isEligibleForBrazil?: boolean;
  positiveSignals?: string[];
  redFlags?: string[];
  publishedAt?: string;
  postedDaysAgo?: number | null;
  domainFitLabel?: string;
  sourceName?: string;
  recruiterEmail?: string;
  applicationChannel?: LinkedInApplicationChannel;
  fullDescription?: string;
}

export interface AutopilotJobResult {
  jobId: string;
  title: string;
  company: string;
  atsType: string;
  url: string;
  status:
    | 'queued'
    | 'running'
    | 'filled_dry_run'
    | 'submitted'
    | 'needs_human_captcha'
    | 'skipped_duplicate'
    | 'skipped_low_trust'
    | 'failed';
  fieldsDetected: number;
  fieldsFilled: number;
  repeaterEduFilled: number;
  repeaterExpFilled: number;
  captchaDetected: boolean;
  screenshotUrl?: string;
  message: string;
  finishedAt?: string;
}

export interface AutopilotRunState {
  runId: string;
  running: boolean;
  mode: 'dry_run' | 'auto_submit';
  startedAt: string;
  finishedAt?: string;
  total: number;
  completed: number;
  dailyAppliedCount: number;
  maxPerDay: number;
  currentJobLabel?: string;
  results: AutopilotJobResult[];
}

export interface ExploreJobsResult {
  jobs: ExploredJobLead[];
  sources: GroundingSource[];
  searchNote: string;
}

export type LinkedInApplicationChannel = 'email' | 'form_link' | 'both' | 'unknown';

export interface LinkedInEmailApplicationDraft {
  sourceUrl?: string;
  rawPostText: string;
  applicationChannel: LinkedInApplicationChannel;
  recruiterEmail: string;
  recruiterName: string;
  applicationUrl: string;
  jobTitle: string;
  company: string;
  location: string;
  salaryMentioned: string;
  language: JobLanguage;
  asksForSalaryExpectation: boolean;
  requestedSubjectFormat: string;
  emailSubject: string;
  emailBody: string;
  extractedJobDescription: string;
  yearsOfExperienceUsed: string;
}

export interface HonestTailorChangeItem {
  section: string;
  whatChanged: string;
  truthfulnessBasis: string;
}

export interface HonestTailoredResumeResult {
  tailoredResume: ResumeProfile;
  changesLog: HonestTailorChangeItem[];
  untouchedGaps: string[];
  matchSummary: string;
}

export type ApplicationRouteType = 'direct_email' | 'assisted_sidepanel' | 'auto_eligible';

export type ExpressQueueItemStatus = 'ready' | 'opened' | 'submitted' | 'skipped';

export interface ExpressQueueItem {
  jobId: string;
  position: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  url: string;
  recruiterEmail?: string;
  matchEstimate: number;
  matchedSkills: string[];
  missingSkills: string[];
  routeType: ApplicationRouteType;
  routeReasonPt: string;
  routeReasonEn: string;
  estimatedSecondsHuman: number;
  preComputedPitch: string;
  status: ExpressQueueItemStatus;
  preparedAt: string;
}

export interface ExpressQueueState {
  queueId: string;
  version: string;
  createdAt: string;
  resumeId: string;
  resumeLabel: string;
  activeIndex: number;
  estimatedTotalSeconds: number;
  items: ExpressQueueItem[];
}

export type DailyRadarStatus = 'pending' | 'liked' | 'saved' | 'dismissed';

export type DailyRadarAction = 'like' | 'save' | 'dismiss' | 'undo';

export interface DailyRecommendationItem {
  id: string;
  canonicalKey: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  atsType: AtsPlatform;
  language: JobLanguage;
  url: string;
  summary: string;
  whyItFits: string;
  recruiterEmail?: string;
  publishedAt?: string;
  postedHoursAgo: number | null;
  freshnessLabelPt: string;
  freshnessLabelEn: string;
  sourceName?: string;
  trustScore: number;
  trustVerdict: TrustVerdict;
  eligibility?: GeoEligibility;
  matchEstimate: number;
  matchedSkills: string[];
  missingSkills: string[];
  routeType: ApplicationRouteType;
  routeReasonPt: string;
  routeReasonEn: string;
  estimatedSecondsHuman: number;
  preComputedPitch: string;
  status: DailyRadarStatus;
  discoveredAt: string;
  triagedAt?: string;
  /** Phase 2 (R1/R3): deterministic relevance ranking. Optional for legacy stores. */
  lane?: RadarLane;
  relevanceScore?: number;
  roleFamily?: RoleFamily;
  primaryStack?: string | null;
  rankReasonsPt?: string[];
  rankReasonsEn?: string[];
}

export interface DailyRadarStats {
  totalScanned: number;
  freshMatches: number;
  skippedDismissed: number;
  skippedAlreadyApplied: number;
  /** Jobs hidden because their primary stack / level is off the CV (R1). */
  skippedOffStack?: number;
  pendingCount: number;
  likedCount: number;
  savedCount: number;
  dismissedCount: number;
}

export interface DailyRadarStore {
  version: string;
  lastRunAt: string | null;
  lastRunSource: 'automation' | 'manual' | null;
  windowHours: number;
  query: string;
  candidateLabel: string;
  stats: DailyRadarStats;
  items: DailyRecommendationItem[];
  dismissedKeys: string[];
  appliedKeys: string[];
  activeProfileSnapshot?: {
    query: string;
    resume: ResumeProfile;
    updatedAt: string;
  };
  /** R4: rolling observations of every harvested job (first time seen), for the market thermometer. */
  marketObservations?: MarketObservation[];
  /** R4: computed on read for the client (never persisted). */
  thermometer?: MarketThermometer;
  /** R2: pagination cursor for the infinite feed ("load more"). */
  feedCursor?: {
    query: string;
    adjacentQueries: string[];
    nextPage: number;
    hasMore: boolean;
    updatedAt: string;
  };
}

export type InterviewSuggestionStatus = 'pending' | 'approved' | 'dismissed';

export interface TrackedJobSnapshot {
  id: string;
  company: string;
  title: string;
  url?: string;
  recruiterEmail?: string;
  stage: JobStage;
}

export interface RawInterviewEmailInput {
  gmailMessageId: string;
  threadId?: string;
  receivedAt: string;
  fromEmail: string;
  fromName?: string;
  subject: string;
  snippet?: string;
  bodyText?: string;
  calendarConflictWarning?: string;
  /** Where the message came from. Absent = Gmail. */
  channel?: InterviewChannel;
  companyHint?: string;
  roleHint?: string;
  recruiterName?: string;
  recruiterAgency?: string;
  viaHunter?: boolean;
  /** Conversation URL (LinkedIn DM) when known. */
  sourceUrl?: string;
}

export type InterviewChannel = 'gmail' | 'linkedin_dm';

export interface InterviewSuggestion {
  id: string;
  gmailMessageId: string;
  threadId?: string;
  receivedAt: string;
  fromEmail: string;
  fromName?: string;
  subject: string;
  snippet: string;
  company: string;
  roleTitle?: string;
  matchedTrackedJobId?: string;
  proposedStartIso?: string;
  proposedEndIso?: string;
  timezone: string;
  meetingUrl?: string;
  interviewTypeLabel?: string;
  confidence: 'high' | 'medium';
  matchedSignals: string[];
  calendarConflictWarning?: string;
  status: InterviewSuggestionStatus;
  createdAt: string;
  decidedAt?: string;
  calendarEventLink?: string;
  channel?: InterviewChannel;
  recruiterName?: string;
  recruiterAgency?: string;
  viaHunter?: boolean;
  sourceUrl?: string;
}

export interface InterviewSuggestionsStore {
  version: string;
  lastScanAt: string | null;
  lastScanSource: 'automation' | 'manual' | null;
  scannedMessagesCount: number;
  suggestions: InterviewSuggestion[];
  dismissedMessageIds: string[];
  trackedCompaniesSnapshot: TrackedJobSnapshot[];
}



