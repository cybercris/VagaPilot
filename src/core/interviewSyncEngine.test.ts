import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  INTERVIEW_SYNC_VERSION,
  classifyInterviewEmail,
  createEmptyInterviewSuggestionsStore,
  decideInterviewSuggestion,
  extractMeetingUrl,
  extractProposedDateTime,
  loadInterviewSuggestionsStore,
  mergeInterviewSuggestions,
  saveInterviewSuggestionsStore,
} from './interviewSyncEngine.ts';
import type { TrackedJobSnapshot } from './types.ts';
import {
  buildGoogleCalendarTemplateUrl,
  gmailApiMessageToRawInput,
} from './googleWorkspaceService.ts';

test('gmailApiMessageToRawInput decodes Gmail API payloads (plain + HTML fallback)', () => {
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const plain = gmailApiMessageToRawInput({
    id: 'm1',
    threadId: 't1',
    internalDate: String(Date.parse('2026-12-07T18:00:00Z')),
    snippet: 'Convite para entrevista',
    payload: {
      headers: [
        { name: 'From', value: 'Ana <ana@nubank.com.br>' },
        { name: 'Subject', value: 'Entrevista Técnica' },
      ],
      parts: [{ mimeType: 'text/plain', body: { data: b64('Olá! Entrevista dia 10/12/2026 às 14h.') } }],
    },
  });
  assert.equal(plain?.fromEmail, 'Ana <ana@nubank.com.br>');
  assert.equal(plain?.receivedAt, '2026-12-07T18:00:00.000Z');
  assert.match(plain?.bodyText || '', /10\/12\/2026/);

  const html = gmailApiMessageToRawInput({
    id: 'm2',
    payload: {
      headers: [{ name: 'Subject', value: 'Interview' }],
      parts: [{ mimeType: 'text/html', body: { data: b64('<p>Join <a href="https://meet.google.com/abc-defg-hij">here</a></p>') } }],
    },
  });
  assert.match(html?.bodyText || '', /meet\.google\.com\/abc-defg-hij/);
  assert.equal(gmailApiMessageToRawInput({}), null);
});

test('buildGoogleCalendarTemplateUrl builds a zero-auth pre-filled Google Calendar link', () => {
  const url = buildGoogleCalendarTemplateUrl({
    title: 'Entrevista — Nubank',
    startIso: '2026-12-10T14:30:00-03:00',
    endIso: '2026-12-10T15:15:00-03:00',
    description: 'Link: https://meet.google.com/xyz',
    location: 'https://meet.google.com/xyz',
    timezone: 'America/Fortaleza',
  });
  const parsed = new URL(url);
  assert.equal(parsed.hostname, 'calendar.google.com');
  assert.equal(parsed.searchParams.get('action'), 'TEMPLATE');
  assert.equal(parsed.searchParams.get('dates'), '20261210T173000Z/20261210T181500Z');
  assert.equal(parsed.searchParams.get('ctz'), 'America/Fortaleza');
});

const TRACKED_SAMPLE: TrackedJobSnapshot[] = [
  {
    id: 'track-nubank-1',
    company: 'Nubank',
    title: 'Senior Front-End Engineer',
    url: 'https://boards.greenhouse.io/nubank/jobs/999',
    recruiterEmail: 'ana.silva@nubank.com.br',
    stage: 'Applied',
  },
  {
    id: 'track-vercel-2',
    company: 'Vercel',
    title: 'Senior Full-Stack Engineer',
    url: 'https://vercel.com/careers/123',
    stage: 'Applied',
  },
];

test('extractMeetingUrl detects Google Meet, Zoom, Teams, and Calendly cleanly', () => {
  assert.equal(
    extractMeetingUrl('Acesse nossa sala em https://meet.google.com/abc-defg-hij.'),
    'https://meet.google.com/abc-defg-hij'
  );
  assert.equal(
    extractMeetingUrl('Join Zoom: https://us02web.zoom.us/j/89123456789?pwd=abc)!'),
    'https://us02web.zoom.us/j/89123456789?pwd=abc'
  );
  assert.equal(
    extractMeetingUrl('Escolha o melhor horário: https://calendly.com/recruiter-team/tech-screen,'),
    'https://calendly.com/recruiter-team/tech-screen'
  );
  assert.equal(
    extractMeetingUrl('Teams: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0'),
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0'
  );
  assert.equal(extractMeetingUrl('Sem link de vídeo neste e-mail.'), undefined);
});

