import type { ResumeProfile } from './types';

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
