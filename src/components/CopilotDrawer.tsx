import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  FileEdit,
  FileText,
  Loader2,
  MessageSquare,
  Printer,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AutofillMapping,
  ChatMessage,
  CoverLetterTone,
  JobLanguage,
  JobPosting,
  JobStage,
  MatchEvidence,
  ResumeProfile,
  SimulatorFormField,
  UserSettings,
} from '../core/types';
import { computeInstantLocalPreScan, computeMatchScore } from '../core/scoring';
import { runHeuristicAutofill } from '../core/autofillEngine';
import {
  analyzeJobMatch,
  generateCoverLetter,
  resolveAutofillQuestions,
  sendCareerChat,
  type GeminiClientOptions,
} from '../core/geminiService';

export type CopilotTab = 'match' | 'autofill' | 'cover' | 'chat';

interface CopilotDrawerProps {
  open: boolean;
  side: 'right' | 'left';
  locale?: 'pt-BR' | 'en';
  onToggleSide: () => void;
  onClose: () => void;
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  onSelectResume: (id: string) => void;
  activeJob: JobPosting;
  settings: UserSettings;
  geminiOptions: GeminiClientOptions;
  matchCache: Record<string, MatchEvidence>;
  onSaveMatchEvidence: (jobId: string, evidence: MatchEvidence) => void;
  onSaveJobToTracker: (stage: JobStage, matchScore?: number, evidence?: MatchEvidence) => void;
  onMarkJobApplied: () => void;
  onTailorCvToJob: (missingSkills: string[]) => void;
  onExploreSimilarJobs: (roleQuery: string) => void;
  onApplyAutofillToSimulator: (mappings: AutofillMapping[]) => void;
  onPrintCoverLetter: (letter: string, jobTitle: string, company: string) => void;
}

const LIVE_PASTE_STANDARD_FIELDS: SimulatorFormField[] = [
  { id: 'fullName', name: 'fullName', label: 'Full Name', type: 'text', required: true, semanticHint: 'fullName' },
  { id: 'email', name: 'email', label: 'Email', type: 'email', required: true, semanticHint: 'email' },
  { id: 'phone', name: 'phone', label: 'Phone / WhatsApp', type: 'tel', required: true, semanticHint: 'phone' },
  { id: 'location', name: 'location', label: 'Location', type: 'text', required: true, semanticHint: 'location' },
  { id: 'linkedin', name: 'linkedin', label: 'LinkedIn', type: 'url', required: true, semanticHint: 'linkedin' },
  { id: 'github', name: 'github', label: 'GitHub', type: 'url', required: false, semanticHint: 'github' },
  { id: 'contractType', name: 'contractType', label: 'Contract Type (CLT / PJ)', type: 'text', required: false, semanticHint: 'contractType' },
  { id: 'salaryExpectation', name: 'salaryExpectation', label: 'Salary Expectation', type: 'text', required: false, semanticHint: 'salaryExpectation' },
  { id: 'resumeFile', name: 'resumeFile', label: 'Resume PDF', type: 'file', required: true, semanticHint: 'resumeFile' },
];

const QUICK_CHAT_PROMPTS = [
  'How do I explain my missing skills?',
  'Draft a LinkedIn message to the recruiter',
  'Compare CLT vs PJ offer',
];

