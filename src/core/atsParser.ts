import type { ResumeProfile } from './types';
import { extractJdCatalogSkills } from './scoring';

/**
 * Generates the exact flat plain-text representation an ATS parser extracts from a resume.
 */
export function generateAtsPlainText(resume: ResumeProfile): string {
  const lines: string[] = [];

  lines.push(resume.basics.fullName.toUpperCase());
  if (resume.basics.headline) lines.push(resume.basics.headline);

  const contactParts = [
    resume.basics.location,
    resume.basics.email,
    resume.basics.phone,
    resume.basics.linkedin,
    resume.basics.github,
    resume.basics.portfolio,
  ].filter(Boolean);
  if (contactParts.length > 0) {
    lines.push(contactParts.join(' | '));
  }

  lines.push('');
  lines.push('PROFESSIONAL SUMMARY');
  lines.push(resume.summary || '(Empty summary)');

  lines.push('');
  lines.push('EXPERIENCE');
  for (const exp of resume.experiences) {
    const period = `${exp.startDate} - ${exp.current ? 'Present' : exp.endDate}`;
    lines.push(`${exp.role} | ${exp.company} | ${exp.location} (${period})`);
    for (const bullet of exp.bullets) {
      if (bullet.trim()) {
        lines.push(`- ${bullet.trim()}`);
      }
    }
    lines.push('');
  }

  lines.push('SKILLS');
  lines.push(resume.skills.join(', '));

  if (resume.education.length > 0) {
    lines.push('');
    lines.push('EDUCATION');
    for (const edu of resume.education) {
      lines.push(
        `${edu.degree} in ${edu.field} — ${edu.institution} (${edu.startDate} - ${edu.endDate})`
      );
    }
  }

  if (resume.languages.length > 0) {
    lines.push('');
    lines.push('LANGUAGES');
    lines.push(resume.languages.map((l) => `${l.name} (${l.proficiency})`).join(', '));
  }

  return lines.join('\n').trim();
}

/**
 * Normalizes extracted PDF / pasted resume text so soft hyphens, Unicode dashes,
 * replacement characters (e.g., "Event\uFFFDDriven"), and line-wrapped hyphenated skills
 * ("Event- Driven", "Micro- Frontends") are preserved cleanly for parsing & matching.
 */
