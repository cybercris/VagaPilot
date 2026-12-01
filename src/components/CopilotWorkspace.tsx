import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileCheck2,
  Globe,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Send,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import type { JobPosting } from '../core/types';
import {
  extractJobDetails,
  fetchJobFromUrl,
  type GeminiClientOptions,
} from '../core/geminiService';
import { validatePublicJobUrl } from '../core/urlUtils';

export type CopilotWorkspaceMode = 'simulator' | 'paste';

interface CopilotWorkspaceProps {
  mode: CopilotWorkspaceMode;
  onModeChange: (mode: CopilotWorkspaceMode) => void;
  simulatorKey: 'ashby' | 'gupy';
  onSimulatorKeyChange: (key: 'ashby' | 'gupy') => void;
  simulatorSubTab: 'overview' | 'application';
  onSimulatorSubTabChange: (tab: 'overview' | 'application') => void;
  activeJob: JobPosting;
  pastedJob: JobPosting;
  onUpdatePastedJob: (job: JobPosting) => void;
  formValues: Record<string, string>;
  highlightedFields: Record<string, boolean>;
  onFormFieldChange: (fieldId: string, value: string) => void;
  onSimulatorSubmit: () => void;
  simulatorSubmitted: boolean;
  geminiOptions: GeminiClientOptions;
}

