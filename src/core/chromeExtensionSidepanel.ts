/**
 * Native Manifest V3 Chrome Side Panel controller (`sidepanel.js` v2.5.0).
 *
 * Features:
 * - OwlApply-inspired sleek dark teal layout with top tab strip & collapsible accordions
 * - Full PT-BR / EN localization synced automatically from VagaPilot Web App (`vp_locale`)
 * - 4-tier deterministic match scoring (Excelente / Bom / Regular / Não mencionado + X/Y counters)
 * - 3 Quick Actions directly inside the Side Panel: Save Job, Generate Cover Letter, Rewrite CV (truth-locked)
 * - Similar Jobs deep links (VagaPilot Explore, Hiring.cafe, LinkedIn)
 * - Multi-ATS DOM extractor & autofill engine with Shadow DOM / same-origin iframe traversal
 * - Dynamic Education & Experience `+ Add` repeater autofill engine (Workable, Greenhouse, SmartRecruiters, Breezy, Gupy)
 */
export function buildSidepanelJs(safeOrigin: string): string {
  return `const DEFAULT_API_ORIGIN = ${JSON.stringify(safeOrigin)};
const SCAN_CACHE_KEY = 'vp_scan_cache_v5';
const SCAN_CACHE_MAX = 30;
const SESSION_CACHE_MAX = 12;
// Per-job panel sessions survive Side Panel reloads (leaving Chrome, memory saver) but not browser restarts.
const SESSIONS_STORE_KEY = 'vp_panel_sessions_v1';

function detectDefaultLocale() {
  try {
    const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']).map((l) => String(l).toLowerCase());
    if (langs.some((l) => l.startsWith('pt'))) return 'pt-BR';
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (/^America\\/(Sao_Paulo|Recife|Fortaleza|Bahia|Belem|Manaus|Cuiaba|Porto_Velho|Boa_Vista|Rio_Branco|Maceio|Araguaina|Campo_Grande|Santarem|Noronha)$/i.test(tz)) {
      return 'pt-BR';
    }
  } catch {
    // Ignore
  }
  return 'en';
}

const I18N = {
  'pt-BR': {
    tabMatch: 'Início',
    tabAutofill: 'Preenchimento',
    tabCover: 'Carta',
    tabChat: 'Chat',
    fillCta: 'Preencher para mim!',
    noFormCta: 'Sem formulário de candidatura',
    rewriteAgain: 'Reescrever de novo',
    tierFastFallback: 'Análise rápida (Deep indisponível)',
    tierLocalFallback: 'Análise local (IA indisponível)',
    rescan: 'Re-escanear',
    analyzeFit: 'Analisar vaga',
    scanning: 'Analisando',
    scoreLabel: 'Pontuação de compatibilidade do currículo',
    skills: 'Habilidades',
    requirements: 'Requisitos',
    responsibilities: 'Responsabilidades',
    currentResume: 'Currículo atual',
    saveJob: 'Salvar vaga',
    savedJob: 'Vaga salva',
    generateCover: 'Gerar carta de apresentação',
    rewriteCv: 'Reescrever currículo',
    rewritingCv: 'Adaptando...',
    matchedSkills: 'Habilidades correspondentes',
    jobRequirements: 'Requisitos da vaga',
    jobResponsibilities: 'Responsabilidades da vaga',
    similarJobs: 'Vagas similares',
    critical: 'Crítico',
    important: 'Importante',
    preferred: 'Desejável',
    excellent: 'Excelente',
    good: 'Bom',
    fair: 'Regular',
    missing: 'Não mencionado',
    verdictStrong: 'Forte aderência — Candidate-se',
    verdictPartial: 'Aderência parcial — Adapte o CV',
    verdictLow: 'Baixa aderência — Revise lacunas',
    deepAudit: 'Auditoria Profunda',
    deepDone: 'Auditoria profunda',
    instantScan: '⚡ Cache instantâneo',
    scannedIn: 'Analisado em',
    missingCriticalTitle: 'Requisitos críticos ausentes',
    notSpecifiedSalary: 'Salário não informado',
    detectedPage: 'Página da vaga',
    readyTitle: 'Pronto para analisar esta vaga',
    notJobTitle: 'Esta página não parece ser uma vaga',
    readyHint: 'Clique em Analisar vaga para mapear habilidades, requisitos e responsabilidades.',
    notJobHint: 'O VagaPilot se oculta em sites comuns. Se for uma página própria de carreiras, clique em Analisar vaga.',
    autofillBanner: 'Preenche campos, selects, CV em PDF e seções de Formação/Experiência em verde — NUNCA envia automaticamente.',
    detectFields: 'Detectar campos',
    fillNow: 'Preencher agora',
    draftAi: 'Preencher {n} campo(s) restantes com IA',
    noFieldsYet: 'Abra a aba "Application / Candidatura" na vaga e clique em Detectar campos ou Preencher para mim!.',
    coverGenBtn: 'Gerar carta curta e humana (95–135 palavras)',
    coverCopyBtn: 'Copiar carta',
    coverPlaceholder: 'Clique em Gerar para criar uma nota autêntica de 2 parágrafos baseada em projetos reais do seu CV...',
    chatPlaceholder: 'Pergunte sobre a vaga, lacunas ou salário...',
    send: 'Enviar',
    exploreSimilarVp: 'Buscar vagas similares no VagaPilot',
    exploreSimilarHc: 'Ver vagas similares no Hiring.cafe',
    exploreSimilarLi: 'Ver vagas similares no LinkedIn',
    tailoredCardTitle: 'Currículo adaptado (100% honesto)',
    downloadTailoredPdf: 'Baixar PDF Adaptado',
    useTailoredCv: 'Usar este CV no preenchimento',
    untouchedGapsLabel: 'Lacunas reais mantidas (sem invenções)',
    changesLabel: 'Ajustes baseados no seu CV real',
  },
  en: {
    tabMatch: 'Home',
    tabAutofill: 'Autofill',
    tabCover: 'Cover',
    tabChat: 'Chat',
    fillCta: 'Fill Application for Me',
    noFormCta: 'No application form',
    rewriteAgain: 'Rewrite again',
    tierFastFallback: 'Quick analysis (Deep unavailable)',
    tierLocalFallback: 'Local analysis (AI unavailable)',
    rescan: 'Re-scan',
    analyzeFit: 'Analyze Fit',
    scanning: 'Scanning',
    scoreLabel: 'Resume compatibility score',
    skills: 'Skills',
    requirements: 'Requirements',
    responsibilities: 'Responsibilities',
    currentResume: 'Current resume',
    saveJob: 'Save job',
    savedJob: 'Job saved',
    generateCover: 'Generate cover letter',
    rewriteCv: 'Rewrite resume',
    rewritingCv: 'Tailoring...',
    matchedSkills: 'Matched Skills',
    jobRequirements: 'Job Requirements',
    jobResponsibilities: 'Job Responsibilities',
    similarJobs: 'Similar Jobs',
    critical: 'Critical',
    important: 'Important',
    preferred: 'Preferred',
    excellent: 'Excellent',
    good: 'Good',
    fair: 'Fair',
    missing: 'Not mentioned',
    verdictStrong: 'Strong Fit — Apply',
    verdictPartial: 'Partial Fit — Tailor CV',
    verdictLow: 'Low Fit — Review Gaps',
    deepAudit: 'Deep Audit',
    deepDone: 'Deep audit',
    instantScan: '⚡ Instant saved scan',
    scannedIn: 'Scanned in',
    missingCriticalTitle: 'Missing Critical Must-Haves',
    notSpecifiedSalary: 'Salary not specified',
    detectedPage: 'Live job page',
    readyTitle: 'Ready to score this job posting',
    notJobTitle: 'Not a recognized job page',
    readyHint: 'Click Analyze Fit to map skills, requirements, and responsibilities.',
    notJobHint: 'VagaPilot hides on non-job sites. If this is a custom company career page, click Analyze Fit manually.',
    autofillBanner: 'Fills inputs, dropdowns, CV PDF, and Education/Experience repeaters in green — NEVER submits automatically.',
    detectFields: 'Detect Fields',
    fillNow: 'Fill Form Now',
    draftAi: 'Draft {n} Remaining Field(s) with AI',
    noFieldsYet: 'Open the "Application" tab on the job page, then click Detect Fields or Fill Application for Me.',
    coverGenBtn: 'Generate Short Human Note (95–135w)',
    coverCopyBtn: 'Copy Cover Note',
    coverPlaceholder: 'Click Generate to draft a concise, authentic 2-paragraph note grounded in 1–2 real CV projects...',
    chatPlaceholder: 'Ask about this job, gaps, or salary...',
    send: 'Send',
    exploreSimilarVp: 'Explore similar jobs in VagaPilot',
    exploreSimilarHc: 'Browse similar jobs on Hiring.cafe',
    exploreSimilarLi: 'Search similar jobs on LinkedIn',
    tailoredCardTitle: 'Truth-Locked Tailored Resume',
    downloadTailoredPdf: 'Download Tailored PDF',
    useTailoredCv: 'Use this CV for Autofill',
    untouchedGapsLabel: 'Honest gaps kept untouched',
    changesLabel: 'Changes grounded in your real CV',
  },
};

function t(key) {
  const dict = I18N[state.locale] || I18N['pt-BR'];
  return dict[key] || I18N.en[key] || key;
}

const NON_JOB_HOSTS = [
  'web.whatsapp.com', 'whatsapp.com', 'mail.google.com', 'gmail.com',
  'calendar.google.com', 'docs.google.com', 'drive.google.com', 'meet.google.com',
  'youtube.com', 'www.youtube.com', 'netflix.com', 'spotify.com', 'open.spotify.com',
  'discord.com', 'slack.com', 'app.slack.com', 'twitter.com', 'x.com',
  'instagram.com', 'facebook.com', 'reddit.com', 'github.com',
  'chatgpt.com', 'claude.ai', 'aistudio.google.com', 'localhost', '127.0.0.1', '0.0.0.0'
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
  locale: detectDefaultLocale(),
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
  dmDetectBusy: false,
  dmDetectResult: null,
  postScanBusy: false,
  postScanResult: null,
  postScanWindow: 0,
  postScanDmWindow: 90,
  currentTabTitle: '',
  isCurrentUrlJob: false,
  pageJob: null,
  pageFields: [],
  detectedRepeaters: { education: false, experience: false },
  matchEvidence: null,
  instantPreScan: null,
  cachedScanMeta: null,
  savedToTracker: false,
  tailoredResult: null,
  tailoringBusy: false,
  openSections: {
    skills: true,
    requirements: true,
    responsibilities: true,
    similar: true,
  },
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
  autoScanTimer: null,
  tabDebounceTimer: null,
  error: null,
  statusMsg: null,
  needsAuthTab: false,
  expressQueue: null,
};

const el = {
  body: document.getElementById('panel-body'),
  stickyFillBtn: document.getElementById('sticky-fill-btn'),
  toggleLocaleBtn: document.getElementById('toggle-locale-btn'),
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
  tabLblMatch: document.getElementById('tab-lbl-match'),
  tabLblAutofill: document.getElementById('tab-lbl-autofill'),
  tabLblCover: document.getElementById('tab-lbl-cover'),
  tabLblChat: document.getElementById('tab-lbl-chat'),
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

// Content fingerprint of a CV: re-syncs/re-imports (new ids) keep hitting the same cache,
// while real CV edits invalidate it on purpose.
function cvFingerprint(cv) {
  if (!cv) return '';
  const text = [
    (cv.skills || []).join('|'),
    (cv.experiences || []).map((e) => [e.company, e.role, e.startDate, e.endDate, (e.bullets || []).join('~')].join('^')).join('#'),
    (cv.education || []).map((ed) => [ed.institution, ed.degree, ed.field].join('^')).join('#'),
  ].join('||');
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return 'fp' + (h >>> 0).toString(36) + text.length.toString(36);
}

function translationFamilySignature(cv) {
  const email = String(cv?.basics?.email || '').toLowerCase().trim();
  const shape = (cv?.experiences || [])
    .map((e) => String(e.company || '').toLowerCase().trim() + ':' + (e.bullets || []).length)
    .join('|');
  return email + '::' + shape;
}

// PT-BR and EN copies of the same CV must get the same match result: always evaluate the source CV.
// Explicit link: sourceResumeId (set by "Traduzir CV"). Legacy copies: same email + same companies and
// bullet counts in a different language (translation preserves both). Tailored CVs are never merged.
function getCanonicalResume(cv) {
  if (!cv) return null;
  if (cv.sourceResumeId) {
    const src = state.resumes.find((r) => r.id === cv.sourceResumeId);
    if (src) return src;
  }
  if (String(cv.id || '').startsWith('cv-tailored-')) return cv;
  const sig = translationFamilySignature(cv);
  if (!sig || sig.startsWith('::')) return cv;
  const family = state.resumes.filter(
    (r) => !String(r.id || '').startsWith('cv-tailored-') && translationFamilySignature(r) === sig
  );
  if (family.length < 2 || new Set(family.map((r) => r.language || '')).size < 2) return cv;
  const roots = family.filter((r) => !r.sourceResumeId);
  const pool = roots.length > 0 ? roots : family;
  return pool.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
}

function getCacheKey(normUrl, resume) {
  return (normUrl || '') + '::' + cvFingerprint(getCanonicalResume(resume)) + '::' + state.locale;
}

// Returns the fingerprint cache key, migrating a legacy id-based entry (url::resumeId::locale)
// in place so analyses saved before v4.5.0 keep hitting the cache (0 extra tokens).
function resolveScanKey(normUrl, resume) {
  const key = getCacheKey(normUrl, resume);
  if (!state.scanCache[key] && resume) {
    const legacyKeys = [resume.id, getCanonicalResume(resume)?.id]
      .filter(Boolean)
      .map((id) => (normUrl || '') + '::' + id + '::' + state.locale);
    const legacyKey = legacyKeys.find((k) => state.scanCache[k]);
    if (legacyKey) {
      state.scanCache[key] = state.scanCache[legacyKey];
      delete state.scanCache[legacyKey];
      chrome.storage.local.set({ [SCAN_CACHE_KEY]: state.scanCache }).catch(() => {});
    }
  }
  return key;
}

function hasApplicationForm() {
  const reps = state.detectedRepeaters || {};
  if (reps.education || reps.experience) return true;
  const fields = state.pageFields || [];
  if (fields.some((f) => f.type === 'file')) return true;
  const appLike = fields.filter((f) =>
    /name|nome|e-?mail|phone|telefone|celular|linkedin|resume|curr[ií]culo|\\bcv\\b|cover|salary|sal[aá]rio|github|portfolio/i.test(
      String(f.label || '') + ' ' + String(f.name || '') + ' ' + String(f.placeholder || '')
    )
  );
  return appLike.length >= 2;
}

let sessionsPersistTimer = null;
function schedulePersistSessions() {
  if (sessionsPersistTimer) clearTimeout(sessionsPersistTimer);
  sessionsPersistTimer = setTimeout(() => {
    sessionsPersistTimer = null;
    const area = chrome.storage.session || chrome.storage.local;
    area.set({ [SESSIONS_STORE_KEY]: state.sessions }).catch(() => {});
  }, 250);
}

function startLoading(stageText, startedAtMs) {
  stopLoading();
  state.loading = true;
  state.loadingStage = stageText || t('scanning') + '...';
  state.loadingStartedAt = startedAtMs || Date.now();
  state.loadingSec = Math.max(0, Math.floor((Date.now() - state.loadingStartedAt) / 1000));
  state.loadingTimer = setInterval(() => {
    state.loadingSec = Math.max(0, Math.floor((Date.now() - state.loadingStartedAt) / 1000));
    const timerNode = document.getElementById('vp-scan-timer');
    if (timerNode) timerNode.textContent = state.loadingSec + 's';
    const scanBtn = document.getElementById('hero-scan-btn');
    if (scanBtn) scanBtn.textContent = t('scanning') + ' ' + state.loadingSec + 's';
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
    savedAt: Date.now(),
    currentTabTitle: state.currentTabTitle,
    pageUrl: state.currentRawUrl || '',
    isCurrentUrlJob: state.isCurrentUrlJob,
    pageJob: state.pageJob,
    pageFields: state.pageFields,
    detectedRepeaters: state.detectedRepeaters,
    matchEvidence: state.matchEvidence,
    instantPreScan: state.instantPreScan,
    cachedScanMeta: state.cachedScanMeta,
    savedToTracker: state.savedToTracker,
    tailoredResult: state.tailoredResult,
    selectedSkill: state.selectedSkill,
    autofillMappings: state.autofillMappings,
    unresolvedFields: state.unresolvedFields,
    coverLang: state.coverLang,
    coverLetter: state.coverLetter,
    chatMessages: state.chatMessages,
    error: state.error,
    statusMsg: state.statusMsg,
  };
  const keys = Object.keys(state.sessions);
  if (keys.length > SESSION_CACHE_MAX) {
    keys
      .sort((a, b) => (state.sessions[a]?.savedAt || 0) - (state.sessions[b]?.savedAt || 0))
      .slice(0, keys.length - SESSION_CACHE_MAX)
      .forEach((k) => delete state.sessions[k]);
  }
  schedulePersistSessions();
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
    const tSkill = String(sk || '').trim();
    if (tSkill.length < 2 || tSkill.length > 32) continue;
    const low = tSkill.toLowerCase();
    if (seen.has(low) || catalog.some((e) => e.label.toLowerCase() === low || e.jd.includes(low) || e.cv.includes(low))) continue;
    if (textHasSkillAlias(jdBlob, tSkill)) {
      seen.add(low);
      matched.push(tSkill);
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
  if (cv?.basics?.github) lines.push('GitHub: ' + safeAscii(cv.basics.github));
  lines.push('');
  if (cv?.summary) lines.push('SUMMARY: ' + safeAscii(cv.summary).slice(0, 340));
  if (Array.isArray(cv?.skills) && cv.skills.length) {
    lines.push('SKILLS: ' + safeAscii(cv.skills.slice(0, 24).join(', ')));
  }
  if (Array.isArray(cv?.experiences) && cv.experiences.length) {
    lines.push('EXPERIENCE:');
    for (const exp of cv.experiences.slice(0, 4)) {
      lines.push('- ' + safeAscii(exp.role + ' @ ' + exp.company + ' (' + exp.startDate + ' - ' + (exp.current ? 'Present' : exp.endDate) + ')'));
      for (const b of (exp.bullets || []).slice(0, 3)) {
        lines.push('  * ' + safeAscii(b).slice(0, 120));
      }
    }
  }
  if (Array.isArray(cv?.education) && cv.education.length) {
    lines.push('EDUCATION:');
    for (const edu of cv.education.slice(0, 2)) {
      lines.push('- ' + safeAscii([edu.degree, edu.field, edu.institution].filter(Boolean).join(' - ') + ' (' + [edu.startDate, edu.endDate].filter(Boolean).join(' - ') + ')'));
    }
  }

  const wrapped = [];
  for (const l of lines) {
    if (!l) { wrapped.push(''); continue; }
    for (let i = 0; i < l.length; i += 88) wrapped.push(l.slice(i, i + 88));
  }

  let stream = 'BT\\n/F1 10 Tf\\n50 760 Td\\n14 TL\\n';
  for (const w of wrapped.slice(0, 50)) {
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
  if (u.includes('workable.com')) return 'Workable';
  if (u.includes('smartrecruiters.com')) return 'SmartRecruiters';
  if (u.includes('breezy.hr')) return 'Breezy';
  if (u.includes('recruitee.com')) return 'Recruitee';
  if (u.includes('teamtailor.com')) return 'Teamtailor';
  if (u.includes('pinpointhq.com')) return 'Pinpoint';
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

function ratingToFactor(rating) {
  if (rating === 'excellent') return 1.0;
  if (rating === 'good') return 0.8;
  if (rating === 'fair') return 0.5;
  if (rating === 'missing') return 0.0;
  return null;
}

function normalizeItemRating(item, isResp) {
  if (item && (item.rating === 'excellent' || item.rating === 'good' || item.rating === 'fair' || item.rating === 'missing')) {
    return item.rating;
  }
  if (isResp) {
    if (item?.status === 'aligned' || (!item?.status && item?.aligned)) return 'excellent';
    if (item?.status === 'partial') return 'fair';
    return 'missing';
  }
  if (item?.status === 'met') return 'excellent';
  if (item?.status === 'partial') return 'fair';
  return 'missing';
}

// Exact same deterministic 3-tier criticality + graded skills + 4-tier rating formula as src/core/scoring.ts (v4.2.0)
function criticalityWeight(c) {
  if (c === 'critical') return 2.0;
  if (c === 'important') return 1.5;
  return 1.0;
}

function computeMatchScore(evidence) {
  const skills = evidence.skills || [];
  const reqs = evidence.requirements || [];
  const resps = evidence.responsibilities || [];

  let skillEarned = 0;
  let strongSkillsCount = 0;
  let partialSkillsCount = 0;
  for (const s of skills) {
    if (s.level === 'strong') {
      skillEarned += 1.0;
      strongSkillsCount += 1;
    } else if (s.level === 'partial') {
      skillEarned += 0.5;
      partialSkillsCount += 1;
    } else if (s.level === 'missing') {
      skillEarned += 0;
    } else if (s.matched) {
      skillEarned += 1.0;
      strongSkillsCount += 1;
    }
  }
  const matchedSkillsCount =
    partialSkillsCount > 0 ? Math.round(strongSkillsCount + partialSkillsCount * 0.5) : strongSkillsCount;
  const skillsScore = skills.length > 0 ? Math.round((skillEarned / skills.length) * 100) : 0;

  let reqWeightTotal = 0;
  let reqWeightEarned = 0;
  let matchedRequirementsCount = 0;
  let strongRequirementsCount = 0;
  for (const r of reqs) {
    const w = criticalityWeight(r.criticality);
    reqWeightTotal += w;
    const rf = ratingToFactor(r.rating);
    if (rf !== null) {
      reqWeightEarned += w * rf;
      if (r.rating !== 'missing') matchedRequirementsCount += 1;
      if (r.rating === 'excellent' || r.rating === 'good') strongRequirementsCount += 1;
    } else if (r.status === 'met') {
      reqWeightEarned += w;
      matchedRequirementsCount += 1;
      strongRequirementsCount += 1;
    } else if (r.status === 'partial') {
      reqWeightEarned += w * 0.5;
      matchedRequirementsCount += 1;
    }
  }
  const requirementsScore = reqWeightTotal > 0 ? Math.round((reqWeightEarned / reqWeightTotal) * 100) : 0;

  let respWeightTotal = 0;
  let respWeightEarned = 0;
  let matchedResponsibilitiesCount = 0;
  let strongResponsibilitiesCount = 0;
  for (const r of resps) {
    const w = criticalityWeight(r.criticality);
    respWeightTotal += w;
    const rf = ratingToFactor(r.rating);
    if (rf !== null) {
      respWeightEarned += w * rf;
      if (r.rating !== 'missing') matchedResponsibilitiesCount += 1;
      if (r.rating === 'excellent' || r.rating === 'good') strongResponsibilitiesCount += 1;
    } else if (r.status === 'aligned') {
      respWeightEarned += w;
      matchedResponsibilitiesCount += 1;
      strongResponsibilitiesCount += 1;
    } else if (r.status === 'partial') {
      respWeightEarned += w * 0.5;
      matchedResponsibilitiesCount += 1;
    } else if (r.status === 'missing') {
      respWeightEarned += 0;
    } else if (r.aligned) {
      respWeightEarned += w;
      matchedResponsibilitiesCount += 1;
      strongResponsibilitiesCount += 1;
    }
  }
  const responsibilitiesScore = respWeightTotal > 0 ? Math.round((respWeightEarned / respWeightTotal) * 100) : 0;

  const missingCriticalRequirements = reqs
    .filter((r) => r.criticality === 'critical' && (r.rating ? r.rating === 'missing' : r.status === 'missing'))
    .map((r) => r.text);

  const overallScore = Math.round(
    0.35 * skillsScore + 0.45 * requirementsScore + 0.2 * responsibilitiesScore
  );

  let verdictKey = 'verdictLow';
  let tone = 'rose';
  if (overallScore >= 75 && missingCriticalRequirements.length === 0) {
    verdictKey = 'verdictStrong';
    tone = 'emerald';
  } else if (overallScore >= 50) {
    verdictKey = 'verdictPartial';
    tone = 'amber';
  }

  return {
    overallScore,
    skillsScore,
    requirementsScore,
    responsibilitiesScore,
    matchedSkillsCount,
    strongSkillsCount,
    partialSkillsCount,
    totalSkillsCount: skills.length,
    matchedRequirementsCount,
    strongRequirementsCount,
    totalRequirementsCount: reqs.length,
    matchedResponsibilitiesCount,
    strongResponsibilitiesCount,
    totalResponsibilitiesCount: resps.length,
    missingCriticalRequirements,
    verdict: t(verdictKey),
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
    const tCand = String(c || '').trim().toLowerCase();
    if (!tCand) continue;
    const exact = lower.findIndex((o) => o === tCand);
    if (exact >= 0) return pool[exact];
  }
  for (const c of candidates) {
    const tCand = String(c || '').trim().toLowerCase();
    if (!tCand) continue;
    const partial = lower.findIndex((o) => o.includes(tCand) || tCand.includes(o));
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

function inferYearsExpFromCv(resume) {
  const blob = (resume.summary || '') + ' ' + (resume.basics?.headline || '');
  const m = blob.match(/(\\d{1,2})\\s*\\+?\\s*(?:years?|anos?)\\b/i);
  let best = m ? Number(m[1]) : 0;
  if (Array.isArray(resume.experiences) && resume.experiences.length) {
    const curYr = new Date().getFullYear();
    const yrs = [];
    for (const e of resume.experiences) {
      if (/\\b(intern|estagi[áa]rio|est[áa]gio)\\b/i.test(e.role || '')) continue;
      const ym = String(e.startDate || '').match(/\\b(19|20)\\d{2}\\b/);
      if (ym) yrs.push(Number(ym[0]));
    }
    if (yrs.length) best = Math.max(best, Math.max(1, Math.min(25, curYr - Math.min(...yrs))));
  }
  return best || 4;
}

function runHeuristics(fields, resume, settings, job) {
  const resolved = [];
  const unresolved = [];
  const isPt = job && job.language === 'pt-BR';
  const nameParts = (resume.basics?.fullName || '').trim().split(/\\s+/).filter(Boolean);

  for (const f of fields) {
    const haystack = (f.label + ' ' + f.name + ' ' + f.id + ' ' + f.placeholder).toLowerCase();
    if (/leave\\s+this\\s+field\\s+blank|honeypot|\\bhp_/.test(haystack)) {
      continue;
    }
    if (f.type === 'file') {
      if (/\\b(laudo|m[ée]dic[oa]|pcd|pwd|defici[êe]ncia|medical|certificate|comprovante|photo|avatar|headshot|picture|foto|imagem|cover.?letter|carta.?de.?apresenta|portfolio|portf[óo]lio)\\b|autofill\\s+from\\s+resume|autofill.*resume/.test(haystack) && !(/\\b(resume|curr[ií]culo|cv)\\b/.test(haystack) && !/autofill|medical|pwd|pcd|laudo|cover.?letter/.test(haystack))) {
        continue;
      }
      const pdfName = resume.sourcePdfName || ((resume.basics?.fullName || 'Candidate').trim().replace(/\\s+/g, '_') + '_CV.pdf');
      resolved.push({ fieldId: f.id, label: f.label || 'Resume / CV', value: pdfName, source: 'file', fieldType: 'file', reasoning: 'Attached active resume PDF' });
      continue;
    }
    if (!f.required && (f.type === 'select' || f.isCombobox) && /adapta[çc][aã]o|acessibilidade|accommodat|necessidade.?especial|tipo.?de.?defici[êe]ncia/.test(haystack)) {
      continue;
    }
    if (f.type === 'checkbox') {
      if (f.required || /privacy|privacidade|lgpd|gdpr|terms|termos|consent|consentimento|agree|concordo|acknowledge|policy|pol[ií]tica|transcri/.test(haystack)) {
        resolved.push({ fieldId: f.id, label: f.label || 'Consent', value: 'true', source: 'heuristic', fieldType: 'checkbox', reasoning: 'Required privacy / application consent checkbox' });
      }
      continue;
    }
    if (f.type === 'textarea') {
      if (/(csummary|\\b(summary|bio|about\\s+you|resumo\\s+profissional)\\b)/.test(haystack) && !/why|cover|por\\s*que|motiva/.test(haystack) && resume.summary) {
        resolved.push({ fieldId: f.id, label: f.label || 'Summary', value: resume.summary, source: 'heuristic', fieldType: 'textarea', reasoning: 'Matched Resume Summary' });
        continue;
      }
      if (/special\\s+needs|accommodat|defici[êe]ncia|\\bpcd\\b/.test(haystack)) {
        resolved.push({ fieldId: f.id, label: f.label || 'Accommodations', value: isPt ? 'Não, obrigado.' : 'No, thank you.', source: 'heuristic', fieldType: 'textarea', reasoning: 'Standard recruitment accommodation question' });
        continue;
      }
      if (/family\\s+members|relatives|parentes|familiar/.test(haystack) && /working|trabalh|public\\s+officer|agente\\s+p[úu]blico|governo/.test(haystack)) {
        resolved.push({ fieldId: f.id, label: f.label || 'Conflict Check', value: isPt ? 'Não.' : 'No.', source: 'heuristic', fieldType: 'textarea', reasoning: 'Standard compliance / conflict-of-interest disclosure' });
        continue;
      }
      unresolved.push(f);
      continue;
    }

    let val = null;
    let reasoning = '';
    if (/first.?name|primeiro.?nome|given.?name/.test(haystack)) {
      val = nameParts[0] || '';
    } else if (/last.?name|sobrenome|surname|family.?name/.test(haystack)) {
      val = nameParts.slice(1).join(' ') || '';
    } else if (/full.?name|nome.?completo|\\bname\\b|\\bnome\\b/.test(haystack) && !/company|empresa|last|sobrenome|school|university|file|pronoun/.test(haystack)) {
      val = resume.basics?.fullName || '';
    } else if (f.type === 'email' || /e-?mail/.test(haystack)) {
      val = resume.basics?.email || '';
    } else if (f.type === 'tel' || /phone|telefone|celular|whatsapp|mobile/.test(haystack)) {
      val = resume.basics?.phone || '';
    } else if (/linkedin/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.linkedin, 'linkedin');
      if (val) reasoning = 'Verified LinkedIn URL from Resume Basics';
    } else if (/github/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.github, 'github');
      if (val) reasoning = 'Verified GitHub URL from Resume Basics';
    } else if (/portfolio|website|personal.?site/.test(haystack)) {
      val = normalizeValidProfileUrl(resume.basics?.portfolio, 'any') || normalizeValidProfileUrl(resume.basics?.github, 'github');
      if (val) reasoning = 'Verified Portfolio / GitHub URL from Resume Basics';
    } else if (/\\bcountry\\b|residence|pa[ií]s|resid[êe]ncia/.test(haystack)) {
      const country = extractCountry(resume.basics?.location, isPt);
      val = f.type === 'select' ? (matchSelectOption(f.options, [country, 'Brazil', 'Brasil']) || country) : country;
      reasoning = 'Extracted Country of Residence from Resume Location';
    } else if (/current\\s*(company|employer|organization)|empresa\\s*atual|\\bcompany\\b(?!.*size)/.test(haystack)) {
      val = resume.experiences?.[0]?.company || '';
      if (val) reasoning = 'Matched latest employer from Resume Experience';
    } else if (/current\\s*(title|role|position|job)|cargo\\s*atual|\\bheadline\\b/.test(haystack)) {
      val = resume.experiences?.[0]?.role || resume.basics?.headline || '';
      if (val) reasoning = 'Matched latest role / headline from Resume';
    } else if (/\\b(school|university|college|institution|universidade|faculdade|institui[çc][aã]o)\\b/.test(haystack)) {
      const edu0 = resume.education?.[0] || {};
      val = edu0.institution || edu0.school || '';
      if (val) reasoning = 'Matched institution from Resume Education';
    } else if (/\\b(degree|grau|forma[çc][aã]o|escolaridade|diploma)\\b/.test(haystack)) {
      const edu0 = resume.education?.[0] || {};
      const deg = edu0.degree || '';
      val = deg && f.type === 'select' ? (matchSelectOption(f.options, [deg, /\\b(bachelor|bacharel|b\\.?s\\.?c?|b\\.?a\\.?|gradua[çc][aã]o)\\b/i.test(deg) ? "Bachelor's Degree" : '', /\\b(master|mestr|m\\.?s\\.?c?|m\\.?a\\.?|mba)\\b/i.test(deg) ? "Master's Degree" : ''].filter(Boolean)) || (/\\b(bachelor|bacharel|b\\.?s\\.?c?|b\\.?a\\.?|gradua[çc][aã]o)\\b/i.test(deg) ? "Bachelor's Degree" : deg)) : deg;
      if (val) reasoning = 'Matched degree from Resume Education';
    } else if (/field\\s*of\\s*study|\\b(major|discipline|curso)\\b/.test(haystack)) {
      const edu0 = resume.education?.[0] || {};
      const degBlob = String(edu0.field || edu0.degree || '');
      val = edu0.field || (/software\\s+engineering/i.test(degBlob) ? 'Software Engineering' : /computer\\s+science/i.test(degBlob) ? 'Computer Science' : degBlob);
      if (val) reasoning = 'Matched field of study from Resume Education';
    } else if (/\\b(start|from|in[ií]cio)\\b.*\\b(year|ano)\\b/.test(haystack)) {
      const edu0 = resume.education?.[0] || {};
      const rawStart = String(edu0.startDate || edu0.dates || '');
      const yrs = rawStart.match(/\\b(19|20)\\d{2}\\b/g);
      val = yrs?.[0] || '';
      if (val) reasoning = 'Matched education start year from Resume';
    } else if (/\\b(end|to|graduat|t[ée]rmino|conclus[ãa]o)\\b.*\\b(year|ano)\\b/.test(haystack)) {
      const edu0 = resume.education?.[0] || {};
      const rawEnd = String(edu0.endDate || edu0.dates || '');
      const yrs = rawEnd.match(/\\b(19|20)\\d{2}\\b/g);
      val = yrs ? yrs[yrs.length - 1] : '';
      if (val) reasoning = 'Matched education end year from Resume';
    } else if ((f.required || /\\*/.test(f.label || '')) && (f.type === 'select' || f.isCombobox) && /disabilit(?:y|ies)|neurodivers|defici[êe]ncia|\\bpcd\\b/.test(haystack)) {
      const ans = isPt ? 'Não' : 'No';
      val = f.type === 'select'
        ? (matchSelectOption(f.options, [ans, 'No', 'Não', 'I do not have a disability', 'Prefer not to say', "I don't wish to answer", 'Prefiro não informar', 'Decline']) || ans)
        : ans;
      reasoning = 'Truthful response to required disability/neurodiversity dropdown';
    } else if ((f.required || /\\*/.test(f.label || '')) && (f.type === 'select' || f.isCombobox) && /\\b(gender|g[êe]nero|rac(?:e|ial)|ra[çc]a|ethnic(?:ity)?|etnia|veteran|hispanic|latino|sexual\\s*orientation|orienta[çc][aã]o\\s*sexual|pronoun|pronomes)\\b/.test(haystack)) {
      const ans = isPt ? 'Prefiro não informar' : 'Prefer not to say';
      val = f.type === 'select'
        ? (matchSelectOption(f.options, [ans, 'Prefer not to say', "I don't wish to answer", 'Decline to self-identify', 'Decline', 'Prefiro não informar', 'Não desejo informar']) || ans)
        : ans;
      reasoning = 'Privacy-preserving response to required demographic question';
    } else if (/years?\\s*(of)?\\s*(professional\\s*)?experience|anos\\s*de\\s*experi[êe]ncia/.test(haystack)) {
      const yrs = inferYearsExpFromCv(resume);
      val = f.type === 'select' ? (matchSelectOption(f.options, [yrs + '+', String(yrs), '5+', '5-7', '3-5']) || String(yrs)) : String(yrs);
      reasoning = 'Computed ' + yrs + ' years strictly from CV experience dates';
    } else if (/location|city|cidade|endere|address/.test(haystack) && !/relocat/.test(haystack)) {
      val = resume.basics?.location || '';
    } else if (/based\\s+in\\s+brazil|reside\\s+in\\s+brazil|located\\s+in\\s+brazil|mora\\s+no\\s+brasil|reside\\s+no\\s+brasil/.test(haystack)) {
      const inBr = /brazil|brasil|recife|s[ãa]o\\s+paulo|rio\\s+de\\s+janeiro|belo\\s+horizonte|curitiba|porto\\s+alegre|fortaleza|salvador|florian[óo]polis|\\b(pe|sp|rj|mg|rs|pr|sc|ba|ce|df)\\b/i.test(resume.basics?.location || '');
      const ans = inBr ? (isPt ? 'Sim' : 'Yes') : (isPt ? 'Não' : 'No');
      val = f.type === 'select' ? (matchSelectOption(f.options, [ans, 'Yes', 'Sim']) || ans) : ans;
      reasoning = 'Verified Brazil residence from Resume Location';
    } else if (/data\\s+privacy|privacy\\s+policy|lgpd|gdpr|transcrib|artificial\\s+intelligence\\s+tools|intelig[êe]ncia\\s+artificial|pol[ií]tica\\s+de\\s+privacidade|encourage\\s+ai\\s+on\\s+the\\s+technical|ai\\s+standing\\s+in\\s+for\\s+you|ai\\s+assistance/.test(haystack)) {
      val = f.type === 'select'
        ? (matchSelectOption(f.options, ['Yes', 'I agree', 'I understand', 'Acknowledge', 'Accept', 'Sim', 'Concordo']) || 'Yes')
        : 'Yes';
      reasoning = 'Standard data privacy / AI interview policy acknowledgement';
    } else if (/authorization\\s+to\\s+(?:live\\s+and\\s+)?work\\s+in\\s+your\\s+country|legally\\s+authorized\\s+to\\s+work\\s+in\\s+(?:brazil|your\\s+country)|autoriza[çc][aã]o\\s+para\\s+(?:viver\\s+e\\s+)?trabalhar/.test(haystack)) {
      const ans = isPt ? 'Sim' : 'Yes';
      val = f.type === 'select' ? (matchSelectOption(f.options, [ans, 'Yes', 'Sim']) || ans) : ans;
      reasoning = 'Verified legal work authorization in Brazil';
    } else if (/\\b(are\\s+you|do\\s+you|can\\s+you|comfortable|willing|able\\s+to)\\b.*\\b(english|ingl[êe]s)\\b/.test(haystack)) {
      const ans = isPt ? 'Sim' : 'Yes';
      val = f.type === 'select' ? (matchSelectOption(f.options, [ans, 'Yes', 'Sim']) || ans) : ans;
      reasoning = 'Confirmed comfort working in English-speaking teams (C1/Fluent)';
    } else if (/english|ingl[êe]s/.test(haystack)) {
      const eng = (resume.languages || []).find((l) => /english|ingl[êe]s/i.test(l.name || ''));
      const prof = (eng?.proficiency || 'Fluent / C1').toLowerCase();
      const cands = /native|nativo|c2/.test(prof)
        ? ['C2', 'Fluent', 'Fluente', 'Native', 'C1', 'Advanced']
        : /fluent|fluente|c1/.test(prof)
        ? ['Fluent', 'C1', 'Fluente', 'C2', 'Advanced', 'Avançado']
        : /advanced|avan[çc]ado|b2/.test(prof)
        ? ['Advanced', 'C1', 'B2', 'Avançado']
        : ['Intermediate', 'B1', 'B2', 'Intermediário'];
      val = f.type === 'select' ? (matchSelectOption(f.options, cands) || cands[0]) : (eng?.proficiency || 'Fluent');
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
    } else if (/how\\s+did\\s+you\\s+hear|onde\\s+(?:soube|ficou\\s+sabendo|encontrou)|referral\\s+source|como\\s+chegou/.test(haystack)) {
      val = f.type === 'select'
        ? (matchSelectOption(f.options, ['Job Board', 'LinkedIn', 'Online Job Board', 'Company Website', 'Site de Vagas', 'Other', 'Outro']) || 'LinkedIn')
        : 'LinkedIn';
      reasoning = 'Standard application source attribution';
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
  // Keep chrome.storage.local lightweight (<150KB total): strip huge JD descriptions from cached entries
  const compactEntry = {
    ...entry,
    job: entry?.job
      ? {
          title: entry.job.title,
          company: entry.job.company,
          location: entry.job.location,
          salary: entry.job.salary,
          url: entry.job.url,
          language: entry.job.language,
          description: String(entry.job.description || '').slice(0, 400),
        }
      : null,
  };
  state.scanCache[cacheKey] = compactEntry;
  const keys = Object.keys(state.scanCache);
  if (keys.length > SCAN_CACHE_MAX) {
    keys
      .sort((a, b) => (state.scanCache[a]?.savedAt || 0) - (state.scanCache[b]?.savedAt || 0))
      .slice(0, keys.length - SCAN_CACHE_MAX)
      .forEach((oldKey) => delete state.scanCache[oldKey]);
  }
  await chrome.storage.local.set({ [SCAN_CACHE_KEY]: state.scanCache }).catch(() => {});
  renderSavedScansList();
}

function renderSavedScansList() {
  if (!el.savedScansBox) return;
  const entries = Object.values(state.scanCache || {})
    .filter((e) => e && e.job && e.evidence)
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  if (entries.length === 0) {
    el.savedScansBox.innerHTML = '<div class="muted">Nenhuma vaga analisada em cache ainda.</div>';
    return;
  }

  let html = '<div class="muted" style="font-weight:600; margin-bottom:4px;">Histórico de Vagas (' + entries.length + ')</div>';
  html += '<div style="display:flex; flex-direction:column; gap:5px;">';
  for (const item of entries.slice(0, 12)) {
    const score = computeMatchScore(item.evidence);
    html += '<div class="saved-item">'
      + '<button type="button" class="saved-item-btn" data-open-url="' + escapeHtml(item.job.url) + '">'
      + '<div style="font-weight:600; font-size:0.917rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + escapeHtml(item.job.title) + '</div>'
      + '<div class="muted" style="font-size:0.833rem;">' + escapeHtml(item.job.company) + (item.savedToTracker ? ' · ★ Salva' : '') + '</div>'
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
  const existing = tabs.find((tTab) => tTab.id && tTab.url && tTab.url.includes(originHost));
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
    throw new Error('Could not find an authenticated VagaPilot tab. Open VagaPilot Web App and retry.');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: vpTab.id },
    args: [endpoint, reqBody],
    func: async (ep, body) => {
      try {
        const response = await fetch(ep.indexOf('/api/') === 0 ? ep : '/api/ai/' + ep, {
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
    throw new Error('Unable to relay request through the VagaPilot tab. Reload VagaPilot and retry.');
  }
  if (outcome.needsSignIn) {
    state.needsAuthTab = true;
    throw new Error('Your VagaPilot tab needs sign-in. Open VagaPilot and retry.');
  }
  if (!outcome.ok) {
    throw new Error(outcome.data?.error || outcome.error || 'Request failed (' + outcome.status + ')');
  }
  return outcome.data;
}

async function apiPost(endpoint, payload) {
  state.needsAuthTab = false;
  const reqBody = { ...payload, autoRedact: Boolean(state.settings.lgpdAutoRedact) };

  if (state.preferTabRelay) {
    return relayViaVagaPilotTab(endpoint, reqBody);
  }

  const url = state.apiOrigin.replace(/\\/+$/, '') + (endpoint.indexOf('/api/') === 0 ? endpoint : '/api/ai/' + endpoint);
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
    state.preferTabRelay = true;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
      throw err;
    }
  }

  return relayViaVagaPilotTab(endpoint, reqBody);
}

// Self-contained live page DOM extractor (also executed directly by the 10-site Playwright QA harness)
function extractLivePageDom() {
  const docTitle = document.title || '';
  const metaSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '';

  const collectRoots = (root, out = []) => {
    if (!root || out.includes(root)) return out;
    out.push(root);
    let elems = [];
    try { elems = Array.from(root.querySelectorAll('*')); } catch { elems = []; }
    for (const node of elems) {
      if (node.shadowRoot) collectRoots(node.shadowRoot, out);
      if (node.tagName === 'IFRAME') {
        try {
          if (node.contentDocument && node.contentDocument.body) {
            collectRoots(node.contentDocument, out);
          }
        } catch {
          // Cross-origin iframe — skip safely
        }
      }
    }
    return out;
  };
  const allRoots = collectRoots(document, []);
  const queryAllDeep = (selector) => {
    const list = [];
    const seen = new Set();
    for (const r of allRoots) {
      let found = [];
      try { found = Array.from(r.querySelectorAll(selector)); } catch { found = []; }
      for (const n of found) {
        if (!seen.has(n)) {
          seen.add(n);
          list.push(n);
        }
      }
    }
    return list;
  };

  // Dedicated board-specific selectors first (RemoteOK active expanded job, Hiring.cafe modal, LinkedIn detail pane)
  // so multi-job listing pages NEVER pollute the active job description with 50 unrelated rows!
  const hostLower = (location.hostname || '').toLowerCase();
  const dedicatedSelectors = hostLower.includes('remoteok.com')
    ? ['tr.expand .markdown', 'tr.expand .description', '.description .markdown', '.markdown']
    : hostLower.includes('hiring.cafe') || hostLower.includes('hiringcafe.com')
      ? ['[role="dialog"]', '.job-details', 'main']
      : hostLower.includes('linkedin.com')
        ? ['.jobs-search__job-details--container', '.jobs-description__content', '.scaffold-layout__detail', 'main']
        : [];
  const containerSelectors = [
    ...dedicatedSelectors,
    '#grnhse_app',
    '.posting-page',
    'main',
    '[role="main"]',
    'article',
    '.job-post-content',
    '.ashby-job-posting-brief-description',
    '[data-ui="job-description"]',
    '[data-testid="job-description"]',
    '.job-description',
    '.entry-content',
    '#content',
  ];
  let mainContainer = document.body;
  let bestLen = 0;
  for (const sel of dedicatedSelectors) {
    const elNode = document.querySelector(sel);
    if (!elNode) continue;
    const len = (elNode.innerText || elNode.textContent || '').trim().length;
    if (len >= 350) {
      mainContainer = elNode;
      bestLen = len;
      break;
    }
  }
  if (bestLen === 0) {
    for (const sel of containerSelectors) {
      const elNode = document.querySelector(sel);
      if (!elNode) continue;
      const len = (elNode.innerText || elNode.textContent || '').trim().length;
      if (len > bestLen && len >= 300) {
        bestLen = len;
        mainContainer = elNode;
      }
    }
  }

  const isGenericHeading = (txt) => {
    const clean = String(txt || '').trim();
    if (!clean || clean.length < 3 || clean.length > 110) return true;
    if (/^(details(\\s*\\|.*)?|careers|jobs|open positions|job details|apply|apply now|overview|description|about us|application|candidatura|personal information|contact information|profile|my information|informações pessoais)$/i.test(clean)) return true;
    if (metaSite && clean.toLowerCase() === metaSite.trim().toLowerCase()) return true;
    return false;
  };
  const primaryTitleEl = document.querySelector('[data-ui="overview-title"], [data-testid="job-title"], .posting-headline h2, h1');
  const primaryTitle = (primaryTitleEl?.textContent || '').replace(/\\s+/g, ' ').trim();
  const headingCandidates = Array.from(
    (mainContainer || document).querySelectorAll('h1, h2')
  )
    .map((n) => (n.textContent || '').replace(/\\s+/g, ' ').trim())
    .filter((txt) => !isGenericHeading(txt));
  const title = (!isGenericHeading(primaryTitle) ? primaryTitle : '') || headingCandidates[0] || docTitle || 'Job Posting';

  const locEl = document.querySelector(
    '[data-ui="job-location"], [data-testid*="location"], .posting-categories .location, .ashby-job-posting-location, .location, [class*="job-location"], [class*="jobLocation"]'
  );
  let detectedLocation = (locEl?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 72);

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
      // Ignore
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

  if (!detectedLocation) {
    const locMatch = rawText.slice(0, 1000).match(/\\b(Remote\\s*(?:[-·/]|in)?\\s*(?:LATAM|Brazil|Brasil|US|USA|Global|Worldwide)?|LATAM|Recife|S[ãa]o Paulo|Hybrid|H[íi]brido|Remoto)\\b/i);
    if (locMatch) detectedLocation = locMatch[0].trim();
  }
  let detectedSalary = '';
  const salMatch = rawText.slice(0, 4000).match(/(?:\\$|USD\\s*|R\\$\\s*|€\\s*)[\\d.,]+k?(?:\\s*[-–to]+\\s*(?:\\$|USD\\s*|R\\$\\s*|€\\s*)?[\\d.,]+k?)?(?:\\s*(?:\\/|per\\s*)?(?:year|yr|month|mo|m[eê]s|ano))?/i);
  if (salMatch && /\\d{3,}|\\d+k/i.test(salMatch[0])) {
    detectedSalary = salMatch[0].trim();
  }

  // Detect Education & Experience dynamic repeater sections (+ Add buttons)
  const allButtons = queryAllDeep('button, a[role="button"], [role="button"]');
  let hasEduRepeater = false;
  let hasExpRepeater = false;
  for (const btn of allButtons) {
    const btnText = (btn.textContent || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const looksLikeAdd = /^\\+?\\s*(add|adicionar|new|novo)/.test(btnText) || /add\\s+(education|experience|employment|position|another)|adicionar\\s+(forma|experi)/.test(btnText);
    if (!looksLikeAdd) continue;
    let ctx = btnText;
    let cur = btn.parentElement;
    for (let d = 0; d < 4 && cur; d += 1) {
      ctx += ' ' + (cur.getAttribute('data-ui') || '') + ' ' + (cur.getAttribute('id') || '') + ' ' + (cur.className || '');
      const heading = cur.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > label, :scope > span, :scope > div > span');
      if (heading) ctx += ' ' + (heading.textContent || '');
      cur = cur.parentElement;
    }
    ctx = ctx.toLowerCase();
    if (/education|forma[çc][aã]o|educa[çc][aã]o|academic/.test(ctx)) hasEduRepeater = true;
    if (/experience|experi[êe]ncia|employment|work\\s*history|position/.test(ctx)) hasExpRepeater = true;
  }

  const fields = [];
  const nodes = queryAllDeep('input, textarea, select, [role="combobox"]');
  let idx = 0;
  const seenNodes = new Set();
  const seenRadioNames = new Set();

  nodes.forEach((node) => {
    if (seenNodes.has(node)) return;
    seenNodes.add(node);
    const tag = node.tagName.toLowerCase();
    const rawType = tag === 'input' ? (node.getAttribute('type') || 'text').toLowerCase() : tag;
    const role = (node.getAttribute('role') || '').toLowerCase();
    const clsStr = (node.className || '').toString();
    const idStr = (node.id || '').toLowerCase();
    const isFile = rawType === 'file';
    const isRadio = rawType === 'radio';
    const isCheckbox = rawType === 'checkbox';
    const isCombobox = role === 'combobox' && tag !== 'select';

    // Skip dummy hidden Greenhouse Remix requiredInput clones, intl-tel-input search inputs & reCAPTCHA hidden textareas
    if (
      clsStr.includes('requiredInput') ||
      clsStr.includes('iti__search-input') ||
      idStr.includes('g-recaptcha-response') ||
      (node.getAttribute('name') || '').toLowerCase() === 'g-recaptcha-response'
    ) {
      return;
    }

    if (['hidden', 'submit', 'button', 'search'].includes(rawType)) return;
    if (isCheckbox) {
      const isReqCb = node.hasAttribute('required') || node.getAttribute('aria-required') === 'true';
      const cbText = ((node.closest('label')?.textContent || node.closest('.field, .checkbox, [class*="checkbox"], [class*="consent"]')?.textContent || '')).toLowerCase();
      if (!isReqCb && !/privacy|privacidade|lgpd|gdpr|terms|termos|consent|agree|concordo|acknowledge/.test(cbText)) {
        return;
      }
    }

    if (isRadio) {
      const rName = node.getAttribute('name') || '';
      if (!rName || seenRadioNames.has(rName)) return;
      seenRadioNames.add(rName);
      const docOwner = node.ownerDocument || document;
      const groupNodes = Array.from(docOwner.querySelectorAll('input[type="radio"][name="' + CSS.escape(rName) + '"]'));
      if (groupNodes.length < 2) return;
      const groupOpts = groupNodes.map((rn) => {
        const lFor = rn.id ? docOwner.querySelector('label[for="' + CSS.escape(rn.id) + '"]')?.textContent?.trim() : '';
        const lWrap = rn.closest('label')?.textContent?.trim() || '';
        return (lFor || lWrap || rn.value || '').replace(/\\s+/g, ' ').trim();
      }).filter(Boolean);
      const container = node.closest('fieldset, .field, .form-item, [class*="question"], [class*="field"]');
      const qLabel = (container?.querySelector('legend, label, h4, p')?.textContent || rName).replace(/\\s+/g, ' ').trim();
      idx += 1;
      const vpId = 'vp-field-' + idx;
      groupNodes.forEach((rn) => rn.setAttribute('data-vagapilot-id', vpId));
      fields.push({
        id: vpId,
        name: rName,
        label: qLabel.slice(0, 160),
        type: 'select',
        isRadioGroup: true,
        required: node.hasAttribute('required') || node.getAttribute('aria-required') === 'true',
        placeholder: '',
        options: groupOpts,
      });
      return;
    }

    const docOwner = node.ownerDocument || document;
    let label = '';
    if (node.id) {
      const lEl = docOwner.querySelector('label[for="' + CSS.escape(node.id) + '"]');
      if (lEl) label = lEl.textContent.trim();
    }
    if (!label) {
      const labelledBy = node.getAttribute('aria-labelledby');
      if (labelledBy) {
        const lbEl = docOwner.getElementById(labelledBy);
        if (lbEl) label = lbEl.textContent.trim();
      }
    }
    if (!label) {
      const parentLabel = node.closest('label');
      if (parentLabel) label = parentLabel.textContent.trim();
    }
    if (!label) {
      const wrapper = node.closest('.form-item, .field, .field-wrapper, [data-ui], [class*="field"], [class*="input"]');
      const wLabel = wrapper?.querySelector('label, legend');
      if (wLabel) label = wLabel.textContent.trim();
    }
    if (!label) {
      label = node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.getAttribute('name') || (isFile ? 'Resume / CV Upload' : 'Field ' + (idx + 1));
    }

    if (isFile) {
      const accept = (node.getAttribute('accept') || '').toLowerCase();
      const wrapText = (node.closest('.field, .form-item, [class*="field"], [class*="upload"], [class*="autofill"], section, div')?.textContent || '').slice(0, 260);
      const fileHay = (label + ' ' + wrapText + ' ' + (node.getAttribute('name') || '') + ' ' + (node.getAttribute('id') || '') + ' ' + (node.getAttribute('data-ui') || '')).toLowerCase();
      if (
        (accept && accept.includes('image/') && !accept.includes('pdf') && !accept.includes('doc')) ||
        /autofill\\s+from\\s+resume|autofill\\s+key\\s+application/.test(fileHay) ||
        (/\\b(photo|avatar|headshot|picture|foto|imagem|medical\\s+report|laudo|pwd|pcd|cover\\s*letter|carta\\s+de\\s+apresenta)\\b/.test(fileHay) && !/\\b(_systemfield_resume|resume\\/cv|curr[ií]culo)\\b/.test(fileHay))
      ) {
        return;
      }
    } else {
      try {
        const style = (node.ownerDocument?.defaultView || window).getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return;
      } catch {
        // Ignore
      }
    }

    idx += 1;
    const vpId = node.getAttribute('data-vagapilot-id') || ('vp-field-' + idx);
    node.setAttribute('data-vagapilot-id', vpId);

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

  return {
    title,
    docTitle,
    metaSite,
    detectedLocation,
    detectedSalary,
    detectedRepeaters: { education: hasEduRepeater, experience: hasExpRepeater },
    rawText,
    fields,
    href: window.location.href,
  };
}

// Self-contained live page injector: flat fields + selects + comboboxes + radio groups + PDF upload + Education/Experience +Add repeaters!
async function injectFieldsAndRepeaters(items, pdfBytes, cvProfile) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let filledCount = 0;
  let repeaterEducationCount = 0;
  let repeaterExperienceCount = 0;
  let repeaterFieldCount = 0;

  const collectRoots = (root, out = []) => {
    if (!root || out.includes(root)) return out;
    out.push(root);
    let elems = [];
    try { elems = Array.from(root.querySelectorAll('*')); } catch { elems = []; }
    for (const node of elems) {
      if (node.shadowRoot) collectRoots(node.shadowRoot, out);
      if (node.tagName === 'IFRAME') {
        try {
          if (node.contentDocument && node.contentDocument.body) collectRoots(node.contentDocument, out);
        } catch {
          // Cross-origin iframe
        }
      }
    }
    return out;
  };
  const queryAllDeep = (selector) => {
    const roots = collectRoots(document, []);
    const list = [];
    const seen = new Set();
    for (const r of roots) {
      let found = [];
      try { found = Array.from(r.querySelectorAll(selector)); } catch { found = []; }
      for (const n of found) {
        if (!seen.has(n)) {
          seen.add(n);
          list.push(n);
        }
      }
    }
    return list;
  };

  const setNativeValue = (node, val, skipBlur = false) => {
    const win = node.ownerDocument?.defaultView || window;
    const tag = node.tagName.toLowerCase();
    const proto = tag === 'textarea' ? win.HTMLTextAreaElement.prototype : tag === 'select' ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(node, val);
    else node.value = val;
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
    if (!skipBlur) node.dispatchEvent(new Event('blur', { bubbles: true }));
  };

  const highlightGreen = (node) => {
    try {
      node.style.outline = '2px solid #10b981';
      node.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
    } catch {
      // Ignore
    }
  };

  const fillSelectNode = (node, rawVal) => {
    const target = String(rawVal || '').trim().toLowerCase();
    if (!target) return false;
    const opts = Array.from(node.options || []);
    const matchOpt =
      opts.find((o) => o.text.trim().toLowerCase() === target || o.value.trim().toLowerCase() === target) ||
      opts.find((o) => {
        const ot = o.text.trim().toLowerCase();
        return ot && !/^-?\\s*(select|selecione|choose|escolha)\\s*-?$/i.test(ot) && (ot.includes(target) || (target.length > 2 && target.includes(ot)));
      });
    if (!matchOpt) return false;
    setNativeValue(node, matchOpt.value);
    highlightGreen(node);
    return true;
  };

  // Phase A: Fill flat mapped fields, selects, comboboxes, radio groups, and CV PDF upload
  for (const m of items || []) {
    const matchedNodes = queryAllDeep('[data-vagapilot-id="' + CSS.escape(m.fieldId) + '"]');
    if (!matchedNodes.length || !m.value) continue;
    const node = matchedNodes[0];
    const tag = node.tagName.toLowerCase();
    const type = tag === 'input' ? (node.getAttribute('type') || 'text').toLowerCase() : tag;
    const role = (node.getAttribute('role') || '').toLowerCase();

    if (type === 'radio') {
      const target = String(m.value).trim().toLowerCase();
      const docOwner = node.ownerDocument || document;
      const hitRadio = matchedNodes.find((rn) => {
        const lFor = rn.id ? docOwner.querySelector('label[for="' + CSS.escape(rn.id) + '"]')?.textContent?.trim() : '';
        const lWrap = rn.closest('label')?.textContent?.trim() || '';
        const txt = (lFor || lWrap || rn.value || '').trim().toLowerCase();
        return txt === target || txt.includes(target);
      });
      if (hitRadio) {
        hitRadio.click();
        hitRadio.dispatchEvent(new Event('change', { bubbles: true }));
        highlightGreen(hitRadio.closest('label') || hitRadio);
        filledCount += 1;
      }
      continue;
    }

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
          if (dropTarget) highlightGreen(dropTarget);
          filledCount += 1;
        } catch {
          // Ignore browser-restricted file inputs
        }
      }
      continue;
    }

    if (type === 'checkbox') {
      const shouldCheck = String(m.value).toLowerCase() !== 'false' && String(m.value).toLowerCase() !== 'no';
      if (Boolean(node.checked) !== shouldCheck) {
        node.click();
        node.dispatchEvent(new Event('change', { bubbles: true }));
      }
      highlightGreen(node.closest('label') || node);
      filledCount += 1;
      continue;
    }

    if (tag === 'select') {
      if (fillSelectNode(node, m.value)) filledCount += 1;
      continue;
    }

    if (role === 'combobox') {
      const controlWrap = node.closest('.select__control, [class*="select__control"], [class*="combobox"]') || node.parentElement || node;
      const rawComboVal = String(m.value || '').trim();
      const ynMatch = rawComboVal.match(/^(yes|no|sim|n[ãa]o)\\b/i);
      const cleanVal = ynMatch && rawComboVal.length > 16 ? ynMatch[1] : rawComboVal;
      const targetLower = cleanVal.toLowerCase();

      const buildSemanticCandidates = (valLow) => {
        const list = [valLow];
        if (/^(yes|sim|true|agree|i agree|acknowledge|accept|concordo|aceito)\\b/.test(valLow)) {
          list.push('yes', 'sim', 'i agree', 'i understand', 'understood', 'agree', 'acknowledge', 'i acknowledge', 'accept', 'confirm', 'concordo', 'aceito', 'ciente');
        } else if (/^(no|n[ãa]o|false|none|decline|disagree)\\b/.test(valLow)) {
          list.push('no', 'não', 'nao', 'no, i do not', 'i do not have a disability', 'none', 'prefer not to say', 'prefiro não informar', 'decline', 'disagree');
        } else if (/prefer\\s+not|prefiro\\s+n[ãa]o|decline|wish\\s+to\\s+answer/.test(valLow)) {
          list.push('prefer not to say', "i don't wish to answer", 'decline to self-identify', 'decline', 'prefiro não informar', 'não desejo informar', 'não quero responder', 'other');
        } else if (/bachelor|bacharel|b\\.?s\\.?|gradua/.test(valLow)) {
          list.push("bachelor's degree", "bachelor's", 'bachelor', 'b.s.', 'b.a.', 'bs', 'graduação', 'bacharelado', 'undergraduate');
        } else if (/master|mestr|m\\.?s\\.?|mba/.test(valLow)) {
          list.push("master's degree", "master's", 'master', 'm.s.', 'mba', 'mestrado');
        } else if (/software\\s+engineering|computer\\s+science|information\\s+technology|engenharia\\s+de\\s+software/.test(valLow)) {
          list.push('software engineering', 'computer science', 'computer engineering', 'information technology', 'information systems', 'ciência da computação', 'engenharia de software', 'other');
        } else if (/fluent|fluente|c2|c1|advanced|avan[çc]ado|proficient|native/.test(valLow)) {
          list.push('fluent', 'c2', 'c1', 'advanced', 'proficient', 'fluente', 'avançado', 'avancado', 'bilingual', 'native', 'professional');
        } else if (/brazil|brasil/.test(valLow)) {
          list.push('brazil', 'brasil');
        }
        // For city/location strings like "Recife, PE, Brazil", also allow matching the city token ("recife")
        const commaCity = valLow.split(',')[0]?.trim();
        if (commaCity && commaCity.length >= 3 && commaCity !== valLow) {
          list.push(commaCity);
        }
        return Array.from(new Set(list));
      };

      const findBestListboxOption = () => {
        const isVisibleOption = (o) => {
          if (!o || (o.closest && o.closest('.iti__country-list, .iti__dropdown-content'))) return false;
          const r = o.getBoundingClientRect ? o.getBoundingClientRect() : { width: 1, height: 1 };
          if (r.width === 0 || r.height === 0) return false;
          const txt = (o.textContent || '').trim().toLowerCase();
          return Boolean(txt && !/^(no options|loading|carregando|nenhuma op)/.test(txt));
        };

        let opts = [];
        // Priority 1: Exact ARIA listbox owned by THIS combobox (React-Select sets aria-controls when open!)
        const controlsId = node.getAttribute('aria-controls') || node.getAttribute('aria-owns');
        if (controlsId) {
          const lb = (node.ownerDocument || document).getElementById(controlsId);
          if (lb) {
            opts = Array.from(lb.querySelectorAll('[role="option"], [class*="select__option"], li, div[id*="-option-"]')).filter(isVisibleOption);
          }
        }
        // Priority 2: Local select container menu
        if (opts.length === 0) {
          const menuRoot =
            node.closest('.select, [class*="select__container"], [class*="select-shell"], [class*="field"], [class*="question"]') || document;
          opts = Array.from(
            menuRoot.querySelectorAll('.select__option, [class*="select__option"], [id*="react-select"][id*="-option-"], [role="option"]')
          ).filter(isVisibleOption);
        }
        // Priority 3: Global visible React-Select / listbox options (excluding hidden intl-tel-input country list)
        if (opts.length === 0) {
          opts = queryAllDeep('.select__option, [class*="select__option"], [id*="react-select"][id*="-option-"], [role="option"]').filter(isVisibleOption);
        }
        if (opts.length === 0) return null;

        const cands = buildSemanticCandidates(targetLower);
        for (const c of cands) {
          const exact = opts.find((o) => (o.textContent || '').trim().toLowerCase() === c);
          if (exact) return exact;
        }
        for (const c of cands) {
          const sub = opts.find((o) => {
            const txt = (o.textContent || '').trim().toLowerCase();
            return txt.startsWith(c) || txt.includes(c) || (c.length > 3 && c.includes(txt));
          });
          if (sub) return sub;
        }
        if (/^(yes|sim|agree|i agree|acknowledge|accept)/.test(targetLower) && opts.length <= 2) {
          const positive = opts.find((o) => !/\\b(no|n[ãa]o|disagree|decline|do not|don't)\\b/i.test(o.textContent || ''));
          if (positive) return positive;
        }
        return null;
      };

      // Step 1: Open React-Select / Radix / Greenhouse combobox via PointerEvent + MouseEvent(button:0) on .select__control
      const evInit = { bubbles: true, cancelable: true, button: 0 };
      if (typeof PointerEvent === 'function') {
        controlWrap.dispatchEvent(new PointerEvent('pointerdown', evInit));
      }
      controlWrap.dispatchEvent(new MouseEvent('mousedown', evInit));
      node.focus();
      controlWrap.dispatchEvent(new MouseEvent('mouseup', evInit));
      await sleep(220);

      let hit = findBestListboxOption();
      if (!hit) {
        node.focus();
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
        await sleep(220);
        hit = findBestListboxOption();
      }

      // Step 2: If async/searchable list still didn't show target, type value to filter and poll for async results (e.g., Greenhouse Location / School)
      const fieldHint = (String(m.label || '') + ' ' + String(node.id || '') + ' ' + String(node.getAttribute('name') || '')).toLowerCase();
      const tryAsyncSearch = async (queryText) => {
        if (!queryText || tag !== 'input') return null;
        setNativeValue(node, '', true);
        await sleep(60);
        setNativeValue(node, queryText, true);
        for (let poll = 0; poll < 6; poll += 1) {
          await sleep(180);
          const found = findBestListboxOption();
          if (found) return found;
        }
        return null;
      };

      if (!hit && tag === 'input') {
        hit = await tryAsyncSearch(cleanVal);
      }
      // Async Location fallback: "Recife, PE, Brazil" -> "Recife, Brazil" -> "Recife"
      if (!hit && tag === 'input' && /location|city|cidade/.test(fieldHint)) {
        const cityOnly = cleanVal.split(',')[0]?.trim();
        if (cityOnly && cityOnly !== cleanVal) {
          hit = await tryAsyncSearch(cityOnly + ', Brazil');
          if (!hit) hit = await tryAsyncSearch(cityOnly);
        }
      }
      // Async Greenhouse School / Discipline fallback when Brazilian university/major isn't in US catalog
      if (!hit && tag === 'input' && /school|university|college|institution|discipline|major/.test(fieldHint)) {
        if (/discipline|major/.test(fieldHint)) {
          hit = await tryAsyncSearch('Computer Science');
        }
        if (!hit) {
          const fallbackQueries = /school|university|college|institution/.test(fieldHint)
            ? ['Other', 'Not Listed', 'Unlisted', 'Brazil']
            : ['Other'];
          for (const fq of fallbackQueries) {
            setNativeValue(node, '', true);
            await sleep(60);
            setNativeValue(node, fq, true);
            for (let poll = 0; poll < 5; poll += 1) {
              await sleep(200);
              const optsNow = queryAllDeep('.select__option, [class*="select__option"], [id*="react-select"][id*="-option-"], [role="option"]').filter((o) => {
                const r = o.getBoundingClientRect ? o.getBoundingClientRect() : { width: 0, height: 0 };
                const tx = (o.textContent || '').trim().toLowerCase();
                return r.width > 0 && r.height > 0 && tx && !/^(no options|loading|carregando|nenhuma op)/.test(tx);
              });
              if (optsNow.length > 0) {
                hit =
                  optsNow.find((o) => /\\b(other|not\\s+listed|unlisted|outro)\\b/i.test(o.textContent || '')) ||
                  optsNow[0];
                break;
              }
            }
            if (hit) break;
          }
        }
      }

      if (hit) {
        if (typeof PointerEvent === 'function') {
          hit.dispatchEvent(new PointerEvent('pointerdown', evInit));
        }
        hit.dispatchEvent(new MouseEvent('mousedown', evInit));
        hit.dispatchEvent(new MouseEvent('mouseup', evInit));
        hit.click();
        await sleep(150);
        highlightGreen(controlWrap);
        filledCount += 1;
      } else if (tag === 'input' && cleanVal) {
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
        await sleep(100);
        highlightGreen(controlWrap);
        filledCount += 1;
      }
      continue;
    }

    setNativeValue(node, m.value);
    highlightGreen(node);
    filledCount += 1;
  }

  // Phase B: Dynamic Education & Experience Repeater Engine (+ Add sub-forms like Workable, Greenhouse, SmartRecruiters, Breezy)
  const parseDateParts = (rawDate) => {
    const raw = String(rawDate || '').trim();
    const isPresent = /\\b(present|current|atual|atualmente|now|ongoing|hoje)\\b/i.test(raw);
    const ym = raw.match(/\\b((?:19|20)\\d{2})\\b/);
    const year = ym ? ym[1] : '';
    const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthsPt = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const rxMap = [
      [/\\b(jan|janeiro|january)\\b/i, 1], [/\\b(feb|fev|fevereiro|february)\\b/i, 2],
      [/\\b(mar|mar[çc]o|march)\\b/i, 3], [/\\b(apr|abr|abril|april)\\b/i, 4],
      [/\\b(may|mai|maio)\\b/i, 5], [/\\b(jun|junho|june)\\b/i, 6],
      [/\\b(jul|julho|july)\\b/i, 7], [/\\b(aug|ago|agosto|august)\\b/i, 8],
      [/\\b(sep|sept|set|setembro|september)\\b/i, 9], [/\\b(oct|out|outubro|october)\\b/i, 10],
      [/\\b(nov|novembro|november)\\b/i, 11], [/\\b(dec|dez|dezembro|december)\\b/i, 12],
    ];
    let mNum = null;
    const isoM = raw.match(/\\b(?:19|20)\\d{2}[-\\/](0?[1-9]|1[0-2])\\b/);
    const slashM = raw.match(/\\b(0?[1-9]|1[0-2])[-\\/](?:19|20)\\d{2}\\b/);
    if (isoM) mNum = Number(isoM[1]);
    else if (slashM) mNum = Number(slashM[1]);
    else {
      for (const [rx, n] of rxMap) {
        if (rx.test(raw)) { mNum = n; break; }
      }
    }
    const mPad = mNum ? String(mNum).padStart(2, '0') : '';
    return {
      year,
      mNum,
      mPad,
      mEn: mNum ? monthsEn[mNum - 1] : '',
      mShort: mNum ? monthsShort[mNum - 1] : '',
      mPt: mNum ? monthsPt[mNum - 1] : '',
      isoMonth: year && mPad ? year + '-' + mPad : year ? year + '-01' : '',
      slashMY: year && mPad ? mPad + '/' + year : year,
      isPresent,
    };
  };

  const getControlKeyText = (ctrl) => {
    const docOwner = ctrl.ownerDocument || document;
    let lbl = '';
    if (ctrl.id) lbl = docOwner.querySelector('label[for="' + CSS.escape(ctrl.id) + '"]')?.textContent || '';
    if (!lbl) lbl = ctrl.closest('label')?.textContent || '';
    if (!lbl) {
      const wrap = ctrl.closest('.field, .form-item, [data-ui], [class*="field"], [class*="input"], div');
      lbl = wrap?.querySelector('label, legend')?.textContent || '';
    }
    return (lbl + ' ' + (ctrl.getAttribute('name') || '') + ' ' + (ctrl.getAttribute('id') || '') + ' ' + (ctrl.getAttribute('aria-label') || '') + ' ' + (ctrl.getAttribute('placeholder') || '') + ' ' + (ctrl.getAttribute('data-ui') || '')).toLowerCase();
  };

  const fillDateControl = (ctrl, parsed) => {
    if (!parsed || parsed.isPresent || (!parsed.year && !parsed.mNum)) return false;
    const tag = ctrl.tagName.toLowerCase();
    const type = tag === 'input' ? (ctrl.getAttribute('type') || 'text').toLowerCase() : tag;
    const key = getControlKeyText(ctrl);
    const ph = (ctrl.getAttribute('placeholder') || '').toLowerCase();
    const isMonthOnly = /\\b(month|m[eê]s)\\b/.test(key) && !/\\b(year|ano)\\b/.test(key);
    const isYearOnly = /\\b(year|ano)\\b/.test(key) && !/\\b(month|m[eê]s)\\b/.test(key);

    if (type === 'month' && parsed.isoMonth) { setNativeValue(ctrl, parsed.isoMonth); highlightGreen(ctrl); return true; }
    if (type === 'date' && parsed.isoMonth) { setNativeValue(ctrl, parsed.isoMonth + '-01'); highlightGreen(ctrl); return true; }
    if (tag === 'select') {
      const cands = isYearOnly
        ? [parsed.year]
        : isMonthOnly
        ? [parsed.mEn, parsed.mShort, parsed.mPt, parsed.mPad, parsed.mNum ? String(parsed.mNum) : '']
        : [parsed.year, parsed.slashMY];
      for (const c of cands) {
        if (c && fillSelectNode(ctrl, c)) return true;
      }
      return false;
    }
    let val = parsed.slashMY || parsed.year;
    if (isYearOnly) val = parsed.year;
    else if (isMonthOnly) val = parsed.mPad || parsed.mEn;
    else if (/yyyy\\s*-\\s*mm/.test(ph)) val = parsed.isoMonth;
    else if (/mm\\s*\\/\\s*yyyy/.test(ph)) val = parsed.slashMY;
    if (!val) return false;
    setNativeValue(ctrl, val);
    highlightGreen(ctrl);
    return true;
  };

  const findRepeaterAddButton = (kind) => {
    const kindRx = kind === 'education'
      ? /education|forma[çc][aã]o|educa[çc][aã]o|academic/i
      : /experience|experi[êe]ncia|employment|work\\s*history|position/i;
    const btns = queryAllDeep('button, a[role="button"], [role="button"]');
    for (const btn of btns) {
      if (btn.disabled) continue;
      const bTxt = (btn.textContent || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
      if (/submit|apply|send|enviar|candidatar|cancel|delete|remove/i.test(bTxt)) continue;
      const looksLikeAdd = /^\\+?\\s*(add|adicionar|new|novo)/i.test(bTxt) || /add\\s+(education|experience|employment|position|another)|adicionar\\s+(forma|experi)/i.test(bTxt);
      if (!looksLikeAdd) continue;
      if (kindRx.test(bTxt)) return btn;
      let cur = btn.parentElement;
      for (let depth = 0; depth < 4 && cur; depth += 1) {
        const ctx = (
          (cur.getAttribute('data-ui') || '') + ' ' +
          (cur.getAttribute('id') || '') + ' ' +
          (cur.className || '') + ' ' +
          Array.from(cur.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > label, :scope > div > h3, :scope > div > span, :scope > span'))
            .slice(0, 3)
            .map((h) => h.textContent || '')
            .join(' ')
        );
        if (kindRx.test(ctx)) return btn;
        cur = cur.parentElement;
      }
    }
    return null;
  };

  const getVisibleControls = () =>
    queryAllDeep('input, textarea, select').filter((n) => {
      const tType = (n.getAttribute('type') || '').toLowerCase();
      if (['hidden', 'submit', 'button', 'file', 'search'].includes(tType)) return false;
      try {
        const st = (n.ownerDocument?.defaultView || window).getComputedStyle(n);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
      } catch {
        // Ignore
      }
      return true;
    });

  const findScopedSaveButton = (controls) => {
    if (!controls.length) return null;
    let container = controls[0].parentElement;
    for (let d = 0; d < 6 && container; d += 1) {
      if (controls.every((c) => container.contains(c))) {
        const btns = Array.from(container.querySelectorAll('button')).filter((b) => {
          const txt = (b.textContent || '').replace(/\\s+/g, ' ').trim();
          const bType = (b.getAttribute('type') || '').toLowerCase();
          if (bType === 'submit' && container.tagName === 'FORM') return false;
          return /^(save|salvar|done|confirm|add\\s+entry|ok)$/i.test(txt);
        });
        if (btns.length === 1) return btns[0];
      }
      container = container.parentElement;
    }
    return null;
  };

  const fillRepeaterCard = (kind, item, controls) => {
    let localFilled = 0;
    for (const ctrl of controls) {
      const tag = ctrl.tagName.toLowerCase();
      const type = tag === 'input' ? (ctrl.getAttribute('type') || 'text').toLowerCase() : tag;
      const key = getControlKeyText(ctrl);

      if (kind === 'education') {
        if (/\\b(school|university|college|institution|universidade|faculdade|institui[çc][aã]o|escola)\\b/.test(key) && item.institution) {
          setNativeValue(ctrl, item.institution); highlightGreen(ctrl); localFilled += 1;
        } else if (/field\\s*of\\s*study|\\b(major|discipline|curso|[áa]rea|study)\\b/.test(key) && item.field) {
          setNativeValue(ctrl, item.field); highlightGreen(ctrl); localFilled += 1;
        } else if (/\\b(degree|grau|forma[çc][aã]o|escolaridade|diploma)\\b/.test(key) && item.degree) {
          if (tag === 'select') {
            const degCands = [
              item.degree,
              /\\b(bachelor|bacharel|b\\.?s\\.?c?|b\\.?a\\.?|gradua[çc][aã]o)\\b/i.test(item.degree) ? "Bachelor's" : '',
              /\\b(master|mestr|m\\.?s\\.?c?|m\\.?a\\.?|mba)\\b/i.test(item.degree) ? "Master's" : '',
              /technolog|tecn[oó]logo|associate/i.test(item.degree) ? 'Associate' : '',
            ].filter(Boolean);
            if (degCands.some((c) => fillSelectNode(ctrl, c))) localFilled += 1;
          } else {
            setNativeValue(ctrl, item.degree); highlightGreen(ctrl); localFilled += 1;
          }
        } else if (/\\b(start|from|in[ií]cio)\\b/.test(key) && /\\b(date|month|year|data|m[eê]s|ano|from|start|in[ií]cio)\\b/.test(key)) {
          if (fillDateControl(ctrl, parseDateParts(item.startDate))) localFilled += 1;
        } else if (/\\b(end|to|graduat|t[eé]rmino|fim|conclus[aã]o)\\b/.test(key)) {
          if (fillDateControl(ctrl, parseDateParts(item.endDate))) localFilled += 1;
        }
      } else {
        if (type === 'checkbox' && /current|present|still\\s*work|atual|trabalho\\s*aqui/.test(key)) {
          const wantCurrent = Boolean(item.current || parseDateParts(item.endDate).isPresent);
          if (Boolean(ctrl.checked) !== wantCurrent) {
            ctrl.click();
            ctrl.dispatchEvent(new Event('change', { bubbles: true }));
            highlightGreen(ctrl);
            localFilled += 1;
          }
        } else if (/\\b(title|role|position|cargo|fun[çc][aã]o|job\\s*title)\\b/.test(key) && item.role) {
          setNativeValue(ctrl, item.role); highlightGreen(ctrl); localFilled += 1;
        } else if (/\\b(company|employer|organization|empresa)\\b/.test(key) && item.company) {
          setNativeValue(ctrl, item.company); highlightGreen(ctrl); localFilled += 1;
        } else if (/\\b(location|city|cidade|local)\\b/.test(key) && item.location) {
          setNativeValue(ctrl, item.location); highlightGreen(ctrl); localFilled += 1;
        } else if ((tag === 'textarea' || /\\b(summary|description|responsibilities|atividades|descri[çc][aã]o|resumo)\\b/.test(key)) && Array.isArray(item.bullets) && item.bullets.length) {
          setNativeValue(ctrl, item.bullets.map((b) => '• ' + b).join('\\n')); highlightGreen(ctrl); localFilled += 1;
        } else if (/\\b(start|from|in[ií]cio)\\b/.test(key) && /\\b(date|month|year|data|m[eê]s|ano|from|start|in[ií]cio)\\b/.test(key)) {
          if (fillDateControl(ctrl, parseDateParts(item.startDate))) localFilled += 1;
        } else if (/\\b(end|to|t[eé]rmino|fim)\\b/.test(key) && !item.current) {
          if (fillDateControl(ctrl, parseDateParts(item.endDate))) localFilled += 1;
        }
      }
    }
    return localFilled;
  };

  if (cvProfile && typeof cvProfile === 'object') {
    const validEdu = (Array.isArray(cvProfile.education) ? cvProfile.education : []).filter((e) => e && (e.institution || e.degree));
    // If an Education school/institution field is already visible on initial render (e.g. Greenhouse default row),
    // avoid clicking +Add to spawn redundant blank rows!
    const existingEduControls = getVisibleControls().some((c) => /\\b(school|university|college|institution|universidade|faculdade)\\b/.test(getControlKeyText(c)));
    const eduItems = existingEduControls ? validEdu.slice(1, 2) : validEdu.slice(0, 2);
    for (const edu of eduItems) {
      const addBtn = findRepeaterAddButton('education');
      if (!addBtn) break;
      const before = new Set(getVisibleControls());
      addBtn.click();
      await sleep(240);
      const added = getVisibleControls().filter((c) => !before.has(c));
      if (!added.length) break;
      const count = fillRepeaterCard('education', edu, added);
      if (count > 0) {
        repeaterEducationCount += 1;
        repeaterFieldCount += count;
        const saveBtn = findScopedSaveButton(added);
        if (saveBtn) {
          saveBtn.click();
          await sleep(200);
        }
      }
    }

    const expItems = Array.isArray(cvProfile.experiences) ? cvProfile.experiences.slice(0, 3) : [];
    for (const exp of expItems) {
      const addBtn = findRepeaterAddButton('experience');
      if (!addBtn) break;
      const before = new Set(getVisibleControls());
      addBtn.click();
      await sleep(240);
      const added = getVisibleControls().filter((c) => !before.has(c));
      if (!added.length) break;
      const count = fillRepeaterCard('experience', exp, added);
      if (count > 0) {
        repeaterExperienceCount += 1;
        repeaterFieldCount += count;
        const saveBtn = findScopedSaveButton(added);
        if (saveBtn) {
          saveBtn.click();
          await sleep(200);
        }
      }
    }
  }

  return {
    filledCount: filledCount + repeaterFieldCount,
    flatFilledCount: filledCount,
    repeaterEducationCount,
    repeaterExperienceCount,
    repeaterFieldCount,
  };
}

async function readActiveTabDom() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !tab.url || !/^https?:\\/\\//.test(tab.url)) {
    throw new Error('Abra uma página real de vaga primeiro (Ashby, Workable, Greenhouse, Lever, Breezy, SmartRecruiters ou Gupy).');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractLivePageDom,
  });

  const data = results?.[0]?.result;
  if (!data || !data.rawText || data.rawText.length < 40) {
    throw new Error('Não foi possível ler o texto desta vaga ainda. Aguarde a página carregar e clique em Analisar vaga.');
  }

  let company = data.metaSite;
  if (!company && data.docTitle && data.docTitle.includes('@')) {
    company = data.docTitle.split('@').pop().trim();
  }
  if (!company) {
    const u = new URL(data.href);
    const seg = u.pathname.split('/').filter(Boolean)[0];
    if (/ashbyhq\\.com|greenhouse\\.io|lever\\.co|workable\\.com|smartrecruiters\\.com/i.test(u.hostname) && seg) {
      company = seg.replace(/[-_]+/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase());
    } else {
      company = u.hostname.replace(/^(www|jobs|boards|apply)\\./, '').split('.')[0] || 'Company';
    }
  }

  const language = detectLanguage(data.rawText);
  const normUrl = normalizeJobUrl(data.href);
  const pageJob = {
    id: 'job-' + normUrl,
    title: data.title,
    company,
    location: data.detectedLocation || t('detectedPage'),
    salary: data.detectedSalary || t('notSpecifiedSalary'),
    atsType: detectAtsFromUrl(data.href),
    language,
    url: normUrl,
    description: data.rawText,
  };

  const cv = getActiveResume();
  const preScan = computeLocalPreScan(cv, data.rawText);
  const heur = cv ? runHeuristics(data.fields || [], cv, state.settings, pageJob) : { resolved: [], unresolved: [] };

  if (!state.currentNormalizedUrl || state.currentNormalizedUrl === normUrl) {
    state.currentNormalizedUrl = normUrl;
    state.currentRawUrl = data.href;
    state.currentTabTitle = pageJob.title;
    state.pageJob = pageJob;
    state.pageFields = data.fields || [];
    state.detectedRepeaters = data.detectedRepeaters || { education: false, experience: false };
    state.coverLang = language;
    state.instantPreScan = preScan;
    state.autofillMappings = heur.resolved;
    state.unresolvedFields = heur.unresolved;
    saveCurrentSessionSnapshot();
  }

  return { tab, normUrl, pageJob, pageFields: data.fields || [], preScan, heur };
}

async function fillFieldsOnActiveTab(mappings, cv, includeRepeaters = true) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('Nenhuma aba ativa encontrada.');

  const hasFileMapping = mappings.some((m) => m.source === 'file' || m.fieldType === 'file');
  const pdfByteArray = hasFileMapping && cv ? buildMinimalResumePdfBytes(cv) : null;

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [mappings, pdfByteArray, includeRepeaters ? cv : null],
    func: injectFieldsAndRepeaters,
  });

  return results?.[0]?.result || { filledCount: 0, flatFilledCount: 0, repeaterEducationCount: 0, repeaterExperienceCount: 0, repeaterFieldCount: 0 };
}

async function syncFromOpenVagaPilotTab() {
  state.error = null;
  state.statusMsg = null;
  try {
    const originHost = new URL(state.apiOrigin).host;
    const tabs = await chrome.tabs.query({});
    const vpTab = tabs.find((tTab) => tTab.url && tTab.url.includes(originHost));
    if (!vpTab || !vpTab.id) {
      throw new Error('Abra a aba do VagaPilot primeiro e clique em Sync.');
    }

    const res = await chrome.scripting.executeScript({
      target: { tabId: vpTab.id },
      func: () => ({
        resumes: localStorage.getItem('vagapilot_v1_resumes'),
        activeResumeId:
          localStorage.getItem('vagapilot_v1_active_resume_id') ||
          localStorage.getItem('vagapilot_v1_active_resume'),
        settings: localStorage.getItem('vagapilot_v1_settings'),
        locale: localStorage.getItem('vagapilot_v1_locale'),
      }),
    });

    const data = res?.[0]?.result;
    const parsedResumes = data?.resumes ? JSON.parse(data.resumes) : [];
    if (!Array.isArray(parsedResumes) || parsedResumes.length === 0) {
      throw new Error('Nenhum currículo salvo encontrado na aba aberta do VagaPilot.');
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
    if (data.locale === 'pt-BR' || data.locale === 'en') {
      state.locale = data.locale;
    }

    await chrome.storage.local.set({
      vp_resumes: state.resumes,
      vp_activeResumeId: state.activeResumeId,
      vp_settings: state.settings,
      vp_locale: state.locale,
    });

    state.statusMsg = 'Sincronizado(s) ' + state.resumes.length + ' currículo(s) da sua aba do VagaPilot.';
    render();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Falha ao sincronizar.';
    render();
  }
}

function isLinkedInMessagingUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return /(^|\\.)linkedin\\.com$/i.test(u.hostname) && u.pathname.indexOf('/messaging') === 0;
  } catch {
    return false;
  }
}

// Runs inside the user's own LinkedIn tab, only after an explicit click. Reads ONLY the open
// conversation pane and rebuilds it in the same plain-text shape LinkedIn uses when copied.
function extractOpenLinkedInThread() {
  const out = [];
  const titleEl = document.querySelector('.msg-entity-lockup__entity-title, #thread-detail-jump-target, .msg-thread__link-to-profile h2');
  if (titleEl && titleEl.textContent) out.push(titleEl.textContent.trim());
  const list = document.querySelector('.msg-s-message-list-content, .msg-s-message-list');
  if (!list) return { text: '', href: location.href, found: false };
  const items = list.querySelectorAll('li.msg-s-message-list__event');
  let lastSender = '';
  let lastTime = '';
  items.forEach((li) => {
    const day = li.querySelector('time.msg-s-message-list__time-heading');
    if (day && day.textContent) out.push(day.textContent.trim());
    const name = li.querySelector('.msg-s-message-group__name');
    const time = li.querySelector('time.msg-s-message-group__timestamp');
    if (name && name.textContent) lastSender = name.textContent.trim();
    if (time && time.textContent) lastTime = time.textContent.trim();
    const bodies = li.querySelectorAll('.msg-s-event-listitem__body');
    if (!bodies.length) return;
    if (name || time) out.push((lastSender || 'Mensagem') + ' sent the following message at ' + (lastTime || ''));
    bodies.forEach((b) => out.push((b.innerText || b.textContent || '').trim()));
    out.push('');
  });
  let text = out.join('\\n').trim();
  if (text.length < 40) text = (list.innerText || '').trim();
  return { text: text.slice(0, 20000), href: location.href, found: true };
}

async function handleDetectInterviewInThread() {
  if (state.dmDetectBusy) return;
  state.dmDetectBusy = true;
  state.dmDetectResult = null;
  state.error = '';
  render();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url || !isLinkedInMessagingUrl(tab.url)) {
      throw new Error(state.locale === 'pt-BR' ? 'Abra uma conversa em linkedin.com/messaging e tente de novo.' : 'Open a conversation on linkedin.com/messaging and retry.');
    }
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractOpenLinkedInThread });
    const data = results && results[0] && results[0].result;
    if (!data || !data.found || !data.text || data.text.length < 20) {
      throw new Error(state.locale === 'pt-BR' ? 'Não consegui ler a conversa aberta. Role até as mensagens mais recentes e tente de novo.' : 'Could not read the open conversation. Scroll to the latest messages and retry.');
    }
    const res = await apiPost('/api/interviews/from-conversation', { text: data.text, sourceUrl: data.href });
    state.dmDetectResult = {
      ok: Boolean(res && res.suggestion && res.suggestion.status === 'pending'),
      company: (res && res.summary && res.summary.company) || (res && res.suggestion && res.suggestion.company) || '',
      who: (res && res.summary && res.summary.counterpartName) || '',
      start: (res && res.suggestion && res.suggestion.proposedStartIso) || '',
      handled: Boolean(res && res.suggestion && res.suggestion.status !== 'pending') || Boolean(res && res.alreadyDismissed),
      messages: (res && res.summary && res.summary.messageCount) || 0,
    };
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.dmDetectBusy = false;
    render();
  }
}

function renderLinkedInThreadCard() {
  const pt = state.locale === 'pt-BR';
  let html = '<div class="card" data-testid="dm-interview-card" style="margin-bottom:8px;">'
    + '<strong style="font-size:1rem;">' + (pt ? 'Conversa do LinkedIn' : 'LinkedIn conversation') + '</strong>'
    + '<div class="muted" style="margin:4px 0 8px;">' + (pt
      ? 'Lê só esta conversa, quando você clica, para achar uma entrevista combinada. Nada é enviado ao recrutador.'
      : 'Reads only this conversation, when you click, to find an agreed interview. Nothing is sent to the recruiter.') + '</div>'
    + '<button id="dm-detect-btn" class="btn-primary" type="button"' + (state.dmDetectBusy ? ' disabled' : '') + '>'
    + escapeHtml(state.dmDetectBusy ? (pt ? 'Lendo conversa…' : 'Reading conversation…') : (pt ? 'Detectar entrevista nesta conversa' : 'Detect interview in this conversation'))
    + '</button>';
  const r = state.dmDetectResult;
  if (r) {
    if (r.ok) {
      const when = r.start ? new Date(r.start).toLocaleString(pt ? 'pt-BR' : 'en-US', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : (pt ? 'horário a confirmar' : 'time to confirm');
      html += '<div class="alert alert-info" style="margin-top:8px;">' + escapeHtml((pt ? 'Entrevista detectada' : 'Interview detected') + (r.company ? ' · ' + r.company : '') + ' · ' + when) + '</div>'
        + '<button id="dm-open-tracker-btn" class="btn-secondary" type="button" style="margin-top:6px;">' + escapeHtml(pt ? 'Aprovar em Minhas Candidaturas' : 'Approve in My Applications') + '</button>';
    } else if (r.handled) {
      html += '<div class="alert alert-info" style="margin-top:8px;">' + escapeHtml(pt ? 'Essa conversa já foi tratada no Radar de Entrevistas.' : 'This conversation was already handled in the Interview Radar.') + '</div>';
    } else {
      html += '<div class="alert alert-error" style="margin-top:8px;">' + escapeHtml(pt
        ? 'Nenhuma proposta de dia/horário ou link de reunião nas ' + r.messages + ' mensagens lidas.'
        : 'No proposed day/time or meeting link in the ' + r.messages + ' messages read.') + '</div>'
        + '<button id="dm-retry-btn" class="btn-secondary" type="button" style="margin-top:6px;">' + escapeHtml(pt ? 'Ler de novo' : 'Read again') + '</button>';
    }
  }
  return html + '</div>';
}

function linkedInPostsPageKind(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\\.)linkedin\\.com$/i.test(u.hostname)) return '';
    if (u.pathname.indexOf('/search/results/content') === 0) return 'search_tab';
    if (u.pathname.indexOf('/my-items/saved-posts') === 0) return 'saved_posts';
    return '';
  } catch {
    return '';
  }
}

// Runs in the user's own LinkedIn tab after an explicit click: gentle paced scroll, expands
// "see more", then reads the visible posts. No background crawling, no login automation.
async function scanLinkedInPostsInTab(maxScrolls) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const expand = () => {
    document.querySelectorAll('button.feed-shared-inline-show-more-text__see-more-less-toggle, button.see-more, .entity-result__content-see-more button, button.update-components-text__see-more').forEach((b) => {
      const label = (b.innerText || b.getAttribute('aria-label') || '').toLowerCase();
      if ((label.indexOf('more') >= 0 || label.indexOf('mais') >= 0) && b.getAttribute('aria-expanded') !== 'true') {
        try { b.click(); } catch (e) { /* ignore */ }
      }
    });
  };
  const steps = Math.max(1, Math.min(12, Number(maxScrolls) || 6));
  for (let i = 0; i < steps; i++) {
    expand();
    window.scrollBy(0, Math.round(window.innerHeight * 0.85));
    await sleep(1300 + Math.round(Math.random() * 700));
  }
  expand();
  await sleep(700);
  const pick = (root, sel) => {
    const el = root.querySelector(sel);
    return el ? (el.innerText || el.textContent || '').trim() : '';
  };
  const containers = document.querySelectorAll('div.feed-shared-update-v2, li.reusable-search__result-container, div[data-chameleon-result-urn]');
  const posts = [];
  const seen = new Set();
  containers.forEach((c) => {
    const urnHost = c.matches('[data-urn]') ? c : c.querySelector('[data-urn]');
    const urn = (urnHost && urnHost.getAttribute('data-urn')) || c.getAttribute('data-chameleon-result-urn') || '';
    const text = pick(c, '.update-components-text, .feed-shared-inline-show-more-text, .entity-result__content-summary, .feed-shared-text');
    if (text.length < 30) return;
    const key = urn || text.slice(0, 160);
    if (seen.has(key)) return;
    seen.add(key);
    let url = '';
    if (urn.indexOf('urn:li:') === 0) {
      url = 'https://www.linkedin.com/feed/update/' + urn + '/';
    } else {
      const a = c.querySelector('a[href*="/feed/update/"], a[href*="/posts/"]');
      if (a) url = a.href.split('?')[0];
    }
    const profile = c.querySelector('a.update-components-actor__meta-link, a.update-components-actor__image, .entity-result__title-text a');
    const when = pick(c, '.update-components-actor__sub-description span[aria-hidden="true"], .update-components-actor__sub-description, .entity-result__simple-insight-text');
    posts.push({
      text: text.slice(0, 6000),
      url,
      authorName: pick(c, '.update-components-actor__title span[aria-hidden="true"], .update-components-actor__name span[aria-hidden="true"], .entity-result__title-text a span[aria-hidden="true"]').slice(0, 160),
      authorHeadline: pick(c, '.update-components-actor__description span[aria-hidden="true"], .entity-result__primary-subtitle').slice(0, 300),
      authorProfileUrl: profile && profile.href ? profile.href.split('?')[0] : '',
      postedLabel: when.split('•')[0].trim().slice(0, 40),
      links: Array.from(c.querySelectorAll('a[href]')).map((a) => a.href).filter((h) => h && h.indexOf('http') === 0).slice(0, 20),
    });
  });
  return { posts: posts.slice(0, 150), href: location.href, containers: containers.length };
}

async function handleScanLinkedInPosts() {
  if (state.postScanBusy) return;
  const pt = state.locale === 'pt-BR';
  state.postScanBusy = true;
  state.postScanResult = null;
  state.error = '';
  render();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const kind = tab && tab.url ? linkedInPostsPageKind(tab.url) : '';
    if (!tab || !tab.id || !kind) {
      throw new Error(pt ? 'Abra uma busca de posts do LinkedIn ou seus posts salvos e tente de novo.' : 'Open a LinkedIn posts search or your saved posts and retry.');
    }
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: scanLinkedInPostsInTab, args: [kind === 'saved_posts' ? 10 : 6] });
    const data = results && results[0] && results[0].result;
    if (!data || !Array.isArray(data.posts) || data.posts.length === 0) {
      throw new Error(pt ? 'Não encontrei posts na página. Espere carregar, role um pouco e clique de novo.' : 'No posts found on the page. Let it load, scroll a bit and click again.');
    }
    const cv = getActiveResume();
    const windowDays = state.postScanWindow || (kind === 'saved_posts' ? 21 : 7);
    const res = await apiPost('/api/linkedin/posts/triage', {
      posts: data.posts,
      source: kind,
      windowDays,
      dmWindowDays: kind === 'saved_posts' ? state.postScanDmWindow : windowDays,
      candidate: cv && cv.basics ? { name: cv.basics.fullName, headline: cv.basics.headline } : undefined,
    });
    state.postScanResult = Object.assign({ read: data.posts.length }, (res && res.result) || {});
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.postScanBusy = false;
    render();
  }
}

function renderLinkedInPostsScanCard(kind) {
  const pt = state.locale === 'pt-BR';
  const saved = kind === 'saved_posts';
  const win = state.postScanWindow || (saved ? 21 : 7);
  const opt = (v, label, cur) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
  let html = '<div class="card" data-testid="posts-scan-card" style="margin-bottom:8px;">'
    + '<strong style="font-size:1rem;">' + escapeHtml(saved ? (pt ? 'Posts salvos' : 'Saved posts') : (pt ? 'Busca de posts' : 'Posts search')) + '</strong>'
    + '<div class="muted" style="margin:4px 0 8px;">' + escapeHtml(pt
      ? 'Rola esta página devagar, abre o "ver mais" e separa as vagas por e-mail, formulário ou mensagem. Nada é enviado.'
      : 'Scrolls this page slowly, opens "see more" and sorts jobs by email, form or message. Nothing is sent.') + '</div>'
    + '<label class="muted" style="display:block;margin-bottom:6px;">' + escapeHtml(pt ? 'E-mail e formulário até' : 'Email and form up to') + ' '
    + '<select id="posts-window-select">' + opt(1, pt ? '24 horas' : '24 hours', win) + opt(7, pt ? '7 dias' : '7 days', win) + opt(21, pt ? '3 semanas' : '3 weeks', win) + '</select></label>';
  if (saved) {
    html += '<label class="muted" style="display:block;margin-bottom:6px;">' + escapeHtml(pt ? 'Mensagem (DM) até' : 'DM up to') + ' '
      + '<select id="posts-dm-window-select">' + opt(30, pt ? '1 mês' : '1 month', state.postScanDmWindow) + opt(90, pt ? '3 meses' : '3 months', state.postScanDmWindow) + '</select></label>';
  }
  html += '<button id="posts-scan-btn" class="btn-primary" type="button"' + (state.postScanBusy ? ' disabled' : '') + '>'
    + escapeHtml(state.postScanBusy ? (pt ? 'Lendo posts…' : 'Reading posts…') : saved ? (pt ? 'Varrer salvos' : 'Scan saved posts') : (pt ? 'Varrer resultados' : 'Scan results'))
    + '</button>';
  const r = state.postScanResult;
  if (r) {
    const c = r.counts || {};
    html += '<div class="alert alert-info" style="margin-top:8px;">' + escapeHtml(pt
      ? r.read + ' posts lidos → ' + (r.kept || 0) + ' vagas: ' + (c.email || 0) + ' e-mail · ' + (c.form || 0) + ' formulário · ' + (c.dm || 0) + ' DM · ' + (c.review || 0) + ' revisar (' + (r.droppedTooOld || 0) + ' antigas, ' + (r.droppedNotJob || 0) + ' sem vaga)'
      : r.read + ' posts read → ' + (r.kept || 0) + ' jobs: ' + (c.email || 0) + ' email · ' + (c.form || 0) + ' form · ' + (c.dm || 0) + ' DM · ' + (c.review || 0) + ' review (' + (r.droppedTooOld || 0) + ' old, ' + (r.droppedNotJob || 0) + ' not jobs)') + '</div>'
      + '<button id="posts-open-radar-btn" class="btn-secondary" type="button" style="margin-top:6px;">' + escapeHtml(pt ? 'Revisar em Vagas do Dia' : 'Review in Daily Jobs') + '</button>';
  }
  return html + '</div>';
}

async function handleSaveJobToTracker() {
  if (!state.pageJob) {
    try { await readActiveTabDom(); } catch { return; }
  }
  if (!state.pageJob) return;
  const cv = getActiveResume();
  const normUrl = normalizeJobUrl(state.pageJob.url || state.currentRawUrl);
  const cacheKey = getCacheKey(normUrl, cv);
  const score = state.matchEvidence ? computeMatchScore(state.matchEvidence) : { overallScore: 0 };

  state.savedToTracker = true;
  if (state.matchEvidence) {
    await persistScanCacheEntry(cacheKey, {
      job: state.pageJob,
      evidence: state.matchEvidence,
      savedAt: Date.now(),
      savedToTracker: true,
    });
  }

  try {
    const originHost = new URL(state.apiOrigin).host;
    const tabs = await chrome.tabs.query({});
    const vpTab = tabs.find((tTab) => tTab.id && tTab.url && tTab.url.includes(originHost));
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
        matchScore: score.overallScore || undefined,
        resumeIdUsed: cv?.id || '',
        resumeLabelUsed: cv?.sourcePdfName || cv?.label || '',
        createdAt: new Date().toISOString(),
        notes: 'Salva pelo VagaPilot Side Panel' + (score.overallScore ? ' (' + score.overallScore + '% match).' : '.'),
        matchEvidence: state.matchEvidence || undefined,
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
      state.statusMsg = '★ Vaga salva em Minhas Candidaturas e no cache local.';
    } else {
      state.statusMsg = '★ Vaga salva no cache da extensão (abra o VagaPilot Web App para sincronizar).';
    }
  } catch {
    state.statusMsg = '★ Vaga salva no cache da extensão.';
  }
  saveCurrentSessionSnapshot();
  render();
}

async function handleTailorResume() {
  const cv = getActiveResume();
  if (!cv) {
    state.error = 'Nenhum CV carregado. Clique em Sync primeiro.';
    render();
    return;
  }
  const targetUrl = state.currentNormalizedUrl;
  state.error = null;
  state.statusMsg = null;
  state.tailoringBusy = true;
  render();
  try {
    if (!state.pageJob) await readActiveTabDom();
    const res = await apiPost('tailor-resume-honest', {
      resume: cv,
      jobTitle: state.pageJob.title,
      company: state.pageJob.company,
      jobDescription: state.pageJob.description,
      language: state.pageJob.language || state.locale,
    });
    if (state.currentNormalizedUrl === targetUrl) {
      // Bind the result to the exact CV content it was generated from: reused across reloads/tab switches,
      // dropped automatically when the user edits or switches CV. "Reescrever de novo" always re-runs.
      state.tailoredResult = { ...res, sourceFingerprint: cvFingerprint(cv) };
      state.statusMsg = 'Currículo adaptado sem invenções! Revise as mudanças abaixo.';
      saveCurrentSessionSnapshot();
    }
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'Falha ao reescrever currículo.';
    }
  } finally {
    state.tailoringBusy = false;
    render();
  }
}

function handleDownloadTailoredPdf() {
  const tr = state.tailoredResult?.tailoredResume;
  if (!tr) return;
  const bytes = new Uint8Array(buildMinimalResumePdfBytes(tr));
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (tr.basics?.fullName || 'Resume').replace(/[^a-z0-9]+/gi, '_');
  const safeRole = (state.pageJob?.title || 'Tailored').replace(/[^a-z0-9]+/gi, '_').slice(0, 30);
  a.href = url;
  a.download = safeName + '_' + safeRole + '_VagaPilot.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function handleActivateTailoredCv() {
  const tr = state.tailoredResult?.tailoredResume;
  if (!tr) return;
  const pdfLabel = (tr.basics?.fullName || 'CV').replace(/\\s+/g, '_') + '_' + (state.pageJob?.company || 'Tailored').replace(/\\s+/g, '_') + '.pdf';
  const readyCv = { ...tr, sourcePdfName: pdfLabel };
  const exists = state.resumes.some((r) => r.id === readyCv.id);
  state.resumes = exists ? state.resumes.map((r) => (r.id === readyCv.id ? readyCv : r)) : [readyCv, ...state.resumes];
  state.activeResumeId = readyCv.id;
  await chrome.storage.local.set({
    vp_resumes: state.resumes,
    vp_activeResumeId: state.activeResumeId,
  });
  if (state.pageJob) {
    const heur = runHeuristics(state.pageFields || [], readyCv, state.settings, state.pageJob);
    state.autofillMappings = heur.resolved;
    state.unresolvedFields = heur.unresolved;
  }
  state.statusMsg = 'CV adaptado ativado para esta vaga (' + pdfLabel + ')!';
  render();
}

async function handleAnalyzeMatch(forceRefresh = false, mode = 'deep') {
  // Strict re-entry guard: NEVER allow double-clicks or concurrent scans while an analysis is in flight
  if (state.loading) return;
  const cv = getActiveResume();
  if (!cv) {
    state.error = 'Nenhum CV carregado. Clique em Sync ou importe seu backup JSON em ⚙.';
    render();
    return;
  }

  state.error = null;
  state.statusMsg = null;
  state.activeTab = 'match';
  const startedAt = Date.now();
  startLoading(mode === 'deep' ? 'Executando Auditoria Profunda...' : 'Lendo descrição da vaga...', startedAt);
  render();

  let targetNormUrl = state.currentNormalizedUrl;
  let cacheKey = '';
  let inflightKey = '';
  try {
    const domRes = await readActiveTabDom();
    targetNormUrl = domRes.normUrl;
    cacheKey = resolveScanKey(targetNormUrl, cv);
    inflightKey = cacheKey + '::' + mode;
    // Translated copies (PT-BR/EN) are evaluated through their source CV so both get the same result.
    const matchCv = getCanonicalResume(cv) || cv;

    if (!forceRefresh && state.scanCache[cacheKey]) {
      const hit = state.scanCache[cacheKey];
      // Use instant local cache when it already satisfies the requested tier (or is a deep Hydrogen audit)
      if (mode !== 'deep' || hit.evidence?.tier === 'deep') {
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
    }

    // Prevent duplicate concurrent deep OR fast audits for the same URL+CV
    if (state.inFlightMatches[inflightKey] || state.inFlightMatches[cacheKey]) {
      const existingStart = state.inFlightMatches[inflightKey]?.startedAt || state.inFlightMatches[cacheKey]?.startedAt || startedAt;
      if (state.currentNormalizedUrl === targetNormUrl) {
        startLoading(mode === 'deep' ? 'Auditoria profunda já em andamento...' : 'Análise em andamento...', existingStart);
        render();
      }
      return;
    }

    if (state.currentNormalizedUrl === targetNormUrl) {
      state.loadingStage = mode === 'deep'
        ? 'Auditoria profunda em andamento...'
        : 'Classificando habilidades, requisitos e responsabilidades...';
      render();
    }

    const jobSnapshot = domRes.pageJob;
    state.inFlightMatches[inflightKey] = { startedAt, normUrl: targetNormUrl, mode };
    state.inFlightMatches[cacheKey] = { startedAt, normUrl: targetNormUrl, mode };

    let evidence;
    if (mode === 'deep' && !state.preferTabRelay && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      // Delegate Deep Audit to MV3 Service Worker so switching tabs or visiting localhost:3000 NEVER cancels it!
      const bgRes = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: 'VP_BG_DEEP_AUDIT',
            apiOrigin: state.apiOrigin,
            cacheKey,
            jobSnapshot,
            reqBody: {
              resume: matchCv,
              job: jobSnapshot,
              forceRefresh: Boolean(forceRefresh),
              mode: 'deep',
              uiLocale: state.locale,
              autoRedact: Boolean(state.settings.lgpdAutoRedact),
            },
          },
          (r) => resolve(r || { ok: false, error: 'Background worker unavailable' })
        );
      });
      if (bgRes && bgRes.ok && bgRes.data) {
        evidence = bgRes.data;
      } else {
        evidence = await apiPost('match', {
          resume: matchCv,
          job: jobSnapshot,
          forceRefresh: Boolean(forceRefresh),
          mode,
          uiLocale: state.locale,
        });
      }
    } else {
      evidence = await apiPost('match', {
        resume: matchCv,
        job: jobSnapshot,
        forceRefresh: Boolean(forceRefresh),
        mode,
        uiLocale: state.locale,
      });
    }

    delete state.inFlightMatches[cacheKey];
    if (inflightKey) delete state.inFlightMatches[inflightKey];

    const savedAt = Date.now();
    const prevSaved = Boolean(state.scanCache[cacheKey]?.savedToTracker);
    await persistScanCacheEntry(cacheKey, {
      job: jobSnapshot,
      evidence,
      savedAt,
      savedToTracker: prevSaved,
    });

    if (state.sessions[targetNormUrl]) {
      state.sessions[targetNormUrl].matchEvidence = evidence;
      state.sessions[targetNormUrl].cachedScanMeta = { cached: Boolean(evidence.cached), savedAt, elapsedMs: evidence.elapsedMs || (Date.now() - startedAt) };
    }

    if (state.currentNormalizedUrl === targetNormUrl) {
      state.matchEvidence = evidence;
      state.savedToTracker = prevSaved;
      state.cachedScanMeta = { cached: Boolean(evidence.cached), savedAt, elapsedMs: evidence.elapsedMs || (Date.now() - startedAt) };
      state.selectedSkill = null;
      stopLoading();
      saveCurrentSessionSnapshot();
      render();
    }
  } catch (err) {
    if (cacheKey) delete state.inFlightMatches[cacheKey];
    if (inflightKey) delete state.inFlightMatches[inflightKey];
    if (state.currentNormalizedUrl === targetNormUrl) {
      state.error = err instanceof Error ? err.message : 'Falha na análise da vaga.';
      stopLoading();
      render();
    }
  }
}

async function handleResolveAiFields(silentInject = true) {
  const cv = getActiveResume();
  if (!cv || state.unresolvedFields.length === 0) return [];
  const targetUrl = state.currentNormalizedUrl;
  state.error = null;
  startLoading('Calibrando salário e perguntas com IA...');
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
        await fillFieldsOnActiveTab(aiMapped, cv, false);
      }
      saveCurrentSessionSnapshot();
    }
    return aiMapped;
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'Falha no preenchimento com IA.';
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
    state.error = 'Nenhum CV carregado. Clique em Sync primeiro.';
    render();
    return;
  }
  const targetUrl = state.currentNormalizedUrl;
  state.activeTab = 'autofill';
  state.error = null;
  state.statusMsg = null;
  startLoading('Detectando campos, CV, Formação e Experiência...');
  render();

  try {
    const domRes = await readActiveTabDom();
    if (state.currentNormalizedUrl !== domRes.normUrl) return;
    if (state.pageFields.length === 0 && !state.detectedRepeaters.education && !state.detectedRepeaters.experience) {
      state.statusMsg = t('noFieldsYet');
      stopLoading();
      render();
      return;
    }

    const fillResult = await fillFieldsOnActiveTab(state.autofillMappings, cv, true);
    let totalFilled = fillResult.filledCount || 0;

    if (state.unresolvedFields.length > 0) {
      state.loadingStage = 'Calibrando ' + state.unresolvedFields.length + ' campo(s) restantes com IA...';
      render();
      const aiMapped = await handleResolveAiFields(false);
      if (aiMapped.length > 0 && state.currentNormalizedUrl === domRes.normUrl) {
        const aiFill = await fillFieldsOnActiveTab(aiMapped, cv, false);
        totalFilled += aiFill.filledCount || 0;
      }
    }

    if (state.currentNormalizedUrl === domRes.normUrl) {
      const repParts = [];
      if (fillResult.repeaterEducationCount > 0) repParts.push(fillResult.repeaterEducationCount + ' formação');
      if (fillResult.repeaterExperienceCount > 0) repParts.push(fillResult.repeaterExperienceCount + ' experiência(s)');
      state.statusMsg = 'Preenchidos ' + totalFilled + ' campo(s) em verde' + (repParts.length ? ' (incluindo ' + repParts.join(' e ') + ')' : '') + '. Revise antes de enviar.';
      saveCurrentSessionSnapshot();
    }
  } catch (err) {
    if (state.currentNormalizedUrl === targetUrl) {
      state.error = err instanceof Error ? err.message : 'Falha ao preencher.';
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
    state.error = 'Nenhum CV carregado. Clique em Sync primeiro.';
    render();
    return;
  }
  const targetUrl = state.currentNormalizedUrl;
  state.error = null;
  startLoading('Escrevendo carta curta e humana (95–135 palavras)...');
  render();
  try {
    if (!state.pageJob) await readActiveTabDom();
    const res = await apiPost('cover-letter', {
      resume: cv,
      job: state.pageJob,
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
      state.error = err instanceof Error ? err.message : 'Falha ao gerar carta.';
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
  startLoading('Pensando...');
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
    state.error = err instanceof Error ? err.message : 'Falha no chat.';
  } finally {
    stopLoading();
    render();
  }
}

function ratingBadgeHtml(rating) {
  const lbl = t(rating);
  return '<span class="rating-badge rating-' + rating + '">' + escapeHtml(lbl) + '</span>';
}

function renderCvCardHtml() {
  const optsHtml = state.resumes.length === 0
    ? '<option value="">Nenhum CV carregado — clique em Sync</option>'
    : state.resumes.map((cv) =>
        '<option value="' + escapeHtml(cv.id) + '"' + (cv.id === state.activeResumeId ? ' selected' : '') + '>'
        + escapeHtml(cv.sourcePdfName || cv.label || cv.basics?.fullName || 'Resume')
        + '</option>'
      ).join('');

  return '<div class="card">'
    + '<div class="cv-card-head">'
    + '<div class="cv-icon-box">📄</div>'
    + '<div class="cv-select-wrap">'
    + '<span class="muted" style="font-size:0.875rem;">' + escapeHtml(t('currentResume')) + '</span>'
    + '<select id="inline-cv-select" class="cv-select-inline">' + optsHtml + '</select>'
    + '</div></div>'
    + '<div class="quick-actions-grid">'
    + '<button id="qa-save-job-btn" type="button" class="action-tile' + (state.savedToTracker ? ' saved' : '') + '">'
    + '<span class="action-tile-ico">' + (state.savedToTracker ? '★' : '🔖') + '</span>'
    + '<span>' + escapeHtml(state.savedToTracker ? t('savedJob') : t('saveJob')) + '</span>'
    + '</button>'
    + '<button id="qa-cover-btn" type="button" class="action-tile"' + (state.loading ? ' disabled' : '') + '>'
    + '<span class="action-tile-ico">✉</span>'
    + '<span>' + escapeHtml(t('generateCover')) + '</span>'
    + '</button>'
    + '<button id="qa-rewrite-btn" type="button" class="action-tile"' + (state.tailoringBusy || state.loading ? ' disabled' : '') + '>'
    + '<span class="action-tile-ico">🎯</span>'
    + '<span>' + escapeHtml(state.tailoringBusy ? t('rewritingCv') : state.tailoredResult ? t('rewriteAgain') : t('rewriteCv')) + '</span>'
    + '</button>'
    + '</div></div>';
}

function renderTailoredCardHtml() {
  if (state.tailoringBusy) {
    return '<div class="scan-card"><div class="spinner"></div><div><div style="font-weight:700;">' + escapeHtml(t('rewritingCv')) + '</div><div class="muted">Reordenando skills e destacando projetos reais sem inventar nada...</div></div></div>';
  }
  const tr = state.tailoredResult;
  if (!tr || !tr.tailoredResume) return '';

  const changes = Array.isArray(tr.changesLog) ? tr.changesLog.slice(0, 5) : [];
  const gaps = Array.isArray(tr.untouchedGaps) ? tr.untouchedGaps.slice(0, 5) : [];

  return '<div class="card" style="border-color:rgba(45,212,191,0.45);">'
    + '<div class="row" style="justify-content:space-between;">'
    + '<strong style="color:#5eead4;">🎯 ' + escapeHtml(t('tailoredCardTitle')) + '</strong>'
    + '<button id="close-tailor-btn" type="button" class="icon-btn">✕</button>'
    + '</div>'
    + (tr.matchSummary ? '<div class="muted" style="color:#cbd5e1;">' + escapeHtml(tr.matchSummary) + '</div>' : '')
    + (changes.length ? '<div><div class="muted" style="font-weight:700;margin-bottom:4px;">' + escapeHtml(t('changesLabel')) + '</div>'
      + changes.map((c) => '<div class="req-item"><strong style="font-size:0.917rem;color:#5eead4;">' + escapeHtml(c.section) + '</strong><div style="font-size:0.917rem;">' + escapeHtml(c.whatChanged) + '</div><div class="muted" style="font-size:0.833rem;">Base: ' + escapeHtml(c.truthfulnessBasis) + '</div></div>').join('') + '</div>' : '')
    + (gaps.length ? '<div class="critical-box"><div class="critical-box-title">' + escapeHtml(t('untouchedGapsLabel')) + '</div><ul>' + gaps.map((g) => '<li>' + escapeHtml(g) + '</li>').join('') + '</ul></div>' : '')
    + '<div class="row">'
    + '<button id="download-tailored-pdf-btn" type="button" class="btn-secondary" style="flex:1;">⬇ ' + escapeHtml(t('downloadTailoredPdf')) + '</button>'
    + '<button id="activate-tailored-cv-btn" type="button" class="btn-primary" style="flex:1;">✓ ' + escapeHtml(t('useTailoredCv')) + '</button>'
    + '</div></div>';
}

let lastBodyHtml = null;
let lastBodyUrl = '';

function render() {
  el.toggleLocaleBtn.textContent = state.locale === 'pt-BR' ? 'PT-BR' : 'EN';
  el.tabLblMatch.textContent = t('tabMatch');
  el.tabLblAutofill.textContent = t('tabAutofill');
  el.tabLblCover.textContent = t('tabCover');
  el.tabLblChat.textContent = t('tabChat');
  // Honest CTA: only offer autofill when a real application form was detected on the page.
  const formFound = hasApplicationForm();
  el.stickyFillBtn.textContent = formFound ? t('fillCta') : t('noFormCta');
  el.stickyFillBtn.disabled = state.loading || !formFound;
  el.stickyFillBtn.classList.toggle('btn-no-form', !formFound);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  let html = '';

  // v4.0 Express Queue Pre-Computed Banner (1-Click Fill + Next Queued Job!)
  if (state.expressQueue && Array.isArray(state.expressQueue.items) && state.expressQueue.items.length > 0) {
    const qItems = state.expressQueue.items;
    const pendingItems = qItems.filter((it) => it.status === 'ready' || it.status === 'opened');
    if (pendingItems.length > 0) {
      const curItem =
        pendingItems.find((it) => normalizeJobUrl(it.url) === state.currentNormalizedUrl) || pendingItems[0];
      const doneCount = qItems.length - pendingItems.length;
      const isPtLoc = state.locale === 'pt-BR';
      html += '<div class="card" style="border-color:rgba(16,185,129,0.45); background:rgba(16,185,129,0.08); margin-bottom:8px;">'
        + '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px;">'
        + '<strong style="color:#5eead4; font-size:0.917rem;">⚡ ' + (isPtLoc ? 'Fila Expressa v4.0' : 'Express Queue v4.0') + ' (' + (doneCount + 1) + '/' + qItems.length + ')</strong>'
        + '<span class="muted" style="font-family:monospace; font-size:0.833rem;">~' + (curItem.estimatedSecondsHuman || 8) + 's</span>'
        + '</div>'
        + '<div style="font-weight:600; font-size:0.917rem; color:#f8fafc; margin-bottom:4px;">' + escapeHtml(curItem.title) + ' · ' + escapeHtml(curItem.company) + '</div>'
        + '<div style="display:flex; gap:5px; margin-top:6px;">'
        + '<button id="express-copy-pitch-btn" class="btn-secondary" type="button" style="flex:1; font-size:0.875rem;">' + (isPtLoc ? 'Copiar Pitch (0s)' : 'Copy Pitch (0s)') + '</button>'
        + '<button id="express-next-btn" class="btn-primary" type="button" style="flex:1.2; font-size:0.875rem;">' + (isPtLoc ? '✓ Aplicada + Próxima →' : '✓ Applied + Next →') + '</button>'
        + '</div>'
        + '</div>';
    }
  }

  if (state.error) {
    html += '<div class="alert alert-error"><div>' + escapeHtml(state.error) + '</div>';
    if (state.needsAuthTab) {
      html += '<button id="reauth-open-btn" class="btn-primary" type="button">Abrir VagaPilot Web App</button>';
    }
    html += '</div>';
  }

  if (isLinkedInMessagingUrl(state.currentRawUrl)) {
    html += renderLinkedInThreadCard();
  }
  const postsKind = linkedInPostsPageKind(state.currentRawUrl);
  if (postsKind) {
    html += renderLinkedInPostsScanCard(postsKind);
  }

  if (state.statusMsg) {
    html += '<div class="alert alert-info">' + escapeHtml(state.statusMsg) + '</div>';
  }

  if (state.loading) {
    html += '<div class="scan-card">'
      + '<div class="spinner"></div>'
      + '<div style="min-width:0; flex:1;">'
      + '<div style="font-weight:700; font-size:1rem; color:#f8fafc;" id="vp-scan-stage">' + escapeHtml(state.loadingStage || t('scanning') + '...') + '</div>'
      + '<div class="muted">'
      + (/profunda|deep/i.test(state.loadingStage || '') ? (state.locale === 'pt-BR' ? 'Auditoria profunda' : 'Deep audit') : (state.locale === 'pt-BR' ? 'Análise rápida' : 'Quick analysis'))
      + ' · <span id="vp-scan-timer">' + state.loadingSec + 's</span></div>'
      + '</div></div>';
    if (state.activeTab === 'match' && state.instantPreScan && (state.instantPreScan.matchedSkills.length + state.instantPreScan.missingSkills.length > 0)) {
      html += '<div class="card">'
        + '<div class="row" style="justify-content:space-between;"><strong>Prévia Instantânea (0ms)</strong>'
        + '<span class="tone-teal" style="font-family:monospace;">~' + state.instantPreScan.estimatedSkillsPercent + '% stack</span></div>'
        + '<div class="pills">'
        + state.instantPreScan.matchedSkills.map((sk) => '<span class="pill pill-hit">✓ ' + escapeHtml(sk) + '</span>').join('')
        + state.instantPreScan.missingSkills.map((sk) => '<span class="pill pill-miss">✕ ' + escapeHtml(sk) + '</span>').join('')
        + '</div></div>';
    }
  }

  if (state.activeTab === 'match') {
    const heroTitle = state.pageJob?.title || state.currentTabTitle || t('detectedPage');
    const heroCompany = state.pageJob?.company || '';
    const heroLocation = state.pageJob?.location || t('detectedPage');
    const heroSalary = state.pageJob?.salary || t('notSpecifiedSalary');

    html += '<div class="card">'
      + '<div class="hero-title-row">'
      + '<div style="min-width:0;flex:1;">'
      + '<h1 class="hero-title">' + escapeHtml(heroTitle) + '</h1>'
      + (heroCompany ? '<div class="hero-company">' + escapeHtml(heroCompany) + (state.pageJob?.atsType && state.pageJob.atsType !== 'Other' ? ' · ' + escapeHtml(state.pageJob.atsType) : '') + '</div>' : '')
      + '</div>'
      + '<button id="hero-scan-btn" type="button" class="btn-secondary"' + (state.loading ? ' disabled' : '') + '>'
      + escapeHtml(state.loading ? (t('scanning') + ' ' + state.loadingSec + 's') : (state.matchEvidence ? t('rescan') : t('analyzeFit')))
      + '</button></div>'
      + '<div class="meta-chips">'
      + '<span class="meta-chip">📍 ' + escapeHtml(heroLocation) + '</span>'
      + '<span class="meta-chip">💵 ' + escapeHtml(heroSalary) + '</span>'
      + '</div>';

    if (!state.matchEvidence && !state.loading) {
      html += '<div class="divider"></div>'
        + '<div style="font-weight:700;font-size:1.042rem;">' + escapeHtml(state.isCurrentUrlJob ? t('readyTitle') : t('notJobTitle')) + '</div>'
        + '<div class="muted">' + escapeHtml(state.isCurrentUrlJob ? t('readyHint') : t('notJobHint')) + '</div>'
        + '</div>';
    } else if (state.matchEvidence) {
      const s = computeMatchScore(state.matchEvidence);
      let metaTag = '';
      if (state.cachedScanMeta?.cached) metaTag = '<span class="cache-pill">' + escapeHtml(t('instantScan')) + '</span>';
      else if (state.cachedScanMeta?.elapsedMs) metaTag = '<span class="cache-pill">' + escapeHtml(t('scannedIn')) + ' ' + (state.cachedScanMeta.elapsedMs / 1000).toFixed(1) + 's</span>';

      html += '<div class="divider"></div>'
        + '<div class="row" style="justify-content:space-between;">'
        + '<span class="score-label">' + escapeHtml(t('scoreLabel')) + '</span>'
        + metaTag
        + '</div>'
        + '<div class="score-header">'
        + '<div class="score-big tone-' + s.tone + '">' + s.overallScore + '%</div>'
        + '<span class="verdict-pill tone-' + s.tone + '">' + escapeHtml(s.verdict) + '</span>'
        + '</div>'
        + '<div class="main-bar-track"><div class="main-bar-fill" style="width:' + s.overallScore + '%"></div></div>'
        + '<div class="sub-bars">'
        + [
            { label: t('skills'), val: s.skillsScore },
            { label: t('requirements'), val: s.requirementsScore },
            { label: t('responsibilities'), val: s.responsibilitiesScore },
          ].map((b) => {
            const bt = b.val >= 75 ? 'emerald' : b.val >= 50 ? 'amber' : 'rose';
            return '<div class="sub-bar-row"><span class="sub-bar-label">' + escapeHtml(b.label) + '</span>'
              + '<div class="bar-track"><div class="bar-fill bg-' + bt + '" style="width:' + b.val + '%"></div></div>'
              + '<span class="sub-bar-val">' + b.val + '%</span></div>';
          }).join('')
        + '</div>';

      if (s.missingCriticalRequirements.length > 0) {
        html += '<div class="critical-box">'
          + '<div class="critical-box-title">✕ ' + escapeHtml(t('missingCriticalTitle')) + ' (' + s.missingCriticalRequirements.length + ')</div>'
          + '<ul>' + s.missingCriticalRequirements.slice(0, 5).map((txt) => '<li>' + escapeHtml(txt) + '</li>').join('') + '</ul></div>';
      }

      if (state.matchEvidence.summaryAdvice) {
        html += '<div class="muted" style="color:#cbd5e1;line-height:1.45;">' + escapeHtml(state.matchEvidence.summaryAdvice) + '</div>';
      }

      html += '<div class="row" style="justify-content:flex-end; gap:6px;">'
        + (state.matchEvidence.tier === 'deep'
          ? '<span class="cache-pill">' + escapeHtml(t('deepDone')) + '</span>'
          : state.matchEvidence.tier === 'deep_fallback_fast'
            ? '<span class="cache-pill" style="color:#fbbf24;border-color:rgba(251,191,36,0.45);">' + escapeHtml(t('tierFastFallback')) + '</span>'
            : state.matchEvidence.tier === 'local_fallback'
              ? '<span class="cache-pill" style="color:#fbbf24;border-color:rgba(251,191,36,0.45);">' + escapeHtml(t('tierLocalFallback')) + '</span>'
              : '')
        + '<button id="deep-audit-btn" type="button" class="icon-btn"' + (state.loading ? ' disabled' : '') + '>'
        + (state.loading
          ? '⏳ Aguardando...'
          : state.matchEvidence.tier === 'deep'
            ? '↻ ' + escapeHtml(t('rescan'))
            : '✨ ' + escapeHtml(t('deepAudit')))
        + '</button>'
        + '</div></div>';
    } else {
      html += '</div>';
    }

    html += renderCvCardHtml();
    html += renderTailoredCardHtml();

    if (state.matchEvidence) {
      const s = computeMatchScore(state.matchEvidence);

      // Accordion 1: Matched Skills
      html += '<div class="card">'
        + '<button type="button" class="accordion-head" data-acc="skills">'
        + '<span class="accordion-title-wrap"><span>🏷 ' + escapeHtml(t('matchedSkills')) + '</span>'
        + '<span class="count-pill">' + s.matchedSkillsCount + '/' + s.totalSkillsCount + '</span></span>'
        + '<span class="chev">' + (state.openSections.skills ? '▲' : '▼') + '</span></button>';
      if (state.openSections.skills) {
        html += '<div class="pills">';
        (state.matchEvidence.skills || []).forEach((sk, idx) => {
          const lvl = sk.level || (sk.matched ? 'strong' : 'missing');
          const cls = lvl === 'strong' ? 'pill-hit' : lvl === 'partial' ? 'pill-partial' : 'pill-miss';
          const icon = lvl === 'strong' ? '✓ ' : lvl === 'partial' ? '◐ ' : '✕ ';
          html += '<button type="button" class="pill ' + cls + '" data-skill-idx="' + idx + '">'
            + icon + escapeHtml(sk.name) + '</button>';
        });
        html += '</div>';
        if (state.selectedSkill) {
          html += '<div class="req-item"><strong>' + escapeHtml(state.selectedSkill.name) + '</strong>'
            + '<span class="muted">' + escapeHtml(state.selectedSkill.matched ? (state.selectedSkill.evidence || 'Evidenciado no seu currículo ativo.') : 'Ausente no seu currículo ativo.') + '</span></div>';
        }
      }
      html += '</div>';

      // Accordion 2: Job Requirements (3-tier Crítico / Importante / Desejável + 4-tier rating + honest X/Y)
      const reqs = state.matchEvidence.requirements || [];
      html += '<div class="card">'
        + '<button type="button" class="accordion-head" data-acc="requirements">'
        + '<span class="accordion-title-wrap"><span>📋 ' + escapeHtml(t('jobRequirements')) + '</span>'
        + '<span class="count-pill' + (s.requirementsScore < 65 ? ' warn' : '') + '">' + s.strongRequirementsCount + '/' + s.totalRequirementsCount + '</span></span>'
        + '<span class="chev">' + (state.openSections.requirements ? '▲' : '▼') + '</span></button>';
      if (state.openSections.requirements) {
        for (const r of reqs) {
          const rating = normalizeItemRating(r, false);
          const critHtml = r.criticality === 'critical'
            ? '<span class="tag-critical">' + escapeHtml(t('critical')) + '</span>'
            : r.criticality === 'important'
              ? '<span class="tag-important">' + escapeHtml(t('important')) + '</span>'
              : '<span class="tag-preferred">' + escapeHtml(t('preferred')) + '</span>';
          html += '<div class="req-item">'
            + '<div class="req-text">' + escapeHtml(r.text) + '</div>'
            + '<div class="req-meta">'
            + critHtml
            + ratingBadgeHtml(rating)
            + '</div>'
            + (r.reason ? '<div class="muted">' + escapeHtml(r.reason) + '</div>' : '')
            + '</div>';
        }
      }
      html += '</div>';

      // Accordion 3: Job Responsibilities (3-tier criticality + 4-tier rating + honest X/Y)
      const resps = state.matchEvidence.responsibilities || [];
      if (resps.length > 0) {
        html += '<div class="card">'
          + '<button type="button" class="accordion-head" data-acc="responsibilities">'
          + '<span class="accordion-title-wrap"><span>📌 ' + escapeHtml(t('jobResponsibilities')) + '</span>'
          + '<span class="count-pill' + (s.responsibilitiesScore < 65 ? ' warn' : '') + '">' + s.strongResponsibilitiesCount + '/' + s.totalResponsibilitiesCount + '</span></span>'
          + '<span class="chev">' + (state.openSections.responsibilities ? '▲' : '▼') + '</span></button>';
        if (state.openSections.responsibilities) {
          for (const rp of resps) {
            const rating = normalizeItemRating(rp, true);
            const critHtml = rp.criticality === 'critical'
              ? '<span class="tag-critical">' + escapeHtml(t('critical')) + '</span>'
              : rp.criticality === 'important'
                ? '<span class="tag-important">' + escapeHtml(t('important')) + '</span>'
                : '<span class="tag-preferred">' + escapeHtml(t('preferred')) + '</span>';
            html += '<div class="req-item">'
              + '<div class="req-text">' + escapeHtml(rp.text) + '</div>'
              + '<div class="req-meta">'
              + critHtml
              + ratingBadgeHtml(rating)
              + '</div>'
              + (rp.reason ? '<div class="muted">' + escapeHtml(rp.reason) + '</div>' : '')
              + '</div>';
          }
        }
        html += '</div>';
      }

      // Accordion 4: Similar Jobs
      html += '<div class="card">'
        + '<button type="button" class="accordion-head" data-acc="similar">'
        + '<span class="accordion-title-wrap"><span>🔍 ' + escapeHtml(t('similarJobs')) + '</span></span>'
        + '<span class="chev">' + (state.openSections.similar ? '▲' : '▼') + '</span></button>';
      if (state.openSections.similar) {
        const q = encodeURIComponent(state.pageJob?.title || 'Senior Software Engineer');
        html += '<button type="button" class="similar-link" data-similar-url="' + escapeHtml(state.apiOrigin.replace(/\\/+$/, '') + '/?explore=' + q) + '"><span>🚀 ' + escapeHtml(t('exploreSimilarVp')) + '</span><span>↗</span></button>'
          + '<button type="button" class="similar-link" data-similar-url="https://hiring.cafe/?searchState=' + encodeURIComponent(JSON.stringify({ searchQuery: state.pageJob?.title || 'Software Engineer' })) + '"><span>☕ ' + escapeHtml(t('exploreSimilarHc')) + '</span><span>↗</span></button>'
          + '<button type="button" class="similar-link" data-similar-url="https://www.linkedin.com/jobs/search/?keywords=' + q + '"><span>💼 ' + escapeHtml(t('exploreSimilarLi')) + '</span><span>↗</span></button>';
      }
      html += '</div>';
    }
  } else if (state.activeTab === 'autofill') {
    html += '<div class="alert alert-info">' + escapeHtml(t('autofillBanner')) + '</div>';
    if (state.detectedRepeaters.education || state.detectedRepeaters.experience) {
      const badges = [];
      if (state.detectedRepeaters.education) badges.push('Formação (+ Add)');
      if (state.detectedRepeaters.experience) badges.push('Experiência (+ Add)');
      html += '<div class="card" style="padding:9px 11px;border-color:rgba(45,212,191,0.35);">'
        + '<div style="font-weight:700;font-size:0.958rem;color:#5eead4;">✓ Seções dinâmicas detectadas: ' + escapeHtml(badges.join(' · ')) + '</div>'
        + '<div class="muted">Serão abertas e preenchidas automaticamente com seu CV ao clicar em Preencher.</div></div>';
    }
    html += '<div class="row">'
      + '<button id="rescan-fields-btn" class="btn-secondary" style="flex:1" type="button">' + escapeHtml(t('detectFields')) + '</button>'
      + '<button id="apply-dom-btn" class="btn-primary" style="flex:1" type="button">' + escapeHtml(t('fillNow')) + '</button>'
      + '</div>';
    if (state.unresolvedFields.length > 0) {
      html += '<button id="ai-resolve-btn" class="btn-secondary btn-full" type="button">' + escapeHtml(t('draftAi').replace('{n}', String(state.unresolvedFields.length))) + '</button>';
    }
    if (state.autofillMappings.length === 0) {
      html += '<div class="card muted">' + escapeHtml(t('noFieldsYet')) + '</div>';
    } else {
      for (const m of state.autofillMappings) {
        html += '<div class="field-card">'
          + '<div class="row" style="justify-content:space-between;"><strong style="font-size:0.917rem;">' + escapeHtml(m.label) + '</strong>'
          + '<span class="muted" style="text-transform:uppercase;">' + escapeHtml(m.source) + '</span></div>'
          + '<textarea class="input af-input" data-field-id="' + escapeHtml(m.fieldId) + '" rows="' + (m.value.length > 70 ? 3 : 1) + '">' + escapeHtml(m.value) + '</textarea>'
          + (m.reasoning ? '<div class="muted" style="font-size:0.833rem;line-height:1.35;">' + escapeHtml(m.reasoning) + '</div>' : '')
          + '</div>';
      }
    }
  } else if (state.activeTab === 'cover') {
    html += '<div class="card">'
      + '<div class="row">'
      + '<select id="cover-lang" class="input"><option value="en"' + (state.coverLang === 'en' ? ' selected' : '') + '>English</option><option value="pt-BR"' + (state.coverLang === 'pt-BR' ? ' selected' : '') + '>Português (PT-BR)</option></select>'
      + '<select id="cover-tone" class="input">'
      + '<option value="Direct & Technical"' + (state.coverTone === 'Direct & Technical' ? ' selected' : '') + '>Direct & Technical</option>'
      + '<option value="Warm & Authentic"' + (state.coverTone === 'Warm & Authentic' ? ' selected' : '') + '>Warm & Authentic</option>'
      + '<option value="Executive"' + (state.coverTone === 'Executive' ? ' selected' : '') + '>Executive</option>'
      + '</select></div>'
      + '<button id="gen-cover-btn" class="btn-primary btn-full" type="button"' + (state.loading ? ' disabled' : '') + '>' + escapeHtml(t('coverGenBtn')) + '</button>'
      + '<textarea id="cover-text" class="input" rows="9" placeholder="' + escapeHtml(t('coverPlaceholder')) + '">' + escapeHtml(state.coverLetter) + '</textarea>'
      + '<button id="copy-cover-btn" class="btn-secondary btn-full" type="button">' + escapeHtml(t('coverCopyBtn')) + '</button>'
      + '</div>';
  } else if (state.activeTab === 'chat') {
    html += '<div class="row" style="flex-wrap:wrap;">'
      + '<button class="btn-secondary quick-q" data-q="Como devo explicar minhas lacunas nesta vaga?" type="button">Explicar lacunas</button>'
      + '<button class="btn-secondary quick-q" data-q="Escreva uma mensagem curta no LinkedIn para o recrutador desta vaga" type="button">DM Recrutador</button>'
      + '<button class="btn-secondary quick-q" data-q="Qual faixa salarial realista devo pedir nesta vaga considerando meu CV?" type="button">Faixa salarial</button>'
      + '</div>';
    for (const m of state.chatMessages) {
      html += '<div class="chat-msg ' + (m.role === 'user' ? 'chat-user' : 'chat-ai') + '">' + escapeHtml(m.content) + '</div>';
    }
    html += '<form id="chat-form" class="row" style="margin-top:auto;">'
      + '<input id="chat-input" class="input" type="text" placeholder="' + escapeHtml(t('chatPlaceholder')) + '" />'
      + '<button class="btn-primary" type="submit"' + (state.loading ? ' disabled' : '') + '>' + escapeHtml(t('send')) + '</button>'
      + '</form>';
  }

  // No-flicker rendering: identical markup keeps the live DOM (listeners, scroll, typed input) untouched.
  if (html === lastBodyHtml) return;
  const sameJob = lastBodyUrl === state.currentNormalizedUrl;
  const prevScroll = sameJob ? el.body.scrollTop : 0;
  const prevWinScroll = sameJob ? window.scrollY : 0;
  el.body.innerHTML = html;
  lastBodyHtml = html;
  lastBodyUrl = state.currentNormalizedUrl;
  el.body.scrollTop = prevScroll;
  if (prevWinScroll) window.scrollTo(0, prevWinScroll);

  const heroScanBtn = document.getElementById('hero-scan-btn');
  if (heroScanBtn) heroScanBtn.addEventListener('click', () => handleAnalyzeMatch(Boolean(state.matchEvidence), 'deep'));

  const inlineCvSelect = document.getElementById('inline-cv-select');
  if (inlineCvSelect) {
    inlineCvSelect.addEventListener('change', async () => {
      state.activeResumeId = inlineCvSelect.value;
      await chrome.storage.local.set({ vp_activeResumeId: state.activeResumeId });
      const prevNorm = state.currentNormalizedUrl;
      state.currentNormalizedUrl = '';
      await handleTabContextChange(true);
      if (!state.currentNormalizedUrl) state.currentNormalizedUrl = prevNorm;
    });
  }

  const qaSaveBtn = document.getElementById('qa-save-job-btn');
  if (qaSaveBtn) qaSaveBtn.addEventListener('click', handleSaveJobToTracker);

  const qaCoverBtn = document.getElementById('qa-cover-btn');
  if (qaCoverBtn) {
    qaCoverBtn.addEventListener('click', () => {
      state.activeTab = 'cover';
      if (!state.coverLetter) {
        handleGenerateCover();
      } else {
        render();
      }
    });
  }

  const qaRewriteBtn = document.getElementById('qa-rewrite-btn');
  if (qaRewriteBtn) qaRewriteBtn.addEventListener('click', handleTailorResume);

  const closeTailorBtn = document.getElementById('close-tailor-btn');
  if (closeTailorBtn) {
    closeTailorBtn.addEventListener('click', () => {
      state.tailoredResult = null;
      render();
    });
  }
  const dlTailorBtn = document.getElementById('download-tailored-pdf-btn');
  if (dlTailorBtn) dlTailorBtn.addEventListener('click', handleDownloadTailoredPdf);
  const useTailorBtn = document.getElementById('activate-tailored-cv-btn');
  if (useTailorBtn) useTailorBtn.addEventListener('click', handleActivateTailoredCv);

  document.querySelectorAll('[data-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.getAttribute('data-acc');
      state.openSections[k] = !state.openSections[k];
      render();
    });
  });

  document.querySelectorAll('[data-similar-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = btn.getAttribute('data-similar-url');
      if (u && /^https?:\\/\\//i.test(u)) chrome.tabs.create({ url: u });
    });
  });

  const postsScanBtn = document.getElementById('posts-scan-btn');
  if (postsScanBtn) postsScanBtn.addEventListener('click', handleScanLinkedInPosts);
  const postsWindowSel = document.getElementById('posts-window-select');
  if (postsWindowSel) postsWindowSel.addEventListener('change', (e) => { state.postScanWindow = Number(e.target.value) || 7; });
  const postsDmWindowSel = document.getElementById('posts-dm-window-select');
  if (postsDmWindowSel) postsDmWindowSel.addEventListener('change', (e) => { state.postScanDmWindow = Number(e.target.value) || 90; });
  const postsOpenRadarBtn = document.getElementById('posts-open-radar-btn');
  if (postsOpenRadarBtn) postsOpenRadarBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin.replace(/\\/+$/, '') + '/?tab=daily-radar' }));
  const dmDetectBtn = document.getElementById('dm-detect-btn');
  if (dmDetectBtn) dmDetectBtn.addEventListener('click', handleDetectInterviewInThread);
  const dmRetryBtn = document.getElementById('dm-retry-btn');
  if (dmRetryBtn) dmRetryBtn.addEventListener('click', handleDetectInterviewInThread);
  const dmOpenTrackerBtn = document.getElementById('dm-open-tracker-btn');
  if (dmOpenTrackerBtn) dmOpenTrackerBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin.replace(/\\/+$/, '') + '/?tab=tracker' }));

  const reauthBtn = document.getElementById('reauth-open-btn');
  if (reauthBtn) reauthBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin }));

  document.querySelectorAll('[data-skill-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-skill-idx'));
      state.selectedSkill = state.matchEvidence?.skills?.[idx] || null;
      render();
    });
  });

  const deepAuditBtn = document.getElementById('deep-audit-btn');
  if (deepAuditBtn) {
    deepAuditBtn.addEventListener('click', () => {
      if (state.loading || deepAuditBtn.disabled) return;
      deepAuditBtn.disabled = true;
      handleAnalyzeMatch(true, 'deep');
    });
  }

  const rescanBtn = document.getElementById('rescan-fields-btn');
  if (rescanBtn) {
    rescanBtn.addEventListener('click', async () => {
      state.error = null;
      try {
        await readActiveTabDom();
        state.statusMsg = 'Detectados ' + state.pageFields.length + ' campo(s) (' + state.autofillMappings.length + ' prontos via heurística).';
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Falha ao detectar campos.';
      }
      render();
    });
  }

  const applyDomBtn = document.getElementById('apply-dom-btn');
  if (applyDomBtn) {
    applyDomBtn.addEventListener('click', async () => {
      state.error = null;
      try {
        const res = await fillFieldsOnActiveTab(state.autofillMappings, getActiveResume(), true);
        const rep = [];
        if (res.repeaterEducationCount > 0) rep.push(res.repeaterEducationCount + ' formação');
        if (res.repeaterExperienceCount > 0) rep.push(res.repeaterExperienceCount + ' experiência(s)');
        state.statusMsg = 'Preenchidos ' + (res.filledCount || 0) + ' campo(s) em verde' + (rep.length ? ' (incluindo ' + rep.join(' e ') + ')' : '') + '.';
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Falha ao preencher.';
      }
      render();
    });
  }

  const aiResolveBtn = document.getElementById('ai-resolve-btn');
  if (aiResolveBtn) aiResolveBtn.addEventListener('click', () => handleResolveAiFields(true));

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
      state.statusMsg = 'Carta copiada para a área de transferência.';
      render();
    });
  }

  const expressCopyBtn = document.getElementById('express-copy-pitch-btn');
  if (expressCopyBtn && state.expressQueue && Array.isArray(state.expressQueue.items)) {
    expressCopyBtn.addEventListener('click', async () => {
      const pending = state.expressQueue.items.filter((it) => it.status === 'ready' || it.status === 'opened');
      const cur = pending.find((it) => normalizeJobUrl(it.url) === state.currentNormalizedUrl) || pending[0];
      if (cur && cur.preComputedPitch) {
        await navigator.clipboard.writeText(cur.preComputedPitch).catch(() => {});
        state.coverLetter = cur.preComputedPitch;
        state.statusMsg = state.locale === 'pt-BR' ? 'Pitch pré-calculado copiado!' : 'Pre-computed pitch copied!';
        render();
      }
    });
  }
  const expressNextBtn = document.getElementById('express-next-btn');
  if (expressNextBtn && state.expressQueue && Array.isArray(state.expressQueue.items)) {
    expressNextBtn.addEventListener('click', async () => {
      const pending = state.expressQueue.items.filter((it) => it.status === 'ready' || it.status === 'opened');
      const cur = pending.find((it) => normalizeJobUrl(it.url) === state.currentNormalizedUrl) || pending[0];
      if (!cur) return;
      const nextItems = state.expressQueue.items.map((it) =>
        it.jobId === cur.jobId ? { ...it, status: 'submitted' } : it
      );
      const nextQueue = { ...state.expressQueue, items: nextItems };
      state.expressQueue = nextQueue;
      await chrome.storage.local.set({ vp_express_queue: nextQueue }).catch(() => {});
      fetch(state.apiOrigin.replace(/\\/+$/, '') + '/api/express-queue/advance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: cur.jobId, status: 'submitted' }),
      }).catch(() => {});
      const nextPending = nextItems.find((it) => it.status === 'ready' || it.status === 'opened');
      if (nextPending && nextPending.url) {
        chrome.tabs.create({ url: nextPending.url });
      } else {
        state.statusMsg = state.locale === 'pt-BR' ? '🎉 Fila Expressa concluída!' : '🎉 Express Queue completed!';
        render();
      }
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

// Silent, read-only form detection so the sticky CTA reflects the real page (0 tokens, no network).
// SPA forms often render after "complete", so a second probe runs shortly after when nothing is found.
let formProbeTimers = [];
function scheduleFormProbe(normUrl) {
  formProbeTimers.forEach((tm) => clearTimeout(tm));
  formProbeTimers = [400, 1800].map((delay) => setTimeout(() => probeFormFields(normUrl), delay));
}

async function probeFormFields(normUrl) {
  if (state.loading || state.currentNormalizedUrl !== normUrl) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url || normalizeJobUrl(tab.url) !== normUrl) return;
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractLivePageDom });
    const data = results?.[0]?.result;
    if (!data || state.currentNormalizedUrl !== normUrl || state.loading) return;
    const hadForm = hasApplicationForm();
    state.pageFields = data.fields || [];
    state.detectedRepeaters = data.detectedRepeaters || { education: false, experience: false };
    const cv = getActiveResume();
    if (cv && state.pageJob) {
      const heur = runHeuristics(state.pageFields, cv, state.settings, state.pageJob);
      state.autofillMappings = heur.resolved;
      state.unresolvedFields = heur.unresolved;
    }
    if (hasApplicationForm()) formProbeTimers.forEach((tm) => clearTimeout(tm));
    if (hadForm !== hasApplicationForm() || state.activeTab === 'autofill') {
      saveCurrentSessionSnapshot();
      render();
    }
  } catch {
    // Restricted pages (chrome://, Web Store) cannot be scripted: keep the honest "no form" state.
  }
}

function scheduleTabContextChange(allowAutoScan = true) {
  if (state.tabDebounceTimer) clearTimeout(state.tabDebounceTimer);
  state.tabDebounceTimer = setTimeout(() => {
    state.tabDebounceTimer = null;
    handleTabContextChange(allowAutoScan);
  }, 260);
}

async function handleTabContextChange(allowAutoScan = true) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !/^https?:\\/\\//.test(tab.url)) return;

    // Never keep Side Panel alive on localhost:3000 / VagaPilot app / blocked non-job sites!
    if (isBlockedNonJobUrl(tab.url)) {
      stopLoading();
      try {
        window.close();
      } catch {
        // Ignore if browser blocks self-close
      }
      return;
    }

    const normUrl = normalizeJobUrl(tab.url);
    const isJob = isJobApplicationUrl(tab.url);
    const urlChanged = normUrl !== state.currentNormalizedUrl;
    const rawUrlChanged = tab.url !== state.currentRawUrl;

    state.currentRawUrl = tab.url;
    state.isCurrentUrlJob = isJob;

    if (!urlChanged) {
      // Same job, different sub-page (e.g. Ashby "Overview" -> "Application"): only re-probe the form.
      if (rawUrlChanged && isJob) scheduleFormProbe(normUrl);
      return;
    }

    saveCurrentSessionSnapshot();
    if (state.autoScanTimer) {
      clearTimeout(state.autoScanTimer);
      state.autoScanTimer = null;
    }
    stopLoading();

    state.currentNormalizedUrl = normUrl;
    state.currentTabTitle = tab.title || t('detectedPage');

    const cv = getActiveResume();
    let cacheKey = getCacheKey(normUrl, cv);
    // Refresh scanCache & background inflight status so returning from another tab resumes or displays completed Deep Audits immediately
    try {
      const freshBg = await chrome.storage.local.get([SCAN_CACHE_KEY, 'vp_inflight_matches']);
      if (freshBg[SCAN_CACHE_KEY] && typeof freshBg[SCAN_CACHE_KEY] === 'object') {
        state.scanCache = freshBg[SCAN_CACHE_KEY];
      }
      cacheKey = resolveScanKey(normUrl, cv);
      const bgStart = freshBg.vp_inflight_matches?.[cacheKey];
      if (typeof bgStart === 'number' && Date.now() - bgStart < 120000) {
        state.inFlightMatches[cacheKey] = { startedAt: bgStart, normUrl };
      }
    } catch {
      // Non-fatal
    }
    const cachedHit = cv ? state.scanCache[cacheKey] : null;
    const savedSession = state.sessions[normUrl] || null;
    const inflight = state.inFlightMatches[cacheKey] || null;

    state.pageJob = savedSession?.pageJob || cachedHit?.job || null;
    state.pageFields = savedSession?.pageFields || [];
    state.detectedRepeaters = savedSession?.detectedRepeaters || { education: false, experience: false };
    state.matchEvidence = cachedHit?.evidence || savedSession?.matchEvidence || null;
    state.instantPreScan = savedSession?.instantPreScan || null;
    state.cachedScanMeta = cachedHit?.evidence
      ? { cached: true, savedAt: cachedHit.savedAt }
      : (savedSession?.cachedScanMeta || null);
    state.savedToTracker = Boolean(cachedHit?.savedToTracker || savedSession?.savedToTracker);
    const savedTailored = savedSession?.tailoredResult || null;
    state.tailoredResult = savedTailored && savedTailored.sourceFingerprint === cvFingerprint(cv) ? savedTailored : null;
    state.selectedSkill = null;
    state.autofillMappings = savedSession?.autofillMappings || [];
    state.unresolvedFields = savedSession?.unresolvedFields || [];
    state.coverLang = savedSession?.coverLang || state.pageJob?.language || 'en';
    state.coverLetter = savedSession?.coverLetter || '';
    state.chatMessages = savedSession?.chatMessages || [];
    state.error = savedSession?.error || null;
    state.statusMsg = savedSession?.statusMsg || null;

    if (!state.matchEvidence && inflight) {
      startLoading('Análise em andamento...', inflight.startedAt);
      render();
      return;
    }

    render();
    if (isJob) scheduleFormProbe(normUrl);

    if (allowAutoScan && state.autoScanOnJob && isJob && cv && !state.matchEvidence) {
      const targetNorm = normUrl;
      state.autoScanTimer = setTimeout(() => {
        if (state.currentNormalizedUrl === targetNorm && !state.loading && !state.matchEvidence) {
          handleAnalyzeMatch(false, 'deep');
        }
      }, 450);
    }
  } catch {
    // Ignore transient tab query errors
  }
}

el.stickyFillBtn.addEventListener('click', handleFillApplication);
el.syncTabBtn.addEventListener('click', syncFromOpenVagaPilotTab);
el.openAppBtn.addEventListener('click', () => chrome.tabs.create({ url: state.apiOrigin }));
el.toggleLocaleBtn.addEventListener('click', async () => {
  state.locale = state.locale === 'pt-BR' ? 'en' : 'pt-BR';
  await chrome.storage.local.set({ vp_locale: state.locale });
  render();
});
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
  el.settingsStatus.textContent = 'Cache de vagas limpo.';
});

el.saveOriginBtn.addEventListener('click', async () => {
  const next = el.apiOriginInput.value.trim().replace(/\\/+$/, '');
  if (!/^https?:\\/\\//.test(next)) {
    el.settingsStatus.textContent = 'Informe uma URL http:// ou https:// válida.';
    return;
  }
  state.apiOrigin = next;
  state.preferTabRelay = next.includes('ais-dev-') || next.includes('ais-pre-');
  await chrome.storage.local.set({ vp_apiOrigin: next });
  el.settingsStatus.textContent = 'URL do servidor salva.';
});

el.importJsonInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.resumes) || parsed.resumes.length === 0) {
      throw new Error('O JSON de backup precisa conter um array de currículos.');
    }
    state.resumes = parsed.resumes;
    state.activeResumeId = parsed.activeResumeId || parsed.resumes[0].id;
    if (parsed.settings) state.settings = { ...state.settings, ...parsed.settings };
    await chrome.storage.local.set({
      vp_resumes: state.resumes,
      vp_activeResumeId: state.activeResumeId,
      vp_settings: state.settings,
    });
    el.settingsStatus.textContent = 'Importado(s) ' + state.resumes.length + ' CV(s) do backup.';
    render();
  } catch (err) {
    el.settingsStatus.textContent = err instanceof Error ? err.message : 'Arquivo JSON inválido.';
  }
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    render();
  });
});

// Flush the current job's state before Chrome hides/unloads the panel (switching apps, memory saver).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    saveCurrentSessionSnapshot();
    const area = chrome.storage.session || chrome.storage.local;
    area.set({ [SESSIONS_STORE_KEY]: state.sessions }).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(() => scheduleTabContextChange(true));
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  // Ignore background tabs completely so Chrome never freezes under many open tabs
  if (!tab || !tab.active) return;
  if (info.url || info.status === 'complete') scheduleTabContextChange(true);
});
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'VP_TAB_CHANGED') {
    scheduleTabContextChange(true);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  let cvChanged = false;
  let localeChanged = false;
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
  if (changes[SCAN_CACHE_KEY] && changes[SCAN_CACHE_KEY].newValue && typeof changes[SCAN_CACHE_KEY].newValue === 'object') {
    state.scanCache = changes[SCAN_CACHE_KEY].newValue;
    const activeCv = getActiveResume();
    const curKey = getCacheKey(state.currentNormalizedUrl, activeCv);
    const updatedHit = state.scanCache[curKey];
    if (updatedHit && updatedHit.evidence && state.loading) {
      state.matchEvidence = updatedHit.evidence;
      state.cachedScanMeta = { cached: false, savedAt: updatedHit.savedAt };
      stopLoading();
      render();
    }
  }
  if (changes.vp_locale && (changes.vp_locale.newValue === 'pt-BR' || changes.vp_locale.newValue === 'en')) {
    state.locale = changes.vp_locale.newValue;
    localeChanged = true;
  }
  if (changes.vp_express_queue) {
    state.expressQueue = changes.vp_express_queue.newValue || null;
    localeChanged = true;
  }
  if (cvChanged) {
    if (!state.resumes.some((r) => r.id === state.activeResumeId)) {
      state.activeResumeId = state.resumes[0]?.id || '';
    }
    const activeCv = getActiveResume();
    if (activeCv && state.pageJob) {
      state.instantPreScan = computeLocalPreScan(activeCv, state.pageJob.description || '');
      const cacheKey = resolveScanKey(state.currentNormalizedUrl, activeCv);
      if (state.tailoredResult && state.tailoredResult.sourceFingerprint !== cvFingerprint(activeCv)) {
        state.tailoredResult = null;
      }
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
  } else if (localeChanged) {
    render();
  }
});

async function bootstrap() {
  const stored = await chrome.storage.local.get([
    'vp_apiOrigin',
    'vp_resumes',
    'vp_activeResumeId',
    'vp_settings',
    'vp_locale',
    'vp_autoScanOnJob',
    'vp_express_queue',
    SCAN_CACHE_KEY,
  ]);
  try {
    const sessArea = chrome.storage.session || chrome.storage.local;
    const sessStored = await sessArea.get([SESSIONS_STORE_KEY]);
    if (sessStored[SESSIONS_STORE_KEY] && typeof sessStored[SESSIONS_STORE_KEY] === 'object') {
      state.sessions = sessStored[SESSIONS_STORE_KEY];
    }
  } catch {
    // Non-fatal: start with empty sessions
  }
  if (stored.vp_express_queue && typeof stored.vp_express_queue === 'object') {
    state.expressQueue = stored.vp_express_queue;
  }
  if (stored.vp_apiOrigin) {
    state.apiOrigin = stored.vp_apiOrigin;
    state.preferTabRelay = state.apiOrigin.includes('ais-dev-') || state.apiOrigin.includes('ais-pre-');
  }
  el.apiOriginInput.value = state.apiOrigin;

  if (stored.vp_locale === 'pt-BR' || stored.vp_locale === 'en') {
    state.locale = stored.vp_locale;
  }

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

  render();
  renderSavedScansList();
  await handleTabContextChange(true);
}

bootstrap();
`;
}
