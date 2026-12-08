/**
 * Deterministic (0-token) parser for a LinkedIn messaging thread.
 *
 * Input is the plain text of ONE conversation, either pasted by the user or read from the
 * user's own open linkedin.com/messaging tab after an explicit click in the Side Panel.
 * Output is a RawInterviewEmailInput that the existing interview classifier understands,
 * with relative dates ("amanhã às 15h") anchored on the date of the message that proposed them.
 *
 * Browser-safe and server-safe: no node:fs, no network, no LLM.
 */
import type { RawInterviewEmailInput } from './types';

export interface ConversationMessage {
  author: string;
  /** Day header as shown by LinkedIn ("Today", "Monday", "Dec 5", "Hoje"...). */
  dayLabel?: string;
  /** Wall-clock time as shown ("7:13 PM", "19:13"). */
  time?: string;
  /** Resolved send time in -03:00 wall time, when the day label and time could be resolved. */
  sentAtIso?: string;
  text: string;
}

export interface ParsedConversation {
  counterpartName?: string;
  counterpartHeadline?: string;
  selfName?: string;
  messages: ConversationMessage[];
}

export interface ConversationInterviewDraft {
  input: RawInterviewEmailInput;
  parsed: ParsedConversation;
  company?: string;
  roleTitle?: string;
  recruiterName?: string;
  recruiterAgency?: string;
  viaHunter: boolean;
  /** The message that carries the scheduling proposal (or the latest counterpart message). */
  proposalMessage?: ConversationMessage;
}

const TZ_OFFSET = '-03:00';
const TZ_OFFSET_MIN = -180;

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  domingo: 0,
  segunda: 1,
  'segunda-feira': 1,
  terca: 2,
  'terca-feira': 2,
  quarta: 3,
  'quarta-feira': 3,
  quinta: 4,
  'quinta-feira': 4,
  sexta: 5,
  'sexta-feira': 5,
  sabado: 6,
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janeiro: 1,
  feb: 2, february: 2, fev: 2, fevereiro: 2,
  mar: 3, march: 3, marco: 3,
  apr: 4, april: 4, abr: 4, abril: 4,
  may: 5, mai: 5, maio: 5,
  jun: 6, june: 6, junho: 6,
  jul: 7, july: 7, julho: 7,
  aug: 8, august: 8, ago: 8, agosto: 8,
  sep: 9, sept: 9, september: 9, set: 9, setembro: 9,
  oct: 10, october: 10, out: 10, outubro: 10,
  nov: 11, november: 11, novembro: 11,
  dec: 12, december: 12, dez: 12, dezembro: 12,
};

function fold(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** FNV-1a 32-bit, hex. Stable id for dedup across repeated detections of the same thread. */
export function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Local (-03:00) calendar date of an instant, as {y, m, d, dow}. */
function localDate(ms: number): { y: number; m: number; d: number; dow: number } {
  const shifted = new Date(ms + TZ_OFFSET_MIN * 60_000);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth() + 1,
    d: shifted.getUTCDate(),
    dow: shifted.getUTCDay(),
  };
}

function addDaysLocal(ms: number, days: number) {
  return localDate(ms + days * 86_400_000);
}

const EN_HEADER_RX = /^(.+?) sent the following messages? at (\d{1,2}:\d{2}\s*(?:[AP]M)?)\s*$/i;
const PT_HEADER_RX = /^(.+?) enviou (?:a|as) seguintes? mensage(?:m|ns) (?:[àa]s )?(\d{1,2}:\d{2}\s*(?:[AP]M)?)\s*$/i;

const DAY_LABEL_RX =
  /^(today|yesterday|hoje|ontem|sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|segunda(?:-feira)?|ter[cç]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[aá]bado|[a-z]{3,9}\.? \d{1,2}(?:, \d{4})?|\d{1,2} de [a-zç]{3,9}\.?(?: de \d{4})?)$/i;

function isNoiseLine(line: string, knownAuthors: Set<string>): boolean {
  const l = line.trim();
  if (!l) return true;
  if (/^(view|ver)\b.*\b(profile|perfil)/i.test(l)) return true;
  if (/^(remove reaction|remover rea[cç][aã]o|download|baixar|seen by|visto por|reply|responder)$/i.test(l)) return true;
  if (/^\d+(?:[.,]\d+)?\s*(?:kb|mb|gb)$/i.test(l)) return true;
  if (/^[^\s]+\.(?:pdf|docx?|png|jpe?g|gif)$/i.test(l)) return true;
  if (/^\d{1,3}$/.test(l)) return true;
  if (/^[\p{Extended_Pictographic}‍️\s]+$/u.test(l)) return true;
  // "Name (He/Him)  7:13 PM" — author + time stamp line repeated by LinkedIn above each bubble
  const stamp = l.match(/^(.+?)\s{2,}(\d{1,2}:\d{2}\s*(?:[AP]M)?)$/i);
  if (stamp) {
    const who = stamp[1].replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (knownAuthors.has(who) || who.split(/\s+/).length <= 5) return true;
  }
  return false;
}

