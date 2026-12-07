import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookmarkPlus,
  Bot,
  Building2,
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  Chrome,
  Compass,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Linkedin,
  Loader2,
  Mail,
  MapPin,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  SquareStop,
  Target,
  Zap,
} from 'lucide-react';
import type {
  AutopilotRunState,
  ExploredJobLead,
  ExpressQueueState,
  JobPosting,
  ResumeProfile,
  UserSettings,
} from '../core/types';
import {
  advanceExpressQueueApi,
  exploreJobsWithAi,
  fetchAutopilotStatus,
  fetchJobFromUrl,
  harvestLiveJobs,
  huntOrganicLinkedInJobs,
  prepareExpressQueueApi,
  startAutopilotRun,
  stopAutopilotRunApi,
  type GeminiClientOptions,
  type HarvestLiveJobsResponse,
} from '../core/geminiService';
import {
  buildChromeExtensionFiles,
  buildHiringCafeUrl,
  createZipBytes,
  suggestSearchQueryFromResume,
  validatePublicJobUrl,
} from '../core/urlUtils';
import { getUiCopy, type AppLocale } from '../core/i18n';

interface ExploreJobsProps {
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  settings: UserSettings;
  trackedJobs?: Array<{ url?: string; title: string; company: string; stage: string }>;
  locale?: AppLocale;
  initialQuery?: string;
  geminiOptions: GeminiClientOptions;
  onOpenJobInCopilot: (job: JobPosting) => void;
  onSaveLeadToTracker: (lead: ExploredJobLead, stage?: 'Bookmarked' | 'Applied') => void;
  onSendTrackingReceipt?: (details: {
    jobTitle: string;
    company: string;
    url?: string;
    location?: string;
    salary?: string;
    atsType?: string;
    fieldsFilled?: number;
  }) => Promise<void>;
  onRouteToEmailApply?: (lead: ExploredJobLead) => void;
}

function eligibilityBadge(lead: ExploredJobLead, isPt: boolean) {
  switch (lead.eligibility) {
    case 'latam_brazil_friendly':
      return {
        label: isPt ? 'Remoto LATAM / Brasil' : 'LATAM / Brazil Remote',
        cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
      };
    case 'brazil_only':
      return {
        label: isPt ? 'Brasil (CLT / PJ)' : 'Brazil Remote',
        cls: 'border-teal-500/35 bg-teal-500/12 text-teal-700 dark:text-teal-300',
      };
    case 'global_remote':
      return {
        label: isPt ? 'Remoto Global' : 'Global Remote',
        cls: 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300',
      };
    case 'us_eu_restricted':
      return {
        label: isPt ? 'Restrita US / EU' : 'US / EU Restricted',
        cls: 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300',
      };
    default:
      return null;
  }
}

