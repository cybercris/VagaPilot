import type {
  AutofillMapping,
  JobPosting,
  ResumeProfile,
  SimulatorFormField,
  UserSettings,
} from './types';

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
  // Both
  return (
    findBy((s) => s.includes('open') || s.includes('aceito') || (s.includes('clt') && s.includes('pj'))) ??
    options[0]
  );
}

/**
 * Stage 1: Zero-token heuristic field matcher.
 * Maps standard ATS fields directly from ResumeProfile and UserSettings without calling Gemini.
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

  for (const field of fields) {
    const hint = (field.semanticHint || '').toLowerCase();
    const keyText = `${field.id} ${field.name} ${field.label}`.toLowerCase();

    // Open-ended screening questions (textarea) always go to Stage 2 AI unless explicitly hinted
    if (field.type === 'textarea' && !hint) {
      unresolved.push(field);
      continue;
    }

    if (field.type === 'file' || hint === 'resumefile' || /resume|curr[ií]culo|cv/.test(keyText)) {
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

    if (hint === 'location' || /location|cidade|estado|endere[cç]o/.test(keyText)) {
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
      const value =
        isPortuguese || /brl|r\$/.test(keyText)
          ? settings.salaryBrlMonthly
          : settings.salaryUsdYearly;
      resolved.push({
        fieldId: field.id,
        label: field.label,
        value,
        source: 'heuristic',
        reasoning: isPortuguese
          ? 'Matched from Settings -> BRL/month expectation'
          : 'Matched from Settings -> USD/year expectation',
      });
      continue;
    }

    unresolved.push(field);
  }

  return { resolved, unresolved };
}
