import type {
  AutofillMapping,
  JobPosting,
  ResumeProfile,
  SimulatorFormField,
  UserSettings,
} from './types';
import { computeInstantLocalPreScan } from './scoring';
import { BRL_MONTHLY_BANDS, USD_MONTHLY_BANDS } from './salaryBands';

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

/**
 * Returns true if the stored salary string is empty, "auto", or an untouched
 * demo template placeholder from older VagaPilot versions (so we NEVER blindly
 * paste a hardcoded $145,000 -> $12,100/mo into a real job application).
 */
export function isUneditedTemplateSalary(raw: string | undefined): boolean {
  const normalized = String(raw || '').trim().toLowerCase();
  return LEGACY_TEMPLATE_SALARIES.has(normalized);
}

/**
 * Validates that a LinkedIn/GitHub/Portfolio string is an actual URL rather than
 * an extracted link-label word like "LinkedIn" or "GitHub".
 */
export function normalizeValidProfileUrl(
  raw: string | undefined,
  expectedKind?: 'linkedin' | 'github' | 'any'
): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length < 6) return null;
  if (/^(linkedin|github|portfolio|website|n\/a|none|-)$/i.test(trimmed)) return null;
  if (/\s/.test(trimmed)) return null;

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname.includes('.')) return null;
    if (expectedKind === 'linkedin') {
      const isLinkedInHost = /(^|\.)linkedin\.com$/i.test(parsed.hostname);
      if (!isLinkedInHost || parsed.pathname.length < 3) return null;
    }
    if (expectedKind === 'github') {
      const isGithubHost = /(^|\.)github\.com$/i.test(parsed.hostname);
      if (isGithubHost && parsed.pathname.length < 2) return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface MarketSalaryEstimate {
  value: string;
  currency: 'USD' | 'BRL' | 'EUR';
  cadence: 'monthly' | 'yearly';
  bandMin: number;
  bandMax: number;
  marketSegment: 'posted_jd_range' | 'latam_nearshore' | 'intl_direct_remote' | 'brazil_local';
  seniority: 'junior' | 'mid' | 'senior' | 'lead';
  reasoning: string;
}

const NEARSHORE_EMPLOYER_PATTERN =
  /\b(assuresoft|bairesdev|globant|ntt\s*data|accenture|ci&t|avenue\s*code|encora|softserve|epam|endava|gorilla\s*logic|unosquare|wizeline|turing|andela|revelo|toptal|nearshore|staff\s*augmentation|outsourcing|consultancy|consulting|our\s+us\s+client|clients?\s+in\s+the\s+us)\b/i;

function inferYearsOfExperience(resume: ResumeProfile): number {
  const blob = `${resume.summary || ''} ${resume.basics?.headline || ''}`;
  const explicitMatch = blob.match(/(\d{1,2})\s*\+?\s*(?:years?|anos?)\b/i);
  let best = explicitMatch ? Number(explicitMatch[1]) : 0;

  if (Array.isArray(resume.experiences) && resume.experiences.length > 0) {
    const currentYear = new Date().getFullYear();
    const years: number[] = [];
    for (const exp of resume.experiences) {
      if (/\b(intern|estagi[áa]rio|est[áa]gio)\b/i.test(exp.role || '')) continue;
      const m = String(exp.startDate || '').match(/\b(19|20)\d{2}\b/);
      if (m) years.push(Number(m[0]));
    }
    if (years.length > 0) {
      const span = Math.max(1, Math.min(25, currentYear - Math.min(...years)));
      best = Math.max(best, span);
    }
  }
  return best || 4;
}

function inferRoleSeniority(job: JobPosting, yearsExp: number, resume: ResumeProfile): 'junior' | 'mid' | 'senior' | 'lead' {
  const title = `${job.title || ''}`.toLowerCase();
  const cvTitle = `${resume.basics?.headline || ''} ${resume.experiences?.[0]?.role || ''}`.toLowerCase();

  if (/\b(staff|principal|architect|tech\s*lead|engineering\s*manager|lead|head\s+of|especialista)\b/i.test(title)) {
    return yearsExp >= 5 ? 'lead' : 'senior';
  }
  if (/\b(senior|sr\.?|s[êe]nior)\b/i.test(title)) {
    return 'senior';
  }
  if (/\b(junior|jr\.?|j[úu]nior|intern|entry)\b/i.test(title)) {
    return 'junior';
  }
  if (/\b(mid|pleno)\b/i.test(title)) {
    return 'mid';
  }
  if (yearsExp >= 7 && /\b(lead|staff|architect|reference|refer[êe]ncia)\b/i.test(cvTitle)) return 'lead';
  if (yearsExp >= 5) return 'senior';
  if (yearsExp >= 2) return 'mid';
  return 'junior';
}

function parsePostedRange(
  text: string,
  currency: 'USD' | 'BRL' | 'EUR'
): { min: number; max: number; cadence: 'monthly' | 'yearly' } | null {
  const raw = String(text || '');
  if (!raw || /not\s*specified/i.test(raw)) return null;

  if (currency === 'BRL') {
    const m = raw.match(/r\$\s*([\d.]+)(?:\s*[-–to a]+\s*r?\$?\s*([\d.]+))?/i);
    if (!m) return null;
    const parseBrl = (s: string) => Number(s.replace(/\./g, ''));
    const a = parseBrl(m[1]);
    const b = m[2] ? parseBrl(m[2]) : a;
    if (!Number.isFinite(a) || a < 2000) return null;
    const cadence: 'monthly' | 'yearly' = a > 50000 ? 'yearly' : 'monthly';
    return { min: Math.min(a, b), max: Math.max(a, b), cadence };
  }

  const sym = currency === 'EUR' ? '(?:€|eur\\s*)' : '(?:\\$|usd\\s*)';
  const rx = new RegExp(
    `${sym}([\\d,]+(?:\\.\\d+)?)(k)?(?:\\s*[-–to]+\\s*(?:${sym})?([\\d,]+(?:\\.\\d+)?)(k)?)?`,
    'i'
  );
  const m = raw.match(rx);
  if (!m) return null;
  const parseNum = (numStr: string, k?: string) => {
    const n = Number(numStr.replace(/,/g, ''));
    return k ? n * 1000 : n;
  };
  const a = parseNum(m[1], m[2]);
  const b = m[3] ? parseNum(m[3], m[4]) : a;
  if (!Number.isFinite(a) || a < 1000) return null;
  const mentionsMonthly = /month|\/mo|mensal/i.test(raw);
  const mentionsYearly = /year|annual|\/yr|p\.a\./i.test(raw);
  const cadence: 'monthly' | 'yearly' = mentionsMonthly
    ? 'monthly'
    : mentionsYearly || a >= 25000
      ? 'yearly'
      : 'monthly';
  return { min: Math.min(a, b), max: Math.max(a, b), cadence };
}

/**
 * Multi-factor realistic market salary estimator crossing:
 * candidate CV (years, seniority, English, skill overlap) × employer type
 * (LATAM nearshore vs direct US/EU remote vs Brazil local) × job location ×
 * role scope × posted JD band (if any).
 */
export function estimateRealisticMarketSalary(
  resume: ResumeProfile,
  job: JobPosting,
  fieldKeyText: string,
  settings: UserSettings
): MarketSalaryEstimate {
  const key = (fieldKeyText || '').toLowerCase();
  const isPortuguese = job.language === 'pt-BR';
  const wantsBrl = /\bbrl\b|r\$|reais|real/.test(key);
  const wantsEur = !wantsBrl && /\beur\b|€|euro/.test(key);
  const wantsUsd = !wantsBrl && !wantsEur && (/\busd\b|\$|dollar|d[oó]lar/.test(key) || !isPortuguese);
  const currency: 'USD' | 'BRL' | 'EUR' = wantsBrl ? 'BRL' : wantsEur ? 'EUR' : wantsUsd ? 'USD' : 'BRL';

  const wantsMonthly = /month|mensal|\/m[eê]s|per\s*month/.test(key);
  const wantsYearly = /year|annual|anual|\/yr|per\s*year/.test(key);
  const cadence: 'monthly' | 'yearly' =
    wantsMonthly ? 'monthly' : wantsYearly ? 'yearly' : currency === 'BRL' ? 'monthly' : 'yearly';

  const yearsExp = inferYearsOfExperience(resume);
  const seniority = inferRoleSeniority(job, yearsExp, resume);

  // Skill match overlap factor (0..1)
  const expBlob = (resume.experiences || []).map((e) => `${e.role} ${(e.bullets || []).join(' ')}`).join(' ');
  const preScan = computeInstantLocalPreScan(
    resume.skills || [],
    `${resume.summary || ''} ${expBlob}`,
    job.description || ''
  );
  const matchTotal = preScan.matchedSkills.length + preScan.missingSkills.length;
  const skillFitRatio = matchTotal > 0 ? preScan.matchedSkills.length / matchTotal : 0.65;

  // English fluency modifier for international roles
  const eng = (resume.languages || []).find((l) => /english|ingl[êe]s/i.test(l.name));
  const engBlob = `${eng?.proficiency || ''} ${resume.summary || ''}`.toLowerCase();
  const hasStrongEnglish = /\b(c1|c2|fluent|fluente|native|nativo|advanced|avan[çc]ado)\b/i.test(engBlob);

  // Position within band (conservative-realistic 0.30..0.75 based on fit + experience)
  const expBoost = Math.min(0.2, Math.max(0, (yearsExp - 4) * 0.04));
  const rawPos = 0.2 + skillFitRatio * 0.4 + expBoost + (hasStrongEnglish ? 0.08 : -0.08);
  const bandPosition = Math.max(0.25, Math.min(0.75, rawPos));

  // 1. If the JD explicitly posts a salary range in the same currency, anchor directly to it!
  const posted = parsePostedRange(`${job.salary || ''} ${job.description || ''}`, currency);
  if (posted) {
    let minVal = posted.min;
    let maxVal = posted.max;
    if (posted.cadence === 'yearly' && cadence === 'monthly') {
      minVal = minVal / 12;
      maxVal = maxVal / 12;
    } else if (posted.cadence === 'monthly' && cadence === 'yearly') {
      minVal = minVal * 12;
      maxVal = maxVal * 12;
    }
    const step = cadence === 'monthly' ? 100 : 1000;
    const target = Math.round((minVal + (maxVal - minVal) * bandPosition) / step) * step;
    const formatted =
      currency === 'BRL'
        ? `R$ ${target.toLocaleString('pt-BR')}${cadence === 'monthly' ? '/mês' : '/ano'}`
        : currency === 'EUR'
          ? `€${target.toLocaleString('en-US')} EUR/${cadence === 'monthly' ? 'month' : 'year'}`
          : `$${target.toLocaleString('en-US')} USD/${cadence === 'monthly' ? 'month' : 'year'}`;
    return {
      value: formatted,
      currency,
      cadence,
      bandMin: Math.round(minVal),
      bandMax: Math.round(maxVal),
      marketSegment: 'posted_jd_range',
      seniority,
      reasoning: `Anchored inside the job's posted range using your ${yearsExp}+ yrs CV and ~${Math.round(skillFitRatio * 100)}% stack fit.`,
    };
  }

  // 2. Otherwise cross employer type × geo-banding × role seniority × CV fit
  const jobContext = `${job.company || ''} ${job.location || ''} ${job.url || ''} ${(job.description || '').slice(0, 2000)}`;
  const candidateInLatam = /\b(brazil|brasil|latam|recife|s[ãa]o paulo|rio de janeiro|curitiba|bh|argentina|colombia|mexico|chile|pe|sp|rj|mg|rs|pr|sc)\b/i.test(
    `${resume.basics?.location || ''} ${settings.workAuthorization || ''}`
  );
  const isLatamGeo =
    /\b(latam|latin\s*america|south\s*america|brazil|brasil)\b/i.test(jobContext) ||
    NEARSHORE_EMPLOYER_PATTERN.test(jobContext);

  if (currency === 'BRL') {
    const isPj = settings.contractType === 'PJ' || /\bpj\b/i.test(key);
    const brlBands = BRL_MONTHLY_BANDS[isPj ? 'PJ' : 'CLT'];
    const [bMin, bMax] = brlBands[seniority];
    const monthly = Math.round((bMin + (bMax - bMin) * bandPosition) / 500) * 500;
    const val = cadence === 'yearly' ? monthly * 12 : monthly;
    return {
      value: `R$ ${val.toLocaleString('pt-BR')}${cadence === 'monthly' ? '/mês' : '/ano'}`,
      currency: 'BRL',
      cadence,
      bandMin: cadence === 'yearly' ? bMin * 12 : bMin,
      bandMax: cadence === 'yearly' ? bMax * 12 : bMax,
      marketSegment: 'brazil_local',
      seniority,
      reasoning: `Calibrated for Brazil ${isPj ? 'PJ' : 'CLT'} market (${seniority}, R$${bMin.toLocaleString('pt-BR')}–R$${bMax.toLocaleString('pt-BR')}/mo) × ${yearsExp}+ yrs CV & ~${Math.round(skillFitRatio * 100)}% stack fit.`,
    };
  }

  // International USD / EUR bands (monthly base)
  const isNearshore = NEARSHORE_EMPLOYER_PATTERN.test(jobContext) || (isLatamGeo && candidateInLatam);
  const monthlyUsdBands = USD_MONTHLY_BANDS[isNearshore ? 'nearshore' : 'direct'];

  const [mMin, mMax] = monthlyUsdBands[seniority];
  const monthlyTarget = Math.round((mMin + (mMax - mMin) * bandPosition) / 100) * 100;
  const finalAmount = cadence === 'yearly' ? Math.round((monthlyTarget * 12) / 1000) * 1000 : monthlyTarget;
  const sym = currency === 'EUR' ? '€' : '$';
  const suffix = cadence === 'monthly' ? `${currency}/month` : `${currency}/year`;
  const segLabel = isNearshore ? 'LATAM nearshore/remote' : 'Direct international remote';

  return {
    value: `${sym}${finalAmount.toLocaleString('en-US')} ${suffix}`,
    currency,
    cadence,
    bandMin: cadence === 'yearly' ? mMin * 12 : mMin,
    bandMax: cadence === 'yearly' ? mMax * 12 : mMax,
    marketSegment: isNearshore ? 'latam_nearshore' : 'intl_direct_remote',
    seniority,
    reasoning: `Calibrated for ${segLabel} (${job.company || 'employer'} · ${seniority}, ${sym}${mMin.toLocaleString('en-US')}–${sym}${mMax.toLocaleString('en-US')}/mo band) × ${yearsExp}+ yrs CV${hasStrongEnglish ? ', C1+ English' : ''} & ~${Math.round(skillFitRatio * 100)}% stack fit.`,
  };
}

const KNOWN_COUNTRIES: Array<{ pattern: RegExp; en: string; pt: string }> = [
  { pattern: /\b(brazil|brasil)\b/i, en: 'Brazil', pt: 'Brasil' },
  { pattern: /\b(united states|usa|u\.s\.a\.|u\.s\.)\b/i, en: 'United States', pt: 'Estados Unidos' },
  { pattern: /\b(portugal)\b/i, en: 'Portugal', pt: 'Portugal' },
  { pattern: /\b(canada)\b/i, en: 'Canada', pt: 'Canadá' },
  { pattern: /\b(argentina)\b/i, en: 'Argentina', pt: 'Argentina' },
  { pattern: /\b(colombia)\b/i, en: 'Colombia', pt: 'Colômbia' },
  { pattern: /\b(mexico|m[eé]xico)\b/i, en: 'Mexico', pt: 'México' },
  { pattern: /\b(chile)\b/i, en: 'Chile', pt: 'Chile' },
  { pattern: /\b(uruguay|uruguai)\b/i, en: 'Uruguay', pt: 'Uruguai' },
  { pattern: /\b(united kingdom|uk|england)\b/i, en: 'United Kingdom', pt: 'Reino Unido' },
  { pattern: /\b(germany|alemanha)\b/i, en: 'Germany', pt: 'Alemanha' },
  { pattern: /\b(spain|espanha)\b/i, en: 'Spain', pt: 'Espanha' },
];

export function extractCountryFromLocation(
  location: string | undefined,
  isPortuguese = false
): string {
  const raw = (location || '').trim();
  if (!raw) return isPortuguese ? 'Brasil' : 'Brazil';
  for (const entry of KNOWN_COUNTRIES) {
    if (entry.pattern.test(raw)) {
      return isPortuguese ? entry.pt : entry.en;
    }
  }
  // Brazilian state suffix heuristic (e.g. "São Paulo, SP")
  if (/\b(SP|RJ|MG|RS|PR|SC|BA|PE|CE|DF|GO|ES)\b/.test(raw)) {
    return isPortuguese ? 'Brasil' : 'Brazil';
  }
  const cleaned = raw.replace(/\([^)]*\)/g, '').trim();
  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || (isPortuguese ? 'Brasil' : 'Brazil');
}

