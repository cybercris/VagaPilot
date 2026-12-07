/**
 * Deterministic Anti-Scam, Company Legitimacy & Brazil/LATAM Eligibility Engine.
 * Protects job seekers (especially Brazilian devs applying to international USD/EUR roles)
 * from fake job postings, advance-fee scams, Telegram interview traps, and US-only auto-rejects.
 */

export type TrustVerdict = 'verified' | 'caution' | 'high_risk';

export type GeoEligibility =
  | 'latam_brazil_friendly'
  | 'global_remote'
  | 'brazil_only'
  | 'us_eu_restricted'
  | 'unknown';

export interface TrustAssessment {
  trustScore: number; // 0..100
  verdict: TrustVerdict;
  eligibility: GeoEligibility;
  isEligibleForBrazil: boolean;
  positiveSignals: string[];
  redFlags: string[];
}

const VERIFIED_ATS_HOSTS: RegExp[] = [
  /(^|\.)greenhouse\.io$/i,
  /(^|\.)ashbyhq\.com$/i,
  /(^|\.)lever\.co$/i,
  /(^|\.)workable\.com$/i,
  /(^|\.)gupy\.io$/i,
  /(^|\.)breezy\.hr$/i,
  /(^|\.)recruitee\.com$/i,
  /(^|\.)pinpointhq\.com$/i,
  /(^|\.)teamtailor\.com$/i,
  /(^|\.)myworkdayjobs\.com$/i,
  /(^|\.)smartrecruiters\.com$/i,
  /(^|\.)icims\.com$/i,
  /(^|\.)rippling-ats\.com$/i,
  /(^|\.)dover\.com$/i,
  /^jobs\.gem\.com$/i,
  /(^|\.)hiring\.cafe$/i,
  /(^|\.)hiringcafe\.com$/i,
  /(^|\.)remotive\.com$/i,
  /(^|\.)jobicy\.com$/i,
  /(^|\.)arbeitnow\.com$/i,
  /(^|\.)linkedin\.com$/i,
];

const SKETCHY_HOSTS: RegExp[] = [
  /(^|\.)bit\.ly$/i,
  /(^|\.)tinyurl\.com$/i,
  /(^|\.)t\.me$/i,
  /(^|\.)telegram\.me$/i,
  /(^|\.)wa\.me$/i,
  /(^|\.)chat\.whatsapp\.com$/i,
  /(^|\.)forms\.gle$/i,
  /(^|\.)docs\.google\.com$/i,
  /(^|\.)blogspot\.com$/i,
  /(^|\.)wixsite\.com$/i,
  /(^|\.)weebly\.com$/i,
];

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.com.br',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'aol.com',
  'mail.com',
  'yandex.com',
]);

const HARD_SCAM_PATTERNS: Array<{ rx: RegExp; reason: string; penalty: number }> = [
  {
    rx: /\b(upfront\s+fee|registration\s+fee|training\s+fee|pay\s+to\s+apply|taxa\s+de\s+inscri[çc][aã]o|deposito\s+pr[ée]vio)\b/i,
    reason: 'Solicita taxa ou pagamento antecipado (sinal clássico de golpe)',
    penalty: 60,
  },
  {
    rx: /\b(send\s+crypto|usdt\s+deposit|wallet\s+seed|private\s+key|buy\s+equipment.*check|cash\s+a\s+check|wire\s+transfer\s+for\s+laptop)\b/i,
    reason: 'Menção suspeita a cripto/cheque de equipamento/transferência',
    penalty: 60,
  },
  {
    rx: /\b(interview\s+(?:on|via)\s+telegram|telegram\s+only|add\s+me\s+on\s+telegram|t\.me\/|whatsapp\s+interview\s+only)\b/i,
    reason: 'Entrevista exclusivamente via Telegram/WhatsApp (alto risco de scam)',
    penalty: 45,
  },
  {
    rx: /\b(no\s+experience\s+needed.*\$[4-9]\d{2}\/day|earn\s+\$\d{4,}\s+weekly\s+from\s+home|unlimited\s+passive\s+income|data\s+entry\s+\$8\d\/hr)\b/i,
    reason: 'Promessa salarial irrealista típica de vaga fraudulenta',
    penalty: 50,
  },
  {
    rx: /\b(social\s+security\s+number\s+upfront|bank\s+login|credit\s+card\s+verification)\b/i,
    reason: 'Solicita dados bancários ou documentos sensíveis antes da contratação',
    penalty: 55,
  },
];

const CAUTION_PATTERNS: Array<{ rx: RegExp; reason: string; penalty: number }> = [
  {
    rx: /\b(commission\s*only|unpaid\s+trial|unpaid\s+internship|equity\s*only|sem\s+remunera[çc][aã]o)\b/i,
    reason: 'Remuneração apenas por comissão/equity ou teste não remunerado',
    penalty: 20,
  },
  {
    rx: /\b(confidential\s+company|stealth\s+startup\s+undisclosed|empresa\s+confidencial)\b/i,
    reason: 'Empresa não divulgada — verifique CNPJ/LinkedIn antes de avançar',
    penalty: 12,
  },
];

