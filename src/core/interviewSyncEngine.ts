import fs from 'node:fs';
import path from 'node:path';
import type {
  InterviewSuggestion,
  InterviewSuggestionsStore,
  RawInterviewEmailInput,
  TrackedJobSnapshot,
} from './types';
import { detectCompanyInText, detectRoleInText } from './linkedinConversation';

export const INTERVIEW_SYNC_VERSION = '4.4.0';
export const DEFAULT_INTERVIEW_TIMEZONE = 'America/Fortaleza';
const DEFAULT_INTERVIEW_STORE_FILE = path.resolve(
  process.cwd(),
  'data',
  'interview-suggestions.json'
);

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'greenhouse.io',
  'ashbyhq.com',
  'lever.co',
  'gupy.io',
  'breezy.hr',
  'workday.com',
  'myworkday.com',
  'linkedin.com',
  'calendly.com',
  'google.com',
]);

const PT_MONTHS: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  'março': 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dezembro: 12,
};

const EN_MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function normalizeLower(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseEmailAddress(raw: string): { email: string; displayName: string } {
  const str = String(raw || '').trim();
  const angle = str.match(/^(.*?)<\s*([^>\s]+@[^>\s]+)\s*>$/);
  if (angle) {
    return {
      displayName: angle[1].replace(/^["']|["']$/g, '').trim(),
      email: angle[2].trim().toLowerCase(),
    };
  }
  const plain = str.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/);
  return {
    displayName: '',
    email: plain ? plain[0].toLowerCase() : str.toLowerCase(),
  };
}

function extractDomainRoot(email: string): string {
  const parts = email.toLowerCase().split('@');
  if (parts.length !== 2) return '';
  const host = parts[1].replace(/^mail\.|^jobs\.|^careers\.|^talent\.|^recruiting\.|^hire\./i, '');
  if (GENERIC_EMAIL_DOMAINS.has(host)) return '';
  const root = host.split('.')[0] || '';
  return root.length >= 2 ? root : '';
}

function capitalizeWord(word: string): string {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Extracts video-conference or scheduling URLs from an email subject/body.
 */
export function extractMeetingUrl(text: string): string | undefined {
  const source = String(text || '');
  const patterns = [
    /https?:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?[^\s"'<>)]*)?/i,
    /https?:\/\/(?:[a-z0-9-]+\.)?zoom\.us\/(?:j|my|w)\/[a-zA-Z0-9?=&_%.-]+/i,
    /https?:\/\/teams\.microsoft\.com\/l\/meetup-join\/[^\s"'<>)]+/i,
    /https?:\/\/(?:www\.)?calendly\.com\/[^\s"'<>)]+/i,
    /https?:\/\/(?:www\.)?cal\.com\/[^\s"'<>)]+/i,
    /https?:\/\/(?:www\.)?whereby\.com\/[^\s"'<>)]+/i,
  ];
  for (const rx of patterns) {
    const match = source.match(rx);
    if (match?.[0]) {
      return match[0].replace(/[.,;!?)\]]+$/, '');
    }
  }
  return undefined;
}

function buildIsoRange(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  durationMinutes = 45,
  tzOffset = '-03:00'
): { proposedStartIso?: string; proposedEndIso?: string } {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return {};
  }
  const startStr = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00${tzOffset}`;
  const startMs = Date.parse(startStr);
  if (!Number.isFinite(startMs)) return {};

  const endDate = new Date(startMs + durationMinutes * 60 * 1000);
  // Compute end string in the same -03:00 offset for clarity
  const offsetMatch = tzOffset.match(/^([+-])(\d{2}):(\d{2})$/);
  const offsetMin = offsetMatch
    ? (offsetMatch[1] === '-' ? -1 : 1) * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]))
    : -180;
  const shifted = new Date(endDate.getTime() + offsetMin * 60 * 1000);
  const endStr = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:00${tzOffset}`;

  return {
    proposedStartIso: startStr,
    proposedEndIso: endStr,
  };
}

function parseTimePart(hourRaw: string, minRaw: string | undefined, meridiem?: string): { hour: number; minute: number } {
  let hour = Number(hourRaw);
  const minute = minRaw ? Number(minRaw) : 0;
  if (meridiem) {
    const mer = meridiem.toLowerCase();
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
  }
  return { hour, minute };
}

/**
 * Deterministically extracts a proposed interview date & time from PT-BR or EN email text.
 * Defaults to a 45-minute slot in America/Fortaleza (-03:00).
 */
export function extractProposedDateTime(
  text: string,
  referenceIso?: string,
  tzOffset = '-03:00'
): { proposedStartIso?: string; proposedEndIso?: string } {
  const source = String(text || '');
  const refDate =
    referenceIso && Number.isFinite(Date.parse(referenceIso))
      ? new Date(Date.parse(referenceIso))
      : new Date();
  const refYear = refDate.getUTCFullYear();

  // 1. ISO date + time: 2026-12-10 14:30 or 2026-12-10T14:30
  const isoMatch = source.match(/\b(20\d{2})-(\d{2})-(\d{2})[T\s,]+(\d{1,2}):(\d{2})\b/);
  if (isoMatch) {
    return buildIsoRange(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
      Number(isoMatch[4]),
      Number(isoMatch[5]),
      45,
      tzOffset
    );
  }

  // 2. Brazilian DD/MM(/YYYY) + time ("10/12/2026 às 14:30", "10/12 as 15h", "10/12 - 14h30")
  const brSlashMatch = source.match(
    /\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\s*(?:[àa]s|at|-|,)?\s*(\d{1,2})(?:[:h](\d{2})|h)\b/i
  );
  if (brSlashMatch) {
    const day = Number(brSlashMatch[1]);
    const month = Number(brSlashMatch[2]);
    const year = brSlashMatch[3] ? Number(brSlashMatch[3]) : refYear;
    const hour = Number(brSlashMatch[4]);
    const minute = brSlashMatch[5] ? Number(brSlashMatch[5]) : 0;
    return buildIsoRange(year, month, day, hour, minute, 45, tzOffset);
  }

  // 3. PT-BR written month ("10 de dezembro às 14h30" / "dia 10 de dez, 15:00")
  const ptMonthMatch = source.match(
    /\b(\d{1,2})\s+de\s+([a-zA-ZçÇ]+)(?:\s+de\s+(20\d{2}))?\s*(?:[àa]s|,|-)?\s*(\d{1,2})(?:[:h](\d{2})|h)\b/i
  );
  if (ptMonthMatch) {
    const day = Number(ptMonthMatch[1]);
    const monthKey = normalizeLower(ptMonthMatch[2]);
    const month = PT_MONTHS[monthKey];
    if (month) {
      const year = ptMonthMatch[3] ? Number(ptMonthMatch[3]) : refYear;
      const hour = Number(ptMonthMatch[4]);
      const minute = ptMonthMatch[5] ? Number(ptMonthMatch[5]) : 0;
      return buildIsoRange(year, month, day, hour, minute, 45, tzOffset);
    }
  }

  // 4. English written month ("Dec 10, 2026 at 2:30 PM" / "December 10 at 14:00")
  const enMonthMatch = source.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\s*(?:at|@|,|-)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i
  );
  if (enMonthMatch) {
    const month = EN_MONTHS[enMonthMatch[1].toLowerCase()];
    if (month) {
      const day = Number(enMonthMatch[2]);
      const year = enMonthMatch[3] ? Number(enMonthMatch[3]) : refYear;
      const { hour, minute } = parseTimePart(enMonthMatch[4], enMonthMatch[5], enMonthMatch[6]);
      return buildIsoRange(year, month, day, hour, minute, 45, tzOffset);
    }
  }

  // 5. Relative "amanhã às 14h" / "amanha as 15:30h" / "hoje às 16h" / "tomorrow at 3:00 pm".
  // Anchored on the reference date in the target offset (a message sent 22:00 -03:00 is still "today").
  const offsetParts = tzOffset.match(/^([+-])(\d{2}):(\d{2})$/);
  const offsetMin = offsetParts
    ? (offsetParts[1] === '-' ? -1 : 1) * (Number(offsetParts[2]) * 60 + Number(offsetParts[3]))
    : -180;
  const localDay = (addDays: number) => {
    const d = new Date(refDate.getTime() + offsetMin * 60_000 + addDays * 86_400_000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() };
  };
  const TIME = String.raw`(\d{1,2})(?:[:h](\d{2})\s*h?|\s*h(?:rs?|oras?)?)?\s*(am|pm)?`;
  const hasExplicitTime = (m: RegExpMatchArray, hourIdx: number) =>
    Boolean(m[hourIdx + 1] || m[hourIdx + 2] || new RegExp(String.raw`\d\s*h`, 'i').test(m[0]));

  const relativeMatch = source.match(
    new RegExp(String.raw`\b(amanh[ãa]|tomorrow|hoje|today)(?![a-z])\s*(?:[àa]s|at|,|-|por volta d[ae]s?)?\s*` + TIME + String.raw`(?![\d/])`, 'i')
  );
  if (relativeMatch && hasExplicitTime(relativeMatch, 2)) {
    const isTomorrow = /amanh|tomorrow/i.test(relativeMatch[1]);
    const day = localDay(isTomorrow ? 1 : 0);
    const { hour, minute } = parseTimePart(relativeMatch[2], relativeMatch[3], relativeMatch[4]);
    return buildIsoRange(day.y, day.m, day.d, hour, minute, 45, tzOffset);
  }

  // 6. Weekday "quinta às 14h" / "na sexta-feira, 10h30" / "on Thursday at 3pm" -> next such day.
  const WEEKDAY_INDEX: Record<string, number> = {
    domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6,
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  };
  const weekdayMatch = source.match(
    new RegExp(
      String.raw`\b(domingo|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:-feira)?\b\s*(?:[àa]s|at|,|-)?\s*` +
        TIME +
        String.raw`(?![\d/])`,
      'i'
    )
  );
  if (weekdayMatch && hasExplicitTime(weekdayMatch, 2)) {
    const target = WEEKDAY_INDEX[normalizeLower(weekdayMatch[1])];
    if (target !== undefined) {
      const ahead = (target - localDay(0).dow + 7) % 7 || 7;
      const day = localDay(ahead);
      const { hour, minute } = parseTimePart(weekdayMatch[2], weekdayMatch[3], weekdayMatch[4]);
      return buildIsoRange(day.y, day.m, day.d, hour, minute, 45, tzOffset);
    }
  }

  return {};
}

function detectInterviewTypeLabel(normText: string): string {
  if (/system design|arquitetura|architecture/i.test(normText)) return 'Entrevista Técnica (System Design)';
  if (/live coding|coding interview|pair programming|teste tecnico|desafio tecnico|entrevista tecnica|technical interview|technical screen|conversa tecnica|etapa tecnica/i.test(normText)) {
    return 'Entrevista Técnica';
  }
  if (/hiring manager|gestor|tech lead|engineering manager/i.test(normText)) {
    return 'Entrevista com Liderança / Gestor';
  }
  if (/cultural|culture fit|fit cultural|valores/i.test(normText)) {
    return 'Entrevista Cultural';
  }
  if (/bate-papo|recruiter screen|triagem|screening|rh|people|talent/i.test(normText)) {
    return 'Bate-papo com Recrutamento';
  }
  return 'Entrevista Agendada / Convite';
}

function matchTrackedJob(
  fromEmail: string,
  fromName: string,
  subject: string,
  body: string,
  trackedJobs: TrackedJobSnapshot[]
): TrackedJobSnapshot | undefined {
  if (!trackedJobs.length) return undefined;
  const normEmail = fromEmail.toLowerCase();
  const domainRoot = extractDomainRoot(normEmail);
  const haystack = normalizeLower(`${fromName} ${subject} ${body.slice(0, 1500)}`);

  // 1. Exact recruiter email match
  for (const job of trackedJobs) {
    if (job.recruiterEmail && job.recruiterEmail.toLowerCase() === normEmail) {
      return job;
    }
  }

  // 2. Company name match in sender domain, fromName, subject, or body
  for (const job of trackedJobs) {
    const normCompany = normalizeLower(job.company);
    if (!normCompany || normCompany.length < 3) continue;
    const compactCompany = normCompany.replace(/[^a-z0-9]/g, '');
    if (domainRoot && compactCompany.length >= 3 && (domainRoot.includes(compactCompany) || compactCompany.includes(domainRoot))) {
      return job;
    }
    const escaped = normCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(haystack)) {
      return job;
    }
  }

  return undefined;
}

function inferCompanyName(
  fromEmail: string,
  fromName: string,
  subject: string,
  matchedJob?: TrackedJobSnapshot
): string {
  if (matchedJob?.company) return matchedJob.company;

  // Check subject patterns like "Interview - Acme Corp", "Entrevista @ Nubank", "Convite: Entrevista | Stripe"
  const subjectMatch = subject.match(/(?:@|\||—|-)\s*([A-ZÀ-Ý][\wÀ-ÿ.&-]{1,30}(?:\s+[A-ZÀ-Ý][\wÀ-ÿ.&-]{1,20})?)/);
  if (subjectMatch?.[1] && !/^(entrevista|interview|convite|invitation|vaga|reuni[aã]o)$/i.test(subjectMatch[1].trim())) {
    return subjectMatch[1].trim();
  }

  const domainRoot = extractDomainRoot(fromEmail);
  if (domainRoot) {
    return capitalizeWord(domainRoot);
  }

  if (fromName) {
    const cleanName = fromName.replace(/\b(recruiting|talent|careers|hr|rh|team|via\s+\w+)\b/gi, '').trim();
    if (cleanName.length >= 2) return cleanName.slice(0, 60);
  }

  return 'Empresa (via Gmail)';
}

/**
 * Classifies a Gmail message into an InterviewSuggestion or returns null if it is
 * a rejection, job alert digest, VagaPilot tracking receipt, or unrelated email.
 */
export function classifyInterviewEmail(
  input: RawInterviewEmailInput,
  trackedJobs: TrackedJobSnapshot[] = []
): InterviewSuggestion | null {
  const { email: fromEmail, displayName } = parseEmailAddress(input.fromEmail);
  const fromName = (input.fromName || displayName || '').trim();
  const subject = String(input.subject || '').trim();
  const body = String(input.bodyText || input.snippet || '').trim();
  const combinedRaw = `${subject}\n${body}`;
  const normSubject = normalizeLower(subject);
  const normCombined = normalizeLower(combinedRaw);

  if (!input.gmailMessageId || (!subject && !body)) return null;

  // 1. Hard reject VagaPilot's own tracking receipts
  if (
    normSubject.includes('[vagapilot tracking]') ||
    normCombined.includes('vp-track-id:') ||
    normCombined.includes('registro automatico de candidatura concluida pelo vagapilot')
  ) {
    return null;
  }

  // 2. Hard reject automated rejections / closed processes
  const rejectionPatterns = [
    /\binfelizmente\b/,
    /\bnao seguiremos\b/,
    /\boptamos por seguir com outros\b/,
    /\bnao avancaremos\b/,
    /\bencerramos o processo\b/,
    /\bvaga encerrada\b/,
    /\bunfortunately\b/,
    /\bnot moving forward\b/,
    /\bdecided not to proceed\b/,
    /\bwon't be moving forward\b/,
    /\bpursuing other candidates\b/,
    /\bother candidates whose experience\b/,
    /\bregret to inform\b/,
  ];
  if (rejectionPatterns.some((rx) => rx.test(normCombined))) {
    return null;
  }

  // LinkedIn e-mails each new direct message ("Fulana sent you a message" / "enviou uma mensagem")
  // from messages-noreply@linkedin.com. Those are conversations, not digests: route them to the DM rules.
  const linkedInMessageNotice =
    /(?:messages-noreply|inmail-hit-reply|hit-reply)@linkedin\.com/i.test(fromEmail) &&
    /(sent you a (?:new )?message|enviou uma (?:nova )?mensagem|enviou (?:uma )?mensagens|new message from|nova mensagem de|mensagem de|replied to your message|respondeu (?:a )?sua mensagem)/.test(
      normalizeLower(`${subject} ${body.slice(0, 400)}`)
    );
  if (linkedInMessageNotice && !input.channel) {
    const senderFromSubject = subject.match(
      /^(.+?)\s+(?:sent you a (?:new )?message|enviou uma (?:nova )?mensagem|enviou mensagens|replied)/i
    )?.[1] || subject.match(/(?:new message from|nova mensagem de|mensagem de)\s+(.+)$/i)?.[1];
    const recruiterName = (senderFromSubject || fromName.replace(/\s+(?:via|através do) LinkedIn$/i, '')).trim();
    return classifyInterviewEmail(
      {
        ...input,
        channel: 'linkedin_dm',
        fromName: recruiterName || fromName,
        recruiterName: recruiterName || undefined,
        companyHint: input.companyHint || detectCompanyInText(body),
        roleHint: input.roleHint || detectRoleInText(body),
        viaHunter: input.viaHunter ?? /\b(hunter|headhunter|consultoria|recrutamento\s*&?\s*sele)/i.test(body),
      },
      trackedJobs
    );
  }

  // 3. Hard reject bulk job alerts / newsletters / social digests
  const newsletterSender =
    input.channel !== 'linkedin_dm' &&
    /jobalerts-noreply|jobs-listings@linkedin|messages-noreply@linkedin|no-?reply@glassdoor|alert@indeed|newsletter@|digest@|marketing@/i.test(
      fromEmail
    );
  const newsletterContent =
    /\b(job alert|alerta de vagas|vagas recomendadas para voce|new jobs matching|daily digest|vagas que combinam com voce)\b/.test(
      normCombined
    );
  if (newsletterSender || newsletterContent) {
    return null;
  }

  const meetingUrl = extractMeetingUrl(combinedRaw);
  const { proposedStartIso, proposedEndIso } = extractProposedDateTime(
    combinedRaw,
    input.receivedAt
  );
  const matchedJob = matchTrackedJob(fromEmail, fromName, subject, body, trackedJobs);

  const matchedSignals: string[] = [];

  const strongInterviewRx =
    /\b(entrevista|interview|technical screen|tech screen|coding interview|recruiter screen|hiring manager|bate-papo|conversa tecnica|etapa tecnica|pair programming|system design|entrevista tecnica|entrevista cultural)\b/;
  const schedulingRx =
    /\b(agendar|agendamento|disponibilidade|melhor horario|horarios disponiveis|convite:|invitation:|schedule a call|schedule an interview|book a time|pick a time|select a time|calendar invite|reuniao|conversa com o time|next steps.*call|proximos passos.*conversa)\b/;

  const hasInterviewTerm = strongInterviewRx.test(normCombined);
  const hasSchedulingTerm = schedulingRx.test(normCombined);

  if (hasInterviewTerm) matchedSignals.push('termo de entrevista');
  if (hasSchedulingTerm) matchedSignals.push('sinal de agendamento');
  if (meetingUrl) matchedSignals.push('link de reunião/agenda');
  if (proposedStartIso) matchedSignals.push('data e horário detectados');
  if (matchedJob) matchedSignals.push(`empresa rastreada (${matchedJob.company})`);

  // Reject plain application-received confirmations without scheduling/meeting/interview invitation
  const isPlainAck =
    /\b(recebemos sua candidatura|candidatura recebida|thank you for applying|thanks for applying|application received|we received your application)\b/.test(
      normCombined
    );
  if (isPlainAck && !meetingUrl && !hasSchedulingTerm && !proposedStartIso) {
    return null;
  }

  // Qualification rule: prevent false positives
  // LinkedIn DMs are conversational ("tem disponibilidade para conversarmos amanhã às 15h?"):
  // an invite verb plus a concrete slot or a meeting link is enough.
  const isDm = input.channel === 'linkedin_dm';
  const dmInvite =
    isDm &&
    /\b(conversar(?:mos)?|bater um papo|papo|call|chamada|ligacao|invite|convite|link enviado|agendar|disponibilidade|available|availability|chat)\b/.test(
      normCombined
    );
  if (dmInvite) matchedSignals.push('convite em conversa do LinkedIn');

  const qualified =
    (hasInterviewTerm && (hasSchedulingTerm || Boolean(meetingUrl) || Boolean(proposedStartIso) || Boolean(matchedJob))) ||
    (Boolean(matchedJob) && (Boolean(meetingUrl) || (hasSchedulingTerm && Boolean(proposedStartIso)))) ||
    (dmInvite && (Boolean(proposedStartIso) || Boolean(meetingUrl)));

  if (!qualified) return null;

  const confidence: 'high' | 'medium' =
    (dmInvite && Boolean(proposedStartIso)) ||
    (matchedJob && hasInterviewTerm) ||
    (Boolean(meetingUrl) && hasInterviewTerm) ||
    (hasInterviewTerm && hasSchedulingTerm && Boolean(proposedStartIso))
      ? 'high'
      : 'medium';

  const company =
    matchedJob?.company ||
    input.companyHint?.trim() ||
    (isDm ? (input.recruiterAgency?.trim() || fromName || 'Empresa (via LinkedIn)') : inferCompanyName(fromEmail, fromName, subject, matchedJob));
  const snippet = (input.snippet || body).replace(/\s+/g, ' ').trim().slice(0, 260);

  return {
    id: `int-${input.gmailMessageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}`,
    gmailMessageId: input.gmailMessageId,
    threadId: input.threadId,
    receivedAt: input.receivedAt || new Date().toISOString(),
    fromEmail,
    fromName: fromName || undefined,
    subject: subject || `Entrevista — ${company}`,
    snippet,
    company,
    roleTitle: matchedJob?.title || input.roleHint?.trim() || undefined,
    matchedTrackedJobId: matchedJob?.id,
    proposedStartIso,
    proposedEndIso,
    timezone: DEFAULT_INTERVIEW_TIMEZONE,
    meetingUrl,
    interviewTypeLabel: detectInterviewTypeLabel(normCombined),
    confidence,
    matchedSignals,
    calendarConflictWarning: input.calendarConflictWarning?.trim() || undefined,
    channel: input.channel,
    recruiterName: input.recruiterName?.trim() || undefined,
    recruiterAgency: input.recruiterAgency?.trim() || undefined,
    viaHunter: input.viaHunter || undefined,
    sourceUrl: input.sourceUrl || undefined,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
}

export function createEmptyInterviewSuggestionsStore(): InterviewSuggestionsStore {
  return {
    version: INTERVIEW_SYNC_VERSION,
    lastScanAt: null,
    lastScanSource: null,
    scannedMessagesCount: 0,
    suggestions: [],
    dismissedMessageIds: [],
    trackedCompaniesSnapshot: [],
  };
}

export function mergeInterviewSuggestions(params: {
  existingStore: InterviewSuggestionsStore;
  messages: RawInterviewEmailInput[];
  source: 'automation' | 'manual';
  trackedJobs?: TrackedJobSnapshot[];
  scannedCount?: number;
}): InterviewSuggestionsStore {
  const existing = params.existingStore || createEmptyInterviewSuggestionsStore();
  const trackedSnapshot =
    params.trackedJobs && params.trackedJobs.length > 0
      ? params.trackedJobs
      : existing.trackedCompaniesSnapshot || [];

  const dismissedSet = new Set(existing.dismissedMessageIds || []);
  const byMessageId = new Map<string, InterviewSuggestion>();

  for (const item of existing.suggestions || []) {
    byMessageId.set(item.gmailMessageId, item);
  }

  for (const msg of params.messages || []) {
    if (!msg?.gmailMessageId) continue;
    if (dismissedSet.has(msg.gmailMessageId)) continue;

    const existingItem = byMessageId.get(msg.gmailMessageId);
    if (existingItem && existingItem.status !== 'pending') {
      // Preserve user's approved/dismissed decision permanently
      continue;
    }

    const classified = classifyInterviewEmail(msg, trackedSnapshot);
    if (!classified) continue;

    if (existingItem) {
      byMessageId.set(msg.gmailMessageId, {
        ...existingItem,
        ...classified,
        id: existingItem.id,
        createdAt: existingItem.createdAt,
        calendarConflictWarning:
          classified.calendarConflictWarning || existingItem.calendarConflictWarning,
      });
    } else {
      byMessageId.set(msg.gmailMessageId, classified);
    }
  }

  const merged = Array.from(byMessageId.values())
    .sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return Date.parse(b.receivedAt || '') - Date.parse(a.receivedAt || '');
    })
    .slice(0, 80);

  return {
    version: INTERVIEW_SYNC_VERSION,
    lastScanAt: new Date().toISOString(),
    lastScanSource: params.source,
    scannedMessagesCount:
      typeof params.scannedCount === 'number'
        ? params.scannedCount
        : (params.messages || []).length,
    suggestions: merged,
    dismissedMessageIds: Array.from(dismissedSet).slice(-500),
    trackedCompaniesSnapshot: trackedSnapshot.slice(0, 200),
  };
}

export function decideInterviewSuggestion(
  store: InterviewSuggestionsStore,
  params: {
    id: string;
    decision: 'approved' | 'dismissed';
    calendarEventLink?: string;
    proposedStartIso?: string;
    proposedEndIso?: string;
  }
): InterviewSuggestionsStore {
  const nowIso = new Date().toISOString();
  const dismissedSet = new Set(store.dismissedMessageIds || []);

  const updatedSuggestions = (store.suggestions || []).map((item) => {
    if (item.id !== params.id) return item;
    if (params.decision === 'dismissed') {
      dismissedSet.add(item.gmailMessageId);
    }
    return {
      ...item,
      status: params.decision,
      decidedAt: nowIso,
      calendarEventLink: params.calendarEventLink || item.calendarEventLink,
      proposedStartIso: params.proposedStartIso || item.proposedStartIso,
      proposedEndIso: params.proposedEndIso || item.proposedEndIso,
    };
  });

  return {
    ...store,
    version: INTERVIEW_SYNC_VERSION,
    suggestions: updatedSuggestions,
    dismissedMessageIds: Array.from(dismissedSet).slice(-500),
  };
}

export function loadInterviewSuggestionsStore(
  filePath = DEFAULT_INTERVIEW_STORE_FILE
): InterviewSuggestionsStore {
  try {
    if (!fs.existsSync(filePath)) {
      return createEmptyInterviewSuggestionsStore();
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<InterviewSuggestionsStore>;
    return {
      version: INTERVIEW_SYNC_VERSION,
      lastScanAt: typeof parsed.lastScanAt === 'string' ? parsed.lastScanAt : null,
      lastScanSource:
        parsed.lastScanSource === 'automation' || parsed.lastScanSource === 'manual'
          ? parsed.lastScanSource
          : null,
      scannedMessagesCount:
        typeof parsed.scannedMessagesCount === 'number' ? parsed.scannedMessagesCount : 0,
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      dismissedMessageIds: Array.isArray(parsed.dismissedMessageIds)
        ? parsed.dismissedMessageIds
        : [],
      trackedCompaniesSnapshot: Array.isArray(parsed.trackedCompaniesSnapshot)
        ? parsed.trackedCompaniesSnapshot
        : [],
    };
  } catch {
    return createEmptyInterviewSuggestionsStore();
  }
}

export function saveInterviewSuggestionsStore(
  store: InterviewSuggestionsStore,
  filePath = DEFAULT_INTERVIEW_STORE_FILE
): InterviewSuggestionsStore {
  const normalized: InterviewSuggestionsStore = {
    ...store,
    version: INTERVIEW_SYNC_VERSION,
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}
