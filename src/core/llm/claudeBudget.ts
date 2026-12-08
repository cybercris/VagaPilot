/**
 * Monthly USD budget guard for Claude (ADR §6). Server-only (node:fs).
 * When the month's spend reaches the cap, Claude routes fail over to Gemini and the UI says so.
 * A matching spend limit in the Claude Console is the second, server-independent guard.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ClaudeUsage } from './claudeProvider';

export const DEFAULT_CLAUDE_MONTHLY_CAP_USD = 5;
const DEFAULT_FILE = path.resolve(process.cwd(), 'data', 'claude-usage.json');

interface MonthBucket {
  usd: number;
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

interface ClaudeLedger {
  capUsd: number;
  byMonth: Record<string, MonthBucket>;
}

export interface ClaudeBudgetSnapshot {
  configured: boolean;
  matchProvider: 'claude' | 'gemini';
  monthKey: string;
  capUsd: number;
  monthUsd: number;
  remainingUsd: number;
  calls: number;
  cacheReadTokens: number;
  capReached: boolean;
}

function monthKeyOf(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

function emptyBucket(): MonthBucket {
  return { usd: 0, calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
}

export function resolveCapUsd(env: NodeJS.ProcessEnv = process.env, ledgerCap?: number): number {
  const fromEnv = Number(env.CLAUDE_MONTHLY_USD_CAP);
  if (Number.isFinite(fromEnv) && fromEnv >= 0) return fromEnv;
  if (typeof ledgerCap === 'number' && Number.isFinite(ledgerCap) && ledgerCap >= 0) return ledgerCap;
  return DEFAULT_CLAUDE_MONTHLY_CAP_USD;
}

export function loadClaudeLedger(filePath = DEFAULT_FILE): ClaudeLedger {
  try {
    if (!fs.existsSync(filePath)) return { capUsd: DEFAULT_CLAUDE_MONTHLY_CAP_USD, byMonth: {} };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ClaudeLedger>;
    return {
      capUsd: typeof parsed.capUsd === 'number' ? parsed.capUsd : DEFAULT_CLAUDE_MONTHLY_CAP_USD,
      byMonth: parsed.byMonth && typeof parsed.byMonth === 'object' ? parsed.byMonth : {},
    };
  } catch {
    return { capUsd: DEFAULT_CLAUDE_MONTHLY_CAP_USD, byMonth: {} };
  }
}

function saveLedger(ledger: ClaudeLedger, filePath: string): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(ledger, null, 2), 'utf8');
  } catch {
    // Non-fatal: the Console spend limit is the second guard.
  }
}

export function recordClaudeSpend(usage: ClaudeUsage, opts: { nowMs?: number; filePath?: string } = {}): void {
  const filePath = opts.filePath || DEFAULT_FILE;
  const ledger = loadClaudeLedger(filePath);
  const key = monthKeyOf(opts.nowMs ?? Date.now());
  const b = ledger.byMonth[key] || emptyBucket();
  b.usd = Number((b.usd + usage.usd).toFixed(6));
  b.calls += 1;
  b.input += usage.input;
  b.output += usage.output;
  b.cacheRead += usage.cacheRead;
  b.cacheWrite += usage.cacheWrite;
  ledger.byMonth[key] = b;
  // Keep 13 months.
  const keys = Object.keys(ledger.byMonth).sort();
  while (keys.length > 13) delete ledger.byMonth[keys.shift() as string];
  saveLedger(ledger, filePath);
}

export function setClaudeCapUsd(capUsd: number, filePath = DEFAULT_FILE): void {
  const ledger = loadClaudeLedger(filePath);
  ledger.capUsd = Math.max(0, Math.min(500, Number(capUsd) || 0));
  saveLedger(ledger, filePath);
}

export function resolveMatchProvider(env: NodeJS.ProcessEnv = process.env): 'claude' | 'gemini' {
  return String(env.LLM_PROVIDER_MATCH || '').trim().toLowerCase() === 'claude' ? 'claude' : 'gemini';
}

export function getClaudeBudgetSnapshot(
  opts: { nowMs?: number; filePath?: string; env?: NodeJS.ProcessEnv; configured?: boolean } = {}
): ClaudeBudgetSnapshot {
  const env = opts.env || process.env;
  const ledger = loadClaudeLedger(opts.filePath || DEFAULT_FILE);
  const key = monthKeyOf(opts.nowMs ?? Date.now());
  const b = ledger.byMonth[key] || emptyBucket();
  const capUsd = resolveCapUsd(env, ledger.capUsd);
  return {
    configured: Boolean(opts.configured),
    matchProvider: resolveMatchProvider(env),
    monthKey: key,
    capUsd,
    monthUsd: b.usd,
    remainingUsd: Number(Math.max(0, capUsd - b.usd).toFixed(4)),
    calls: b.calls,
    cacheReadTokens: b.cacheRead,
    capReached: b.usd >= capUsd,
  };
}
