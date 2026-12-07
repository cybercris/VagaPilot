export type AppLocale = 'pt-BR' | 'en';

const LOCALE_STORAGE_KEY = 'vagapilot_v1_locale';

const BRAZIL_TIMEZONES = new Set([
  'america/recife',
  'america/sao_paulo',
  'america/fortaleza',
  'america/bahia',
  'america/belem',
  'america/maceio',
  'america/manaus',
  'america/cuiaba',
  'america/campo_grande',
  'america/porto_velho',
  'america/rio_branco',
  'america/araguaina',
  'america/santarem',
  'america/boa_vista',
  'america/noronha',
  'america/eirunepe',
  'brazil/east',
  'brazil/west',
  'brazil/acre',
  'brazil/denoronha',
]);

/**
 * Automatically detects Brazilian Portuguese (PT-BR) based on:
 * 1. Saved user preference in localStorage
 * 2. Browser language list (navigator.languages / navigator.language)
 * 3. System IANA timezone (e.g., America/Recife, America/Sao_Paulo — even when Chrome UI is in English)
 */
export function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'pt-BR';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'pt-BR' || saved === 'en') return saved;

    const langs = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language || '',
    ]
      .map((l) => l.toLowerCase())
      .filter(Boolean);

    if (langs.some((l) => l.startsWith('pt'))) {
      return 'pt-BR';
    }

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone?.toLowerCase() || '';
    if (BRAZIL_TIMEZONES.has(tz)) {
      return 'pt-BR';
    }
  } catch {
    // Fallback safely
  }
  return 'en';
}

export function saveLocalePreference(locale: AppLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage error
  }
}

export interface UiCopy {
  nav: {
    dailyRadar: string;
    explore: string;
    emailApply: string;
    resume: string;
    tracker: string;
    copilot: string;
    interview: string;
    qa: string;
    settings: string;
    activeCv: string;
    noCvYet: string;
    signIn: string;
    signingIn: string;
    signOut: string;
    accountMenu: string;
    localModeBadge: string;
    cloudSyncBadge: string;
  };
  account: {
    title: string;
    languageLabel: string;
    extensionTitle: string;
    extensionDesc: string;
    downloadExtension: string;
    salaryTitle: string;
    salaryDesc: string;
    salaryBrlPlaceholder: string;
    salaryUsdPlaceholder: string;
    lgpdToggle: string;
    installMobileTitle: string;
    installMobileDesc: string;
    devModeToggle: string;
    devModeDesc: string;
    clearData: string;
    confirmClear: string;
  };
  onboarding: {
    badge: string;
    title: string;
    subtitle: string;
    step1Title: string;
    step1Desc: string;
    googleBtn: string;
    localBtn: string;
    localHint: string;
    unauthorizedTitle: string;
    unauthorizedBody: string;
    step2Title: string;
    step2Desc: string;
    uploadPdfBtn: string;
    uploadingPdf: string;
    orPasteText: string;
    pastePlaceholder: string;
    analyzeCvBtn: string;
    parsingCv: string;
    extractedReady: string;
    linksDetected: string;
    skipForNow: string;
    feature1: string;
    feature2: string;
    feature3: string;
  };
  explore: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    marketBoth: string;
    marketIntl: string;
    marketBrazil: string;
    modeRemote: string;
    modeHybrid: string;
    modeAny: string;
    searchAiBtn: string;
    searchingAi: string;
    hiringCafeBtn: string;
    pasteUrlTitle: string;
    pasteUrlPlaceholder: string;
    analyzeUrlBtn: string;
    analyzingUrl: string;
    saveTrackerBtn: string;
    savedTrackerBtn: string;
    openJobBtn: string;
    emptyHint: string;
    extensionBannerTitle: string;
    extensionBannerDesc: string;
    downloadExtBtn: string;
  };
  emailApply: {
    title: string;
    subtitle: string;
    modeUrl: string;
    modeText: string;
    urlLabel: string;
    textLabel: string;
    textPlaceholder: string;
    loadSampleLink: string;
    analyzeBtn: string;
    analyzingBtn: string;
    recruiterDetected: string;
    tailorBtn: string;
    tailoringBtn: string;
    tailoredReady: string;
    sendGmailBtn: string;
    connectGmailBtn: string;
    confirmSendTitle: string;
    confirmSendBtn: string;
    cancelBtn: string;
    linkedinFallbackTip: string;
  };
  resume: {
    title: string;
    subtitle: string;
    myResumes: string;
    uploadPdf: string;
    newCopy: string;
    printPdf: string;
    tabEditor: string;
    tabAts: string;
    tabTailor: string;
    tabTranslate: string;
    tailorSubtitle: string;
    sidePanelSyncedNote: string;
  };
  tracker: {
    title: string;
    subtitle: string;
    emptyTitle: string;
    emptyDesc: string;
    howItConnects1: string;
    howItConnects2: string;
    howItConnects3: string;
    addManualBtn: string;
    goExploreBtn: string;
  };
}

