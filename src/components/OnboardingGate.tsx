import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Chrome,
  FileUp,
  Globe,
  Link2,
  Loader2,
  LogIn,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ResumeProfile } from '../core/types';
import { extractTextFromPdfFile } from '../core/atsParser';
import { parseResumeFromRawText, type GeminiClientOptions } from '../core/geminiService';
import { getUiCopy, type AppLocale } from '../core/i18n';

interface OnboardingGateProps {
  locale: AppLocale;
  onChangeLocale: (next: AppLocale) => void;
  user: User | null;
  localSessionActive: boolean;
  authBusy: boolean;
  authError: string | null;
  hasResume: boolean;
  geminiOptions: GeminiClientOptions;
  onSignInGoogle: () => void;
  onContinueLocal: () => void;
  onResumeCreated: (cv: ResumeProfile) => void;
  onSkipCvUpload: () => void;
}

export function OnboardingGate({
  locale,
  onChangeLocale,
  user,
  localSessionActive,
  authBusy,
  authError,
  hasResume,
  geminiOptions,
  onSignInGoogle,
  onContinueLocal,
  onResumeCreated,
  onSkipCvUpload,
}: OnboardingGateProps) {
  const copy = getUiCopy(locale);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [pdfName, setPdfName] = useState<string | undefined>(undefined);
  const [detectedLinks, setDetectedLinks] = useState<string[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAuthenticated = Boolean(user || localSessionActive);
  const isUnauthorizedDomain = Boolean(
    authError && /unauthorized-domain/i.test(authError)
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPdfName(file.name);
    setExtracting(true);
    try {
      const text = await extractTextFromPdfFile(file);
      setRawText(text);
      const linksMatch = text.match(/https?:\/\/[^\s]+/gi) || [];
      setDetectedLinks(Array.from(new Set(linksMatch)).slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ler o PDF.');
    } finally {
      setExtracting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleParseResume = async () => {
    if (rawText.trim().length < 30) {
      setError(
        locale === 'pt-BR'
          ? 'Envie um PDF ou cole pelo menos 30 caracteres do seu currículo.'
          : 'Upload a PDF or paste at least 30 characters of your resume.'
      );
      return;
    }
    setError(null);
    setParsing(true);
    try {
      const parsed = await parseResumeFromRawText(rawText, pdfName, geminiOptions);
      const created: ResumeProfile = {
        ...parsed,
        id: `cv-${Date.now()}`,
        template: 'modern',
        updatedAt: new Date().toISOString(),
        sourcePdfName: parsed.sourcePdfName || pdfName,
      };
      onResumeCreated(created);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : locale === 'pt-BR'
            ? 'Não foi possível estruturar o currículo agora.'
            : 'Could not structure the resume right now.'
      );
    } finally {
      setParsing(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col">
      {/* Top minimal bar */}
      <header className="h-14 px-6 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-emerald-500 text-zinc-950 flex items-center justify-center">
            <Briefcase className="w-4 h-4 stroke-[2.25]" />
          </span>
          <span className="font-display text-base font-bold tracking-tight">VagaPilot</span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onChangeLocale('pt-BR')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              locale === 'pt-BR'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            PT-BR
          </button>
          <button
            type="button"
            onClick={() => onChangeLocale('en')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              locale === 'en'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            EN
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left value proposition */}
          <div className="lg:col-span-5 space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
              <Sparkles className="w-3.5 h-3.5" />
              {copy.onboarding.badge}
            </span>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-zinc-900 dark:text-zinc-50">
              {copy.onboarding.title}
            </h1>

            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {copy.onboarding.subtitle}
            </p>

            <ul className="space-y-3 pt-1">
              {[
                { icon: ShieldCheck, text: copy.onboarding.feature1 },
                { icon: Chrome, text: copy.onboarding.feature2 },
                { icon: Mail, text: copy.onboarding.feature3 },
              ].map((item, i) => {
                const Icon = item.icon;
                return (
                  <li key={i} className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                    <Icon className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{item.text}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right interactive card */}
          <div className="lg:col-span-7 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 sm:p-8 shadow-sm space-y-6">
            {!isAuthenticated ? (
              <>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                    {copy.onboarding.step1Title}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {copy.onboarding.step1Desc}
                  </p>
                </div>

                {authError && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {isUnauthorizedDomain
                          ? copy.onboarding.unauthorizedTitle
                          : authError}
                      </span>
                    </div>
                    {isUnauthorizedDomain && (
                      <p className="text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                        {copy.onboarding.unauthorizedBody}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    disabled={authBusy}
                    className="w-full h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {authBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogIn className="w-4 h-4" />
                    )}
                    <span>{authBusy ? copy.nav.signingIn : copy.onboarding.googleBtn}</span>
                  </button>

                  <div className="relative py-1">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase">
                      <span className="bg-white dark:bg-zinc-900 px-2.5 text-zinc-400">
                        {locale === 'pt-BR' ? 'ou' : 'or'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onContinueLocal}
                    data-testid="continue-local-btn"
                    className="w-full h-11 px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 font-medium text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <UserCheck className="w-4 h-4 text-emerald-500" />
                    <span>{copy.onboarding.localBtn}</span>
                  </button>
                  <p className="text-[11px] text-center text-zinc-500 dark:text-zinc-400">
                    {copy.onboarding.localHint}
                  </p>
                </div>
              </>
            ) : !hasResume ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {user
                        ? `${user.displayName || user.email}`
                        : copy.nav.localModeBadge}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                    {copy.onboarding.step2Title}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {copy.onboarding.step2Desc}
                  </p>
                </div>

                {/* PDF Upload Dropzone */}
                <div className="rounded-xl border-2 border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950/60 p-5 text-center space-y-3">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={handleFileChange}
                    className="hidden"
                    id="onboarding-pdf-input"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={extracting || parsing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 font-semibold text-xs transition-colors"
                  >
                    {extracting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileUp className="w-4 h-4" />
                    )}
                    <span>
                      {extracting
                        ? copy.onboarding.uploadingPdf
                        : pdfName || copy.onboarding.uploadPdfBtn}
                    </span>
                  </button>

                  {detectedLinks.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                      <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                        <Link2 className="w-3 h-3 text-emerald-500" />
                        {copy.onboarding.linksDetected}:
                      </span>
                      {detectedLinks.map((lnk) => (
                        <span
                          key={lnk}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                        >
                          {lnk.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 38)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Extracted / Paste textarea */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="onboarding-raw-text"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    {rawText ? copy.onboarding.extractedReady : copy.onboarding.orPasteText}
                  </label>
                  <textarea
                    id="onboarding-raw-text"
                    rows={5}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={copy.onboarding.pastePlaceholder}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs font-mono text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleParseResume}
                    disabled={parsing || extracting || rawText.trim().length < 30}
                    data-testid="onboarding-parse-btn"
                    className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {parsing ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Globe className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {parsing ? copy.onboarding.parsingCv : copy.onboarding.analyzeCvBtn}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onSkipCvUpload}
                    disabled={parsing}
                    data-testid="onboarding-skip-btn"
                    className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 underline underline-offset-2 px-2 py-1"
                  >
                    {copy.onboarding.skipForNow}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
