import type { ResumeProfile, UserSettings } from './types';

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
    version: '2.4.0',
    description:
      'Job-site-aware Chrome Side Panel for VagaPilot: never opens on localhost/WhatsApp/non-job sites, isolates state per tab, auto-syncs uploaded CVs in real time, and autofills ATS forms.',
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
  function syncLocalStorageToExtension() {
    try {
      const rawResumes = localStorage.getItem('vagapilot_v1_resumes');
      const rawActiveId = localStorage.getItem('vagapilot_v1_active_resume_id');
      const rawSettings = localStorage.getItem('vagapilot_v1_settings');
      const resumes = rawResumes ? JSON.parse(rawResumes) : [];
      const activeResumeId = rawActiveId ? JSON.parse(rawActiveId) : '';
      const settings = rawSettings ? JSON.parse(rawSettings) : null;
      const payload = {};
      if (Array.isArray(resumes)) {
        payload.vp_resumes = resumes;
        payload.vp_activeResumeId = activeResumeId || (resumes[0] && resumes[0].id) || '';
      }
      if (settings && typeof settings === 'object') {
        payload.vp_settings = settings;
      }
      if (Object.keys(payload).length > 0) {
        chrome.storage.local.set(payload).catch(() => {});
      }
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
      if (Object.keys(payload).length > 0) {
        chrome.storage.local.set(payload).catch(() => {});
      }
    }
  });

  window.addEventListener('storage', (event) => {
    if (
      event.key === 'vagapilot_v1_resumes' ||
      event.key === 'vagapilot_v1_active_resume_id' ||
      event.key === 'vagapilot_v1_settings'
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

// Keep action.onClicked in control so we can synchronously open window-level Side Panel
// on job/career tabs while strictly refusing to open on WhatsApp, Gmail, YouTube, etc.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: false })
  .catch((err) => console.error('VagaPilot setPanelBehavior error:', err));

function syncTabSidePanel(tabId, url, title) {
  if (!tabId) return;
  const isJob = isJobApplicationUrl(url);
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

  if (url) {
    chrome.runtime
      .sendMessage({ type: 'VP_TAB_CHANGED', tabId, url, title: title || '', isJob })
      .catch(() => {});
  }
}

function syncAllOpenTabs() {
  chrome.tabs
    .query({})
    .then((tabs) => {
      for (const t of tabs) {
        if (t.id) syncTabSidePanel(t.id, t.url || '', t.title || '');
      }
    })
    .catch(() => {});
}

function initExtensionSidePanel() {
  // OwlApply-style strict isolation: disable Side Panel globally by default so it NEVER flashes or opens
  // on localhost:3000, WhatsApp, Gmail, or non-job tabs; enable strictly per-tabId on real job pages.
  chrome.sidePanel
    .setOptions({ enabled: false })
    .catch(() => {})
    .finally(syncAllOpenTabs);
}

chrome.runtime.onInstalled.addListener(initExtensionSidePanel);
chrome.runtime.onStartup.addListener(initExtensionSidePanel);

// CRITICAL MV3 RULE: NEVER use \`await\` before chrome.sidePanel.open(), or Chrome drops the user gesture!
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

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id) syncTabSidePanel(tab.id, tab.pendingUrl || tab.url || '', tab.title || '');
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab?.url;
  if (changeInfo.url || changeInfo.status === 'complete') {
    syncTabSidePanel(tabId, url || '', tab?.title || '');
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs
    .get(tabId)
    .then((tab) => {
      if (tab && tab.id) syncTabSidePanel(tab.id, tab.url || '', tab.title || '');
    })
    .catch(() => {});
});
`;

  const sidepanelCss = `*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: #09090b;
  color: #f4f4f5;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 12px;
  line-height: 1.45;
}
body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
button, select, input, textarea {
  font-family: inherit;
  font-size: 12px;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  background: #18181b;
  border-bottom: 1px solid #27272a;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 13px;
  letter-spacing: -0.01em;
}
.brand-badge {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: #10b981;
  color: #09090b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 12px;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.icon-btn {
  border: 1px solid #27272a;
  background: #09090b;
  color: #d4d4d8;
  border-radius: 6px;
  padding: 4px 8px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 500;
}
.icon-btn:hover { border-color: #3f3f46; color: #ffffff; }
.cv-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: #111113;
  border-bottom: 1px solid #27272a;
}
.cv-bar label {
  color: #a1a1aa;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.cv-bar select {
  flex: 1;
  min-width: 0;
  height: 28px;
  background: #18181b;
  color: #f4f4f5;
  border: 1px solid #27272a;
  border-radius: 6px;
  padding: 0 8px;
}
.page-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: #09090b;
  border-bottom: 1px solid #27272a;
}
.page-meta { min-width: 0; flex: 1; }
.page-title {
  font-weight: 600;
  font-size: 12px;
  color: #f4f4f5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.page-url {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: #71717a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.btn-primary {
  background: #10b981;
  color: #09090b;
  border: 0;
  border-radius: 6px;
  padding: 6px 11px;
  font-weight: 700;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.btn-primary:hover { background: #34d399; }
.btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-secondary {
  background: #18181b;
  color: #e4e4e7;
  border: 1px solid #27272a;
  border-radius: 6px;
  padding: 6px 10px;
  font-weight: 600;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.btn-secondary:hover { background: #27272a; }
.btn-outline-emerald {
  background: rgba(16, 185, 129, 0.1);
  color: #34d399;
  border: 1px solid rgba(16, 185, 129, 0.35);
  border-radius: 6px;
  padding: 7px 10px;
  font-weight: 600;
  font-size: 11.5px;
  cursor: pointer;
  width: 100%;
}
.btn-outline-emerald:hover { background: rgba(16, 185, 129, 0.18); }
.btn-full { width: 100%; padding: 9px 12px; font-size: 12px; }
.settings-drawer {
  display: none;
  padding: 10px 12px;
  background: #141417;
  border-bottom: 1px solid #27272a;
  gap: 8px;
  flex-direction: column;
  max-height: 300px;
  overflow-y: auto;
}
.settings-drawer.open { display: flex; }
.input {
  width: 100%;
  background: #09090b;
  color: #f4f4f5;
  border: 1px solid #27272a;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
}
.body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.card {
  background: #18181b;
  border: 1px solid #27272a;
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.alert {
  border-radius: 8px;
  padding: 9px 10px;
  font-size: 11px;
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
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.35);
  color: #6ee7b7;
}
.critical-box {
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.35);
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.critical-box-title {
  font-size: 11px;
  font-weight: 700;
  color: #fb7185;
}
.critical-box ul {
  margin: 0;
  padding-left: 16px;
  color: #fecdd3;
  font-size: 11px;
}
.scan-card {
  background: #18181b;
  border: 1px solid rgba(16, 185, 129, 0.35);
  border-radius: 10px;
  padding: 14px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid #27272a;
  border-top-color: #10b981;
  border-radius: 50%;
  animation: vpSpin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes vpSpin {
  to { transform: rotate(360deg); }
}
.score-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
}
.score-big {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 34px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.tone-emerald { color: #34d399; }
.tone-amber { color: #fbbf24; }
.tone-rose { color: #fb7185; }
.verdict-badge {
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid #27272a;
}
.cache-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: #a1a1aa;
  background: #09090b;
  border: 1px solid #27272a;
  border-radius: 5px;
  padding: 2px 6px;
}
.bar-wrap { display: flex; flex-direction: column; gap: 4px; }
.bar-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #a1a1aa;
}
.bar-track {
  height: 6px;
  background: #27272a;
  border-radius: 999px;
  overflow: hidden;
}
.bar-fill { height: 100%; border-radius: 999px; }
.bg-emerald { background: #10b981; }
.bg-amber { background: #fbbf24; }
.bg-rose { background: #f43f5e; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill {
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
}
.pill-hit {
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.35);
  color: #6ee7b7;
}
.pill-miss {
  background: rgba(244, 63, 94, 0.12);
  border-color: rgba(244, 63, 94, 0.35);
  color: #fda4af;
}
.req-item {
  padding: 8px;
  border-radius: 8px;
  background: #09090b;
  border: 1px solid #27272a;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.req-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
}
.tag-critical {
  font-size: 10px;
  font-weight: 700;
  color: #fda4af;
  background: rgba(244, 63, 94, 0.15);
  border: 1px solid rgba(244, 63, 94, 0.35);
  padding: 1px 5px;
  border-radius: 4px;
}
.muted { color: #a1a1aa; font-size: 11px; }
.field-card {
  padding: 8px;
  border-radius: 8px;
  background: #09090b;
  border: 1px solid #27272a;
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
  border-radius: 6px;
  background: #09090b;
  border: 1px solid #27272a;
}
.saved-item-btn {
  background: none;
  border: 0;
  color: #e4e4e7;
  text-align: left;
  cursor: pointer;
  padding: 0;
  min-width: 0;
  flex: 1;
}
.saved-item-btn:hover { color: #34d399; }
.chat-msg {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11.5px;
  white-space: pre-wrap;
}
.chat-user {
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.35);
  margin-left: 18px;
}
.chat-ai {
  background: #18181b;
  border: 1px solid #27272a;
  margin-right: 12px;
}
.footer {
  padding: 10px 12px;
  background: #111113;
  border-top: 1px solid #27272a;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.tab-btn {
  background: transparent;
  color: #a1a1aa;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 6px 4px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.tab-btn.active {
  background: #27272a;
  color: #34d399;
  border-color: #3f3f46;
}
.row { display: flex; gap: 6px; align-items: center; }
.hidden { display: none !important; }
`;

  const sidepanelHtml = `<!doctype html>
<html lang="en">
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
        <span>VagaPilot Copilot</span>
      </div>
      <div class="header-actions">
        <button id="sync-tab-btn" class="icon-btn" type="button" title="Sync uploaded CVs from your open VagaPilot web tab">Sync CVs</button>
        <button id="open-app-btn" class="icon-btn" type="button" title="Open full VagaPilot web app">Web App</button>
        <button id="toggle-settings-btn" class="icon-btn" type="button" title="Server, Auto-Scan & Saved Scans">Config</button>
      </div>
    </header>

    <div id="settings-drawer" class="settings-drawer">
      <label class="muted" for="api-origin-input">VagaPilot Server URL</label>
      <div class="row">
        <input id="api-origin-input" class="input" type="url" placeholder="https://..." />
        <button id="save-origin-btn" class="btn-secondary" type="button">Save</button>
      </div>
      <label class="row" style="cursor:pointer; user-select:none;">
        <input id="auto-scan-toggle" type="checkbox" checked />
        <span class="muted" style="color:#e4e4e7;">Auto-scan when opening new job pages</span>
      </label>
      <div class="row">
        <label class="btn-secondary" style="cursor:pointer; flex:1; text-align:center;">
          Import VagaPilot Backup JSON
          <input id="import-json-input" type="file" accept="application/json" class="hidden" />
        </label>
        <button id="clear-cache-btn" class="btn-secondary" type="button" title="Clear cached job match results">Clear Cache</button>
      </div>
      <div id="settings-status" class="muted"></div>
      <div id="saved-scans-box"></div>
    </div>

    <div class="cv-bar">
      <label for="cv-select">Active CV</label>
      <select id="cv-select"></select>
    </div>

    <div class="page-bar">
      <div class="page-meta">
        <div id="page-title" class="page-title">Detecting open job page...</div>
        <div id="page-url" class="page-url">Open Ashby, Breezy, Greenhouse, Lever, Gupy, or Hiring.cafe</div>
      </div>
      <button id="scan-btn" class="btn-primary" type="button">Analyze Fit</button>
    </div>

    <main id="panel-body" class="body"></main>

    <footer class="footer">
      <button id="sticky-fill-btn" class="btn-primary btn-full" type="button">Fill Application for Me</button>
      <nav class="tabs" role="tablist">
        <button class="tab-btn active" data-tab="match" type="button">Match</button>
        <button class="tab-btn" data-tab="autofill" type="button">Autofill</button>
        <button class="tab-btn" data-tab="cover" type="button">Cover</button>
        <button class="tab-btn" data-tab="chat" type="button">Chat</button>
      </nav>
    </footer>

    <script src="sidepanel.js"></script>
  </body>
</html>
`;

  const sidepanelJs = `const DEFAULT_API_ORIGIN = ${JSON.stringify(safeOrigin)};
const SCAN_CACHE_KEY = 'vp_scan_cache_v3';
const SCAN_CACHE_MAX = 150;

const NON_JOB_HOSTS = [
  'web.whatsapp.com', 'whatsapp.com', 'mail.google.com', 'gmail.com',
  'calendar.google.com', 'docs.google.com', 'drive.google.com', 'meet.google.com',
  'youtube.com', 'www.youtube.com', 'netflix.com', 'spotify.com', 'open.spotify.com',
  'discord.com', 'slack.com', 'app.slack.com', 'twitter.com', 'x.com',
  'instagram.com', 'facebook.com', 'reddit.com', 'github.com',
  'chatgpt.com', 'claude.ai', 'aistudio.google.com', 'localhost'
];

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

function normalizeJobUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'source', 'gh_src', 'lever-origin', 'lever-source', 'trk'].forEach((p) =>
      parsed.searchParams.delete(p)
    );
    parsed.hash = '';
    parsed.pathname = parsed.pathname.replace(/\\/(application|apply)\\/?$/i, '').replace(/\\/+$/, '');
    return parsed.toString();
  } catch {
    return String(rawUrl || '').split('#')[0].replace(/\\/+$/, '');
  }
}

const state = {
  apiOrigin: DEFAULT_API_ORIGIN,
  preferTabRelay: DEFAULT_API_ORIGIN.includes('ais-dev-') || DEFAULT_API_ORIGIN.includes('ais-pre-'),
  autoScanOnJob: true,
  resumes: [],
  activeResumeId: '',
  settings: {
    contractType: 'Both',
    salaryBrlMonthly: '',
    salaryUsdYearly: '',
    noticePeriod: '2 weeks',
    workAuthorization: 'Remote contractor / Brazil',
    defaultLanguages: 'Portuguese (Native), English (Fluent)',
    lgpdAutoRedact: true,
  },
  activeTab: 'match',
  currentNormalizedUrl: '',
  currentRawUrl: '',
  isCurrentUrlJob: false,
  pageJob: null,
  pageFields: [],
  matchEvidence: null,
  instantPreScan: null,
  cachedScanMeta: null,
  savedToTracker: false,
  scanCache: {},
  sessions: {},
  inFlightMatches: {},
  selectedSkill: null,
  autofillMappings: [],
  unresolvedFields: [],
  coverLang: 'en',
  coverTone: 'Direct & Technical',
  coverLetter: '',
  chatMessages: [],
  loading: false,
  loadingStage: '',
  loadingSec: 0,
  loadingStartedAt: 0,
  loadingTimer: null,
  scanSeq: 0,
  autoScanTimer: null,
  tabDebounceTimer: null,
  error: null,
  statusMsg: null,
  needsAuthTab: false,
};

const el = {
  cvSelect: document.getElementById('cv-select'),
  pageTitle: document.getElementById('page-title'),
  pageUrl: document.getElementById('page-url'),
  scanBtn: document.getElementById('scan-btn'),
  body: document.getElementById('panel-body'),
  stickyFillBtn: document.getElementById('sticky-fill-btn'),
  syncTabBtn: document.getElementById('sync-tab-btn'),
  openAppBtn: document.getElementById('open-app-btn'),
  toggleSettingsBtn: document.getElementById('toggle-settings-btn'),
  settingsDrawer: document.getElementById('settings-drawer'),
  apiOriginInput: document.getElementById('api-origin-input'),
  saveOriginBtn: document.getElementById('save-origin-btn'),
  autoScanToggle: document.getElementById('auto-scan-toggle'),
  importJsonInput: document.getElementById('import-json-input'),
  clearCacheBtn: document.getElementById('clear-cache-btn'),
  settingsStatus: document.getElementById('settings-status'),
  savedScansBox: document.getElementById('saved-scans-box'),
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getActiveResume() {
  return state.resumes.find((r) => r.id === state.activeResumeId) || state.resumes[0] || null;
}

function getCacheKey(normUrl, resumeId) {
  return (normUrl || '') + '::' + (resumeId || '');
}

function startLoading(stageText, startedAtMs) {
  stopLoading();
  state.loading = true;
  state.loadingStage = stageText || 'Analyzing...';
  state.loadingStartedAt = startedAtMs || Date.now();
  state.loadingSec = Math.max(0, Math.floor((Date.now() - state.loadingStartedAt) / 1000));
  state.loadingTimer = setInterval(() => {
    state.loadingSec = Math.max(0, Math.floor((Date.now() - state.loadingStartedAt) / 1000));
    const timerNode = document.getElementById('vp-scan-timer');
    if (timerNode) timerNode.textContent = state.loadingSec + 's';
    el.scanBtn.textContent = 'Scanning ' + state.loadingSec + 's';
  }, 1000);
}

function stopLoading() {
  if (state.loadingTimer) {
    clearInterval(state.loadingTimer);
    state.loadingTimer = null;
  }
  state.loading = false;
  state.loadingStage = '';
  state.loadingSec = 0;
  state.loadingStartedAt = 0;
}

function saveCurrentSessionSnapshot() {
  if (!state.currentNormalizedUrl) return;
  state.sessions[state.currentNormalizedUrl] = {
    pageTitle: el.pageTitle.textContent || '',
    pageUrl: state.currentRawUrl || el.pageUrl.textContent || '',
    isCurrentUrlJob: state.isCurrentUrlJob,
    pageJob: state.pageJob,
    pageFields: state.pageFields,
    matchEvidence: state.matchEvidence,
    instantPreScan: state.instantPreScan,
    cachedScanMeta: state.cachedScanMeta,
    savedToTracker: state.savedToTracker,
    selectedSkill: state.selectedSkill,
    autofillMappings: state.autofillMappings,
    unresolvedFields: state.unresolvedFields,
    coverLang: state.coverLang,
    coverLetter: state.coverLetter,
    chatMessages: state.chatMessages,
    error: state.error,
    statusMsg: state.statusMsg,
  };
}

function normalizeSkillText(input) {
  return String(input || '')
    .replace(/[\\u00AD\\u2010-\\u2014\\u2212]/g, '-')
    .replace(/([A-Za-zÀ-ÿ])\\uFFFD([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/([A-Za-zÀ-ÿ])-\\s+([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/\\s+/g, ' ')
    .toLowerCase();
}

function textHasSkillAlias(haystack, alias) {
  const norm = normalizeSkillText(alias);
  const esc = norm.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/-/g, '[-\\\\s]?');
  const left = norm.startsWith('.') ? '(^|[^a-z0-9+#])' : '(^|[^a-z0-9+#.])';
  const rx = new RegExp(left + esc + '(?=$|[^a-z0-9+#.]|\\\\.(?!\\\\w))', 'i');
  return rx.test(haystack);
}

function computeLocalPreScan(cv, jobText) {
  if (!cv || !jobText) return null;
  const catalog = [
    { label: 'TypeScript', jd: ['typescript'], cv: ['typescript'] },
    { label: 'JavaScript', jd: ['javascript'], cv: ['javascript'] },
    { label: 'React', jd: ['react', 'react.js', 'reactjs'], cv: ['react', 'react.js', 'reactjs'] },
    { label: 'Next.js', jd: ['next.js', 'nextjs'], cv: ['next.js', 'nextjs'] },
    { label: 'Node.js', jd: ['node.js', 'nodejs'], cv: ['node.js', 'nodejs'] },
    { label: 'GraphQL', jd: ['graphql'], cv: ['graphql', 'apollo'] },
    { label: 'REST APIs', jd: ['rest apis', 'rest api', 'restful', 'rest'], cv: ['rest', 'rest apis', 'rest api', 'restful'] },
    { label: 'Event-driven architectures', jd: ['event-driven architectures', 'event-driven architecture', 'event-driven', 'event driven'], cv: ['event-driven', 'event driven', 'kafka', 'rabbitmq', 'sqs', 'sns'] },
    { label: 'Micro Frontends', jd: ['micro frontends', 'micro-frontends', 'microfrontend', 'mfe'], cv: ['micro frontends', 'micro-frontends', 'microfrontend', 'mfe'] },
    { label: 'Microservices', jd: ['microservices', 'micro-services', 'microsserviços'], cv: ['microservices', 'micro-services', 'microsserviços'] },
    { label: 'Serverless', jd: ['serverless'], cv: ['serverless', 'aws lambda', 'lambda'] },
    { label: 'MUI / Material UI', jd: ['mui', 'material ui', 'material-ui'], cv: ['mui', 'material ui', 'material-ui'] },
    { label: 'Ant Design', jd: ['ant design', 'antd'], cv: ['ant design', 'antd'] },
    { label: 'TanStack', jd: ['tanstack', 'tanstack query', 'tanstack table'], cv: ['tanstack', 'tanstack query', 'tanstack table', 'react query'] },
    { label: 'AWS', jd: ['aws', 'amazon web services'], cv: ['aws', 'amazon web services'] },
    { label: 'AWS Lambda', jd: ['aws lambda', 'lambda'], cv: ['aws lambda', 'lambda'] },
    { label: 'DynamoDB', jd: ['dynamodb'], cv: ['dynamodb'] },
    { label: 'PostgreSQL', jd: ['postgresql', 'postgres', 'rds/aurora', 'aurora'], cv: ['postgresql', 'postgres'] },
    { label: 'MongoDB', jd: ['mongodb'], cv: ['mongodb'] },
    { label: 'Redis', jd: ['redis'], cv: ['redis'] },
    { label: 'Docker', jd: ['docker'], cv: ['docker'] },
    { label: 'Kubernetes', jd: ['kubernetes', 'k8s'], cv: ['kubernetes', 'k8s'] },
    { label: 'CI/CD', jd: ['ci/cd', 'ci cd', 'github actions', 'azure devops'], cv: ['ci/cd', 'ci cd', 'github actions', 'azure devops'] },
    { label: 'Jest', jd: ['jest'], cv: ['jest'] },
    { label: 'Playwright', jd: ['playwright'], cv: ['playwright'] },
    { label: 'TDD', jd: ['tdd', 'test-driven development'], cv: ['tdd', 'test-driven development', 'unit testing'] },
    { label: 'AI-assisted development', jd: ['ai-assisted', 'ai assisted', 'claude code', 'github copilot', 'amazon q', 'mcp'], cv: ['ai-assisted', 'ai assisted', 'claude', 'cursor', 'github copilot', 'copilot', 'mcp', 'llm'] },
    { label: 'Tailwind CSS', jd: ['tailwind', 'tailwind css'], cv: ['tailwind', 'tailwind css'] },
    { label: 'NestJS', jd: ['nestjs'], cv: ['nestjs'] },
    { label: 'Express', jd: ['express', 'express.js'], cv: ['express', 'express.js'] },
    { label: 'Python', jd: ['python'], cv: ['python'] },
    { label: 'Go', jd: ['golang', 'go'], cv: ['golang', 'go'] },
    { label: 'Rust', jd: ['rust'], cv: ['rust'] },
    { label: 'Java', jd: ['java'], cv: ['java'] },
    { label: '.NET / C#', jd: ['.net', 'c#', 'asp.net'], cv: ['.net', 'c#', 'asp.net'] },
    { label: 'Kafka', jd: ['kafka'], cv: ['kafka'] },
    { label: 'RabbitMQ', jd: ['rabbitmq'], cv: ['rabbitmq'] },
    { label: 'SQL', jd: ['sql'], cv: ['sql', 'postgresql', 'mysql'] },
  ];
  const skills = Array.isArray(cv.skills) ? cv.skills : [];
  const expText = Array.isArray(cv.experiences)
    ? cv.experiences.map((e) => (e.role || '') + ' ' + (e.bullets || []).join(' ')).join(' ')
    : '';
  const cvBlob = normalizeSkillText(skills.join(' ') + ' ' + (cv.summary || '') + ' ' + expText);
  const jdBlob = normalizeSkillText(jobText);
  const matched = [];
  const missing = [];
  const seen = new Set();
  for (const entry of catalog) {
    if (!entry.jd.some((a) => textHasSkillAlias(jdBlob, a))) continue;
    seen.add(entry.label.toLowerCase());
    if (entry.cv.some((a) => textHasSkillAlias(cvBlob, a))) matched.push(entry.label);
    else missing.push(entry.label);
    if (matched.length + missing.length >= 18) break;
  }
  for (const sk of skills) {
    if (matched.length + missing.length >= 18) break;
    const t = String(sk || '').trim();
    if (t.length < 2 || t.length > 32) continue;
    const low = t.toLowerCase();
    if (seen.has(low) || catalog.some((e) => e.label.toLowerCase() === low || e.jd.includes(low) || e.cv.includes(low))) continue;
    if (textHasSkillAlias(jdBlob, t)) {
      seen.add(low);
      matched.push(t);
    }
  }
  const total = matched.length + missing.length;
  return {
    matchedSkills: matched,
    missingSkills: missing,
    estimatedSkillsPercent: total > 0 ? Math.round((matched.length / total) * 100) : 0,
  };
}

function buildMinimalResumePdfBytes(cv) {
  const safeAscii = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .replace(/[^\\x20-\\x7E]/g, ' ')
      .replace(/([\\\\()])/g, '\\\\$1')
      .trim();

  const lines = [];
  lines.push(safeAscii(cv?.basics?.fullName || 'Candidate'));
  if (cv?.basics?.headline) lines.push(safeAscii(cv.basics.headline));
  lines.push(safeAscii([cv?.basics?.email, cv?.basics?.phone, cv?.basics?.location].filter(Boolean).join(' | ')));
  if (cv?.basics?.linkedin) lines.push('LinkedIn: ' + safeAscii(cv.basics.linkedin));
  lines.push('');
  if (cv?.summary) lines.push('SUMMARY: ' + safeAscii(cv.summary).slice(0, 260));
  if (Array.isArray(cv?.skills) && cv.skills.length) {
    lines.push('SKILLS: ' + safeAscii(cv.skills.slice(0, 20).join(', ')));
  }
  if (Array.isArray(cv?.experiences)) {
    lines.push('EXPERIENCE:');
    for (const exp of cv.experiences.slice(0, 4)) {
      lines.push('- ' + safeAscii(exp.role + ' @ ' + exp.company + ' (' + exp.startDate + ' - ' + (exp.current ? 'Present' : exp.endDate) + ')'));
      for (const b of (exp.bullets || []).slice(0, 3)) {
        lines.push('  * ' + safeAscii(b).slice(0, 120));
      }
    }
  }

  const wrapped = [];
  for (const l of lines) {
    if (!l) { wrapped.push(''); continue; }
    for (let i = 0; i < l.length; i += 88) wrapped.push(l.slice(i, i + 88));
  }

  let stream = 'BT\\n/F1 10 Tf\\n50 760 Td\\n14 TL\\n';
  for (const w of wrapped.slice(0, 48)) {
    stream += '(' + w + ') Tj T*\\n';
  }
  stream += 'ET';

  const objects = [
    '1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n',
    '2 0 obj\\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\\nendobj\\n',
    '3 0 obj\\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\\nendobj\\n',
    '4 0 obj\\n<< /Length ' + stream.length + ' >>\\nstream\\n' + stream + '\\nendstream\\nendobj\\n',
    '5 0 obj\\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\\nendobj\\n',
  ];

  let pdf = '%PDF-1.4\\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += 'xref\\n0 ' + (objects.length + 1) + '\\n0000000000 65535 f \\n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \\n';
  }
  pdf += 'trailer\\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\\nstartxref\\n' + xrefPos + '\\n%%EOF';

  const out = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 0xff;
  return Array.from(out);
}

function detectAtsFromUrl(url) {
  const u = (url || '').toLowerCase();
  if (u.includes('ashbyhq.com')) return 'Ashby';
  if (u.includes('greenhouse.io')) return 'Greenhouse';
  if (u.includes('lever.co')) return 'Lever';
  if (u.includes('gupy.io')) return 'Gupy';
  if (u.includes('linkedin.com')) return 'LinkedIn';
  if (u.includes('myworkdayjobs.com') || u.includes('workday')) return 'Workday';
  return 'Other';
}

function detectLanguage(text) {
  const sample = (text || '').toLowerCase();
  const ptHits = ['requisitos', 'responsabilidades', 'candidatar', 'vaga', 'experiência', 'benefícios', 'clt', 'salário']
    .filter((w) => sample.includes(w)).length;
  return ptHits >= 2 ? 'pt-BR' : 'en';
}

// Exact same deterministic weighted score formula as src/core/scoring.ts
function computeMatchScore(evidence) {
  const skills = evidence.skills || [];
  const reqs = evidence.requirements || [];
  const resps = evidence.responsibilities || [];

  const matchedSkillsCount = skills.filter((s) => s.matched).length;
  const skillsScore = skills.length > 0 ? Math.round((matchedSkillsCount / skills.length) * 100) : 0;

  let reqWeightTotal = 0;
  let reqWeightEarned = 0;
  for (const r of reqs) {
    const w = r.criticality === 'critical' ? 2 : 1;
    reqWeightTotal += w;
    if (r.status === 'met') reqWeightEarned += w;
    else if (r.status === 'partial') reqWeightEarned += w * 0.5;
  }
  const requirementsScore = reqWeightTotal > 0 ? Math.round((reqWeightEarned / reqWeightTotal) * 100) : 0;

  let respEarned = 0;
  for (const r of resps) {
    if (r.status === 'aligned') respEarned += 1;
    else if (r.status === 'partial') respEarned += 0.5;
    else if (r.status === 'missing') respEarned += 0;
    else if (r.aligned) respEarned += 1;
  }
  const responsibilitiesScore = resps.length > 0 ? Math.round((respEarned / resps.length) * 100) : 0;

  const missingCriticalRequirements = reqs
    .filter((r) => r.criticality === 'critical' && r.status === 'missing')
    .map((r) => r.text);

  const overallScore = Math.round(
    0.35 * skillsScore + 0.45 * requirementsScore + 0.2 * responsibilitiesScore
  );

  let verdict = 'Low Fit — Review Gaps';
  let tone = 'rose';
  if (overallScore >= 75 && missingCriticalRequirements.length === 0) {
    verdict = 'Strong Fit — Apply';
    tone = 'emerald';
  } else if (overallScore >= 50) {
    verdict = 'Partial Fit — Tailor CV';
    tone = 'amber';
  }

  return {
    overallScore,
    skillsScore,
    requirementsScore,
    responsibilitiesScore,
    matchedSkillsCount,
    totalSkillsCount: skills.length,
    missingCriticalRequirements,
    verdict,
    tone,
  };
}

function extractCountry(location, isPt) {
  const raw = String(location || '').trim();
  const known = [
    [/\\b(brazil|brasil)\\b/i, isPt ? 'Brasil' : 'Brazil'],
    [/\\b(united states|usa|u\\.s\\.a?\\.)\\b/i, isPt ? 'Estados Unidos' : 'United States'],
    [/\\bportugal\\b/i, 'Portugal'],
    [/\\bcanada\\b/i, isPt ? 'Canadá' : 'Canada'],
    [/\\bargentina\\b/i, 'Argentina'],
    [/\\bcolombia\\b/i, isPt ? 'Colômbia' : 'Colombia'],
    [/\\bm[eé]xico\\b/i, isPt ? 'México' : 'Mexico'],
    [/\\bchile\\b/i, 'Chile'],
    [/\\buruguay|uruguai\\b/i, isPt ? 'Uruguai' : 'Uruguay'],
    [/\\bunited kingdom|\\buk\\b/i, isPt ? 'Reino Unido' : 'United Kingdom'],
  ];
  for (const [rx, label] of known) {
    if (rx.test(raw)) return label;
  }
  if (/\\b(SP|RJ|MG|RS|PR|SC|BA|PE|CE|DF|GO|ES)\\b/.test(raw)) return isPt ? 'Brasil' : 'Brazil';
  const cleaned = raw.replace(/\\([^)]*\\)/g, '').trim();
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - 1] || (isPt ? 'Brasil' : 'Brazil');
}

function matchSelectOption(options, candidates) {
  if (!Array.isArray(options) || options.length === 0) return null;
  const usable = options.filter((o) => !/^-?\\s*(select|selecione|choose|escolha)\\s*-?$/i.test(String(o).trim()));
  const pool = usable.length > 0 ? usable : options;
  const lower = pool.map((o) => String(o).trim().toLowerCase());
  for (const c of candidates) {
    const t = String(c || '').trim().toLowerCase();
    if (!t) continue;
    const exact = lower.findIndex((o) => o === t);
    if (exact >= 0) return pool[exact];
  }
  for (const c of candidates) {
    const t = String(c || '').trim().toLowerCase();
    if (!t) continue;
    const partial = lower.findIndex((o) => o.includes(t) || t.includes(o));
    if (partial >= 0) return pool[partial];
  }
  return null;
}

const LEGACY_TEMPLATE_SALARIES = new Set([
  '',
  'auto',
  'auto (market-calibrated)',
  '$145,000 usd/year',
  '$145,000',
  '$120,000',
  '$120,000 usd/year',
  'r$ 18.000/mês (clt) ou r$ 22.000/mês (pj)',
  'r$ 18.000',
]);

function isUneditedTemplateSalary(raw) {
  return LEGACY_TEMPLATE_SALARIES.has(String(raw || '').trim().toLowerCase());
}

function normalizeValidProfileUrl(raw, expectedKind) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length < 6) return null;
  if (/^(linkedin|github|portfolio|website|n\\/a|none|-)$/i.test(trimmed)) return null;
  if (/\\s/.test(trimmed)) return null;
  const candidate = /^https?:\\/\\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\\.[a-z0-9-]+)+(\\/.*)?$/i.test(trimmed)
      ? 'https://' + trimmed
      : '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname.includes('.')) return null;
    if (expectedKind === 'linkedin') {
      if (!/(^|\\.)linkedin\\.com$/i.test(parsed.hostname) || parsed.pathname.length < 3) return null;
    }
    if (expectedKind === 'github') {
      if (/(^|\\.)github\\.com$/i.test(parsed.hostname) && parsed.pathname.length < 2) return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function runHeuristics(fields, resume, settings, job) {
  const resolved = [];
  const unresolved = [];
  const isPt = job && job.language === 'pt-BR';
  const nameParts = (resume.basics?.fullName || '').trim().split(/\\s+/).filter(Boolean);

  for (const f of fields) {
    const haystack = (f.label + ' ' + f.name + ' ' + f.id + ' ' + f.placeholder).toLowerCase();
    // Never touch spam honeypots (e.g. AssureSoft Drupal "Leave this field blank")
    if (/leave\\s+this\\s+field\\s+blank|honeypot|\\bhp_/.test(haystack)) {
      continue;
    }
    if (f.type === 'textarea') {
      unresolved.push(f);
      continue;
    }
    if (f.type === 'file' || /\\b(resume|curr[ií]culo|cv)\\b/.test(haystack)) {
      const pdfName = resume.sourcePdfName || ((resume.basics?.fullName || 'Candidate').trim().replace(/\\s+/g, '_') + '_CV.pdf');
      resolved.push({ fieldId: f.id, label: f.label || 'Resume / CV', value: pdfName, source: 'file', fieldType: 'file', reasoning: 'Attached active resume PDF' });
      continue;
    }

    let val = null;
    let reasoning = '';
    if (/first.?name|primeiro.?nome/.test(haystack)) {
      val = nameParts[0] || '';
    } else if (/last.?name|sobrenome|surname/.test(haystack)) {
      val = nameParts.slice(1).join(' ') || '';
    } else if (/full.?name|nome.?completo|\\bname\\b|\\bnome\\b/.test(haystack) && !/company|empresa|last|sobrenome/.test(haystack)) {
      val = resume.basics?.fullName || '';
    } else if (f.type === 'email' || /e-?mail/.test(haystack)) {
      val = resume.basics?.email || '';
    } else if (f.type === 'tel' || /phone|telefone|celular|whatsapp/.test(haystack)) {
      val = resume.basics?.phone || '';
    } else if (/linkedin/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.linkedin, 'linkedin');
      if (val) reasoning = 'Verified LinkedIn URL from Resume Basics';
    } else if (/github/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.github, 'github');
      if (val) reasoning = 'Verified GitHub URL from Resume Basics';
    } else if (/portfolio|website|site/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.portfolio, 'any');
      if (val) reasoning = 'Verified Portfolio URL from Resume Basics';
    } else if (/\\bcountry\\b|residence|pa[ií]s|resid[êe]ncia/.test(haystack)) {
      const country = extractCountry(resume.basics?.location, isPt);
      val = f.type === 'select' ? (matchSelectOption(f.options, [country, 'Brazil', 'Brasil']) || country) : country;
      reasoning = 'Extracted Country of Residence from Resume Location';
    } else if (/location|city|cidade|endere/.test(haystack)) {
      val = resume.basics?.location || '';
    } else if (/english|ingl[êe]s/.test(haystack)) {
      const eng = (resume.languages || []).find((l) => /english|ingl[êe]s/i.test(l.name || ''));
      const prof = (eng?.proficiency || 'Fluent / C1').toLowerCase();
      const cands = /native|nativo|c2/.test(prof)
        ? ['C2', 'Fluent', 'Fluente', 'Native', 'C1', 'Advanced']
        : /fluent|fluente|c1/.test(prof)
        ? ['C1', 'Fluent', 'Fluente', 'C2', 'Advanced', 'Avançado']
        : /advanced|avan[çc]ado|b2/.test(prof)
        ? ['C1', 'B2', 'Advanced', 'Avançado']
        : ['B1', 'B2', 'Intermediate', 'Intermediário'];
      val = f.type === 'select' ? matchSelectOption(f.options, cands) : (eng?.proficiency || 'C1');
      reasoning = 'Matched English proficiency from Resume Languages';
    } else if (/clt|pj|contrata|engagement|contract/.test(haystack)) {
      const pref = settings.contractType || 'Both';
      const cands = pref === 'CLT' ? ['CLT', 'EOR'] : pref === 'PJ' ? ['PJ', 'Contractor'] : ['Open', 'Aceito', 'CLT', 'Contractor'];
      val = f.type === 'select' ? matchSelectOption(f.options, cands) : pref;
    } else if (/salary|pretens|remuner|compensation/.test(haystack)) {
      const wantsBrl = /\\bbrl\\b|r\\$|reais|real/.test(haystack);
      const wantsUsd = !wantsBrl && /\\busd\\b|\\$|dollar|d[oó]lar/.test(haystack);
      const wantsMonthly = /month|mensal|\\/m[eê]s|per\\s*month/.test(haystack);
      const hasCustomUsd = !isUneditedTemplateSalary(settings.salaryUsdYearly);
      const hasCustomBrl = !isUneditedTemplateSalary(settings.salaryBrlMonthly);
      if (wantsUsd && hasCustomUsd) {
        if (wantsMonthly) {
          const m = String(settings.salaryUsdYearly || '').replace(/,/g, '').match(/\\d{3,6}/);
          if (m) {
            const rawNum = Number(m[0]);
            const mo = rawNum > 25000 ? Math.round(rawNum / 12 / 100) * 100 : rawNum;
            val = '$' + mo.toLocaleString('en-US') + ' USD/month';
            reasoning = 'Converted your custom Settings USD expectation to Monthly USD';
          }
        } else {
          val = settings.salaryUsdYearly;
          reasoning = 'Matched your custom Settings USD target';
        }
      } else if ((wantsBrl || (isPt && !wantsUsd)) && hasCustomBrl) {
        val = settings.salaryBrlMonthly;
        reasoning = 'Matched your custom Settings BRL/month target';
      } else if (!wantsBrl && !isPt && hasCustomUsd) {
        val = settings.salaryUsdYearly;
        reasoning = 'Matched your custom Settings USD target';
      }
      // If no custom override is locked, leave val=null so Stage 2 AI calibrates realistically (CV × Employer × Location × Role)!
    } else if (/notice|disponibilidade|in[ií]cio|start.?date/.test(haystack)) {
      val = f.type === 'select'
        ? matchSelectOption(f.options, [settings.noticePeriod, '30 dias', '30 days', 'Imediata'])
        : settings.noticePeriod;
    }

    if (val) {
      resolved.push({ fieldId: f.id, label: f.label || f.name, value: val, source: 'heuristic', fieldType: f.type, reasoning });
    } else {
      unresolved.push(f);
    }
  }
  return { resolved, unresolved };
}

async function persistScanCacheEntry(cacheKey, entry) {
  state.scanCache[cacheKey] = entry;
  const keys = Object.keys(state.scanCache);
  if (keys.length > SCAN_CACHE_MAX) {
    keys
      .sort((a, b) => (state.scanCache[a]?.savedAt || 0) - (state.scanCache[b]?.savedAt || 0))
      .slice(0, keys.length - SCAN_CACHE_MAX)
      .forEach((oldKey) => delete state.scanCache[oldKey]);
  }
  await chrome.storage.local.set({ [SCAN_CACHE_KEY]: state.scanCache });
  renderSavedScansList();
}

function renderSavedScansList() {
  if (!el.savedScansBox) return;
  const entries = Object.values(state.scanCache || {})
    .filter((e) => e && e.job && e.evidence)
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  if (entries.length === 0) {
    el.savedScansBox.innerHTML = '<div class="muted">No saved job scans cached yet.</div>';
    return;
  }

  let html = '<div class="muted" style="font-weight:600; margin-bottom:4px;">Cached & Saved Jobs (' + entries.length + ')</div>';
  html += '<div style="display:flex; flex-direction:column; gap:5px;">';
  for (const item of entries.slice(0, 12)) {
    const score = computeMatchScore(item.evidence);
    html += '<div class="saved-item">'
      + '<button type="button" class="saved-item-btn" data-open-url="' + escapeHtml(item.job.url) + '">'
      + '<div style="font-weight:600; font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + escapeHtml(item.job.title) + '</div>'
      + '<div class="muted" style="font-size:10px;">' + escapeHtml(item.job.company) + (item.savedToTracker ? ' · ★ Saved' : '') + '</div>'
      + '</button>'
      + '<strong class="tone-' + score.tone + '" style="font-family:monospace;">' + score.overallScore + '%</strong>'
      + '</div>';
  }
  html += '</div>';
  el.savedScansBox.innerHTML = html;

  el.savedScansBox.querySelectorAll('[data-open-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetUrl = btn.getAttribute('data-open-url');
      if (targetUrl) chrome.tabs.create({ url: targetUrl });
    });
  });
}

