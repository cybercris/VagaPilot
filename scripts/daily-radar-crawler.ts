#!/usr/bin/env tsx
/**
 * VagaPilot v4.1.0 — Unattended Daily Morning Job Radar Crawler (0 Gemini tokens)
 *
 * Designed to run automatically every morning at 07:00 (America/Fortaleza) via Antigravity
 * Scheduled Automation (`vagapilot-daily-radar`) OR on-demand via `npm run harvest:daily`.
 *
 * Does NOT require localhost:3000 to be running — writes directly to `data/daily-recommendations.json`
 * so fresh verified jobs are waiting in the "Vagas do Dia" tab as soon as you open VagaPilot.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { harvestRadarLeads } from '../src/core/dailyRadarHarvest';
import { huntLinkedInPostsForTriage } from '../src/core/linkedinOrganicHunter';
import { mergeLinkedInPosts, triagePosts } from '../src/core/linkedinPostTriage';
import { loadLinkedInPostsStore, saveLinkedInPostsStore } from '../src/core/linkedinPostsStore';
import {
  deriveCleanRadarQuery,
  loadDailyRadarStore,
  mergeDailyRadarBatch,
  saveDailyRadarStore,
} from '../src/core/dailyRadarEngine';
import type { ResumeProfile } from '../src/core/types';

const ROOT = process.cwd();
const AUTOPILOT_HISTORY_FILE = path.join(ROOT, 'data', 'autopilot-history.json');

function parseCliArg(prefix: string, fallback: string): string {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : fallback;
}

function loadAppliedUrlsFromHistory(): string[] {
  try {
    if (!fs.existsSync(AUTOPILOT_HISTORY_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(AUTOPILOT_HISTORY_FILE, 'utf8')) as {
      appliedUrls?: string[];
      entries?: Array<{ url?: string; status?: string }>;
    };
    const urls = new Set<string>();
    for (const u of parsed.appliedUrls || []) {
      if (u) urls.add(u);
    }
    for (const e of parsed.entries || []) {
      if (e.url && e.status === 'submitted') urls.add(e.url);
    }
    return Array.from(urls);
  } catch {
    return [];
  }
}

async function runDailyCrawler(): Promise<void> {
  const startedAt = Date.now();
  const windowHours = Math.max(12, Math.min(168, Number(parseCliArg('--hours=', '48')) || 48));
  const sourceArg = parseCliArg('--source=', 'automation') === 'manual' ? 'manual' : 'automation';
  const queryOverride = parseCliArg('--query=', '');

  const existing = loadDailyRadarStore();
  const snapshotResume: ResumeProfile | undefined = existing.activeProfileSnapshot?.resume;
  if (!snapshotResume) {
    // Zero-mock rule: never rank real jobs against a sample CV.
    console.error(
      '[daily-radar-crawler] Nenhum CV real salvo ainda. Abra "Vagas do Dia" no VagaPilot uma vez (com seu CV ativo) e rode de novo.'
    );
    process.exit(2);
  }
  const resume: ResumeProfile = snapshotResume;
  const query =
    queryOverride ||
    (existing.activeProfileSnapshot?.query && existing.activeProfileSnapshot.query.length <= 42
      ? existing.activeProfileSnapshot.query
      : deriveCleanRadarQuery(resume));

  const appliedUrls = loadAppliedUrlsFromHistory();
  const harvested = await harvestRadarLeads({ resume, query, windowHours, appliedUrls, page: 1 });

  const nextStore = mergeDailyRadarBatch({
    existingStore: existing,
    leads: harvested.leads,
    resume,
    query,
    windowHours,
    source: sourceArg,
    appliedUrls,
    totalScanned: harvested.totalScanned,
    maxFreshItems: 40,
    mode: 'replace',
    feedCursor: {
      query,
      adjacentQueries: harvested.adjacentQueries,
      nextPage: 2,
      hasMore: harvested.hasMore,
      updatedAt: new Date().toISOString(),
    },
  });

  saveDailyRadarStore(nextStore);

  // L3(a): recent LinkedIn hiring posts via grounded public search (no LinkedIn login).
  // Costs a few Gemini flash-lite tokens, so it only runs when a key exists; --no-posts skips it.
  const posts = await harvestLinkedInPosts(resume, [query, ...harvested.adjacentQueries]);

  const elapsedMs = Date.now() - startedAt;
  const topPending = nextStore.items
    .filter((i) => i.status === 'pending')
    .slice(0, 5)
    .map((i) => ({
      company: i.company,
      title: i.title,
      match: `${i.matchEstimate}%`,
      freshness: i.freshnessLabelPt,
      route: i.routeType,
      lane: i.lane,
      url: i.url,
    }));

  console.log(
    JSON.stringify(
      {
        ok: true,
        version: nextStore.version,
        source: sourceArg,
        query,
        windowHours,
        elapsedMs,
        geminiTokensUsed: posts.ran ? 'see token-usage (linkedin_organic)' : 0,
        stats: nextStore.stats,
        linkedinPosts: posts,
        adjacentQueries: harvested.adjacentQueries,
        topPending,
      },
      null,
      2
    )
  );
}

async function harvestLinkedInPosts(
  resume: ResumeProfile,
  queries: string[]
): Promise<{ ran: boolean; reason?: string; errors?: string[]; scanned?: number; kept?: number; counts?: Record<string, number> }> {
  if (process.argv.includes('--no-posts')) return { ran: false, reason: '--no-posts' };
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return { ran: false, reason: 'GEMINI_API_KEY ausente' };
  try {
    const ai = new GoogleGenAI({ apiKey });
    const errors: string[] = [];
    const batches = await Promise.all(
      queries.slice(0, 2).map((q) =>
        huntLinkedInPostsForTriage({ ai, resume, query: q, maxDaysOld: 7, onError: (m) => errors.push(m) })
      )
    );
    const raw = batches.flat();
    const result = triagePosts(raw, {
      source: 'automation',
      maxAgeDays: 7,
      maxDmAgeDays: 7,
      candidate: { name: resume.basics?.fullName, headline: resume.basics?.headline },
    });
    saveLinkedInPostsStore(mergeLinkedInPosts(loadLinkedInPostsStore(), result.items, 'automation'));
    return {
      ran: errors.length < batches.length,
      ...(errors.length ? { reason: 'busca pública falhou (cota/timeout)', errors: errors.map((e) => e.slice(0, 160)) } : {}),
      scanned: raw.length,
      kept: result.items.length,
      counts: result.counts,
    };
  } catch (err) {
    return { ran: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

runDailyCrawler().catch((err) => {
  console.error('[daily-radar-crawler] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
