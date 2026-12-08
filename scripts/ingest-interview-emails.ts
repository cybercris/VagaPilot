#!/usr/bin/env tsx
/**
 * VagaPilot v4.4.0 — Interview Email Ingest (0 Gemini tokens, read-only on Gmail/Calendar)
 *
 * Used by the 23:00 Antigravity automation (`vagapilot-interview-sync`) or manually:
 *   npm run interviews:ingest -- --file=<path-to-messages.json> [--source=automation|manual]
 *   (or pipe JSON via stdin)
 *
 * Input JSON: either an array of RawInterviewEmailInput or `{ "messages": [...] }`.
 * Writes pending suggestions into `data/interview-suggestions.json` so they await
 * the user's explicit 1-click approval inside "Minhas Candidaturas".
 * NEVER creates calendar events or sends emails.
 */
import fs from 'node:fs';
import {
  loadInterviewSuggestionsStore,
  mergeInterviewSuggestions,
  saveInterviewSuggestionsStore,
} from '../src/core/interviewSyncEngine';
import type { RawInterviewEmailInput } from '../src/core/types';

function parseCliArg(prefix: string): string {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sanitizeMessage(raw: Record<string, unknown>): RawInterviewEmailInput | null {
  const id = typeof raw.gmailMessageId === 'string' ? raw.gmailMessageId : typeof raw.id === 'string' ? raw.id : '';
  if (!id) return null;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return {
    gmailMessageId: id.slice(0, 120),
    threadId: str(raw.threadId, 120) || undefined,
    receivedAt: str(raw.receivedAt, 64) || str(raw.date, 64) || new Date().toISOString(),
    fromEmail: str(raw.fromEmail, 320) || str(raw.from, 320),
    fromName: str(raw.fromName, 160) || undefined,
    subject: str(raw.subject, 400),
    snippet: str(raw.snippet, 600) || undefined,
    bodyText: str(raw.bodyText, 8000) || str(raw.body, 8000) || undefined,
    calendarConflictWarning: str(raw.calendarConflictWarning, 300) || undefined,
  };
}

async function main(): Promise<void> {
  const filePath = parseCliArg('--file=');
  const source = parseCliArg('--source=') === 'manual' ? 'manual' : 'automation';
  const rawText = filePath ? fs.readFileSync(filePath, 'utf8') : await readStdin();
  if (!rawText.trim()) {
    throw new Error('No input provided. Use --file=<messages.json> or pipe JSON via stdin.');
  }
  const parsed = JSON.parse(rawText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { messages?: unknown[] })?.messages)
      ? (parsed as { messages: unknown[] }).messages
      : [];
  const messages = list
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
    .map(sanitizeMessage)
    .filter((m): m is RawInterviewEmailInput => m !== null)
    .slice(0, 60);

  const existing = loadInterviewSuggestionsStore();
  const next = mergeInterviewSuggestions({
    existingStore: existing,
    messages,
    source,
    scannedCount: messages.length,
  });
  saveInterviewSuggestionsStore(next);

  const pending = next.suggestions.filter((s) => s.status === 'pending');
  console.log(
    JSON.stringify(
      {
        ok: true,
        version: next.version,
        source,
        scannedMessages: messages.length,
        pendingCount: pending.length,
        pending: pending.slice(0, 8).map((s) => ({
          company: s.company,
          subject: s.subject,
          proposedStart: s.proposedStartIso || null,
          meetingUrl: s.meetingUrl || null,
          confidence: s.confidence,
          conflict: s.calendarConflictWarning || null,
        })),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('[ingest-interview-emails] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
