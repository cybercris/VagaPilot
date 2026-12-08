/**
 * VagaPilot v4.4.0 — Browser-safe Google Workspace helpers for the Interview Radar.
 * - Gmail read-only scan (gmail.readonly) of recent interview-like emails.
 * - Google Calendar event creation (calendar.events) ONLY after explicit user approval.
 * - Zero-auth Google Calendar template deep link fallback (Zero-Dead-End UX).
 * OAuth access tokens stay strictly in memory (never persisted).
 */
import type { RawInterviewEmailInput } from './types';

export const INTERVIEW_GMAIL_QUERY =
  'newer_than:3d -from:me (entrevista OR interview OR convite OR invitation OR agendar OR "google meet" OR calendly OR zoom OR "bate-papo" OR "technical screen" OR "próximos passos" OR "next steps")';

const GOOGLE_FETCH_TIMEOUT_MS = 15_000;

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPayloadPart[];
  headers?: GmailHeader[];
}

export interface GmailApiMessage {
  id?: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

function decodeBase64UrlUtf8(data: string): string {
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>/gi, ' $1 ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectBodyText(part: GmailPayloadPart | undefined, acc: { plain: string[]; html: string[] }): void {
  if (!part) return;
  const mime = (part.mimeType || '').toLowerCase();
  if (part.body?.data) {
    const decoded = decodeBase64UrlUtf8(part.body.data);
    if (mime === 'text/plain') acc.plain.push(decoded);
    else if (mime === 'text/html') acc.html.push(decoded);
  }
  for (const child of part.parts || []) collectBodyText(child, acc);
}

/**
 * Pure converter from a Gmail API `format=full` message into the classifier input shape.
 */
export function gmailApiMessageToRawInput(msg: GmailApiMessage): RawInterviewEmailInput | null {
  if (!msg?.id) return null;
  const headers = msg.payload?.headers || [];
  const header = (name: string) =>
    headers.find((h) => (h.name || '').toLowerCase() === name.toLowerCase())?.value || '';
  const acc = { plain: [] as string[], html: [] as string[] };
  collectBodyText(msg.payload, acc);
  const bodyText = (acc.plain.join('\n').trim() || stripHtml(acc.html.join('\n'))).slice(0, 8000);
  const internalMs = Number(msg.internalDate);
  return {
    gmailMessageId: msg.id,
    threadId: msg.threadId,
    receivedAt: Number.isFinite(internalMs) && internalMs > 0
      ? new Date(internalMs).toISOString()
      : new Date().toISOString(),
    fromEmail: header('From'),
    subject: header('Subject'),
    snippet: (msg.snippet || '').slice(0, 600),
    bodyText,
  };
}

function authError(status: number): Error {
  return new Error(
    status === 401 || status === 403
      ? 'Permissão do Google expirada ou não concedida. Clique em "Conectar Google" para autorizar Gmail e Agenda.'
      : `Falha na API do Google (HTTP ${status}).`
  );
}

/**
 * Read-only scan of recent interview-like Gmail messages (requires gmail.readonly scope).
 */
export async function fetchRecentInterviewEmails(
  accessToken: string,
  query = INTERVIEW_GMAIL_QUERY,
  maxResults = 15
): Promise<RawInterviewEmailInput[]> {
  if (!accessToken) throw new Error('Conecte sua conta Google para verificar o Gmail.');
  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=${Math.max(1, Math.min(25, maxResults))}`;
  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
  });
  if (!listRes.ok) throw authError(listRes.status);
  const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const ids = (listData.messages || []).map((m) => m.id).filter(Boolean);

  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
          }
        );
        if (!r.ok) return null;
        return gmailApiMessageToRawInput((await r.json()) as GmailApiMessage);
      } catch {
        return null;
      }
    })
  );
  return results.filter((m): m is RawInterviewEmailInput => m !== null);
}

export interface InterviewCalendarParams {
  title: string;
  startIso: string;
  endIso: string;
  description: string;
  location?: string;
  timezone?: string;
}

/**
 * Zero-auth fallback: opens Google Calendar with a pre-filled event (user saves manually).
 */
export function buildGoogleCalendarTemplateUrl(params: InterviewCalendarParams): string {
  const toGcalStamp = (iso: string) => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };
  const start = toGcalStamp(params.startIso);
  const end = toGcalStamp(params.endIso);
  const qs = new URLSearchParams({ action: 'TEMPLATE', text: params.title.slice(0, 200) });
  if (start && end) qs.set('dates', `${start}/${end}`);
  qs.set('details', params.description.slice(0, 1500));
  if (params.location) qs.set('location', params.location.slice(0, 500));
  if (params.timezone) qs.set('ctz', params.timezone);
  return `https://calendar.google.com/calendar/render?${qs.toString()}`;
}

/**
 * Creates an event on the user's primary Google Calendar (requires calendar.events scope).
 * NEVER adds attendees — so no external invitation emails are sent automatically.
 */
export async function createGoogleCalendarEvent(
  accessToken: string,
  params: InterviewCalendarParams
): Promise<{ id: string; htmlLink: string }> {
  if (!accessToken) throw new Error('Conecte sua conta Google para criar o evento na Agenda.');
  const timeZone = params.timezone || 'America/Fortaleza';
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: params.title.slice(0, 200),
        description: params.description.slice(0, 4000),
        location: params.location ? params.location.slice(0, 500) : undefined,
        start: { dateTime: params.startIso, timeZone },
        end: { dateTime: params.endIso, timeZone },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
      }),
      signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
    }
  );
  const data = (await res.json().catch(() => ({}))) as { id?: string; htmlLink?: string };
  if (!res.ok) throw authError(res.status);
  return { id: data.id || 'created', htmlLink: data.htmlLink || 'https://calendar.google.com/calendar/' };
}
