/**
 * Deterministic truth-lock guards applied AFTER the LLM tailors a resume.
 * The model may reorder and reword, but these guards guarantee it never:
 *  - drops a real skill (e.g. "Docker" silently disappearing),
 *  - adds a skill that is not in the source resume,
 *  - shrinks an experience's bullet list (losing real evidence),
 *  - reports a degree/language gap the resume already covers.
 */

function normSkill(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Model order first (only real skills), then every original skill the model omitted. */
export function reconcileTailoredSkills(originalSkills: unknown[], modelSkills: unknown[]): string[] {
  const originals = originalSkills.map((s) => String(s || '').trim()).filter(Boolean);
  const byNorm = new Map<string, string>();
  for (const s of originals) {
    if (!byNorm.has(normSkill(s))) byNorm.set(normSkill(s), s);
  }
  const out: string[] = [];
  const used = new Set<string>();
  for (const raw of modelSkills) {
    const key = normSkill(String(raw || ''));
    const original = byNorm.get(key);
    if (original && !used.has(key)) {
      out.push(original);
      used.add(key);
    }
  }
  for (const [key, original] of byNorm) {
    if (!used.has(key)) {
      out.push(original);
      used.add(key);
    }
  }
  return out;
}

/** Keep the model's rewritten bullets only when it did not drop any of them. */
export function guardBulletCount(originalBullets: unknown, modelBullets: unknown): string[] {
  const orig = Array.isArray(originalBullets) ? originalBullets.map((b) => String(b)) : [];
  const next = Array.isArray(modelBullets)
    ? modelBullets.map((b) => String(b).trim()).filter(Boolean)
    : [];
  if (next.length === 0 || next.length < orig.length) return orig;
  return next;
}

const DEGREE_GAP_RE =
  /\b(degree|bachelor'?s?|b\.?s\.?c?|graduat\w*|diploma|computer science|engineering discipline)\b|gradua[cç][aã]o|bacharel\w*|forma[cç][aã]o (superior|acad[eê]mica)|ensino superior|ci[eê]ncia da computa[cç][aã]o/i;

const LANGUAGE_GAP_RE = /\b(english|ingl[eê]s|spanish|espanhol|portuguese|portugu[eê]s)\b/i;

interface EducationLike {
  degree?: string;
  field?: string;
  institution?: string;
}
interface LanguageLike {
  name?: string;
}

/** Remove "gaps" that contradict the resume's own education/languages sections. */
export function filterContradictedGaps(
  gaps: unknown[],
  education: EducationLike[] | undefined,
  languages: LanguageLike[] | undefined
): string[] {
  const hasDegree = (education || []).some((ed) =>
    /bachelor|b\.?s|bacharel|gradua|degree|engenharia|engineering|ci[eê]ncia|science|tecn[oó]logo|licenciatura/i.test(
      `${ed.degree || ''} ${ed.field || ''}`
    )
  );
  const langNames = (languages || []).map((l) => normSkill(l.name || ''));
  return gaps
    .map((g) => String(g || '').trim())
    .filter(Boolean)
    .filter((gap) => {
      if (hasDegree && DEGREE_GAP_RE.test(gap)) return false;
      const langMatch = gap.match(LANGUAGE_GAP_RE);
      if (langMatch) {
        const named = normSkill(langMatch[0]);
        const aliases: Record<string, string[]> = {
          english: ['english', 'ingles'],
          ingles: ['english', 'ingles'],
          spanish: ['spanish', 'espanhol'],
          espanhol: ['spanish', 'espanhol'],
          portuguese: ['portuguese', 'portugues'],
          portugues: ['portuguese', 'portugues'],
        };
        const candidates = aliases[named] || [named];
        if (langNames.some((n) => candidates.some((c) => n.includes(c)))) return false;
      }
      return true;
    });
}
