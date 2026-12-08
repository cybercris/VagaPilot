import { jsPDF } from 'jspdf';
import type { ResumeProfile } from './types';

export interface GeneratedResumePdf {
  filename: string;
  base64: string;
  blob: Blob;
  byteLength: number;
  isOriginalUploadedPdf?: boolean;
}

function slugifyAscii(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

/**
 * Produces a clean, concise, recruiter-friendly PDF filename (e.g. `Cristiano_Soares_PTBR.pdf`
 * or `Cristiano_Soares_EN.pdf`) instead of verbose role-concatenated filenames.
 */
export function buildCleanResumePdfFilename(
  resume: Pick<ResumeProfile, 'basics' | 'language' | 'sourcePdfName'>,
  opts?: { tailored?: boolean; preferSourceName?: boolean }
): string {
  const isPt = String(resume.language || '').toLowerCase().startsWith('pt');
  const langTag = isPt ? 'PTBR' : 'ENG';
  if (opts?.preferSourceName && resume.sourcePdfName && resume.sourcePdfName.trim()) {
    const cleanSource = resume.sourcePdfName
      .trim()
      .replace(/\.pdf$/i, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 48);
    if (cleanSource) return `${cleanSource}.pdf`;
  }
  const nameSlug = slugifyAscii(resume.basics?.fullName || 'Resume') || 'Resume';
  return opts?.tailored ? `${nameSlug}_${langTag}_CV.pdf` : `${nameSlug}_${langTag}.pdf`;
}

/**
 * Rewrites a translated resume's `sourcePdfName` so translating `Cristiano_Soares_ENG.pdf`
 * to Portuguese saves as `Cristiano_Soares_PTBR.pdf` (and vice-versa).
 */
export function buildTranslatedPdfFilename(
  sourcePdfName: string | undefined,
  fullName: string | undefined,
  targetLang: 'en' | 'pt-BR'
): string {
  const targetTag = targetLang === 'pt-BR' ? 'PTBR' : 'ENG';
  const raw = String(sourcePdfName || '').trim();
  if (raw) {
    const base = raw.replace(/\.pdf$/i, '');
    if (/(?:^|[_-])(eng|en|en[_-]?us|pt|ptbr|pt[_-]?br)(?:$|[_-])/i.test(base)) {
      const replaced = base.replace(
        /(^|[_-])(eng|en|en[_-]?us|pt|ptbr|pt[_-]?br)(?=$|[_-])/gi,
        `$1${targetTag}`
      );
      return `${replaced}.pdf`;
    }
    return `${base}_${targetTag}.pdf`;
  }
  const nameSlug = slugifyAscii(fullName || 'Resume') || 'Resume';
  return `${nameSlug}_${targetTag}.pdf`;
}

export function base64ToPdfBlob(rawBase64: string): { blob: Blob; byteLength: number; cleanBase64: string } {
  const cleanBase64 = rawBase64.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(cleanBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    byteLength: bytes.byteLength,
    cleanBase64,
  };
}

/**
 * Returns the original uploaded PDF bytes (preserving 100% of original typography/layout)
 * when available and requested, otherwise generates a Modern ATS-friendly PDF.
 */
export function buildAttachmentFromResume(
  resume: ResumeProfile,
  opts?: { preferOriginalPdf?: boolean; tailored?: boolean }
): GeneratedResumePdf {
  const preferOriginal = opts?.preferOriginalPdf !== false && !opts?.tailored;
  if (preferOriginal && resume.rawPdfBase64 && resume.rawPdfBase64.trim().length > 100) {
    try {
      const { blob, byteLength, cleanBase64 } = base64ToPdfBlob(resume.rawPdfBase64);
      return {
        filename: buildCleanResumePdfFilename(resume, { preferSourceName: true }),
        base64: cleanBase64,
        blob,
        byteLength,
        isOriginalUploadedPdf: true,
      };
    } catch {
      // Fall back to generated Modern PDF if base64 is corrupt
    }
  }
  return generateResumePdf(resume, undefined, { tailored: opts?.tailored });
}

/**
 * Generates a refined, Modern emerald-accented ATS-friendly selectable-text PDF
 * (matching the clean visual hierarchy of Resume Studio's Modern preview)
 * with clickable LinkedIn/GitHub hyperlinks and concise recruiter-friendly filenames.
 */
export function generateResumePdf(
  resume: ResumeProfile,
  _targetRoleHint?: string,
  opts?: { tailored?: boolean }
): GeneratedResumePdf {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const marginTop = 44;
  const marginBottom = 42;
  const contentWidth = pageWidth - marginX * 2;
  const isPt = String(resume.language || '').toLowerCase().startsWith('pt');
  const isModern = resume.template !== 'simple';

  // Emerald brand accent matching ResumeStudio "Modern" template
  const accentRgb: [number, number, number] = isModern ? [4, 120, 87] : [17, 24, 39];

  let y = marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(28);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.text(title.toUpperCase(), marginX, y);
    y += 4;
    doc.setDrawColor(isModern ? 167 : 203, isModern ? 243 : 213, isModern ? 208 : 225);
    doc.setLineWidth(0.85);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 13;
  };

  /**
   * Bold title on the left with a right-aligned date on the same baseline. Long titles wrap
   * inside the space left by the date, so they never run into it ("agents)in progress").
   * Returns the y after the block.
   */
  const drawTitleWithRightDate = (
    title: string,
    date: string,
    titleSize: number,
    dateSize: number,
    lineHeight: number
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(dateSize);
    const dateWidth = date ? doc.getTextWidth(date) : 0;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(titleSize);
    const titleWidth = Math.max(120, contentWidth - (date ? dateWidth + 14 : 0));
    const lines = doc.splitTextToSize(title, titleWidth) as string[];
    ensureSpace(lines.length * lineHeight + 10);
    doc.setTextColor(15, 23, 42);
    lines.forEach((line, idx) => doc.text(line, marginX, y + idx * lineHeight));
    if (date) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(dateSize);
      doc.setTextColor(100, 116, 139);
      doc.text(date, pageWidth - marginX, y, { align: 'right' });
    }
    y += (lines.length - 1) * lineHeight;
  };

  // Header: Full Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text(resume.basics.fullName || 'Candidate Name', marginX, y);
  y += 16;

  // Headline (emerald accent in Modern template)
  if (resume.basics.headline) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    const headlineLines = doc.splitTextToSize(resume.basics.headline, contentWidth) as string[];
    for (const line of headlineLines) {
      ensureSpace(14);
      doc.text(line, marginX, y);
      y += 13.5;
    }
    y += 2;
  }

  // Contact line with clickable hyperlinks for LinkedIn / GitHub / Portfolio
  const plainContact = [resume.basics.location, resume.basics.email, resume.basics.phone]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  const linkItems: Array<{ label: string; url: string }> = [];
  if (resume.basics.linkedin?.trim()) {
    const raw = resume.basics.linkedin.trim();
    linkItems.push({ label: 'LinkedIn', url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
  }
  if (resume.basics.github?.trim()) {
    const raw = resume.basics.github.trim();
    linkItems.push({ label: 'GitHub', url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
  }
  if (resume.basics.portfolio?.trim()) {
    const raw = resume.basics.portfolio.trim();
    linkItems.push({ label: 'Portfolio', url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
  }

  if (plainContact.length > 0 || linkItems.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    const contactPrefix = plainContact.join('  ·  ');
    let cursorX = marginX;
    if (contactPrefix) {
      const prefixWidth = doc.getTextWidth(contactPrefix);
      if (prefixWidth < contentWidth - 130) {
        doc.text(contactPrefix, cursorX, y);
        cursorX += prefixWidth;
      } else {
        const lines = doc.splitTextToSize(contactPrefix, contentWidth) as string[];
        for (const l of lines) {
          doc.text(l, marginX, y);
          y += 11.5;
        }
        cursorX = marginX;
      }
    }
    linkItems.forEach((lk, idx) => {
      const sep = cursorX > marginX ? '  ·  ' : idx > 0 ? '  ·  ' : '';
      if (sep) {
        doc.setTextColor(100, 116, 139);
        doc.text(sep, cursorX, y);
        cursorX += doc.getTextWidth(sep);
      }
      doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.textWithLink(lk.label, cursorX, y, { url: lk.url });
      cursorX += doc.getTextWidth(lk.label);
    });
    y += 12;
  }

  // Professional Summary
  if (resume.summary && resume.summary.trim()) {
    drawSectionHeading(isPt ? 'Resumo Profissional' : 'Professional Summary');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    const summaryLines = doc.splitTextToSize(resume.summary.trim(), contentWidth) as string[];
    for (const line of summaryLines) {
      ensureSpace(13);
      doc.text(line, marginX, y);
      y += 13;
    }
    y += 3;
  }

  // Skills
  if (resume.skills && resume.skills.length > 0) {
    drawSectionHeading(isPt ? 'Habilidades' : 'Technical Skills');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(30, 41, 59);
    const skillText = resume.skills.filter(Boolean).join(' · ');
    const skillLines = doc.splitTextToSize(skillText, contentWidth) as string[];
    for (const line of skillLines) {
      ensureSpace(13);
      doc.text(line, marginX, y);
      y += 12.8;
    }
    y += 3;
  }

  // Work Experience
  if (resume.experiences && resume.experiences.length > 0) {
    drawSectionHeading(isPt ? 'Experiência Profissional' : 'Experience');
    for (const exp of resume.experiences) {
      ensureSpace(34);
      const dateRange = [
        exp.startDate,
        exp.current ? (isPt ? 'Atual' : 'Present') : exp.endDate,
      ]
        .filter(Boolean)
        .join(' – ');
      drawTitleWithRightDate(exp.role || 'Role', dateRange, 10.2, 8.8, 12.5);
      y += 12.5;

      const subLine = [exp.company, exp.location].filter(Boolean).join(' · ');
      if (subLine) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(71, 85, 105);
        doc.text(subLine, marginX, y);
        y += 12.5;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.3);
      doc.setTextColor(30, 41, 59);
      for (const bullet of exp.bullets || []) {
        const cleanBullet = String(bullet || '').trim();
        if (!cleanBullet) continue;
        const wrapped = doc.splitTextToSize(cleanBullet, contentWidth - 14) as string[];
        ensureSpace(wrapped.length * 12.5 + 3);
        doc.text('•', marginX + 2, y);
        wrapped.forEach((line, idx) => {
          doc.text(line, marginX + 12, y);
          if (idx < wrapped.length - 1) y += 12.5;
        });
        y += 13.5;
      }
      y += 5;
    }
  }

  // Education
  if (resume.education && resume.education.length > 0) {
    drawSectionHeading(isPt ? 'Formação Acadêmica' : 'Education');
    for (const ed of resume.education) {
      ensureSpace(24);
      const title = [ed.degree, ed.field].filter(Boolean).join(' — ');
      const dates = [ed.startDate, ed.endDate].filter(Boolean).join(' – ');
      drawTitleWithRightDate(title || ed.institution || 'Degree', dates, 9.5, 8.5, 12);
      y += 12;
      if (ed.institution) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(71, 85, 105);
        doc.text(ed.institution, marginX, y);
        y += 13;
      }
    }
  }

  // Languages
  if (resume.languages && resume.languages.length > 0) {
    drawSectionHeading(isPt ? 'Idiomas' : 'Languages');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(30, 41, 59);
    const langLine = resume.languages
      .map((l) => `${l.name}${l.proficiency ? ` (${l.proficiency})` : ''}`)
      .join('  ·  ');
    const wrapped = doc.splitTextToSize(langLine, contentWidth) as string[];
    for (const line of wrapped) {
      ensureSpace(12.5);
      doc.text(line, marginX, y);
      y += 12.5;
    }
  }

  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const filename = buildCleanResumePdfFilename(resume, { tailored: opts?.tailored });

  return {
    filename,
    base64,
    blob,
    byteLength: bytes.byteLength,
    isOriginalUploadedPdf: false,
  };
}
