import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  Loader2,
  Mic,
  MicOff,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  InterviewAnswer,
  InterviewQuestion,
  InterviewReport,
  InterviewType,
  JobLanguage,
  JobPosting,
  ResumeProfile,
  TrackedJob,
} from '../core/types';
import {
  evaluateInterviewSession,
  generateInterviewQuestions,
  type GeminiClientOptions,
} from '../core/geminiService';

interface MockInterviewProps {
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  trackedJobs: TrackedJob[];
  simulatorJobs: JobPosting[];
  history: InterviewReport[];
  onSaveReport: (report: InterviewReport) => void;
  geminiOptions: GeminiClientOptions;
}

const INTERVIEW_TYPES: InterviewType[] = [
  'Recruiter Screen',
  'Technical / System Design',
  'Behavioral — STAR Method',
  'Hiring Manager',
];

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function MockInterview({
  resumes,
  activeResume,
  trackedJobs,
  simulatorJobs,
  history,
  onSaveReport,
  geminiOptions,
}: MockInterviewProps) {
  const jobChoices = useMemo(() => {
    const raw: Array<{ id: string; title: string; company: string; description: string; language: JobLanguage }> = [
      ...trackedJobs.map((j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
        description: j.description,
        language: j.language,
      })),
      ...simulatorJobs.map((j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
        description: j.description,
        language: j.language,
      })),
    ];
    // Deduplicate by company + title so saved jobs never appear twice in Target Job Posting
    const seen = new Set<string>();
    return raw.filter((item) => {
      const k = `${item.company.trim().toLowerCase()}::${item.title.trim().toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [trackedJobs, simulatorJobs]);

  const [selectedJobId, setSelectedJobId] = useState(jobChoices[0]?.id || '');
  const [selectedResumeId, setSelectedResumeId] = useState(activeResume.id);
  const [interviewType, setInterviewType] = useState<InterviewType>('Behavioral — STAR Method');
  const [language, setLanguage] = useState<JobLanguage>('en');
  const [questionCount, setQuestionCount] = useState<3 | 5>(3);

  // Active session state
  const [phase, setPhase] = useState<'setup' | 'practice' | 'report'>('setup');
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<InterviewAnswer[]>([]);
  const [draftTranscript, setDraftTranscript] = useState('');
  const [usedVoiceForCurrent, setUsedVoiceForCurrent] = useState(false);

  // Speech recognition & TTS
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const [recording, setRecording] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  // Loading & errors
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<InterviewReport | null>(null);

  const selectedJob =
    jobChoices.find((j) => j.id === selectedJobId) || jobChoices[0];
  const selectedResume =
    resumes.find((r) => r.id === selectedResumeId) || activeResume;

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    setRecording(false);
  };

  const speakQuestion = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'pt-BR' ? 'pt-BR' : 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const toggleVoiceRecording = () => {
    setSpeechNotice(null);
    if (recording) {
      stopRecording();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setSpeechNotice(
        'Browser Web Speech API is not supported in this browser. Type your answer in the text box below.'
      );
      return;
    }

    const rec = new SpeechRec();
    rec.lang = language === 'pt-BR' ? 'pt-BR' : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    const baseText = draftTranscript.trim() ? `${draftTranscript.trim()} ` : '';

    rec.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        combined += event.results[i][0].transcript;
      }
      setDraftTranscript(`${baseText}${combined}`.trim());
      setUsedVoiceForCurrent(true);
    };
    rec.onerror = (event) => {
      setSpeechNotice(`Voice capture notice: ${event.error}. You can continue typing below.`);
      setRecording(false);
    };
    rec.onend = () => {
      setRecording(false);
    };

    recognitionRef.current = rec;
    setRecording(true);
    rec.start();
  };

  const handleStartSession = async () => {
    if (!selectedJob) return;
    setError(null);
    setLoading(true);
    try {
      const res = await generateInterviewQuestions(
        selectedResume,
        selectedJob,
        interviewType,
        language,
        questionCount,
        geminiOptions
      );
      setQuestions(res.questions);
      setCurrentIdx(0);
      setAnswers([]);
      setDraftTranscript('');
      setUsedVoiceForCurrent(false);
      setPhase('practice');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prepare interview questions.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitCurrentAnswer = async () => {
    stopRecording();
    const currentQ = questions[currentIdx];
    if (!currentQ) return;
    if (!draftTranscript.trim()) {
      setError('Please speak or type your answer before continuing.');
      return;
    }
    setError(null);

    const nextAnswers: InterviewAnswer[] = [
      ...answers,
      {
        questionId: currentQ.id,
        question: currentQ.question,
        transcript: draftTranscript.trim(),
        inputMode: usedVoiceForCurrent ? 'voice' : 'text',
      },
    ];
    setAnswers(nextAnswers);
    setDraftTranscript('');
    setUsedVoiceForCurrent(false);

    if (currentIdx + 1 < questions.length) {
      setCurrentIdx(currentIdx + 1);
      return;
    }

    // Final question answered -> evaluate session
    setLoading(true);
    try {
      const evalRes = await evaluateInterviewSession(
        selectedResume,
        selectedJob,
        interviewType,
        language,
        nextAnswers,
        geminiOptions
      );
      const report: InterviewReport = {
        id: `rep-${Date.now()}`,
        createdAt: new Date().toISOString(),
        jobTitle: selectedJob.title,
        company: selectedJob.company,
        resumeLabel: selectedResume.label,
        interviewType,
        language,
        overallScore: evalRes.overallScore,
        executiveSummary: evalRes.executiveSummary,
        questionReviews: evalRes.questionReviews,
      };
      onSaveReport(report);
      setActiveReport(report);
      setPhase('report');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to score interview.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Ethical Pre-Interview Banner */}
        <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
              Ethical Pre-Interview Rehearsal Coach
            </h1>
            <p className="text-xs text-emerald-800/90 dark:text-emerald-300/80 mt-0.5 leading-relaxed">
              Built strictly for structured pre-interview practice and post-answer coaching — never live interview cheating or stealth overlays. All sample rewrites stay grounded in your real resume.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Left Column */}
          <div className="lg:col-span-8 space-y-5">
            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* PHASE 1: SETUP */}
            {phase === 'setup' && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                    Configure Mock Interview Session
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Practice with Browser Web Speech API voice transcription or text input.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="int-job"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Target Job Posting
                    </label>
                    <select
                      id="int-job"
                      value={selectedJobId}
                      onChange={(e) => {
                        setSelectedJobId(e.target.value);
                        const match = jobChoices.find((j) => j.id === e.target.value);
                        if (match) setLanguage(match.language);
                      }}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      {jobChoices.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.title} — {j.company}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="int-resume"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Active Resume
                    </label>
                    <select
                      id="int-resume"
                      value={selectedResumeId}
                      onChange={(e) => setSelectedResumeId(e.target.value)}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      {resumes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="int-type"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Interview Round
                    </label>
                    <select
                      id="int-type"
                      value={interviewType}
                      onChange={(e) => setInterviewType(e.target.value as InterviewType)}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      {INTERVIEW_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="int-lang"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Language
                    </label>
                    <select
                      id="int-lang"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as JobLanguage)}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="en">English</option>
                      <option value="pt-BR">Portuguese (PT-BR)</option>
                    </select>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Question Count
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {([3, 5] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setQuestionCount(cnt)}
                          className={`py-2 rounded-md border text-xs font-semibold transition-colors ${
                            questionCount === cnt
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {cnt} Questions
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleStartSession}
                    disabled={loading}
                    className="px-5 py-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-2 transition-colors"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>{loading ? 'Preparing Questions...' : 'Start Practice Session'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* PHASE 2: INTERACTIVE PRACTICE */}
            {phase === 'practice' && questions[currentIdx] && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-mono tabular-nums">
                    Question {currentIdx + 1} of {questions.length} ·{' '}
                    {questions[currentIdx].focusArea}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakQuestion(questions[currentIdx].question)}
                    className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Read Aloud</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50 leading-snug">
                    {questions[currentIdx].question}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Coaching cue: {questions[currentIdx].tip}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="interview-answer-input"
                      className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Your Answer (Voice Transcript or Typed)
                    </label>
                    <button
                      type="button"
                      onClick={toggleVoiceRecording}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        recording
                          ? 'bg-rose-500 text-white'
                          : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
                      }`}
                    >
                      {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{recording ? 'Stop Recording' : 'Speak Answer (Web Speech API)'}</span>
                    </button>
                  </div>

                  {speechNotice && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">{speechNotice}</p>
                  )}

                  <textarea
                    id="interview-answer-input"
                    rows={6}
                    value={draftTranscript}
                    onChange={(e) => setDraftTranscript(e.target.value)}
                    placeholder="Speak using the mic button above or type your structured response here..."
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      stopRecording();
                      setPhase('setup');
                    }}
                    className="px-3 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-600 dark:text-zinc-300"
                  >
                    Abort Session
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitCurrentAnswer}
                    disabled={loading}
                    className="px-5 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>
                      {loading
                        ? 'Evaluating Interview...'
                        : currentIdx + 1 < questions.length
                        ? 'Save & Next Question'
                        : 'Finish & Score Interview'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* PHASE 3: SCORED REPORT */}
            {phase === 'report' && activeReport && (
              <div className="space-y-4">
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {activeReport.interviewType} · {activeReport.company}
                      </p>
                      <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                        {activeReport.jobTitle}
                      </h2>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                        Overall Score
                      </span>
                      <span
                        className={`font-mono text-3xl font-bold tabular-nums ${
                          activeReport.overallScore >= 75
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : activeReport.overallScore >= 55
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {activeReport.overallScore}/100
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    {activeReport.executiveSummary}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPhase('setup')}
                    className="px-4 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Start New Rehearsal
                  </button>
                </div>

                {activeReport.questionReviews.map((rev, idx) => (
                  <div
                    key={`${rev.questionId}-${idx}`}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Q{idx + 1}. {rev.question}
                      </h3>
                      <span className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                        {rev.score}/100
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                          What Worked
                        </p>
                        <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          {rev.whatWorked}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg border border-amber-500/25 bg-amber-500/5">
                        <p className="font-semibold text-amber-700 dark:text-amber-400 mb-1">
                          Missing STAR / Technical Depth
                        </p>
                        <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          {rev.missingElements}
                        </p>
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        Stronger Sample Rewrite (Grounded in Your Resume)
                      </p>
                      <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {rev.sampleRewrite}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Saved Report History */}
          <div className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Practice History ({history.length})
              </h2>
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Completed mock interviews are saved locally here so you can compare progress across rounds.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {history.map((rep) => (
                  <li key={rep.id} className="py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReport(rep);
                        setPhase('report');
                      }}
                      className="w-full text-left flex items-start justify-between gap-2 hover:opacity-80"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {rep.jobTitle}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {rep.company} · {rep.interviewType}
                        </p>
                        <p className="font-mono text-[10px] text-zinc-400 mt-0.5">
                          {rep.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                        {rep.overallScore}%
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
