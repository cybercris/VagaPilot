/**
 * Application journal: a reviewable record of exactly what was submitted in a job
 * application (screening answers, intro text, highlighted skills, ATS confirmation id).
 *
 * Persistence: the journal is stored as a delimited, human-readable block inside
 * `TrackedJob.notes`. This keeps it compatible with the deployed Firestore rules
 * (which whitelist tracked-job keys) and keeps it readable in any export.
 * Browser-safe: no node:* imports.
 */

export interface JournalAnswer {
  question: string;
  answer: string;
}

export interface ApplicationJournal {
  applicationId?: string;
  applicationUrl?: string;
  submittedAt?: string;
  submittedVia?: string;
  highlightedSkills: string[];
  answers: JournalAnswer[];
  introText?: string;
}

/** Optional job fields that an agent may send together with the journal (JSON record). */
export interface ApplicationRecordJobFields {
  title?: string;
  company?: string;
  location?: string;
  salary?: string;
  url?: string;
}

export interface ParsedApplicationRecord {
  job: ApplicationRecordJobFields;
  journal: ApplicationJournal | null;
}

export const JOURNAL_START = '<<<VAGAPILOT_JOURNAL v1>>>';
export const JOURNAL_END = '<<<END_VAGAPILOT_JOURNAL>>>';

const MAX_FIELD = 4000;
const MAX_ANSWERS = 60;

const clamp = (s: unknown, max = MAX_FIELD): string =>
  typeof s === 'string' ? s.trim().slice(0, max) : '';

export function emptyJournal(): ApplicationJournal {
  return { highlightedSkills: [], answers: [] };
}

export function isJournalEmpty(j: ApplicationJournal | null | undefined): boolean {
  if (!j) return true;
  return (
    !j.applicationId &&
    !j.applicationUrl &&
    !j.introText &&
    j.answers.length === 0 &&
    j.highlightedSkills.length === 0
  );
}

function splitSkills(raw: string): string[] {
  return raw
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
}

// Header labels accepted in PT-BR and EN.
const HEADER_PATTERNS: Array<[keyof ApplicationJournal, RegExp]> = [
  ['applicationId', /^(candidatura|application(?:\s*id)?|id da candidatura)\s*:\s*(.*)$/i],
  ['applicationUrl', /^(link da candidatura|application url|acompanhar)\s*:\s*(.*)$/i],
  ['submittedAt', /^(enviada em|submitted at|data)\s*:\s*(.*)$/i],
  ['submittedVia', /^(via|enviada via|submitted via)\s*:\s*(.*)$/i],
  ['highlightedSkills', /^(habilidades destacadas|highlighted skills|skills)\s*:\s*(.*)$/i],
];

const QUESTION_RE = /^(?:p|q|pergunta|question)\s*[:.]\s*(.*)$/i;
const ANSWER_RE = /^(?:r|a|resposta|answer)\s*[:.]\s*(.*)$/i;
const INTRO_RE = /^(?:apresenta[cç][aã]o|apresente-se|intro(?:duction)?|cover letter|carta)\s*:\s*(.*)$/i;

/**
 * Parses the plain-text journal format:
 *   Candidatura: 123456
 *   Link da candidatura: https://...
 *   Habilidades destacadas: React, Java, AWS
 *   P: question
 *   R: answer (may span lines)
 *   Apresentação:
 *   free text until the end
 */