async function findOrOpenVagaPilotTab() {
  const originHost = new URL(state.apiOrigin).host;
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((t) => t.id && t.url && t.url.includes(originHost));
  if (existing) return existing;

  const created = await chrome.tabs.create({ url: state.apiOrigin, active: false });
  if (!created?.id) return null;

  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (tabId, info) => {
      if (tabId === created.id && info.status === 'complete') done();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    setTimeout(done, 8000);
  });

  const refreshed = await chrome.tabs.get(created.id).catch(() => null);
  if (refreshed && refreshed.url && refreshed.url.includes(originHost)) {
    return refreshed;
  }
  return null;
}

async function relayViaVagaPilotTab(endpoint, reqBody) {
  const vpTab = await findOrOpenVagaPilotTab();
  if (!vpTab || !vpTab.id) {
    state.needsAuthTab = true;
    throw new Error('Could not find an authenticated VagaPilot tab. Click "Open VagaPilot Tab" below, make sure VagaPilot loads, then retry.');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: vpTab.id },
    args: [endpoint, reqBody],
    func: async (ep, body) => {
      try {
        const response = await fetch('/api/ai/' + ep, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const ct = response.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          return { ok: false, needsSignIn: true, status: response.status };
        }
        const data = await response.json();
        return { ok: response.ok, status: response.status, data };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const outcome = results?.[0]?.result;
  if (!outcome) {
    state.needsAuthTab = true;
    throw new Error('Unable to relay request through the VagaPilot tab. Reload the VagaPilot tab and retry.');
  }
  if (outcome.needsSignIn) {
    state.needsAuthTab = true;
    throw new Error('Your VagaPilot tab needs sign-in. Click "Open VagaPilot Tab" below, wait for VagaPilot to load, then click Analyze Fit again.');
  }
  if (!outcome.ok) {
    throw new Error(outcome.data?.error || outcome.error || 'Request failed (' + outcome.status + ')');
  }
  return outcome.data;
}

async function apiPost(endpoint, payload) {
  state.needsAuthTab = false;
  const reqBody = { ...payload, autoRedact: Boolean(state.settings.lgpdAutoRedact) };

  // Fast path: skip Strategy 1 immediately on AI Studio preview domains where SameSite=Lax blocks cross-origin POST
  if (state.preferTabRelay) {
    return relayViaVagaPilotTab(endpoint, reqBody);
  }

  const url = state.apiOrigin.replace(/\\/+$/, '') + '/api/ai/' + endpoint;
  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Request failed (' + res.status + ')');
      }
      return data;
    }
    // Non-JSON proxy redirect detected: remember tab relay for instant future calls
    state.preferTabRelay = true;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
      throw err;
    }
  }

  return relayViaVagaPilotTab(endpoint, reqBody);
}