const PT_BR_COPY: UiCopy = {
  nav: {
    dailyRadar: 'Vagas do Dia',
    explore: 'Explorar Vagas',
    emailApply: 'Candidatura por E-mail',
    resume: 'Meus Currículos',
    tracker: 'Minhas Candidaturas',
    copilot: 'Simulador (Dev)',
    interview: 'Entrevista (Beta)',
    qa: 'QA & Drive (Dev)',
    settings: 'Config (Dev)',
    activeCv: 'CV ativo',
    noCvYet: 'Nenhum CV',
    signIn: 'Entrar com Google',
    signingIn: 'Entrando...',
    signOut: 'Sair',
    accountMenu: 'Conta & Preferências',
    localModeBadge: 'Modo Local',
    cloudSyncBadge: 'Nuvem Google',
  },
  account: {
    title: 'Conta & Preferências',
    languageLabel: 'Idioma da interface',
    extensionTitle: 'Extensão Chrome (Side Panel)',
    extensionDesc: 'Abre automaticamente apenas em páginas de vagas (Ashby, Greenhouse, Lever, Gupy, LinkedIn) e sincroniza seu CV em tempo real.',
    downloadExtension: 'Baixar Extensão (.zip)',
    salaryTitle: 'Pretensão salarial (opcional)',
    salaryDesc: 'Deixe em branco para calibração automática de mercado (CV × Empresa × Local × Cargo).',
    salaryBrlPlaceholder: 'Auto (calibrado por vaga em R$/mês)',
    salaryUsdPlaceholder: 'Auto (calibrado por vaga em USD)',
    lgpdToggle: 'Proteção LGPD: ocultar CPF e RG antes de enviar à IA',
    installMobileTitle: 'Usar no Celular (Android PWA)',
    installMobileDesc: 'Permite compartilhar posts direto do app do LinkedIn no Android para a aba Candidatura por E-mail.',
    devModeToggle: 'Modo Desenvolvedor (mostrar abas ocultas)',
    devModeDesc: 'Exibe Simulador Copilot, Entrevista Beta, QA & Drive e Settings completo.',
    clearData: 'Limpar dados locais',
    confirmClear: 'Confirmar limpeza',
  },
  onboarding: {
    badge: 'VagaPilot v1.0 · Assistente de Carreira Tech',
    title: 'Candidate-se com precisão real, sem formulários repetitivos.',
    subtitle: 'Suba seu currículo em PDF uma única vez. O VagaPilot analisa o Match real com cada vaga, adapta cópias honestas do seu CV, rascunha e-mails para recrutadores e preenche formulários no Chrome.',
    step1Title: '1. Acesse sua conta',
    step1Desc: 'Entre com Google para sincronizar seus currículos e candidaturas na nuvem (e enviar via Gmail), ou comece no modo local neste navegador.',
    googleBtn: 'Continuar com Google',
    localBtn: 'Continuar em Modo Local (este navegador)',
    localHint: 'Seus dados ficam salvos apenas no seu navegador até você conectar o Google.',
    unauthorizedTitle: 'Domínio localhost ainda não autorizado no Firebase',
    unauthorizedBody: 'No Firebase Console (projeto gen-lang-client-0740873314), vá em Authentication → Settings → Authorized domains e adicione "localhost". Enquanto isso, você pode usar o Modo Local abaixo normalmente.',
    step2Title: '2. Envie seu currículo em PDF',
    step2Desc: 'Extraímos automaticamente suas experiências, todas as skills técnicas e seus links reais de LinkedIn e GitHub (nada de dados fictícios).',
    uploadPdfBtn: 'Escolher arquivo PDF do meu currículo',
    uploadingPdf: 'Lendo texto e hiperlinks do PDF...',
    orPasteText: 'Ou cole o texto do seu currículo abaixo',
    pastePlaceholder: 'Cole o texto completo do seu currículo (PT-BR ou EN)...',
    analyzeCvBtn: 'Estruturar meu currículo e começar',
    parsingCv: 'Estruturando currículo com IA (preservando todas as skills)...',
    extractedReady: 'Texto do PDF extraído! Clique abaixo para estruturar seu perfil.',
    linksDetected: 'Links detectados automaticamente no PDF',
    skipForNow: 'Pular por enquanto (subir depois em Meus Currículos)',
    feature1: 'Match real sem inventar skills nem omitir requisitos da vaga',
    feature2: 'Side Panel no Chrome sincronizado em tempo real com seu CV',
    feature3: 'Candidatura por e-mail a partir de posts do LinkedIn com revisão humana',
  },
  explore: {
    title: 'Explorar Vagas',
    subtitle: 'Descubra vagas abertas alinhadas ao seu currículo atual ou abra buscas prontas no Hiring.cafe.',
    searchPlaceholder: 'Ex.: Senior Full-Stack React TypeScript Node.js',
    marketBoth: 'Brasil + Internacional',
    marketIntl: 'Internacional (USD/EUR)',
    marketBrazil: 'Brasil (CLT/PJ)',
    modeRemote: 'Remoto',
    modeHybrid: 'Híbrido ou Remoto',
    modeAny: 'Qualquer modelo',
    searchAiBtn: 'Buscar Vagas com IA',
    searchingAi: 'Buscando vagas compatíveis...',
    hiringCafeBtn: 'Abrir busca no Hiring.cafe',
    pasteUrlTitle: 'Analisar um link de vaga direto',
    pasteUrlPlaceholder: 'Cole a URL da vaga (Ashby, Greenhouse, Lever, Gupy, LinkedIn...)',
    analyzeUrlBtn: 'Ler Vaga e Salvar',
    analyzingUrl: 'Lendo página da vaga...',
    saveTrackerBtn: 'Salvar em Candidaturas',
    savedTrackerBtn: 'Salva no Tracker',
    openJobBtn: 'Abrir Vaga',
    emptyHint: 'Clique em "Buscar Vagas com IA" ou use o Hiring.cafe para abrir vagas com a extensão Chrome do VagaPilot.',
    extensionBannerTitle: 'Extensão Chrome (Side Panel v4.0.0)',
    extensionBannerDesc: 'Abra qualquer vaga no Chrome — o Side Panel aparece só em páginas de emprego e já sincroniza seu CV automaticamente.',
    downloadExtBtn: 'Baixar Extensão (.zip)',
  },
  emailApply: {
    title: 'Candidatura por E-mail (Posts do LinkedIn)',
    subtitle: 'Cole o texto ou link de um post de vaga no LinkedIn. O VagaPilot extrai o e-mail do recrutador, adapta uma cópia honesta do seu CV e prepara o envio pelo Gmail com sua confirmação.',
    modeUrl: 'Link do post',
    modeText: 'Colar texto do post',
    urlLabel: 'URL do post no LinkedIn (opcional)',
    textLabel: 'Texto completo do post da vaga',
    textPlaceholder: 'Cole aqui o texto do post do recrutador no LinkedIn (incluindo o e-mail e requisitos)...',
    loadSampleLink: 'Preencher com exemplo de teste',
    analyzeBtn: 'Extrair E-mail e Montar Rascunho',
    analyzingBtn: 'Analisando post e preparando rascunho...',
    recruiterDetected: 'E-mail do recrutador detectado',
    tailorBtn: 'Adaptar cópia honesta do CV para esta vaga',
    tailoringBtn: 'Adaptando cópia honesta do CV...',
    tailoredReady: 'Cópia honesta do CV pronta (zero invenção)',
    sendGmailBtn: 'Revisar e Enviar pelo Gmail',
    connectGmailBtn: 'Conectar Gmail para enviar',
    confirmSendTitle: 'Confirmar envio pelo seu Gmail',
    confirmSendBtn: 'Confirmar e Enviar Agora',
    cancelBtn: 'Cancelar',
    linkedinFallbackTip: 'Dica: o LinkedIn costuma exigir login para leitura direta de links. Se falhar, basta copiar o texto do post e colar em "Colar texto do post".',
  },
  resume: {
    title: 'Meus Currículos',
    subtitle: 'Gerencie seus currículos base (PT-BR / EN), revise o texto lido por sistemas ATS e crie cópias adaptadas sem alterar seu original.',
    myResumes: 'Seus currículos salvos',
    uploadPdf: 'Importar PDF',
    newCopy: 'Duplicar',
    printPdf: 'Exportar PDF',
    tabEditor: 'Editar CV',
    tabAts: 'Auditoria ATS',
    tabTailor: 'Adaptar para Vaga (Cria Cópia)',
    tabTranslate: 'Traduzir CV (PT-BR ↔ EN)',
    tailorSubtitle: 'Reescreve bullets e resumo em uma nova cópia para destacar experiências reais ligadas à vaga, sem sobrescrever seu CV original.',
    sidePanelSyncedNote: 'Sincronização automática: qualquer alteração ou novo PDF enviado aqui atualiza o Side Panel aberto no Chrome automaticamente.',
  },
  tracker: {
    title: 'Minhas Candidaturas',
    subtitle: 'Acompanhe seu funil real de processos seletivos em Kanban ou Tabela.',
    emptyTitle: 'Nenhuma candidatura registrada ainda',
    emptyDesc: 'Suas vagas reais entram aqui automaticamente conforme você usa o VagaPilot:',
    howItConnects1: 'Pela Extensão Chrome: ao salvar ou preencher uma vaga (Ashby, Greenhouse, Gupy, LinkedIn), ela aparece aqui.',
    howItConnects2: 'Pela Candidatura por E-mail: todo envio confirmado pelo Gmail é salvo automaticamente em "Aplicada".',
    howItConnects3: 'Pelo Explorar Vagas: clique em "Salvar em Candidaturas" em qualquer vaga encontrada.',
    addManualBtn: 'Adicionar vaga manualmente',
    goExploreBtn: 'Explorar Vagas Agora',
  },
};

