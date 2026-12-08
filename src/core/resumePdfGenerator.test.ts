import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64ToPdfBlob,
  buildAttachmentFromResume,
  buildCleanResumePdfFilename,
  buildTranslatedPdfFilename,
  generateResumePdf,
} from './resumePdfGenerator';
import type { ResumeProfile } from './types';

// Fictional profile: no real personal data.
function sampleResume(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    id: 'r-test',
    label: 'Test',
    language: 'en',
    template: 'modern',
    basics: {
      fullName: 'João Lima',
      headline: 'Senior Frontend Engineer',
      email: 'joao@example.org',
      phone: '+55 00 0000-0000',
      location: 'Recife, BR',
      linkedin: 'https://www.linkedin.com/in/joao-lima-test',
      github: 'https://github.com/joao-lima-test',
      portfolio: '',
    },
    summary: 'Frontend engineer focused on React and TypeScript.',
    skills: ['React', 'TypeScript', 'Node.js'],
    experiences: [
      {
        id: 'e1',
        company: 'Acme',
        role: 'Senior Frontend Engineer working on a very long platform modernization initiative across teams',
        location: 'Remote',
        startDate: 'Jan 2022',
        endDate: '',
        current: true,
        bullets: ['Built a design system used by 12 product teams.', ''],
      },
    ],
    education: [
      {
        id: 'ed1',
        institution: 'Fictional University',
        degree: 'Postgraduate',
        field: 'Software Engineering with AI (LLMs, RAG and autonomous agents)',
        startDate: '2025',
        endDate: 'in progress',
      },
    ],
    languages: [{ language: 'English', level: 'Advanced' }],
    ...overrides,
  } as unknown as ResumeProfile;
}

test('filenames are concise and language-tagged', () => {
  assert.equal(buildCleanResumePdfFilename(sampleResume()), 'Joao_Lima_ENG.pdf');
  assert.equal(buildCleanResumePdfFilename(sampleResume({ language: 'pt-BR' })), 'Joao_Lima_PTBR.pdf');
  assert.equal(buildCleanResumePdfFilename(sampleResume(), { tailored: true }), 'Joao_Lima_ENG_CV.pdf');
  assert.equal(
    buildCleanResumePdfFilename(sampleResume({ sourcePdfName: 'Meu CV (final).pdf' }), { preferSourceName: true }),
    'Meu_CV_final_.pdf'
  );
  assert.equal(buildTranslatedPdfFilename('Joao_Lima_ENG.pdf', 'João Lima', 'pt-BR'), 'Joao_Lima_PTBR.pdf');
  assert.equal(buildTranslatedPdfFilename('Resume.pdf', 'João Lima', 'en'), 'Resume_ENG.pdf');
  assert.equal(buildTranslatedPdfFilename(undefined, 'João Lima', 'en'), 'Joao_Lima_ENG.pdf');
});

test('generates a real PDF and keeps long titles text intact', () => {
  const pdf = generateResumePdf(sampleResume());
  assert.equal(pdf.filename, 'Joao_Lima_ENG.pdf');
  assert.ok(pdf.byteLength > 2000);
  const raw = Buffer.from(pdf.base64, 'base64').toString('latin1');
  assert.ok(raw.startsWith('%PDF-'));
  // The wrapped education title must be split across lines, never glued to the date.
  assert.doesNotMatch(raw, /agents\)in progress/);
  assert.match(raw, /in progress/);
});

test('attachment prefers the original uploaded PDF, falls back to generated', () => {
  const generated = generateResumePdf(sampleResume());
  const withOriginal = buildAttachmentFromResume(sampleResume({ rawPdfBase64: generated.base64, sourcePdfName: 'Original.pdf' }));
  assert.equal(withOriginal.isOriginalUploadedPdf, true);
  assert.equal(withOriginal.filename, 'Original.pdf');
  const tailored = buildAttachmentFromResume(sampleResume({ rawPdfBase64: generated.base64 }), { tailored: true });
  assert.notEqual(tailored.isOriginalUploadedPdf, true);
  const { byteLength, cleanBase64 } = base64ToPdfBlob(`data:application/pdf;base64,${generated.base64}`);
  assert.equal(cleanBase64, generated.base64);
  assert.equal(byteLength, generated.byteLength);
});