async function readActiveTabDom() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !tab.url || !/^https?:\\/\\//.test(tab.url)) {
    throw new Error('Open a real job posting webpage first (Ashby, Breezy, Greenhouse, Lever, Gupy, or Hiring.cafe).');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const docTitle = document.title || '';
      const metaSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '';

      // Prefer ATS-specific job description container first, then semantic main container
      const mainContainer =
        document.querySelector(
          '#grnhse_app, .job-post-content, .job-description, [data-testid="job-description"], .ashby-job-posting-brief-description, .posting-page, main, article, [role="main"], #content'
        ) || document.body;

      // Pick the real job role heading, skipping generic wrapper headings like "Details" on AssureSoft/Drupal
      const isGenericHeading = (t) => {
        const clean = String(t || '').trim();
        if (!clean || clean.length < 3 || clean.length > 110) return true;
        if (/^(details(\\s*\\|.*)?|careers|jobs|open positions|job details|apply|apply now|overview|description|about us)$/i.test(clean)) return true;
        if (metaSite && clean.toLowerCase() === metaSite.trim().toLowerCase()) return true;
        return false;
      };
      const headingCandidates = Array.from(
        (mainContainer || document).querySelectorAll('h1, h2')
      )
        .map((n) => (n.textContent || '').replace(/\\s+/g, ' ').trim())
        .filter((t) => !isGenericHeading(t));
      const fallbackH1 = document.querySelector('h1')?.textContent?.trim() || '';
      const title = headingCandidates[0] || (!isGenericHeading(fallbackH1) ? fallbackH1 : '') || docTitle || 'Job Posting';

      // Extract clean job posting text while stripping form/select/nav/footer bloat so Nice-to-Have sections never get truncated
      const SKIP_TAGS = new Set(['FORM', 'SELECT', 'OPTION', 'NAV', 'FOOTER', 'HEADER', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);
      const BLOCK_TAGS = new Set(['P', 'LI', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'SECTION', 'ARTICLE', 'TR', 'UL', 'OL']);
      const parts = [];
      const walkJobText = (node) => {
        if (!node) return;
        if (node.nodeType === 3) {
          const v = (node.nodeValue || '').replace(/\\s+/g, ' ');
          if (v.trim()) parts.push(v);
          return;
        }
        if (node.nodeType !== 1) return;
        const tag = node.tagName;
        if (SKIP_TAGS.has(tag)) return;
        if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return;
        try {
          const st = window.getComputedStyle(node);
          if (st.display === 'none' || st.visibility === 'hidden') return;
        } catch {
          // Ignore computed style failure
        }
        const isBlock = BLOCK_TAGS.has(tag);
        if (isBlock) parts.push('\\n');
        for (let child = node.firstChild; child; child = child.nextSibling) {
          walkJobText(child);
        }
        if (isBlock) parts.push('\\n');
      };
      walkJobText(mainContainer || document.body);
      let rawText = parts
        .join('')
        .replace(/\\r/g, '')
        .replace(/[ \\t]+\\n/g, '\\n')
        .replace(/\\n[ \\t]+/g, '\\n')
        .replace(/\\n{3,}/g, '\\n\\n')
        .trim();
      if (rawText.length < 120) {
        rawText = (mainContainer?.innerText || document.body?.innerText || '')
          .replace(/\\r/g, '')
          .replace(/\\n{3,}/g, '\\n\\n')
          .trim();
      }
      rawText = rawText.slice(0, 14000);

      const fields = [];
      const nodes = document.querySelectorAll('input, textarea, select, [role="combobox"]');
      let idx = 0;
      const seenNodes = new Set();
      nodes.forEach((node) => {
        if (seenNodes.has(node)) return;
        seenNodes.add(node);
        const tag = node.tagName.toLowerCase();
        const rawType = tag === 'input' ? (node.getAttribute('type') || 'text').toLowerCase() : tag;
        const role = (node.getAttribute('role') || '').toLowerCase();
        const isFile = rawType === 'file';
        const isCombobox = role === 'combobox' && tag !== 'select';

        if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'search'].includes(rawType)) return;
        // Skip image-only upload inputs (avatars), but KEEP hidden/styled <input type="file"> for CV dropzones!
        if (isFile) {
          const accept = (node.getAttribute('accept') || '').toLowerCase();
          if (accept && accept.includes('image/') && !accept.includes('pdf') && !accept.includes('doc')) return;
        } else {
          const style = window.getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden') return;
        }

        idx += 1;
        const vpId = node.getAttribute('data-vagapilot-id') || ('vp-field-' + idx);
        node.setAttribute('data-vagapilot-id', vpId);

        let label = '';
        if (node.id) {
          const lEl = document.querySelector('label[for="' + CSS.escape(node.id) + '"]');
          if (lEl) label = lEl.textContent.trim();
        }
        if (!label) {
          const labelledBy = node.getAttribute('aria-labelledby');
          if (labelledBy) {
            const lbEl = document.getElementById(labelledBy);
            if (lbEl) label = lbEl.textContent.trim();
          }
        }
        if (!label) {
          const parentLabel = node.closest('label');
          if (parentLabel) label = parentLabel.textContent.trim();
        }
        if (!label) {
          const wrapper = node.closest('.form-item, .field, .field-wrapper, [class*="field"]');
          const wLabel = wrapper?.querySelector('label, legend');
          if (wLabel) label = wLabel.textContent.trim();
        }
        if (!label) {
          label = node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.getAttribute('name') || (isFile ? 'Resume / CV Upload' : 'Field ' + idx);
        }

        const options = tag === 'select'
          ? Array.from(node.options).map((o) => o.text.trim()).filter(Boolean)
          : undefined;

        fields.push({
          id: vpId,
          name: node.getAttribute('name') || vpId,
          label: label.replace(/\\s+/g, ' ').slice(0, 160),
          type: isFile ? 'file' : tag === 'textarea' ? 'textarea' : (tag === 'select' || isCombobox) ? 'select' : rawType,
          isCombobox,
          required: node.hasAttribute('required') || node.getAttribute('aria-required') === 'true',
          placeholder: node.getAttribute('placeholder') || '',
          options,
        });
      });

      return { title, docTitle, metaSite, rawText, fields, href: window.location.href };
    },
  });

  const data = results?.[0]?.result;
  if (!data || !data.rawText || data.rawText.length < 40) {
    throw new Error('Could not extract job text from this tab yet. Wait for the page to finish loading and click Analyze Fit.');
  }

  let company = data.metaSite;
  if (!company && data.docTitle && data.docTitle.includes('@')) {
    company = data.docTitle.split('@').pop().trim();
  }
  if (!company) {
    const u = new URL(data.href);
    const seg = u.pathname.split('/').filter(Boolean)[0];
    if (/ashbyhq\\.com|greenhouse\\.io|lever\\.co/i.test(u.hostname) && seg) {
      company = seg.replace(/[-_]+/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase());
    } else {
      company = u.hostname.replace(/^(www|jobs|boards)\\./, '').split('.')[0] || 'Company';
    }
  }

  const language = detectLanguage(data.rawText);
  const normUrl = normalizeJobUrl(data.href);
  const pageJob = {
    id: 'job-' + normUrl,
    title: data.title,
    company,
    location: 'Detected from live page',
    salary: 'Not specified',
    atsType: detectAtsFromUrl(data.href),
    language,
    url: normUrl,
    description: data.rawText,
  };

  const cv = getActiveResume();
  const preScan = computeLocalPreScan(cv, data.rawText);
  const heur = cv ? runHeuristics(data.fields || [], cv, state.settings, pageJob) : { resolved: [], unresolved: [] };

  // Only update live visible state if this tab is still the focused normalized URL
  if (!state.currentNormalizedUrl || state.currentNormalizedUrl === normUrl) {
    state.currentNormalizedUrl = normUrl;
    state.currentRawUrl = data.href;
    state.pageJob = pageJob;
    state.pageFields = data.fields || [];
    state.coverLang = language;
    state.instantPreScan = preScan;
    state.autofillMappings = heur.resolved;
    state.unresolvedFields = heur.unresolved;
    el.pageTitle.textContent = pageJob.title + (company ? ' @ ' + company : '');
    el.pageUrl.textContent = data.href;
    saveCurrentSessionSnapshot();
  }

  return { tab, normUrl, pageJob, pageFields: data.fields || [], preScan, heur };
}

