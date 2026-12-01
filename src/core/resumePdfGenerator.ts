import { jsPDF } from 'jspdf';
import type { ResumeProfile } from './types';

export interface GeneratedResumePdf {
  filename: string;
  base64: string;
  blob: Blob;
  byteLength: number;
}

function slugifyAscii(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/**
 * Generates a clean, ATS-friendly, selectable-text PDF directly in the browser
 * for attaching to recruiter emails or downloading for inspection.
 */
export function generateResumePdf(
  resume: ResumeProfile,
  targetRoleHint?: string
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
  const isPt = resume.language.toLowerCase().startsWith('pt');

  let y = marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(28);
    y += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    doc.text(title.toUpperCase(), marginX, y);
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.75);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 12;
  };

  // Header: Full Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(resume.basics.fullName || 'Candidate Name', marginX, y);
  y += 16;

  // Headline
  if (resume.basics.headline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85);
    const headlineLines = doc.splitTextToSize(resume.basics.headline, contentWidth) as string[];
    for (const line of headlineLines) {
      ensureSpace(14);
      doc.text(line, marginX, y);
      y += 13;
    }
  }

  // Contact line
  const contactParts = [
    resume.basics.location,
    resume.basics.phone,
    resume.basics.email,
    resume.basics.linkedin,
    resume.basics.github,
    resume.basics.portfolio,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);

  if (contactParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const contactLines = doc.splitTextToSize(contactParts.join('  |  '), contentWidth) as string[];
    for (const line of contactLines) {
      ensureSpace(12);
      doc.text(line, marginX, y);
      y += 11;
    }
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
      y += 12.5;
    }
    y += 4;
  }

  // Skills
  if (resume.skills && resume.skills.length > 0) {
    drawSectionHeading(isPt ? 'Competências Técnicas' : 'Technical Skills');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(30, 41, 59);
    const skillText = resume.skills.filter(Boolean).join(' • ');
    const skillLines = doc.splitTextToSize(skillText, contentWidth) as string[];
    for (const line of skillLines) {
      ensureSpace(13);
      doc.text(line, marginX, y);
      y += 12.5;
    }
    y += 4;
  }

  // Work Experience
  if (resume.experiences && resume.experiences.length > 0) {
    drawSectionHeading(isPt ? 'Experiência Profissional' : 'Work Experience');
    for (const exp of resume.experiences) {
      ensureSpace(34);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      const roleHeader = `${exp.role || 'Role'}${exp.company ? ` — ${exp.company}` : ''}`;
      doc.text(roleHeader, marginX, y);

      const dateRange = [
        exp.startDate,
        exp.current ? (isPt ? 'Atual' : 'Present') : exp.endDate,
      ]
        .filter(Boolean)
        .join(' – ');
      if (dateRange) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(dateRange, pageWidth - marginX, y, { align: 'right' });
      }
      y += 12;

      if (exp.location) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(exp.location, marginX, y);
        y += 11;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(30, 41, 59);
      for (const bullet of exp.bullets || []) {
        const cleanBullet = String(bullet || '').trim();
        if (!cleanBullet) continue;
        const wrapped = doc.splitTextToSize(cleanBullet, contentWidth - 14) as string[];
        ensureSpace(wrapped.length * 12 + 3);
        doc.text('•', marginX + 2, y);
        wrapped.forEach((line, idx) => {
          doc.text(line, marginX + 12, y);
          if (idx < wrapped.length - 1) y += 12;
        });
        y += 13;
      }
      y += 5;
    }
  }

  // Education
  if (resume.education && resume.education.length > 0) {
    drawSectionHeading(isPt ? 'Formação Acadêmica' : 'Education');
    for (const ed of resume.education) {
      ensureSpace(24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      const title = [ed.degree, ed.field].filter(Boolean).join(' — ');
      doc.text(title || ed.institution || 'Degree', marginX, y);
      const dates = [ed.startDate, ed.endDate].filter(Boolean).join(' – ');
      if (dates) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(dates, pageWidth - marginX, y, { align: 'right' });
      }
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
      .join('  •  ');
    const wrapped = doc.splitTextToSize(langLine, contentWidth) as string[];
    for (const line of wrapped) {
      ensureSpace(12);
      doc.text(line, marginX, y);
      y += 12;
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

  const nameSlug = slugifyAscii(resume.basics.fullName || 'Resume');
  const roleSlug = targetRoleHint ? slugifyAscii(targetRoleHint) : slugifyAscii(resume.language || 'CV');
  const filename = roleSlug ? `${nameSlug}_${roleSlug}.pdf` : `${nameSlug}_CV.pdf`;

  return {
    filename,
    base64,
    blob,
    byteLength: bytes.byteLength,
  };
}
