import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  buildQaReportMarkdown,
  exportQaReportToGoogleDrive,
  type DriveExportResult,
  type DriveUploadProgress,
  type QaReportPayload,
} from '../core/googleDriveService';

interface QaDriveReportProps {
  user: User | null;
  workspaceToken: string | null;
  workspaceConnecting: boolean;
  onConnectWorkspace: () => Promise<string | null>;
  onClearWorkspaceToken: () => void;
}

export function QaDriveReport({
  user,
  workspaceToken,
  workspaceConnecting,
  onConnectWorkspace,
  onClearWorkspaceToken,
}: QaDriveReportProps) {
  const [report, setReport] = useState<QaReportPayload | null>(null);
  const [loadingReport, setLoadingReport] = useState<boolean>(true);
  const [runningQa, setRunningQa] = useState<boolean>(false);
  const [qaError, setQaError] = useState<string | null>(null);

  const [zoomedShot, setZoomedShot] = useState<{
    filename: string;
    label: string;
    scenario: string;
    publicUrl: string;
  } | null>(null);

  // Google Drive export + mandatory confirmation modal
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<DriveUploadProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<DriveExportResult | null>(null);

  const loadLatestReport = useCallback(async () => {
    setLoadingReport(true);
    setQaError(null);
    try {
      const res = await fetch('/api/qa/latest', { cache: 'no-store' });
      if (res.status === 404) {
        setReport(null);
        return;
      }
      const data = (await res.json()) as QaReportPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to load QA report (${res.status})`);
      }
      setReport(data);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Failed to load latest QA report.');
    } finally {
      setLoadingReport(false);
    }
  }, []);

  useEffect(() => {
    void loadLatestReport();
  }, [loadLatestReport]);

  const handleRunLiveQa = async () => {
    setRunningQa(true);
    setQaError(null);
    setExportResult(null);
    try {
      const res = await fetch('/api/qa/run', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as QaReportPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Automated QA suite failed (HTTP ${res.status}).`);
      }
      setReport(data);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Automated QA run failed.');
    } finally {
      setRunningQa(false);
    }
  };

  const handleConfirmDriveExport = async () => {
    if (!report || !workspaceToken) {
      setConfirmOpen(false);
      setExportError('Connect your Google account first to save to Google Drive.');
      return;
    }
    setExporting(true);
    setExportError(null);
    setConfirmOpen(false);

    try {
      const result = await exportQaReportToGoogleDrive(
        workspaceToken,
        report,
        (prog) => setExportProgress(prog)
      );
      setExportResult(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export report to Google Drive.';
      setExportError(msg);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('expired')) {
        onClearWorkspaceToken();
      }
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-500" />
              <h1 className="font-display text-lg md:text-xl font-bold text-zinc-900 dark:text-zinc-50">
                Automated QA Suite &amp; Google Drive Report
              </h1>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Real headless-browser Playwright validation across all VagaPilot features and 3 live job scenarios
              (LinkedIn Post → Email Apply + Honest CV Tailor, Hiring.cafe / Explore Jobs + Ashby Apply, and Match Score + Gupy PT-BR Apply),
              with one-tap export of the formatted Google Doc report and screenshots to your Google Drive.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {report && (
              <button
                type="button"
                onClick={() => {
                  const md = buildQaReportMarkdown(report);
                  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `vagapilot-qa-report-${new Date().toISOString().slice(0, 10)}.md`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .md</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadLatestReport()}
              disabled={loadingReport || runningQa}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleRunLiveQa}
              disabled={runningQa}
              className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
            >
              {runningQa ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Running Playwright QA (~30s)...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Full 3-Job QA Suite</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Google Drive Export Card */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  workspaceToken
                    ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-500'
                    : 'bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-500'
                }`}
              >
                <CloudUpload className="w-4 h-4" />
              </span>
              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Save Test Results &amp; Screenshots to Google Drive
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {workspaceToken
                    ? `Connected as ${user?.email || 'Google Account'} — creates a timestamped Drive folder with a Google Doc report + all PNG screenshots.`
                    : 'Sign in with Google to save the QA Google Doc and verification screenshots directly into your Google Drive.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!workspaceToken ? (
                <button
                  type="button"
                  onClick={() => void onConnectWorkspace()}
                  disabled={workspaceConnecting}
                  className="h-9 px-3.5 rounded-md border border-zinc-300 dark:border-zinc-600 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-medium shadow-xs flex items-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-4 h-4 shrink-0"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>{workspaceConnecting ? 'Connecting...' : 'Sign in with Google'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={!report || exporting}
                  className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                >
                  {exporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {exportProgress
                          ? `${exportProgress.step} (${exportProgress.completed}/${exportProgress.total})`
                          : 'Uploading to Google Drive...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="w-4 h-4" />
                      <span>Save Doc, .md &amp; Screenshots to Drive</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {exportError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{exportError}</span>
            </div>
          )}

          {exportResult && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  Saved Google Doc QA Report &amp; {exportResult.uploadedScreenshots.length} Screenshots to Google Drive!
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={exportResult.docUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Google Doc Report</span>
                </a>
                {exportResult.markdownUrl && (
                  <a
                    href={exportResult.markdownUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open .md Report</span>
                  </a>
                )}
                <a
                  href={exportResult.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Drive Folder</span>
                </a>
              </div>
            </div>
          )}
        </section>

        {/* Android Mobile Workflow Tip Card */}
        <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Smartphone className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Using VagaPilot on Your Android Phone (No Chrome Extension Needed)
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 max-w-3xl">
                Install VagaPilot as an Android app (Chrome menu <strong>⋮ → Install app</strong>). Once installed,
                whenever you spot a job on <strong>LinkedIn</strong> or <strong>Hiring.cafe</strong> on your phone,
                tap Android&apos;s <strong>Share → VagaPilot</strong> to open it straight into Email Apply or Copilot
                with instant Match Score, Honest CV PDF Tailoring, and Gmail sending!
              </p>
            </div>
          </div>
        </section>

        {qaError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{qaError}</span>
          </div>
        )}

        {/* QA Report Summary & Scenarios */}
        {loadingReport ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
            <span>Loading latest Playwright QA report...</span>
          </div>
        ) : !report ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              No QA report captured yet
            </p>
            <p className="text-xs text-zinc-500">
              Click <strong>Run Full 3-Job QA Suite</strong> above to run Playwright across all scenarios and capture fresh screenshots.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
                <p className="text-[11px] text-zinc-500">Overall Status</p>
                <p
                  className={`text-lg font-bold mt-0.5 ${
                    report.passed ? 'text-emerald-500' : 'text-rose-500'
                  }`}
                >
                  {report.passed ? 'ALL PASSED' : 'ISSUES FOUND'}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
                <p className="text-[11px] text-zinc-500">Checks Passed</p>
                <p className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
                  {report.summary.passedChecks} / {report.summary.totalChecks}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
                <p className="text-[11px] text-zinc-500">Jobs Tested</p>
                <p className="text-lg font-bold font-mono tabular-nums text-emerald-500 mt-0.5">
                  {report.summary.jobsTestedCount ?? 3} Scenarios
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
                <p className="text-[11px] text-zinc-500">Screenshots &amp; Errors</p>
                <p className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
                  {report.screenshots.length} imgs · {report.summary.consoleOrPageErrors} err
                </p>
              </div>
            </div>

            {/* 3-Job Scenarios Summary Cards */}
            {report.scenarios && report.scenarios.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {report.scenarios.map((sc) => (
                  <div
                    key={sc.id}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {sc.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          sc.status === 'passed'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {sc.status}
                      </span>
                    </div>
                    <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                      {sc.highlights.map((h, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {/* Screenshots Gallery */}
            {report.screenshots.length > 0 && (
              <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-emerald-500" />
                    <span>Captured Playwright Screenshots ({report.screenshots.length})</span>
                  </h2>
                  <span className="text-[11px] text-zinc-500">
                    Tap any screenshot to inspect full size
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {report.screenshots.map((shot) => (
                    <button
                      key={shot.filename}
                      type="button"
                      onClick={() => setZoomedShot(shot)}
                      className="group text-left rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 overflow-hidden hover:border-emerald-500/60 transition-colors"
                    >
                      <div className="aspect-video bg-zinc-900 overflow-hidden border-b border-zinc-200 dark:border-zinc-800">
                        <img
                          src={`${shot.publicUrl}?t=${encodeURIComponent(report.completedAt)}`}
                          alt={shot.label}
                          loading="lazy"
                          className="w-full h-full object-cover object-top group-hover:scale-[1.02] transition-transform"
                        />
                      </div>
                      <div className="p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                          {shot.scenario}
                        </p>
                        <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {shot.label}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Detailed Checks Table */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Verification Matrix
                </h2>
                <span className="text-[11px] font-mono text-zinc-500">
                  {new Date(report.completedAt).toLocaleString()}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 dark:bg-zinc-950 text-[11px] uppercase text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                    <tr>
                      <th className="px-4 py-2.5">Scenario</th>
                      <th className="px-4 py-2.5">Check</th>
                      <th className="px-4 py-2.5">Result</th>
                      <th className="px-4 py-2.5">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {report.checks.map((c, idx) => (
                      <tr key={`${c.name}-${idx}`}>
                        <td className="px-4 py-2.5 whitespace-nowrap text-zinc-500">
                          {c.scenario || 'Core'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                          {c.name}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              c.passed
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {c.passed ? 'PASS' : 'FAIL'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-300">{c.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Lightbox Modal for Screenshot Inspection */}
      {zoomedShot && report && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedShot(null)}
          className="fixed inset-0 z-50 bg-black/85 p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full max-h-[92vh] rounded-xl border border-zinc-700 bg-zinc-950 overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-emerald-400">{zoomedShot.scenario}</p>
                <p className="text-xs font-bold text-zinc-100">{zoomedShot.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setZoomedShot(null)}
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto p-3 flex-1 bg-zinc-900 flex items-center justify-center">
              <img
                src={`${zoomedShot.publicUrl}?t=${encodeURIComponent(report.completedAt)}`}
                alt={zoomedShot.label}
                className="max-w-full max-h-[78vh] rounded border border-zinc-800"
              />
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY Explicit Confirmation Modal before creating Google Drive files */}
      {confirmOpen && report && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-export-confirm-title"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h3
                id="drive-export-confirm-title"
                className="text-sm font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2"
              >
                <CloudUpload className="w-4 h-4 text-emerald-500" />
                <span>Confirm Export to Google Drive</span>
              </h3>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-zinc-600 dark:text-zinc-300">
              <p>
                VagaPilot will create a new folder in your Google Drive ({user?.email || 'your Google account'}) with the following items:
              </p>
              <ul className="space-y-1.5 list-disc pl-5 text-zinc-800 dark:text-zinc-200">
                <li>
                  <strong>1 new Drive folder</strong> (<code>VagaPilot QA Report — ...</code>)
                </li>
                <li>
                  <strong>1 formatted Google Doc</strong> summarizing all {report.summary.totalChecks} checks and 3 job scenarios
                </li>
                <li>
                  <strong>{report.screenshots.length} PNG verification screenshots</strong> linked directly inside the Google Doc
                </li>
              </ul>
              <p className="text-[11px] text-zinc-500">
                VagaPilot only accesses the files it creates here and never reads or modifies your other Drive files.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2 bg-zinc-50 dark:bg-zinc-950/60">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDriveExport()}
                className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>Confirm &amp; Save to Drive</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
