import React from 'react';
import {
  Briefcase,
  ClipboardCheck,
  Cloud,
  Compass,
  FileText,
  FolderKanban,
  Globe,
  LogIn,
  LogOut,
  Mail,
  Mic,
  Moon,
  PanelRight,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ResumeProfile } from '../core/types';
import { PWAInstallButton } from './PWAInstallButton';

export type WorkspaceTab =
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
  onSelectTab: (tab: WorkspaceTab) => void;
  resumes: ResumeProfile[];
  activeResumeId: string;
  onSelectResume: (id: string) => void;
  onLoadSampleCv: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  trackedCount: number;
  user: User | null;
  authBusy: boolean;
  onSignInGoogle: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'copilot', label: 'Copilot', icon: Compass },
  { id: 'explore', label: 'Explore Jobs', icon: Globe },
  { id: 'email-apply', label: 'Email Apply', icon: Mail },
  { id: 'resume', label: 'Resume Studio', icon: FileText },
  { id: 'tracker', label: 'Job Tracker', icon: FolderKanban },
  { id: 'interview', label: 'Mock Interview', icon: Mic },
  { id: 'qa', label: 'QA & Drive', icon: ClipboardCheck },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function TopNav({
  activeTab,
  onSelectTab,
  resumes,
  activeResumeId,
  onSelectResume,
  onLoadSampleCv,
  theme,
  onToggleTheme,
  drawerOpen,
  onToggleDrawer,
  trackedCount,
  user,
  authBusy,
  onSignInGoogle,
  onSignOut,
}: TopNavProps) {
  return (
    <header className="no-print sticky top-0 z-30 h-14 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm">
      <div className="h-full px-4 flex items-center justify-between gap-3 overflow-x-auto">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('copilot')}
          className="flex items-center gap-2 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md px-1 py-0.5"
        >
          <span className="w-7 h-7 rounded-md bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0">
            <Briefcase className="w-4 h-4 stroke-[2.25]" />
          </span>
          <span className="font-display text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            VagaPilot
          </span>
        </button>

        {/* Zone 2: Main Workspace Navigation (hidden on small mobile; bottom bar handles mobile nav) */}
        <nav aria-label="Main workspaces" className="hidden md:flex items-center gap-1 shrink-0">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-emerald-500/12 text-emerald-700 border border-emerald-500/30 dark:border-zinc-700 dark:bg-zinc-800 dark:text-emerald-400'
                    : 'border border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
                {item.id === 'tracker' && trackedCount > 0 && (
                  <span className="ml-0.5 font-mono text-[11px] tabular-nums opacity-75">
                    ({trackedCount})
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Active Resume Switcher + Quick-Start + Google Auth + Utilities */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <label htmlFor="active-resume-select" className="sr-only">
              Active Resume
            </label>
            <select
              id="active-resume-select"
              value={activeResumeId}
              onChange={(e) => onSelectResume(e.target.value)}
              className="h-8 max-w-[110px] sm:max-w-[175px] truncate rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {resumes.map((cv) => (
                <option key={cv.id} value={cv.id}>
                  {cv.label}
                </option>
              ))}
            </select>
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onLoadSampleCv}
            title="Load Sample Senior Full-Stack CV"
            aria-label="Load Sample Senior Full-Stack CV"
            className="hidden sm:flex h-8 px-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-medium items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Sample CV</span>
          </button>

          {/* Google Account Cloud Sync */}
          {user ? (
            <div className="flex items-center gap-1.5 h-8 pl-2 pr-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google Account'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full shrink-0"
                />
              ) : (
                <Cloud className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              )}
              <span
                className="text-xs font-medium text-zinc-800 dark:text-zinc-200 max-w-[100px] truncate"
                title={`Synced with Google (${user.email || ''})`}
              >
                {user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Account'}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                disabled={authBusy}
                title="Sign out of Google Cloud Sync"
                aria-label="Sign out"
                className="p-1 rounded text-zinc-500 hover:text-rose-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignInGoogle}
              disabled={authBusy}
              title="Sign in with Google to sync CVs and tracked jobs across devices"
              className="h-8 px-2 sm:px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-zinc-800 dark:text-zinc-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="hidden sm:inline">{authBusy ? 'Signing in...' : 'Google Sign-In'}</span>
              <span className="sm:hidden">{authBusy ? '...' : 'Sign In'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-8 w-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleDrawer}
            aria-label={drawerOpen ? 'Collapse Copilot drawer' : 'Open Copilot drawer'}
            title={drawerOpen ? 'Collapse Copilot drawer' : 'Open Copilot drawer'}
            className={`h-8 px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              drawerOpen
                ? 'border-emerald-500/50 bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5 shrink-0" />
            <span>Copilot</span>
          </button>
        </div>
      </div>
    </header>
  );
}