export function CopilotDrawer({
  open,
  side,
  locale = 'pt-BR',
  onToggleSide,
  onClose,
  resumes,
  activeResume,
  onSelectResume,
  activeJob,
  settings,
  geminiOptions,
  matchCache,
  onSaveMatchEvidence,
  onSaveJobToTracker,
  onMarkJobApplied,
  onTailorCvToJob,
  onExploreSimilarJobs,
  onApplyAutofillToSimulator,
  onPrintCoverLetter,
}: CopilotDrawerProps) {
  const isPt = locale === 'pt-BR';
  const [tab, setTab] = useState<CopilotTab>('match');

  // Close drawer cleanly when user presses Escape (WCAG 2.2 AA keyboard UX)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Match tab state
  const [analyzingMatch, setAnalyzingMatch] = useState(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [deepAuditing, setDeepAuditing] = useState(false);
  const matchInFlightRef = React.useRef(false);
  const [selectedSkillEvidence, setSelectedSkillEvidence] = useState<{
    name: string;
    matched: boolean;
    evidence: string | null;
  } | null>(null);
  const [saveStage, setSaveStage] = useState<JobStage>('Bookmarked');
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Autofill tab state
  const [autofillMappings, setAutofillMappings] = useState<AutofillMapping[]>([]);
  const [unresolvedFields, setUnresolvedFields] = useState<SimulatorFormField[]>([]);
  const [resolvingAi, setResolvingAi] = useState(false);
  const [autofillError, setAutofillError] = useState<string | null>(null);
  const [filledSuccess, setFilledSuccess] = useState(false);
  const [markedApplied, setMarkedApplied] = useState(false);

  // Cover letter state
  const [coverLang, setCoverLang] = useState<JobLanguage>(activeJob.language);
  const [coverTone, setCoverTone] = useState<CoverLetterTone>('Direct & Technical');
  const [coverLetter, setCoverLetter] = useState('');
  const [generatingCover, setGeneratingCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [copiedCover, setCopiedCover] = useState(false);

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const matchCacheKey = `${activeJob.id}::${activeResume.id}`;
  const currentEvidence = matchCache[matchCacheKey] || null;
  const scoreBreakdown = useMemo(
    () => (currentEvidence ? computeMatchScore(currentEvidence) : null),
    [currentEvidence]
  );
  const instantPreScan = useMemo(() => {
    const expBlob = activeResume.experiences.flatMap((e) => [e.role, ...e.bullets]).join(' ');
    return computeInstantLocalPreScan(
      activeResume.skills,
      `${activeResume.summary} ${expBlob}`,
      activeJob.description
    );
  }, [activeResume, activeJob.description]);

  // Recompute Stage 1 zero-token heuristic autofill whenever job, resume, or settings change
  useEffect(() => {
    const fields: SimulatorFormField[] = activeJob.isSimulator
      ? activeJob.applicationFields || []
      : [
          ...LIVE_PASTE_STANDARD_FIELDS,
          ...(activeJob.customQuestions || []).map((q, i) => ({
            id: `custom-q-${i + 1}`,
            name: `custom-q-${i + 1}`,
            label: q,
            type: 'textarea' as const,
            required: false,
          })),
        ];

    const { resolved, unresolved } = runHeuristicAutofill(
      fields,
      activeResume,
      settings,
      activeJob
    );
    setAutofillMappings(resolved);
    setUnresolvedFields(unresolved);
    setFilledSuccess(false);
    setMarkedApplied(false);
    setAutofillError(null);
    setCoverLang(activeJob.language);
    setSelectedSkillEvidence(null);
  }, [activeJob, activeResume, settings]);

  useEffect(() => {
    if (!analyzingMatch && !deepAuditing) {
      setScanElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setScanElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [analyzingMatch, deepAuditing]);

  if (!open) return null;

  const handleAnalyzeMatch = async (mode: 'fast' | 'deep' = 'deep', force = false) => {
    // Strict synchronous lock prevents rapid double-clicks from spawning duplicate Gemini calls
    if (matchInFlightRef.current || analyzingMatch || deepAuditing) return;
    matchInFlightRef.current = true;
    setMatchError(null);
    if (mode === 'deep') {
      setDeepAuditing(true);
    } else {
      setAnalyzingMatch(true);
    }
    try {
      const forceRefresh = force || Boolean(currentEvidence);
      const evidence = await analyzeJobMatch(
        activeResume,
        activeJob,
        geminiOptions,
        forceRefresh,
        mode
      );
      onSaveMatchEvidence(matchCacheKey, evidence);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Match analysis failed.');
    } finally {
      matchInFlightRef.current = false;
      if (mode === 'deep') {
        setDeepAuditing(false);
      } else {
        setAnalyzingMatch(false);
      }
    }
  };

  const handleResolveAiQuestions = async (): Promise<AutofillMapping[]> => {
    if (unresolvedFields.length === 0) return [];
    setAutofillError(null);
    setResolvingAi(true);
    try {
      const aiMappings = await resolveAutofillQuestions(
        activeResume,
        activeJob,
        settings,
        unresolvedFields,
        geminiOptions
      );
      setAutofillMappings((prev) => {
        const filtered = prev.filter((m) => m.source !== 'ai');
        return [...filtered, ...aiMappings];
      });
      return aiMappings;
    } catch (err) {
      setAutofillError(err instanceof Error ? err.message : 'Failed to resolve AI screening fields.');
      return [];
    } finally {
      setResolvingAi(false);
    }
  };

  const handleUpdateMappingValue = (fieldId: string, value: string) => {
    setAutofillMappings((prev) =>
      prev.map((m) => (m.fieldId === fieldId ? { ...m, value } : m))
    );
  };

  const handleFillFormNow = async () => {
    setAutofillError(null);
    if (activeJob.isSimulator) {
      onApplyAutofillToSimulator(autofillMappings);
    } else {
      const formatted = autofillMappings
        .map((m) => `${m.label}: ${m.value}`)
        .join('\n\n');
      try {
        await navigator.clipboard.writeText(formatted);
      } catch {
        // Clipboard permission optional in headless/sandbox environments
      }
    }
    onSaveJobToTracker('Bookmarked', scoreBreakdown?.overallScore, currentEvidence || undefined);
    setFilledSuccess(true);
    setMarkedApplied(false);
  };

  const handlePrimaryStickyCta = async () => {
    setTab('autofill');
    if (unresolvedFields.length > 0 && !autofillMappings.some((m) => m.source === 'ai')) {
      // Fill heuristics immediately so the user sees instant response, then draft & inject AI answers
      const baseDeterministic = autofillMappings.filter((m) => m.source !== 'ai');
      if (activeJob.isSimulator) {
        onApplyAutofillToSimulator(baseDeterministic);
        onSaveJobToTracker('Bookmarked', scoreBreakdown?.overallScore, currentEvidence || undefined);
        setFilledSuccess(true);
      }
      const aiMappings = await handleResolveAiQuestions();
      if (aiMappings.length > 0 && activeJob.isSimulator) {
        onApplyAutofillToSimulator([...baseDeterministic, ...aiMappings]);
      }
    } else {
      await handleFillFormNow();
    }
  };

  const handleGenerateCover = async () => {
    setCoverError(null);
    setGeneratingCover(true);
    try {
      const res = await generateCoverLetter(
        activeResume,
        activeJob,
        coverLang,
        coverTone,
        geminiOptions
      );
      setCoverLetter(res.letter);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Cover letter generation failed.');
    } finally {
      setGeneratingCover(false);
    }
  };

  const handleCopyCover = async () => {
    if (!coverLetter.trim()) return;
    try {
      await navigator.clipboard.writeText(coverLetter);
      setCopiedCover(true);
      setTimeout(() => setCopiedCover(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleSendChat = async (promptText?: string) => {
    const content = (promptText ?? chatInput).trim();
    if (!content || sendingChat) return;
    setChatError(null);
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setSendingChat(true);
    try {
      const res = await sendCareerChat(
        activeResume,
        activeJob,
        settings,
        nextHistory,
        content,
        geminiOptions
      );
      setChatMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          content: res.reply,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Career Chat request failed.');
    } finally {
      setSendingChat(false);
    }
  };

  const coverWordCount = coverLetter.trim()
    ? coverLetter.trim().split(/\s+/).length
    : 0;

  return (
    <aside
      aria-label="VagaPilot Copilot Extension Sidebar"
      className={`no-print fixed inset-0 z-40 w-full h-[100dvh] lg:static lg:z-auto lg:w-[370px] shrink-0 flex flex-col bg-white dark:bg-zinc-900 ${
        side === 'right'
          ? 'lg:border-l border-zinc-200 dark:border-zinc-800'
          : 'lg:border-r border-zinc-200 dark:border-zinc-800'
      } lg:h-[calc(100vh-3.5rem)] lg:sticky lg:top-14`}
    >
      {/* Drawer Header */}
      <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 truncate">
              VagaPilot Copilot
            </h2>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
            {activeJob.company} · {activeJob.atsType}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleSide}
            title={`Dock to ${side === 'right' ? 'left' : 'right'}`}
            aria-label={`Dock Copilot to ${side === 'right' ? 'left' : 'right'}`}
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Collapse Copilot"
            aria-label="Collapse Copilot"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inline Active CV Switcher (OwlApply-style quick profile selector) */}
      <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 flex items-center justify-between gap-2">
        <label
          htmlFor="copilot-cv-select"
          className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 shrink-0"
        >
          <FileText className="w-3.5 h-3.5 text-emerald-500" />
          <span>{isPt ? 'Currículo Ativo' : 'Active CV'}</span>
        </label>
        <select
          id="copilot-cv-select"
          value={activeResume.id}
          onChange={(e) => onSelectResume(e.target.value)}
          className="flex-1 min-w-0 h-7 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate focus:outline-none focus:ring-1 focus:ring-emerald-500"
        >
          {resumes.map((cv) => (
            <option key={cv.id} value={cv.id}>
              {cv.sourcePdfName || cv.label}
            </option>
          ))}
        </select>
      </div>

      {/* Scrollable Drawer Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: MATCH (DETERMINISTIC SCORING) */}
        {tab === 'match' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {isPt ? 'Análise de Match (Deep Audit)' : 'Deterministic Match Analysis'}
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {isPt ? 'A IA extrai evidências · o score é calculado de forma determinística' : 'AI extracts evidence · score is calculated deterministically'}
                  {currentEvidence?.modelUsed ? ` · ${currentEvidence.modelUsed}` : ''}
                </p>
              </div>
              <button
                type="button"
                data-testid="analyze-fit-btn"
                onClick={() => handleAnalyzeMatch('deep', Boolean(currentEvidence))}
                disabled={analyzingMatch || deepAuditing}
                className="px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                {analyzingMatch || deepAuditing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Target className="w-3.5 h-3.5" />
                )}
                <span>
                  {analyzingMatch || deepAuditing
                    ? `${isPt ? 'Analisando' : 'Analyzing'} ${scanElapsedSec}s...`
                    : currentEvidence
                    ? (isPt ? 'Re-escanear' : 'Re-scan')
                    : (isPt ? 'Analisar Vaga' : 'Analyze Fit')}
                </span>
              </button>
            </div>

            {matchError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{matchError}</span>
              </div>
            )}

            {!currentEvidence || !scoreBreakdown ? (
              <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-4 space-y-3">
                <div className="text-center space-y-1.5">
                  <Target className="w-5 h-5 text-emerald-500 mx-auto" />
                  <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {analyzingMatch || deepAuditing
                      ? `${isPt ? 'Auditoria profunda em andamento' : 'Deep audit running'} (${scanElapsedSec}s)...`
                      : `Score ${activeResume.label} against ${activeJob.company}`}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    35% Skills · 45% Requirements (critical 2x) · 20% Responsibilities
                  </p>
                </div>

                {instantPreScan.matchedSkills.length + instantPreScan.missingSkills.length > 0 && (
                  <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-left">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {isPt ? 'Prévia Instantânea de Stack (0ms)' : 'Instant Stack Preview (0ms)'}
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                        ~{instantPreScan.estimatedSkillsPercent}% stack
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {instantPreScan.matchedSkills.map((s) => (
                        <span
                          key={s}
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        >
                          ✓ {s}
                        </span>
                      ))}
                      {instantPreScan.missingSkills.map((s) => (
                        <span
                          key={s}
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        >
                          ✕ {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Score Card */}
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-4 space-y-3">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {isPt ? 'Compatibilidade Geral' : 'Overall Match'}
                        </span>
                        {currentEvidence?.tier === 'deep' && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            {isPt ? 'Auditoria profunda' : 'Deep audit'}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={deepAuditing || analyzingMatch}
                          onClick={() => handleAnalyzeMatch('deep', true)}
                          data-testid="deep-audit-btn"
                          className="px-1.5 py-0.5 rounded text-[9px] font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          title={isPt ? 'Rodar uma nova verificação completa (cache de 7 dias)' : 'Run a fresh full verification (cached for 7 days)'}
                        >
                          {deepAuditing
                            ? (isPt ? 'Refinando...' : 'Refining...')
                            : currentEvidence?.tier === 'deep'
                            ? (isPt ? 'Reauditar' : 'Re-audit')
                            : (isPt ? 'Auditoria profunda' : 'Deep audit')}
                        </button>
                      </div>
                      <span
                        className={`font-mono text-4xl font-bold tabular-nums tracking-tight ${
                          scoreBreakdown.verdictTone === 'emerald'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : scoreBreakdown.verdictTone === 'amber'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {scoreBreakdown.overallScore}%
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                        scoreBreakdown.verdictTone === 'emerald'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : scoreBreakdown.verdictTone === 'amber'
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {scoreBreakdown.verdict}
                    </span>
                  </div>

                  {/* 3 Deterministic Progress Bars */}
                  <div className="space-y-2 pt-1">
                    {[
                      { label: 'Skills (35%)', value: scoreBreakdown.skillsScore },
                      { label: 'Requirements (45%)', value: scoreBreakdown.requirementsScore },
                      { label: 'Responsibilities (20%)', value: scoreBreakdown.responsibilitiesScore },
                    ].map((bar) => (
                      <div key={bar.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-600 dark:text-zinc-400">{bar.label}</span>
                          <span className="font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
                            {bar.value}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              bar.value >= 75
                                ? 'bg-emerald-500'
                                : bar.value >= 50
                                ? 'bg-amber-400'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${bar.value}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {scoreBreakdown.missingCriticalRequirements.length > 0 && (
                    <div className="p-2.5 rounded-md border border-rose-500/35 bg-rose-500/10 space-y-1">
                      <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Missing Critical Must-Haves ({scoreBreakdown.missingCriticalRequirements.length})</span>
                      </div>
                      <ul className="list-disc list-inside text-[11px] text-rose-700 dark:text-rose-300/90 space-y-0.5">
                        {scoreBreakdown.missingCriticalRequirements.map((reqText, idx) => (
                          <li key={idx} className="leading-snug">{reqText}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {currentEvidence.summaryAdvice && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-2 border-t border-zinc-200 dark:border-zinc-800 leading-relaxed">
                      {currentEvidence.summaryAdvice}
                    </p>
                  )}
                </div>

                {/* Skills Pills (X/Y) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Skills Match
                    </h4>
                    <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {scoreBreakdown.matchedSkillsCount}/{scoreBreakdown.totalSkillsCount}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {currentEvidence.skills.map((skill) => {
                      const lvl = skill.level || (skill.matched ? 'strong' : 'missing');
                      const pillCls =
                        lvl === 'strong'
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                          : lvl === 'partial'
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                            : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20';
                      return (
                        <button
                          key={skill.name}
                          type="button"
                          onClick={() => setSelectedSkillEvidence(skill)}
                          title={
                            lvl === 'strong'
                              ? `Forte: ${skill.evidence || 'Evidenciado no CV'}`
                              : lvl === 'partial'
                                ? `Parcial: ${skill.evidence || 'Menção parcial no CV'}`
                                : 'Ausente no currículo ativo'
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${pillCls}`}
                        >
                          {lvl === 'strong' ? (
                            <Check className="w-3 h-3 shrink-0" />
                          ) : lvl === 'partial' ? (
                            <span className="text-[10px] leading-none">◐</span>
                          ) : (
                            <X className="w-3 h-3 shrink-0" />
                          )}
                          <span>{skill.name}</span>
                        </button>
                      );
                    })}
                  </div>
                  {selectedSkillEvidence && (
                    <div className="p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-[11px] text-zinc-600 dark:text-zinc-300">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {selectedSkillEvidence.name}:
                      </span>{' '}
                      {selectedSkillEvidence.matched
                        ? selectedSkillEvidence.evidence || 'Supported in active resume.'
                        : 'Not evidenced in active resume — consider adding truthful adjacent projects in Resume Studio.'}
                    </div>
                  )}
                </div>

                {/* Requirements Checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Requirements Checklist
                    </h4>
                    <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {scoreBreakdown.strongRequirementsCount}/{scoreBreakdown.totalRequirementsCount}
                    </span>
                  </div>
                  <ul className="space-y-2">
                    {currentEvidence.requirements.map((req, idx) => {
                      const rating =
                        req.rating ||
                        (req.status === 'met' ? 'excellent' : req.status === 'partial' ? 'fair' : 'missing');
                      const ratingLabel =
                        rating === 'excellent'
                          ? 'Excelente'
                          : rating === 'good'
                          ? 'Bom'
                          : rating === 'fair'
                          ? 'Regular'
                          : 'Não mencionado';
                      const ratingTone =
                        rating === 'excellent'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : rating === 'good'
                          ? 'text-teal-600 dark:text-teal-400'
                          : rating === 'fair'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400';
                      return (
                        <li
                          key={`${req.text}-${idx}`}
                          className="p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/70 space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200 leading-snug">
                              {req.text}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                  req.criticality === 'critical'
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                    : req.criticality === 'important'
                                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30'
                                      : 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border-zinc-500/25'
                                }`}
                              >
                                {req.criticality === 'critical'
                                  ? 'Crítico'
                                  : req.criticality === 'important'
                                    ? 'Importante'
                                    : 'Desejável'}
                              </span>
                              <span className={`text-[10px] font-semibold ${ratingTone}`}>
                                {ratingLabel}
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {req.reason}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Responsibilities Checklist */}
                {currentEvidence.responsibilities.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Responsibilities Alignment
                      </h4>
                      <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                        {scoreBreakdown.strongResponsibilitiesCount}/{scoreBreakdown.totalResponsibilitiesCount}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {currentEvidence.responsibilities.map((resp, idx) => {
                        const rating =
                          resp.rating ||
                          (resp.status === 'aligned' || (!resp.status && resp.aligned)
                            ? 'excellent'
                            : resp.status === 'partial'
                            ? 'fair'
                            : 'missing');
                        const ratingLabel =
                          rating === 'excellent'
                            ? 'Excelente'
                            : rating === 'good'
                            ? 'Bom'
                            : rating === 'fair'
                            ? 'Regular'
                            : 'Não mencionado';
                        const ratingTone =
                          rating === 'excellent'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rating === 'good'
                            ? 'text-teal-600 dark:text-teal-400'
                            : rating === 'fair'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400';
                        return (
                          <li
                            key={`${resp.text}-${idx}`}
                            className="p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/70 space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200 leading-snug">
                                {resp.text}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {resp.criticality && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      resp.criticality === 'critical'
                                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                        : resp.criticality === 'important'
                                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30'
                                          : 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border-zinc-500/25'
                                    }`}
                                  >
                                    {resp.criticality === 'critical'
                                      ? 'Crítico'
                                      : resp.criticality === 'important'
                                        ? 'Importante'
                                        : 'Desejável'}
                                  </span>
                                )}
                                <span className={`text-[10px] font-semibold shrink-0 ${ratingTone}`}>
                                  {ratingLabel}
                                </span>
                              </div>
                            </div>
                            {resp.reason && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                {resp.reason}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {/* Match Actions */}
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <label htmlFor="copilot-save-stage" className="sr-only">
                      Tracker Stage
                    </label>
                    <select
                      id="copilot-save-stage"
                      value={saveStage}
                      onChange={(e) => setSaveStage(e.target.value as JobStage)}
                      className="h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-800 dark:text-zinc-200"
                    >
                      <option value="Bookmarked">Bookmarked</option>
                      <option value="Applied">Applied</option>
                      <option value="Interview">Interview</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        onSaveJobToTracker(saveStage, scoreBreakdown.overallScore, currentEvidence);
                        setSavedToast(`Saved to ${saveStage}`);
                        setTimeout(() => setSavedToast(null), 2200);
                      }}
                      className="flex-1 h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>{savedToast || 'Save Job to Tracker'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onTailorCvToJob(
                        currentEvidence.skills.filter((s) => !s.matched).map((s) => s.name)
                      )
                    }
                    className="w-full h-8 px-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Tailor CV to This Job</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onExploreSimilarJobs(activeJob.title)}
                    className="w-full h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-emerald-500/40 text-zinc-700 dark:text-zinc-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Compass className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Explore Similar Live Jobs</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: AUTOFILL (STRICT HUMAN-IN-THE-LOOP) */}
        {tab === 'autofill' && (
          <div className="space-y-3.5">
            {/* Safety Banner */}
            <div className="p-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 leading-relaxed">
                Fills fields and highlights them in green — NEVER submits automatically.
              </p>
            </div>

            {autofillError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{autofillError}</span>
              </div>
            )}

            {/* Action Controls (Always visible above scrollable field list) */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleFillFormNow}
                className="w-full py-2.5 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Check className="w-4 h-4" />
                <span>
                  {activeJob.isSimulator ? 'Fill Form Now' : 'Copy Structured Answers & Bookmark'}
                </span>
              </button>

              {unresolvedFields.length > 0 && (
                <button
                  type="button"
                  onClick={handleResolveAiQuestions}
                  disabled={resolvingAi}
                  className="w-full py-2 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-60 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors"
                >
                  {resolvingAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  <span>
                    {resolvingAi
                      ? 'Drafting AI answers...'
                      : `Resolve ${unresolvedFields.length} Dropdown / Screening Fields with AI`}
                  </span>
                </button>
              )}

              {filledSuccess && (
                <div className="p-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 space-y-2">
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                    {activeJob.isSimulator
                      ? 'Form populated & highlighted in green. Job auto-bookmarked in Tracker.'
                      : 'Structured answers copied & job bookmarked in Tracker.'}
                  </p>
                  {markedApplied ? (
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Marked as Applied in Job Tracker</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkJobApplied();
                        setMarkedApplied(true);
                      }}
                      className="w-full py-1.5 px-3 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity"
                    >
                      I submitted it → Mark Applied
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Editable Preview List */}
            <div className="space-y-2.5">
              {autofillMappings.map((item) => (
                <div
                  key={item.fieldId}
                  className="p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`af-${item.fieldId}`}
                      className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 truncate"
                      title={item.label}
                    >
                      {item.label}
                    </label>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase shrink-0 ${
                        item.source === 'heuristic'
                          ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                          : item.source === 'ai'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {item.source}
                    </span>
                  </div>
                  {item.value.length > 70 || item.source === 'ai' ? (
                    <textarea
                      id={`af-${item.fieldId}`}
                      rows={3}
                      value={item.value}
                      onChange={(e) => handleUpdateMappingValue(item.fieldId, e.target.value)}
                      className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  ) : (
                    <input
                      id={`af-${item.fieldId}`}
                      type="text"
                      value={item.value}
                      onChange={(e) => handleUpdateMappingValue(item.fieldId, e.target.value)}
                      className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: COVER LETTER */}
        {tab === 'cover' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="cover-lang"
                  className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                >
                  Language
                </label>
                <select
                  id="cover-lang"
                  value={coverLang}
                  onChange={(e) => setCoverLang(e.target.value as JobLanguage)}
                  className="w-full h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="en">English</option>
                  <option value="pt-BR">Portuguese (PT-BR)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="cover-tone"
                  className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                >
                  Tone
                </label>
                <select
                  id="cover-tone"
                  value={coverTone}
                  onChange={(e) => setCoverTone(e.target.value as CoverLetterTone)}
                  className="w-full h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="Direct & Technical">Direct & Technical</option>
                  <option value="Warm & Authentic">Warm & Authentic</option>
                  <option value="Executive">Executive</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateCover}
              disabled={generatingCover}
              className="w-full py-2 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              {generatingCover ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileEdit className="w-3.5 h-3.5" />
              )}
              <span>{generatingCover ? 'Writing short note (95–135w)...' : 'Generate Short Human Note'}</span>
            </button>

            {coverError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{coverError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                <label htmlFor="cover-letter-editor">Editable Cover Note (Target: 95–135w)</label>
                <span className="font-mono tabular-nums">{coverWordCount} words</span>
              </div>
              <textarea
                id="cover-letter-editor"
                rows={9}
                value={coverLetter}
                onChange={(e) => setCoverLetter(e.target.value)}
                placeholder="Click Generate to draft a short, authentic 2-paragraph note grounded in 1–2 real projects from your CV..."
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCover}
                disabled={!coverLetter.trim()}
                className="flex-1 h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5"
              >
                {copiedCover ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCover ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => onPrintCoverLetter(coverLetter, activeJob.title, activeJob.company)}
                disabled={!coverLetter.trim()}
                className="flex-1 h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: CAREER CHAT */}
        {tab === 'chat' && (
          <div className="flex flex-col h-full min-h-[380px] space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHAT_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSendChat(q)}
                  disabled={sendingChat}
                  className="text-left px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-emerald-500/50 text-[11px] text-zinc-700 dark:text-zinc-300 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>

            {chatError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300"
              >
                {chatError}
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
              {chatMessages.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-800 text-center space-y-1.5">
                  <MessageSquare className="w-5 h-5 text-emerald-500 mx-auto" />
                  <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Grounded in your active CV & {activeJob.company}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Ask in English or PT-BR about gap framing, recruiter outreach, or CLT vs PJ trade-offs.
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-emerald-500/15 border border-emerald-500/30 text-zinc-900 dark:text-zinc-100 ml-5'
                        : 'bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 mr-3'
                    }`}
                  >
                    {msg.content}
                  </div>
                ))
              )}
              {sendingChat && (
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 px-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                  <span>Thinking...</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="flex items-center gap-1.5 pt-1"
            >
              <label htmlFor="career-chat-input" className="sr-only">
                Ask Career Coach
              </label>
              <input
                id="career-chat-input"
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask about this role, gaps, or salary..."
                className="flex-1 h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                aria-label="Send chat message"
                className="h-9 w-9 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Sticky Primary CTA + 4 Bottom Extension Tabs */}
      <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-950/90 p-3 space-y-2.5">
        <button
          type="button"
          onClick={handlePrimaryStickyCta}
          disabled={resolvingAi}
          className="w-full py-2.5 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-bold tracking-tight flex items-center justify-center gap-2 transition-colors"
        >
          {resolvingAi ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>Fill Application for Me</span>
        </button>

        <div
          role="tablist"
          aria-label="Copilot tools"
          className="grid grid-cols-4 gap-1 pt-0.5"
        >
          {(
            [
              { id: 'match', label: 'Match', icon: Target },
              { id: 'autofill', label: 'Autofill', icon: Sparkles },
              { id: 'cover', label: 'Cover Letter', icon: FileText },
              { id: 'chat', label: 'Career Chat', icon: MessageSquare },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`py-1.5 px-1 rounded-md flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-700 dark:bg-zinc-800 dark:text-emerald-400'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