function parseClock(raw: string | undefined): { hour: number; minute: number } | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})\s*([AP]M)?$/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const mer = m[3]?.toUpperCase();
  if (mer === 'PM' && hour < 12) hour += 12;
  if (mer === 'AM' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** Resolves LinkedIn's day header + clock into an ISO instant in -03:00 wall time. */
export function resolveDayLabel(dayLabel: string | undefined, time: string | undefined, nowIso: string): string | undefined {
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) return undefined;
  const clock = parseClock(time);
  if (!clock) return undefined;
  const today = localDate(nowMs);
  const label = fold(dayLabel || 'today').replace(/\.$/, '');

  let date: { y: number; m: number; d: number } | null = null;
  if (label === 'today' || label === 'hoje') {
    date = today;
  } else if (label === 'yesterday' || label === 'ontem') {
    date = addDaysLocal(nowMs, -1);
  } else if (label in WEEKDAYS) {
    const back = (today.dow - WEEKDAYS[label] + 7) % 7 || 7;
    date = addDaysLocal(nowMs, -back);
  } else {
    const en = label.match(/^([a-z]{3,9})\.? (\d{1,2})(?:, (\d{4}))?$/);
    const pt = label.match(/^(\d{1,2}) de ([a-z]{3,9})\.?(?: de (\d{4}))?$/);
    const monthKey = en ? en[1] : pt ? pt[2] : '';
    const day = en ? Number(en[2]) : pt ? Number(pt[1]) : 0;
    const yearRaw = en ? en[3] : pt ? pt[3] : undefined;
    const month = MONTHS[monthKey];
    if (month && day >= 1 && day <= 31) {
      let year = yearRaw ? Number(yearRaw) : today.y;
      // Without a year, a date "in the future" belongs to last year (LinkedIn omits the current year).
      if (!yearRaw && (month > today.m || (month === today.m && day > today.d))) year -= 1;
      date = { y: year, m: month, d: day };
    }
  }
  if (!date) return undefined;
  return `${date.y}-${pad2(date.m)}-${pad2(date.d)}T${pad2(clock.hour)}:${pad2(clock.minute)}:00${TZ_OFFSET}`;
}

/** Splits a LinkedIn thread (copied text or DOM innerText) into messages. */
export function parseLinkedInConversation(text: string, nowIso: string = new Date().toISOString()): ParsedConversation {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''));

  const headerOf = (line: string) => line.trim().match(EN_HEADER_RX) || line.trim().match(PT_HEADER_RX);
  const authors = new Set<string>();
  for (const l of lines) {
    const h = headerOf(l);
    if (h) authors.add(h[1].trim());
  }

  const messages: ConversationMessage[] = [];
  const preamble: string[] = [];
  let dayLabel: string | undefined;
  let current: ConversationMessage | null = null;
  let body: string[] = [];

  const flush = () => {
    if (current) {
      current.text = body
        .join('\n')
        .replace(/\(Edited\)|\(Editado\)/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (current.text) messages.push(current);
    }
    current = null;
    body = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    const header = headerOf(line);
    if (header) {
      flush();
      const author = header[1].trim();
      current = {
        author,
        dayLabel,
        time: header[2].trim(),
        sentAtIso: resolveDayLabel(dayLabel, header[2], nowIso),
        text: '',
      };
      continue;
    }
    if (DAY_LABEL_RX.test(line) && line.length <= 24) {
      flush();
      dayLabel = line;
      continue;
    }
    if (!current) {
      if (line) preamble.push(line);
      continue;
    }
    if (isNoiseLine(line, authors)) {
      if (!line && body.length > 0) body.push('');
      continue;
    }
    body.push(line);
  }
  flush();

  // No LinkedIn headers at all (user pasted only the message bodies): one message, sent now.
  if (messages.length === 0) {
    const plain = preamble.join('\n').trim();
    return {
      messages: plain ? [{ author: '', text: plain, sentAtIso: nowIso }] : [],
    };
  }

  const cleanPreamble = preamble.filter(
    (l) => !/degree connection|conex[aã]o de \d|^·\s*\d|^(1st|2nd|3rd|1º|2º|3º)$/i.test(l)
  );
  const counterpartName = cleanPreamble[0]?.trim() || undefined;
  const counterpartHeadline = cleanPreamble.find(
    (l, i) => i > 0 && l.length > 12 && !DAY_LABEL_RX.test(l)
  );
  const authorList = Array.from(authors);
  const counterpart =
    (counterpartName && authorList.find((a) => fold(a) === fold(counterpartName))) || authorList[0];
  const selfName = authorList.find((a) => a !== counterpart);

  return {
    counterpartName: counterpart || counterpartName,
    counterpartHeadline,
    selfName,
    messages,
  };
}

