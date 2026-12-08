import type { ResumeProfile, UserSettings } from './types';
import { buildSidepanelJs } from './chromeExtensionSidepanel';

export interface ChromeExtensionStarterFile {
  filename: string;
  mimeType: string;
  content: string;
}

export interface ChromeExtensionBuildOptions {
  appOrigin: string;
  resumes?: ResumeProfile[];
  activeResumeId?: string;
  settings?: UserSettings;
}

/**
 * Generates a self-contained Manifest V3 Chrome Side Panel extension (ZERO iframe).
 * Reads live job postings and form fields directly from the active tab DOM via chrome.scripting,
 * calls the VagaPilot /api/ai/* backend directly, computes deterministic match scores locally,
 * and autofills real ATS forms (Ashby, Greenhouse, Lever, Breezy, Gupy) with human-in-the-loop highlights.
 */
export function buildNativeChromeExtensionFiles(
  options: ChromeExtensionBuildOptions
): ChromeExtensionStarterFile[] {
  const safeOrigin = options.appOrigin.replace(/\/+$/, '');
  const bundledProfile = {
    resumes: options.resumes || [],
    activeResumeId: options.activeResumeId || options.resumes?.[0]?.id || '',
    settings: options.settings || {
      contractType: 'Both',
      salaryBrlMonthly: '',
      salaryUsdYearly: '',
      noticePeriod: '2 weeks',
      workAuthorization: 'Remote contractor / Brazil',
      defaultLanguages: 'Portuguese (Native), English (Fluent)',
      lgpdAutoRedact: true,
      redactedCount: 0,
      theme: 'dark',
      copilotSide: 'right',
    },
  };

  let safeOriginHost = '';
  try {
    safeOriginHost = new URL(safeOrigin).hostname.toLowerCase();
  } catch {
    safeOriginHost = '';
  }

  const bridgeMatches = Array.from(
    new Set([
      'http://localhost:3000/*',
      'http://127.0.0.1:3000/*',
      ...(safeOrigin.startsWith('http') ? [`${safeOrigin}/*`] : []),
    ])
  );

  const manifest = {
    manifest_version: 3,
    name: 'VagaPilot Copilot Side Panel',
    version: '4.4.0',
    description:
      'Lightweight, zero-freeze Chrome Side Panel for VagaPilot: disabled on localhost/non-job tabs, PT-BR/EN auto-locale, 4-tier match scoring, and universal React-Select + repeater autofill.',
    permissions: ['sidePanel', 'activeTab', 'tabs', 'scripting', 'storage'],
    host_permissions: ['<all_urls>'],
    action: {
      default_title: 'Open VagaPilot Copilot (Alt+Shift+V)',
    },
    commands: {
      _execute_action: {
        suggested_key: {
          default: 'Alt+Shift+V',
        },
        description: 'Toggle VagaPilot Copilot Side Panel on the current job tab',
      },
    },
    background: {
      service_worker: 'background.js',
    },
    content_scripts: [
      {
        matches: bridgeMatches,
        js: ['bridge.js'],
        run_at: 'document_idle',
      },
    ],
    side_panel: {
      default_path: 'sidepanel.html',
    },
  };

  const bridgeJs = `// Real-time bridge between the open VagaPilot Web App and the Chrome Extension storage.
// Runs ONLY on VagaPilot web app origins (localhost:3000 / configured appOrigin).
(function () {
  let lastSyncedSig = '';

  function pushToExtensionStorage(payload) {
    if (!payload || Object.keys(payload).length === 0) return;
    try {
      const sig = JSON.stringify(payload);
      if (sig === lastSyncedSig) return;
      lastSyncedSig = sig;
      chrome.storage.local.set(payload).catch(() => {});
    } catch {
      // Ignore serialization errors
    }
  }

  function syncLocalStorageToExtension() {
    try {
      const rawResumes = localStorage.getItem('vagapilot_v1_resumes');
      const rawActiveId = localStorage.getItem('vagapilot_v1_active_resume_id');
      const rawSettings = localStorage.getItem('vagapilot_v1_settings');
      const rawLocale = localStorage.getItem('vagapilot_v1_locale');
      const rawExpressQueue = localStorage.getItem('vagapilot_v1_express_queue');
      const resumes = rawResumes ? JSON.parse(rawResumes) : [];
      let activeResumeId = '';
      try { activeResumeId = rawActiveId ? JSON.parse(rawActiveId) : ''; } catch { activeResumeId = rawActiveId || ''; }
      const settings = rawSettings ? JSON.parse(rawSettings) : null;
      let expressQueue = null;
      try { expressQueue = rawExpressQueue ? JSON.parse(rawExpressQueue) : null; } catch { expressQueue = null; }
      const payload = {};
      if (Array.isArray(resumes)) {
        payload.vp_resumes = resumes;
        payload.vp_activeResumeId = activeResumeId || (resumes[0] && resumes[0].id) || '';
      }
      if (settings && typeof settings === 'object') {
        payload.vp_settings = settings;
      }
      if (rawLocale === 'pt-BR' || rawLocale === 'en') {
        payload.vp_locale = rawLocale;
      }
      if (expressQueue && typeof expressQueue === 'object') {
        payload.vp_express_queue = expressQueue;
      }
      pushToExtensionStorage(payload);
    } catch {
      // Ignore parse errors
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'VP_WEB_STATE_UPDATED') {
      const payload = {};
      if (Array.isArray(event.data.resumes)) {
        payload.vp_resumes = event.data.resumes;
        payload.vp_activeResumeId =
          event.data.activeResumeId ||
          (event.data.resumes[0] && event.data.resumes[0].id) ||
          '';
      }
      if (event.data.settings && typeof event.data.settings === 'object') {
        payload.vp_settings = event.data.settings;
      }
      if (event.data.locale === 'pt-BR' || event.data.locale === 'en') {
        payload.vp_locale = event.data.locale;
      }
      if (event.data.expressQueue && typeof event.data.expressQueue === 'object') {
        payload.vp_express_queue = event.data.expressQueue;
      }
      pushToExtensionStorage(payload);
    }
  });

  window.addEventListener('storage', (event) => {
    if (
      event.key === 'vagapilot_v1_resumes' ||
      event.key === 'vagapilot_v1_active_resume_id' ||
      event.key === 'vagapilot_v1_settings' ||
      event.key === 'vagapilot_v1_locale' ||
      event.key === 'vagapilot_v1_express_queue'
    ) {
      syncLocalStorageToExtension();
    }
  });

  syncLocalStorageToExtension();
  window.postMessage({ type: 'VP_EXTENSION_REQUEST_STATE' }, window.location.origin);
})();
`;

  const backgroundJs = `const VAGAPILOT_APP_HOST = ${JSON.stringify(safeOriginHost)};
const NON_JOB_HOSTS = [
  'web.whatsapp.com', 'whatsapp.com', 'mail.google.com', 'gmail.com',
  'calendar.google.com', 'docs.google.com', 'drive.google.com', 'meet.google.com',
  'youtube.com', 'www.youtube.com', 'netflix.com', 'spotify.com', 'open.spotify.com',
  'discord.com', 'slack.com', 'app.slack.com', 'twitter.com', 'x.com',
  'instagram.com', 'facebook.com', 'reddit.com', 'github.com',
  'chatgpt.com', 'claude.ai', 'aistudio.google.com',
  'localhost', '127.0.0.1', '0.0.0.0', '::1'
].concat(VAGAPILOT_APP_HOST ? [VAGAPILOT_APP_HOST] : []);

const JOB_ATS_HOST_PATTERNS = [
  /(^|\\.)ashbyhq\\.com$/i,
  /(^|\\.)greenhouse\\.io$/i,
  /(^|\\.)lever\\.co$/i,
  /(^|\\.)breezy\\.hr$/i,
  /(^|\\.)gupy\\.io$/i,
  /(^|\\.)myworkdayjobs\\.com$/i,
  /(^|\\.)smartrecruiters\\.com$/i,
  /(^|\\.)recruitee\\.com$/i,
  /(^|\\.)pinpointhq\\.com$/i,
  /(^|\\.)teamtailor\\.com$/i,
  /(^|\\.)workable\\.com$/i,
  /(^|\\.)applytojob\\.com$/i,
  /(^|\\.)icims\\.com$/i,
  /(^|\\.)jobvite\\.com$/i,
  /(^|\\.)rippling-ats\\.com$/i,
  /(^|\\.)dover\\.com$/i,
  /^jobs\\.gem\\.com$/i,
  /(^|\\.)hiring\\.cafe$/i,
  /(^|\\.)hiringcafe\\.com$/i,
  /(^|\\.)programathor\\.com\\.br$/i,
  /(^|\\.)geekhunter\\.com\\.br$/i,
  /(^|\\.)revelo\\.com$/i,
  /(^|\\.)remoteok\\.com$/i,
  /(^|\\.)weworkremotely\\.com$/i,
  /(^|\\.)remotive\\.com$/i
];

const JOB_PATH_HOSTS = [
  { host: /(^|\\.)linkedin\\.com$/i, path: /^\\/jobs(\\/|$)/i },
  { host: /(^|\\.)indeed\\.com(\\.br)?$/i, path: /\\/(viewjob|jobs|rc\\/clk)/i },
  { host: /(^|\\.)glassdoor\\.(com|com\\.br)$/i, path: /\\/(job-listing|Job|Vaga)/i },
  { host: /(^|\\.)wellfound\\.com$/i, path: /^\\/(jobs|l\\/)/i },
  { host: /(^|\\.)bamboohr\\.com$/i, path: /^\\/careers/i },
  { host: /(^|\\.)catho\\.com\\.br$/i, path: /^\\/vagas/i },
  { host: /(^|\\.)infojobs\\.com\\.br$/i, path: /^\\/vaga/i }
];

function isBlockedNonJobUrl(rawUrl) {
  if (!rawUrl || !/^https?:\\/\\//i.test(rawUrl)) return true;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return NON_JOB_HOSTS.some((h) => host === h || host.endsWith('.' + h)) || host.endsWith('.run.app');
  } catch {
    return true;
  }
}

function isJobApplicationUrl(rawUrl) {
  if (!rawUrl || !/^https?:\\/\\//i.test(rawUrl)) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  if (NON_JOB_HOSTS.some((h) => host === h || host.endsWith('.' + h)) || host.endsWith('.run.app')) {
    return false;
  }
  if (JOB_ATS_HOST_PATTERNS.some((re) => re.test(host))) return true;
  if (JOB_PATH_HOSTS.some((rule) => rule.host.test(host) && rule.path.test(pathname))) return true;
  if (
    parsed.searchParams.has('gh_jid') ||
    parsed.searchParams.has('ashby_jid') ||
    parsed.searchParams.has('lever-source') ||
    parsed.searchParams.has('job_id') ||
    parsed.searchParams.has('jobId')
  ) {
    return true;
  }
  if (/\\/(jobs|careers|vagas|open-positions|openings|positions|opportunities|carreiras|trabalhe-conosco|apply)\\/[^/]+/i.test(pathname)) {
    return true;
  }
  return false;
}

// Always enforce Side Panel disabled globally on every MV3 service worker boot
// so it NEVER opens on localhost:3000, WhatsApp, Gmail, or non-job tabs.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: false })
  .catch(() => {});
chrome.sidePanel
  .setOptions({ enabled: false })
  .catch(() => {});

// Per-tab memoization prevents Chrome IPC storms / freezes on noisy SPA tabs.
const tabStateCache = new Map();

function syncTabSidePanel(tabId, url, title, isActiveTab) {
  if (!tabId) return;
  const cleanUrl = String(url || '');
  const isJob = isJobApplicationUrl(cleanUrl);
  const prev = tabStateCache.get(tabId);
  const stateChanged = !prev || prev.isJob !== isJob;
  const urlChanged = !prev || prev.url !== cleanUrl;

  if (!stateChanged && !urlChanged) return;
  tabStateCache.set(tabId, { url: cleanUrl, isJob });

  if (stateChanged) {
    if (isJob) {
      chrome.sidePanel
        .setOptions({ tabId, path: 'sidepanel.html', enabled: true })
        .catch(() => {});
      chrome.action.setBadgeText({ tabId, text: 'JOB' }).catch(() => {});
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' }).catch(() => {});
    } else {
      chrome.sidePanel
        .setOptions({ tabId, enabled: false })
        .catch(() => {});
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    }
  }

  // Only notify Side Panel for the ACTIVE tab when its URL actually changed (zero background tab spam!)
  if (isActiveTab && urlChanged && cleanUrl) {
    chrome.runtime
      .sendMessage({ type: 'VP_TAB_CHANGED', tabId, url: cleanUrl, title: title || '', isJob })
      .catch(() => {});
  }
}

function syncAllOpenTabs() {
  chrome.tabs
    .query({})
    .then((tabs) => {
      for (const t of tabs) {
        if (t.id) syncTabSidePanel(t.id, t.url || '', t.title || '', Boolean(t.active));
      }
    })
    .catch(() => {});
}

function initExtensionSidePanel() {
  tabStateCache.clear();
  chrome.sidePanel
    .setOptions({ enabled: false })
    .catch(() => {})
    .finally(syncAllOpenTabs);
}

chrome.runtime.onInstalled.addListener(initExtensionSidePanel);
chrome.runtime.onStartup.addListener(initExtensionSidePanel);

// CRITICAL MV3 RULE: NEVER use await before chrome.sidePanel.open(), or Chrome drops the user gesture!
// Queue tab-scoped setOptions() synchronously, then open strictly for { tabId } so switching to localhost
// or WhatsApp automatically hides the Side Panel while preserving independent job tab state.
chrome.action.onClicked.addListener((tab) => {
  if (!tab || !tab.id) return;
  if (isBlockedNonJobUrl(tab.url || '')) {
    chrome.sidePanel.setOptions({ tabId: tab.id, enabled: false }).catch(() => {});
    return;
  }

  chrome.sidePanel
    .setOptions({ tabId: tab.id, path: 'sidepanel.html', enabled: true })
    .catch(() => {});

  chrome.sidePanel.open({ tabId: tab.id }).catch((err) => {
    console.error('VagaPilot sidePanel.open error:', err);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStateCache.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Ignore noisy title/favicon/audible updates — only react on URL change or active tab finish
  if (!changeInfo.url && !(changeInfo.status === 'complete' && tab?.active)) return;
  const url = changeInfo.url || tab?.url || '';
  if (!url) return;
  syncTabSidePanel(tabId, url, tab?.title || '', Boolean(tab?.active));
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs
    .get(tabId)
    .then((tab) => {
      if (tab && tab.id) syncTabSidePanel(tab.id, tab.url || '', tab.title || '', true);
    })
    .catch(() => {});
});

// Background-persisted Deep Audit runner: keeps Deep Audit alive in the MV3 Service Worker
// even when the user switches to localhost:3000 or another tab (writes directly to chrome.storage.local).
const BG_SCAN_CACHE_KEY = 'vp_scan_cache_v5';
const BG_INFLIGHT_KEY = 'vp_inflight_matches';
const BG_SCAN_CACHE_MAX = 30;
const bgInFlightPromises = new Map();

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Security (CWE-346): strictly accept messages from this extension's own runtime ID
  if (sender?.id !== chrome.runtime.id) return false;
  if (!msg || msg.type !== 'VP_BG_DEEP_AUDIT') return false;
  (async () => {
    const { apiOrigin, cacheKey, jobSnapshot, reqBody } = msg;
    if (!/^https?:\\/\\//i.test(String(apiOrigin || ''))) {
      sendResponse({ ok: false, error: 'Invalid API origin scheme' });
      return;
    }

    // Coalesce duplicate clicks onto the single active in-flight Deep Audit promise
    if (bgInFlightPromises.has(cacheKey)) {
      try {
        const sharedData = await bgInFlightPromises.get(cacheKey);
        sendResponse({ ok: true, data: sharedData });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Deep audit error' });
      }
      return;
    }

    const startedAt = Date.now();
    const runPromise = (async () => {
      const st0 = await chrome.storage.local.get([BG_INFLIGHT_KEY]);
      const inflight = { ...(st0[BG_INFLIGHT_KEY] || {}), [cacheKey]: startedAt };
      await chrome.storage.local.set({ [BG_INFLIGHT_KEY]: inflight });

      const url = String(apiOrigin || '').replace(/\\/+$/, '') + '/api/ai/match';
      const resp = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqBody),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Deep audit failed (' + resp.status + ')');

      const st1 = await chrome.storage.local.get([BG_SCAN_CACHE_KEY, BG_INFLIGHT_KEY]);
      const cache = { ...(st1[BG_SCAN_CACHE_KEY] || {}) };
      const prevSaved = Boolean(cache[cacheKey]?.savedToTracker);
      cache[cacheKey] = {
        job: jobSnapshot
          ? {
              title: jobSnapshot.title,
              company: jobSnapshot.company,
              location: jobSnapshot.location,
              salary: jobSnapshot.salary,
              url: jobSnapshot.url,
              language: jobSnapshot.language,
              description: String(jobSnapshot.description || '').slice(0, 400),
            }
          : null,
        evidence: data,
        savedAt: Date.now(),
        savedToTracker: prevSaved,
      };
      const keys = Object.keys(cache);
      if (keys.length > BG_SCAN_CACHE_MAX) {
        keys
          .sort((a, b) => (cache[a]?.savedAt || 0) - (cache[b]?.savedAt || 0))
          .slice(0, keys.length - BG_SCAN_CACHE_MAX)
          .forEach((oldKey) => delete cache[oldKey]);
      }
      const nextInflight = { ...(st1[BG_INFLIGHT_KEY] || {}) };
      delete nextInflight[cacheKey];
      await chrome.storage.local.set({ [BG_SCAN_CACHE_KEY]: cache, [BG_INFLIGHT_KEY]: nextInflight });
      return data;
    })();

    bgInFlightPromises.set(cacheKey, runPromise);
    try {
      const data = await runPromise;
      sendResponse({ ok: true, data });
    } catch (err) {
      try {
        const stErr = await chrome.storage.local.get([BG_INFLIGHT_KEY]);
        const nextInflight = { ...(stErr[BG_INFLIGHT_KEY] || {}) };
        delete nextInflight[cacheKey];
        await chrome.storage.local.set({ [BG_INFLIGHT_KEY]: nextInflight });
      } catch {
        // Ignore cleanup error
      }
      sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Deep audit error' });
    } finally {
      bgInFlightPromises.delete(cacheKey);
    }
  })();
  return true;
});
`;

  const sidepanelCss = `*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: #0d1216;
  color: #f1f5f9;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
}
/* Root = 87.5% (14px at Chrome's default 16px): every size below is in rem, so the panel
   follows the user's Chrome font settings and reads at the density of the reference side
   panels (backlog U1). */
html { font-size: 87.5%; }
body { font-size: 1rem; }
body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
button, select, input, textarea {
  font-family: inherit;
  font-size: 1rem;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px 8px;
  background: #0f161b;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 1.167rem;
  letter-spacing: -0.02em;
  color: #f8fafc;
}
.brand-badge {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: linear-gradient(135deg, #2dd4bf, #10b981);
  color: #06211c;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  font-size: 1.083rem;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 5px;
}
.icon-btn {
  border: 1px solid #233038;
  background: #141d24;
  color: #cbd5e1;
  border-radius: 7px;
  padding: 4px 7px;
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 600;
  transition: all 0.15s ease;
}
.icon-btn:hover { border-color: #2dd4bf; color: #ffffff; }
.icon-btn:disabled { opacity: 0.45; cursor: not-allowed; pointer-events: none; }
.top-tabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  padding: 0 10px 8px;
  background: #0f161b;
  border-bottom: 1px solid #1e2a32;
}
.tab-btn {
  background: transparent;
  color: #94a3b8;
  border: 1px solid transparent;
  border-radius: 9px;
  padding: 7px 4px;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  line-height: 1.15;
  text-align: center;
  transition: all 0.15s ease;
}
.tab-btn:hover { color: #e2e8f0; background: #162028; }
.tab-btn.active {
  background: #1a262f;
  color: #2dd4bf;
  border-color: #283a46;
}
.tab-ico { font-size: 1rem; opacity: 0.9; }
.btn-primary {
  background: linear-gradient(90deg, #14b8a6, #10b981);
  color: #04211c;
  border: 0;
  border-radius: 9px;
  padding: 7px 12px;
  font-weight: 800;
  font-size: 1rem;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.15s ease;
}
.btn-primary:hover { filter: brightness(1.08); }
/* Comfortable tap targets (>= 32px) on every action button. */
.btn-primary, .btn-secondary, .btn-outline-emerald { min-height: 2.286rem; }
.btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
/* Honest "no application form" state, mirroring the reference UX (muted teal, not clickable) */
.btn-primary.btn-no-form,
.btn-primary.btn-no-form:disabled {
  background: #134e4a;
  color: #5eead4;
  opacity: 0.7;
  font-weight: 600;
}
.btn-secondary {
  background: #162028;
  color: #e2e8f0;
  border: 1px solid #263540;
  border-radius: 8px;
  padding: 6px 10px;
  font-weight: 600;
  font-size: 0.917rem;
  cursor: pointer;
  white-space: nowrap;
}
.btn-secondary:hover { background: #1f2d38; border-color: #364b5a; }
.btn-outline-emerald {
  background: rgba(20, 184, 166, 0.12);
  color: #2dd4bf;
  border: 1px solid rgba(45, 212, 191, 0.35);
  border-radius: 8px;
  padding: 7px 10px;
  font-weight: 600;
  font-size: 0.917rem;
  cursor: pointer;
  width: 100%;
}
.btn-outline-emerald:hover { background: rgba(20, 184, 166, 0.2); }
.btn-full { width: 100%; padding: 11px 14px; font-size: 1.083rem; letter-spacing: -0.01em; }
.settings-drawer {
  display: none;
  padding: 10px 12px;
  background: #121a20;
  border-bottom: 1px solid #1e2a32;
  gap: 8px;
  flex-direction: column;
  max-height: 290px;
  overflow-y: auto;
}
.settings-drawer.open { display: flex; }
.input {
  width: 100%;
  background: #0d1216;
  color: #f1f5f9;
  border: 1px solid #263540;
  border-radius: 7px;
  padding: 6px 8px;
  font-size: 0.958rem;
}
.input:focus { outline: none; border-color: #2dd4bf; }
.body {
  flex: 1;
  overflow-y: auto;
  padding: 11px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.card {
  background: #161f26;
  border: 1px solid #23313b;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.hero-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.hero-title {
  font-weight: 800;
  font-size: 1.25rem;
  color: #f8fafc;
  line-height: 1.25;
  margin: 0;
}
.hero-company {
  font-size: 1rem;
  color: #94a3b8;
  margin-top: 2px;
}
.meta-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  background: #202c35;
  border: 1px solid #2c3d49;
  color: #cbd5e1;
  font-size: 0.875rem;
  font-weight: 600;
}
.divider {
  height: 1px;
  background: #23313b;
  margin: 2px 0;
}
.score-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.score-label {
  font-size: 0.917rem;
  color: #94a3b8;
  font-weight: 500;
}
.score-big {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 2.667rem;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.tone-emerald { color: #34d399; }
.tone-teal { color: #2dd4bf; }
.tone-amber { color: #fbbf24; }
.tone-rose { color: #fb7185; }
.verdict-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 700;
  background: #202c35;
  border: 1px solid #2e404d;
}
.verdict-pill.tone-emerald { background: rgba(16, 185, 129, 0.14); border-color: rgba(16, 185, 129, 0.4); }
.verdict-pill.tone-amber { background: rgba(251, 191, 36, 0.12); border-color: rgba(251, 191, 36, 0.35); }
.verdict-pill.tone-rose { background: rgba(244, 63, 94, 0.14); border-color: rgba(244, 63, 94, 0.4); }
.main-bar-track {
  height: 8px;
  background: #24323c;
  border-radius: 999px;
  overflow: hidden;
}
.main-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #84cc16 0%, #2dd4bf 100%);
}
.sub-bars {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sub-bar-row {
  display: grid;
  grid-template-columns: 108px 1fr 34px;
  align-items: center;
  gap: 8px;
  font-size: 0.917rem;
}
.sub-bar-label { color: #cbd5e1; font-weight: 500; }
.sub-bar-val { text-align: right; font-weight: 700; color: #e2e8f0; font-family: ui-monospace, monospace; }
.bar-track {
  height: 6px;
  background: #24323c;
  border-radius: 999px;
  overflow: hidden;
}
.bar-fill { height: 100%; border-radius: 999px; }
.bg-emerald { background: #2dd4bf; }
.bg-amber { background: #fbbf24; }
.bg-rose { background: #f43f5e; }
.cv-card-head {
  display: flex;
  align-items: center;
  gap: 9px;
}
.cv-icon-box {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(45, 212, 191, 0.12);
  border: 1px solid rgba(45, 212, 191, 0.3);
  color: #2dd4bf;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.167rem;
  flex-shrink: 0;
}
.cv-select-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cv-select-inline {
  width: 100%;
  background: #10171c;
  color: #f8fafc;
  border: 1px solid #263540;
  border-radius: 7px;
  padding: 5px 8px;
  font-weight: 700;
  font-size: 0.958rem;
}
.quick-actions-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px;
}
.action-tile {
  background: #11181e;
  border: 1px solid #24323c;
  border-radius: 10px;
  padding: 10px 6px;
  color: #e2e8f0;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.25;
  transition: all 0.15s ease;
}
.action-tile:hover {
  border-color: #2dd4bf;
  background: #16222a;
  color: #ffffff;
}
.action-tile.saved {
  border-color: rgba(45, 212, 191, 0.55);
  background: rgba(20, 184, 166, 0.14);
  color: #5eead4;
}
.action-tile:disabled { opacity: 0.55; cursor: not-allowed; }
.action-tile-ico {
  font-size: 1.25rem;
  color: #2dd4bf;
}
.accordion-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: none;
  border: 0;
  color: #f8fafc;
  padding: 0;
  width: 100%;
  cursor: pointer;
  text-align: left;
}
.accordion-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  font-size: 1.042rem;
}
.count-pill {
  padding: 2px 7px;
  border-radius: 999px;
  font-family: ui-monospace, monospace;
  font-size: 0.875rem;
  font-weight: 700;
  background: rgba(20, 184, 166, 0.15);
  color: #5eead4;
  border: 1px solid rgba(45, 212, 191, 0.3);
}
.count-pill.warn {
  background: rgba(251, 191, 36, 0.14);
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.35);
}
.chev { color: #94a3b8; font-size: 0.917rem; }
.alert {
  border-radius: 9px;
  padding: 9px 10px;
  font-size: 0.917rem;
  line-height: 1.45;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.alert-error {
  background: rgba(244, 63, 94, 0.12);
  border: 1px solid rgba(244, 63, 94, 0.4);
  color: #fda4af;
}
.alert-info {
  background: rgba(20, 184, 166, 0.12);
  border: 1px solid rgba(45, 212, 191, 0.35);
  color: #99f6e4;
}
.critical-box {
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.35);
  border-radius: 9px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.critical-box-title {
  font-size: 0.917rem;
  font-weight: 700;
  color: #fb7185;
}
.critical-box ul {
  margin: 0;
  padding-left: 16px;
  color: #fecdd3;
  font-size: 0.917rem;
}
.scan-card {
  background: #161f26;
  border: 1px solid rgba(45, 212, 191, 0.4);
  border-radius: 12px;
  padding: 13px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid #24323c;
  border-top-color: #2dd4bf;
  border-radius: 50%;
  animation: vpSpin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes vpSpin {
  to { transform: rotate(360deg); }
}
.cache-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.833rem;
  color: #94a3b8;
  background: #10171c;
  border: 1px solid #24323c;
  border-radius: 6px;
  padding: 2px 6px;
}
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill {
  padding: 4px 9px;
  border-radius: 999px;
  font-size: 0.917rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
}
.pill-hit {
  background: rgba(34, 197, 94, 0.15);
  border-color: rgba(34, 197, 94, 0.38);
  color: #86efac;
}
.pill-partial {
  background: rgba(245, 158, 11, 0.15);
  border-color: rgba(245, 158, 11, 0.38);
  color: #fcd34d;
}
.pill-miss {
  background: rgba(148, 163, 184, 0.1);
  border-color: #2e3d49;
  color: #cbd5e1;
}
.req-item {
  padding: 9px 10px;
  border-radius: 9px;
  background: #10171c;
  border: 1px solid #212e37;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.req-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}
.req-text {
  color: #f1f5f9;
  font-weight: 600;
  font-size: 0.958rem;
  line-height: 1.35;
}
.req-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.tag-critical {
  font-size: 0.833rem;
  font-weight: 700;
  color: #fda4af;
  background: rgba(244, 63, 94, 0.14);
  border: 1px solid rgba(244, 63, 94, 0.35);
  padding: 1px 6px;
  border-radius: 999px;
}
.tag-important {
  font-size: 0.833rem;
  font-weight: 700;
  color: #7dd3fc;
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.35);
  padding: 1px 6px;
  border-radius: 999px;
}
.tag-preferred {
  font-size: 0.833rem;
  font-weight: 600;
  color: #94a3b8;
  background: rgba(148, 163, 184, 0.12);
  border: 1px solid #2b3a46;
  padding: 1px 6px;
  border-radius: 999px;
}
.rating-badge {
  font-size: 0.833rem;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  white-space: nowrap;
}
.rating-excellent { background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); }
.rating-good { background: rgba(45, 212, 191, 0.14); color: #5eead4; border: 1px solid rgba(45, 212, 191, 0.32); }
.rating-fair { background: rgba(251, 191, 36, 0.14); color: #fcd34d; border: 1px solid rgba(251, 191, 36, 0.35); }
.rating-missing { background: rgba(244, 63, 94, 0.14); color: #fda4af; border: 1px solid rgba(244, 63, 94, 0.35); }
.muted { color: #94a3b8; font-size: 0.917rem; }
.field-card {
  padding: 9px;
  border-radius: 9px;
  background: #10171c;
  border: 1px solid #212e37;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.saved-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #10171c;
  border: 1px solid #212e37;
}
.saved-item-btn {
  background: none;
  border: 0;
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
  padding: 0;
  min-width: 0;
  flex: 1;
}
.saved-item-btn:hover { color: #2dd4bf; }
.similar-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #10171c;
  border: 1px solid #23313b;
  color: #e2e8f0;
  cursor: pointer;
  text-align: left;
  width: 100%;
  font-size: 0.958rem;
  font-weight: 600;
}
.similar-link:hover { border-color: #2dd4bf; color: #5eead4; }
.chat-msg {
  padding: 8px 10px;
  border-radius: 9px;
  font-size: 0.958rem;
  white-space: pre-wrap;
}
.chat-user {
  background: rgba(20, 184, 166, 0.16);
  border: 1px solid rgba(45, 212, 191, 0.35);
  margin-left: 18px;
}
.chat-ai {
  background: #161f26;
  border: 1px solid #23313b;
  margin-right: 12px;
}
.footer {
  padding: 10px 12px;
  background: #0f161b;
  border-top: 1px solid #1e2a32;
}
.row { display: flex; gap: 6px; align-items: center; }
.hidden { display: none !important; }
`;

  const sidepanelHtml = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VagaPilot Copilot</title>
    <link rel="stylesheet" href="sidepanel.css" />
  </head>
  <body>
    <header class="header">
      <div class="brand">
        <span class="brand-badge">V</span>
        <span>VagaPilot</span>
      </div>
      <div class="header-actions">
        <button id="toggle-locale-btn" class="icon-btn" type="button" title="Alternar idioma / Switch language">PT-BR</button>
        <button id="sync-tab-btn" class="icon-btn" type="button" title="Sincronizar currículos da aba do VagaPilot">Sync</button>
        <button id="open-app-btn" class="icon-btn" type="button" title="Abrir VagaPilot Web App">App</button>
        <button id="toggle-settings-btn" class="icon-btn" type="button" title="Configurações e histórico">⚙</button>
      </div>
    </header>

    <nav class="top-tabs" role="tablist">
      <button class="tab-btn active" data-tab="match" type="button"><span class="tab-ico">💼</span><span id="tab-lbl-match">Início</span></button>
      <button class="tab-btn" data-tab="autofill" type="button"><span class="tab-ico">⚡</span><span id="tab-lbl-autofill">Preenchimento</span></button>
      <button class="tab-btn" data-tab="cover" type="button"><span class="tab-ico">✉</span><span id="tab-lbl-cover">Carta</span></button>
      <button class="tab-btn" data-tab="chat" type="button"><span class="tab-ico">💬</span><span id="tab-lbl-chat">Chat</span></button>
    </nav>

    <div id="settings-drawer" class="settings-drawer">
      <label class="muted" for="api-origin-input">URL do servidor VagaPilot</label>
      <div class="row">
        <input id="api-origin-input" class="input" type="url" placeholder="http://localhost:3000" />
        <button id="save-origin-btn" class="btn-secondary" type="button">Salvar</button>
      </div>
      <label class="row" style="cursor:pointer; user-select:none;">
        <input id="auto-scan-toggle" type="checkbox" checked />
        <span class="muted" style="color:#e2e8f0;">Analisar automaticamente ao abrir vagas</span>
      </label>
      <div class="row">
        <label class="btn-secondary" style="cursor:pointer; flex:1; text-align:center;">
          Importar Backup JSON
          <input id="import-json-input" type="file" accept="application/json" class="hidden" />
        </label>
        <button id="clear-cache-btn" class="btn-secondary" type="button">Limpar Cache</button>
      </div>
      <div id="settings-status" class="muted"></div>
      <div id="saved-scans-box"></div>
    </div>

    <main id="panel-body" class="body"></main>

    <footer class="footer">
      <button id="sticky-fill-btn" class="btn-primary btn-full btn-no-form" type="button" disabled>Sem formulário de candidatura</button>
    </footer>

    <script src="sidepanel.js"></script>
  </body>
</html>
`;

  const sidepanelJs = buildSidepanelJs(safeOrigin);

  return [
    {
      filename: 'manifest.json',
      mimeType: 'application/json',
      content: JSON.stringify(manifest, null, 2),
    },
    {
      filename: 'background.js',
      mimeType: 'application/javascript',
      content: backgroundJs,
    },
    {
      filename: 'bridge.js',
      mimeType: 'application/javascript',
      content: bridgeJs,
    },
    {
      filename: 'sidepanel.html',
      mimeType: 'text/html',
      content: sidepanelHtml,
    },
    {
      filename: 'sidepanel.css',
      mimeType: 'text/css',
      content: sidepanelCss,
    },
    {
      filename: 'sidepanel.js',
      mimeType: 'application/javascript',
      content: sidepanelJs,
    },
    {
      filename: 'default-profile.json',
      mimeType: 'application/json',
      content: JSON.stringify(bundledProfile, null, 2),
    },
  ];
}

// Pure zero-dependency uncompressed ZIP archive builder (Store method 0 + standard CRC32)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createZipBytes(files: ChromeExtensionStarterFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.filename);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of [...localChunks, ...centralChunks, eocd]) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}
