import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Chrome,
  ClipboardCheck,
  Cloud,
  Code2,
  Compass,
  Download,
  FileText,
  FolderKanban,
  Globe,
  Languages,
  LogIn,
  LogOut,
  Mail,
  Mic,
  Moon,
  PanelRight,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Sunrise,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ResumeProfile, UserSettings } from '../core/types';
import type { FeatureFlags } from '../core/featureFlags';
import { getUiCopy, type AppLocale } from '../core/i18n';
import { getStoredByokGeminiKey, setStoredByokGeminiKey } from '../core/geminiService';
import { PWAInstallButton } from './PWAInstallButton';
import { TokenUsageWidget } from './TokenUsageWidget';

export type WorkspaceTab =
  | 'daily-radar'
  | 'copilot'
  | 'explore'
  | 'email-apply'
  | 'resume'
  | 'tracker'
  | 'interview'
  | 'qa'
  | 'settings';

interface TopNavProps {
  activeTab: WorkspaceTab;
  visibleTabs: WorkspaceTab[];
  featureFlags: FeatureFlags;
  locale: AppLocale;
  onChangeLocale: (next: AppLocale) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  resumes: ResumeProfile[];
  activeResumeId: string;
  onSelectResume: (id: string) => void;
  onLoadSampleCv: () => void;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
  onToggleTheme: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  trackedCount: number;
  dailyRadarPendingCount?: number;
  user: User | null;
  localSessionActive: boolean;
  authBusy: boolean;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onDownloadExtensionZip: () => void;
  onToggleDevMode: (enabled: boolean) => void;
  onClearAllData: () => void;
}