export function detectGeoEligibility(
  location: string | undefined,
  description: string | undefined
): GeoEligibility {
  const loc = String(location || '').trim();
  const descHead = String(description || '').slice(0, 3000);
  const combined = `${loc}\n${descHead}`;

  // Strong Brazil / LATAM friendly signals
  if (
    /\b(brazil|brasil|latam|latin\s*america|south\s*america|am[ée]rica\s*latina|recife|s[ãa]o\s*paulo|remoto\s*[-–·]?\s*brasil|clt|pj)\b/i.test(
      loc
    ) ||
    /\b(remote\s*[-–·(]?\s*(?:latam|brazil|brasil|americas|south\s*america)|hiring\s+in\s+(?:latam|brazil)|open\s+to\s+(?:latam|brazil))\b/i.test(
      combined
    )
  ) {
    if (
      /\b(brasil|brazil|clt|pj|recife|s[ãa]o\s*paulo|belo\s*horizonte|curitiba|florian[óo]polis|rio\s*de\s*janeiro)\b/i.test(
        loc
      ) &&
      !/\b(latam|global|worldwide|us|usa|international|usd)\b/i.test(loc)
    ) {
      return 'brazil_only';
    }
    return 'latam_brazil_friendly';
  }

  // Strong US/EU/UK/APAC/non-Brazil country residency restrictions (auto-reject traps for Brazil residents)
  const restrictedCountryTokenRx =
    /^(?:remote\s*[-–,/|(]?\s*)?(?:us|usa|u\.s\.a?\.?|united\s+states|north\s+america|canada|uk|u\.k\.?|united\s+kingdom|england|scotland|ireland|germany|france|spain|italy|greece|netherlands|belgium|sweden|norway|denmark|finland|switzerland|austria|poland|czechia|czech\s+republic|portugal|romania|ukraine|estonia|emea|europe|eu|asia|apac|australia|new\s+zealand|india|bangalore|bengaluru|hyderabad|mumbai|delhi|pune|singapore|philippines|japan|korea|israel|costa\s+rica|mexico|m[eé]xico|colombia|argentina|chile|peru|san\s+francisco|new\s+york|seattle|austin|boston|chicago|los\s+angeles|london|berlin|amsterdam|dublin|paris|ca|ny|tx|wa|ma)(?:\s+timezones?|\s*only|\s*\(us\)|\s*\(uk\)|\s*\(eu\))?$/i;

  const locSegments = loc
    .replace(/[()]/g, ',')
    .split(/[,/|;&]+/)
    .map((s) => s.replace(/^\s*remote\s*[-–:]?\s*/i, '').trim())
    .filter((s) => s.length > 0 && !/^remote$/i.test(s));

  const allSegmentsRestricted =
    locSegments.length > 0 &&
    !/\b(worldwide|global|anywhere|latam|latin\s*america|south\s*america|brazil|brasil|americas)\b/i.test(loc) &&
    locSegments.every((seg) => restrictedCountryTokenRx.test(seg));

  if (
    allSegmentsRestricted ||
    /\b(us\s+citizens?\s+only|u\.s\.\s+citizens?\s+only|must\s+(?:be\s+)?(?:located|reside|based)\s+in\s+(?:the\s+)?(?:us|u\.s\.|united\s+states|canada|uk|europe|eu|philippines|india)\b|authorized\s+to\s+work\s+in\s+the\s+(?:united\s+states|us|u\.s\.)\s+without|security\s+clearance\s+required|active\s+(?:secret|ts\/sci)\s+clearance|remote\s*[-–·(]?\s*(?:us\s+only|usa\s+only|u\.s\.\s+only|uk\s+only|eu\s+only|emea\s+only|canada\s+only|apac\s+only)|(?:us|usa|u\.s\.)\s+timezones?)\b/i.test(
      combined
    ) ||
    restrictedCountryTokenRx.test(loc) ||
    (/\b(san\s+francisco|new\s+york|seattle|austin|boston|chicago|los\s+angeles|london|berlin|amsterdam|dublin|paris|stockholm|munich|zurich|toronto|vancouver|sydney|manila|lisbon|madrid|barcelona|bangalore|bengaluru|athens)\b/i.test(
      loc
    ) && !/\b(remote|worldwide|global|anywhere|latam|brazil|brasil)\b/i.test(loc))
  ) {
    return 'us_eu_restricted';
  }

  // Global / Worldwide remote
  if (
    /\b(worldwide|anywhere|global\s+remote|remote\s*[-–·(]?\s*(?:global|worldwide|anywhere|international|americas)|work\s+from\s+anywhere)\b/i.test(
      combined
    )
  ) {
    return 'global_remote';
  }

  if (/\bremote\b/i.test(loc) && !/\b(us|usa|uk|eu|emea|canada|germany|europe)\b/i.test(loc)) {
    return 'global_remote';
  }

  return 'unknown';
}

export interface EvaluateJobTrustInput {
  title?: string;
  company?: string;
  url?: string;
  location?: string;
  salary?: string;
  description?: string;
  recruiterEmail?: string;
  publishedAt?: string;
  sourceVerified?: boolean;
}

/**
 * Evaluates a job posting's legitimacy (0-100) and Brazil/LATAM eligibility.
 */
export function evaluateJobTrust(input: EvaluateJobTrustInput): TrustAssessment {
  let score = 60;
  const positiveSignals: string[] = [];
  const redFlags: string[] = [];

  const url = String(input.url || '').trim();
  const company = String(input.company || '').trim();
  const description = String(input.description || '');
  const fullText = `${input.title || ''} ${company} ${input.salary || ''} ${description}`;

  // 1. URL & ATS Verification
  if (url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();

      if (parsed.protocol === 'https:') {
        score += 5;
      } else {
        score -= 20;
        redFlags.push('Link sem HTTPS seguro');
      }

      if (VERIFIED_ATS_HOSTS.some((rx) => rx.test(host))) {
        score += 25;
        positiveSignals.push(`Portal ATS oficial verificado (${host})`);
      } else if (SKETCHY_HOSTS.some((rx) => rx.test(host))) {
        score -= 35;
        redFlags.push(`Domínio suspeito ou encurtador (${host})`);
      } else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
        score -= 40;
        redFlags.push('Link aponta para endereço IP direto');
      } else if (company && company.length >= 3) {
        const cleanComp = company.toLowerCase().replace(/[^a-z0-9]/g, '');
        const cleanHost = host.replace(/[^a-z0-9]/g, '');
        if (cleanComp.length >= 3 && cleanHost.includes(cleanComp.slice(0, Math.min(6, cleanComp.length)))) {
          score += 20;
          positiveSignals.push(`Site oficial da empresa (${host})`);
        } else {
          score += 5;
        }
      }
    } catch {
      score -= 20;
      redFlags.push('URL inválida ou malformada');
    }
  } else if (!input.recruiterEmail) {
    score -= 15;
    redFlags.push('Sem link oficial de candidatura');
  }

  // 2. Direct API harvest verification
  if (input.sourceVerified) {
    score += 10;
    positiveSignals.push('Vaga coletada diretamente de API pública ativa (não expirada)');
  }

  // 3. Recruiter email domain check (for LinkedIn / Email Apply)
  if (input.recruiterEmail && input.recruiterEmail.includes('@')) {
    const domain = input.recruiterEmail.trim().toLowerCase().split('@')[1] || '';
    if (FREE_WEBMAIL_DOMAINS.has(domain)) {
      score -= 25;
      redFlags.push(`E-mail gratuito (@${domain}) em vez de domínio corporativo`);
    } else if (domain.includes('.')) {
      score += 18;
      positiveSignals.push(`E-mail corporativo verificado (@${domain})`);
    }
  }

  // 4. Hard scam & caution pattern scan
  for (const rule of HARD_SCAM_PATTERNS) {
    if (rule.rx.test(fullText)) {
      score -= rule.penalty;
      redFlags.push(rule.reason);
    }
  }
  for (const rule of CAUTION_PATTERNS) {
    if (rule.rx.test(fullText)) {
      score -= rule.penalty;
      redFlags.push(rule.reason);
    }
  }

  // 5. Posting freshness check (flag ghost jobs > 60 days old)
  if (input.publishedAt) {
    const ts = Date.parse(input.publishedAt);
    if (Number.isFinite(ts)) {
      const ageDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
      if (ageDays <= 21) {
        score += 5;
        positiveSignals.push(`Publicada recentemente (há ${Math.max(0, ageDays)} dia(s))`);
      } else if (ageDays > 60) {
        score -= 15;
        redFlags.push(`Vaga antiga (publicada há ${ageDays} dias — possível vaga fantasma)`);
      }
    }
  }

  // 6. Concrete description quality
  if (description.trim().length >= 300) {
    score += 5;
  } else if (description.trim().length > 0 && description.trim().length < 80) {
    score -= 10;
    redFlags.push('Descrição muito curta ou vaga');
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const verdict: TrustVerdict =
    clamped >= 75 && redFlags.length === 0
      ? 'verified'
      : clamped >= 45
        ? 'caution'
        : 'high_risk';

  const eligibility = detectGeoEligibility(input.location, description);
  const isEligibleForBrazil = eligibility !== 'us_eu_restricted';

  return {
    trustScore: clamped,
    verdict,
    eligibility,
    isEligibleForBrazil,
    positiveSignals,
    redFlags,
  };
}
