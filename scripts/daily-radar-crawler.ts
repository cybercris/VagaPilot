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
import { buildWebSearchRouting } from '../src/core/llm/webSearchRouting';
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
): Promise<{ ran: boolean; provider?: string; reason?: string; errors?: string[]; scanned?: number; kept?: number; counts?: Record<string, number> }> {
  if (process.argv.includes('--no-posts')) return { ran: false, reason: '--no-posts' };
  const apiKey = process.env.GEMINI_API_KEY;
  const hasGemini = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
  // Cost guard: a Claude web-search query costs ~US$ 0.10 (searches + result tokens), so the daily run
  // does one query with at most 3 searches when Claude leads; Gemini grounding keeps two queries.
  const webSearch = buildWebSearchRouting({ maxSearches: 3 });
  const maxQueries = webSearch.provider === 'claude' && webSearch.claude ? 1 : 2;
  if (!hasGemini && !webSearch.claude) {
    return { ran: false, reason: 'sem provedor de busca (GEMINI_API_KEY ou Claude configurado)' };
  }
  try {
    const ai = hasGemini ? new GoogleGenAI({ apiKey: apiKey as string }) : undefined;
    const errors: string[] = [];
    // Sequential on purpose: keeps Claude web-search spend predictable (max 2 queries per run).
    const batches: Awaited<ReturnType<typeof huntLinkedInPostsForTriage>>[] = [];
    for (const q of queries.slice(0, maxQueries)) {
      batches.push(
        await huntLinkedInPostsForTriage({ ai, webSearch, resume, query: q, maxDaysOld: 7, onError: (m) => errors.push(m) })
      );
    }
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
      provider: webSearch.provider,
      ...(errors.length ? { reason: 'busca pública falhou (cota/timeout)', errors: errors.map((e) => e.slice(0, 220)) } : {}),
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