async function fillFieldsOnActiveTab(mappings, cv) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('No active browser tab found.');

  const hasFileMapping = mappings.some((m) => m.source === 'file' || m.fieldType === 'file');
  const pdfByteArray = hasFileMapping && cv ? buildMinimalResumePdfBytes(cv) : null;

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [mappings, pdfByteArray],
    func: async (items, pdfBytes) => {
      let filledCount = 0;
      const inputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      const textareaSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      const selectSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;

      for (const m of items) {
        const node = document.querySelector('[data-vagapilot-id="' + CSS.escape(m.fieldId) + '"]');
        if (!node || !m.value) continue;
        const tag = node.tagName.toLowerCase();
        const type = tag === 'input' ? (node.getAttribute('type') || 'text').toLowerCase() : tag;
        const role = (node.getAttribute('role') || '').toLowerCase();

        if (type === 'file') {
          if (Array.isArray(pdfBytes) && pdfBytes.length > 0) {
            try {
              const fileName = String(m.value).toLowerCase().endsWith('.pdf') ? m.value : (m.value + '.pdf');
              const file = new File([new Uint8Array(pdfBytes)], fileName, { type: 'application/pdf' });
              const dt = new DataTransfer();
              dt.items.add(file);
              node.files = dt.files;
              node.dispatchEvent(new Event('input', { bubbles: true }));
              node.dispatchEvent(new Event('change', { bubbles: true }));
              const dropTarget = node.closest('[class*="upload"], [class*="file"], [class*="drop"], .form-managed-file, .field') || node.parentElement;
              if (dropTarget) {
                dropTarget.style.outline = '2px solid #10b981';
                dropTarget.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
              }
              filledCount += 1;
            } catch {
              // Ignore browser-restricted file inputs
            }
          }
          continue;
        }

        if (tag === 'select') {
          const target = String(m.value).trim().toLowerCase();
          const opts = Array.from(node.options);
          const matchOpt =
            opts.find((o) => o.text.trim().toLowerCase() === target || o.value.trim().toLowerCase() === target) ||
            opts.find((o) => o.text.trim().toLowerCase().includes(target) || (target.length > 2 && target.includes(o.text.trim().toLowerCase()) && !/select|selecione/i.test(o.text)));
          if (matchOpt) {
            if (selectSetter) selectSetter.call(node, matchOpt.value);
            else node.value = matchOpt.value;
            node.dispatchEvent(new Event('input', { bubbles: true }));
            node.dispatchEvent(new Event('change', { bubbles: true }));
            node.style.outline = '2px solid #10b981';
            node.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
            filledCount += 1;
          }
          continue;
        }

        if (role === 'combobox') {
          node.focus();
          if (tag === 'input' && inputSetter) {
            inputSetter.call(node, m.value);
            node.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            node.click();
          }
          await new Promise((r) => setTimeout(r, 140));
          const target = String(m.value).trim().toLowerCase();
          const listboxOpts = Array.from(document.querySelectorAll('[role="option"], [class*="option"]'));
          const hit = listboxOpts.find((o) => {
            const txt = (o.textContent || '').trim().toLowerCase();
            return txt === target || txt.includes(target);
          });
          if (hit) hit.click();
          node.style.outline = '2px solid #10b981';
          node.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
          filledCount += 1;
          continue;
        }

        if (tag === 'textarea' && textareaSetter) {
          textareaSetter.call(node, m.value);
          node.dispatchEvent(new Event('input', { bubbles: true }));
          node.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (tag === 'input' && inputSetter) {
          inputSetter.call(node, m.value);
          node.dispatchEvent(new Event('input', { bubbles: true }));
          node.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          node.value = m.value;
          node.dispatchEvent(new Event('input', { bubbles: true }));
        }

        // Human-in-the-loop green highlight — NEVER submits automatically
        node.style.outline = '2px solid #10b981';
        node.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
        filledCount += 1;
      }
      return filledCount;
    },
  });

  return results?.[0]?.result || 0;
}

