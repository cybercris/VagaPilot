import type {
  AutofillMapping,
  JobPosting,
  ResumeProfile,
  SimulatorFormField,
  UserSettings,
} from './types';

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

export function formatSalaryForField(
  keyText: string,
  settings: UserSettings,
  isPortuguese: boolean
): { value: string; reasoning: string } {
  const wantsBrl = /\bbrl\b|r\$|reais|real/.test(keyText);
  const wantsUsd = !wantsBrl && /\busd\b|\$|dollar|d[oó]lar/.test(keyText);
  const wantsMonthly = /month|mensal|\/m[eê]s|per\s*month/.test(keyText);

  if (wantsUsd && wantsMonthly) {
    const numMatch = (settings.salaryUsdYearly || '').replace(/,/g, '').match(/\d{4,6}/);
    if (numMatch) {
      const yearly = Number(numMatch[0]);
      // If user already stored a monthly value (< 25,000), keep it; otherwise divide annual by 12
      const monthly = yearly > 25000 ? Math.round(yearly / 12 / 100) * 100 : yearly;
      return {
        value: `$${monthly.toLocaleString('en-US')} USD/month`,
        reasoning: 'Converted Settings USD yearly expectation to Monthly USD',
      };
    }
  }

  if (wantsBrl || (isPortuguese && !wantsUsd)) {
    return {
      value: settings.salaryBrlMonthly,
      reasoning: 'Matched from Settings -> BRL/month expectation',
    };
  }

  return {
    value: settings.salaryUsdYearly,
    reasoning: 'Matched from Settings -> USD/year expectation',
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
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.linkedin,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> LinkedIn',
      });
      continue;
    }

    if (hint === 'github' || /github|portf[oó]lio/.test(keyText)) {
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value: resume.basics.github || resume.basics.portfolio,
        source: 'heuristic',
        reasoning: 'Matched from Resume Basics -> GitHub / Portfolio',
      });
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
      /salary|compensation|pretens[aã]o\s*salarial|remunera[cç][aã]o/.test(keyText)
    ) {
      const { value, reasoning } = formatSalaryForField(keyText, settings, isPortuguese);
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value,
        source: 'heuristic',
        reasoning,
      });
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