const SCHEDULE_SIGNAL_RX =
  /\b(amanh[aã]|hoje|tomorrow|today|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|monday|tuesday|wednesday|thursday|friday|\d{1,2}\/\d{1,2}|\d{1,2}\s*(?:h|:\d{2})|\d{1,2}\s*(?:am|pm))\b/i;
const INVITE_SIGNAL_RX =
  /\b(conversar(?:mos)?|bater um papo|papo|call|chamada|liga[cç][aã]o|entrevista|interview|invite|convite|link enviado|agendar|disponibilidade|available|availability|meet|zoom|teams)\b/i;
const EXPLICIT_TIME_RX = /\b\d{1,2}(?::\d{2}\s*h?|\s*h(?:rs?|oras?)?\b|\s*(?:am|pm)\b)/i;
const MEETING_LINK_RX = /https?:\/\/(?:meet\.google\.com|(?:[\w-]+\.)?zoom\.us|teams\.microsoft\.com|calendly\.com|cal\.com)\//i;
const HUNTER_RX =
  /\b(hunter|headhunter|head hunter|consultoria|consultora|recrutadora? (?:externa|externo)|recruitment agency|staffing|talent partner|tech recruiter|recrutamento\s*&?\s*sele[cç][aã]o|r&s)\b/i;

function cleanEntity(value: string | undefined, max = 80): string | undefined {
  if (!value) return undefined;
  const v = value.replace(/\s+/g, ' ').replace(/[\s,.;:!-]+$/, '').trim();
  return v.length >= 2 ? v.slice(0, max) : undefined;
}

/** "hunter para a Plank AI, empresa…" / "trabalho com a Acme" / "on behalf of Acme" */
export function detectCompanyInText(text: string): string | undefined {
  const cap = "([A-ZÀ-Ý0-9][\\wÀ-ÿ&.'-]*(?:\\s+(?:[A-ZÀ-Ý0-9][\\wÀ-ÿ&.'-]*|AI|IA|de|da|do)){0,3})";
  const patterns = [
    new RegExp(`\\b(?:hunter|recrutador[a]?|recrutando|recruiting|recruiter)\\s+(?:para|pela|pelo|for|at)\\s+(?:a|o|the)?\\s*${cap}`),
    new RegExp(`\\b(?:on behalf of|em nome da|em nome do)\\s+${cap}`),
    new RegExp(`\\b(?:empresa|company|cliente|client)\\s+(?:chamada\\s+)?${cap}`),
    new RegExp(`\\b(?:vaga|oportunidade|position|role|opening)\\s+(?:na|no|at|with)\\s+(?:a|o|the)?\\s*${cap}`),
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    // Stop at a sentence boundary: "Nimbus AI. Vc tem…" -> "Nimbus AI"
    const name = cleanEntity(m?.[1]?.split(/[.!?]\s/)[0], 60);
    if (name && !/^(Staff|Senior|Sênior|Pleno|Junior|Tech|Full|Front|Back|Software|Engineer)\b/.test(name)) {
      return name.replace(/\s+(de|da|do)$/i, '');
    }
  }
  return undefined;
}

/** "oportunidade para Staff Full-stack Engineer" / "vaga de Desenvolvedor Sênior" / "role as Senior Engineer" */
export function detectRoleInText(text: string): string | undefined {
  const roleWords =
    '(?:engineer|engenheir[oa]|developer|desenvolvedor[a]?|dev|architect|arquitet[oa]|lead|manager|scientist|analyst|analista|designer|specialist|especialista)';
  const rx = new RegExp(
    `\\b(?:oportunidade (?:para|de)|vaga (?:para|de)|posi[cç][aã]o (?:para|de)|position (?:as|for)|role (?:as|of)|opening for)\\s+(?:a\\s+|an\\s+|um[a]?\\s+)?([A-ZÀ-Ýa-zà-ÿ][\\wÀ-ÿ/+.&-]*(?:\\s+[\\wÀ-ÿ/+.&-]+){0,5}?\\s+${roleWords}\\b)`,
    'i'
  );
  const m = text.match(rx);
  return cleanEntity(m?.[1], 80);
}

