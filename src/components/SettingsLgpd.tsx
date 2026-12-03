import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ContractPreference, UserSettings } from '../core/types';
import { sanitizeBrazilianPiiText } from '../core/piiSanitizer';

interface SettingsLgpdProps {
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => void;
  onClearAllData: () => void;
}

export function SettingsLgpd({
  settings,
  onUpdateSettings,
  onExportJson,
  onImportJson,
  onClearAllData,
}: SettingsLgpdProps) {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [importStatus, setImportStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // Interactive local LGPD sandbox test
  const [testInput, setTestInput] = useState(
    'Nome: Lucas Ferreira | CPF: 123.456.789-00 | RG: 12.345.678-X | Pretensão: R$ 18.000/mês'
  );
  const testResult = sanitizeBrazilianPiiText(testInput);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    try {
      const text = await file.text();
      onImportJson(text);
      setImportStatus({ type: 'ok', msg: `Backup imported from ${file.name}.` });
    } catch (err) {
      setImportStatus({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to parse JSON backup.',
      });
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
            Settings, Brazilian Market Defaults & LGPD Privacy Guard
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            All profiles, applications, and interview history stay strictly in your browser&apos;s localStorage.
          </p>
        </div>

        {/* Screening Defaults */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Screening & Market Defaults (Brazil CLT/PJ & International)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Used automatically by the zero-token heuristic autofill engine on Ashby, Greenhouse, Lever, LinkedIn, Workday, and Gupy.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="set-contract"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Contract Type Preference
              </label>
              <select
                id="set-contract"
                value={settings.contractType}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    contractType: e.target.value as ContractPreference,
                  })
                }
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              >
                <option value="CLT">CLT (Brazil)</option>
                <option value="PJ">PJ (Brazil Contractor)</option>
                <option value="Both">Both (CLT or PJ)</option>
                <option value="International">International (USD / EUR Contractor or EOR)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="set-notice"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Notice Period
              </label>
              <input
                id="set-notice"
                type="text"
                value={settings.noticePeriod}
                onChange={(e) => onUpdateSettings({ ...settings, noticePeriod: e.target.value })}
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="set-brl"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Salary Expectation (BRL / month) — Optional Override
              </label>
              <input
                id="set-brl"
                type="text"
                value={settings.salaryBrlMonthly}
                placeholder="Auto (Market-Calibrated: CV × Company × Role)"
                onChange={(e) =>
                  onUpdateSettings({ ...settings, salaryBrlMonthly: e.target.value })
                }
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
              />
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                Leave blank for realistic AI market calibration per job, or enter a fixed value to override.
              </p>
            </div>

            <div>
              <label
                htmlFor="set-usd"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Salary Expectation (USD) — Optional Override
              </label>
              <input
                id="set-usd"
                type="text"
                value={settings.salaryUsdYearly}
                placeholder="Auto (Market-Calibrated: CV × Company × LATAM/US)"
                onChange={(e) =>
                  onUpdateSettings({ ...settings, salaryUsdYearly: e.target.value })
                }
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
              />
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                Leave blank to auto-calibrate realistic LATAM nearshore vs direct US/EU remote bands.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="set-auth"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Work Authorization
              </label>
              <input
                id="set-auth"
                type="text"
                value={settings.workAuthorization}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, workAuthorization: e.target.value })
                }
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="set-langs"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Languages
              </label>
              <input
                id="set-langs"
                type="text"
                value={settings.defaultLanguages}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, defaultLanguages: e.target.value })
                }
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        </section>

        {/* LGPD Privacy Controls */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  LGPD Privacy Guard (CPF & RG Auto-Redaction)
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  Automatically scrubs Brazilian CPF and RG document identifiers locally via regex before any prompt is sent to Gemini.
                </p>
              </div>
            </div>

            <div className="shrink-0 px-3.5 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-right">
              <p className="text-[10px] uppercase font-mono text-emerald-700 dark:text-emerald-400">
                PII Items Redacted
              </p>
              <p
                data-testid="lgpd-redacted-counter"
                className="font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300"
              >
                {settings.redactedCount}
              </p>
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 cursor-pointer">
            <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              Auto-redact Brazilian CPF & RG before calling Gemini
            </span>
            <input
              type="checkbox"
              checked={settings.lgpdAutoRedact}
              onChange={(e) =>
                onUpdateSettings({ ...settings, lgpdAutoRedact: e.target.checked })
              }
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          {/* Local Live Sanitizer Verification */}
          <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <label
                htmlFor="lgpd-sandbox-input"
                className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-emerald-500" />
                <span>Test LGPD Sanitizer Locally (No Network Call)</span>
              </label>
              <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                {testResult.redactedCount} pattern{testResult.redactedCount === 1 ? '' : 's'} caught
              </span>
            </div>
            <input
              id="lgpd-sandbox-input"
              type="text"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100"
            />
            <div className="p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-950 font-mono text-xs text-emerald-700 dark:text-emerald-400 break-all">
              {testResult.sanitized}
            </div>
          </div>
        </section>

        {/* Local Data Portability & Reset */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Local Backup & Data Ownership
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Export all CVs, tracked jobs, interview reports, and preferences as portable JSON.
            </p>
          </div>

          {importStatus && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                importStatus.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {importStatus.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{importStatus.msg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onExportJson}
              className="px-4 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Backup</span>
            </button>

            <input
              ref={importRef}
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="px-4 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON Backup</span>
            </button>

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="ml-auto px-4 py-2 rounded-md border border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All Local Data</span>
              </button>
            ) : (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-rose-500 font-medium">Confirm full wipe?</span>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllData();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 rounded bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold"
                >
                  Yes, Clear All
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