const EN_COPY: UiCopy = {
  nav: {
    dailyRadar: 'Daily Radar',
    explore: 'Explore Jobs',
    emailApply: 'Email Apply',
    resume: 'My Resumes',
    tracker: 'Applications',
    copilot: 'Simulator (Dev)',
    interview: 'Interview (Beta)',
    qa: 'QA & Drive (Dev)',
    settings: 'Settings (Dev)',
    activeCv: 'Active CV',
    noCvYet: 'No CV yet',
    signIn: 'Sign in with Google',
    signingIn: 'Signing in...',
    signOut: 'Sign out',
    accountMenu: 'Account & Preferences',
    localModeBadge: 'Local Mode',
    cloudSyncBadge: 'Google Cloud',
  },
  account: {
    title: 'Account & Preferences',
    languageLabel: 'Interface language',
    extensionTitle: 'Chrome Extension (Side Panel)',
    extensionDesc: 'Only activates on real job pages (Ashby, Greenhouse, Lever, Gupy, LinkedIn) and auto-syncs your CV in real time.',
    downloadExtension: 'Download Extension (.zip)',
    salaryTitle: 'Salary expectation (optional)',
    salaryDesc: 'Leave blank for realistic market calibration per job (CV × Company × Location × Role).',
    salaryBrlPlaceholder: 'Auto (market-calibrated BRL/month)',
    salaryUsdPlaceholder: 'Auto (market-calibrated USD)',
    lgpdToggle: 'LGPD Privacy: auto-redact Brazilian CPF & RG before AI calls',
    installMobileTitle: 'Mobile App (Android PWA)',
    installMobileDesc: 'Share LinkedIn job posts straight from Android into Email Apply.',
    devModeToggle: 'Developer Mode (show hidden dev/beta tabs)',
    devModeDesc: 'Shows Copilot Simulator, Mock Interview Beta, QA & Drive, and full Settings.',
    clearData: 'Clear local data',
    confirmClear: 'Confirm reset',
  },
  onboarding: {
    badge: 'VagaPilot v1.0 · AI Career Copilot',
    title: 'Apply with real accuracy, without repetitive forms.',
    subtitle: 'Upload your PDF resume once. VagaPilot scores real job fit, creates honest tailored copies, drafts recruiter emails, and autofills applications in Chrome.',
    step1Title: '1. Sign in to your workspace',
    step1Desc: 'Sign in with Google to sync resumes and applications across devices (and send via Gmail), or start locally in this browser.',
    googleBtn: 'Continue with Google',
    localBtn: 'Continue in Local Mode (this browser)',
    localHint: 'Your data stays strictly in this browser until you connect Google.',
    unauthorizedTitle: 'localhost is not yet authorized in Firebase',
    unauthorizedBody: 'In Firebase Console (project gen-lang-client-0740873314), go to Authentication → Settings → Authorized domains and add "localhost". Meanwhile, you can use Local Mode below.',
    step2Title: '2. Upload your PDF resume',
    step2Desc: 'We automatically extract your experience, every technical skill, and real embedded LinkedIn/GitHub hyperlinks (zero fake demo data).',
    uploadPdfBtn: 'Choose my PDF resume',
    uploadingPdf: 'Reading PDF text and hyperlinks...',
    orPasteText: 'Or paste your resume text below',
    pastePlaceholder: 'Paste your full resume text (EN or PT-BR)...',
    analyzeCvBtn: 'Parse my resume & enter VagaPilot',
    parsingCv: 'Structuring resume with AI (preserving all skills)...',
    extractedReady: 'PDF text extracted! Click below to structure your profile.',
    linksDetected: 'Links automatically detected from PDF',
    skipForNow: 'Skip for now (upload later in My Resumes)',
    feature1: 'Honest Match scoring without inventing skills or omitting JD requirements',
    feature2: 'Chrome Side Panel synced in real time with your uploaded CV',
    feature3: 'LinkedIn post to recruiter email apply with explicit human confirmation',
  },
  explore: {
    title: 'Explore Jobs',
    subtitle: 'Discover open roles matched to your active resume or launch pre-filtered Hiring.cafe searches.',
    searchPlaceholder: 'e.g. Senior Full-Stack React TypeScript Node.js',
    marketBoth: 'Brazil + International',
    marketIntl: 'International (USD/EUR)',
    marketBrazil: 'Brazil (CLT/PJ)',
    modeRemote: 'Remote',
    modeHybrid: 'Hybrid or Remote',
    modeAny: 'Any work mode',
    searchAiBtn: 'Discover Jobs with AI',
    searchingAi: 'Discovering matching jobs...',
    hiringCafeBtn: 'Search on Hiring.cafe',
    pasteUrlTitle: 'Analyze a direct job URL',
    pasteUrlPlaceholder: 'Paste job URL (Ashby, Greenhouse, Lever, Gupy, LinkedIn...)',
    analyzeUrlBtn: 'Read & Save Job',
    analyzingUrl: 'Reading job posting...',
    saveTrackerBtn: 'Save to Applications',
    savedTrackerBtn: 'Saved in Tracker',
    openJobBtn: 'Open Job',
    emptyHint: 'Click "Discover Jobs with AI" or launch Hiring.cafe to open jobs with the VagaPilot Chrome Side Panel.',
    extensionBannerTitle: 'Chrome Extension (Side Panel v4.0.0)',
    extensionBannerDesc: 'Open any job in Chrome — the Side Panel only opens on job pages and auto-syncs your CV.',
    downloadExtBtn: 'Download Extension (.zip)',
  },
  emailApply: {
    title: 'Email Apply (LinkedIn Posts)',
    subtitle: 'Paste a LinkedIn job post URL or text. VagaPilot extracts the recruiter email, drafts a tailored copy of your CV honestly, and sends via Gmail after your confirmation.',
    modeUrl: 'Post URL',
    modeText: 'Paste Post Text',
    urlLabel: 'LinkedIn post URL (optional)',
    textLabel: 'Full LinkedIn post text',
    textPlaceholder: 'Paste the recruiter LinkedIn post text here (including email & requirements)...',
    loadSampleLink: 'Load test sample',
    analyzeBtn: 'Extract Email & Draft Application',
    analyzingBtn: 'Analyzing post & drafting email...',
    recruiterDetected: 'Recruiter email detected',
    tailorBtn: 'Create honest tailored CV copy for this role',
    tailoringBtn: 'Tailoring honest CV copy...',
    tailoredReady: 'Honest tailored CV copy ready (zero fabrication)',
    sendGmailBtn: 'Review & Send via Gmail',
    connectGmailBtn: 'Connect Gmail to send',
    confirmSendTitle: 'Confirm sending via your Gmail',
    confirmSendBtn: 'Confirm & Send Now',
    cancelBtn: 'Cancel',
    linkedinFallbackTip: 'Tip: LinkedIn often blocks unauthenticated URL scraping. If reading the link fails, simply paste the post text in "Paste Post Text".',
  },
  resume: {
    title: 'My Resumes',
    subtitle: 'Manage your base CVs (EN / PT-BR), inspect ATS plain text, and create tailored copies without overwriting your original resume.',
    myResumes: 'Your saved resumes',
    uploadPdf: 'Upload PDF',
    newCopy: 'Duplicate',
    printPdf: 'Export PDF',
    tabEditor: 'Edit CV',
    tabAts: 'ATS Audit',
    tabTailor: 'Tailor Copy for Job',
    tabTranslate: 'Translate CV (EN ↔ PT-BR)',
    tailorSubtitle: 'Rewrites bullets and summary into a new copy highlighting real matching experience without modifying your original CV.',
    sidePanelSyncedNote: 'Auto-sync active: uploading or switching a CV here updates your open Chrome Side Panel immediately.',
  },
  tracker: {
    title: 'My Applications',
    subtitle: 'Track your real job pipeline in Kanban or Table view.',
    emptyTitle: 'No applications tracked yet',
    emptyDesc: 'Real jobs flow in automatically as you use VagaPilot:',
    howItConnects1: 'Chrome Extension: saving or autofilling a job (Ashby, Greenhouse, Gupy, LinkedIn) logs it here.',
    howItConnects2: 'Email Apply: every confirmed Gmail application is logged automatically as "Applied".',
    howItConnects3: 'Explore Jobs: click "Save to Applications" on any discovered lead.',
    addManualBtn: 'Add job manually',
    goExploreBtn: 'Explore Jobs Now',
  },
};

export function getUiCopy(locale: AppLocale): UiCopy {
  return locale === 'pt-BR' ? PT_BR_COPY : EN_COPY;
}