async function syncFromOpenVagaPilotTab() {
  state.error = null;
  state.statusMsg = null;
  try {
    const originHost = new URL(state.apiOrigin).host;
    const tabs = await chrome.tabs.query({});
    const vpTab = tabs.find((t) => t.url && t.url.includes(originHost));
    if (!vpTab || !vpTab.id) {
      throw new Error('Open your VagaPilot web tab first, then click "Sync CVs".');
    }

    const res = await chrome.scripting.executeScript({
      target: { tabId: vpTab.id },
      func: () => ({
        resumes: localStorage.getItem('vagapilot_v1_resumes'),
        activeResumeId:
          localStorage.getItem('vagapilot_v1_active_resume_id') ||
          localStorage.getItem('vagapilot_v1_active_resume'),
        settings: localStorage.getItem('vagapilot_v1_settings'),
      }),
    });

    const data = res?.[0]?.result;
    const parsedResumes = data?.resumes ? JSON.parse(data.resumes) : [];
    if (!Array.isArray(parsedResumes) || parsedResumes.length === 0) {
      throw new Error('No saved CVs found in the open VagaPilot tab yet.');
    }

    let parsedActiveId = '';
    try {
      parsedActiveId = data.activeResumeId ? JSON.parse(data.activeResumeId) : '';
    } catch {
      parsedActiveId = String(data.activeResumeId || '');
    }

    state.resumes = parsedResumes;
    state.activeResumeId = parsedActiveId || parsedResumes[0].id;
    if (data.settings) {
      state.settings = { ...state.settings, ...JSON.parse(data.settings) };
    }

    await chrome.storage.local.set({
      vp_resumes: state.resumes,
      vp_activeResumeId: state.activeResumeId,
      vp_settings: state.settings,
    });

    renderCvSelect();
    state.statusMsg = 'Synced ' + state.resumes.length + ' CV(s) from your VagaPilot tab.';
    render();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Sync failed.';
    render();
  }
}

async function handleSaveJobToTracker() {
  if (!state.pageJob || !state.matchEvidence) return;
  const cv = getActiveResume();
  const normUrl = normalizeJobUrl(state.pageJob.url || state.currentRawUrl);
  const cacheKey = getCacheKey(normUrl, cv?.id || '');
  const score = computeMatchScore(state.matchEvidence);

  // 1. Mark saved inside local extension cache so revisiting this URL shows ★ Saved
  state.savedToTracker = true;
  await persistScanCacheEntry(cacheKey, {
    job: state.pageJob,
    evidence: state.matchEvidence,
    savedAt: Date.now(),
    savedToTracker: true,
  });

  // 2. Also push into the open VagaPilot Web App Tracker (localStorage.vagapilot_v1_jobs) if open
  try {
    const originHost = new URL(state.apiOrigin).host;
    const tabs = await chrome.tabs.query({});
    const vpTab = tabs.find((t) => t.id && t.url && t.url.includes(originHost));
    if (vpTab && vpTab.id) {
      const trackedJob = {
        id: 'ext-job-' + Date.now(),
        title: state.pageJob.title,
        company: state.pageJob.company,
        location: state.pageJob.location || 'Remote',
        salary: state.pageJob.salary || 'Not specified',
        atsType: state.pageJob.atsType || 'Other',
        language: state.pageJob.language || 'en',
        url: normUrl,
        description: state.pageJob.description || '',
        stage: 'Bookmarked',
        matchScore: score.overallScore,
        resumeIdUsed: cv?.id || '',
        resumeLabelUsed: cv?.sourcePdfName || cv?.label || '',
        createdAt: new Date().toISOString(),
        notes: 'Saved from VagaPilot Chrome Side Panel (' + score.overallScore + '% match).',
        matchEvidence: state.matchEvidence,
      };
      await chrome.scripting.executeScript({
        target: { tabId: vpTab.id },
        args: [trackedJob],
        func: (newJob) => {
          const key = 'vagapilot_v1_tracked_jobs';
          const existing = JSON.parse(localStorage.getItem(key) || '[]');
          const idx = existing.findIndex((j) => j.url && newJob.url && j.url === newJob.url);
          if (idx >= 0) {
            existing[idx] = { ...existing[idx], matchScore: newJob.matchScore, matchEvidence: newJob.matchEvidence };
          } else {
            existing.unshift(newJob);
          }
          localStorage.setItem(key, JSON.stringify(existing));
          window.postMessage({ type: 'VP_EXTENSION_JOB_SAVED', job: newJob }, window.location.origin);
        },
      });
      state.statusMsg = 'Saved to VagaPilot Job Tracker & cached locally.';
    } else {
      state.statusMsg = 'Saved locally in extension cache (open VagaPilot Web App to sync to Tracker).';
    }
  } catch {
    state.statusMsg = 'Saved locally in extension cache.';
  }
  render();
}