test('extractProposedDateTime parses PT-BR, EN, ISO, and relative date-time strings', () => {
  const iso = extractProposedDateTime('Entrevista confirmada para 2026-12-10 14:30 no Meet.');
  assert.equal(iso.proposedStartIso, '2026-12-10T14:30:00-03:00');
  assert.equal(iso.proposedEndIso, '2026-12-10T15:15:00-03:00');

  const br = extractProposedDateTime('Nos vemos dia 15/12/2026 às 10h30!');
  assert.equal(br.proposedStartIso, '2026-12-15T10:30:00-03:00');

  const ptWritten = extractProposedDateTime('Agendado para 18 de dezembro às 16h.');
  assert.ok(ptWritten.proposedStartIso?.endsWith('-12-18T16:00:00-03:00'));

  const en = extractProposedDateTime('Let us meet on Dec 12, 2026 at 2:30 PM.');
  assert.equal(en.proposedStartIso, '2026-12-12T14:30:00-03:00');
  assert.equal(en.proposedEndIso, '2026-12-12T15:15:00-03:00');

  const rel = extractProposedDateTime('Pode ser amanhã às 09h30?', '2026-12-07T15:00:00Z');
  assert.equal(rel.proposedStartIso, '2026-12-08T09:30:00-03:00');
});

test('classifyInterviewEmail rejects VagaPilot receipts, rejections, newsletters, and plain ACKs', () => {
  const receipt = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-receipt',
      receivedAt: '2026-12-07T20:00:00Z',
      fromEmail: 'candidate.demo@gmail.com',
      subject: '[VagaPilot Tracking] Você se aplicou: Senior Front-End @ Nubank',
      bodyText: 'Registro automático de candidatura concluída pelo VagaPilot. VP-TRACK-ID: track-1',
    },
    TRACKED_SAMPLE
  );
  assert.equal(receipt, null);

  const rejectionPt = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-rej-pt',
      receivedAt: '2026-12-07T20:00:00Z',
      fromEmail: 'talent@nubank.com.br',
      subject: 'Retorno sobre sua candidatura — Nubank',
      bodyText: 'Olá Cristiano, infelizmente não seguiremos com sua candidatura para a etapa de entrevista.',
    },
    TRACKED_SAMPLE
  );
  assert.equal(rejectionPt, null);

  const rejectionEn = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-rej-en',
      receivedAt: '2026-12-07T20:00:00Z',
      fromEmail: 'recruiting@vercel.com',
      subject: 'Update on your Vercel application',
      bodyText: 'Unfortunately we are not moving forward with interviews at this time.',
    },
    TRACKED_SAMPLE
  );
  assert.equal(rejectionEn, null);

  const newsletter = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-alert',
      receivedAt: '2026-12-07T20:00:00Z',
      fromEmail: 'jobalerts-noreply@linkedin.com',
      subject: '30 novas vagas para Front-End Sênior',
      bodyText: 'Alerta de vagas recomendadas para você esta semana.',
    },
    TRACKED_SAMPLE
  );
  assert.equal(newsletter, null);

  const plainAck = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-ack',
      receivedAt: '2026-12-07T20:00:00Z',
      fromEmail: 'no-reply@ashbyhq.com',
      subject: 'Thank you for applying to Stripe',
      bodyText: 'We received your application and our team will review it soon.',
    },
    TRACKED_SAMPLE
  );
  assert.equal(plainAck, null);
});

test('classifyInterviewEmail detects genuine tracked & untracked interview invites accurately', () => {
  const trackedInvite = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-nubank-int',
      threadId: 'thr-1',
      receivedAt: '2026-12-07T18:30:00Z',
      fromEmail: 'Ana Silva <ana.silva@nubank.com.br>',
      subject: 'Convite: Entrevista Técnica — Senior Front-End Engineer',
      bodyText:
        'Oi Cristiano! Adoramos seu perfil. Podemos fazer nossa entrevista técnica dia 10/12/2026 às 14h30? Link: https://meet.google.com/xyz-abcd-efg',
    },
    TRACKED_SAMPLE
  );

  assert.ok(trackedInvite);
  assert.equal(trackedInvite.company, 'Nubank');
  assert.equal(trackedInvite.matchedTrackedJobId, 'track-nubank-1');
  assert.equal(trackedInvite.roleTitle, 'Senior Front-End Engineer');
  assert.equal(trackedInvite.confidence, 'high');
  assert.equal(trackedInvite.meetingUrl, 'https://meet.google.com/xyz-abcd-efg');
  assert.equal(trackedInvite.proposedStartIso, '2026-12-10T14:30:00-03:00');
  assert.equal(trackedInvite.interviewTypeLabel, 'Entrevista Técnica');

  const untrackedCalendly = classifyInterviewEmail(
    {
      gmailMessageId: 'msg-stripe-cal',
      receivedAt: '2026-12-07T19:00:00Z',
      fromEmail: 'Alex Rivera <alex@stripe.com>',
      subject: 'Technical Screen Interview — Stripe',
      bodyText: 'Hi Cristiano, please pick a time for a recruiter screen: https://calendly.com/stripe-alex/30min',
    },
    TRACKED_SAMPLE
  );
  assert.ok(untrackedCalendly);
  assert.equal(untrackedCalendly.company, 'Stripe');
  assert.equal(untrackedCalendly.confidence, 'high');
  assert.equal(untrackedCalendly.meetingUrl, 'https://calendly.com/stripe-alex/30min');
});

