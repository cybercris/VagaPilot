import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AutofillMapping,
  ExploredJobLead,
  InterviewReport,
  JobPosting,
  JobStage,
  MatchEvidence,
  ResumeProfile,
  TrackedJob,
  UserSettings,
} from './core/types';
import {
  clearAllVagaPilotData,
  createExportBundle,
  DEFAULT_SETTINGS,
  loadActiveResumeId,
  loadInterviewHistory,
  loadResumes,
  loadSettings,
  loadTrackedJobs,
  parseImportBundle,
  saveActiveResumeId,
  saveInterviewHistory,
  saveResumes,
  saveSettings,
  saveTrackedJobs,
} from './core/storage';
import {
  createSampleSeniorFullStackResume,
  createStarterTrackedJobs,
  SIMULATOR_JOBS,
} from './core/sampleData';
import { fetchJobFromUrl, type GeminiClientOptions } from './core/geminiService';
import { validatePublicJobUrl } from './core/urlUtils';
import {
  deleteCloudResume,
  deleteCloudTrackedJobs,
  saveCloudSettings,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  subscribeUserInterviewReports,
  subscribeUserResumes,
  subscribeUserSettings,
  subscribeUserTrackedJobs,
  syncLocalBundleToCloud,
  upsertCloudInterviewReport,
  upsertCloudResume,
  upsertCloudTrackedJob,
} from './core/firebase';
import { TopNav, type WorkspaceTab } from './components/TopNav';
import { CopilotWorkspace, type CopilotWorkspaceMode } from './components/CopilotWorkspace';
import { CopilotDrawer } from './components/CopilotDrawer';
import { ExploreJobs } from './components/ExploreJobs';
import { ResumeStudio, type ResumeStudioTab } from './components/ResumeStudio';
import { ResumePreview } from './components/ResumePreview';
import { JobTracker } from './components/JobTracker';
import { MockInterview } from './components/MockInterview';
import { SettingsLgpd } from './components/SettingsLgpd';

type PrintPayload =
  | { kind: 'resume'; resume: ResumeProfile }
  | { kind: 'cover'; letter: string; jobTitle: string; company: string; candidateName: string }
  | null;

const INITIAL_PASTED_JOB: JobPosting = {
  id: 'live-job-initial',
  title: 'Senior Full-Stack Engineer',
  company: 'Paste a Real Job Posting',
  location: 'Remote',
  salary: 'Not specified',
  atsType: 'Greenhouse',
  language: 'en',
  description: '',
  customQuestions: [],
  isSimulator: false,
};