async function handleAnalyzeMatch(forceRefresh = false, mode = 'fast') {
  const cv = getActiveResume();
  if (!cv) {
    state.error = 'No CV loaded. Click "Sync CVs" or import your VagaPilot JSON backup in Config.';
    render();
    return;
  }

  state.error = null;
  state.statusMsg = null;
  state.activeTab = 'match';
  const startedAt = Date.now();
  startLoading(mode === 'deep' ? 'Running Deep Audit (Gemini 4 Hydrogen)...' : 'Reading live job description...', startedAt);
  render();

  let targetNormUrl = state.currentNormalizedUrl;
  let cacheKey = '';
  try {
    const domRes = await readActiveTabDom();
    targetNormUrl = domRes.normUrl;
    cacheKey = getCacheKey(targetNormUrl, cv.id);

    // 1. Instant 0ms cache hit unless explicitly clicking Re-scan or Deep Audit
    if (!forceRefresh && mode !== 'deep' && state.scanCache[cacheKey]) {
      const hit = state.scanCache[cacheKey];
      if (state.currentNormalizedUrl === targetNormUrl) {
        state.matchEvidence = hit.evidence;
        state.savedToTracker = Boolean(hit.savedToTracker);
        state.cachedScanMeta = { cached: true, savedAt: hit.savedAt };
        state.selectedSkill = null;
        stopLoading();
        saveCurrentSessionSnapshot();
        render();
      }
      return;
    }

    // 2. If this exact (URL + CV) is already scanning in the background, just attach to its timer!
    if (!forceRefresh && mode !== 'deep' && state.inFlightMatches[cacheKey]) {
      if (state.currentNormalizedUrl === targetNormUrl) {
        startLoading('Match analysis in progress...', state.inFlightMatches[cacheKey].startedAt);
        render();
      }
      return;
    }

    // 3. Render instant 0ms local pre-scan immediately while Gemini runs
    if (state.currentNormalizedUrl === targetNormUrl) {
      state.loadingStage = mode === 'deep'
        ? 'Running Deep Audit with Gemini 4 Hydrogen...'
        : 'Running fast reasoning match (~5s)...';
      render();
    }

    const jobSnapshot = domRes.pageJob;
    const inflightRecord = { startedAt, normUrl: targetNormUrl };
    state.inFlightMatches[cacheKey] = inflightRecord;

    const evidence = await apiPost('match', {
      resume: cv,
      job: jobSnapshot,
      forceRefresh: Boolean(forceRefresh || mode === 'deep'),
      mode,
    });

    delete state.inFlightMatches[cacheKey];

    const savedMeta = {
      cached: Boolean(evidence.cached),
      elapsedMs: evidence.elapsedMs || Date.now() - startedAt,
      savedAt: Date.now(),
    };
    const isSaved = Boolean(state.scanCache[cacheKey]?.savedToTracker);

    // ALWAYS persist to scanCache & per-URL session — even if user switched to another tab!
    await persistScanCacheEntry(cacheKey, {
      job: jobSnapshot,
      evidence,
      savedAt: Date.now(),
      savedToTracker: isSaved,
    });

    if (state.sessions[targetNormUrl]) {
      state.sessions[targetNormUrl].matchEvidence = evidence;
      state.sessions[targetNormUrl].cachedScanMeta = savedMeta;
      state.sessions[targetNormUrl].savedToTracker = isSaved;
      state.sessions[targetNormUrl].error = null;
    }

    if (state.currentNormalizedUrl === targetNormUrl) {
      state.matchEvidence = evidence;
      state.selectedSkill = null;
      state.cachedScanMeta = savedMeta;
      state.savedToTracker = isSaved;
      stopLoading();
      saveCurrentSessionSnapshot();
      render();
    }
  } catch (err) {
    if (cacheKey) delete state.inFlightMatches[cacheKey];
    const errMsg = err instanceof Error ? err.message : 'Match analysis failed.';
    if (state.sessions[targetNormUrl]) {
      state.sessions[targetNormUrl].error = errMsg;
    }
    if (state.currentNormalizedUrl === targetNormUrl) {
      state.error = errMsg;
      stopLoading();
      render();
    }
  }
}

async function handleResolveAiFields(silentInject = false) {
  const cv = getActiveResume();
  const targetUrl = state.currentNormalizedUrl;
  if (!cv || !state.pageJob || state.unresolvedFields.length === 0) return [];
  state.error = null;
  startLoading('Resolving dropdowns & screening questions (Flash-Lite)...');
  render();
  try {
    const fieldsToResolve = state.unresolvedFields.slice();
    const res = await apiPost('autofill', {
      resume: cv,
      job: state.pageJob,
      settings: state.settings,
      fields: fieldsToResolve,
    });
    const fieldMap = new Map(fieldsToResolve.map((f) => [f.id, f]));
    const aiMapped = (res.mappings || []).map((m) => ({
      fieldId: m.fieldId,
      label: fieldMap.get(m.fieldId)?.label || m.fieldId,
      value: m.value,
      source: 'ai',
      fieldType: fieldMap.get(m.fieldId)?.type || 'text',
      reasoning: m.reasoning || '',
    }));
    if (state.currentNormalizedUrl === targetUrl) {
      state.autofillMappings = [
        ...state.autofillMappings.filter((m) => m.source !== 'ai'),
        ...aiMapped,
      ];
      if (silentInject && aiMapped.length > 0) {
        await fillFieldsOnActiveTab(aiMapped, cv);
      }
      saveCurrentSessionSnapshot();
    }
    return aiMapped;
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'AI autofill resolution failed.';
    }
    return [];
  } finally {
    if (state.currentNormalizedUrl === targetUrl) {
      stopLoading();
      render();
    }
  }
}

async function handleFillApplication() {
  const cv = getActiveResume();
  if (!cv) {
    state.error = 'No CV loaded. Click "Sync CVs" first.';
    render();
    return;
  }
  const targetUrl = state.currentNormalizedUrl;
  state.activeTab = 'autofill';
  state.error = null;
  state.statusMsg = null;
  startLoading('Scanning inputs, selects & CV upload widgets...');
  render();

  try {
    const domRes = await readActiveTabDom();
    if (state.currentNormalizedUrl !== domRes.normUrl) return;
    if (state.pageFields.length === 0) {
      state.statusMsg = 'No form inputs detected on this view. Switch to the "Application" tab on the job page, then click Fill Application for Me again.';
      stopLoading();
      render();
      return;
    }

    // Step 1 (0ms): Inject all heuristic inputs, selects, Country (Residence), AND <input type="file"> CV PDF immediately!
    let filledNow = await fillFieldsOnActiveTab(state.autofillMappings, cv);

    // Step 2: Automatically resolve any remaining dropdowns / screening questions via fast Flash-Lite & inject them too!
    if (state.unresolvedFields.length > 0) {
      state.loadingStage = 'Resolving ' + state.unresolvedFields.length + ' dropdown/screening field(s) with AI...';
      render();
      const aiMapped = await handleResolveAiFields(false);
      if (aiMapped.length > 0 && state.currentNormalizedUrl === domRes.normUrl) {
        filledNow += await fillFieldsOnActiveTab(aiMapped, cv);
      }
    }

    if (state.currentNormalizedUrl === domRes.normUrl) {
      state.statusMsg = 'Filled & highlighted ' + filledNow + ' field(s) in green (including selects & CV upload). Review before submitting.';
      saveCurrentSessionSnapshot();
    }
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'Autofill failed.';
    }
  } finally {
    if (state.currentNormalizedUrl === targetUrl) {
      stopLoading();
      render();
    }
  }
}

async function handleGenerateCover() {
  const cv = getActiveResume();
  if (!cv) {
    state.error = 'No CV loaded. Click "Sync CVs" first.';
    render();
    return;
  }
  const targetUrl = state.currentNormalizedUrl;
  state.error = null;
  startLoading('Writing short, human cover note (95–135w)...');
  render();
  try {
    if (!state.pageJob) await readActiveTabDom();
    const jobSnap = state.pageJob;
    const res = await apiPost('cover-letter', {
      resume: cv,
      job: jobSnap,
      language: state.coverLang,
      tone: state.coverTone,
    });
    const letter = res.letter || '';
    if (state.sessions[targetUrl]) state.sessions[targetUrl].coverLetter = letter;
    if (state.currentNormalizedUrl === targetUrl) {
      state.coverLetter = letter;
      saveCurrentSessionSnapshot();
    }
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'Cover letter generation failed.';
    }
  } finally {
    if (state.currentNormalizedUrl === targetUrl) {
      stopLoading();
      render();
    }
  }
}

async function handleSendChat(text) {
  const cv = getActiveResume();
  const msg = (text || '').trim();
  if (!cv || !msg) return;
  state.error = null;
  state.chatMessages.push({ role: 'user', content: msg });
  startLoading('Thinking...');
  render();
  try {
    if (!state.pageJob) await readActiveTabDom();
    const res = await apiPost('chat', {
      resume: cv,
      job: state.pageJob,
      settings: state.settings,
      history: state.chatMessages,
      message: msg,
    });
    state.chatMessages.push({ role: 'assistant', content: res.reply || '' });
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Chat failed.';
  } finally {
    stopLoading();
    render();
  }
}

function renderCvSelect() {
  el.cvSelect.innerHTML = '';
  if (state.resumes.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No CV loaded — click Sync CVs';
    el.cvSelect.appendChild(opt);
    return;
  }
  for (const cv of state.resumes) {
    const opt = document.createElement('option');
    opt.value = cv.id;
    opt.textContent = cv.sourcePdfName || cv.label || cv.basics?.fullName || 'Resume';
    if (cv.id === state.activeResumeId) opt.selected = true;
    el.cvSelect.appendChild(opt);
  }
}

