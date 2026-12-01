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
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter((s) => s.length > 0);
    pageTexts.push(strings.join(' '));
  }

  const combined = pageTexts.join('\n\n').replace(/[ \t]{2,}/g, ' ').trim();
  if (!combined) {
    throw new Error(
      'No selectable text found in this PDF (it may be a scanned image). Please paste your resume text below.'
    );
  }
  return combined;
}