test('mergeInterviewSuggestions & decideInterviewSuggestion suppress dismissed IDs and persist cleanly', () => {
  const empty = createEmptyInterviewSuggestionsStore();
  assert.equal(empty.version, INTERVIEW_SYNC_VERSION);

  const merged = mergeInterviewSuggestions({
    existingStore: empty,
    source: 'automation',
    trackedJobs: TRACKED_SAMPLE,
    messages: [
      {
        gmailMessageId: 'msg-1',
        receivedAt: '2026-12-07T18:00:00Z',
        fromEmail: 'ana.silva@nubank.com.br',
        subject: 'Convite: Entrevista Técnica',
        bodyText: 'Agendada para 10/12/2026 às 14:00 em https://meet.google.com/aaa-bbbb-ccc',
      },
      {
        gmailMessageId: 'msg-2',
        receivedAt: '2026-12-07T19:00:00Z',
        fromEmail: 'recruiter@vercel.com',
        subject: 'Interview with Hiring Manager',
        bodyText: 'Book a time on https://calendly.com/vercel/hm',
      },
    ],
  });

  assert.equal(merged.suggestions.length, 2);
  assert.equal(merged.lastScanSource, 'automation');

  // Dismiss msg-2, approve msg-1
  const afterDismiss = decideInterviewSuggestion(merged, {
    id: merged.suggestions.find((s) => s.gmailMessageId === 'msg-2')!.id,
    decision: 'dismissed',
  });
  const afterApprove = decideInterviewSuggestion(afterDismiss, {
    id: merged.suggestions.find((s) => s.gmailMessageId === 'msg-1')!.id,
    decision: 'approved',
    calendarEventLink: 'https://calendar.google.com/event?eid=123',
  });

  // Re-ingesting the same messages must NOT resurrect dismissed or overwrite approved
  const reMerged = mergeInterviewSuggestions({
    existingStore: afterApprove,
    source: 'manual',
    trackedJobs: TRACKED_SAMPLE,
    messages: [
      {
        gmailMessageId: 'msg-1',
        receivedAt: '2026-12-07T18:00:00Z',
        fromEmail: 'ana.silva@nubank.com.br',
        subject: 'Convite: Entrevista Técnica',
        bodyText: 'Agendada para 10/12/2026 às 14:00',
      },
      {
        gmailMessageId: 'msg-2',
        receivedAt: '2026-12-07T19:00:00Z',
        fromEmail: 'recruiter@vercel.com',
        subject: 'Interview with Hiring Manager',
        bodyText: 'Book a time on https://calendly.com/vercel/hm',
      },
    ],
  });

  const s1 = reMerged.suggestions.find((s) => s.gmailMessageId === 'msg-1');
  const s2 = reMerged.suggestions.find((s) => s.gmailMessageId === 'msg-2');
  assert.equal(s1?.status, 'approved');
  assert.equal(s1?.calendarEventLink, 'https://calendar.google.com/event?eid=123');
  assert.equal(s2?.status, 'dismissed');

  // Disk persistence roundtrip in temp dir
  const tmpFile = path.join(os.tmpdir(), `vp-int-sync-${Date.now()}.json`);
  try {
    saveInterviewSuggestionsStore(reMerged, tmpFile);
    const loaded = loadInterviewSuggestionsStore(tmpFile);
    assert.equal(loaded.suggestions.length, 2);
    assert.equal(loaded.dismissedMessageIds.includes('msg-2'), true);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