function render() {
  el.scanBtn.disabled = state.loading;
  el.scanBtn.textContent = state.loading
    ? 'Scanning ' + state.loadingSec + 's'
    : state.matchEvidence
    ? 'Re-scan'
    : 'Analyze Fit';
  el.stickyFillBtn.disabled = state.loading;

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  let html = '';

  if (state.error) {
    html += '<div class="alert alert-error"><div>' + escapeHtml(state.error) + '</div>';
    if (state.needsAuthTab) {
      html += '<button id="reauth-open-btn" class="btn-primary" type="button">Open VagaPilot Tab to Activate Session</button>';
    }
    html += '</div>';
  }

  if (state.statusMsg) {
    html += '<div class="alert alert-info">' + escapeHtml(state.statusMsg) + '</div>';
  }

  if (state.loading) {
    html += '<div class="scan-card">'
      + '<div class="spinner"></div>'
      + '<div style="min-width:0; flex:1;">'
      + '<div style="font-weight:700; font-size:12px; color:#f4f4f5;" id="vp-scan-stage">' + escapeHtml(state.loadingStage || 'Scanning job page...') + '</div>'
      + '<div class="muted">'
      + (/hydrogen/i.test(state.loadingStage || '') ? 'Gemini 4 Hydrogen (deep audit)' : 'Gemini 3.1 Flash-Lite (fast reasoning)')
      + ' · <span id="vp-scan-timer">' + state.loadingSec + 's</span></div>'
      + '</div></div>';
    if (state.activeTab === 'match' && state.instantPreScan && (state.instantPreScan.matchedSkills.length + state.instantPreScan.missingSkills.length > 0)) {
      html += '<div class="card">'
        + '<div class="row" style="justify-content:space-between;"><strong>Instant Stack Preview (0ms)</strong>'
        + '<span class="tone-emerald" style="font-family:monospace;">~' + state.instantPreScan.estimatedSkillsPercent + '% stack</span></div>'
        + '<div class="pills">'
        + state.instantPreScan.matchedSkills.map((sk) => '<span class="pill pill-hit">✓ ' + escapeHtml(sk) + '</span>').join('')
        + state.instantPreScan.missingSkills.map((sk) => '<span class="pill pill-miss">✕ ' + escapeHtml(sk) + '</span>').join('')
        + '</div></div>';
    }
  }

  if (state.activeTab === 'match') {
    if (!state.matchEvidence && !state.loading) {
      const cv = getActiveResume();
      html += '<div class="card">'
        + '<div style="font-weight:700; font-size:13px;">'
        + (state.isCurrentUrlJob ? 'Ready to score this job posting' : 'Not a recognized job application page')
        + '</div>'
        + '<div class="muted">Active CV: <strong>' + escapeHtml(cv ? (cv.sourcePdfName || cv.label) : 'None loaded') + '</strong></div>'
        + '<div class="muted">'
        + (state.isCurrentUrlJob
          ? 'Click <strong>Analyze Fit</strong> above to extract evidence with Gemini 4 Hydrogen (35% Skills, 45% Requirements [critical 2x], 20% Responsibilities).'
          : 'VagaPilot automatically hides on non-job sites like WhatsApp. If this is a custom company career page, click <strong>Analyze Fit</strong> to scan it manually.')
        + '</div>'
        + '</div>';
    } else if (state.matchEvidence) {
      const s = computeMatchScore(state.matchEvidence);
      const bars = [
        { label: 'Skills (35%)', value: s.skillsScore },
        { label: 'Requirements (45%)', value: s.requirementsScore },
        { label: 'Responsibilities (20%)', value: s.responsibilitiesScore },
      ];

      let metaTag = '';
      if (state.cachedScanMeta?.cached) {
        metaTag = '<span class="cache-pill">⚡ Instant saved scan</span>';
      } else if (state.cachedScanMeta?.elapsedMs) {
        metaTag = '<span class="cache-pill">Scanned in ' + (state.cachedScanMeta.elapsedMs / 1000).toFixed(1) + 's</span>';
      }

      html += '<div class="card">'
        + '<div class="score-row">'
        + '<div><div class="row"><span class="muted">Overall Match</span>' + metaTag + '</div>'
        + '<div class="score-big tone-' + s.tone + '" style="margin-top:4px;">' + s.overallScore + '%</div></div>'
        + '<span class="verdict-badge tone-' + s.tone + '">' + escapeHtml(s.verdict) + '</span>'
        + '</div>';

      if (s.missingCriticalRequirements.length > 0) {
        html += '<div class="critical-box">'
          + '<div class="critical-box-title">✕ Missing Critical Must-Haves (' + s.missingCriticalRequirements.length + ')</div>'
          + '<ul>'
          + s.missingCriticalRequirements.map((t) => '<li>' + escapeHtml(t) + '</li>').join('')
          + '</ul></div>';
      }

      for (const b of bars) {
        const barTone = b.value >= 75 ? 'emerald' : b.value >= 50 ? 'amber' : 'rose';
        html += '<div class="bar-wrap">'
          + '<div class="bar-head"><span>' + b.label + '</span><span>' + b.value + '%</span></div>'
          + '<div class="bar-track"><div class="bar-fill bg-' + barTone + '" style="width:' + b.value + '%"></div></div>'
          + '</div>';
      }

      html += '<div class="row" style="gap:6px;">'
        + '<button id="save-job-btn" type="button" class="btn-outline-emerald" style="flex:1;">'
        + (state.savedToTracker ? '★ Saved to Tracker (Cached)' : 'Save Job to Tracker')
        + '</button>'
        + (state.matchEvidence.tier === 'deep'
          ? '<span class="cache-pill" style="padding:5px 8px;">Hydrogen Deep</span>'
          : '<button id="deep-audit-btn" type="button" class="btn-secondary" style="font-size:10px;padding:6px 8px;">Deep Audit (Hydrogen)</button>')
        + '</div>';

      if (state.matchEvidence.summaryAdvice) {
        html += '<div class="muted" style="border-top:1px solid #27272a; padding-top:8px; color:#d4d4d8;">'
          + escapeHtml(state.matchEvidence.summaryAdvice) + '</div>';
      }
      html += '</div>';

      // Skills Pills
      html += '<div class="card">'
        + '<div class="row" style="justify-content:space-between;">'
        + '<strong>Matched Skills</strong>'
        + '<span class="muted">' + s.matchedSkillsCount + '/' + s.totalSkillsCount + '</span>'
        + '</div><div class="pills">';
      (state.matchEvidence.skills || []).forEach((sk, idx) => {
        html += '<button type="button" class="pill ' + (sk.matched ? 'pill-hit' : 'pill-miss') + '" data-skill-idx="' + idx + '">'
          + (sk.matched ? '✓ ' : '✕ ') + escapeHtml(sk.name) + '</button>';
      });
      html += '</div>';
      if (state.selectedSkill) {
        html += '<div class="req-item"><strong>' + escapeHtml(state.selectedSkill.name) + '</strong>'
          + '<span class="muted">' + escapeHtml(state.selectedSkill.matched ? (state.selectedSkill.evidence || 'Evidenced in your active CV.') : 'Missing from your active CV.') + '</span></div>';
      }
      html += '</div>';

      // Requirements
      html += '<div class="card"><strong>Requirements Checklist</strong>';
      for (const r of (state.matchEvidence.requirements || [])) {
        const stTone = r.status === 'met' ? 'tone-emerald' : r.status === 'partial' ? 'tone-amber' : 'tone-rose';
        html += '<div class="req-item">'
          + '<div class="req-top"><span>' + escapeHtml(r.text) + '</span>'
          + '<span class="row">'
          + (r.criticality === 'critical' ? '<span class="tag-critical">Critical</span>' : '')
          + '<strong class="' + stTone + '" style="text-transform:uppercase;font-size:10px;">' + escapeHtml(r.status) + '</strong>'
          + '</span></div>'
          + '<div class="muted">' + escapeHtml(r.reason) + '</div>'
          + '</div>';
      }
      html += '</div>';

      // Responsibilities Checklist (aligned / partial / missing)
      const resps = state.matchEvidence.responsibilities || [];
      if (resps.length > 0) {
        html += '<div class="card"><strong>Responsibilities Alignment</strong>';
        for (const rp of resps) {
          const st = rp.status || (rp.aligned ? 'aligned' : 'missing');
          const stTone = st === 'aligned' ? 'tone-emerald' : st === 'partial' ? 'tone-amber' : 'tone-rose';
          html += '<div class="req-item">'
            + '<div class="req-top"><span>' + escapeHtml(rp.text) + '</span>'
            + '<strong class="' + stTone + '" style="text-transform:uppercase;font-size:10px;white-space:nowrap;">' + escapeHtml(st) + '</strong>'
            + '</div>'
            + (rp.reason ? '<div class="muted">' + escapeHtml(rp.reason) + '</div>' : '')
            + '</div>';
        }
        html += '</div>';
      }
    }
  } else if (state.activeTab === 'autofill') {
    html += '<div class="alert alert-info">Fills live fields on this tab and highlights them in green — NEVER submits automatically.</div>';
    html += '<div class="row">'
      + '<button id="rescan-fields-btn" class="btn-secondary" style="flex:1" type="button">Detect Form Fields</button>'
      + '<button id="apply-dom-btn" class="btn-primary" style="flex:1" type="button">Fill Form Now</button>'
      + '</div>';
    if (state.unresolvedFields.length > 0) {
      html += '<button id="ai-resolve-btn" class="btn-secondary btn-full" type="button">Draft ' + state.unresolvedFields.length + ' Dropdown / Screening Answers with AI</button>';
    }
    if (state.autofillMappings.length === 0) {
      html += '<div class="card muted">Open the "Application" tab on Ashby/Gupy/Greenhouse/Lever, then click <strong>Detect Form Fields</strong> or <strong>Fill Application for Me</strong>.</div>';
    } else {
      for (const m of state.autofillMappings) {
        html += '<div class="field-card">'
          + '<div class="row" style="justify-content:space-between;"><strong style="font-size:11px;">' + escapeHtml(m.label) + '</strong>'
          + '<span class="muted" style="text-transform:uppercase;">' + escapeHtml(m.source) + '</span></div>'
          + '<textarea class="input af-input" data-field-id="' + escapeHtml(m.fieldId) + '" rows="' + (m.value.length > 70 ? 3 : 1) + '">' + escapeHtml(m.value) + '</textarea>'
          + (m.reasoning ? '<div class="muted" style="font-size:10px;line-height:1.35;">' + escapeHtml(m.reasoning) + '</div>' : '')
          + '</div>';
      }
    }
  } else if (state.activeTab === 'cover') {
    html += '<div class="card">'
      + '<div class="row">'
      + '<select id="cover-lang" class="input"><option value="en"' + (state.coverLang === 'en' ? ' selected' : '') + '>English</option><option value="pt-BR"' + (state.coverLang === 'pt-BR' ? ' selected' : '') + '>Portuguese (PT-BR)</option></select>'
      + '<select id="cover-tone" class="input">'
      + '<option value="Direct & Technical"' + (state.coverTone === 'Direct & Technical' ? ' selected' : '') + '>Direct & Technical</option>'
      + '<option value="Warm & Authentic"' + (state.coverTone === 'Warm & Authentic' ? ' selected' : '') + '>Warm & Authentic</option>'
      + '<option value="Executive"' + (state.coverTone === 'Executive' ? ' selected' : '') + '>Executive</option>'
      + '</select></div>'
      + '<button id="gen-cover-btn" class="btn-primary btn-full" type="button"' + (state.loading ? ' disabled' : '') + '>Generate Short Human Note (95–135w)</button>'
      + '<textarea id="cover-text" class="input" rows="9" placeholder="Click Generate to draft a concise, authentic 2-paragraph note (95–135 words) grounded in 1–2 real projects from your CV...">' + escapeHtml(state.coverLetter) + '</textarea>'
      + '<button id="copy-cover-btn" class="btn-secondary btn-full" type="button">Copy Cover Note</button>'
      + '</div>';
  } else if (state.activeTab === 'chat') {
    html += '<div class="row" style="flex-wrap:wrap;">'
      + '<button class="btn-secondary quick-q" data-q="How should I explain my missing skills for this job?" type="button">Explain gaps</button>'
      + '<button class="btn-secondary quick-q" data-q="Draft a short LinkedIn outreach message to the hiring manager" type="button">Recruiter DM</button>'
      + '<button class="btn-secondary quick-q" data-q="Compare CLT vs PJ / contractor terms for this role" type="button">CLT vs PJ</button>'
      + '</div>';
    for (const m of state.chatMessages) {
      html += '<div class="chat-msg ' + (m.role === 'user' ? 'chat-user' : 'chat-ai') + '">' + escapeHtml(m.content) + '</div>';
    }
    html += '<form id="chat-form" class="row" style="margin-top:auto;">'
      + '<input id="chat-input" class="input" type="text" placeholder="Ask about this job, gaps, or salary..." />'
      + '<button class="btn-primary" type="submit"' + (state.loading ? ' disabled' : '') + '>Send</button>'
      + '</form>';
  }

  el.body.innerHTML = html;

  // Bind dynamic handlers
  const reauthBtn = document.getElementById('reauth-open-btn');
  if (reauthBtn) {
    reauthBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin }));
  }

  const saveJobBtn = document.getElementById('save-job-btn');
  if (saveJobBtn) {
    saveJobBtn.addEventListener('click', handleSaveJobToTracker);
  }

  document.querySelectorAll('[data-skill-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-skill-idx'));
      state.selectedSkill = state.matchEvidence?.skills?.[idx] || null;
      render();
    });
  });

  const deepAuditBtn = document.getElementById('deep-audit-btn');
  if (deepAuditBtn) {
    deepAuditBtn.addEventListener('click', () => handleAnalyzeMatch(true, 'deep'));
  }

  const rescanBtn = document.getElementById('rescan-fields-btn');
  if (rescanBtn) {
    rescanBtn.addEventListener('click', async () => {
      state.error = null;
      try {
        await readActiveTabDom();
        state.statusMsg = 'Detected ' + state.pageFields.length + ' form field(s) (' + state.autofillMappings.length + ' ready via instant heuristics).';
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Scan failed.';
      }
      render();
    });
  }

  const applyDomBtn = document.getElementById('apply-dom-btn');
  if (applyDomBtn) {
    applyDomBtn.addEventListener('click', async () => {
      state.error = null;
      try {
        const count = await fillFieldsOnActiveTab(state.autofillMappings, getActiveResume());
        state.statusMsg = 'Filled & highlighted ' + count + ' field(s) in green on this page.';
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Fill failed.';
      }
      render();
    });
  }

  const aiResolveBtn = document.getElementById('ai-resolve-btn');
  if (aiResolveBtn) aiResolveBtn.addEventListener('click', handleResolveAiFields);

  document.querySelectorAll('.af-input').forEach((inputEl) => {
    inputEl.addEventListener('input', () => {
      const id = inputEl.getAttribute('data-field-id');
      const m = state.autofillMappings.find((x) => x.fieldId === id);
      if (m) m.value = inputEl.value;
    });
  });

  const coverLangEl = document.getElementById('cover-lang');
  if (coverLangEl) coverLangEl.addEventListener('change', () => { state.coverLang = coverLangEl.value; });
  const coverToneEl = document.getElementById('cover-tone');
  if (coverToneEl) coverToneEl.addEventListener('change', () => { state.coverTone = coverToneEl.value; });
  const genCoverBtn = document.getElementById('gen-cover-btn');
  if (genCoverBtn) genCoverBtn.addEventListener('click', handleGenerateCover);
  const coverTextEl = document.getElementById('cover-text');
  if (coverTextEl) coverTextEl.addEventListener('input', () => { state.coverLetter = coverTextEl.value; });
  const copyCoverBtn = document.getElementById('copy-cover-btn');
  if (copyCoverBtn) {
    copyCoverBtn.addEventListener('click', async () => {
      if (!state.coverLetter) return;
      await navigator.clipboard.writeText(state.coverLetter);
      state.statusMsg = 'Cover letter copied to clipboard.';
      render();
    });
  }

  document.querySelectorAll('.quick-q').forEach((btn) => {
    btn.addEventListener('click', () => handleSendChat(btn.getAttribute('data-q')));
  });
  const chatForm = document.getElementById('chat-form');
  if (chatForm) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chat-input');
      if (input && input.value.trim()) handleSendChat(input.value);
    });
  }
}

