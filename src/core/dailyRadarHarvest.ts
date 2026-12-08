/**
 * Shared Daily Radar harvest (server + 07:00 crawler). Server/CLI only: the harvester reads
 * `data/autopilot-history.json` through node:fs.
 *
 * One call = the CV query (fresh window + 14-day fallback) plus the adjacent-lane queries
 * derived from the CV (R3). `page` drives the infinite feed (R2). 0 LLM tokens.
 */
import { harvestLiveVerifiedJobs, type HarvestJobsResult } from './liveJobHarvester';
import { buildCandidateRadarProfile, deriveAdjacentQueries } from './radarRanking';
import type { ExploredJobLead, ResumeProfile } from './types';

export interface RadarHarvestParams {
  resume: ResumeProfile;
  query: string;
  windowHours: number;
  appliedUrls: string[];
  page?: number;
  pageSize?: number;
  /** Injected in tests. */
  harvest?: (options: Parameters<typeof harvestLiveVerifiedJobs>[0]) => Promise<HarvestJobsResult>;
}

export interface RadarHarvestResult {
  leads: ExploredJobLead[];
  totalScanned: number;
  hasMore: boolean;
  adjacentQueries: string[];
  page: number;
}

export async function harvestRadarLeads(params: RadarHarvestParams): Promise<RadarHarvestResult> {
  const harvest = params.harvest || harvestLiveVerifiedJobs;
  const page = Math.max(1, Math.floor(params.page || 1));
  const pageSize = Math.max(10, Math.min(40, params.pageSize || 25));
  const maxDaysOld = Math.max(1, Math.ceil(params.windowHours / 24));
  const profile = buildCandidateRadarProfile(params.resume);
  const adjacentQueries = deriveAdjacentQueries(profile);

  const base = {
    resume: params.resume,
    market: 'Both' as const,
    workMode: 'Remote' as const,
    onlyBrazilEligible: true,
    blockHighRiskScams: true,
    excludeAppliedUrls: params.appliedUrls,
    page,
    pageSize,
  };

  const batches = await Promise.all([
    harvest({ ...base, query: params.query, maxDaysOld }),
    harvest({ ...base, query: params.query, maxDaysOld: Math.max(maxDaysOld, 14) }),
    ...adjacentQueries.map((q) =>
      harvest({ ...base, query: q, maxDaysOld: Math.max(maxDaysOld, 14), allowAdjacentAi: true })
    ),
  ]);

  return {
    leads: batches.flatMap((b) => b.jobs),
    totalScanned: Math.max(0, ...batches.map((b) => b.stats?.scannedTotal || 0)),
    hasMore: batches.some((b) => b.hasMore),
    adjacentQueries,
    page,
  };
}
