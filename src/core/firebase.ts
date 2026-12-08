import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  InterviewReport,
  ResumeProfile,
  TrackedJob,
  UserSettings,
} from './types';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
  // v4.4.0 Interview Radar: read-only inbox scan + calendar event creation after explicit approval
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
] as const;

const configuredFirestoreDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-vagapilot-021d2bfc-890b-44e8-b819-f17c88d1cc6d';

export const db = getFirestore(app, configuredFirestoreDbId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory cache for Google Workspace OAuth access token (never persisted to storage)
let cachedGmailAccessToken: string | null = null;
const gmailTokenListeners = new Set<(token: string | null) => void>();

function setCachedGmailToken(token: string | null): void {
  cachedGmailAccessToken = token;
  for (const listener of gmailTokenListeners) {
    listener(token);
  }
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function subscribeGmailAccessToken(
  listener: (token: string | null) => void
): () => void {
  gmailTokenListeners.add(listener);
  listener(cachedGmailAccessToken);
  return () => {
    gmailTokenListeners.delete(listener);
  };
}

export function clearGmailAccessToken(): void {
  setCachedGmailToken(null);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration — Firestore client is offline.');
    }
    // Expected permission-denied on default-deny /test/connection proves server reachability.
  }
}

void testConnection();

export function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function normalizeOptionalUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\/.+/i.test(trimmed)) {
    return trimmed.slice(0, 2048);
  }
  return undefined;
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    setCachedGmailToken(credential.accessToken);
  }
  return result.user;
}

export async function connectGmailAccess(): Promise<{ user: User; accessToken: string }> {
  const gmailProvider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    gmailProvider.addScope(scope);
  }
  gmailProvider.setCustomParameters({ prompt: 'consent select_account' });
  const result = await signInWithPopup(auth, gmailProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Gmail permission token. Please try signing in again.');
  }
  setCachedGmailToken(credential.accessToken);
  return { user: result.user, accessToken: credential.accessToken };
}

export async function signOutUser(): Promise<void> {
  setCachedGmailToken(null);
  await signOut(auth);
}

export function subscribeToAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, (nextUser) => {
    if (!nextUser) {
      setCachedGmailToken(null);
    }
    callback(nextUser);
  });
}

function buildResumeDocPayload(uid: string, resume: ResumeProfile) {
  const safeId = sanitizeDocId(resume.id, 'cv');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    label: clampStr(resume.label, 160, 'Untitled Resume') || 'Untitled Resume',
    language: clampStr(resume.language, 40, 'en') || 'en',
    template:
      resume.template === 'simple' || resume.template === 'technical'
        ? resume.template
        : 'modern',
    updatedAt: clampStr(resume.updatedAt || new Date().toISOString(), 64),
    basics: {
      fullName: clampStr(resume.basics?.fullName, 160),
      headline: clampStr(resume.basics?.headline, 240),
      email: clampStr(resume.basics?.email, 240),
      phone: clampStr(resume.basics?.phone, 80),
      location: clampStr(resume.basics?.location, 160),
      linkedin: clampStr(resume.basics?.linkedin, 500),
      github: clampStr(resume.basics?.github, 500),
      portfolio: clampStr(resume.basics?.portfolio, 500),
    },
    summary: clampStr(resume.summary, 6000),
    experiences: (resume.experiences || []).slice(0, 40),
    skills: (resume.skills || []).slice(0, 120),
    education: (resume.education || []).slice(0, 20),
    languages: (resume.languages || []).slice(0, 20),
    serverUpdatedAt: serverTimestamp(),
  };
  if (resume.sourcePdfName) {
    payload.sourcePdfName = clampStr(resume.sourcePdfName, 240);
  }
  return { safeId, payload };
}

