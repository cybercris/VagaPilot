import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Kanban,
  Loader2,
  Mail,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtsPlatform,
  ClosedSubStatus,
  FollowUpChannel,
  FollowUpMessageResult,
  JobLanguage,
  JobStage,
  ResumeProfile,
  TrackedJob,
} from '../core/types';
import {
  extractJobDetails,
  generateFollowUpMessage,
  type GeminiClientOptions,
} from '../core/geminiService';

import { getUiCopy, type AppLocale } from '../core/i18n';
import { InterviewRadarPanel } from './InterviewRadarPanel';
import {
  formatJournalText,
  mergeJournalIntoNotes,
  parseApplicationRecord,
  parseJournalText,
  splitNotesAndJournal,
} from '../core/applicationJournal';

interface JobTrackerProps {
  jobs: TrackedJob[];
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  locale?: AppLocale;
  onExploreJobs?: () => void;
  onSendTrackingReceipt?: (job: TrackedJob) => Promise<void>;
  onAddJob: (job: TrackedJob) => void;
  onUpdateJob: (job: TrackedJob) => void;
  onDeleteJobs: (ids: string[]) => void;
  /** Merge-import of jobs from a JSON file (never wipes existing jobs). */
  onImportJobs?: (rawJson: string) => void;
  geminiOptions: GeminiClientOptions;
  gmailAccessToken?: string | null;
  onConnectGoogle?: () => Promise<string | null>;
}

const STAGES: JobStage[] = ['Bookmarked', 'Applied', 'Interview', 'Offer', 'Closed'];
const STAGE_LABELS_PT: Record<JobStage, string> = {
  Bookmarked: 'Salvas',
  Applied: 'Aplicadas',
  Interview: 'Entrevista',
  Offer: 'Proposta',
  Closed: 'Encerradas',
};
const CLOSED_SUBSTATUSES: ClosedSubStatus[] = ['Rejected', 'No response', 'Withdrawn'];

type SortKey = 'matchScore' | 'createdAt' | 'company' | 'stage';

