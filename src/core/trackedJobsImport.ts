/**
 * Merge-import of tracked jobs (e.g., applications an external agent already submitted).
 * Unlike the full backup restore, this never wipes existing jobs: it upserts by id,
 * then by canonical URL, then by company + title. Browser-safe: no node:* imports.
 */
import type { AtsPlatform, ClosedSubStatus, JobLanguage, JobStage, TrackedJob } from './types';

const STAGES: JobStage[] = ['Bookmarked', 'Applied', 'Interview', 'Offer', 'Closed'];
const ATS: AtsPlatform[] = ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'];
const CLOSED: ClosedSubStatus[] = ['Rejected', 'No response', 'Withdrawn'];
const MAX_JOBS = 200;

const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isoOrUndefined = (v: unknown): string | undefined => {
  const s = str(v, 40);
  return s && !Number.isNaN(Date.parse(s)) ? s : undefined;
};
const httpUrl = (v: unknown): string | undefined => {
  const s = str(v, 1000);
  return /^https?:\/\//i.test(s) ? s : undefined;
};

export function canonicalTrackedUrl(url: string | undefined): string {
  if (!url) return '';
  return url
    .split('#')[0]
    .split('?')[0]
    .replace(/\/(apply|application)\/?$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

const companyTitleKey = (j: Pick<TrackedJob, 'company' | 'title'>): string =>
  `${j.company.trim().toLowerCase()}::${j.title.trim().toLowerCase()}`;

/** Validates and normalizes one untrusted record; returns null when it lacks title/company. */
export function normalizeImportedJob(raw: unknown, nowIso: string): TrackedJob | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, 200);
  const company = str(r.company, 120);
  if (!title || !company) return null;
  const stage = STAGES.includes(r.stage as JobStage) ? (r.stage as JobStage) : 'Bookmarked';
  const job: TrackedJob = {
    id: str(r.id, 120) || `import-${company}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 120),
    title,
    company,
    location: str(r.location, 120),
    salary: str(r.salary, 120),
    atsType: ATS.includes(r.atsType as AtsPlatform) ? (r.atsType as AtsPlatform) : 'Other',
    language: (r.language === 'pt-BR' ? 'pt-BR' : 'en') as JobLanguage,
    url: httpUrl(r.url),
    description: str(r.description, 4000),
    stage,
    createdAt: isoOrUndefined(r.createdAt) || nowIso,
    appliedAt: isoOrUndefined(r.appliedAt),
    followUpDate: isoOrUndefined(r.followUpDate),
    notes: str(r.notes, 20000),
  };
  if (stage === 'Closed' && CLOSED.includes(r.closedSubStatus as ClosedSubStatus)) {
    job.closedSubStatus = r.closedSubStatus as ClosedSubStatus;
  }
  const recruiterName = str(r.recruiterName, 120);
  if (recruiterName) job.recruiterName = recruiterName;
  return job;
}

/** Accepts `[...]` or `{ trackedJobs: [...] }`. Throws on invalid JSON / shape. */
export function parseTrackedJobsImport(rawJson: string, nowIso = new Date().toISOString()): TrackedJob[] {
  const parsed: unknown = JSON.parse(rawJson);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { trackedJobs?: unknown }).trackedJobs)
      ? (parsed as { trackedJobs: unknown[] }).trackedJobs
      : null;
  if (!list) throw new Error('Invalid import file: expected an array of jobs or { trackedJobs: [...] }.');
  return list
    .slice(0, MAX_JOBS)
    .map((r) => normalizeImportedJob(r, nowIso))
    .filter((j): j is TrackedJob => j !== null);
}

export interface TrackedJobsMergeResult {
  jobs: TrackedJob[];
  /** Jobs that were added or changed (to sync to the cloud). */
  changed: TrackedJob[];
  added: number;
  updated: number;
}

export function mergeTrackedJobs(existing: TrackedJob[], incoming: TrackedJob[]): TrackedJobsMergeResult {
  const jobs = [...existing];
  const changed: TrackedJob[] = [];
  let added = 0;
  let updated = 0;
  for (const inc of incoming) {
    const url = canonicalTrackedUrl(inc.url);
    const idx = jobs.findIndex(
      (j) =>
        j.id === inc.id ||
        (url !== '' && canonicalTrackedUrl(j.url) === url) ||
        companyTitleKey(j) === companyTitleKey(inc)
    );
    if (idx === -1) {
      jobs.unshift(inc);
      changed.push(inc);
      added += 1;
      continue;
    }
    const prev = jobs[idx];
    const next: TrackedJob = {
      ...prev,
      ...Object.fromEntries(Object.entries(inc).filter(([, v]) => v !== undefined && v !== '')),
      id: prev.id,
      createdAt: prev.createdAt,
    } as TrackedJob;
    jobs[idx] = next;
    changed.push(next);
    updated += 1;
  }
  return { jobs, changed, added, updated };
}