export function ExploreJobs({
  resumes,
  activeResume,
  settings,
  trackedJobs = [],
  locale = 'pt-BR',
  initialQuery,
  geminiOptions,
  onOpenJobInCopilot,
  onSaveLeadToTracker,
  onSendTrackingReceipt,
  onRouteToEmailApply,
}: ExploreJobsProps) {
  const copy = getUiCopy(locale);
  const isPt = locale === 'pt-BR';
  const suggestedQuery = useMemo(
    () => suggestSearchQueryFromResume(activeResume),
    [activeResume]
  );

  const [query, setQuery] = useState(initialQuery || suggestedQuery);
  const [market, setMarket] = useState<'Both' | 'International' | 'Brazil'>('Both');
  const [workMode, setWorkMode] = useState<'Remote' | 'Hybrid' | 'Any'>('Remote');
  const [onlyBrazilEligible, setOnlyBrazilEligible] = useState(true);
  const [blockHighRiskScams, setBlockHighRiskScams] = useState(true);
  const [maxDaysOld, setMaxDaysOld] = useState<number>(30);
  const [page, setPage] = useState<number>(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [huntingLinkedIn, setHuntingLinkedIn] = useState(false);

  useEffect(() => {
    if (!initialQuery && suggestedQuery) {
      setQuery(suggestedQuery);
    }
  }, [activeResume.id, suggestedQuery, initialQuery]);

  // Live Harvester & AI Explore state (sessionStorage cache preserves harvested cards across tab switches)
  const [searching, setSearching] = useState(false);
  const [searchingAi, setSearchingAi] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<HarvestLiveJobsResponse | null>(() => {
    try {
      const cached =
        typeof window !== 'undefined'
          ? sessionStorage.getItem('vagapilot_v1_explore_results_cache')
          : null;
      return cached ? (JSON.parse(cached) as HarvestLiveJobsResponse) : null;
    } catch {
      return null;
    }
  });
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      if (results) {
        sessionStorage.setItem('vagapilot_v1_explore_results_cache', JSON.stringify(results));
      }
    } catch {
      // Ignore quota errors
    }
  }, [results]);

  // Personal Autopilot Queue state
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [autopilotMode, setAutopilotMode] = useState<'dry_run' | 'auto_submit'>('dry_run');
  const [maxPerDay, setMaxPerDay] = useState<number>(10);
  const [autopilotState, setAutopilotState] = useState<AutopilotRunState | null>(null);
  const [autopilotError, setAutopilotError] = useState<string | null>(null);
  const syncedAutopilotJobIds = useRef<Set<string>>(new Set());

  // v4.0 Express Queue (Pre-Compute + Smart Routing + 1-Click Chrome Side Panel Submit)
  const [expressQueue, setExpressQueue] = useState<ExpressQueueState | null>(() => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem('vagapilot_v1_express_queue') : null;
      return raw ? (JSON.parse(raw) as ExpressQueueState) : null;
    } catch {
      return null;
    }
  });
  const [preparingQueue, setPreparingQueue] = useState(false);

  // Live URL fetch state
  const [liveUrl, setLiveUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fetchUrlError, setFetchUrlError] = useState<string | null>(null);

  // Chrome Side Panel starter
  const [showExtensionGuide, setShowExtensionGuide] = useState(false);
  const [downloadedFile, setDownloadedFile] = useState<string | null>(null);

  useEffect(() => {
    if (initialQuery && initialQuery.trim()) {
      setQuery(initialQuery.trim());
    }
  }, [initialQuery]);

  // Poll autopilot status while running
  useEffect(() => {
    if (!autopilotState?.running) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchAutopilotStatus();
        setAutopilotState(next);
        // Auto-save finished filled/submitted jobs into Job Tracker
        for (const r of next.results || []) {
          if (
            (r.status === 'submitted' || r.status === 'filled_dry_run') &&
            !syncedAutopilotJobIds.current.has(r.jobId)
          ) {
            syncedAutopilotJobIds.current.add(r.jobId);
            const matchLead = results?.jobs.find((j) => j.id === r.jobId);
            if (matchLead) {
              onSaveLeadToTracker(matchLead, r.status === 'submitted' ? 'Applied' : 'Bookmarked');
              setSavedIds((prev) => ({ ...prev, [matchLead.id]: true }));
              if (r.status === 'submitted' && onSendTrackingReceipt) {
                void onSendTrackingReceipt({
                  jobTitle: matchLead.title,
                  company: matchLead.company,
                  url: matchLead.url,
                  location: matchLead.location,
                  salary: matchLead.salary,
                  atsType: matchLead.atsType,
                  fieldsFilled: r.fieldsFilled,
                }).catch(() => undefined);
              }
            }
          }
        }
      } catch {
        // Ignore transient poll hiccup
      }
    }, 1800);
    return () => window.clearInterval(timer);
  }, [autopilotState?.running, results?.jobs, onSaveLeadToTracker]);

  const appliedJobUrlSet = useMemo(() => {
    const s = new Set<string>();
    for (const j of trackedJobs) {
      if (j.stage === 'Bookmarked') continue;
      if (j.url) s.add(j.url.split('#')[0].split('?utm_')[0].replace(/\/(apply|application)\/?$/i, '').replace(/\/+$/, '').toLowerCase());
      s.add(`${j.company.trim().toLowerCase()}::${j.title.trim().toLowerCase()}`);
    }
    return s;
  }, [trackedJobs]);

  const visibleJobs = useMemo(() => {
    if (!results) return [];
    return results.jobs.filter((lead) => {
      const norm = lead.url
        ? lead.url.split('#')[0].split('?utm_')[0].replace(/\/(apply|application)\/?$/i, '').replace(/\/+$/, '').toLowerCase()
        : '';
      const key = `${lead.company.trim().toLowerCase()}::${lead.title.trim().toLowerCase()}`;
      if (appliedJobUrlSet.has(norm) || appliedJobUrlSet.has(key)) return false;

      // Instant 0ms live client-side filtering when user adjusts Market / WorkMode / Date dropdowns
      const locLow = (lead.location || '').toLowerCase();
      if (market === 'Brazil') {
        const isBr =
          lead.language === 'pt-BR' ||
          lead.eligibility === 'brazil_only' ||
          lead.eligibility === 'latam_brazil_friendly' ||
          /\b(brazil|brasil|latam|s[ãa]o paulo|recife|rio|curitiba|clt|pj)\b/i.test(locLow);
        if (!isBr) return false;
      } else if (market === 'International') {
        if (lead.eligibility === 'brazil_only') return false;
      }
      if (
        workMode === 'Remote' &&
        /on-?site|presencial/i.test(locLow) &&
        !/remote|remoto|hybrid|h[íi]brido/i.test(locLow)
      ) {
        return false;
      }
      if (maxDaysOld > 0 && typeof lead.postedDaysAgo === 'number' && lead.postedDaysAgo > maxDaysOld) {
        return false;
      }
      return true;
    });
  }, [results, appliedJobUrlSet, market, workMode, maxDaysOld]);

  const hiringCafeUrl = useMemo(() => buildHiringCafeUrl(query), [query]);

  const extensionFiles = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost:3000';
    return buildChromeExtensionFiles({
      appOrigin: origin,
      resumes,
      activeResumeId: activeResume.id,
      settings,
    });
  }, [resumes, activeResume.id, settings]);

  const selectedJobs = useMemo(
    () => (results?.jobs || []).filter((j) => Boolean(selectedIds[j.id])),
    [results?.jobs, selectedIds]
  );

  const handleHarvestLive = async (e?: React.FormEvent, targetPage = 1, append = false) => {
    if (e) e.preventDefault();
    setSearchError(null);
    if (append) setLoadingMore(true);
    else setSearching(true);
    try {
      const excludeAppliedUrls = trackedJobs
        .filter((j) => j.stage !== 'Bookmarked' && j.url)
        .map((j) => j.url as string);
      const data = await harvestLiveJobs({
        resume: activeResume,
        query: query.trim() || suggestedQuery,
        market,
        workMode,
        onlyBrazilEligible,
        blockHighRiskScams,
        maxDaysOld,
        excludeAppliedUrls,
        page: targetPage,
        pageSize: 20,
      });
      setPage(targetPage);
      if (append && results) {
        const seen = new Set(results.jobs.map((j) => j.url));
        const extra = data.jobs.filter((j) => !seen.has(j.url));
        setResults({
          ...data,
          jobs: [...results.jobs, ...extra],
        });
      } else {
        setResults(data);
        setSelectedIds({});
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Falha ao buscar vagas reais.');
    } finally {
      setSearching(false);
      setLoadingMore(false);
    }
  };

  const handleHuntOrganicLinkedIn = async () => {
    setSearchError(null);
    setHuntingLinkedIn(true);
    try {
      const data = await huntOrganicLinkedInJobs({
        resume: activeResume,
        query: query.trim() || suggestedQuery,
        market,
        maxDaysOld: 7,
        includeRecruiterPosts: true,
      });
      setPage(1);
      setResults(data);
      setSelectedIds({});
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Falha ao caçar vagas orgânicas no LinkedIn.'
      );
    } finally {
      setHuntingLinkedIn(false);
    }
  };

  const handleExploreAiFallback = async () => {
    setSearchError(null);
    setSearchingAi(true);
    try {
      const data = await exploreJobsWithAi(
        activeResume,
        query.trim() || suggestedQuery,
        market,
        workMode,
        geminiOptions
      );
      setResults(data);
      setSelectedIds({});
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Falha na busca com IA.');
    } finally {
      setSearchingAi(false);
    }
  };

  const handleSelectTopDirectAts = () => {
    if (!results?.jobs?.length) return;
    const direct = results.jobs
      .filter(
        (j) =>
          j.trustVerdict !== 'high_risk' &&
          (['Greenhouse', 'Ashby', 'Lever', 'Gupy'].includes(j.atsType) ||
            /workable\.com|breezy\.hr|recruitee\.com/i.test(j.url))
      )
      .slice(0, 5);
    const pool = direct.length > 0 ? direct : results.jobs.filter((j) => j.trustVerdict !== 'high_risk').slice(0, 5);
    const next: Record<string, boolean> = {};
    for (const j of pool) next[j.id] = true;
    setSelectedIds(next);
  };

  const persistAndBroadcastExpressQueue = (nextQueue: ExpressQueueState | null) => {
    setExpressQueue(nextQueue);
    try {
      if (nextQueue) {
        localStorage.setItem('vagapilot_v1_express_queue', JSON.stringify(nextQueue));
        window.postMessage(
          { type: 'VP_WEB_STATE_UPDATED', expressQueue: nextQueue },
          window.location.origin
        );
      } else {
        localStorage.removeItem('vagapilot_v1_express_queue');
      }
    } catch {
      // Ignore storage quota hiccup
    }
  };

  const handlePrepareExpressQueue = async (overrideJobs?: ExploredJobLead[]) => {
    const targetJobs = overrideJobs && overrideJobs.length > 0 ? overrideJobs : selectedJobs;
    if (targetJobs.length === 0) return;
    setPreparingQueue(true);
    setAutopilotError(null);
    try {
      const prepared = await prepareExpressQueueApi({
        jobs: targetJobs,
        resume: activeResume,
        settings,
      });
      persistAndBroadcastExpressQueue(prepared);
    } catch (err) {
      setAutopilotError(err instanceof Error ? err.message : 'Falha ao preparar Fila Expressa.');
    } finally {
      setPreparingQueue(false);
    }
  };

  const handleCompleteExpressItem = async (jobId: string, openNextTab = true) => {
    if (!expressQueue) return;
    const item = expressQueue.items.find((it) => it.jobId === jobId);
    if (item) {
      const matchLead: ExploredJobLead = results?.jobs.find((j) => j.id === jobId) || {
        id: item.jobId,
        title: item.title,
        company: item.company,
        location: item.location,
        salary: item.salary,
        atsType: item.atsType,
        language: 'en',
        url: item.url,
        recruiterEmail: item.recruiterEmail,
        summary: item.preComputedPitch,
        whyItFits: isPt ? item.routeReasonPt : item.routeReasonEn,
        matchedSkills: item.matchedSkills,
        matchEstimate: item.matchEstimate,
      };
      onSaveLeadToTracker(matchLead, 'Applied');
      setSavedIds((prev) => ({ ...prev, [item.jobId]: true }));
      if (onSendTrackingReceipt) {
        void onSendTrackingReceipt({
          jobTitle: item.title,
          company: item.company,
          url: item.url,
          atsType: item.atsType,
          location: item.location,
          salary: item.salary,
        });
      }
    }
    const updatedServer = await advanceExpressQueueApi({ jobId, status: 'submitted' });
    const nextQueue: ExpressQueueState = updatedServer || {
      ...expressQueue,
      items: expressQueue.items.map((it) =>
        it.jobId === jobId ? { ...it, status: 'submitted' } : it
      ),
    };
    persistAndBroadcastExpressQueue(nextQueue);

    if (openNextTab) {
      const nextPending = nextQueue.items.find((it) => it.status === 'ready' || it.status === 'opened');
      if (nextPending?.url) {
        window.open(nextPending.url, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const handleStartAutopilot = async () => {
    if (selectedJobs.length === 0) return;
    setAutopilotError(null);
    syncedAutopilotJobIds.current.clear();
    try {
      const started = await startAutopilotRun({
        jobs: selectedJobs,
        resume: activeResume,
        settings,
        mode: autopilotMode,
        maxPerDay,
      });
      setAutopilotState(started);
    } catch (err) {
      setAutopilotError(err instanceof Error ? err.message : 'Falha ao iniciar Piloto Automático.');
    }
  };

  const handleStopAutopilot = async () => {
    try {
      const res = await stopAutopilotRunApi();
      setAutopilotState(res.status);
    } catch {
      // Ignore
    }
  };

  const handleFetchRealUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetchUrlError(null);
    const check = validatePublicJobUrl(liveUrl);
    if (!check.ok) {
      setFetchUrlError(check.error);
      return;
    }
    setFetchingUrl(true);
    try {
      const fetched = await fetchJobFromUrl(check.url, geminiOptions);
      onOpenJobInCopilot({
        id: `url-job-${Date.now()}`,
        title: fetched.title,
        company: fetched.company,
        location: fetched.location,
        salary: fetched.salary,
        atsType: fetched.atsType,
        language: fetched.language,
        url: fetched.url,
        description: fetched.description,
        customQuestions: [],
        isSimulator: false,
      });
    } catch (err) {
      setFetchUrlError(
        err instanceof Error ? err.message : 'Could not fetch that job URL.'
      );
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleDownloadExtensionFile = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedFile(filename);
    window.setTimeout(() => {
      setDownloadedFile((curr) => (curr === filename ? null : curr));
    }, 2200);
  };

  const handleDownloadExtensionZip = () => {
    const zipBytes = createZipBytes(extensionFiles);
    const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vagapilot-sidepanel-v4.2.0.zip';
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedFile('vagapilot-sidepanel-v4.2.0.zip');
    window.setTimeout(() => {
      setDownloadedFile((curr) => (curr === 'vagapilot-sidepanel-v4.2.0.zip' ? null : curr));
    }, 2400);
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {copy.explore.title}
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {isPt ? (
                <>
                  Busque vagas <strong>reais e verificadas</strong> (Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive e Jobicy) com <strong>Escudo Anti-Scam</strong> e <strong>Piloto Automático</strong> para{' '}
                  <span className="font-medium text-zinc-700 dark:text-zinc-200">
                    {activeResume.sourcePdfName || activeResume.label}
                  </span>
                  . (Para posts do LinkedIn com e-mail direto de recrutador, use a aba <strong>Candidatura por E-mail</strong>.)
                </>
              ) : (
                <>
                  Harvest live verified ATS openings with Anti-Scam vetting &amp; Personal Autopilot matched to{' '}
                  <span className="font-medium text-zinc-700 dark:text-zinc-200">
                    {activeResume.sourcePdfName || activeResume.label}
                  </span>
                  .
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowExtensionGuide((v) => !v)}
            className={`px-3.5 py-2 rounded-md border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              showExtensionGuide
                ? 'border-zinc-300 dark:border-zinc-700 bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                : 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
            }`}
          >
            <Chrome className="w-3.5 h-3.5" />
            <span>
              {showExtensionGuide
                ? isPt
                  ? 'Ocultar guia da Extensão'
                  : 'Hide Chrome Extension Setup'
                : isPt
                  ? 'Extensão Chrome (Side Panel v4.2.0)'
                  : 'Chrome Extension (Side Panel v4.2.0)'}
            </span>
          </button>
        </div>

        {/* Chrome Side Panel Starter (Native Manifest V3 — Zero iframe) */}
        {showExtensionGuide && (
          <section className="rounded-xl border border-emerald-500/35 bg-white dark:bg-zinc-900 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                  <Chrome className="w-4 h-4 text-emerald-500" />
                  <span>
                    {isPt
                      ? 'Extensão Chrome v4.2.0 (Match Calibrado 3 Níveis + Fila Expressa + Radar Matinal)'
                      : 'Chrome Side Panel Extension v4.2.0 (3-Tier Match + Express Queue + Daily Radar)'}
                  </span>
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                  {copy.explore.extensionBannerDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadExtensionZip}
                className="px-3.5 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {downloadedFile === 'vagapilot-sidepanel-v4.0.0.zip'
                    ? isPt
                      ? 'ZIP baixado!'
                      : 'Downloaded ZIP!'
                    : copy.explore.downloadExtBtn}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ol className="text-xs text-zinc-600 dark:text-zinc-300 space-y-2 list-decimal list-inside bg-zinc-50 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-4">
                <li>
                  Baixe o <strong>.zip</strong> ou use a pasta local <span className="font-mono text-zinc-900 dark:text-zinc-100">vagapilot-extension</span> gerada via <span className="font-mono">npm run build:extension</span>.
                </li>
                <li>
                  Abra <span className="font-mono text-zinc-900 dark:text-zinc-100">chrome://extensions</span>, ative <strong>Modo do desenvolvedor</strong> e clique em <strong>Carregar sem compactação</strong> (ou <strong>Recarregar ↻</strong>).
                </li>
                <li>
                  Abra qualquer vaga real (Workable, Greenhouse, Ashby, Lever, Breezy, Recruitee, Gupy) e pressione <span className="font-mono text-zinc-900 dark:text-zinc-100">Alt+Shift+V</span> — o Side Panel nunca abre no localhost nem no WhatsApp.
                </li>
              </ol>

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Arquivos individuais do pacote MV3:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {extensionFiles.map((file) => (
                    <button
                      key={file.filename}
                      type="button"
                      onClick={() =>
                        handleDownloadExtensionFile(file.filename, file.content, file.mimeType)
                      }
                      className="px-3 py-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-emerald-500/50 text-left flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="font-mono text-xs text-zinc-800 dark:text-zinc-200 truncate">
                        {file.filename}
                      </span>
                      {downloadedFile === file.filename ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Dual Action Strip: Real Job URL Fetcher + Hiring.cafe Companion */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleFetchRealUrl}
            className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {copy.explore.pasteUrlTitle}
                </h2>
              </div>
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                Ashby · Greenhouse · Lever · Workable · Gupy
              </span>
            </div>

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isPt
                ? 'Cole o link direto de qualquer vaga para analisar aderência em 4 níveis (Excelente/Bom/Regular/Não mencionado).'
                : 'Paste any direct job apply URL to fetch and score it against your active CV.'}
            </p>

            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="explore-real-url" className="sr-only">
                {copy.explore.pasteUrlTitle}
              </label>
              <input
                id="explore-real-url"
                type="url"
                value={liveUrl}
                onChange={(e) => setLiveUrl(e.target.value)}
                placeholder={copy.explore.pasteUrlPlaceholder}
                className="flex-1 h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={fetchingUrl}
                className="h-9 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                {fetchingUrl ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Target className="w-3.5 h-3.5" />
                )}
                <span>{fetchingUrl ? copy.explore.analyzingUrl : copy.explore.analyzeUrlBtn}</span>
              </button>
            </div>

            {fetchUrlError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fetchUrlError}</span>
              </div>
            )}
          </form>

          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-500 shrink-0" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {isPt ? 'Busca rápida no Hiring.cafe' : 'Hiring.cafe Companion'}
                </h2>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {isPt ? (
                  <>
                    Abre o Hiring.cafe filtrado para{' '}
                    <span className="font-mono text-zinc-700 dark:text-zinc-200">
                      &ldquo;{query.trim() || 'front end'}&rdquo;
                    </span>
                    . Ao abrir qualquer vaga lá, o Side Panel v4.0.0 faz o Match e preenche automaticamente.
                  </>
                ) : (
                  <>
                    Launch Hiring.cafe pre-filtered for{' '}
                    <span className="font-mono text-zinc-700 dark:text-zinc-200">
                      &ldquo;{query.trim() || 'front end'}&rdquo;
                    </span>
                    .
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={hiringCafeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 h-9 px-3.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{copy.explore.hiringCafeBtn}</span>
              </a>
              <button
                type="button"
                onClick={() => setQuery(suggestedQuery)}
                className="h-9 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap"
              >
                {isPt ? 'Do meu CV' : 'From CV'}
              </button>
            </div>
          </div>
        </div>

        {/* Live Multi-ATS Verified Job Harvester + Anti-Scam + Personal Autopilot */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>
                  {isPt
                    ? 'Caçador de Vagas Reais (Multi-ATS + Escudo Anti-Scam + Piloto Automático)'
                    : 'Live Multi-ATS Job Hunter (Anti-Scam + Personal Autopilot)'}
                </span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {isPt
                  ? 'Coleta vagas abertas direto das APIs oficiais (Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive e Jobicy), filtra golpes e vagas restritas aos EUA, e aplica em lote no Piloto Automático.'
                  : 'Harvests live openings directly from official ATS APIs, vets for scams & geo-restrictions, and supports Playwright batch autofill.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleHuntOrganicLinkedIn}
                disabled={huntingLinkedIn || searching || searchingAi}
                data-testid="hunt-linkedin-organic-btn"
                title={
                  isPt
                    ? 'Busca vagas recentes no LinkedIn (≤7 dias) e posts orgânicos com e-mail direto ou link ATS (~0–2.8k tokens)'
                    : 'Hunt recent organic LinkedIn jobs & recruiter posts (<=7d)'
                }
                className="h-8 px-3 rounded-md border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-60 text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 whitespace-nowrap"
              >
                {huntingLinkedIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Linkedin className="w-3.5 h-3.5" />
                )}
                <span>
                  {huntingLinkedIn
                    ? isPt
                      ? 'Caçando LinkedIn (≤7d)...'
                      : 'Hunting LinkedIn...'
                    : isPt
                      ? 'LinkedIn Orgânico (≤7d · E-mail/Form)'
                      : 'Organic LinkedIn (≤7d)'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleExploreAiFallback}
                disabled={searchingAi || searching || huntingLinkedIn}
                className="h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 whitespace-nowrap"
              >
                {searchingAi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-emerald-500" />}
                <span>{isPt ? 'Busca Web IA (~2.5k tok)' : 'Gemini Web Search'}</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleHarvestLive} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="md:col-span-4">
                <label htmlFor="explore-query" className="sr-only">
                  {copy.explore.searchPlaceholder}
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="explore-query"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={copy.explore.searchPlaceholder}
                    className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <select
                  id="explore-market"
                  aria-label="Market"
                  value={market}
                  onChange={(e) => setMarket(e.target.value as 'Both' | 'International' | 'Brazil')}
                  className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="Both">{copy.explore.marketBoth}</option>
                  <option value="International">{copy.explore.marketIntl}</option>
                  <option value="Brazil">{copy.explore.marketBrazil}</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  id="explore-mode"
                  aria-label="Work mode"
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value as 'Remote' | 'Hybrid' | 'Any')}
                  className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="Remote">{copy.explore.modeRemote}</option>
                  <option value="Hybrid">{copy.explore.modeHybrid}</option>
                  <option value="Any">{copy.explore.modeAny}</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={searching || searchingAi}
                  data-testid="harvest-live-jobs-btn"
                  className="w-full h-9 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  {searching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Compass className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {searching
                      ? isPt
                        ? 'Varrendo portais...'
                        : 'Harvesting...'
                      : isPt
                        ? 'Buscar Vagas Reais'
                        : 'Harvest Live Jobs'}
                  </span>
                </button>
              </div>
            </div>

            {/* Anti-Scam, Recency & Brazil Eligibility Filter Row */}
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-300">
              <label className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                <span>{isPt ? 'Postagem:' : 'Posted:'}</span>
                <select
                  aria-label="Filtro de data da vaga"
                  value={maxDaysOld}
                  onChange={(e) => setMaxDaysOld(Number(e.target.value))}
                  className="h-7 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-[11px] text-zinc-800 dark:text-zinc-200"
                >
                  <option value={7}>{isPt ? 'Últimos 7 dias' : 'Last 7 days'}</option>
                  <option value={14}>{isPt ? 'Últimos 14 dias' : 'Last 14 days'}</option>
                  <option value={30}>{isPt ? 'Últimos 30 dias' : 'Last 30 days'}</option>
                  <option value={0}>{isPt ? 'Qualquer data' : 'Any time'}</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyBrazilEligible}
                  onChange={(e) => setOnlyBrazilEligible(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  {isPt ? 'Ocultar vagas US/EU-Only' : 'Hide US/EU-only restricted jobs'}
                </span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={blockHighRiskScams}
                  onChange={(e) => setBlockHighRiskScams(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  {isPt ? 'Escudo Anti-Scam ativo' : 'Block high-risk scam postings'}
                </span>
              </label>
              <span className="ml-auto text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                {isPt ? 'APIs ATS: 0 tokens IA · 20 vagas/pág' : 'ATS APIs: 0 AI tokens · 20/page'}
              </span>
            </div>
          </form>

          {searchError && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{searchError}</span>
            </div>
          )}

          {/* v4.0 Express Queue + Personal Autopilot Control Bar */}
          {(selectedJobs.length > 0 || autopilotState || (expressQueue && expressQueue.items.length > 0)) && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20 p-4 space-y-3">
              {/* v4.0 Primary Recommended Channel: Express Queue (Pre-Compute + 1-Click Side Panel) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-emerald-500/20">
                <div className="flex items-start gap-2">
                  <Zap className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-50">
                      {isPt
                        ? `Fila Expressa Assistida v4.0 — Pré-Calculada p/ Side Panel (~8s/vaga)`
                        : `Express Queue v4.0 — Pre-Computed for Side Panel (~8s/job)`}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isPt
                        ? 'Roteia automaticamente E-mail Direto vs. Side Panel (Ashby/Greenhouse/Gupy), pré-calcula stack + pitch em background e sincroniza em 0ms com o Chrome para você só revisar e clicar em Submit.'
                        : 'Classifies Direct Email vs. Side Panel (Ashby/Greenhouse/Gupy), pre-computes stack & pitch in background, and syncs in 0ms to Chrome for 1-click submit.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="prepare-express-queue-btn"
                    disabled={preparingQueue || selectedJobs.length === 0}
                    onClick={() => handlePrepareExpressQueue()}
                    className="h-8 px-3.5 rounded-md bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-zinc-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    {preparingQueue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                    <span>
                      {isPt
                        ? `Preparar Fila Expressa (${selectedJobs.length})`
                        : `Prepare Express Queue (${selectedJobs.length})`}
                    </span>
                  </button>
                  {expressQueue && expressQueue.items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => persistAndBroadcastExpressQueue(null)}
                      className="h-8 px-2.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      {isPt ? 'Limpar Fila' : 'Clear Queue'}
                    </button>
                  )}
                </div>
              </div>

              {expressQueue && expressQueue.items.length > 0 && (
                <div data-testid="express-queue-list" className="space-y-1.5 pb-3 border-b border-emerald-500/20">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-teal-700 dark:text-teal-300">
                      ⚡ {isPt ? 'Fila Expressa Sincronizada com o Side Panel' : 'Express Queue Synced to Side Panel'} (
                      {expressQueue.items.filter((i) => i.status === 'submitted').length}/{expressQueue.items.length}{' '}
                      {isPt ? 'concluídas' : 'done'})
                    </span>
                    <span className="font-mono text-zinc-500">
                      ~{expressQueue.estimatedTotalSeconds}s {isPt ? 'esforço humano total' : 'total human review'}
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {expressQueue.items.map((item) => (
                      <div
                        key={item.jobId}
                        className="rounded-lg border border-teal-500/30 bg-white dark:bg-zinc-950 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            #{item.position} {item.title}{' '}
                            <span className="font-normal text-zinc-500">@ {item.company}</span>
                          </div>
                          <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                            {isPt ? item.routeReasonPt : item.routeReasonEn}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300">
                            {item.routeType === 'direct_email'
                              ? 'E-MAIL DIRETO'
                              : item.routeType === 'assisted_sidepanel'
                                ? `SIDE PANEL (~${item.estimatedSecondsHuman}s)`
                                : 'AUTO / FILA'}
                          </span>
                          {item.status === 'submitted' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-600 dark:text-emerald-300">
                              ✓ APLICADA
                            </span>
                          ) : (
                            <>
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-7 px-2.5 rounded border border-zinc-300 dark:border-zinc-700 hover:border-teal-400 text-[11px] font-semibold flex items-center gap-1 text-zinc-800 dark:text-zinc-200"
                              >
                                <span>{isPt ? 'Abrir no Chrome' : 'Open Tab'}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCompleteExpressItem(item.jobId, true)}
                                className="h-7 px-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-bold"
                              >
                                {isPt ? '✓ Aplicada + Próxima' : '✓ Applied + Next'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-50">
                      {isPt
                        ? `Piloto Automático Pessoal (${selectedJobs.length} vaga(s) selecionada(s))`
                        : `Personal Autopilot (${selectedJobs.length} selected)`}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isPt
                        ? 'Preenche formulários reais (incluindo Formação/Experiência +Add e CV em PDF). Pausa automaticamente se encontrar CAPTCHA humano.'
                        : 'Fills real ATS forms including Education/Experience repeaters & PDF CV. Automatically pauses on human CAPTCHAs.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Modo do Piloto Automático"
                    value={autopilotMode}
                    onChange={(e) => setAutopilotMode(e.target.value as 'dry_run' | 'auto_submit')}
                    disabled={Boolean(autopilotState?.running)}
                    className="h-8 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <option value="dry_run">
                      {isPt ? 'Modo Simulação (Preenche + Print, sem enviar)' : 'Dry Run (Fill + Screenshot, no submit)'}
                    </option>
                    <option value="auto_submit">
                      {isPt ? 'Modo Envio Automático (Pausa se houver verificação humana)' : 'Auto-Submit (Pauses on human verification)'}
                    </option>
                  </select>

                  <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-300">
                    <span>{isPt ? 'Máx/dia:' : 'Cap/day:'}</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={maxPerDay}
                      onChange={(e) => setMaxPerDay(Math.max(1, Math.min(25, Number(e.target.value) || 10)))}
                      disabled={Boolean(autopilotState?.running)}
                      className="w-12 h-8 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-xs font-mono text-center"
                    />
                  </label>

                  {autopilotState?.running ? (
                    <button
                      type="button"
                      onClick={handleStopAutopilot}
                      className="h-8 px-3 rounded-md bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <SquareStop className="w-3.5 h-3.5" />
                      <span>{isPt ? 'Parar' : 'Stop'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStartAutopilot}
                      disabled={selectedJobs.length === 0}
                      className="h-8 px-3.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {autopilotMode === 'auto_submit'
                          ? isPt
                            ? 'Aplicar Automaticamente'
                            : 'Auto-Apply Selected'
                          : isPt
                            ? 'Executar Simulação'
                            : 'Run Dry-Run Fill'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {autopilotError && (
                <div className="p-2 rounded-md border border-rose-500/40 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                  {autopilotError}
                </div>
              )}

              {autopilotState && autopilotState.results.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-emerald-500/25">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      {autopilotState.running && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />}
                      <span>
                        {autopilotState.running
                          ? `Processando ${autopilotState.completed}/${autopilotState.total}: ${autopilotState.currentJobLabel || ''}`
                          : `Concluído: ${autopilotState.completed}/${autopilotState.total} vaga(s) processada(s)`}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      Enviadas hoje: {autopilotState.dailyAppliedCount}/{autopilotState.maxPerDay}
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {autopilotState.results.map((r) => (
                      <div
                        key={r.jobId}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {r.title} <span className="font-normal text-zinc-500">@ {r.company}</span>
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {r.message}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              r.status === 'submitted'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : r.status === 'filled_dry_run'
                                  ? 'border-teal-500/40 bg-teal-500/15 text-teal-600 dark:text-teal-300'
                                  : r.status === 'needs_human_captcha'
                                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                    : r.status === 'running'
                                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                                      : 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            {r.status === 'submitted'
                              ? 'ENVIADA'
                              : r.status === 'filled_dry_run'
                                ? `SIMULADA (${r.fieldsFilled} campos)`
                                : r.status === 'needs_human_captcha'
                                  ? 'CAPTCHA HUMANO'
                                  : r.status === 'running'
                                    ? 'RODANDO...'
                                    : r.status === 'queued'
                                      ? 'NA FILA'
                                      : r.status.toUpperCase()}
                          </span>
                          {(r.status === 'needs_human_captcha' || r.status === 'failed') && (
                            <button
                              type="button"
                              onClick={() => {
                                const lead: ExploredJobLead = results?.jobs.find((j) => j.id === r.jobId) || {
                                  id: r.jobId,
                                  title: r.title,
                                  company: r.company,
                                  location: 'Remote',
                                  salary: 'Not specified',
                                  atsType: (r.atsType || 'Other') as ExploredJobLead['atsType'],
                                  language: 'en',
                                  url: r.url,
                                  summary: r.message,
                                  whyItFits: r.message,
                                  matchedSkills: [],
                                  matchEstimate: 85,
                                };
                                void handlePrepareExpressQueue([lead]);
                              }}
                              className="px-2 py-0.5 rounded border border-teal-500/50 bg-teal-500/15 hover:bg-teal-500/25 text-[10px] font-bold text-teal-700 dark:text-teal-300 flex items-center gap-1"
                            >
                              <Zap className="w-3 h-3" />
                              <span>{isPt ? 'Fila Expressa' : 'Express Queue'}</span>
                            </button>
                          )}
                          {r.screenshotUrl && (
                            <a
                              href={r.screenshotUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-emerald-600 dark:text-emerald-400 underline"
                            >
                              Ver print
                            </a>
                          )}
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                            title="Abrir vaga no navegador"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!results ? (
            <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-800 p-8 text-center space-y-2">
              <Compass className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                {isPt
                  ? 'Pronto para caçar vagas reais e verificadas no Brasil e na gringa'
                  : 'Ready to harvest live verified openings'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto">
                {isPt
                  ? 'Clique em "Buscar Vagas Reais" para varrer Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive e Jobicy em segundos — já com nota Anti-Scam e filtro contra vagas US-Only.'
                  : copy.explore.emptyHint}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {results.searchNote && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{results.searchNote}</p>
                )}
                {results.jobs.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectTopDirectAts}
                      className="h-7 px-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold"
                    >
                      {isPt ? 'Selecionar Top 5 para Piloto' : 'Select Top 5 for Autopilot'}
                    </button>
                    {selectedJobs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedIds({})}
                        className="h-7 px-2 rounded-md border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        {isPt ? 'Limpar seleção' : 'Clear'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {visibleJobs.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4">
                  Nenhuma vaga aberta passou nesses filtros agora (vagas já aplicadas são ocultadas automaticamente). Tente ampliar os termos ou carregar a próxima página.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleJobs.map((lead) => {
                    const isSaved = Boolean(savedIds[lead.id]);
                    const isSelected = Boolean(selectedIds[lead.id]);
                    const geoBadge = eligibilityBadge(lead, isPt);
                    const trustVerdict = lead.trustVerdict || 'caution';
                    return (
                      <article
                        key={lead.id}
                        className={`rounded-lg border p-4 flex flex-col justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-950/20'
                            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/70'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedIds((prev) => ({ ...prev, [lead.id]: !prev[lead.id] }))
                              }
                              className="mt-0.5 text-zinc-400 hover:text-emerald-500 shrink-0"
                              title={isPt ? 'Selecionar para Piloto Automático' : 'Select for Autopilot'}
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-emerald-500" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 leading-snug">
                                {lead.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                <span className="font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1">
                                  <Building2 className="w-3 h-3" />
                                  {lead.company}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3" />
                                  {lead.location}
                                </span>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 shrink-0">
                              {lead.atsType}
                            </span>
                          </div>

                          {/* Trust Anti-Scam + Eligibility + Match Chips */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {typeof lead.matchEstimate === 'number' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                ~{lead.matchEstimate}% match
                              </span>
                            )}
                            {typeof lead.trustScore === 'number' && (
                              <span
                                title={(lead.positiveSignals || []).concat(lead.redFlags || []).join(' • ')}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  trustVerdict === 'verified'
                                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : trustVerdict === 'caution'
                                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                      : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {trustVerdict === 'verified' ? (
                                  <ShieldCheck className="w-3 h-3" />
                                ) : trustVerdict === 'caution' ? (
                                  <AlertTriangle className="w-3 h-3" />
                                ) : (
                                  <ShieldAlert className="w-3 h-3" />
                                )}
                                <span>
                                  {trustVerdict === 'verified'
                                    ? `Verificada ${lead.trustScore}`
                                    : trustVerdict === 'caution'
                                      ? `Revisar ${lead.trustScore}`
                                      : `Risco Scam ${lead.trustScore}`}
                                </span>
                              </span>
                            )}
                            {geoBadge && (
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${geoBadge.cls}`}>
                                {geoBadge.label}
                              </span>
                            )}
                            {typeof lead.postedDaysAgo === 'number' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300">
                                {lead.postedDaysAgo === 0
                                  ? isPt ? 'Hoje' : 'Today'
                                  : lead.postedDaysAgo === 1
                                    ? isPt ? 'Ontem' : '1d ago'
                                    : isPt ? `Há ${lead.postedDaysAgo}d` : `${lead.postedDaysAgo}d ago`}
                              </span>
                            )}
                            {lead.recruiterEmail && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300 inline-flex items-center gap-1">
                                <Mail className="w-3 h-3" />
                                {lead.recruiterEmail}
                              </span>
                            )}
                          </div>

                          {lead.redFlags && lead.redFlags.length > 0 && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-md px-2 py-1">
                              ⚠ {lead.redFlags[0]}
                            </p>
                          )}

                          {lead.salary && lead.salary !== 'Not specified' && (
                            <p className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                              {lead.salary}
                            </p>
                          )}

                          {lead.whyItFits && (
                            <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-md px-2.5 py-1.5 leading-relaxed">
                              {lead.whyItFits}
                            </p>
                          )}

                          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed line-clamp-3">
                            {lead.summary}
                          </p>

                          {lead.matchedSkills.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {lead.matchedSkills.map((sk) => (
                                <span
                                  key={sk}
                                  className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-[10px] font-medium text-zinc-700 dark:text-zinc-300"
                                >
                                  {sk}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenJobInCopilot({
                                id: lead.id,
                                title: lead.title,
                                company: lead.company,
                                location: lead.location,
                                salary: lead.salary,
                                atsType: lead.atsType,
                                language: lead.language,
                                url: lead.url || undefined,
                                description: lead.fullDescription || `${lead.title} at ${lead.company} (${lead.location})\n\n${lead.summary}`,
                                customQuestions: [],
                                isSimulator: false,
                              })
                            }
                            className="flex-1 h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <Target className="w-3.5 h-3.5" />
                            <span>{isPt ? 'Analisar Match' : 'Score in Copilot'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onSaveLeadToTracker(lead);
                              setSavedIds((prev) => ({ ...prev, [lead.id]: true }));
                            }}
                            disabled={isSaved}
                            className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1 whitespace-nowrap"
                          >
                            {isSaved ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <BookmarkPlus className="w-3.5 h-3.5" />
                            )}
                            <span>{isSaved ? (isPt ? 'Salva' : 'Saved') : isPt ? 'Salvar' : 'Save'}</span>
                          </button>

                          {lead.recruiterEmail && onRouteToEmailApply && (
                            <button
                              type="button"
                              onClick={() => onRouteToEmailApply(lead)}
                              className="h-8 px-2.5 rounded-md border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{isPt ? 'Aplicar por E-mail' : 'Email Apply'}</span>
                            </button>
                          )}

                          {lead.url && (
                            <a
                              href={lead.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir vaga original"
                              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>{isPt ? 'Abrir' : 'Apply'}</span>
                            </a>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Pagination / Load More (+20 jobs) */}
              {results.hasMore && (
                <div className="flex items-center justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleHarvestLive(undefined, page + 1, true)}
                    data-testid="load-more-jobs-btn"
                    className="h-9 px-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    {loadingMore ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isPt
                        ? `Carregar mais vagas (exibindo ${results.jobs.length} de ${results.totalMatched || results.jobs.length})`
                        : `Load more jobs (showing ${results.jobs.length} of ${results.totalMatched || results.jobs.length})`}
                    </span>
                  </button>
                </div>
              )}

              {results.sources.length > 0 && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    {isPt ? `Fontes Oficiais Consultadas (${results.sources.length})` : `Verified Sources (${results.sources.length})`}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {results.sources.slice(0, 12).map((src) => (
                      <a
                        key={`${src.title}-${src.uri}`}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-emerald-500/40 text-[11px] text-zinc-700 dark:text-zinc-300 max-w-[240px]"
                      >
                        <ExternalLink className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