function detectAgency(headline: string | undefined): string | undefined {
  if (!headline) return undefined;
  const first = headline.split('|')[0];
  const m = first.match(/\b(?:fundador[a]?|founder|ceo|s[oó]ci[oa]|partner|recruiter|recrutador[a]?|consultor[a]?|talent[^@]*?)\s+(?:da|do|de|na|no|at|@)\s+(.+)$/i);
  return cleanEntity(m?.[1], 80);
}

/**
 * Builds the classifier input for a parsed thread. The proposal message (last counterpart
 * message with a date/time or invite signal) goes first so date extraction anchors on it.
 */
export function buildConversationInterviewDraft(
  text: string,
  options: { nowIso?: string; sourceUrl?: string } = {}
): ConversationInterviewDraft | null {
  const nowIso = options.nowIso || new Date().toISOString();
  const parsed = parseLinkedInConversation(text, nowIso);
  if (parsed.messages.length === 0) return null;

  const counterpart = parsed.counterpartName;
  const fromCounterpart = parsed.messages.filter((m) => !counterpart || !m.author || m.author === counterpart);
  const pool = fromCounterpart.length > 0 ? fromCounterpart : parsed.messages;

  // Prefer the latest message with a concrete clock time or meeting link ("amanhã às 15:30h"),
  // then any message with a day + invite signal ("link enviado, até amanhã").
  const findLast = (pred: (m: ConversationMessage) => boolean) => {
    for (let i = pool.length - 1; i >= 0; i--) if (pred(pool[i])) return i;
    return -1;
  };
  let proposalIdx = findLast(
    (m) => (EXPLICIT_TIME_RX.test(m.text) && INVITE_SIGNAL_RX.test(m.text)) || MEETING_LINK_RX.test(m.text)
  );
  if (proposalIdx < 0) {
    proposalIdx = findLast((m) => SCHEDULE_SIGNAL_RX.test(m.text) && INVITE_SIGNAL_RX.test(m.text));
  }
  const proposal = proposalIdx >= 0 ? pool[proposalIdx] : pool[pool.length - 1];
  const proposalPos = parsed.messages.indexOf(proposal);
  const after = parsed.messages.slice(proposalPos + 1);
  const before = parsed.messages.slice(0, proposalPos);

  const counterpartText = pool.map((m) => m.text).join('\n');
  const company = detectCompanyInText(counterpartText);
  const roleTitle = detectRoleInText(counterpartText);
  const viaHunter = HUNTER_RX.test(`${counterpartText}\n${parsed.counterpartHeadline || ''}`);
  const recruiterAgency = viaHunter ? detectAgency(parsed.counterpartHeadline) : undefined;

  const fmt = (m: ConversationMessage) => `${m.author || 'Mensagem'}: ${m.text}`;
  const bodyText = [
    fmt(proposal),
    ...after.map(fmt),
    '---',
    ...before.map(fmt),
  ]
    .join('\n\n')
    .slice(0, 8000);

  const receivedAt = proposal.sentAtIso || nowIso;
  const idSeed = `${counterpart || ''}|${receivedAt}|${proposal.text.slice(0, 200)}`;
  const subjectParts = ['Conversa no LinkedIn', counterpart ? `com ${counterpart}` : ''].filter(Boolean);

  return {
    parsed,
    company,
    roleTitle,
    recruiterName: counterpart,
    recruiterAgency,
    viaHunter,
    proposalMessage: proposal,
    input: {
      gmailMessageId: `li-${stableHash(idSeed)}`,
      receivedAt,
      fromEmail: 'linkedin-dm',
      fromName: counterpart,
      subject: subjectParts.join(' '),
      snippet: proposal.text.replace(/\s+/g, ' ').slice(0, 260),
      bodyText,
      channel: 'linkedin_dm',
      companyHint: company,
      roleHint: roleTitle,
      recruiterName: counterpart,
      recruiterAgency,
      viaHunter,
      sourceUrl: options.sourceUrl,
    },
  };
}
