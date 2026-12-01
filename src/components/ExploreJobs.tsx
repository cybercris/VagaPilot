import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Building2,
  Check,
  Chrome,
  Compass,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  ExploredJobLead,
  ExploreJobsResult,
  JobPosting,
  ResumeProfile,
  UserSettings,
} from '../core/types';
import {
  exploreJobsWithAi,
  fetchJobFromUrl,
  type GeminiClientOptions,
} from '../core/geminiService';
import {
  buildChromeExtensionFiles,
  buildHiringCafeUrl,
  createZipBytes,
  suggestSearchQueryFromResume,
  validatePublicJobUrl,
} from '../core/urlUtils';

interface ExploreJobsProps {
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  settings: UserSettings;
  initialQuery?: string;
  geminiOptions: GeminiClientOptions;
  onOpenJobInCopilot: (job: JobPosting) => void;
  onSaveLeadToTracker: (lead: ExploredJobLead) => void;
}

export function ExploreJobs({
  resumes,
  activeResume,
  settings,
  initialQuery,
  geminiOptions,
  onOpenJobInCopilot,
  onSaveLeadToTracker,
}: ExploreJobsProps) {
  const suggestedQuery = useMemo(
    () => suggestSearchQueryFromResume(activeResume),
    [activeResume]
  );

  const [query, setQuery] = useState(initialQuery || suggestedQuery);
  const [market, setMarket] = useState<'Both' | 'International' | 'Brazil'>('Both');
  const [workMode, setWorkMode] = useState<'Remote' | 'Hybrid' | 'Any'>('Remote');

  // AI Explore state
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<ExploreJobsResult | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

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

  const handleExploreAi = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearchError(null);
    setSearching(true);
    try {
      const data = await exploreJobsWithAi(
        activeResume,
        query.trim() || suggestedQuery,
        market,
        workMode,
        geminiOptions
      );
      setResults(data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to discover live jobs.');
    } finally {
      setSearching(false);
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
    a.download = 'vagapilot-sidepanel-v2.2.1.zip';
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedFile('vagapilot-sidepanel-v2.2.1.zip');
    window.setTimeout(() => {
      setDownloadedFile((curr) => (curr === 'vagapilot-sidepanel-v2.2.1.zip' ? null : curr));
    }, 2400);
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Explore Jobs & Test Real URLs
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Discover live roles matched to <span className="font-medium text-zinc-700 dark:text-zinc-200">{activeResume.label}</span>, launch Hiring.cafe, or paste any real apply link (Breezy, Ashby, Greenhouse, Lever, Gupy) to score instantly.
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
            <span>{showExtensionGuide ? 'Hide Chrome Side Panel Setup' : 'Use as Chrome Side Panel'}</span>
          </button>
        </div>

        {/* Chrome Side Panel Starter (Native Manifest V3 — Zero iframe) */}
        {showExtensionGuide && (
          <section className="rounded-xl border border-emerald-500/35 bg-white dark:bg-zinc-900 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                  <Chrome className="w-4 h-4 text-emerald-500" />
                  <span>Native Chrome Side Panel Extension v2.2.1 (Job-Only Auto-Show + Instant Scan Cache)</span>
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                  Automatically hides on non-job sites (like WhatsApp, Gmail, YouTube), opens synchronously on any job/career tab (including embedded Greenhouse <span className="font-mono">?gh_jid=</span> boards), auto-resets &amp; scans when switching jobs, and caches past scans locally for instant reloads.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadExtensionZip}
                className="px-3.5 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {downloadedFile === 'vagapilot-sidepanel-v2.2.1.zip'
                    ? 'Downloaded ZIP!'
                    : 'Download Extension (.zip)'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ol className="text-xs text-zinc-600 dark:text-zinc-300 space-y-2 list-decimal list-inside bg-zinc-50 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-4">
                <li>
                  Click <strong>Download Extension (.zip)</strong> and extract it into your extension folder (e.g., <span className="font-mono text-zinc-900 dark:text-zinc-100">vagapilot-extension</span>).
                </li>
                <li>
                  Open <span className="font-mono text-zinc-900 dark:text-zinc-100">chrome://extensions</span>, enable <strong>Developer mode</strong>, and click <strong>Load unpacked</strong> (or <strong>Reload</strong> if updating from v2.1).
                </li>
                <li>
                  Open any real job posting (Ashby, Breezy, Greenhouse, Lever, Gupy) — click the green <strong>JOB</strong> icon (or press <span className="font-mono text-zinc-900 dark:text-zinc-100">Alt+Shift+V</span>) once; VagaPilot will auto-hide on WhatsApp/other sites and auto-refresh whenever you switch to another job!
                </li>
                <li>
                  Previously scanned jobs load instantly from local cache, and clicking <strong>Save Job to Tracker</strong> syncs them straight into this tab.
                </li>
              </ol>

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Or download individual files (all 6 are included inside the .zip):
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
          {/* Card A: Paste Any Real Apply URL */}
          <form
            onSubmit={handleFetchRealUrl}
            className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Test Any Real Job URL Now
                </h2>
              </div>
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                Breezy · Ashby · Greenhouse · Lever · Gupy
              </span>
            </div>

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Found a job on Hiring.cafe? Paste the direct apply page URL below to fetch the full posting and score it against your active CV in Copilot.
            </p>

            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="explore-real-url" className="sr-only">
                Real Job Posting URL
              </label>
              <input
                id="explore-real-url"
                type="url"
                value={liveUrl}
                onChange={(e) => setLiveUrl(e.target.value)}
                placeholder="https://cyr-managment.breezy.hr/p/... or https://jobs.ashbyhq.com/..."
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
                <span>{fetchingUrl ? 'Reading Page...' : 'Fetch & Analyze'}</span>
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

          {/* Card B: Hiring.cafe Quick Launch */}
          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-500 shrink-0" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Hiring.cafe Companion
                </h2>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Launch Hiring.cafe pre-filtered for <span className="font-mono text-zinc-700 dark:text-zinc-200">&ldquo;{query.trim() || 'front end'}&rdquo;</span>, open any apply link, then paste it on the left (or use the Chrome Side Panel).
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
                <span>Search on Hiring.cafe</span>
              </a>
              <button
                type="button"
                onClick={() => setQuery('front end')}
                className="h-9 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap"
              >
                front end
              </button>
              <button
                type="button"
                onClick={() => setQuery(suggestedQuery)}
                className="h-9 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap"
              >
                From CV
              </button>
            </div>
          </div>
        </div>

        {/* AI Live Job Discovery (Google Search Grounding) */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                <span>Explore Live Jobs with AI (Google Search Grounded)</span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Searches live ATS boards (Ashby, Greenhouse, Lever, Breezy, Gupy) tailored to your uploaded CV&apos;s real stack.
              </p>
            </div>
          </div>

          <form onSubmit={handleExploreAi} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-5">
              <label htmlFor="explore-query" className="sr-only">
                Role or keyword query
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="explore-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g., Senior Frontend Engineer React TypeScript"
                  className="w-full h-9 pl-8 pr-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="explore-market" className="sr-only">
                Market
              </label>
              <select
                id="explore-market"
                value={market}
                onChange={(e) => setMarket(e.target.value as 'Both' | 'International' | 'Brazil')}
                className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="Both">Intl + Brazil</option>
                <option value="International">International</option>
                <option value="Brazil">Brazil (PT-BR)</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="explore-mode" className="sr-only">
                Work mode
              </label>
              <select
                id="explore-mode"
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value as 'Remote' | 'Hybrid' | 'Any')}
                className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="Remote">Remote</option>
                <option value="Hybrid">Hybrid / Remote</option>
                <option value="Any">Any location</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={searching}
                className="w-full h-9 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                {searching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Compass className="w-3.5 h-3.5" />
                )}
                <span>{searching ? 'Searching Web...' : 'Explore Live Jobs'}</span>
              </button>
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

          {!results ? (
            <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-800 p-8 text-center space-y-2">
              <Compass className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                Ready to discover live openings matched to your CV
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto">
                Click &ldquo;Explore Live Jobs&rdquo; to search real ATS boards with Google Search grounding, then send any listing straight to VagaPilot Copilot for deterministic fit scoring.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {results.searchNote && (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{results.searchNote}</p>
              )}

              {results.jobs.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4">
                  No direct postings matched those filters. Try broadening the query or switching Market to Intl + Brazil.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {results.jobs.map((lead) => {
                    const isSaved = Boolean(savedIds[lead.id]);
                    return (
                      <article
                        key={lead.id}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/70 p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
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
                                description: `${lead.title} at ${lead.company} (${lead.location})\n\n${lead.summary}`,
                                customQuestions: [],
                                isSimulator: false,
                              })
                            }
                            className="flex-1 h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <Target className="w-3.5 h-3.5" />
                            <span>Score in Copilot</span>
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
                            <span>{isSaved ? 'Saved' : 'Save'}</span>
                          </button>

                          {lead.url && (
                            <a
                              href={lead.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open original job posting"
                              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Apply</span>
                            </a>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Verified Google Search Sources */}
              {results.sources.length > 0 && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    Verified Google Search Sources ({results.sources.length})
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {results.sources.slice(0, 10).map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-emerald-500/40 text-[11px] text-zinc-700 dark:text-zinc-300 max-w-[260px]"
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
