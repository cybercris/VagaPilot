import type { WorkspaceTab } from '../components/TopNav';

const DEV_MODE_STORAGE_KEY = 'vagapilot_dev_mode';

/**
 * Checks whether developer/internal tabs (Copilot simulator, Mock Interview,
 * QA & Drive, full Settings) should be exposed via ?dev=1 or localStorage flag.
 * By default for v1.0 end-users, only the 4 high-value workspaces are shown.
 */
export function isDevModeEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const paramVal = params.get('dev');
    if (paramVal === '1' || paramVal === 'true') {
      window.localStorage.setItem(DEV_MODE_STORAGE_KEY, '1');
      return true;
    }
    if (paramVal === '0' || paramVal === 'false') {
      window.localStorage.removeItem(DEV_MODE_STORAGE_KEY);
      return false;
    }
    return window.localStorage.getItem(DEV_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDevModeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(DEV_MODE_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(DEV_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

export interface FeatureFlags {
  devMode: boolean;
  showCopilotSimulator: boolean;
  showMockInterview: boolean;
  showQaDrive: boolean;
  showSettingsTab: boolean;
  showSampleCvButton: boolean;
  showDesktopPwaInstall: boolean;
}

export function getFeatureFlags(devMode: boolean): FeatureFlags {
  return {
    devMode,
    showCopilotSimulator: devMode,
    showMockInterview: devMode,
    showQaDrive: devMode,
    showSettingsTab: devMode,
    showSampleCvButton: devMode,
    showDesktopPwaInstall: false,
  };
}

export const V1_CORE_TABS: WorkspaceTab[] = [
  'daily-radar',
  'explore',
  'email-apply',
  'resume',
  'tracker',
];

export const DEV_EXTRA_TABS: WorkspaceTab[] = [
  'copilot',
  'interview',
  'qa',
  'settings',
];

export function getVisibleWorkspaceTabs(devMode: boolean): WorkspaceTab[] {
  return devMode ? [...V1_CORE_TABS, ...DEV_EXTRA_TABS] : V1_CORE_TABS;
}