function buildTrackedJobDocPayload(uid: string, job: TrackedJob) {
  const safeId = sanitizeDocId(job.id, 'job');
  const validAts = ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'];
  const validStages = ['Bookmarked', 'Applied', 'Interview', 'Offer', 'Closed'];
  const validClosed = ['Rejected', 'No response', 'Withdrawn'];

  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    title: clampStr(job.title, 240, 'Untitled Role') || 'Untitled Role',
    company: clampStr(job.company, 200, 'Company') || 'Company',
    location: clampStr(job.location, 200),
    salary: clampStr(job.salary, 160),
    atsType: validAts.includes(job.atsType) ? job.atsType : 'Other',
    language: job.language === 'pt-BR' ? 'pt-BR' : 'en',
    description: clampStr(job.description, 35000),
    stage: validStages.includes(job.stage) ? job.stage : 'Bookmarked',
    createdAt: clampStr(job.createdAt || new Date().toISOString(), 64),
    notes: clampStr(job.notes, 12000),
    serverUpdatedAt: serverTimestamp(),
  };

  const normUrl = normalizeOptionalUrl(job.url);
  if (normUrl) payload.url = normUrl;
  if (job.closedSubStatus && validClosed.includes(job.closedSubStatus)) {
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

  return { safeId, payload };
}

function buildInterviewReportDocPayload(uid: string, report: InterviewReport) {
  const safeId = sanitizeDocId(report.id, 'int');
  const validTypes = [
    'Recruiter Screen',
    'Technical / System Design',
    'Behavioral — STAR Method',
    'Hiring Manager',
  ];
  const payload = {
    id: safeId,
    ownerUid: uid,
    createdAt: clampStr(report.createdAt || new Date().toISOString(), 64),
    jobTitle: clampStr(report.jobTitle, 240, 'Role') || 'Role',
    company: clampStr(report.company, 200, 'Company') || 'Company',
    resumeLabel: clampStr(report.resumeLabel, 160, 'Resume') || 'Resume',
    interviewType: validTypes.includes(report.interviewType)
      ? report.interviewType
      : 'Recruiter Screen',
    language: report.language === 'pt-BR' ? 'pt-BR' : 'en',
    overallScore: Math.max(0, Math.min(100, Math.round(report.overallScore || 0))),
    executiveSummary: clampStr(report.executiveSummary, 4000),
    questionReviews: (report.questionReviews || []).slice(0, 10),
    serverUpdatedAt: serverTimestamp(),
  };
  return { safeId, payload };
}

function buildSettingsDocPayload(uid: string, settings: UserSettings, activeResumeId: string) {
  const validContracts = ['CLT', 'PJ', 'Both', 'International'];
  return {
    ownerUid: uid,
    activeResumeId: clampStr(activeResumeId, 128),
    contractType: validContracts.includes(settings.contractType) ? settings.contractType : 'Both',
    salaryBrlMonthly: clampStr(settings.salaryBrlMonthly, 120),
    salaryUsdYearly: clampStr(settings.salaryUsdYearly, 120),
    noticePeriod: clampStr(settings.noticePeriod, 120),
    workAuthorization: clampStr(settings.workAuthorization, 240),
    defaultLanguages: clampStr(settings.defaultLanguages, 240),
    lgpdAutoRedact: Boolean(settings.lgpdAutoRedact),
    redactedCount: Math.max(0, Math.min(1000000, Math.round(settings.redactedCount || 0))),
    theme: settings.theme === 'light' ? 'light' : 'dark',
    copilotSide: settings.copilotSide === 'left' ? 'left' : 'right',
    serverUpdatedAt: serverTimestamp(),
  };
}

export async function upsertCloudResume(uid: string, resume: ResumeProfile): Promise<void> {
  const { safeId, payload } = buildResumeDocPayload(uid, resume);
  const path = `users/${uid}/resumes/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'resumes', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudResume(uid: string, resumeId: string): Promise<void> {
  const safeId = sanitizeDocId(resumeId, 'cv');
  const path = `users/${uid}/resumes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'resumes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertCloudTrackedJob(uid: string, job: TrackedJob): Promise<void> {
  const { safeId, payload } = buildTrackedJobDocPayload(uid, job);
  const path = `users/${uid}/trackedJobs/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'trackedJobs', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudTrackedJobs(uid: string, jobIds: string[]): Promise<void> {
  const batch = writeBatch(db);
  for (const id of jobIds) {
    const safeId = sanitizeDocId(id, 'job');
    batch.delete(doc(db, 'users', uid, 'trackedJobs', safeId));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/trackedJobs`);
  }
}