export function CopilotWorkspace({
  mode,
  onModeChange,
  simulatorKey,
  onSimulatorKeyChange,
  simulatorSubTab,
  onSimulatorSubTabChange,
  activeJob,
  pastedJob,
  onUpdatePastedJob,
  formValues,
  highlightedFields,
  onFormFieldChange,
  onSimulatorSubmit,
  simulatorSubmitted,
  geminiOptions,
}: CopilotWorkspaceProps) {
  const [rawPasteUrl, setRawPasteUrl] = useState(pastedJob.url || '');
  const [rawPasteText, setRawPasteText] = useState(pastedJob.description || '');
  const [newQuestion, setNewQuestion] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setRawPasteUrl(pastedJob.url || '');
    setRawPasteText(pastedJob.description || '');
  }, [pastedJob.id]);

  const handleFetchFromLiveUrl = async () => {
    setExtractError(null);
    const check = validatePublicJobUrl(rawPasteUrl);
    if (!check.ok) {
      setExtractError(check.error);
      return;
    }
    setFetchingUrl(true);
    try {
      const fetched = await fetchJobFromUrl(check.url, geminiOptions);
      setRawPasteUrl(fetched.url);
      setRawPasteText(fetched.description);
      onUpdatePastedJob({
        ...pastedJob,
        id: `url-job-${Date.now()}`,
        title: fetched.title,
        company: fetched.company,
        location: fetched.location,
        salary: fetched.salary,
        atsType: fetched.atsType,
        language: fetched.language,
        url: fetched.url,
        description: fetched.description,
        isSimulator: false,
      });
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Failed to fetch URL.');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleExtractPastedJob = async () => {
    setExtractError(null);
    if (!rawPasteText.trim() || rawPasteText.trim().length < 20) {
      setExtractError('Paste at least 20 characters of a real job description first.');
      return;
    }
    setExtracting(true);
    try {
      const extracted = await extractJobDetails(rawPasteText, rawPasteUrl, geminiOptions);
      onUpdatePastedJob({
        ...pastedJob,
        id: `live-job-${Date.now()}`,
        title: extracted.title,
        company: extracted.company,
        location: extracted.location,
        salary: extracted.salary,
        atsType: extracted.atsType,
        language: extracted.language,
        url: rawPasteUrl.trim() || undefined,
        description: extracted.cleanedDescription || rawPasteText.trim(),
        isSimulator: false,
      });
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Failed to extract job details.');
    } finally {
      setExtracting(false);
    }
  };

  const handleAddCustomQuestion = () => {
    const trimmed = newQuestion.trim();
    if (!trimmed) return;
    const existing = pastedJob.customQuestions || [];
    onUpdatePastedJob({
      ...pastedJob,
      customQuestions: [...existing, trimmed],
    });
    setNewQuestion('');
  };

  const handleRemoveCustomQuestion = (idx: number) => {
    const existing = pastedJob.customQuestions || [];
    onUpdatePastedJob({
      ...pastedJob,
      customQuestions: existing.filter((_, i) => i !== idx),
    });
  };

  const handleApplicationFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const fields = activeJob.applicationFields || [];
    const missing = fields.filter(
      (f) => f.required && !(formValues[f.id] || '').trim()
    );
    if (missing.length > 0) {
      setValidationError(
        `Please complete required fields before submitting: ${missing
          .slice(0, 3)
          .map((m) => m.label)
          .join(', ')}${missing.length > 3 ? ` (+${missing.length - 3} more)` : ''}.`
      );
      return;
    }
    onSimulatorSubmit();
  };

  const filledCount = Object.values(highlightedFields).filter(Boolean).length;

  return (
    <div className="flex-1 min-w-0 flex flex-col">
      {/* Top Workspace Mode Switcher */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => onModeChange('simulator')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'simulator'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Interactive ATS Simulator
          </button>
          <button
            type="button"
            onClick={() => onModeChange('paste')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'paste'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Live Job Paste Mode
          </button>
        </div>

        {mode === 'simulator' ? (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-zinc-500 dark:text-zinc-400 mr-1">Board:</span>
            <button
              type="button"
              onClick={() => {
                onSimulatorKeyChange('ashby');
                setValidationError(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap transition-colors ${
                simulatorKey === 'ashby'
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Ashby International (EN)
            </button>
            <button
              type="button"
              onClick={() => {
                onSimulatorKeyChange('gupy');
                setValidationError(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap transition-colors ${
                simulatorKey === 'gupy'
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Gupy Brazil (PT-BR)
            </button>
          </div>
        ) : (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Paste any real JD from Ashby, Greenhouse, Lever, LinkedIn, Workday, or Gupy
          </p>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-6">
        {mode === 'simulator' ? (
          <div className="max-w-3xl mx-auto">
            {/* Simulated Browser URL Bar */}
            <div className="mb-4 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="font-mono truncate">{activeJob.url}</span>
              </div>
              <span className="font-mono text-[11px] shrink-0 text-zinc-500 dark:text-zinc-400">
                ATS: {activeJob.atsType}
              </span>
            </div>

            {/* Simulated Job Header */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="p-6 border-b border-zinc-200 dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-2">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" />
                    {activeJob.company}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {activeJob.location}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {activeJob.salary}
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {activeJob.title}
                </h1>

                {/* Overview vs Application Sub-Tabs */}
                <div className="mt-5 flex items-center gap-6 border-b border-zinc-200 dark:border-zinc-800 -mb-6">
                  <button
                    type="button"
                    onClick={() => onSimulatorSubTabChange('overview')}
                    className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                      simulatorSubTab === 'overview'
                        ? 'border-emerald-500 text-zinc-900 dark:text-zinc-50'
                        : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {activeJob.language === 'pt-BR' ? 'Descrição da Vaga' : 'Overview'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSimulatorSubTabChange('application')}
                    className={`pb-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
                      simulatorSubTab === 'application'
                        ? 'border-emerald-500 text-zinc-900 dark:text-zinc-50'
                        : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    <span>{activeJob.language === 'pt-BR' ? 'Candidatura' : 'Application'}</span>
                    {filledCount > 0 && (
                      <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                        ({filledCount} filled)
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Overview Content */}
              {simulatorSubTab === 'overview' ? (
                <div className="p-6 space-y-4">
                  <div className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                    {activeJob.description}
                  </div>
                  <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      Ready to test Copilot autofill on this {activeJob.atsType} form?
                    </span>
                    <button
                      type="button"
                      onClick={() => onSimulatorSubTabChange('application')}
                      className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {activeJob.language === 'pt-BR' ? 'Ir para Candidatura' : 'Apply for This Role'}
                    </button>
                  </div>
                </div>
              ) : (
                /* Application Form */
                <form onSubmit={handleApplicationFormSubmit} className="p-6 space-y-5" noValidate>
                  {simulatorSubmitted && (
                    <div
                      role="status"
                      className="p-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 flex items-start gap-3"
                    >
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                          {activeJob.language === 'pt-BR'
                            ? `Candidatura enviada para ${activeJob.company}!`
                            : `Application submitted to ${activeJob.company}!`}
                        </p>
                        <p className="text-xs text-emerald-700/90 dark:text-emerald-300/80 mt-0.5">
                          This job has been marked as Applied in your Job Tracker.
                        </p>
                      </div>
                    </div>
                  )}

                  {validationError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{validationError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(activeJob.applicationFields || []).map((field) => {
                      const val = formValues[field.id] || '';
                      const isHighlighted = Boolean(highlightedFields[field.id]);
                      const isFullWidth =
                        field.type === 'textarea' ||
                        field.type === 'file' ||
                        field.label.length > 42;

                      const baseInputClass = `w-full rounded-md border px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-colors ${
                        isHighlighted
                          ? 'border-emerald-500 ring-2 ring-emerald-500/35 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08]'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`;

                      return (
                        <div
                          key={field.id}
                          className={isFullWidth ? 'sm:col-span-2' : 'col-span-1'}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor={`sim-field-${field.id}`}
                              className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                            >
                              {field.label}
                              {field.required && (
                                <span className="text-rose-500 ml-0.5">*</span>
                              )}
                            </label>
                            {isHighlighted && (
                              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                                Autofilled
                              </span>
                            )}
                          </div>

                          {field.type === 'file' ? (
                            <div
                              id={`sim-field-${field.id}`}
                              className={`rounded-md border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                                isHighlighted
                                  ? 'border-emerald-500 ring-2 ring-emerald-500/35 bg-emerald-500/[0.08]'
                                  : 'border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <FileCheck2
                                  className={`w-4 h-4 shrink-0 ${
                                    val
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-zinc-400'
                                  }`}
                                />
                                <span className="text-xs font-mono truncate text-zinc-700 dark:text-zinc-200">
                                  {val || 'No PDF attached yet — use Copilot Autofill or click Attach'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onFormFieldChange(
                                    field.id,
                                    val || 'Candidate_Resume.pdf'
                                  )
                                }
                                className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 whitespace-nowrap"
                              >
                                {val ? 'Attached' : 'Attach PDF'}
                              </button>
                            </div>
                          ) : field.type === 'select' ? (
                            <select
                              id={`sim-field-${field.id}`}
                              value={val}
                              onChange={(e) => onFormFieldChange(field.id, e.target.value)}
                              className={baseInputClass}
                            >
                              <option value="">
                                {activeJob.language === 'pt-BR'
                                  ? 'Selecione uma opção...'
                                  : 'Select an option...'}
                              </option>
                              {(field.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === 'textarea' ? (
                            <textarea
                              id={`sim-field-${field.id}`}
                              rows={3}
                              value={val}
                              placeholder={field.placeholder}
                              onChange={(e) => onFormFieldChange(field.id, e.target.value)}
                              className={baseInputClass}
                            />
                          ) : (
                            <input
                              id={`sim-field-${field.id}`}
                              type={field.type}
                              value={val}
                              placeholder={field.placeholder}
                              onChange={(e) => onFormFieldChange(field.id, e.target.value)}
                              className={baseInputClass}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Human-in-the-loop: review every green-highlighted field before submitting.
                    </p>
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {activeJob.language === 'pt-BR'
                          ? 'Enviar Candidatura'
                          : 'Submit Application'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* Live Job Paste Mode */
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                    Paste Real Job Posting
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Gemini extracts Title, Company, Location, Salary, and ATS tag for your Copilot.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExtractPastedJob}
                  disabled={extracting}
                  className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ClipboardPaste className="w-3.5 h-3.5" />
                  )}
                  <span>{extracting ? 'Extracting...' : 'Extract with Gemini'}</span>
                </button>
              </div>

              {extractError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{extractError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="paste-job-url"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Real Job Posting URL (Fetch Automatically or Paste Text Below)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="paste-job-url"
                    type="url"
                    value={rawPasteUrl}
                    onChange={(e) => setRawPasteUrl(e.target.value)}
                    placeholder="https://cyr-managment.breezy.hr/p/... or https://jobs.ashbyhq.com/... or https://company.gupy.io/..."
                    className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleFetchFromLiveUrl}
                    disabled={fetchingUrl || !rawPasteUrl.trim()}
                    className="px-3.5 py-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    {fetchingUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>{fetchingUrl ? 'Fetching URL...' : 'Fetch from URL'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="paste-job-desc"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Full Job Description Text
                </label>
                <textarea
                  id="paste-job-desc"
                  rows={7}
                  value={rawPasteText}
                  onChange={(e) => {
                    setRawPasteText(e.target.value);
                    onUpdatePastedJob({
                      ...pastedJob,
                      description: e.target.value,
                    });
                  }}
                  placeholder="Paste the full job description here (English or Portuguese)..."
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Editable Extracted Metadata */}
              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="live-title"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Role Title
                  </label>
                  <input
                    id="live-title"
                    type="text"
                    value={pastedJob.title}
                    onChange={(e) => onUpdatePastedJob({ ...pastedJob, title: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="live-company"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Company
                  </label>
                  <input
                    id="live-company"
                    type="text"
                    value={pastedJob.company}
                    onChange={(e) => onUpdatePastedJob({ ...pastedJob, company: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="live-location"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Location
                  </label>
                  <input
                    id="live-location"
                    type="text"
                    value={pastedJob.location}
                    onChange={(e) => onUpdatePastedJob({ ...pastedJob, location: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="live-salary"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      Salary
                    </label>
                    <input
                      id="live-salary"
                      type="text"
                      value={pastedJob.salary}
                      onChange={(e) => onUpdatePastedJob({ ...pastedJob, salary: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="live-ats"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      ATS Platform
                    </label>
                    <select
                      id="live-ats"
                      value={pastedJob.atsType}
                      onChange={(e) =>
                        onUpdatePastedJob({
                          ...pastedJob,
                          atsType: e.target.value as JobPosting['atsType'],
                        })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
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
                </div>
              </div>
            </div>

            {/* Optional Custom Screening Questions */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Custom Screening Questions to Answer
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Add open-ended questions from the application form; the Copilot Autofill tab will draft truthful answers ready to copy.
                </p>
              </div>

              <div className="flex gap-2">
                <label htmlFor="new-screening-q" className="sr-only">
                  Add screening question
                </label>
                <input
                  id="new-screening-q"
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomQuestion();
                    }
                  }}
                  placeholder="e.g., Why do you want to join our platform team?"
                  className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomQuestion}
                  className="px-3.5 py-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Question</span>
                </button>
              </div>

              {(pastedJob.customQuestions || []).length > 0 ? (
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {(pastedJob.customQuestions || []).map((q, idx) => (
                    <li key={`${q}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                      <span className="text-sm text-zinc-700 dark:text-zinc-300">
                        <span className="font-mono text-xs text-zinc-400 mr-2">Q{idx + 1}.</span>
                        {q}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomQuestion(idx)}
                        aria-label={`Remove question ${idx + 1}`}
                        className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-rose-500 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  No custom questions added yet. Standard fields (Name, Email, Salary, CLT/PJ) are always ready in the Copilot Autofill tab.
                </p>
              )}

              {pastedJob.url && (
                <div className="pt-2 flex items-center justify-end">
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                    <ExternalLink className="w-3 h-3" />
                    {pastedJob.url}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
