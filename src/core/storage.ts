import type {
  AppExportBundle,
  InterviewReport,
  ResumeProfile,
  TrackedJob,
  UserSettings,
} from './types';

/**
 * Storage adapter abstraction designed to be swapped directly with
 * chrome.storage.local in a WXT Manifest V3 Chrome Extension.
 */
export interface StorageAdapter {
  getItem<T>(key: string, fallback: T): T;
  setItem<T>(key: string, value: T): void;
  removeItem(key: string): void;
  clearPrefix(prefix: string): void;
}

const STORAGE_PREFIX = 'vagapilot_v1_';

export const STORAGE_KEYS = {
  RESUMES: `${STORAGE_PREFIX}resumes`,
  ACTIVE_RESUME_ID: `${STORAGE_PREFIX}active_resume_id`,
  TRACKED_JOBS: `${STORAGE_PREFIX}tracked_jobs`,
  INTERVIEW_HISTORY: `${STORAGE_PREFIX}interview_history`,
  SETTINGS: `${STORAGE_PREFIX}settings`,
} as const;

class LocalStorageAdapter implements StorageAdapter {
  getItem<T>(key: string, fallback: T): T {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  setItem<T>(key: string, value: T): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota exceeded in constrained environments
    }
  }

  removeItem(key: string): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(key);
  }

  clearPrefix(prefix: string): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
  }
}

export const storage: StorageAdapter = new LocalStorageAdapter();

export const DEFAULT_SETTINGS: UserSettings = {
  contractType: 'Both',
  salaryBrlMonthly: 'R$ 18.000/mês (CLT) ou R$ 22.000/mês (PJ)',
  salaryUsdYearly: '$145,000 USD/year',
  noticePeriod: '30 days (negotiable to 15 days)',
  workAuthorization: 'Authorized to work in Brazil; Remote contractor (PJ / EOR) for US & EU companies',
  defaultLanguages: 'Portuguese (Native), English (Fluent / C1)',
  lgpdAutoRedact: true,
  redactedCount: 0,
  theme: 'dark',
  copilotSide: 'right',
};

export function loadResumes(fallback: ResumeProfile[]): ResumeProfile[] {
  return storage.getItem<ResumeProfile[]>(STORAGE_KEYS.RESUMES, fallback);
}

export function saveResumes(resumes: ResumeProfile[]): void {
  storage.setItem(STORAGE_KEYS.RESUMES, resumes);
}

export function loadActiveResumeId(fallback: string): string {
  return storage.getItem<string>(STORAGE_KEYS.ACTIVE_RESUME_ID, fallback);
}

export function saveActiveResumeId(id: string): void {
  storage.setItem(STORAGE_KEYS.ACTIVE_RESUME_ID, id);
}

export function loadTrackedJobs(fallback: TrackedJob[]): TrackedJob[] {
  return storage.getItem<TrackedJob[]>(STORAGE_KEYS.TRACKED_JOBS, fallback);
}

export function saveTrackedJobs(jobs: TrackedJob[]): void {
  storage.setItem(STORAGE_KEYS.TRACKED_JOBS, jobs);
}

export function loadInterviewHistory(): InterviewReport[] {
  return storage.getItem<InterviewReport[]>(STORAGE_KEYS.INTERVIEW_HISTORY, []);
}

export function saveInterviewHistory(history: InterviewReport[]): void {
  storage.setItem(STORAGE_KEYS.INTERVIEW_HISTORY, history);
}

export function loadSettings(): UserSettings {
  const saved = storage.getItem<Partial<UserSettings>>(STORAGE_KEYS.SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export function saveSettings(settings: UserSettings): void {
  storage.setItem(STORAGE_KEYS.SETTINGS, settings);
}

export function clearAllVagaPilotData(): void {
  storage.clearPrefix(STORAGE_PREFIX);
}

export function createExportBundle(data: {
  resumes: ResumeProfile[];
  activeResumeId: string;
  trackedJobs: TrackedJob[];
  interviewHistory: InterviewReport[];
  settings: UserSettings;
}): AppExportBundle {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...data,
  };
}

export function parseImportBundle(rawJson: string): AppExportBundle {
  const parsed = JSON.parse(rawJson) as Partial<AppExportBundle>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.resumes)) {
    throw new Error('Invalid VagaPilot backup file: missing resumes array.');
  }
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    resumes: parsed.resumes,
    activeResumeId: parsed.activeResumeId ?? parsed.resumes[0]?.id ?? '',
    trackedJobs: Array.isArray(parsed.trackedJobs) ? parsed.trackedJobs : [],
    interviewHistory: Array.isArray(parsed.interviewHistory) ? parsed.interviewHistory : [],
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
  };
}