export function isHoneypotField(field: Pick<SimulatorFormField, 'id' | 'name' | 'label' | 'placeholder'>): boolean {
  const hay = `${field.id || ''} ${field.name || ''} ${field.label || ''} ${field.placeholder || ''}`.toLowerCase();
  return /leave\s+this\s+field\s+blank|honeypot|\bhp_/.test(hay);
}

export function matchOptionValue(
  options: string[] | undefined,
  candidates: string[]
): string | null {
  if (!options || options.length === 0) return null;
  const usable = options.filter((o) => !/^-?\s*(select|selecione|choose|escolha)\s*-?$/i.test(o.trim()));
  const pool = usable.length > 0 ? usable : options;
  const lower = pool.map((o) => o.trim().toLowerCase());

  for (const c of candidates) {
    const target = c.trim().toLowerCase();
    if (!target) continue;
    const exactIdx = lower.findIndex((o) => o === target);
    if (exactIdx >= 0) return pool[exactIdx];
  }
  for (const c of candidates) {
    const target = c.trim().toLowerCase();
    if (!target) continue;
    const partialIdx = lower.findIndex((o) => o.includes(target) || target.includes(o));
    if (partialIdx >= 0) return pool[partialIdx];
  }
  return null;
}

export function matchEnglishLevelOption(
  options: string[] | undefined,
  resume: ResumeProfile,
  isPortuguese: boolean
): string {
  const eng = (resume.languages || []).find((l) => /english|ingl[êe]s/i.test(l.name));
  const prof = (eng?.proficiency || 'Fluent / C1').toLowerCase();

  let candidates: string[];
  if (/native|nativo|c2|bilingual|bil[ií]ngue/.test(prof)) {
    candidates = ['C2', 'Fluent', 'Fluente', 'Native', 'C1', 'Advanced', 'Avançado'];
  } else if (/fluent|fluente|c1/.test(prof)) {
    candidates = ['C1', 'Fluent', 'Fluente', 'C2', 'Advanced', 'Avançado'];
  } else if (/advanced|avan[çc]ado|b2/.test(prof)) {
    candidates = ['C1', 'B2', 'Advanced', 'Avançado', 'Upper Intermediate'];
  } else if (/intermediate|intermedi[áa]rio|b1/.test(prof)) {
    candidates = ['B1', 'B2', 'Intermediate', 'Intermediário'];
  } else {
    candidates = ['A2', 'A1', 'Basic', 'Básico'];
  }

  const matched = matchOptionValue(options, candidates);
  if (matched) return matched;
  return eng?.proficiency || (isPortuguese ? 'Avançado' : 'C1');
}