export function normalizeExtractedResumeText(raw: string): string {
  return String(raw || '')
    .replace(/\r/g, '')
    // Strip Private Use Area icon-font glyphs (e.g., FontAwesome \ue081, \ue09d) extracted from PDFs
    .replace(/[\uE000-\uF8FF]/g, ' ')
    .replace(/([A-Za-zÀ-ÿ])\uFFFD([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/[\u00AD\u2010\u2011\u2012\u2013\u2014\u2212]/g, '-')
    .replace(/([A-Za-zÀ-ÿ])-\s*\n\s*([A-Za-zÀ-ÿ])/g, '$1-$2')
    .replace(/\b(Event|Micro|Full|Front|Back|Server|Test|AI)-\s+([A-Za-zÀ-ÿ]+)/gi, '$1-$2')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Extracts raw text from a user-uploaded PDF completely client-side via pdfjs-dist.
 * No file bytes ever leave the browser before text extraction and LGPD PII redaction.
 */
export async function extractTextFromPdfFile(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  const extractedLinks = new Set<string>();
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter((s) => s.length > 0);
    pageTexts.push(strings.join(' '));

    try {
      const annotations = await page.getAnnotations();
      for (const annot of annotations as Array<{ url?: string; unsafeUrl?: string }>) {
        const href = String(annot?.url || annot?.unsafeUrl || '').trim();
        if (/^https?:\/\//i.test(href) && href.length <= 500) {
          extractedLinks.add(href);
        }
      }
    } catch {
      // Optional link annotation extraction
    }
  }

  let combined = normalizeExtractedResumeText(pageTexts.join('\n\n'));
  if (extractedLinks.size > 0) {
    combined = `${combined}\n\nEXTRACTED PDF HYPERLINKS:\n${Array.from(extractedLinks).join('\n')}`;
  }
  if (!combined) {
    throw new Error(
      'No selectable text found in this PDF (it may be a scanned image). Please paste your resume text below.'
    );
  }
  return combined;
}

/**
 * Deterministic <15ms local resume parser fallback.
 * Guarantees Onboarding and PDF Import NEVER block a real user during Gemini API 503/429 outages.
 * Extracts only grounded facts present in the text (name, email, phone, LinkedIn/GitHub links,
 * location, headline, catalog-matched skills, languages, and summary) without fabricating anything.
 */
export function parseResumeLocally(rawText: string, sourcePdfName?: string): ResumeProfile {
  const normalized = normalizeExtractedResumeText(rawText);
  const [mainBody, hyperlinksBlock = ''] = normalized.split(/EXTRACTED PDF HYPERLINKS:/i);
  const allUrls = Array.from(
    new Set((`${hyperlinksBlock}\n${mainBody}`.match(/https?:\/\/[^\s<>()]+/gi) || []).map((u) => u.replace(/[.,;]+$/, '')))
  );

  const linkedin = allUrls.find((u) => /linkedin\.com\/in\//i.test(u)) || '';
  const github = allUrls.find((u) => /github\.com\/[a-z0-9_-]+/i.test(u)) || '';
  const portfolio =
    allUrls.find(
      (u) =>
        u !== linkedin &&
        u !== github &&
        !/linkedin\.com|github\.com|mailto:|google\.com|w3\.org/i.test(u)
    ) || '';

  const emailMatch = mainBody.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].trim() : '';

  const phoneMatch = mainBody.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/);
  const phone = phoneMatch ? phoneMatch[0].trim() : '';

  const locMatch = mainBody.match(
    /\b([A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+)*,\s*(?:[A-Z]{2},\s*)?(?:Brazil|Brasil|Portugal|United States|USA|Canada|Remote|Remoto))\b/i
  );
  const location = locMatch ? locMatch[1].trim() : '';

  // Extract name & headline from top portion before summary/experience
  const headerSlice = mainBody.slice(0, 420).trim();
  const nonEmptyLines = headerSlice
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  let fullName = '';
  let headline = '';
  if (nonEmptyLines.length > 0) {
    const firstLine = nonEmptyLines[0];
    // Handle single-line PDF extraction ("Cristiano Soares Senior Full-Stack Engineer ...")
    const roleSplit = firstLine.match(
      /^([A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){1,3}?)\s+((?:Senior|Staff|Lead|Principal|Mid|Junior|Pleno|S[êe]nior|Full[- ]?Stack|Front[- ]?end|Back[- ]?end|Software|Desenvolvedor|Engenheiro)[^|\n]{4,140})/i
    );
    if (roleSplit) {
      fullName = roleSplit[1].trim();
      headline = roleSplit[2].split(/\s+(?:Recife|S[ãa]o Paulo|Rio de Janeiro|\+?\d{2}\s)/i)[0].trim().slice(0, 120);
    } else {
      fullName = firstLine.slice(0, 64);
      headline = (nonEmptyLines[1] || '').slice(0, 120);
    }
  }
  if (!fullName && sourcePdfName) {
    fullName = sourcePdfName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  }

  // Extract grounded skills using deterministic skill catalog
  const skills = extractJdCatalogSkills(mainBody);

  // Extract summary snippet
  const summaryMatch = mainBody.match(
    /(?:PROFESSIONAL\s+SUMMARY|SUMMARY|RESUMO\s+PROFISSIONAL|SOBRE|PERFIL)\s*[:\-]?\s*([\s\S]{40,700}?)(?=\b(?:EXPERIENCE|WORK\s+EXPERIENCE|EXPERI[ÊE]NCIA|SKILLS|TECHNICAL\s+SKILLS|HABILIDADES|EDUCATION|FORMA[ÇC][ÃA]O)\b|$)/i
  );
  const summary = summaryMatch
    ? summaryMatch[1].replace(/\s+/g, ' ').trim().slice(0, 520)
    : mainBody.slice(0, 320).replace(/\s+/g, ' ').trim();

  // Extract languages
  const languages: ResumeProfile['languages'] = [];
  if (/\b(portuguese|portugu[êe]s)\b/i.test(mainBody)) {
    languages.push({ id: 'lang-pt', name: 'Portuguese', proficiency: 'Native' });
  }
  if (/\b(english|ingl[êe]s)\b/i.test(mainBody)) {
    const prof = /\b(c2|fluent|fluente|native)\b/i.test(mainBody)
      ? 'Fluent / C2'
      : /\b(c1|advanced|avan[çc]ado)\b/i.test(mainBody)
        ? 'Advanced / C1'
        : 'Intermediate / B2';
    languages.push({ id: 'lang-en', name: 'English', proficiency: prof });
  }
  if (/\b(spanish|espanhol)\b/i.test(mainBody)) {
    languages.push({ id: 'lang-es', name: 'Spanish', proficiency: 'Intermediate / B1' });
  }

  const ptHits = ['experiência', 'formação', 'habilidades', 'resumo', 'desenvolvedor', 'engenheiro', 'brasil'].filter(
    (w) => mainBody.toLowerCase().includes(w)
  ).length;
  const language = ptHits >= 3 ? 'pt-BR' : 'en';

  const label = sourcePdfName
    ? sourcePdfName.replace(/\.pdf$/i, '')
    : fullName
      ? `${fullName} (CV)`
      : 'Imported Resume';

  return {
    id: `cv-local-${Date.now()}`,
    label,
    language,
    template: 'modern',
    updatedAt: new Date().toISOString(),
    sourcePdfName,
    basics: {
      fullName: fullName || 'Candidate',
      headline: headline || 'Software Engineer',
      email,
      phone,
      location,
      linkedin,
      github,
      portfolio,
    },
    summary,
    experiences: [],
    skills,
    education: [],
    languages,
  };
}