export function parseJournalText(text: string): ApplicationJournal {
  const journal = emptyJournal();
  const lines = (text || '').replace(/\r\n?/g, '\n').split('\n');
  let mode: 'none' | 'question' | 'answer' | 'intro' = 'none';
  let current: JournalAnswer | null = null;
  const introParts: string[] = [];

  const flush = () => {
    if (current && (current.question.trim() || current.answer.trim())) {
      journal.answers.push({
        question: clamp(current.question, 1000),
        answer: clamp(current.answer),
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (mode === 'intro') {
      introParts.push(line);
      continue;
    }

    const intro = trimmed.match(INTRO_RE);
    if (intro) {
      flush();
      mode = 'intro';
      if (intro[1]) introParts.push(intro[1]);
      continue;
    }

    const q = trimmed.match(QUESTION_RE);
    if (q) {
      flush();
      current = { question: q[1], answer: '' };
      mode = 'question';
      continue;
    }

    const a = trimmed.match(ANSWER_RE);
    if (a && current) {
      current.answer = a[1];
      mode = 'answer';
      continue;
    }

    if (mode === 'none') {
      let matchedHeader = false;
      for (const [key, re] of HEADER_PATTERNS) {
        const m = trimmed.match(re);
        if (m) {
          matchedHeader = true;
          const value = m[2].trim();
          if (key === 'highlightedSkills') journal.highlightedSkills = splitSkills(value);
          else if (value) (journal as unknown as Record<string, string>)[key] = clamp(value, 600);
          break;
        }
      }
      if (matchedHeader) continue;
    }

    // Continuation lines.
    if (current && mode === 'question' && trimmed) {
      current.question = `${current.question}\n${trimmed}`.trim();
    } else if (current && mode === 'answer') {
      current.answer = `${current.answer}\n${line}`;
    }
  }
  flush();

  const intro = introParts.join('\n').trim();
  if (intro) journal.introText = clamp(intro);
  journal.answers = journal.answers
    .map((x) => ({ question: x.question.trim(), answer: x.answer.trim() }))
    .slice(0, MAX_ANSWERS);
  return journal;
}

export function formatJournalText(journal: ApplicationJournal): string {
  const out: string[] = [];
  if (journal.applicationId) out.push(`Candidatura: ${journal.applicationId}`);
  if (journal.applicationUrl) out.push(`Link da candidatura: ${journal.applicationUrl}`);
  if (journal.submittedAt) out.push(`Enviada em: ${journal.submittedAt}`);
  if (journal.submittedVia) out.push(`Via: ${journal.submittedVia}`);
  if (journal.highlightedSkills.length > 0) {
    out.push(`Habilidades destacadas: ${journal.highlightedSkills.join(', ')}`);
  }
  for (const a of journal.answers) {
    out.push(`P: ${a.question}`);
    out.push(`R: ${a.answer}`);
  }
  if (journal.introText) {
    out.push('Apresentação:');
    out.push(journal.introText);
  }
  return out.join('\n');
}

function journalFromJson(obj: Record<string, unknown>): ApplicationJournal {
  const j = emptyJournal();
  const src = (obj.journal && typeof obj.journal === 'object' ? obj.journal : obj) as Record<string, unknown>;
  j.applicationId = clamp(src.applicationId, 600) || undefined;
  j.applicationUrl = clamp(src.applicationUrl, 600) || undefined;
  j.submittedAt = clamp(src.submittedAt, 64) || undefined;
  j.submittedVia = clamp(src.submittedVia, 120) || undefined;
  j.introText = clamp(src.introText) || undefined;
  const skills = src.highlightedSkills;
  j.highlightedSkills = Array.isArray(skills)
    ? skills.map((s) => clamp(s, 120)).filter(Boolean).slice(0, 20)
    : typeof skills === 'string'
      ? splitSkills(skills)
      : [];
  const answers = src.answers;
  if (Array.isArray(answers)) {
    j.answers = answers
      .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
      .map((a) => ({ question: clamp(a.question, 1000), answer: clamp(a.answer) }))
      .filter((a) => a.question || a.answer)
      .slice(0, MAX_ANSWERS);
  }
  return j;
}

/**
 * Accepts either a JSON application record (as an agent like Claude in Chrome would emit)
 * or the plain-text journal format. Never throws.
 */
export function parseApplicationRecord(input: string): ParsedApplicationRecord {
  const text = (input || '').trim();
  if (!text) return { job: {}, journal: null };

  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      if (obj && typeof obj === 'object') {
        const job: ApplicationRecordJobFields = {};
        for (const key of ['title', 'company', 'location', 'salary', 'url'] as const) {
          const v = clamp(obj[key], key === 'url' ? 2000 : 240);
          if (v) job[key] = v;
        }
        const journal = journalFromJson(obj);
        return { job, journal: isJournalEmpty(journal) ? null : journal };
      }
    } catch {
      // fall through to the text format
    }
  }

  const journal = parseJournalText(text);
  return { job: {}, journal: isJournalEmpty(journal) ? null : journal };
}

/** Splits `TrackedJob.notes` into the user's free notes and the embedded journal block. */
export function splitNotesAndJournal(notes: string | undefined): {
  freeNotes: string;
  journal: ApplicationJournal | null;
} {
  const raw = notes || '';
  const start = raw.indexOf(JOURNAL_START);
  if (start === -1) return { freeNotes: raw, journal: null };
  const end = raw.indexOf(JOURNAL_END, start);
  const body = raw.slice(start + JOURNAL_START.length, end === -1 ? undefined : end);
  const after = end === -1 ? '' : raw.slice(end + JOURNAL_END.length);
  const freeNotes = `${raw.slice(0, start)}${after}`.trim();
  const journal = parseJournalText(body);
  return { freeNotes, journal: isJournalEmpty(journal) ? null : journal };
}

/** Rebuilds `notes` from free notes + journal (journal block always at the end). */
export function mergeJournalIntoNotes(
  freeNotes: string,
  journal: ApplicationJournal | null | undefined
): string {
  const base = (freeNotes || '').trim();
  if (!journal || isJournalEmpty(journal)) return base;
  const block = `${JOURNAL_START}\n${formatJournalText(journal)}\n${JOURNAL_END}`;
  return base ? `${base}\n\n${block}` : block;
}