// JS \b is ASCII-only, so accented words ("última") are matched without word boundaries.
const CURRENT_HINT = /(\batual|[uú]ltim[ao]\b|\bcurrent|\blast\b|\bpresent\b)/;
const PAY_HINT = /remunera[cç][aã]o|sal[aá]ri|salary|compensation|ganha/;

/** "Qual a sua última / atual remuneração?" → true. Expectation questions → false. */
export function isCurrentSalaryQuestion(keyText: string): boolean {
  const t = keyText.toLowerCase();
  if (/pretens|expectativa|expect|desired|target/.test(t)) return false;
  return PAY_HINT.test(t) && CURRENT_HINT.test(t);
}

export function isMotivationQuestion(keyText: string): boolean {
  return /motiva|fatores|influenciaram|por\s*que\s*(voc[eê]|quer|deseja)|why\s+(do\s+you\s+want|are\s+you\s+interested)|what\s+attracts/.test(
    keyText.toLowerCase()
  );
}

function parseBrlNumbers(raw: string): number[] {
  const out: number[] = [];
  const re = /(\d[\d.,]*)\s*(k\b|mil\b)?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    // "12.000,00" → 12000 ; "12,000" → 12000 ; "12k" / "12 mil" → 12000
    const cleaned = m[1]
      .replace(/\.(?=\d{3}(\D|$))/g, '')
      .replace(/,\d{1,2}$/, '')
      .replace(/[.,]/g, '');
    let v = Number(cleaned);
    if (m[2]) v *= 1000;
    if (Number.isFinite(v) && v >= 500) out.push(v);
  }
  return out;
}