// Per-URL Multi-Session Switcher:
// Switching tabs saves the previous job's session snapshot, lets any in-flight scan finish silently
// into cache in the background, and immediately restores (0ms) or scans the newly focused job tab!
function scheduleTabContextChange(allowAutoScan = true) {
  if (state.tabDebounceTimer) clearTimeout(state.tabDebounceTimer);
  state.tabDebounceTimer = setTimeout(() => {
    state.tabDebounceTimer = null;
    handleTabContextChange(allowAutoScan);
  }, 180);
}

async function handleTabContextChange(allowAutoScan = true) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !/^https?:\\/\\//.test(tab.url)) return;

    const normUrl = normalizeJobUrl(tab.url);
    const isJob = isJobApplicationUrl(tab.url);
    const urlChanged = normUrl !== state.currentNormalizedUrl;

    state.currentRawUrl = tab.url;
    state.isCurrentUrlJob = isJob;

    if (!urlChanged) {
      el.pageUrl.textContent = tab.url;
      return;
    }

    // 1. Preserve previous tab's complete session before switching (NEVER throw away background work!)
    saveCurrentSessionSnapshot();
    if (state.autoScanTimer) {
      clearTimeout(state.autoScanTimer);
      state.autoScanTimer = null;
    }
    stopLoading();

    state.currentNormalizedUrl = normUrl;
    el.pageTitle.textContent = tab.title || 'Active Job Tab';
    el.pageUrl.textContent = tab.url;

    const cv = getActiveResume();
    const cacheKey = getCacheKey(normUrl, cv?.id || '');
    const cachedHit = cv ? state.scanCache[cacheKey] : null;
    const savedSession = state.sessions[normUrl] || null;
    const inflight = state.inFlightMatches[cacheKey] || null;

    // 2. Restore per-URL session or persistent scan cache in 0ms
    state.pageJob = savedSession?.pageJob || cachedHit?.job || null;
    state.pageFields = savedSession?.pageFields || [];
    state.matchEvidence = cachedHit?.evidence || savedSession?.matchEvidence || null;
    state.instantPreScan = savedSession?.instantPreScan || null;
    state.cachedScanMeta = cachedHit?.evidence
      ? { cached: true, savedAt: cachedHit.savedAt }
      : (savedSession?.cachedScanMeta || null);
    state.savedToTracker = Boolean(cachedHit?.savedToTracker || savedSession?.savedToTracker);
    state.selectedSkill = null;
    state.autofillMappings = savedSession?.autofillMappings || [];
    state.unresolvedFields = savedSession?.unresolvedFields || [];
    state.coverLang = savedSession?.coverLang || state.pageJob?.language || 'en';
    state.coverLetter = savedSession?.coverLetter || '';
    state.chatMessages = savedSession?.chatMessages || [];
    state.error = savedSession?.error || null;
    state.statusMsg = savedSession?.statusMsg || null;

    if (state.pageJob?.title) {
      el.pageTitle.textContent = state.pageJob.title + (state.pageJob.company ? ' @ ' + state.pageJob.company : '');
    }

    // 3. If this tab already has an active background scan in flight, seamlessly re-attach its timer!
    if (!state.matchEvidence && inflight) {
      startLoading('Deep Gemini 4 Hydrogen audit in progress...', inflight.startedAt);
      render();
      return;
    }

    render();

    // 4. Auto-scan newly opened job postings (never blocking other tabs)
    if (allowAutoScan && state.autoScanOnJob && isJob && cv && !state.matchEvidence) {
      const targetNorm = normUrl;
      state.autoScanTimer = setTimeout(() => {
        if (state.currentNormalizedUrl === targetNorm && !state.loading && !state.matchEvidence) {
          handleAnalyzeMatch(false);
        }
      }, 450);
    }
  } catch {
    // Ignore transient tab query errors
  }
}

// Wire static controls
el.cvSelect.addEventListener('change', async () => {
  state.activeResumeId = el.cvSelect.value;
  await chrome.storage.local.set({ vp_activeResumeId: state.activeResumeId });
  // Re-evaluate cache for the newly selected CV on the current job URL
  const prevNorm = state.currentNormalizedUrl;
  state.currentNormalizedUrl = '';
  await handleTabContextChange(true);
  if (!state.currentNormalizedUrl) state.currentNormalizedUrl = prevNorm;
});

el.scanBtn.addEventListener('click', () => handleAnalyzeMatch(Boolean(state.matchEvidence)));
el.stickyFillBtn.addEventListener('click', handleFillApplication);
el.syncTabBtn.addEventListener('click', syncFromOpenVagaPilotTab);
el.openAppBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin }));
el.toggleSettingsBtn.addEventListener('click', () => {
  el.settingsDrawer.classList.toggle('open');
  renderSavedScansList();
});

el.autoScanToggle.addEventListener('change', async () => {
  state.autoScanOnJob = el.autoScanToggle.checked;
  await chrome.storage.local.set({ vp_autoScanOnJob: state.autoScanOnJob });
});

el.clearCacheBtn.addEventListener('click', async () => {
  state.scanCache = {};
  state.cachedScanMeta = null;
  await chrome.storage.local.remove(SCAN_CACHE_KEY);
  renderSavedScansList();
  el.settingsStatus.textContent = 'Cleared saved job scan cache.';
});

el.saveOriginBtn.addEventListener('click', async () => {
  const next = el.apiOriginInput.value.trim().replace(/\\/+$/, '');
  if (!/^https?:\\/\\//.test(next)) {
    el.settingsStatus.textContent = 'Enter a valid http:// or https:// URL.';
    return;
  }
  state.apiOrigin = next;
  state.preferTabRelay = next.includes('ais-dev-') || next.includes('ais-pre-');
  await chrome.storage.local.set({ vp_apiOrigin: next });
  el.settingsStatus.textContent = 'Saved Server URL.';
});

el.importJsonInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.resumes) || parsed.resumes.length === 0) {
      throw new Error('Backup JSON must include a resumes array.');
    }
    state.resumes = parsed.resumes;
    state.activeResumeId = parsed.activeResumeId || parsed.resumes[0].id;
    if (parsed.settings) state.settings = { ...state.settings, ...parsed.settings };
    await chrome.storage.local.set({
      vp_resumes: state.resumes,
      vp_activeResumeId: state.activeResumeId,
      vp_settings: state.settings,
    });
    renderCvSelect();
    el.settingsStatus.textContent = 'Imported ' + state.resumes.length + ' CV(s) from backup JSON.';
    render();
  } catch (err) {
    el.settingsStatus.textContent = err instanceof Error ? err.message : 'Invalid JSON file.';
  }
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    render();
  });
});

chrome.tabs.onActivated.addListener(() => scheduleTabContextChange(true));
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.url || info.status === 'complete') scheduleTabContextChange(true);
});
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'VP_TAB_CHANGED') {
    scheduleTabContextChange(true);
  }
});

// Real-time auto-sync: whenever the user uploads, edits, or switches a CV in VagaPilot Web App,
// bridge.js writes to chrome.storage.local and this listener updates the open Side Panel in 0ms!
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  let cvChanged = false;
  if (changes.vp_resumes && Array.isArray(changes.vp_resumes.newValue)) {
    state.resumes = changes.vp_resumes.newValue;
    cvChanged = true;
  }
  if (changes.vp_activeResumeId && typeof changes.vp_activeResumeId.newValue === 'string') {
    state.activeResumeId = changes.vp_activeResumeId.newValue;
    cvChanged = true;
  }
  if (changes.vp_settings && changes.vp_settings.newValue && typeof changes.vp_settings.newValue === 'object') {
    state.settings = { ...state.settings, ...changes.vp_settings.newValue };
  }
  if (cvChanged) {
    if (!state.resumes.some((r) => r.id === state.activeResumeId)) {
      state.activeResumeId = state.resumes[0]?.id || '';
    }
    renderCvSelect();
    const activeCv = getActiveResume();
    if (activeCv && state.pageJob) {
      state.instantPreScan = computeLocalPreScan(activeCv, state.pageJob.description || '');
      const cacheKey = getCacheKey(state.currentNormalizedUrl, activeCv.id);
      if (state.scanCache[cacheKey]) {
        state.matchEvidence = state.scanCache[cacheKey].evidence;
        state.cachedScanMeta = { cached: true, savedAt: state.scanCache[cacheKey].savedAt };
      } else {
        state.matchEvidence = null;
        state.cachedScanMeta = null;
      }
      const heur = runHeuristics(state.pageFields || [], activeCv, state.settings, state.pageJob);
      state.autofillMappings = heur.resolved;
      state.unresolvedFields = heur.unresolved;
    }
    state.statusMsg = activeCv
      ? 'CV sincronizado automaticamente: ' + (activeCv.sourcePdfName || activeCv.label)
      : 'CVs sincronizados.';
    render();
  }
});

async function bootstrap() {
  const stored = await chrome.storage.local.get([
    'vp_apiOrigin',
    'vp_resumes',
    'vp_activeResumeId',
    'vp_settings',
    'vp_autoScanOnJob',
    SCAN_CACHE_KEY,
  ]);
  if (stored.vp_apiOrigin) {
    state.apiOrigin = stored.vp_apiOrigin;
    state.preferTabRelay = state.apiOrigin.includes('ais-dev-') || state.apiOrigin.includes('ais-pre-');
  }
  el.apiOriginInput.value = state.apiOrigin;

  if (typeof stored.vp_autoScanOnJob === 'boolean') {
    state.autoScanOnJob = stored.vp_autoScanOnJob;
  }
  el.autoScanToggle.checked = state.autoScanOnJob;

  if (stored[SCAN_CACHE_KEY] && typeof stored[SCAN_CACHE_KEY] === 'object') {
    state.scanCache = stored[SCAN_CACHE_KEY];
  }

  if (Array.isArray(stored.vp_resumes) && stored.vp_resumes.length > 0) {
    state.resumes = stored.vp_resumes;
    state.activeResumeId = stored.vp_activeResumeId || stored.vp_resumes[0].id;
    if (stored.vp_settings) state.settings = { ...state.settings, ...stored.vp_settings };
  } else {
    try {
      const res = await fetch(chrome.runtime.getURL('default-profile.json'));
      const bundled = await res.json();
      if (Array.isArray(bundled.resumes) && bundled.resumes.length > 0) {
        state.resumes = bundled.resumes;
        state.activeResumeId = bundled.activeResumeId || bundled.resumes[0].id;
        if (bundled.settings) state.settings = { ...state.settings, ...bundled.settings };
      }
    } catch {
      // Optional default bundle
    }
  }

  renderCvSelect();
  renderSavedScansList();
  await handleTabContextChange(true);
}

bootstrap();
`;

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