export function JobTracker({
  jobs,
  resumes,
  activeResume,
  locale = 'pt-BR',
  onExploreJobs,
  onSendTrackingReceipt,
  onAddJob,
  onUpdateJob,
  onDeleteJobs,
  onImportJobs,
  geminiOptions,
  gmailAccessToken,
  onConnectGoogle,
}: JobTrackerProps) {
  const copy = getUiCopy(locale);
  const isPt = locale === 'pt-BR';
  const [sendingReceiptId, setSendingReceiptId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [draggedJobId, setDraggedJobId] = useState<string | null>(null);

  // Slide-over selected job
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === activeJobId) || null,
    [jobs, activeJobId]
  );
  const selectedSplit = useMemo(
    () => splitNotesAndJournal(selectedJob?.notes),
    [selectedJob?.notes]
  );

  // Follow-up generator state
  const [followUpChannel, setFollowUpChannel] = useState<FollowUpChannel>('Email');
  const [followUpLang, setFollowUpLang] = useState<JobLanguage>('en');
  const [followUpResult, setFollowUpResult] = useState<FollowUpMessageResult | null>(null);
  const [generatingFollowUp, setGeneratingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [copiedFollowUp, setCopiedFollowUp] = useState(false);

  // Add Job Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [rawPaste, setRawPaste] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newSalary, setNewSalary] = useState('');
  const [newAts, setNewAts] = useState<AtsPlatform>('Ashby');
  const [newLang, setNewLang] = useState<JobLanguage>('en');
  const [newStage, setNewStage] = useState<JobStage>('Bookmarked');
  const [newJournalText, setNewJournalText] = useState('');
  const [journalDraft, setJournalDraft] = useState<{ jobId: string; text: string } | null>(null);
  const [extractingNew, setExtractingNew] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Conversion Funnel Metrics
  const funnel = useMemo(() => {
    const totalSaved = jobs.length;
    const appliedOrBeyond = jobs.filter(
      (j) =>
        j.stage === 'Applied' ||
        j.stage === 'Interview' ||
        j.stage === 'Offer' ||
        (j.stage === 'Closed' && Boolean(j.appliedAt))
    ).length;
    const interviewedOrBeyond = jobs.filter(
      (j) => j.stage === 'Interview' || j.stage === 'Offer'
    ).length;
    const offers = jobs.filter((j) => j.stage === 'Offer').length;

    const interviewRate =
      appliedOrBeyond > 0 ? Math.round((interviewedOrBeyond / appliedOrBeyond) * 100) : 0;
    const offerRate =
      appliedOrBeyond > 0 ? Math.round((offers / appliedOrBeyond) * 100) : 0;

    return { totalSaved, appliedOrBeyond, interviewRate, offerRate };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? jobs.filter(
          (j) =>
            j.title.toLowerCase().includes(q) ||
            j.company.toLowerCase().includes(q) ||
            j.atsType.toLowerCase().includes(q) ||
            j.location.toLowerCase().includes(q)
        )
      : jobs;

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'matchScore') {
        cmp = (a.matchScore ?? -1) - (b.matchScore ?? -1);
      } else if (sortKey === 'company') {
        cmp = a.company.localeCompare(b.company);
      } else if (sortKey === 'stage') {
        cmp = STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage);
      } else {
        cmp = a.createdAt.localeCompare(b.createdAt);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [jobs, searchQuery, sortKey, sortAsc]);

  const moveJobStage = (job: TrackedJob, stage: JobStage, closedSubStatus?: ClosedSubStatus) => {
    const updated: TrackedJob = {
      ...job,
      stage,
      closedSubStatus:
        stage === 'Closed' ? closedSubStatus || job.closedSubStatus || 'No response' : undefined,
      appliedAt:
        stage === 'Applied' && !job.appliedAt ? new Date().toISOString() : job.appliedAt,
    };
    onUpdateJob(updated);
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'company');
    }
  };

  const selectedIdList = Object.entries(selectedIds)
    .filter(([, checked]) => checked)
    .map(([id]) => id);

  const handleBulkDelete = () => {
    if (selectedIdList.length === 0) return;
    onDeleteJobs(selectedIdList);
    setSelectedIds({});
    if (activeJobId && selectedIdList.includes(activeJobId)) {
      setActiveJobId(null);
    }
  };

  const handleBulkArchive = () => {
    for (const id of selectedIdList) {
      const target = jobs.find((j) => j.id === id);
      if (target) {
        moveJobStage(target, 'Closed', 'Withdrawn');
      }
    }
    setSelectedIds({});
  };

  const handleAutoFillAddModal = async () => {
    setModalError(null);
    if (rawPaste.trim().length < 20) {
      setModalError('Paste at least 20 characters of job text to auto-extract.');
      return;
    }
    setExtractingNew(true);
    try {
      const res = await extractJobDetails(rawPaste, newUrl, geminiOptions);
      setNewTitle(res.title);
      setNewCompany(res.company);
      setNewLocation(res.location);
      setNewSalary(res.salary);
      setNewAts(res.atsType);
      setNewLang(res.language);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Auto-extraction failed.');
    } finally {
      setExtractingNew(false);
    }
  };

  const handleCreateJob = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const record = parseApplicationRecord(newJournalText);
    const title = newTitle.trim() || record.job.title || '';
    const company = newCompany.trim() || record.job.company || '';
    if (!title || !company) {
      setModalError(
        isPt ? 'Cargo e empresa são obrigatórios.' : 'Role Title and Company are required.'
      );
      return;
    }
    const nowIso = new Date().toISOString();
    const journal = record.journal;
    if (journal && !journal.submittedAt && newStage !== 'Bookmarked') journal.submittedAt = nowIso;
    const created: TrackedJob = {
      id: `track-${Date.now()}`,
      title,
      company,
      location: newLocation.trim() || record.job.location || 'Remote',
      salary: newSalary.trim() || record.job.salary || 'Not specified',
      atsType: newAts,
      language: newLang,
      url: newUrl.trim() || record.job.url || undefined,
      description: rawPaste.trim() || `${title} at ${company}`,
      stage: newStage,
      appliedAt:
        newStage === 'Applied' ? journal?.submittedAt || nowIso : undefined,
      resumeIdUsed: activeResume.id,
      resumeLabelUsed: activeResume.label,
      createdAt: nowIso,
      notes: mergeJournalIntoNotes('', journal),
    };
    onAddJob(created);
    setAddModalOpen(false);
    setRawPaste('');
    setNewUrl('');
    setNewTitle('');
    setNewCompany('');
    setNewLocation('');
    setNewSalary('');
    setNewJournalText('');
  };

  const handleGenerateFollowUp = async () => {
    if (!selectedJob) return;
    setFollowUpError(null);
    setGeneratingFollowUp(true);
    try {
      const usedResume =
        resumes.find((r) => r.id === selectedJob.resumeIdUsed) || activeResume;
      const res = await generateFollowUpMessage(
        usedResume,
        selectedJob,
        followUpChannel,
        followUpLang,
        geminiOptions
      );
      setFollowUpResult(res);
    } catch (err) {
      setFollowUpError(err instanceof Error ? err.message : 'Follow-up generation failed.');
    } finally {
      setGeneratingFollowUp(false);
    }
  };

  const handleCopyFollowUp = async () => {
    if (!followUpResult) return;
    const text = followUpResult.subject
      ? `Subject: ${followUpResult.subject}\n\n${followUpResult.body}`
      : followUpResult.body;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFollowUp(true);
      setTimeout(() => setCopiedFollowUp(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col relative">
      {/* Top Conversion Funnel Strip */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-6 py-4">
        <div className="max-w-7xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {isPt ? 'Minhas Candidaturas' : 'My Applications'}
            </h1>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-8">
            <div>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {isPt ? 'Total Salvas' : 'Total Saved'}
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                {funnel.totalSaved}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {isPt ? 'Aplicadas' : 'Applied'}
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                {funnel.appliedOrBeyond}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {isPt ? 'Taxa de Entrevista' : 'Interview Rate'}
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {funnel.interviewRate}%
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {isPt ? 'Taxa de Proposta' : 'Offer Rate'}
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {funnel.offerRate}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <label htmlFor="tracker-search" className="sr-only">
                Search tracked jobs
              </label>
              <input
                id="tracker-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isPt ? 'Filtrar por cargo, empresa, ATS...' : 'Filter by role, company, ATS...'}
                className="h-8 pl-8 pr-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  viewMode === 'kanban'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Kanban className="w-3.5 h-3.5" />
                <span>Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>{isPt ? 'Tabela' : 'Table'}</span>
              </button>
            </div>

            {onImportJobs && (
              <label className="h-8 px-3 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-emerald-500">
                <span>{isPt ? 'Importar candidaturas' : 'Import applications'}</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  aria-label={isPt ? 'Importar candidaturas (arquivo JSON)' : 'Import applications (JSON file)'}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void file.text().then((raw) => onImportJobs(raw));
                  }}
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isPt ? 'Adicionar Vaga' : 'Add Job'}</span>
            </button>
          </div>
          </div>
        </div>
      </div>

      {/* Main Tracker Viewport */}
      <div className="flex-1 overflow-auto p-6">
        <div className="max-w-7xl mx-auto mb-5">
          <InterviewRadarPanel
            jobs={jobs}
            gmailAccessToken={gmailAccessToken}
            onConnectGoogle={onConnectGoogle}
            onAddJob={onAddJob}
            onUpdateJob={onUpdateJob}
          />
        </div>
        {jobs.length === 0 ? (
          <div className="max-w-xl mx-auto my-12 p-7 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 space-y-5">
            <div className="text-center space-y-1.5">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                {copy.tracker.emptyTitle}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {copy.tracker.emptyDesc}
              </p>
            </div>

            <ul className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-950 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
              <li className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">1.</span>
                <span>{copy.tracker.howItConnects1}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">2.</span>
                <span>{copy.tracker.howItConnects2}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">3.</span>
                <span>{copy.tracker.howItConnects3}</span>
              </li>
            </ul>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {onExploreJobs && (
                <button
                  type="button"
                  onClick={onExploreJobs}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
                >
                  {copy.tracker.goExploreBtn}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-medium transition-colors"
              >
                {copy.tracker.addManualBtn}
              </button>
            </div>
          </div>
        ) : viewMode === 'kanban' ? (
          /* KANBAN BOARD */
          <div className="flex gap-3.5 overflow-x-auto pb-2 items-stretch">
            {STAGES.map((stage) => {
              const colJobs = filteredJobs.filter((j) => j.stage === stage);
              return (
                <section
                  key={stage}
                  aria-label={`${stage} column`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (!draggedJobId) return;
                    const found = jobs.find((j) => j.id === draggedJobId);
                    if (found && found.stage !== stage) {
                      moveJobStage(found, stage);
                    }
                    setDraggedJobId(null);
                  }}
                  className="w-[235px] flex-1 min-w-[225px] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/60 dark:bg-zinc-900/40 p-3 flex flex-col min-h-[480px]"
                >
                  <div className="flex items-center justify-between px-1 pb-2.5 mb-2 border-b border-zinc-200 dark:border-zinc-800">
                    <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      {isPt ? STAGE_LABELS_PT[stage] : stage}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {colJobs.length}
                    </span>
                  </div>

                  <div className="space-y-2.5 flex-1">
                    {colJobs.map((job) => {
                      const stageIdx = STAGES.indexOf(job.stage);
                      const nextStage = stageIdx < STAGES.length - 1 ? STAGES[stageIdx + 1] : null;
                      return (
                        <div
                          key={job.id}
                          draggable
                          onDragStart={() => setDraggedJobId(job.id)}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2 hover:border-emerald-500/50 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveJobId(job.id);
                              setFollowUpLang(job.language);
                              setFollowUpResult(null);
                            }}
                            className="w-full text-left space-y-1 focus:outline-none"
                          >
                            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-50 leading-snug line-clamp-2">
                              {job.title}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {job.company} · {job.atsType}
                            </p>
                            {job.recruiterName && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {job.viaHunter ? 'via hunter ' : isPt ? 'contato: ' : 'contact: '}
                                {job.recruiterName}
                                {job.recruiterAgency ? ` (${job.recruiterAgency})` : ''}
                              </p>
                            )}
                          </button>

                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
                            {typeof job.matchScore === 'number' ? (
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  job.matchScore >= 75
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : job.matchScore >= 50
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {job.matchScore}% match
                              </span>
                            ) : (
                              <span className="text-zinc-400">Unscored</span>
                            )}

                            {job.stage === 'Closed' ? (
                              <select
                                aria-label={`Closed sub-status for ${job.title}`}
                                value={job.closedSubStatus || 'No response'}
                                onChange={(e) =>
                                  moveJobStage(job, 'Closed', e.target.value as ClosedSubStatus)
                                }
                                className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-700 dark:text-zinc-300"
                              >
                                {CLOSED_SUBSTATUSES.map((sub) => (
                                  <option key={sub} value={sub}>
                                    {sub}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              nextStage && (
                                <button
                                  type="button"
                                  onClick={() => moveJobStage(job, nextStage)}
                                  title={`Move ${job.title} to ${nextStage}`}
                                  aria-label={`${isPt ? 'Mover' : 'Move'} ${job.title} ${isPt ? 'para' : 'to'} ${isPt ? STAGE_LABELS_PT[nextStage] : nextStage}`}
                                  className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                                >
                                  <span>
                                    {isPt ? `Mover p/ ${STAGE_LABELS_PT[nextStage]}` : `Move to ${nextStage}`}
                                  </span>
                                  <ChevronRight className="w-3 h-3" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          /* SORTABLE TABLE VIEW */
          <div className="max-w-7xl mx-auto space-y-3">
            {selectedIdList.length > 0 && (
              <div className="px-4 py-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-emerald-800 dark:text-emerald-300">
                  {selectedIdList.length} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBulkArchive}
                    className="px-3 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 font-medium"
                  >
                    Archive (Closed)
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDelete}
                    className="px-3 py-1 rounded bg-rose-500 hover:bg-rose-400 text-white font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected</span>
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                    <th className="p-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all jobs"
                        checked={
                          filteredJobs.length > 0 &&
                          filteredJobs.every((j) => selectedIds[j.id])
                        }
                        onChange={(e) => {
                          const next: Record<string, boolean> = {};
                          if (e.target.checked) {
                            filteredJobs.forEach((j) => {
                              next[j.id] = true;
                            });
                          }
                          setSelectedIds(next);
                        }}
                      />
                    </th>
                    <th className="p-3 font-medium">Role</th>
                    <th className="p-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSort('company')}
                        className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        Company <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="p-3 font-medium">ATS</th>
                    <th className="p-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSort('stage')}
                        className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        Status <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="p-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('matchScore')}
                        className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        Match <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="p-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('createdAt')}
                        className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        Saved <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="p-3 font-medium text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filteredJobs.map((job) => (
                    <tr
                      key={job.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${job.title}`}
                          checked={Boolean(selectedIds[job.id])}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({ ...prev, [job.id]: e.target.checked }))
                          }
                        />
                      </td>
                      <td className="p-3 font-medium text-zinc-900 dark:text-zinc-100 max-w-[260px] truncate">
                        {job.title}
                      </td>
                      <td className="p-3 text-zinc-700 dark:text-zinc-300">{job.company}</td>
                      <td className="p-3 font-mono text-zinc-500 dark:text-zinc-400">
                        {job.atsType}
                      </td>
                      <td className="p-3">
                        <select
                          aria-label={`Stage for ${job.title}`}
                          value={job.stage}
                          onChange={(e) => moveJobStage(job, e.target.value as JobStage)}
                          className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-1 text-xs text-zinc-800 dark:text-zinc-200"
                        >
                          {STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-semibold">
                        {typeof job.matchScore === 'number' ? `${job.matchScore}%` : '—'}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {job.createdAt.slice(0, 10)}
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveJobId(job.id);
                            setFollowUpLang(job.language);
                            setFollowUpResult(null);
                          }}
                          className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Job Detail Slide-Over */}
      {selectedJob && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-label={`Details for ${selectedJob.title}`}
            className="w-full max-w-md h-full bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800 flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {selectedJob.company} · {selectedJob.atsType}
                </p>
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
                  {selectedJob.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveJobId(null)}
                aria-label="Close job details"
                className="p-1.5 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Linked Score & Stage */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Match Score</p>
                  <p className="font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {typeof selectedJob.matchScore === 'number'
                      ? `${selectedJob.matchScore}%`
                      : 'Not scored'}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                  <label
                    htmlFor="detail-stage"
                    className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Stage
                  </label>
                  <select
                    id="detail-stage"
                    value={selectedJob.stage}
                    onChange={(e) => moveJobStage(selectedJob, e.target.value as JobStage)}
                    className="w-full rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedJob.stage === 'Closed' && (
                <div>
                  <label
                    htmlFor="detail-closed-sub"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Closed Reason
                  </label>
                  <select
                    id="detail-closed-sub"
                    value={selectedJob.closedSubStatus || 'No response'}
                    onChange={(e) =>
                      moveJobStage(selectedJob, 'Closed', e.target.value as ClosedSubStatus)
                    }
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {CLOSED_SUBSTATUSES.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Direct Job URL, Location, Salary, Application Date & CV */}
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="detail-url"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                    >
                      {isPt ? 'Link Direto da Vaga' : 'Direct Job Posting URL'}
                    </label>
                    {selectedJob.url && /^https?:\/\//i.test(selectedJob.url) && (
                      <a
                        href={selectedJob.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="tracker-detail-open-url"
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{isPt ? 'Abrir vaga original' : 'Open job page'}</span>
                      </a>
                    )}
                  </div>
                  <input
                    id="detail-url"
                    type="url"
                    value={selectedJob.url || ''}
                    placeholder="https://..."
                    onChange={(e) => onUpdateJob({ ...selectedJob, url: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="detail-location"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      {isPt ? 'Localização' : 'Location'}
                    </label>
                    <input
                      id="detail-location"
                      type="text"
                      value={selectedJob.location || ''}
                      onChange={(e) => onUpdateJob({ ...selectedJob, location: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="detail-applied-at"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      {isPt ? 'Data de Aplicação' : 'Applied Date'}
                    </label>
                    <input
                      id="detail-applied-at"
                      type="date"
                      value={selectedJob.appliedAt ? selectedJob.appliedAt.slice(0, 10) : ''}
                      onChange={(e) =>
                        onUpdateJob({
                          ...selectedJob,
                          appliedAt: e.target.value ? `${e.target.value}T12:00:00.000Z` : undefined,
                        })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3" data-testid="detail-recruiter-fields">
                  <div>
                    <label
                      htmlFor="detail-recruiter-name"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      {isPt ? 'Recrutador(a) / hunter' : 'Recruiter / hunter'}
                    </label>
                    <input
                      id="detail-recruiter-name"
                      type="text"
                      maxLength={120}
                      value={selectedJob.recruiterName || ''}
                      onChange={(e) => onUpdateJob({ ...selectedJob, recruiterName: e.target.value || undefined })}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="detail-recruiter-agency"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      {isPt ? 'Consultoria (se hunter)' : 'Agency (if hunter)'}
                    </label>
                    <input
                      id="detail-recruiter-agency"
                      type="text"
                      maxLength={120}
                      value={selectedJob.recruiterAgency || ''}
                      onChange={(e) =>
                        onUpdateJob({
                          ...selectedJob,
                          recruiterAgency: e.target.value || undefined,
                          viaHunter: e.target.value ? true : selectedJob.viaHunter,
                        })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="detail-salary"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    {isPt ? 'Salário / Remuneração' : 'Salary / Compensation'}
                  </label>
                  <input
                    id="detail-salary"
                    type="text"
                    value={selectedJob.salary}
                    onChange={(e) => onUpdateJob({ ...selectedJob, salary: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="detail-cv"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    CV Version Used
                  </label>
                  <select
                    id="detail-cv"
                    value={selectedJob.resumeIdUsed || activeResume.id}
                    onChange={(e) => {
                      const picked = resumes.find((r) => r.id === e.target.value);
                      onUpdateJob({
                        ...selectedJob,
                        resumeIdUsed: picked?.id,
                        resumeLabelUsed: picked?.label,
                      });
                    }}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {resumes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="detail-apply-by"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      Apply-By Date
                    </label>
                    <input
                      id="detail-apply-by"
                      type="date"
                      value={selectedJob.applyByDate || ''}
                      onChange={(e) =>
                        onUpdateJob({ ...selectedJob, applyByDate: e.target.value })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="detail-follow-up"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      Follow-Up Date
                    </label>
                    <input
                      id="detail-follow-up"
                      type="date"
                      value={selectedJob.followUpDate || ''}
                      onChange={(e) =>
                        onUpdateJob({ ...selectedJob, followUpDate: e.target.value })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="detail-notes"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Notes
                  </label>
                  <textarea
                    id="detail-notes"
                    rows={3}
                    value={selectedSplit.freeNotes}
                    onChange={(e) =>
                      onUpdateJob({
                        ...selectedJob,
                        notes: mergeJournalIntoNotes(e.target.value, selectedSplit.journal),
                      })
                    }
                    placeholder="Recruiter name, interview feedback, salary band notes..."
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                {/* Application journal: exactly what was submitted */}
                <section
                  aria-labelledby="detail-journal-title"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4
                      id="detail-journal-title"
                      className="text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      {isPt ? 'Diário da candidatura' : 'Application journal'}
                    </h4>
                    {journalDraft?.jobId === selectedJob.id ? null : (
                      <button
                        type="button"
                        onClick={() =>
                          setJournalDraft({
                            jobId: selectedJob.id,
                            text: selectedSplit.journal ? formatJournalText(selectedSplit.journal) : '',
                          })
                        }
                        className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        {selectedSplit.journal
                          ? isPt ? 'Editar' : 'Edit'
                          : isPt ? 'Adicionar respostas enviadas' : 'Add submitted answers'}
                      </button>
                    )}
                  </div>

                  {journalDraft?.jobId === selectedJob.id ? (
                    <div className="space-y-2">
                      <label htmlFor="detail-journal-edit" className="sr-only">
                        {isPt ? 'Editar diário da candidatura' : 'Edit application journal'}
                      </label>
                      <textarea
                        id="detail-journal-edit"
                        rows={10}
                        value={journalDraft.text}
                        onChange={(e) => setJournalDraft({ jobId: selectedJob.id, text: e.target.value })}
                        placeholder={'Candidatura: 123\nHabilidades destacadas: React, Java\nP: Pergunta\nR: Resposta\nApresentação:\nTexto'}
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setJournalDraft(null)}
                          className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px]"
                        >
                          {isPt ? 'Cancelar' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateJob({
                              ...selectedJob,
                              notes: mergeJournalIntoNotes(
                                selectedSplit.freeNotes,
                                parseJournalText(journalDraft.text)
                              ),
                            });
                            setJournalDraft(null);
                          }}
                          className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-semibold"
                        >
                          {isPt ? 'Salvar diário' : 'Save journal'}
                        </button>
                      </div>
                    </div>
                  ) : selectedSplit.journal ? (
                    <div className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                      {(selectedSplit.journal.applicationId || selectedSplit.journal.applicationUrl) && (
                        <p>
                          <span className="text-zinc-500">{isPt ? 'Candidatura: ' : 'Application: '}</span>
                          {selectedSplit.journal.applicationUrl &&
                          /^https?:\/\//i.test(selectedSplit.journal.applicationUrl) ? (
                            <a
                              href={selectedSplit.journal.applicationUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              {selectedSplit.journal.applicationId || selectedSplit.journal.applicationUrl}
                            </a>
                          ) : (
                            selectedSplit.journal.applicationId
                          )}
                          {selectedSplit.journal.submittedVia ? ` · ${selectedSplit.journal.submittedVia}` : ''}
                        </p>
                      )}
                      {selectedSplit.journal.highlightedSkills.length > 0 && (
                        <p>
                          <span className="text-zinc-500">
                            {isPt ? 'Habilidades destacadas: ' : 'Highlighted skills: '}
                          </span>
                          {selectedSplit.journal.highlightedSkills.join(', ')}
                        </p>
                      )}
                      {selectedSplit.journal.answers.length > 0 && (
                        <ol className="space-y-1.5 list-decimal pl-4">
                          {selectedSplit.journal.answers.map((a, i) => (
                            <li key={`${i}-${a.question.slice(0, 20)}`}>
                              <p className="font-medium text-zinc-800 dark:text-zinc-200">{a.question}</p>
                              <p className="whitespace-pre-wrap">{a.answer || '—'}</p>
                            </li>
                          ))}
                        </ol>
                      )}
                      {selectedSplit.journal.introText && (
                        <div>
                          <p className="text-zinc-500">{isPt ? 'Apresentação enviada:' : 'Intro sent:'}</p>
                          <p className="whitespace-pre-wrap">{selectedSplit.journal.introText}</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isPt
                        ? 'Nenhuma resposta registrada. Adicione o que foi enviado para revisar depois.'
                        : 'No answers recorded yet. Add what was submitted to review it later.'}
                    </p>
                  )}
                </section>
              </div>

              {/* 1-Click Follow-Up Message Generator */}
              <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-500" />
                  <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    1-Click 7-Day Follow-Up Generator
                  </h3>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Follow-up channel"
                    value={followUpChannel}
                    onChange={(e) => setFollowUpChannel(e.target.value as FollowUpChannel)}
                    className="h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="Email">Email</option>
                    <option value="LinkedIn DM">LinkedIn DM</option>
                    <option value="WhatsApp">WhatsApp</option>
                  </select>
                  <select
                    aria-label="Follow-up language"
                    value={followUpLang}
                    onChange={(e) => setFollowUpLang(e.target.value as JobLanguage)}
                    className="h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="en">English</option>
                    <option value="pt-BR">Portuguese (PT-BR)</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateFollowUp}
                  disabled={generatingFollowUp}
                  className="w-full py-2 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  {generatingFollowUp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {generatingFollowUp ? 'Drafting...' : `Generate ${followUpChannel} Follow-Up`}
                  </span>
                </button>

                {followUpError && (
                  <p className="text-xs text-rose-500">{followUpError}</p>
                )}

                {followUpResult && (
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-2 text-xs">
                    {followUpResult.subject && (
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                        Subject: {followUpResult.subject}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      {followUpResult.body}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyFollowUp}
                      className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1"
                    >
                      {copiedFollowUp ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedFollowUp ? 'Copied' : 'Copy Message'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteJobs([selectedJob.id]);
                    setActiveJobId(null);
                  }}
                  className="px-3 py-1.5 rounded-md border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isPt ? 'Excluir' : 'Delete Job'}</span>
                </button>
                {onSendTrackingReceipt && (
                  <button
                    type="button"
                    disabled={sendingReceiptId === selectedJob.id}
                    onClick={async () => {
                      setSendingReceiptId(selectedJob.id);
                      try {
                        await onSendTrackingReceipt(selectedJob);
                      } finally {
                        setSendingReceiptId(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5"
                    title={isPt ? 'Envia um resumo estruturado desta candidatura para seu próprio Gmail' : 'Send a structured tracking receipt to your own Gmail'}
                  >
                    {sendingReceiptId === selectedJob.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Mail className="w-3.5 h-3.5" />
                    )}
                    <span>{isPt ? 'Recibo no Gmail' : 'Email Receipt'}</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveJobId(null)}
                className="px-4 py-1.5 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold"
              >
                {isPt ? 'Fechar' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Job Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateJob}
            role="dialog"
            aria-label="Add job to tracker"
            className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Quick Add Job to Tracker
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close modal"
                className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
              {modalError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="modal-raw-jd"
                    className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Paste Raw Job Text (optional for Gemini Auto-Fill)
                  </label>
                  <button
                    type="button"
                    onClick={handleAutoFillAddModal}
                    disabled={extractingNew}
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    {extractingNew ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    <span>{extractingNew ? 'Extracting...' : 'Auto-Fill with Gemini'}</span>
                  </button>
                </div>
                <textarea
                  id="modal-raw-jd"
                  rows={4}
                  value={rawPaste}
                  onChange={(e) => setRawPaste(e.target.value)}
                  placeholder="Paste the job posting text here and click Auto-Fill..."
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-title"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Role Title *
                  </label>
                  <input
                    id="modal-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-company"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Company *
                  </label>
                  <input
                    id="modal-company"
                    type="text"
                    value={newCompany}
                    onChange={(e) => setNewCompany(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-location"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Location
                  </label>
                  <input
                    id="modal-location"
                    type="text"
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    placeholder="Remote — Americas"
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-salary"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Salary
                  </label>
                  <input
                    id="modal-salary"
                    type="text"
                    value={newSalary}
                    onChange={(e) => setNewSalary(e.target.value)}
                    placeholder="$145,000/yr or R$ 18.000/mês"
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-ats"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    ATS Platform
                  </label>
                  <select
                    id="modal-ats"
                    value={newAts}
                    onChange={(e) => setNewAts(e.target.value as AtsPlatform)}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'].map(
                      (ats) => (
                        <option key={ats} value={ats}>
                          {ats}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="modal-stage"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Initial Stage
                  </label>
                  <select
                    id="modal-stage"
                    value={newStage}
                    onChange={(e) => setNewStage(e.target.value as JobStage)}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="modal-url"
                  className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                >
                  {isPt ? 'Link da vaga' : 'Job URL'}
                </label>
                <input
                  id="modal-url"
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://empresa.gupy.io/job/..."
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-journal"
                  className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                >
                  {isPt
                    ? 'Diário da candidatura (opcional) — o que foi enviado'
                    : 'Application journal (optional) — what was submitted'}
                </label>
                <textarea
                  id="modal-journal"
                  rows={6}
                  value={newJournalText}
                  onChange={(e) => setNewJournalText(e.target.value)}
                  placeholder={
                    'Candidatura: 123456\nLink da candidatura: https://...\nHabilidades destacadas: React, Java, AWS\nP: Pergunta da empresa\nR: Resposta enviada\nApresentação:\nTexto de apresentação enviado\n\n(ou cole um JSON com title, company, url e journal)'
                  }
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  {isPt
                    ? 'Fica salvo junto da vaga para você revisar depois cada resposta e texto enviados.'
                    : 'Saved with the job so you can review every answer and text you sent.'}
                </p>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="px-3.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold"
              >
                Save to Tracker
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