export default function App() {
  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const seededCloudForUidRef = useRef<string | null>(null);

  // Persisted core domain state (local-first with optional Firestore sync)
  const [resumes, setResumes] = useState<ResumeProfile[]>(() => {
    const fallback = [createSampleSeniorFullStackResume()];
    const loaded = loadResumes(fallback);
    return loaded.length > 0 ? loaded : fallback;
  });

  const [activeResumeId, setActiveResumeId] = useState<string>(() =>
    loadActiveResumeId('cv-sample-senior-en')
  );

  const [trackedJobs, setTrackedJobs] = useState<TrackedJob[]>(() =>
    loadTrackedJobs(createStarterTrackedJobs())
  );

  const [interviewHistory, setInterviewHistory] = useState<InterviewReport[]>(() =>
    loadInterviewHistory()
  );

  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());

  // Refs to snapshot latest local state when first seeding an empty cloud account
  const latestLocalRef = useRef({
    resumes,
    activeResumeId,
    trackedJobs,
    interviewHistory,
    settings,
  });
  latestLocalRef.current = {
    resumes,
    activeResumeId,
    trackedJobs,
    interviewHistory,
    settings,
  };

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('copilot');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [resumeSubTab, setResumeSubTab] = useState<ResumeStudioTab>('editor');
  const [tailorMissingKeywords, setTailorMissingKeywords] = useState<string[]>([]);
  const [exploreSeedQuery, setExploreSeedQuery] = useState<string | undefined>(undefined);

  // Module 1 state (ATS Simulator vs Live Paste)
  const [workspaceMode, setWorkspaceMode] = useState<CopilotWorkspaceMode>('simulator');
  const [simulatorKey, setSimulatorKey] = useState<'ashby' | 'gupy'>('ashby');
  const [simulatorSubTab, setSimulatorSubTab] = useState<'overview' | 'application'>('overview');
  const [pastedJob, setPastedJob] = useState<JobPosting>(INITIAL_PASTED_JOB);

  // Per-simulator-job form state so switching Ashby <-> Gupy preserves independent values
  const [simulatorForms, setSimulatorForms] = useState<
    Record<'ashby' | 'gupy', Record<string, string>>
  >({ ashby: {}, gupy: {} });
  const [simulatorHighlights, setSimulatorHighlights] = useState<
    Record<'ashby' | 'gupy', Record<string, boolean>>
  >({ ashby: {}, gupy: {} });
  const [simulatorSubmitted, setSimulatorSubmitted] = useState<Record<'ashby' | 'gupy', boolean>>({
    ashby: false,
    gupy: false,
  });

  // Match cache keyed by `${jobId}::${resumeId}`
  const [matchCache, setMatchCache] = useState<Record<string, MatchEvidence>>({});

  // Printable document target for clean PDF export
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);

  // Subtle top-right toast
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 3400);
  }, []);

  // Ensure activeResume always resolves
  const activeResume = useMemo(
    () => resumes.find((r) => r.id === activeResumeId) || resumes[0],
    [resumes, activeResumeId]
  );

  // Active job context shared with Copilot Drawer and Resume Studio
  const activeJob: JobPosting = useMemo(() => {
    if (workspaceMode === 'paste') return pastedJob;
    return SIMULATOR_JOBS[simulatorKey];
  }, [workspaceMode, pastedJob, simulatorKey]);

  // Persist locally on every change (offline-first guarantee)
  useEffect(() => {
    saveResumes(resumes);
  }, [resumes]);

  useEffect(() => {
    if (activeResume?.id) saveActiveResumeId(activeResume.id);
  }, [activeResume?.id]);

  useEffect(() => {
    saveTrackedJobs(trackedJobs);
  }, [trackedJobs]);

  useEffect(() => {
    saveInterviewHistory(interviewHistory);
  }, [interviewHistory]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = subscribeToAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Attach Firestore real-time listeners ONLY when auth is ready and user is signed in
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;

    const handleSyncError = (err: Error) => {
      showToast(`Cloud sync notice: ${err.message.slice(0, 120)}`);
    };

    const unsubSettings = subscribeUserSettings(
      uid,
      (cloudSettings, cloudActiveResumeId) => {
        setSettings(cloudSettings);
        if (cloudActiveResumeId) {
          setActiveResumeId(cloudActiveResumeId);
        }
      },
      () => {
        // First time this Google account connects: upload current local workspace once
        if (seededCloudForUidRef.current !== uid) {
          seededCloudForUidRef.current = uid;
          void syncLocalBundleToCloud(uid, latestLocalRef.current).catch(handleSyncError);
        }
      },
      handleSyncError
    );

    const unsubResumes = subscribeUserResumes(
      uid,
      (cloudResumes) => {
        if (cloudResumes.length > 0) {
          setResumes(cloudResumes);
        }
      },
      handleSyncError
    );

    const unsubJobs = subscribeUserTrackedJobs(
      uid,
      (cloudJobs) => {
        if (cloudJobs.length > 0) {
          setTrackedJobs(cloudJobs);
        }
      },
      handleSyncError
    );

    const unsubInterviews = subscribeUserInterviewReports(
      uid,
      (cloudReports) => {
        if (cloudReports.length > 0) {
          setInterviewHistory(cloudReports);
        }
      },
      handleSyncError
    );

    return () => {
      unsubSettings();
      unsubResumes();
      unsubJobs();
      unsubInterviews();
    };
  }, [authReady, user, showToast]);

  // Gemini client options wired to LGPD redaction counter
  const geminiOptions: GeminiClientOptions = useMemo(
    () => ({
      lgpdAutoRedact: settings.lgpdAutoRedact,
      onPiiRedacted: (count: number) => {
        setSettings((prev) => {
          const updated = { ...prev, redactedCount: prev.redactedCount + count };
          if (user) {
            void saveCloudSettings(user.uid, updated, latestLocalRef.current.activeResumeId).catch(
              () => undefined
            );
          }
          return updated;
        });
      },
    }),
    [settings.lgpdAutoRedact, user]
  );

  // Support Chrome Side Panel deep link: /?sidepanel=1&jobUrl=https://...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incomingUrl = params.get('jobUrl');
    if (!incomingUrl) return;
    const check = validatePublicJobUrl(incomingUrl);
    if (!check.ok) return;

    setActiveTab('copilot');
    setWorkspaceMode('paste');
    setDrawerOpen(true);
    showToast(`Loading job from tab URL: ${check.url}`);

    void fetchJobFromUrl(check.url, { lgpdAutoRedact: settings.lgpdAutoRedact })
      .then((fetched) => {
        setPastedJob({
          id: `url-job-${Date.now()}`,
          title: fetched.title,
          company: fetched.company,
          location: fetched.location,
          salary: fetched.salary,
          atsType: fetched.atsType,
          language: fetched.language,
          url: fetched.url,
          description: fetched.description,
          customQuestions: [],
          isSimulator: false,
        });
        showToast(`Loaded ${fetched.title} at ${fetched.company} — ready to score in Copilot.`);
      })
      .catch((err) => {
        setPastedJob((prev) => ({ ...prev, url: check.url }));
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not read that URL automatically — paste the job description in Live Paste Mode.'
        );
      });
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auth handlers
  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    try {
      const signedInUser = await signInWithGoogle();
      showToast(`Signed in as ${signedInUser.email || signedInUser.displayName || 'Google User'}. Cloud Sync active.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        showToast(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      seededCloudForUidRef.current = null;
      showToast('Signed out. Local-first browser storage remains active.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  // Cloud-aware state mutators
  const persistSettings = useCallback(
    (updater: UserSettings | ((prev: UserSettings) => UserSettings), overrideResumeId?: string) => {
      setSettings((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (user) {
          void saveCloudSettings(
            user.uid,
            next,
            overrideResumeId ?? latestLocalRef.current.activeResumeId
          ).catch(() => undefined);
        }
        return next;
      });
    },
    [user]
  );

  const handleSelectResume = useCallback(
    (id: string) => {
      setActiveResumeId(id);
      if (user) {
        void saveCloudSettings(user.uid, latestLocalRef.current.settings, id).catch(() => undefined);
      }
    },
    [user]
  );

  // Load Sample Senior Full-Stack CV handler
  const handleLoadSampleCv = () => {
    const existing = resumes.find((r) => r.id === 'cv-sample-senior-en');
    const freshSample = createSampleSeniorFullStackResume('cv-sample-senior-en');
    if (existing) {
      setResumes((prev) =>
        prev.map((r) => (r.id === 'cv-sample-senior-en' ? freshSample : r))
      );
    } else {
      setResumes((prev) => [freshSample, ...prev]);
    }
    handleSelectResume('cv-sample-senior-en');
    if (user) {
      void upsertCloudResume(user.uid, freshSample).catch(() => undefined);
    }
    showToast('Loaded Sample Senior Full-Stack CV (Lucas Andrade Ferreira).');
  };

  // Upsert active job into Job Tracker
  const upsertTrackedJob = useCallback(
    (stage: JobStage, matchScore?: number, evidence?: MatchEvidence) => {
      const nowIso = new Date().toISOString();
      let savedDoc: TrackedJob | null = null;
      setTrackedJobs((prev) => {
        const existingIdx = prev.findIndex(
          (j) =>
            (activeJob.simulatorKey && j.simulatorKey === activeJob.simulatorKey) ||
            (j.title.toLowerCase() === activeJob.title.toLowerCase() &&
              j.company.toLowerCase() === activeJob.company.toLowerCase())
        );

        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          const updated: TrackedJob = {
            ...existing,
            stage,
            matchScore: matchScore ?? existing.matchScore,
            matchEvidence: evidence ?? existing.matchEvidence,
            resumeIdUsed: activeResume.id,
            resumeLabelUsed: activeResume.label,
            appliedAt:
              stage === 'Applied' && !existing.appliedAt ? nowIso : existing.appliedAt,
          };
          savedDoc = updated;
          const copy = [...prev];
          copy[existingIdx] = updated;
          return copy;
        }

        const created: TrackedJob = {
          id: `track-${Date.now()}`,
          title: activeJob.title,
          company: activeJob.company,
          location: activeJob.location,
          salary: activeJob.salary,
          atsType: activeJob.atsType,
          language: activeJob.language,
          url: activeJob.url,
          description: activeJob.description,
          stage,
          matchScore,
          matchEvidence: evidence,
          resumeIdUsed: activeResume.id,
          resumeLabelUsed: activeResume.label,
          createdAt: nowIso,
          appliedAt: stage === 'Applied' ? nowIso : undefined,
          notes: '',
          simulatorKey: activeJob.simulatorKey,
        };
        savedDoc = created;
        return [created, ...prev];
      });

      if (user && savedDoc) {
        void upsertCloudTrackedJob(user.uid, savedDoc).catch(() => undefined);
      }
    },
    [activeJob, activeResume, user]
  );

  // Open an explored/fetched job in Copilot Live Mode
  const handleOpenExploredJobInCopilot = useCallback(
    (job: JobPosting) => {
      setPastedJob(job);
      setWorkspaceMode('paste');
      setActiveTab('copilot');
      setDrawerOpen(true);
      showToast(`Loaded ${job.title} at ${job.company}. Click "Analyze Fit" in Copilot.`);
    },
    [showToast]
  );

  // Save an explored lead directly to Job Tracker
  const handleSaveExploredLead = useCallback(
    (lead: ExploredJobLead) => {
      const nowIso = new Date().toISOString();
      const created: TrackedJob = {
        id: `track-${Date.now()}`,
        title: lead.title,
        company: lead.company,
        location: lead.location,
        salary: lead.salary,
        atsType: lead.atsType,
        language: lead.language,
        url: lead.url || undefined,
        description: `${lead.title} at ${lead.company}\n\n${lead.summary}`,
        stage: 'Bookmarked',
        resumeIdUsed: activeResume.id,
        resumeLabelUsed: activeResume.label,
        createdAt: nowIso,
        notes: lead.whyItFits ? `AI Fit Note: ${lead.whyItFits}` : '',
      };
      setTrackedJobs((prev) => [created, ...prev]);
      if (user) {
        void upsertCloudTrackedJob(user.uid, created).catch(() => undefined);
      }
      showToast(`Saved ${lead.company} (${lead.title}) to Bookmarked.`);
    },
    [activeResume, user, showToast]
  );

  // Autofill form population handler (NEVER submits automatically)
  const handleApplyAutofillToSimulator = useCallback(
    (mappings: AutofillMapping[]) => {
      setActiveTab('copilot');
      setWorkspaceMode('simulator');
      setSimulatorSubTab('application');

      setSimulatorForms((prev) => {
        const nextForBoard = { ...prev[simulatorKey] };
        for (const m of mappings) {
          nextForBoard[m.fieldId] = m.value;
        }
        return { ...prev, [simulatorKey]: nextForBoard };
      });

      setSimulatorHighlights((prev) => {
        const nextHi = { ...prev[simulatorKey] };
        for (const m of mappings) {
          nextHi[m.fieldId] = true;
        }
        return { ...prev, [simulatorKey]: nextHi };
      });

      setSimulatorSubmitted((prev) => ({ ...prev, [simulatorKey]: false }));
      showToast(
        `Populated ${mappings.length} fields on ${activeJob.atsType}. Review highlighted fields before submitting.`
      );
    },
    [simulatorKey, activeJob.atsType, showToast]
  );

  const handleSimulatorFormChange = (fieldId: string, value: string) => {
    setSimulatorForms((prev) => ({
      ...prev,
      [simulatorKey]: { ...prev[simulatorKey], [fieldId]: value },
    }));
  };

  const handleSimulatorSubmit = () => {
    setSimulatorSubmitted((prev) => ({ ...prev, [simulatorKey]: true }));
    upsertTrackedJob('Applied');
    showToast(`Submitted to ${activeJob.company} and marked Applied in Job Tracker.`);
  };

  // Print helper for ATS PDF export
  const triggerPrint = (payload: PrintPayload) => {
    setPrintPayload(payload);
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  // Backup export / import / wipe
  const handleExportJson = () => {
    const bundle = createExportBundle({
      resumes,
      activeResumeId: activeResume.id,
      trackedJobs,
      interviewHistory,
      settings,
    });
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagapilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported full local JSON backup.');
  };

  const handleImportJson = (raw: string) => {
    const bundle = parseImportBundle(raw);
    setResumes(bundle.resumes);
    const nextActiveId = bundle.activeResumeId || bundle.resumes[0]?.id || '';
    setActiveResumeId(nextActiveId);
    setTrackedJobs(bundle.trackedJobs);
    setInterviewHistory(bundle.interviewHistory);
    setSettings(bundle.settings);
    if (user) {
      void syncLocalBundleToCloud(user.uid, {
        resumes: bundle.resumes,
        activeResumeId: nextActiveId,
        trackedJobs: bundle.trackedJobs,
        interviewHistory: bundle.interviewHistory,
        settings: bundle.settings,
      }).catch(() => undefined);
    }
    showToast(
      `Restored ${bundle.resumes.length} CV(s) and ${bundle.trackedJobs.length} tracked job(s).`
    );
  };

  const handleClearAllData = () => {
    clearAllVagaPilotData();
    const freshCv = createSampleSeniorFullStackResume();
    setResumes([freshCv]);
    setActiveResumeId(freshCv.id);
    setTrackedJobs([]);
    setInterviewHistory([]);
    setSettings(DEFAULT_SETTINGS);
    setMatchCache({});
    setSimulatorForms({ ashby: {}, gupy: {} });
    setSimulatorHighlights({ ashby: {}, gupy: {} });
    setSimulatorSubmitted({ ashby: false, gupy: false });
    showToast('Cleared all local VagaPilot data.');
  };

  const copilotDrawerNode = (
    <CopilotDrawer
      open={drawerOpen}
      side={settings.copilotSide}
      onToggleSide={() =>
        persistSettings((prev) => ({
          ...prev,
          copilotSide: prev.copilotSide === 'right' ? 'left' : 'right',
        }))
      }
      onClose={() => setDrawerOpen(false)}
      resumes={resumes}
      activeResume={activeResume}
      onSelectResume={handleSelectResume}
      activeJob={activeJob}
      settings={settings}
      geminiOptions={geminiOptions}
      matchCache={matchCache}
      onSaveMatchEvidence={(key, evidence) =>
        setMatchCache((prev) => ({ ...prev, [key]: evidence }))
      }
      onSaveJobToTracker={(stage, score, evidence) => {
        upsertTrackedJob(stage, score, evidence);
        showToast(`Saved ${activeJob.company} to ${stage}.`);
      }}
      onMarkJobApplied={() => {
        upsertTrackedJob('Applied');
        showToast(`Marked ${activeJob.company} as Applied in Job Tracker.`);
      }}
      onTailorCvToJob={(missingSkills) => {
        setTailorMissingKeywords(missingSkills);
        setResumeSubTab('tailor');
        setActiveTab('resume');
      }}
      onExploreSimilarJobs={(roleQuery) => {
        setExploreSeedQuery(roleQuery);
        setActiveTab('explore');
      }}
      onApplyAutofillToSimulator={handleApplyAutofillToSimulator}
      onPrintCoverLetter={(letter, jobTitle, company) =>
        triggerPrint({
          kind: 'cover',
          letter,
          jobTitle,
          company,
          candidateName: activeResume.basics.fullName,
        })
      }
    />
  );

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        resumes={resumes}
        activeResumeId={activeResume.id}
        onSelectResume={handleSelectResume}
        onLoadSampleCv={handleLoadSampleCv}
        theme={settings.theme}
        onToggleTheme={() =>
          persistSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark',
          }))
        }
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        trackedCount={trackedJobs.length}
        user={user}
        authBusy={authBusy}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
      />

      {/* Main Layout + Dockable Persistent Extension Drawer */}
      <div className="no-print flex-1 flex min-h-[calc(100vh-3.5rem)]">
        {settings.copilotSide === 'left' && copilotDrawerNode}

        <main className="flex-1 min-w-0 flex flex-col">
          {activeTab === 'copilot' && (
            <CopilotWorkspace
              mode={workspaceMode}
              onModeChange={setWorkspaceMode}
              simulatorKey={simulatorKey}
              onSimulatorKeyChange={setSimulatorKey}
              simulatorSubTab={simulatorSubTab}
              onSimulatorSubTabChange={setSimulatorSubTab}
              activeJob={activeJob}
              pastedJob={pastedJob}
              onUpdatePastedJob={setPastedJob}
              formValues={simulatorForms[simulatorKey]}
              highlightedFields={simulatorHighlights[simulatorKey]}
              onFormFieldChange={handleSimulatorFormChange}
              onSimulatorSubmit={handleSimulatorSubmit}
              simulatorSubmitted={simulatorSubmitted[simulatorKey]}
              geminiOptions={geminiOptions}
            />
          )}

          {activeTab === 'explore' && (
            <ExploreJobs
              resumes={resumes}
              activeResume={activeResume}
              settings={settings}
              initialQuery={exploreSeedQuery}
              geminiOptions={geminiOptions}
              onOpenJobInCopilot={handleOpenExploredJobInCopilot}
              onSaveLeadToTracker={handleSaveExploredLead}
            />
          )}

          {activeTab === 'resume' && (
            <ResumeStudio
              resumes={resumes}
              activeResume={activeResume}
              activeJob={activeJob}
              initialSubTab={resumeSubTab}
              tailorMissingKeywords={tailorMissingKeywords}
              onSelectResume={handleSelectResume}
              onUpdateResume={(updated) => {
                setResumes((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
                if (user) {
                  void upsertCloudResume(user.uid, updated).catch(() => undefined);
                }
              }}
              onAddResume={(newResume) => {
                setResumes((prev) => [newResume, ...prev]);
                handleSelectResume(newResume.id);
                if (user) {
                  void upsertCloudResume(user.uid, newResume).catch(() => undefined);
                }
                showToast(`Created new CV: ${newResume.label}`);
              }}
              onDeleteResume={(id) => {
                if (resumes.length <= 1) return;
                const remaining = resumes.filter((r) => r.id !== id);
                setResumes(remaining);
                if (activeResumeId === id) {
                  handleSelectResume(remaining[0].id);
                }
                if (user) {
                  void deleteCloudResume(user.uid, id).catch(() => undefined);
                }
                showToast('Deleted resume copy.');
              }}
              onPrintResume={(cv) => triggerPrint({ kind: 'resume', resume: cv })}
              geminiOptions={geminiOptions}
            />
          )}

          {activeTab === 'tracker' && (
            <JobTracker
              jobs={trackedJobs}
              resumes={resumes}
              activeResume={activeResume}
              onAddJob={(job) => {
                setTrackedJobs((prev) => [job, ...prev]);
                if (user) {
                  void upsertCloudTrackedJob(user.uid, job).catch(() => undefined);
                }
                showToast(`Added ${job.company} to ${job.stage}.`);
              }}
              onUpdateJob={(updated) => {
                setTrackedJobs((prev) =>
                  prev.map((j) => (j.id === updated.id ? updated : j))
                );
                if (user) {
                  void upsertCloudTrackedJob(user.uid, updated).catch(() => undefined);
                }
              }}
              onDeleteJobs={(ids) => {
                const set = new Set(ids);
                setTrackedJobs((prev) => prev.filter((j) => !set.has(j.id)));
                if (user) {
                  void deleteCloudTrackedJobs(user.uid, ids).catch(() => undefined);
                }
                showToast(`Deleted ${ids.length} job(s).`);
              }}
              geminiOptions={geminiOptions}
            />
          )}

          {activeTab === 'interview' && (
            <MockInterview
              resumes={resumes}
              activeResume={activeResume}
              trackedJobs={trackedJobs}
              simulatorJobs={[SIMULATOR_JOBS.ashby, SIMULATOR_JOBS.gupy]}
              history={interviewHistory}
              onSaveReport={(report) => {
                setInterviewHistory((prev) => [report, ...prev]);
                if (user) {
                  void upsertCloudInterviewReport(user.uid, report).catch(() => undefined);
                }
                showToast(`Saved interview report (${report.overallScore}/100).`);
              }}
              geminiOptions={geminiOptions}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsLgpd
              settings={settings}
              onUpdateSettings={(next) => persistSettings(next)}
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
              onClearAllData={handleClearAllData}
            />
          )}
        </main>

        {settings.copilotSide === 'right' && copilotDrawerNode}
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 left-5 z-50 max-w-md px-4 py-2.5 rounded-lg border border-emerald-500/40 bg-zinc-900 text-zinc-100 shadow-lg flex items-center gap-2.5 text-xs"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="leading-snug">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-zinc-400 hover:text-zinc-100 ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Hidden Print-Only Sheet for Clean ATS PDF Export */}
      {printPayload && (
        <div className="hidden print-only-container">
          {printPayload.kind === 'resume' ? (
            <ResumePreview resume={printPayload.resume} forPrint />
          ) : (
            <article className="bg-white text-zinc-950 font-sans text-[13px] leading-relaxed space-y-6">
              <header className="border-b border-zinc-300 pb-3">
                <h1 className="text-lg font-bold">{printPayload.candidateName}</h1>
                <p className="text-xs text-zinc-600">
                  Cover Letter — {printPayload.jobTitle} at {printPayload.company}
                </p>
              </header>
              <div className="whitespace-pre-line">{printPayload.letter}</div>
            </article>
          )}
        </div>
      )}
    </div>
  );
}