export async function upsertCloudInterviewReport(
  uid: string,
  report: InterviewReport
): Promise<void> {
  const { safeId, payload } = buildInterviewReportDocPayload(uid, report);
  const path = `users/${uid}/interviewReports/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'interviewReports', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveCloudSettings(
  uid: string,
  settings: UserSettings,
  activeResumeId: string
): Promise<void> {
  const path = `users/${uid}/profile/settings`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'profile', 'settings'),
      buildSettingsDocPayload(uid, settings, activeResumeId)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncLocalBundleToCloud(
  uid: string,
  data: {
    resumes: ResumeProfile[];
    activeResumeId: string;
    trackedJobs: TrackedJob[];
    interviewHistory: InterviewReport[];
    settings: UserSettings;
  }
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', uid, 'profile', 'settings'),
    buildSettingsDocPayload(uid, data.settings, data.activeResumeId)
  );
  for (const r of data.resumes.slice(0, 30)) {
    const { safeId, payload } = buildResumeDocPayload(uid, r);
    batch.set(doc(db, 'users', uid, 'resumes', safeId), payload);
  }
  for (const j of data.trackedJobs.slice(0, 100)) {
    const { safeId, payload } = buildTrackedJobDocPayload(uid, j);
    batch.set(doc(db, 'users', uid, 'trackedJobs', safeId), payload);
  }
  for (const rep of data.interviewHistory.slice(0, 50)) {
    const { safeId, payload } = buildInterviewReportDocPayload(uid, rep);
    batch.set(doc(db, 'users', uid, 'interviewReports', safeId), payload);
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export function subscribeUserResumes(
  uid: string,
  onData: (resumes: ResumeProfile[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/resumes`;
  return onSnapshot(
    collection(db, 'users', uid, 'resumes'),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: raw.id || d.id,
            label: raw.label || 'Untitled Resume',
            language: raw.language || 'en',
            template: raw.template || 'modern',
            updatedAt: raw.updatedAt || new Date().toISOString(),
            sourcePdfName: raw.sourcePdfName,
            basics: raw.basics,
            summary: raw.summary || '',
            experiences: raw.experiences || [],
            skills: raw.skills || [],
            education: raw.education || [],
            languages: raw.languages || [],
          } as ResumeProfile;
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeUserTrackedJobs(
  uid: string,
  onData: (jobs: TrackedJob[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/trackedJobs`;
  return onSnapshot(
    collection(db, 'users', uid, 'trackedJobs'),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: raw.id || d.id,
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
          } as TrackedJob;
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeUserInterviewReports(
  uid: string,
  onData: (reports: InterviewReport[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/interviewReports`;
  return onSnapshot(
    collection(db, 'users', uid, 'interviewReports'),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: raw.id || d.id,
            createdAt: raw.createdAt || new Date().toISOString(),
            jobTitle: raw.jobTitle,
            company: raw.company,
            resumeLabel: raw.resumeLabel,
            interviewType: raw.interviewType,
            language: raw.language || 'en',
            overallScore: raw.overallScore || 0,
            executiveSummary: raw.executiveSummary || '',
            questionReviews: raw.questionReviews || [],
          } as InterviewReport;
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeUserSettings(
  uid: string,
  onData: (settings: UserSettings, activeResumeId: string) => void,
  onMissing: () => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/profile/settings`;
  return onSnapshot(
    doc(db, 'users', uid, 'profile', 'settings'),
    (snap) => {
      if (!snap.exists()) {
        onMissing();
        return;
      }
      const raw = snap.data();
      onData(
        {
          contractType: raw.contractType || 'Both',
          salaryBrlMonthly: raw.salaryBrlMonthly || '',
          salaryUsdYearly: raw.salaryUsdYearly || '',
          noticePeriod: raw.noticePeriod || '',
          workAuthorization: raw.workAuthorization || '',
          defaultLanguages: raw.defaultLanguages || '',
          lgpdAutoRedact: raw.lgpdAutoRedact ?? true,
          redactedCount: raw.redactedCount ?? 0,
          theme: raw.theme === 'light' ? 'light' : 'dark',
          copilotSide: raw.copilotSide === 'left' ? 'left' : 'right',
        },
        raw.activeResumeId || ''
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}