const brl = (v: number) =>
  `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "8500" → "R$ 8.500,00 por mês"; keeps free text when no number is found. */
export function formatBrlAmount(raw: string): string {
  const nums = parseBrlNumbers(raw || '');
  if (nums.length === 0) return (raw || '').trim();
  return `${brl(nums[0])} por mês`;
}

/** "9000-11000" → "Entre R$ 9.000,00 e R$ 11.000,00 por mês"; '' when not a range/number. */
export function formatBrlRange(raw: string | undefined): string {
  const nums = parseBrlNumbers(raw || '');
  if (nums.length === 0) return '';
  if (nums.length === 1) return `${brl(nums[0])} por mês`;
  const [a, b] = [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
  return `Entre ${brl(a)} e ${brl(b)} por mês`;
}

/** Picks the option that best matches the stated motivations; free text when no options. */
export function pickMotivationAnswer(options: string[] | undefined, motivations: string): string {
  const wanted = motivations
    .split(/[,;\n]/)
    .map((m) => m.trim())
    .filter(Boolean);
  if (wanted.length === 0) return '';
  if (!options || options.length === 0) return wanted.join(', ');
  const norm = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const w of wanted) {
    const key = norm(w).split(/\s+/)[0];
    const hit = options.find((o) => norm(o).includes(key));
    if (hit) return hit;
  }
  return '';
}

export function formatSalaryForField(
  keyText: string,
  settings: UserSettings,
  isPortuguese: boolean,
  resume?: ResumeProfile,
  job?: JobPosting
): { value: string; reasoning: string; isMarketCalibrated: boolean } {
  const wantsBrl = /\bbrl\b|r\$|reais|real/.test(keyText);
  const wantsUsd = !wantsBrl && /\busd\b|\$|dollar|d[oó]lar/.test(keyText);
  const wantsMonthly = /month|mensal|\/m[eê]s|per\s*month/.test(keyText);

  const hasCustomBrl = !isUneditedTemplateSalary(settings.salaryBrlMonthly);
  const hasCustomUsd = !isUneditedTemplateSalary(settings.salaryUsdYearly);

  if (wantsUsd && hasCustomUsd) {
    if (wantsMonthly) {
      const numMatch = (settings.salaryUsdYearly || '').replace(/,/g, '').match(/\d{3,6}/);
      if (numMatch) {
        const rawNum = Number(numMatch[0]);
        const monthly = rawNum > 25000 ? Math.round(rawNum / 12 / 100) * 100 : rawNum;
        return {
          value: `$${monthly.toLocaleString('en-US')} USD/month`,
          reasoning: 'Converted your custom Settings USD target to Monthly USD',
          isMarketCalibrated: false,
        };
      }
    }
    return {
      value: settings.salaryUsdYearly,
      reasoning: 'Matched from your custom Settings -> USD target',
      isMarketCalibrated: false,
    };
  }

  if ((wantsBrl || (isPortuguese && !wantsUsd)) && hasCustomBrl) {
    return {
      value: settings.salaryBrlMonthly,
      reasoning: 'Matched from your custom Settings -> BRL/month target',
      isMarketCalibrated: false,
    };
  }

  if (!wantsBrl && !isPortuguese && hasCustomUsd) {
    return {
      value: settings.salaryUsdYearly,
      reasoning: 'Matched from your custom Settings -> USD target',
      isMarketCalibrated: false,
    };
  }

  const range = formatBrlRange(settings.expectedSalaryRangeBrl);
  if (range && (wantsBrl || isPortuguese) && !wantsUsd) {
    return {
      value: range,
      reasoning: 'Matched expected salary range from your application profile (Settings)',
      isMarketCalibrated: false,
    };
  }

  // No custom salary locked -> compute realistic market-calibrated estimate
  if (resume && job) {
    const est = estimateRealisticMarketSalary(resume, job, keyText, settings);
    return {
      value: est.value,
      reasoning: est.reasoning,
      isMarketCalibrated: true,
    };
  }

  return {
    value: '',
    reasoning: 'Pending AI market-calibrated salary estimate (CV × Employer × Location × Role)',
    isMarketCalibrated: true,
  };
}

function pickContractOption(
  options: string[] | undefined,
  pref: UserSettings['contractType'],
  isPortuguese: boolean
): string {
  if (!options || options.length === 0) {
    if (pref === 'Both') return isPortuguese ? 'Aceito CLT ou PJ' : 'Open to Contractor or EOR';
    return pref;
  }

  const lower = options.map((o) => o.toLowerCase());
  const findBy = (pred: (s: string) => boolean): string | null => {
    const idx = lower.findIndex(pred);
    return idx >= 0 ? options[idx] : null;
  };

  if (pref === 'CLT') {
    return (
      findBy((s) => s.includes('clt') && !s.includes('pj')) ??
      findBy((s) => s.includes('eor')) ??
      findBy((s) => s.includes('clt')) ??
      options[0]
    );
  }
  if (pref === 'PJ') {
    return (
      findBy((s) => s.includes('pj') && !s.includes('clt')) ??
      findBy((s) => s.includes('contractor')) ??
      findBy((s) => s.includes('pj')) ??
      options[0]
    );
  }
  if (pref === 'International') {
    return (
      findBy((s) => s.includes('international') || s.includes('contractor')) ??
      findBy((s) => s.includes('open') || s.includes('aceito')) ??
      options[0]
    );
  }
  return (
    findBy((s) => s.includes('open') || s.includes('aceito') || (s.includes('clt') && s.includes('pj'))) ??
    options[0]
  );
}

/**
 * Stage 1: Zero-token heuristic field matcher.
 * Maps standard ATS fields (inputs, selects, Country (Residence), English level, and CV file uploads)
 * directly from ResumeProfile and UserSettings without calling Gemini.
 */
export function runHeuristicAutofill(
  fields: SimulatorFormField[],
  resume: ResumeProfile,
  settings: UserSettings,
  job: JobPosting
): {
  resolved: AutofillMapping[];
  unresolved: SimulatorFormField[];
} {
  const resolved: AutofillMapping[] = [];
  const unresolved: SimulatorFormField[] = [];
  const isPortuguese = job.language === 'pt-BR';
  const nameParts = (resume.basics.fullName || '').trim().split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.slice(1).join(' ') || '';

  for (const field of fields) {
    if (isHoneypotField(field)) {
      continue;
    }

    const hint = (field.semanticHint || '').toLowerCase();
    const keyText = `${field.id} ${field.name} ${field.label} ${field.placeholder || ''}`.toLowerCase();

    // Application-profile answers run first: Gupy asks these as open textareas.
    if (isCurrentSalaryQuestion(keyText) && settings.currentSalaryBrlMonthly?.trim()) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: formatBrlAmount(settings.currentSalaryBrlMonthly),
        source: 'heuristic',
        reasoning: 'Matched current salary from your application profile (Settings)',
      });
      continue;
    }

    if (isMotivationQuestion(keyText) && settings.applicationMotivations?.trim()) {
      const value = pickMotivationAnswer(field.options, settings.applicationMotivations);
      if (value) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value,
          source: 'heuristic',
          reasoning: 'Matched your stated motivations from your application profile (Settings)',
        });
        continue;
      }
    }


    // Open-ended screening questions (textarea) always go to Stage 2 AI unless explicitly hinted
    if (field.type === 'textarea' && !hint) {
      unresolved.push(field);
      continue;
    }

    if (
      field.type === 'file' ||
      hint === 'resumefile' ||
      /\b(resume|curr[ií]culo|cv)\b/.test(keyText)
    ) {
      // NEVER attach the CV PDF to non-resume upload slots (medical/PcD laudo, cover letter, photo, portfolio)
      const isNonResumeFile =
        /\b(laudo|m[ée]dic[oa]|pcd|defici[êe]ncia|medical|certificate|comprovante|cover\s*letter|carta|photo|foto|avatar|picture|portfolio|portf[óo]lio)\b/.test(
          keyText
        ) && !/\b(resume|curr[ií]culo|cv)\b/.test(keyText);
      if (isNonResumeFile) {
        continue;
      }
      const pdfName =
        resume.sourcePdfName ||
        `${resume.basics.fullName.trim().replace(/\s+/g, '_') || 'Candidate'}_CV.pdf`;
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: pdfName,
        source: 'file',
        reasoning: 'Attached active structured resume PDF',
      });
      continue;
    }

    if (hint === 'firstname' || /first\s*name|primeiro\s*nome/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: firstName,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> First Name',
      });
      continue;
    }

    if (hint === 'lastname' || /last\s*name|sobrenome|surname/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: lastName,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> Last Name',
      });
      continue;
    }

    if (hint === 'fullname' || /full\s*name|nome\s*completo/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.fullName,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> Full Name',
      });
      continue;
    }

    if (field.type === 'email' || hint === 'email' || /e-?mail/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.email,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> Email',
      });
      continue;
    }

    if (field.type === 'tel' || hint === 'phone' || /phone|telefone|whatsapp|celular/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.phone,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> Phone',
      });
      continue;
    }

    if (hint === 'linkedin' || /linkedin/.test(keyText)) {
      const validLinkedin = normalizeValidProfileUrl(resume.basics.linkedin, 'linkedin');
      if (validLinkedin) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: validLinkedin,
          source: 'heuristic',
          reasoning: 'Matched verified LinkedIn URL from Resume Basics',
        });
      } else {
        // Never paste literal "LinkedIn" or invalid text into a URL field; keep unresolved so user/AI flags it
        unresolved.push(field);
      }
      continue;
    }

    if (hint === 'github' || /github|portf[oó]lio/.test(keyText)) {
      const validGithub =
        normalizeValidProfileUrl(resume.basics.github, 'github') ||
        normalizeValidProfileUrl(resume.basics.portfolio, 'any');
      if (validGithub) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: validGithub,
          source: 'heuristic',
          reasoning: 'Matched verified GitHub / Portfolio URL from Resume Basics',
        });
      } else {
        unresolved.push(field);
      }
      continue;
    }

    if (
      hint === 'country' ||
      /\bcountry\b|residence|pa[ií]s|resid[êe]ncia/.test(keyText)
    ) {
      const country = extractCountryFromLocation(resume.basics.location, isPortuguese);
      const val =
        field.type === 'select' && field.options?.length
          ? matchOptionValue(field.options, [country, 'Brazil', 'Brasil']) || country
          : country;
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: val,
        source: 'heuristic',
        reasoning: 'Extracted Country of Residence from Resume Location',
      });
      continue;
    }

    if (hint === 'location' || /location|city|cidade|estado|endere[cç]o/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.location,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> Location',
      });
      continue;
    }

    if (
      hint === 'currentcompany' ||
      /current\s*(company|employer|organization)|empresa\s*atual|\bcompany\b(?!.*size)/.test(keyText)
    ) {
      const currentCompany = resume.experiences?.[0]?.company || '';
      if (currentCompany) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: currentCompany,
          source: 'heuristic',
          reasoning: 'Matched latest employer from Resume Experience',
        });
        continue;
      }
    }

    if (
      hint === 'currenttitle' ||
      /current\s*(title|role|position|job)|cargo\s*atual|\bheadline\b/.test(keyText)
    ) {
      const currentTitle = resume.experiences?.[0]?.role || resume.basics.headline || '';
      if (currentTitle) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: currentTitle,
          source: 'heuristic',
          reasoning: 'Matched latest role / headline from Resume Experience',
        });
        continue;
      }
    }

    if (
      hint === 'school' ||
      /\b(school|university|college|institution|universidade|faculdade|institui[çc][aã]o)\b/.test(keyText)
    ) {
      const school = resume.education?.[0]?.institution || '';
      if (school) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: school,
          source: 'heuristic',
          reasoning: 'Matched primary institution from Resume Education',
        });
        continue;
      }
    }

    if (
      hint === 'degree' ||
      /\b(degree|grau|forma[çc][aã]o|escolaridade|diploma)\b/.test(keyText)
    ) {
      const degree = resume.education?.[0]?.degree || '';
      if (degree) {
        const val =
          field.type === 'select' && field.options?.length
            ? matchOptionValue(field.options, [
                degree,
                /\b(bachelor|bacharel|b\.?s\.?c?|b\.?a\.?|gradua[çc][aã]o)\b/i.test(degree) ? "Bachelor's" : '',
                /\b(master|mestr|m\.?s\.?c?|m\.?a\.?|mba)\b/i.test(degree) ? "Master's" : '',
                /technolog|tecn[oó]logo|associate/i.test(degree) ? 'Associate' : '',
              ].filter(Boolean)) || degree
            : degree;
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: val,
          source: 'heuristic',
          reasoning: 'Matched degree from Resume Education',
        });
        continue;
      }
    }

    if (
      hint === 'fieldofstudy' ||
      /field\s*of\s*study|\b(major|discipline|curso|[áa]rea\s*de\s*forma[çc][aã]o)\b/.test(keyText)
    ) {
      const studyField = resume.education?.[0]?.field || '';
      if (studyField) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value: studyField,
          source: 'heuristic',
          reasoning: 'Matched field of study from Resume Education',
        });
        continue;
      }
    }

    if (/years?\s*(of)?\s*(professional\s*)?experience|anos\s*de\s*experi[êe]ncia/.test(keyText)) {
      const yrs = inferYearsOfExperience(resume);
      const val =
        field.type === 'select' && field.options?.length
          ? matchOptionValue(field.options, [`${yrs}+`, `${yrs}`, '5+', '5-7', '3-5']) || String(yrs)
          : String(yrs);
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: val,
        source: 'heuristic',
        reasoning: `Computed ${yrs} years strictly from Resume Experience dates`,
      });
      continue;
    }

    if (/english|ingl[êe]s/.test(keyText)) {
      const val = matchEnglishLevelOption(field.options, resume, isPortuguese);
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: val,
        source: 'heuristic',
        reasoning: 'Matched English proficiency from Resume Languages',
      });
      continue;
    }

    if (
      hint === 'contracttype' ||
      /clt|pj|contrata[cç][aã]o|engagement\s*model|contract\s*type/.test(keyText)
    ) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: pickContractOption(field.options, settings.contractType, isPortuguese),
        source: 'heuristic',
        reasoning: `Matched from Brazilian / International Default (${settings.contractType})`,
      });
      continue;
    }

    if (
      hint === 'salaryexpectation' ||
      /salary|compensation|pretens[aã]o\s*salarial|expectativa\s*salarial|remunera[cç][aã]o/.test(keyText)
    ) {
      const { value, reasoning, isMarketCalibrated } = formatSalaryForField(
        keyText,
        settings,
        isPortuguese,
        resume,
        job
      );
      if (!isMarketCalibrated && value) {
        resolved.push({
          fieldId: field.id,
          label: field.label,
          value,
          source: 'heuristic',
          reasoning,
        });
      } else {
        // Route auto/market-calibrated salary to Stage 2 AI so Gemini crosses CV × Employer × Location × Role
        // with our realistic market band anchor (never blindly stamping a hardcoded demo salary).
        unresolved.push(field);
      }
      continue;
    }

    if (/notice|disponibilidade|start\s*date|in[ií]cio/.test(keyText)) {
      const val =
        field.type === 'select' && field.options?.length
          ? matchOptionValue(field.options, [settings.noticePeriod, '30 dias', '30 days', 'Imediata']) ||
            settings.noticePeriod
          : settings.noticePeriod;
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: val,
        source: 'heuristic',
        reasoning: 'Matched availability / notice period from Settings',
      });
      continue;
    }

    unresolved.push(field);
  }

  return { resolved, unresolved };
}

export interface ParsedResumeDate {
  raw: string;
  year: string;
  monthNumber: number | null;
  monthPadded: string;
  monthNameEn: string;
  monthShortEn: string;
  monthNamePt: string;
  isoMonth: string;
  slashMonthYear: string;
  isPresent: boolean;
}

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_SHORTS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const MONTH_LOOKUP: Array<[RegExp, number]> = [
  [/\b(jan|janeiro|january)\b/i, 1],
  [/\b(feb|fev|fevereiro|february)\b/i, 2],
  [/\b(mar|mar[çc]o|march)\b/i, 3],
  [/\b(apr|abr|abril|april)\b/i, 4],
  [/\b(may|mai|maio)\b/i, 5],
  [/\b(jun|junho|june)\b/i, 6],
  [/\b(jul|julho|july)\b/i, 7],
  [/\b(aug|ago|agosto|august)\b/i, 8],
  [/\b(sep|sept|set|setembro|september)\b/i, 9],
  [/\b(oct|out|outubro|october)\b/i, 10],
  [/\b(nov|novembro|november)\b/i, 11],
  [/\b(dec|dez|dezembro|december)\b/i, 12],
];

/**
 * Parses resume dates in EN/PT-BR/ISO/slash formats ("Jan 2025", "Mai 2022", "2023-05", "05/2021", "Present").
 */
export function parseResumeDateParts(rawDate: string | undefined): ParsedResumeDate {
  const raw = String(rawDate || '').trim();
  const isPresent = /\b(present|current|atual|atualmente|now|ongoing|hoje)\b/i.test(raw);
  const yearMatch = raw.match(/\b((?:19|20)\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '';

  let monthNumber: number | null = null;
  const isoMatch = raw.match(/\b(?:19|20)\d{2}[-/](0?[1-9]|1[0-2])\b/);
  const slashMatch = raw.match(/\b(0?[1-9]|1[0-2])[-/](?:19|20)\d{2}\b/);
  if (isoMatch) {
    monthNumber = Number(isoMatch[1]);
  } else if (slashMatch) {
    monthNumber = Number(slashMatch[1]);
  } else {
    for (const [rx, mNum] of MONTH_LOOKUP) {
      if (rx.test(raw)) {
        monthNumber = mNum;
        break;
      }
    }
  }

  const mIdx = monthNumber ? monthNumber - 1 : -1;
  const monthPadded = monthNumber ? String(monthNumber).padStart(2, '0') : '';
  const monthNameEn = mIdx >= 0 ? MONTH_NAMES_EN[mIdx] : '';
  const monthShortEn = mIdx >= 0 ? MONTH_SHORTS_EN[mIdx] : '';
  const monthNamePt = mIdx >= 0 ? MONTH_NAMES_PT[mIdx] : '';
  const isoMonth = year && monthPadded ? `${year}-${monthPadded}` : year ? `${year}-01` : '';
  const slashMonthYear = year && monthPadded ? `${monthPadded}/${year}` : year;

  return {
    raw,
    year,
    monthNumber,
    monthPadded,
    monthNameEn,
    monthShortEn,
    monthNamePt,
    isoMonth,
    slashMonthYear,
    isPresent,
  };
}

export interface RepeaterFieldDescriptor {
  keyText: string;
  inputType: string;
  placeholder?: string;
  options?: string[];
}

function formatDateFieldValue(
  parsed: ParsedResumeDate,
  desc: RepeaterFieldDescriptor
): string | null {
  if (parsed.isPresent || (!parsed.year && !parsed.monthNumber)) return null;
  const key = desc.keyText.toLowerCase();
  const ph = (desc.placeholder || '').toLowerCase();
  const isMonthOnly = /\b(month|m[eê]s)\b/.test(key) && !/\b(year|ano)\b/.test(key);
  const isYearOnly = /\b(year|ano)\b/.test(key) && !/\b(month|m[eê]s)\b/.test(key);

  if (desc.inputType === 'month') {
    return parsed.isoMonth || null;
  }
  if (desc.inputType === 'date') {
    return parsed.isoMonth ? `${parsed.isoMonth}-01` : null;
  }
  if (desc.inputType === 'select' && desc.options?.length) {
    if (isYearOnly) {
      return matchOptionValue(desc.options, [parsed.year]) || null;
    }
    if (isMonthOnly) {
      return (
        matchOptionValue(
          desc.options,
          [
            parsed.monthNameEn,
            parsed.monthShortEn,
            parsed.monthNamePt,
            parsed.monthPadded,
            parsed.monthNumber ? String(parsed.monthNumber) : '',
          ].filter(Boolean)
        ) || null
      );
    }
    return matchOptionValue(desc.options, [parsed.year, parsed.slashMonthYear].filter(Boolean)) || null;
  }
  if (isYearOnly) return parsed.year || null;
  if (isMonthOnly) return parsed.monthPadded || parsed.monthNameEn || null;
  if (/yyyy\s*-\s*mm/.test(ph)) return parsed.isoMonth || null;
  if (/mm\s*\/\s*yyyy/.test(ph)) return parsed.slashMonthYear || null;
  return parsed.slashMonthYear || parsed.year || null;
}

/**
 * Maps a single Education repeater sub-field (Workable, Greenhouse, SmartRecruiters, Breezy, Gupy)
 * to the right value from a structured EducationItem.
 */
export function resolveEducationRepeaterField(
  edu: ResumeProfile['education'][number],
  desc: RepeaterFieldDescriptor
): string | null {
  const key = `${desc.keyText} ${desc.placeholder || ''}`.toLowerCase();
  if (/\b(school|university|college|institution|universidade|faculdade|institui[çc][aã]o|escola)\b/.test(key)) {
    return edu.institution || null;
  }
  if (/field\s*of\s*study|\b(major|discipline|curso|[áa]rea|study|especialidade)\b/.test(key)) {
    return edu.field || null;
  }
  if (/\b(degree|grau|forma[çc][aã]o|escolaridade|diploma|t[ií]tulo)\b/.test(key)) {
    if (desc.inputType === 'select' && desc.options?.length) {
      return (
        matchOptionValue(
          desc.options,
          [
            edu.degree,
            /\b(bachelor|bacharel|b\.?s\.?c?|b\.?a\.?|gradua[çc][aã]o)\b/i.test(edu.degree) ? "Bachelor's" : '',
            /\b(master|mestr|m\.?s\.?c?|m\.?a\.?|mba)\b/i.test(edu.degree) ? "Master's" : '',
            /technolog|tecn[oó]logo|associate/i.test(edu.degree) ? 'Associate' : '',
            /phd|ph\.d|doctor|doutor/i.test(edu.degree) ? 'Doctorate' : '',
          ].filter(Boolean)
        ) || edu.degree || null
      );
    }
    return edu.degree || null;
  }
  if (/\b(start|from|in[ií]cio|de)\b/.test(key) && /\b(date|month|year|data|m[eê]s|ano|from|start|in[ií]cio)\b/.test(key)) {
    return formatDateFieldValue(parseResumeDateParts(edu.startDate), desc);
  }
  if (/\b(end|to|graduat|t[eé]rmino|fim|conclus[aã]o|at[eé])\b/.test(key)) {
    return formatDateFieldValue(parseResumeDateParts(edu.endDate), desc);
  }
  return null;
}

/**
 * Maps a single Experience repeater sub-field (Workable, Greenhouse, SmartRecruiters, Breezy, Gupy)
 * to the right value from a structured WorkExperience.
 */
export function resolveExperienceRepeaterField(
  exp: ResumeProfile['experiences'][number],
  desc: RepeaterFieldDescriptor
): string | boolean | null {
  const key = `${desc.keyText} ${desc.placeholder || ''}`.toLowerCase();
  if (desc.inputType === 'checkbox' && /current|present|still\s*work|atual|trabalho\s*aqui/.test(key)) {
    return Boolean(exp.current || parseResumeDateParts(exp.endDate).isPresent);
  }
  if (/\b(title|role|position|cargo|fun[çc][aã]o|job\s*title)\b/.test(key)) {
    return exp.role || null;
  }
  if (/\b(company|employer|organization|empresa|organiza[çc][aã]o)\b/.test(key)) {
    return exp.company || null;
  }
  if (/\b(location|city|cidade|local)\b/.test(key)) {
    return exp.location || null;
  }
  if (
    desc.inputType === 'textarea' ||
    /\b(summary|description|responsibilities|atividades|descri[çc][aã]o|resumo)\b/.test(key)
  ) {
    if (!Array.isArray(exp.bullets) || exp.bullets.length === 0) return null;
    return exp.bullets.map((b) => `• ${b}`).join('\n');
  }
  if (/\b(start|from|in[ií]cio)\b/.test(key) && /\b(date|month|year|data|m[eê]s|ano|from|start|in[ií]cio)\b/.test(key)) {
    return formatDateFieldValue(parseResumeDateParts(exp.startDate), desc);
  }
  if (/\b(end|to|t[eé]rmino|fim|at[eé])\b/.test(key)) {
    if (exp.current) return null;
    return formatDateFieldValue(parseResumeDateParts(exp.endDate), desc);
  }
  return null;
}
