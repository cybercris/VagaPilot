import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileCheck,
  FileUp,
  Languages,
  Loader2,
  Plus,
  Printer,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AtsAuditIssue,
  AtsAuditResult,
  BulletOptimizationResult,
  JobPosting,
  ResumeProfile,
  ResumeTemplate,
} from '../core/types';
import { extractTextFromPdfFile, generateAtsPlainText } from '../core/atsParser';
import {
  buildTranslatedPdfFilename,
  generateResumePdf,
} from '../core/resumePdfGenerator';
import {
  auditResumeAts,
  optimizeResumeBulletOrSummary,
  parseResumeFromRawText,
  translateResumeCopy,
  type GeminiClientOptions,
} from '../core/geminiService';
import { ResumePreview } from './ResumePreview';
import { getUiCopy, type AppLocale } from '../core/i18n';

const ATS_AUDIT_CACHE_KEY = 'vagapilot_v1_ats_audit_cache_v1';

interface CachedAtsAuditEntry {
  fingerprint: string;
  auditedAt: string;
  result: AtsAuditResult;
}

function computeResumeAuditFingerprint(cv: ResumeProfile): string {
  const payload = JSON.stringify({
    id: cv.id,
    name: cv.basics?.fullName || '',
    headline: cv.basics?.headline || '',
    summary: cv.summary || '',
    skills: cv.skills || [],
    experiences: (cv.experiences || []).map((e) => ({
      c: e.company,
      r: e.role,
      b: e.bullets,
    })),
    education: (cv.education || []).map((ed) => `${ed.institution}|${ed.degree}|${ed.field}`),
  });
  let h = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ats-${cv.id}-${(h >>> 0).toString(36)}`;
}

function loadCachedAtsAudit(fingerprint: string): CachedAtsAuditEntry | null {
  try {
    const raw = window.localStorage.getItem(ATS_AUDIT_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedAtsAuditEntry>;
    return map?.[fingerprint] || null;
  } catch {
    return null;
  }
}

function saveCachedAtsAudit(entry: CachedAtsAuditEntry): void {
  try {
    const raw = window.localStorage.getItem(ATS_AUDIT_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedAtsAuditEntry>) : {};
    map[entry.fingerprint] = entry;
    // Keep at most 20 recent CV audit entries
    const keys = Object.keys(map);
    if (keys.length > 20) {
      delete map[keys[0]];
    }
    window.localStorage.setItem(ATS_AUDIT_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export type ResumeStudioTab = 'editor' | 'ats' | 'tailor' | 'translate';

interface ResumeStudioProps {
  resumes: ResumeProfile[];
  activeResume: ResumeProfile;
  activeJob: JobPosting;
  locale?: AppLocale;
  initialSubTab?: ResumeStudioTab;
  tailorMissingKeywords?: string[];
  onSelectResume: (id: string) => void;
  onUpdateResume: (updated: ResumeProfile) => void;
  onAddResume: (newResume: ResumeProfile) => void;
  onDeleteResume: (id: string) => void;
  onPrintResume: (resume: ResumeProfile) => void;
  geminiOptions: GeminiClientOptions;
}

const TARGET_LANGUAGES = [
  'Portuguese (PT-BR)',
  'English (US)',
  'Spanish (ES)',
  'German (DE)',
  'French (FR)',
  'Italian (IT)',
];

export function ResumeStudio({
  resumes,
  activeResume,
  activeJob,
  locale = 'pt-BR',
  initialSubTab = 'editor',
  tailorMissingKeywords = [],
  onSelectResume,
  onUpdateResume,
  onAddResume,
  onDeleteResume,
  onPrintResume,
  geminiOptions,
}: ResumeStudioProps) {
  const copy = getUiCopy(locale);
  const isPt = locale === 'pt-BR';
  const [subTab, setSubTab] = useState<ResumeStudioTab>(initialSubTab);

  // Sync subTab when parent jumps user here from "Tailor CV to This Job"
  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [rawImportText, setRawImportText] = useState('');
  const [importPdfName, setImportPdfName] = useState<string | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [skillDraft, setSkillDraft] = useState('');

  // ATS Checker state (persisted in localStorage per CV content fingerprint so unchanged CVs load in 0ms!)
  const resumeAuditFingerprint = useMemo(
    () => computeResumeAuditFingerprint(activeResume),
    [activeResume]
  );
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AtsAuditResult | null>(
    () => loadCachedAtsAudit(computeResumeAuditFingerprint(activeResume))?.result || null
  );
  const [auditSavedAt, setAuditSavedAt] = useState<string | null>(
    () => loadCachedAtsAudit(computeResumeAuditFingerprint(activeResume))?.auditedAt || null
  );
  const [auditError, setAuditError] = useState<string | null>(null);
  const [pendingIssueDiff, setPendingIssueDiff] = useState<AtsAuditIssue | null>(null);
  const [appliedIssueIds, setAppliedIssueIds] = useState<Record<string, boolean>>({});

  React.useEffect(() => {
    const cached = loadCachedAtsAudit(resumeAuditFingerprint);
    setAuditResult(cached?.result || null);
    setAuditSavedAt(cached?.auditedAt || null);
    setPendingIssueDiff(null);
    setAppliedIssueIds({});
  }, [resumeAuditFingerprint]);

  // AI Tailor state
  const [optimizingKey, setOptimizingKey] = useState<string | null>(null);
  const [tailorDiff, setTailorDiff] = useState<{
    key: string;
    targetType: 'summary' | 'bullet';
    expId?: string;
    bulletIndex?: number;
    result: BulletOptimizationResult;
  } | null>(null);
  const [tailorError, setTailorError] = useState<string | null>(null);

  // Translator state
  const [targetLang, setTargetLang] = useState('Portuguese (PT-BR)');
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translatedSuccessLabel, setTranslatedSuccessLabel] = useState<string | null>(null);

  const atsPlainText = useMemo(() => generateAtsPlainText(activeResume), [activeResume]);

  // Keyword scan fallback if user visits Tailor tab directly without running Match first
  const detectedMissingKeywords = useMemo(() => {
    if (tailorMissingKeywords.length > 0) return tailorMissingKeywords;
    const resumeLower = atsPlainText.toLowerCase();
    const commonTech = [
      'TypeScript',
      'React',
      'Next.js',
      'Node.js',
      'PostgreSQL',
      'Redis',
      'GraphQL',
      'Kubernetes',
      'Terraform',
      'Rust',
      'Go',
      'Kafka',
      'RabbitMQ',
      'NestJS',
      'AWS',
      'Docker',
      'Playwright',
      'Vitest',
      'CI/CD',
      'Core Web Vitals',
      'Design System',
    ];
    return commonTech.filter(
      (kw) =>
        activeJob.description.toLowerCase().includes(kw.toLowerCase()) &&
        !resumeLower.includes(kw.toLowerCase())
    );
  }, [tailorMissingKeywords, atsPlainText, activeJob.description]);

  const updateBasics = (field: keyof ResumeProfile['basics'], value: string) => {
    onUpdateResume({
      ...activeResume,
      updatedAt: new Date().toISOString(),
      basics: { ...activeResume.basics, [field]: value },
    });
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportOpen(true);
    setImportPdfName(file.name);
    setImporting(true);
    try {
      const extracted = await extractTextFromPdfFile(file);
      setRawImportText(extracted);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'PDF extraction failed.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleParseAndImport = async () => {
    setImportError(null);
    if (rawImportText.trim().length < 30) {
      setImportError('Paste or extract at least 30 characters of resume text first.');
      return;
    }
    setImporting(true);
    try {
      const parsed = await parseResumeFromRawText(rawImportText, importPdfName, geminiOptions);
      const created: ResumeProfile = {
        ...parsed,
        id: `cv-import-${Date.now()}`,
        template: 'modern',
        updatedAt: new Date().toISOString(),
        sourcePdfName: parsed.sourcePdfName || importPdfName,
      };
      onAddResume(created);
      setImportOpen(false);
      setRawImportText('');
      setImportPdfName(undefined);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to structure resume text.');
    } finally {
      setImporting(false);
    }
  };

  const handleDuplicateResume = () => {
    const copy: ResumeProfile = {
      ...JSON.parse(JSON.stringify(activeResume)),
      id: `cv-copy-${Date.now()}`,
      label: `${activeResume.label} (Copy)`,
      updatedAt: new Date().toISOString(),
    };
    onAddResume(copy);
  };

  const handleAddSkill = () => {
    const trimmed = skillDraft.trim();
    if (!trimmed) return;
    if (activeResume.skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setSkillDraft('');
      return;
    }
    onUpdateResume({
      ...activeResume,
      updatedAt: new Date().toISOString(),
      skills: [...activeResume.skills, trimmed],
    });
    setSkillDraft('');
  };

  const handleRunAtsAudit = async () => {
    setAuditError(null);
    setPendingIssueDiff(null);
    setAuditing(true);
    try {
      const result = await auditResumeAts(activeResume, activeJob, geminiOptions);
      const nowIso = new Date().toISOString();
      setAuditResult(result);
      setAuditSavedAt(nowIso);
      saveCachedAtsAudit({
        fingerprint: resumeAuditFingerprint,
        auditedAt: nowIso,
        result,
      });
      setAppliedIssueIds({});
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'ATS audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  const handleApplyAuditIssue = (issue: AtsAuditIssue) => {
    if (!issue.suggestedFix) return;
    if (issue.targetField === 'summary') {
      onUpdateResume({
        ...activeResume,
        summary: issue.suggestedFix,
        updatedAt: new Date().toISOString(),
      });
    } else if (issue.targetField === 'experience') {
      const nextExps = activeResume.experiences.map((exp) => {
        if (issue.targetExpId && exp.id !== issue.targetExpId) return exp;
        const idx =
          typeof issue.targetBulletIndex === 'number' &&
          issue.targetBulletIndex >= 0 &&
          issue.targetBulletIndex < exp.bullets.length
            ? issue.targetBulletIndex
            : 0;
        const bullets = [...exp.bullets];
        bullets[idx] = issue.suggestedFix!;
        return { ...exp, bullets };
      });
      onUpdateResume({
        ...activeResume,
        experiences: nextExps,
        updatedAt: new Date().toISOString(),
      });
    } else if (issue.targetField === 'skills') {
      const additions = issue.suggestedFix
        .split(/[,·\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const merged = Array.from(new Set([...activeResume.skills, ...additions]));
      onUpdateResume({
        ...activeResume,
        skills: merged,
        updatedAt: new Date().toISOString(),
      });
    }
    setAppliedIssueIds((prev) => ({ ...prev, [issue.id]: true }));
    setPendingIssueDiff(null);
  };

  const handleOptimizeTarget = async (
    key: string,
    targetType: 'summary' | 'bullet',
    originalText: string,
    expId?: string,
    bulletIndex?: number
  ) => {
    setTailorError(null);
    setOptimizingKey(key);
    try {
      const result = await optimizeResumeBulletOrSummary(
        activeResume,
        activeJob,
        targetType,
        originalText,
        detectedMissingKeywords,
        geminiOptions
      );
      setTailorDiff({ key, targetType, expId, bulletIndex, result });
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setOptimizingKey(null);
    }
  };

  const handleAcceptTailorDiff = () => {
    if (!tailorDiff) return;
    if (tailorDiff.targetType === 'summary') {
      onUpdateResume({
        ...activeResume,
        summary: tailorDiff.result.optimized,
        updatedAt: new Date().toISOString(),
      });
    } else if (tailorDiff.expId && typeof tailorDiff.bulletIndex === 'number') {
      const nextExps = activeResume.experiences.map((exp) => {
        if (exp.id !== tailorDiff.expId) return exp;
        const bullets = [...exp.bullets];
        bullets[tailorDiff.bulletIndex!] = tailorDiff.result.optimized;
        return { ...exp, bullets };
      });
      onUpdateResume({
        ...activeResume,
        experiences: nextExps,
        updatedAt: new Date().toISOString(),
      });
    }
    setTailorDiff(null);
  };

  const handleTranslateResume = async () => {
    setTranslateError(null);
    setTranslatedSuccessLabel(null);
    setTranslating(true);
    try {
      const resolvedLangCode: 'pt-BR' | 'en' = /portugu|pt/i.test(targetLang) ? 'pt-BR' : 'en';
      const translated = await translateResumeCopy(activeResume, targetLang, geminiOptions);
      const cleanTranslatedPdfName = buildTranslatedPdfFilename(
        activeResume.sourcePdfName,
        translated.basics?.fullName || activeResume.basics?.fullName,
        resolvedLangCode
      );
      const newResume: ResumeProfile = {
        ...translated,
        id: `cv-tr-${Date.now()}`,
        sourceResumeId: activeResume.sourceResumeId || activeResume.id,
        language: resolvedLangCode,
        template: activeResume.template,
        updatedAt: new Date().toISOString(),
        sourcePdfName: cleanTranslatedPdfName,
        // Clear original-language raw PDF bytes so exports/attachments generate in the translated language!
        rawPdfBase64: undefined,
      };
      onAddResume(newResume);
      setTranslatedSuccessLabel(`${newResume.label} (${cleanTranslatedPdfName})`);
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslating(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col">
      {/* Sub-navigation bar */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          {(
            [
              { id: 'editor', label: copy.resume.tabEditor },
              { id: 'ats', label: copy.resume.tabAts },
              { id: 'tailor', label: copy.resume.tabTailor },
              { id: 'translate', label: copy.resume.tabTranslate },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                subTab === t.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            onChange={handlePdfUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5 text-emerald-500" />
            <span>{copy.resume.uploadPdf}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const pdf = generateResumePdf(activeResume);
              const url = URL.createObjectURL(pdf.blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = pdf.filename;
              a.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 4000);
            }}
            className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{copy.resume.printPdf}</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintResume(activeResume)}
            title={isPt ? 'Abrir diálogo nativo de impressão' : 'Open browser print dialog'}
            aria-label={isPt ? 'Imprimir currículo' : 'Print resume'}
            className="h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Multi-CV Import Panel */}
      {importOpen && (
        <div className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-4">
          <div className="max-w-5xl mx-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Client-Side PDF Import (pdfjs-dist) or Raw Text Parse
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  PDF text is extracted locally in your browser; Gemini structures it into a new editable CV copy.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-medium flex items-center gap-1.5"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Choose PDF File</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  aria-label="Close import panel"
                  className="p-1.5 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {importPdfName && (
              <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                Extracted locally from: {importPdfName}
              </p>
            )}

            {importError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            <textarea
              rows={5}
              value={rawImportText}
              onChange={(e) => setRawImportText(e.target.value)}
              placeholder="Upload a PDF above or paste your plain-text resume here..."
              className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleParseAndImport}
                disabled={importing}
                className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
              >
                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{importing ? 'Parsing...' : 'Structure & Save as New CV'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {/* SUB-TAB 1: STRUCTURED EDITOR & TEMPLATES */}
        {subTab === 'editor' && (
          <div className="max-w-7xl mx-auto space-y-5">
            {/* Multi-CV Card Gallery (OwlApply-style quick CV manager) */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {copy.resume.myResumes} ({resumes.length})
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {copy.resume.sidePanelSyncedNote}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {resumes.map((cv) => {
                  const isActive = cv.id === activeResume.id;
                  return (
                    <button
                      key={cv.id}
                      type="button"
                      onClick={() => onSelectResume(cv.id)}
                      className={`text-left p-3.5 rounded-lg border transition-colors flex flex-col justify-between gap-2.5 ${
                        isActive
                          ? 'border-emerald-500 bg-emerald-500/[0.08] ring-1 ring-emerald-500/40'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-zinc-400 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-mono uppercase font-semibold px-1.5 py-0.5 rounded ${
                              isActive
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {isActive ? 'Active' : cv.language}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400 capitalize">
                            {cv.template}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {cv.sourcePdfName || cv.label}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {cv.basics.fullName} · {cv.skills.length} skills
                        </p>
                      </div>
                      <p className="text-[10px] text-zinc-400 font-mono truncate">
                        {cv.label}
                      </p>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setImportOpen(true);
                    fileInputRef.current?.click();
                  }}
                  className="p-3.5 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-emerald-500 bg-zinc-50/50 dark:bg-zinc-950/50 flex flex-col items-center justify-center gap-1.5 text-center transition-colors min-h-[104px]"
                >
                  <span className="w-7 h-7 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Upload PDF CV
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    EN or PT-BR · Local pdfjs
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Left: Structured Form Editor */}
            <div className="xl:col-span-6 space-y-5">
              {/* CV Meta & Multi-CV Actions */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Active Profile Metadata ({resumes.length} saved)
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDuplicateResume}
                      className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Duplicate</span>
                    </button>
                    {resumes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteResume(activeResume.id)}
                        className="px-2.5 py-1 rounded border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="cv-label"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      Version Label
                    </label>
                    <input
                      id="cv-label"
                      type="text"
                      value={activeResume.label}
                      onChange={(e) =>
                        onUpdateResume({ ...activeResume, label: e.target.value })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="cv-lang"
                      className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                    >
                      Language Code
                    </label>
                    <input
                      id="cv-lang"
                      type="text"
                      value={activeResume.language}
                      onChange={(e) =>
                        onUpdateResume({ ...activeResume, language: e.target.value })
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              {/* Basics */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Basics</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      ['fullName', 'Full Name'],
                      ['headline', 'Headline'],
                      ['email', 'Email'],
                      ['phone', 'Phone'],
                      ['location', 'Location'],
                      ['linkedin', 'LinkedIn URL'],
                      ['github', 'GitHub URL'],
                      ['portfolio', 'Portfolio URL'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className={key === 'headline' ? 'sm:col-span-2' : ''}>
                      <label
                        htmlFor={`basic-${key}`}
                        className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                      >
                        {label}
                      </label>
                      <input
                        id={`basic-${key}`}
                        type="text"
                        value={activeResume.basics[key]}
                        onChange={(e) => updateBasics(key, e.target.value)}
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Summary */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2">
                <label
                  htmlFor="cv-summary"
                  className="block text-sm font-semibold text-zinc-900 dark:text-zinc-50"
                >
                  Professional Summary
                </label>
                <textarea
                  id="cv-summary"
                  rows={4}
                  value={activeResume.summary}
                  onChange={(e) =>
                    onUpdateResume({
                      ...activeResume,
                      summary: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed"
                />
              </div>

              {/* Experiences */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Experience
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateResume({
                        ...activeResume,
                        experiences: [
                          {
                            id: `exp-${Date.now()}`,
                            company: 'New Company',
                            role: 'Senior Engineer',
                            location: 'Remote',
                            startDate: 'Jan 2025',
                            endDate: 'Present',
                            current: true,
                            bullets: ['Delivered measurable product improvement...'],
                          },
                          ...activeResume.experiences,
                        ],
                      })
                    }
                    className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Role</span>
                  </button>
                </div>

                <div className="space-y-4 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {activeResume.experiences.map((exp, expIdx) => (
                    <div key={exp.id} className={expIdx > 0 ? 'pt-4 space-y-2.5' : 'space-y-2.5'}>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          aria-label={`Role title ${expIdx + 1}`}
                          type="text"
                          value={exp.role}
                          onChange={(e) => {
                            const next = activeResume.experiences.map((item) =>
                              item.id === exp.id ? { ...item, role: e.target.value } : item
                            );
                            onUpdateResume({ ...activeResume, experiences: next });
                          }}
                          className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100"
                        />
                        <input
                          aria-label={`Company ${expIdx + 1}`}
                          type="text"
                          value={exp.company}
                          onChange={(e) => {
                            const next = activeResume.experiences.map((item) =>
                              item.id === exp.id ? { ...item, company: e.target.value } : item
                            );
                            onUpdateResume({ ...activeResume, experiences: next });
                          }}
                          className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                        />
                        <input
                          aria-label={`Start date ${expIdx + 1}`}
                          type="text"
                          value={exp.startDate}
                          onChange={(e) => {
                            const next = activeResume.experiences.map((item) =>
                              item.id === exp.id ? { ...item, startDate: e.target.value } : item
                            );
                            onUpdateResume({ ...activeResume, experiences: next });
                          }}
                          className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                        />
                        <div className="flex items-center gap-2">
                          <input
                            aria-label={`End date ${expIdx + 1}`}
                            type="text"
                            value={exp.current ? 'Present' : exp.endDate}
                            onChange={(e) => {
                              const next = activeResume.experiences.map((item) =>
                                item.id === exp.id
                                  ? {
                                      ...item,
                                      endDate: e.target.value,
                                      current: e.target.value.toLowerCase() === 'present',
                                    }
                                  : item
                              );
                              onUpdateResume({ ...activeResume, experiences: next });
                            }}
                            className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateResume({
                                ...activeResume,
                                experiences: activeResume.experiences.filter((x) => x.id !== exp.id),
                              })
                            }
                            aria-label={`Delete role ${exp.role}`}
                            className="p-1.5 rounded text-zinc-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {exp.bullets.map((bullet, bIdx) => (
                          <div key={bIdx} className="flex items-start gap-1.5">
                            <textarea
                              aria-label={`${exp.company} bullet ${bIdx + 1}`}
                              rows={2}
                              value={bullet}
                              onChange={(e) => {
                                const next = activeResume.experiences.map((item) => {
                                  if (item.id !== exp.id) return item;
                                  const bullets = [...item.bullets];
                                  bullets[bIdx] = e.target.value;
                                  return { ...item, bullets };
                                });
                                onUpdateResume({ ...activeResume, experiences: next });
                              }}
                              className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2 text-xs text-zinc-900 dark:text-zinc-100"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = activeResume.experiences.map((item) =>
                                  item.id === exp.id
                                    ? {
                                        ...item,
                                        bullets: item.bullets.filter((_, i) => i !== bIdx),
                                      }
                                    : item
                                );
                                onUpdateResume({ ...activeResume, experiences: next });
                              }}
                              aria-label={`Remove bullet ${bIdx + 1}`}
                              className="p-1.5 text-zinc-400 hover:text-rose-500"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const next = activeResume.experiences.map((item) =>
                              item.id === exp.id
                                ? { ...item, bullets: [...item.bullets, ''] }
                                : item
                            );
                            onUpdateResume({ ...activeResume, experiences: next });
                          }}
                          className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                        >
                          + Add Bullet
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Skills */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Skills</h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={skillDraft}
                    onChange={(e) => setSkillDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSkill();
                      }
                    }}
                    placeholder="Add skill (e.g., Kubernetes, Kafka)..."
                    className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddSkill}
                    className="px-3 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeResume.skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-800 dark:text-zinc-200"
                    >
                      <span>{skill}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateResume({
                            ...activeResume,
                            skills: activeResume.skills.filter((s) => s !== skill),
                          })
                        }
                        aria-label={`Remove skill ${skill}`}
                        className="text-zinc-400 hover:text-rose-500"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Template Selector + Live Print Preview */}
            <div className="xl:col-span-6 space-y-3 xl:sticky xl:top-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  {(['simple', 'modern', 'technical'] as ResumeTemplate[]).map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() =>
                        onUpdateResume({
                          ...activeResume,
                          template: tpl,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                        activeResume.template === tpl
                          ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  ATS-friendly single-column PDF export
                </span>
              </div>

              <ResumePreview resume={activeResume} />
            </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: ATS RESUME CHECKER */}
        {subTab === 'ats' && (
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Exact Raw ATS Parser Plain Text */}
            <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Raw ATS Parser Preview
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Exact linear plain text seen by Greenhouse, Lever, Ashby, Workday, and Gupy parsers.
                </p>
              </div>
              <pre className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 font-mono text-[11.5px] leading-relaxed text-zinc-800 dark:text-zinc-300 whitespace-pre-wrap overflow-x-auto max-h-[600px]">
                {atsPlainText}
              </pre>
            </div>

            {/* Right: Audit Scores & One-Click AI Fixes */}
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                      {isPt ? 'Auditoria ATS Estruturada' : 'Structured ATS Audit'}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {auditSavedAt
                        ? isPt
                          ? `Resultado salvo automaticamente em ${new Date(auditSavedAt).toLocaleString('pt-BR')} (0 tokens ao revisitar; re-audite somente se alterar o CV).`
                          : `Saved automatically on ${new Date(auditSavedAt).toLocaleString('en-US')} (0 tokens on revisit).`
                        : isPt
                          ? `Auditando contra vaga alvo: ${activeJob.title} (${activeJob.company})`
                          : `Auditing against active target: ${activeJob.title} (${activeJob.company})`}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="run-ats-audit-btn"
                    onClick={handleRunAtsAudit}
                    disabled={auditing}
                    className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    {auditing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileCheck className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {auditing
                        ? isPt
                          ? 'Auditando...'
                          : 'Auditing...'
                        : auditResult
                          ? isPt
                            ? 'Re-auditar ATS'
                            : 'Re-run ATS Audit'
                          : isPt
                            ? 'Rodar Auditoria ATS'
                            : 'Run ATS Audit'}
                    </span>
                  </button>
                </div>

                {auditError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300"
                  >
                    {auditError}
                  </div>
                )}

                {auditResult ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                      {[
                        { label: 'Overall', value: auditResult.overallScore },
                        { label: 'Structure', value: auditResult.structureScore },
                        { label: 'Keywords', value: auditResult.keywordsScore },
                        { label: 'Impact', value: auditResult.impactScore },
                        { label: 'Readability', value: auditResult.readabilityScore },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950"
                        >
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {metric.label}
                          </p>
                          <p
                            className={`font-mono text-xl font-bold tabular-nums mt-0.5 ${
                              metric.value >= 80
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : metric.value >= 60
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {metric.value}
                          </p>
                        </div>
                      ))}
                    </div>

                    <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      {auditResult.summary}
                    </p>

                    <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Actionable Issues ({auditResult.issues.length})
                      </h3>
                      {auditResult.issues.map((issue) => {
                        const isApplied = Boolean(appliedIssueIds[issue.id]);
                        const isPreviewing = pendingIssueDiff?.id === issue.id;
                        return (
                          <div
                            key={issue.id}
                            className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2 text-[11px]">
                                  <span
                                    className={`font-mono uppercase font-semibold ${
                                      issue.severity === 'critical'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : issue.severity === 'warning'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {issue.severity}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-zinc-500 dark:text-zinc-400">
                                    {issue.category}
                                  </span>
                                </div>
                                <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {issue.title}
                                </h4>
                                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                                  {issue.detail}
                                </p>
                              </div>

                              {isApplied ? (
                                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                                  <Check className="w-3.5 h-3.5" />
                                  Applied
                                </span>
                              ) : (
                                issue.suggestedFix && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingIssueDiff(isPreviewing ? null : issue)
                                    }
                                    className="px-2.5 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0"
                                  >
                                    <Wand2 className="w-3.5 h-3.5" />
                                    <span>{isPreviewing ? 'Hide Diff' : 'AI Fix'}</span>
                                  </button>
                                )
                              )}
                            </div>

                            {isPreviewing && issue.suggestedFix && (
                              <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                  <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/5">
                                    <p className="text-[10px] font-mono uppercase text-rose-500 mb-1">
                                      Before
                                    </p>
                                    <p className="text-zinc-700 dark:text-zinc-300">
                                      {issue.originalText || '(Current value)'}
                                    </p>
                                  </div>
                                  <div className="p-2.5 rounded border border-emerald-500/30 bg-emerald-500/5">
                                    <p className="text-[10px] font-mono uppercase text-emerald-500 mb-1">
                                      After (Suggested Fix)
                                    </p>
                                    <p className="text-zinc-900 dark:text-zinc-100">
                                      {issue.suggestedFix}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setPendingIssueDiff(null)}
                                    className="px-3 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-600 dark:text-zinc-300"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApplyAuditIssue(issue)}
                                    className="px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold"
                                  >
                                    Apply Fix to CV
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center space-y-2 border border-dashed border-zinc-300 dark:border-zinc-800 rounded-lg">
                    <ShieldAlert className="w-6 h-6 text-emerald-500 mx-auto" />
                    <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      Run an ATS audit to score Structure, Keywords, Impact, and Readability.
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Every AI fix shows a transparent Before / After diff before touching your CV.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: AI TAILOR & BULLET/KEYWORD OPTIMIZER */}
        {subTab === 'tailor' && (
          <div className="max-w-5xl mx-auto space-y-5">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Tailor Resume for {activeJob.title} at {activeJob.company}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Strictly truthful optimization: surfaces authentic impact and job terminology without fabricating skills.
                  </p>
                </div>
                <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                  {activeJob.atsType} · {activeJob.language}
                </span>
              </div>

              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                  Target / Missing Keywords from Active Job:
                </p>
                {detectedMissingKeywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {detectedMissingKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="px-2 py-0.5 rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-medium"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">
                    Great coverage — run Match Analysis in the Copilot drawer to discover nuanced requirement gaps.
                  </p>
                )}
              </div>
            </div>

            {tailorError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300"
              >
                {tailorError}
              </div>
            )}

            {/* Diff Preview Banner */}
            {tailorDiff && (
              <div className="rounded-xl border border-emerald-500/40 bg-white dark:bg-zinc-900 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    Proposed Optimization Diff
                  </h3>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {tailorDiff.result.rationale}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/5">
                    <p className="font-mono text-[10px] uppercase text-rose-500 mb-1">Original</p>
                    <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      {tailorDiff.result.original}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
                    <p className="font-mono text-[10px] uppercase text-emerald-500 mb-1">
                      Optimized (Truthful ATS-Ready)
                    </p>
                    <p className="text-zinc-900 dark:text-zinc-100 leading-relaxed">
                      {tailorDiff.result.optimized}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTailorDiff(null)}
                    className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={handleAcceptTailorDiff}
                    className="px-4 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept & Update CV</span>
                  </button>
                </div>
              </div>
            )}

            {/* Summary Optimization Row */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Professional Summary
                </h3>
                <button
                  type="button"
                  onClick={() => handleOptimizeTarget('summary', 'summary', activeResume.summary)}
                  disabled={optimizingKey === 'summary'}
                  className="px-3 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-medium flex items-center gap-1.5"
                >
                  {optimizingKey === 'summary' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>Optimize Summary</span>
                </button>
              </div>
              <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                {activeResume.summary}
              </p>
            </div>

            {/* Experience Bullets Optimization */}
            <div className="space-y-4">
              {activeResume.experiences.map((exp) => (
                <div
                  key={exp.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                      {exp.role} · {exp.company}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {exp.startDate} – {exp.current ? 'Present' : exp.endDate}
                    </p>
                  </div>
                  <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {exp.bullets.map((bullet, bIdx) => {
                      const key = `${exp.id}:${bIdx}`;
                      return (
                        <li
                          key={key}
                          className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300 flex-1">
                            {bullet}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              handleOptimizeTarget(key, 'bullet', bullet, exp.id, bIdx)
                            }
                            disabled={optimizingKey === key}
                            className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 hover:border-emerald-500/50 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            {optimizingKey === key ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3 text-emerald-500" />
                            )}
                            <span>Optimize Bullet</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUB-TAB 4: NON-DESTRUCTIVE AI RESUME TRANSLATOR */}
        {subTab === 'translate' && (
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <div className="flex items-start gap-3">
                <Languages className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                    Non-Destructive AI Resume Translator
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    Creates a brand-new separate resume copy in your Multi-CV switcher — your original{' '}
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      {activeResume.label}
                    </span>{' '}
                    is never overwritten. Candidate name, company names, tech tools, numbers/metrics, and exact bullet counts stay intact.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label
                    htmlFor="source-cv-readonly"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Source Resume (Preserved)
                  </label>
                  <input
                    id="source-cv-readonly"
                    type="text"
                    readOnly
                    value={`${activeResume.label} (${activeResume.language})`}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300"
                  />
                </div>
                <div>
                  <label
                    htmlFor="target-translate-lang"
                    className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Target Language
                  </label>
                  <select
                    id="target-translate-lang"
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {translateError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300"
                >
                  {translateError}
                </div>
              )}

              {translatedSuccessLabel && (
                <div
                  role="status"
                  className="p-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
                >
                  <span>
                    Created & switched to new translated copy: <strong>{translatedSuccessLabel}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubTab('editor')}
                    className="underline font-semibold whitespace-nowrap"
                  >
                    View in Editor
                  </button>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-4">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Current saved CVs: <strong className="font-mono">{resumes.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleTranslateResume}
                  disabled={translating}
                  className="px-5 py-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  {translating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Languages className="w-4 h-4" />
                  )}
                  <span>{translating ? 'Translating Copy...' : 'Create Translated Copy'}</span>
                </button>
              </div>
            </div>

            {/* Existing Multi-CV Library */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Your Multi-CV Library
              </h3>
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {resumes.map((cv) => (
                  <li
                    key={cv.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {cv.label}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Language: {cv.language} · Template: {cv.template} ·{' '}
                        {cv.experiences.reduce((acc, e) => acc + e.bullets.length, 0)} bullets
                      </p>
                    </div>
                    {cv.id === activeResume.id ? (
                      <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                        Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectResume(cv.id)}
                        className="px-3 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
                      >
                        Switch
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
