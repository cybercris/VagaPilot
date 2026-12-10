/**
 * Pure (Firebase-SDK-free) mapping between TrackedJob and its Firestore document.
 * Kept separate from firebase.ts so the save -> read round trip is unit-testable
 * and every field stays in sync with the `isValidTrackedJob` allowlist in firestore.rules.
 */
import type { TrackedJob } from './types';

export function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}_${Date.now()}`;
}

export function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function normalizeOptionalUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\/.+/i.test(trimmed)) {
    return trimmed.slice(0, 2048);
  }
  return undefined;
}

const VALID_ATS = ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'];
const VALID_STAGES = ['Bookmarked', 'Applied', 'Interview', 'Offer', 'Closed'];
const VALID_CLOSED = ['Rejected', 'No response', 'Withdrawn'];

/**
 * @param serverTimestampValue sentinel written to `serverUpdatedAt` (Firestore `serverTimestamp()` in the app).
 */
export function buildTrackedJobDocPayload(uid: string, job: TrackedJob, serverTimestampValue: unknown) {
  const safeId = sanitizeDocId(job.id, 'job');

  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    title: clampStr(job.title, 240, 'Untitled Role') || 'Untitled Role',
    company: clampStr(job.company, 200, 'Company') || 'Company',
    location: clampStr(job.location, 200),
    salary: clampStr(job.salary, 160),
    atsType: VALID_ATS.includes(job.atsType) ? job.atsType : 'Other',
    language: job.language === 'pt-BR' ? 'pt-BR' : 'en',
    description: clampStr(job.description, 35000),
    stage: VALID_STAGES.includes(job.stage) ? job.stage : 'Bookmarked',
    createdAt: clampStr(job.createdAt || new Date().toISOString(), 64),
    notes: clampStr(job.notes, 12000),
    serverUpdatedAt: serverTimestampValue,
  };

  const normUrl = normalizeOptionalUrl(job.url);
  if (normUrl) payload.url = normUrl;
  if (job.closedSubStatus && VALID_CLOSED.includes(job.closedSubStatus)) {
    payload.closedSubStatus = job.closedSubStatus;
  }
  if (typeof job.matchScore === 'number' && Number.isFinite(job.matchScore)) {
    payload.matchScore = Math.max(0, Math.min(100, Math.round(job.matchScore)));
  }
  if (job.matchEvidence && typeof job.matchEvidence === 'object') {
    payload.matchEvidence = job.matchEvidence;
  }
  if (job.resumeIdUsed) payload.resumeIdUsed = clampStr(job.resumeIdUsed, 128);
  if (job.resumeLabelUsed) payload.resumeLabelUsed = clampStr(job.resumeLabelUsed, 160);
  if (job.appliedAt) payload.appliedAt = clampStr(job.appliedAt, 64);
  if (job.applyByDate) payload.applyByDate = clampStr(job.applyByDate, 64);
  if (job.followUpDate) payload.followUpDate = clampStr(job.followUpDate, 64);
  if (job.simulatorKey === 'ashby' || job.simulatorKey === 'gupy') {
    payload.simulatorKey = job.simulatorKey;
  }
  if (job.recruiterName) payload.recruiterName = clampStr(job.recruiterName, 160);
  if (job.recruiterAgency) payload.recruiterAgency = clampStr(job.recruiterAgency, 200);
  if (job.viaHunter === true) payload.viaHunter = true;

  return { safeId, payload };
}

export function trackedJobFromDoc(raw: Record<string, unknown>, docId: string): TrackedJob {
  const job = {
    id: (raw.id as string) || docId,
    title: raw.title,
    company: raw.company,
    location: raw.location || '',
    salary: raw.salary || '',
    atsType: raw.atsType || 'Other',
    language: raw.language || 'en',
    url: raw.url,
    description: raw.description || '',
    stage: raw.stage || 'Bookmarked',
    closedSubStatus: raw.closedSubStatus,
    matchScore: raw.matchScore,
    matchEvidence: raw.matchEvidence,
    resumeIdUsed: raw.resumeIdUsed,
    resumeLabelUsed: raw.resumeLabelUsed,
    createdAt: raw.createdAt || new Date().toISOString(),
    appliedAt: raw.appliedAt,
    applyByDate: raw.applyByDate,
    followUpDate: raw.followUpDate,
    notes: raw.notes || '',
    simulatorKey: raw.simulatorKey,
    recruiterName: raw.recruiterName,
    recruiterAgency: raw.recruiterAgency,
    viaHunter: raw.viaHunter === true ? true : undefined,
  } as TrackedJob;
  return job;
}
