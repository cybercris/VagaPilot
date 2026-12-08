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
import fs from 'node:fs';
import path from 'node:path';
import { harvestLiveVerifiedJobs } from '../src/core/liveJobHarvester';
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
  const maxDaysOld = Math.max(1, Math.ceil(windowHours / 24));

  const [freshBatch, weekBatch] = await Promise.all([
    harvestLiveVerifiedJobs({
      resume,
      query,
      market: 'Both',
      workMode: 'Remote',
      onlyBrazilEligible: true,
      blockHighRiskScams: true,
      maxDaysOld,
      excludeAppliedUrls: appliedUrls,
      page: 1,
      pageSize: 25,
    }),
    harvestLiveVerifiedJobs({
      resume,
      query,
      market: 'Both',
      workMode: 'Remote',
      onlyBrazilEligible: true,
      blockHighRiskScams: true,
      maxDaysOld: Math.max(maxDaysOld, 14),
      excludeAppliedUrls: appliedUrls,
      page: 1,
      pageSize: 25,
    }),
  ]);

  const combinedLeads = [...freshBatch.jobs, ...weekBatch.jobs];
  const nextStore = mergeDailyRadarBatch({
    existingStore: existing,
    leads: combinedLeads,
    resume,
    query,
    windowHours,
    source: sourceArg,
    appliedUrls,
    totalScanned: Math.max(freshBatch.stats?.scannedTotal || 0, weekBatch.stats?.scannedTotal || 0),
    maxFreshItems: 25,
  });

  saveDailyRadarStore(nextStore);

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
        geminiTokensUsed: 0,
        stats: nextStore.stats,
        topPending,
      },
      null,
      2
    )
  );
}

runDailyCrawler().catch((err) => {
  console.error('[daily-radar-crawler] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