export function TopNav({
  activeTab,
  visibleTabs,
  featureFlags,
  locale,
  onChangeLocale,
  onSelectTab,
  resumes,
  activeResumeId,
  onSelectResume,
  onLoadSampleCv,
  settings,
  onUpdateSettings,
  onToggleTheme,
  drawerOpen,
  onToggleDrawer,
  trackedCount,
  dailyRadarPendingCount = 0,
  user,
  localSessionActive,
  authBusy,
  onSignInGoogle,
  onSignOut,
  onDownloadExtensionZip,
  onToggleDevMode,
  onClearAllData,
}: TopNavProps) {
  const copy = getUiCopy(locale);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [byokKey, setByokKey] = useState(() => getStoredByokGeminiKey());
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmReset(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const TAB_META: Record<
    WorkspaceTab,
    { label: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    'daily-radar': { label: copy.nav.dailyRadar, icon: Sunrise },
    explore: { label: copy.nav.explore, icon: Globe },
    'email-apply': { label: copy.nav.emailApply, icon: Mail },
    resume: { label: copy.nav.resume, icon: FileText },
    tracker: { label: copy.nav.tracker, icon: FolderKanban },
    copilot: { label: copy.nav.copilot, icon: Compass },
    interview: { label: copy.nav.interview, icon: Mic },
    qa: { label: copy.nav.qa, icon: ClipboardCheck },
    settings: { label: copy.nav.settings, icon: Settings },
  };

  return (
    <header className="no-print sticky top-0 z-30 min-h-14 py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm">
      <div className="min-h-11 px-3 lg:px-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0">
        {/* Zone 1: Brand Wordmark + Unified v4.0 Badge */}
        <button
          type="button"
          onClick={() => onSelectTab(visibleTabs[0] || 'explore')}
          className="order-1 flex items-center gap-1.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md px-1 py-0.5"
        >
          <span className="w-7 h-7 rounded-md bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0">
            <Briefcase className="w-4 h-4 stroke-[2.25]" />
          </span>
          <span className="font-display text-sm lg:text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50 hidden sm:inline">
            VagaPilot
          </span>
          <span
            data-testid="app-version-badge"
            className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
          >
            v4.5
          </span>
        </button>

        {/* Zone 2: Main Workspace Navigation (responsive wrap guarantees zero tab clipping at 862px..1440px and in ?dev=1) */}
        <nav
          aria-label="Main workspaces"
          className={`hidden md:flex flex-wrap min-w-0 items-center justify-start gap-1 px-0.5 ${
            visibleTabs.length > 5
              ? 'order-3 basis-full border-t border-zinc-200/60 dark:border-zinc-800/60 pt-1.5 2xl:order-2 2xl:basis-auto 2xl:flex-1 2xl:border-t-0 2xl:pt-0'
              : 'order-3 basis-full border-t border-zinc-200/60 dark:border-zinc-800/60 pt-1.5 xl:order-2 xl:basis-auto xl:flex-1 xl:border-t-0 xl:pt-0'
          }`}
        >
          {visibleTabs.map((tabId) => {
            const meta = TAB_META[tabId];
            if (!meta) return null;
            const Icon = meta.icon;
            const isActive = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                data-testid={`tab-${tabId}`}
                onClick={() => onSelectTab(tabId)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-1 lg:gap-1.5 px-2 lg:px-2.5 py-1.5 rounded-md text-[11px] lg:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-emerald-500/12 text-emerald-700 border border-emerald-500/30 dark:border-zinc-700 dark:bg-zinc-800 dark:text-emerald-400'
                    : 'border border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{meta.label}</span>
                {tabId === 'daily-radar' && dailyRadarPendingCount > 0 && (
                  <span
                    data-testid="daily-radar-badge"
                    className="ml-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500 text-zinc-950 font-mono text-[10px] font-bold tabular-nums"
                  >
                    {dailyRadarPendingCount}
                  </span>
                )}
                {tabId === 'tracker' && trackedCount > 0 && (
                  <span className="ml-0.5 font-mono text-[11px] tabular-nums opacity-75">
                    ({trackedCount})
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Active Resume Switcher + Theme + Account/Preferences Menu */}
        <div
          className={`flex items-center gap-1 lg:gap-1.5 shrink-0 ml-auto ${
            visibleTabs.length > 5 ? 'order-2 2xl:order-3 2xl:ml-0' : 'order-2 xl:order-3 xl:ml-0'
          }`}
        >
          <div className="flex items-center">
            <label htmlFor="active-resume-select" className="sr-only">
              {copy.nav.activeCv}
            </label>
            <select
              id="active-resume-select"
              value={activeResumeId}
              onChange={(e) => onSelectResume(e.target.value)}
              disabled={resumes.length === 0}
              className="h-8 max-w-[96px] lg:max-w-[125px] xl:max-w-[155px] truncate rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 lg:px-2 text-[11px] lg:text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {resumes.length === 0 ? (
                <option value="">{copy.nav.noCvYet}</option>
              ) : (
                resumes.map((cv) => (
                  <option key={cv.id} value={cv.id}>
                    {cv.sourcePdfName || cv.label}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Live Gemini Token Usage & Quota Meter */}
          <TokenUsageWidget locale={locale} />

          {/* Theme toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={settings.theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
            className="h-8 w-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0 transition-colors"
          >
            {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Copilot Drawer toggle ONLY in dev mode or on copilot tab */}
          {(featureFlags.showCopilotSimulator || activeTab === 'copilot') && (
            <button
              type="button"
              onClick={onToggleDrawer}
              aria-label={drawerOpen ? 'Collapse Copilot drawer' : 'Open Copilot drawer'}
              className={`h-8 px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                drawerOpen
                  ? 'border-emerald-500/50 bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5 shrink-0" />
              <span>Copilot</span>
            </button>
          )}

          {/* Unified Account & Preferences Menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              data-testid="account-menu-btn"
              aria-expanded={menuOpen}
              aria-label={copy.nav.accountMenu}
              className="flex items-center gap-1.5 h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full shrink-0"
                />
              ) : (
                <UserCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              )}
              <span className="hidden sm:inline max-w-[96px] truncate">
                {user
                  ? user.displayName?.split(' ')[0] || user.email?.split('@')[0]
                  : localSessionActive
                    ? copy.nav.localModeBadge
                    : copy.nav.signIn}
              </span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-4.5rem)] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-4 space-y-4 z-50">
                {/* Account Status */}
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {user ? user.displayName || user.email : copy.nav.localModeBadge}
                    </p>
                    <p
                      className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1"
                      title={
                        user
                          ? 'Dados sincronizados na sua conta Google Cloud Firestore.'
                          : 'Modo Local: dados salvos apenas neste navegador (não sobem para a nuvem até você entrar com Google).'
                      }
                    >
                      <Cloud className="w-3 h-3 text-emerald-500 shrink-0" />
                      <span>
                        {user
                          ? copy.nav.cloudSyncBadge
                          : locale === 'pt-BR'
                            ? 'Salvo apenas neste navegador (Modo Local)'
                            : 'Saved in this browser only (Local Mode)'}
                      </span>
                    </p>
                  </div>
                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut();
                      }}
                      disabled={authBusy}
                      className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-1 shrink-0"
                    >
                      <LogOut className="w-3 h-3" />
                      {copy.nav.signOut}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignInGoogle();
                      }}
                      disabled={authBusy}
                      className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      <LogIn className="w-3 h-3" />
                      Google
                    </button>
                  )}
                </div>

                {/* Language Selector */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Languages className="w-3.5 h-3.5 text-emerald-500" />
                    {copy.account.languageLabel}
                  </span>
                  <div className="flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onChangeLocale('pt-BR')}
                      className={`px-2 py-0.5 rounded font-medium ${
                        locale === 'pt-BR'
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      PT-BR
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLocale('en')}
                      className={`px-2 py-0.5 rounded font-medium ${
                        locale === 'en'
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      EN
                    </button>
                  </div>
                </div>

                {/* Chrome Extension Quick Download */}
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <Chrome className="w-3.5 h-3.5" />
                    <span>{copy.account.extensionTitle}</span>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug">
                    {copy.account.extensionDesc}
                  </p>
                  <button
                    type="button"
                    onClick={onDownloadExtensionZip}
                    className="w-full h-8 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{copy.account.downloadExtension}</span>
                  </button>
                </div>

                {/* Optional Salary Overrides */}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {copy.account.salaryTitle}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                    {copy.account.salaryDesc}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={settings.salaryBrlMonthly}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, salaryBrlMonthly: e.target.value })
                      }
                      placeholder={copy.account.salaryBrlPlaceholder}
                      className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono"
                    />
                    <input
                      type="text"
                      value={settings.salaryUsdYearly}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, salaryUsdYearly: e.target.value })
                      }
                      placeholder={copy.account.salaryUsdPlaceholder}
                      className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <label htmlFor="account-contract-type" className="text-[11px] text-zinc-600 dark:text-zinc-400">
                      {locale === 'pt-BR' ? 'Regime preferido' : 'Contract type'}
                    </label>
                    <select
                      id="account-contract-type"
                      value={settings.contractType}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          contractType: e.target.value as UserSettings['contractType'],
                        })
                      }
                      className="h-7 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-[11px]"
                    >
                      <option value="Both">{locale === 'pt-BR' ? 'CLT e PJ' : 'Both (CLT / PJ)'}</option>
                      <option value="CLT">CLT</option>
                      <option value="PJ">PJ / Contractor</option>
                    </select>
                  </div>
                </div>

                {/* Application profile: answers recurring screening questions */}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {locale === 'pt-BR' ? 'Perfil de candidatura' : 'Application profile'}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                    {locale === 'pt-BR'
                      ? 'Usado para responder perguntas recorrentes (remuneração atual, pretensão, motivação). Fica salvo neste dispositivo.'
                      : 'Answers recurring screening questions (current pay, expected range, motivation). Saved on this device.'}
                  </p>
                  <label htmlFor="account-current-salary" className="sr-only">
                    {locale === 'pt-BR' ? 'Remuneração atual (R$/mês)' : 'Current salary (BRL/month)'}
                  </label>
                  <input
                    id="account-current-salary"
                    type="text"
                    value={settings.currentSalaryBrlMonthly || ''}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, currentSalaryBrlMonthly: e.target.value })
                    }
                    placeholder={locale === 'pt-BR' ? 'Remuneração atual (ex.: 8500)' : 'Current salary (e.g. 8500)'}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono"
                  />
                  <label htmlFor="account-expected-range" className="sr-only">
                    {locale === 'pt-BR' ? 'Faixa de pretensão (R$/mês)' : 'Expected range (BRL/month)'}
                  </label>
                  <input
                    id="account-expected-range"
                    type="text"
                    value={settings.expectedSalaryRangeBrl || ''}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, expectedSalaryRangeBrl: e.target.value })
                    }
                    placeholder={locale === 'pt-BR' ? 'Faixa de pretensão (ex.: 9000-11000)' : 'Expected range (e.g. 9000-11000)'}
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono"
                  />
                  <label htmlFor="account-motivations" className="sr-only">
                    {locale === 'pt-BR' ? 'Motivações' : 'Motivations'}
                  </label>
                  <input
                    id="account-motivations"
                    type="text"
                    value={settings.applicationMotivations || ''}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, applicationMotivations: e.target.value })
                    }
                    placeholder={
                      locale === 'pt-BR'
                        ? 'Motivações (ex.: Crescimento profissional, cultura, inovação)'
                        : 'Motivations (e.g. growth, culture, innovation)'
                    }
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px]"
                  />
                </div>

                {/* LGPD Toggle */}
                <label className="flex items-start justify-between gap-2 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <span className="flex items-start gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{copy.account.lgpdToggle}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.lgpdAutoRedact}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, lgpdAutoRedact: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-emerald-500 mt-0.5"
                  />
                </label>

                {/* Mobile PWA Install Info */}
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-500" />
                      {copy.account.installMobileTitle}
                    </span>
                    <PWAInstallButton />
                  </div>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug">
                    {copy.account.installMobileDesc}
                  </p>
                </div>

                {/* Optional Custom Gemini API Key */}
                <div className="space-y-1">
                  <label htmlFor="byok-gemini-key" className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 block">
                    {locale === 'pt-BR' ? 'Chave API Gemini Própria (Opcional)' : 'Custom Gemini API Key (Optional)'}
                  </label>
                  <input
                    id="byok-gemini-key"
                    type="password"
                    value={byokKey}
                    onChange={(e) => {
                      setByokKey(e.target.value);
                      setStoredByokGeminiKey(e.target.value);
                    }}
                    placeholder={
                      locale === 'pt-BR'
                        ? 'AIza... (vazio usa a chave padrão do servidor)'
                        : 'AIza... (leave blank to use server key)'
                    }
                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono"
                  />
                </div>

                {/* Dev Mode Toggle + Legal + Isolated Danger Zone */}
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                  <label className="flex items-start justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                    <span className="flex items-start gap-1.5">
                      <Code2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <strong className="font-medium text-zinc-800 dark:text-zinc-200 block">
                          {copy.account.devModeToggle}
                        </strong>
                        <span className="text-[10px]">{copy.account.devModeDesc}</span>
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={featureFlags.devMode}
                      onChange={(e) => onToggleDevMode(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-500 mt-0.5"
                    />
                  </label>

                  {featureFlags.showSampleCvButton && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onLoadSampleCv();
                      }}
                      className="w-full h-8 px-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{locale === 'pt-BR' ? 'Carregar CV de Exemplo (Dev)' : 'Load Sample CV (Dev)'}</span>
                    </button>
                  )}

                  <div className="flex items-center gap-3 text-[10px] text-zinc-500">
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-emerald-500 underline">
                      {locale === 'pt-BR' ? 'Privacidade & LGPD' : 'Privacy'}
                    </a>
                    <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-emerald-500 underline">
                      {locale === 'pt-BR' ? 'Termos de Uso' : 'Terms'}
                    </a>
                  </div>

                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/8 p-2.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                      {locale === 'pt-BR' ? 'Zona de perigo' : 'Danger zone'}
                    </span>
                    {!confirmReset ? (
                      <button
                        type="button"
                        onClick={() => setConfirmReset(true)}
                        className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        {copy.account.clearData}
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="px-2 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 text-[10px]"
                        >
                          {locale === 'pt-BR' ? 'Cancelar' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmReset(false);
                            setMenuOpen(false);
                            onClearAllData();
                          }}
                          className="px-2.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold"
                        >
                          {copy.account.confirmClear}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
