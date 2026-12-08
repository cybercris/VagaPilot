import fs from 'node:fs';
import path from 'node:path';
import { computeInstantLocalPreScan } from './scoring';
import { buildDeterministicExpressPitch, classifyApplicationRoute } from './expressQueueEngine';
import type {
  DailyRadarAction,
  DailyRadarStats,
  DailyRadarStore,
  DailyRecommendationItem,
  ExploredJobLead,
  ResumeProfile,
} from './types';

export const DAILY_RADAR_VERSION = '4.3.0';
const DEFAULT_STORE_FILE = path.resolve(process.cwd(), 'data', 'daily-recommendations.json');

export function deriveCleanRadarQuery(resume?: ResumeProfile | null, fallback = 'Senior Full-Stack Engineer'): string {
  const headline = String(resume?.basics?.headline || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[|•·,/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!headline) return fallback;
  const words = headline.split(' ').slice(0, 4).join(' ').trim();
  return words.length >= 4 ? words : fallback;
}

export function canonicalJobKey(job: {
  url?: string;
  company?: string;
  title?: string;
}): string {
  const rawUrl = String(job.url || '').trim();
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      const cleanPath = u.pathname.replace(/\/+$/, '').toLowerCase();
      const ghJid = u.searchParams.get('gh_jid');
      return `${u.hostname.toLowerCase()}${cleanPath}${ghJid ? `?gh_jid=${ghJid}` : ''}`;
    } catch {
      return rawUrl.toLowerCase();
    }
  }
  const company = String(job.company || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const title = String(job.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${company}::${title}`;
}

export function computePostedHoursAgo(
  job: Pick<ExploredJobLead, 'publishedAt' | 'postedDaysAgo'>,
  nowMs = Date.now()
): number | null {
  if (job.publishedAt) {
    const parsed = Date.parse(job.publishedAt);
    if (Number.isFinite(parsed)) {
      const diffHours = Math.max(0, Math.round((nowMs - parsed) / (60 * 60 * 1000)));
      return diffHours;
    }
  }
  if (typeof job.postedDaysAgo === 'number' && Number.isFinite(job.postedDaysAgo)) {
    return Math.max(0, Math.round(job.postedDaysAgo * 24));
  }
  return null;
}

export function formatFreshnessLabels(hoursAgo: number | null): { pt: string; en: string } {
  if (hoursAgo === null) {
    return { pt: 'Recente', en: 'Recent' };
  }
  if (hoursAgo < 1) {
    return { pt: 'Agora há pouco', en: 'Just posted' };
  }
  if (hoursAgo < 24) {
    return { pt: `Há ${hoursAgo}h`, en: `${hoursAgo}h ago` };
  }
  const days = Math.max(1, Math.round(hoursAgo / 24));
  return {
    pt: days === 1 ? 'Ontem (~24h)' : `Há ${days} dias`,
    en: days === 1 ? 'Yesterday (~24h)' : `${days}d ago`,
  };
}

export function isWithinFreshnessWindow(
  job: Pick<ExploredJobLead, 'publishedAt' | 'postedDaysAgo'>,
  windowHours = 48,
  nowMs = Date.now()
): boolean {
  const hours = computePostedHoursAgo(job, nowMs);
  if (hours === null) return false;
  return hours <= windowHours;
}

export function createEmptyDailyRadarStore(windowHours = 48): DailyRadarStore {
  return {
    version: DAILY_RADAR_VERSION,
    lastRunAt: null,
    lastRunSource: null,
    windowHours,
    query: 'Senior Full-Stack Engineer',
    candidateLabel: '',
    stats: {
      totalScanned: 0,
      freshMatches: 0,
      skippedDismissed: 0,
      skippedAlreadyApplied: 0,
      pendingCount: 0,
      likedCount: 0,
      savedCount: 0,
      dismissedCount: 0,
    },
    items: [],
    dismissedKeys: [],
    appliedKeys: [],
  };
}

export function recalculateDailyRadarStats(
  items: DailyRecommendationItem[],
  base?: Partial<DailyRadarStats>
): DailyRadarStats {
  let pendingCount = 0;
  let likedCount = 0;
  let savedCount = 0;
  let dismissedCount = 0;
  for (const it of items) {
    if (it.status === 'pending') pendingCount += 1;
    else if (it.status === 'liked') likedCount += 1;
    else if (it.status === 'saved') savedCount += 1;
    else if (it.status === 'dismissed') dismissedCount += 1;
  }
  return {
    totalScanned: base?.totalScanned ?? items.length,
    freshMatches: base?.freshMatches ?? pendingCount + likedCount + savedCount,
    skippedDismissed: base?.skippedDismissed ?? 0,
    skippedAlreadyApplied: base?.skippedAlreadyApplied ?? 0,
    pendingCount,
    likedCount,
    savedCount,
    dismissedCount,
  };
}

export function mergeDailyRadarBatch(params: {
  existingStore?: DailyRadarStore | null;
  leads: ExploredJobLead[];
  resume: ResumeProfile;
  query: string;
  windowHours?: number;
  source: 'automation' | 'manual';
  appliedUrls?: string[];
  totalScanned?: number;
  maxFreshItems?: number;
  nowMs?: number;
}): DailyRadarStore {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const windowHours = Math.max(12, Math.min(168, Number(params.windowHours || 48)));
  const maxFreshItems = Math.max(5, Math.min(40, Number(params.maxFreshItems || 25)));
  const prev = params.existingStore || createEmptyDailyRadarStore(windowHours);

  const dismissedSet = new Set<string>(prev.dismissedKeys || []);
  const appliedSet = new Set<string>(prev.appliedKeys || []);
  for (const url of params.appliedUrls || []) {
    if (url) appliedSet.add(canonicalJobKey({ url }));
  }

  // Keep existing triaged (liked / saved / dismissed) items + non-stale pending items
  const existingByKey = new Map<string, DailyRecommendationItem>();
  for (const item of prev.items || []) {
    existingByKey.set(item.canonicalKey, item);
    if (item.status === 'dismissed') {
      dismissedSet.add(item.canonicalKey);
    }
  }

  let skippedDismissed = 0;
  let skippedAlreadyApplied = 0;

  // Partition candidate leads: strictly within freshness window first, then fallback recent if < 5 fresh
  const strictFresh: ExploredJobLead[] = [];
  const fallbackRecent: ExploredJobLead[] = [];
  for (const lead of params.leads || []) {
    const key = canonicalJobKey(lead);
    if (dismissedSet.has(key)) {
      skippedDismissed += 1;
      continue;
    }
    if (appliedSet.has(key)) {
      skippedAlreadyApplied += 1;
      continue;
    }
    if (lead.trustVerdict === 'high_risk') continue;

    if (isWithinFreshnessWindow(lead, windowHours, nowMs)) {
      strictFresh.push(lead);
    } else {
      const hours = computePostedHoursAgo(lead, nowMs);
      if (hours === null || hours <= Math.max(windowHours * 4, 336)) {
        fallbackRecent.push(lead);
      }
    }
  }

  const chosenLeads =
    strictFresh.length >= 10
      ? strictFresh.slice(0, maxFreshItems)
      : [...strictFresh, ...fallbackRecent].slice(0, maxFreshItems);

  let freshMatches = 0;
  const freshItems: DailyRecommendationItem[] = [];
  const seenKeys = new Set<string>();

  const expBlob = (params.resume.experiences || [])
    .flatMap((e) => [e.role, ...(e.bullets || [])])
    .join(' ');
  const cvBlob = `${params.resume.summary || ''} ${expBlob}`;

  for (const lead of chosenLeads) {
    const key = canonicalJobKey(lead);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const prevItem = existingByKey.get(key);
    const hoursAgo = computePostedHoursAgo(lead, nowMs);
    const labels = formatFreshnessLabels(hoursAgo);
    const jdText = [lead.title, lead.company, lead.location, lead.summary, lead.fullDescription || '']
      .filter(Boolean)
      .join('\n');
    const preScan = computeInstantLocalPreScan(params.resume.skills || [], cvBlob, jdText);
    const route = classifyApplicationRoute({
      url: lead.url,
      atsType: lead.atsType,
      location: lead.location,
      description: jdText,
      recruiterEmail: lead.recruiterEmail,
    });
    const matchedSkills = preScan.matchedSkills.length > 0 ? preScan.matchedSkills : lead.matchedSkills || [];
    const preComputedPitch = buildDeterministicExpressPitch(params.resume, lead, matchedSkills);

    if (!prevItem) {
      freshMatches += 1;
    }

    freshItems.push({
      id: prevItem?.id || lead.id || `dr-${Buffer.from(key).toString('base64url').slice(0, 14)}`,
      canonicalKey: key,
      title: lead.title,
      company: lead.company,
      location: lead.location,
      salary: lead.salary || 'Not specified',
      atsType: lead.atsType,
      language: lead.language || 'en',
      url: lead.url,
      summary: lead.summary,
      whyItFits: lead.whyItFits || route.routeReasonPt,
      recruiterEmail: lead.recruiterEmail,
      publishedAt: lead.publishedAt,
      postedHoursAgo: hoursAgo,
      freshnessLabelPt: labels.pt,
      freshnessLabelEn: labels.en,
      sourceName: lead.sourceName,
      trustScore: typeof lead.trustScore === 'number' ? lead.trustScore : 85,
      trustVerdict: lead.trustVerdict || 'verified',
      eligibility: lead.eligibility,
      matchEstimate: Math.max(lead.matchEstimate || 0, preScan.estimatedSkillsPercent || 0),
      matchedSkills: matchedSkills.slice(0, 12),
      missingSkills: preScan.missingSkills.slice(0, 10),
      routeType: route.routeType,
      routeReasonPt: route.routeReasonPt,
      routeReasonEn: route.routeReasonEn,
      estimatedSecondsHuman: route.estimatedSecondsHuman,
      preComputedPitch,
      status: prevItem ? prevItem.status : 'pending',
      discoveredAt: prevItem?.discoveredAt || nowIso,
      triagedAt: prevItem?.triagedAt,
    });
  }

  // Retain previously liked/saved/dismissed items from earlier days (up to 120 rolling history)
  const retainedHistory: DailyRecommendationItem[] = [];
  for (const prevItem of prev.items || []) {
    if (seenKeys.has(prevItem.canonicalKey)) continue;
    if (prevItem.status === 'liked' || prevItem.status === 'saved' || prevItem.status === 'dismissed') {
      retainedHistory.push(prevItem);
    }
  }

  // Sort fresh pending first by freshness + matchScore, then triaged history
  freshItems.sort((a, b) => {
    const aPending = a.status === 'pending' ? 0 : 1;
    const bPending = b.status === 'pending' ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;
    const aHours = a.postedHoursAgo ?? 999;
    const bHours = b.postedHoursAgo ?? 999;
    const aRecentBucket = aHours <= windowHours ? 0 : 1;
    const bRecentBucket = bHours <= windowHours ? 0 : 1;
    if (aRecentBucket !== bRecentBucket) return aRecentBucket - bRecentBucket;
    if (b.matchEstimate !== a.matchEstimate) return b.matchEstimate - a.matchEstimate;
    return aHours - bHours;
  });

  const mergedItems = [...freshItems, ...retainedHistory].slice(0, 120);
  const stats = recalculateDailyRadarStats(mergedItems, {
    totalScanned: params.totalScanned ?? params.leads.length,
    freshMatches,
    skippedDismissed,
    skippedAlreadyApplied,
  });

  return {
    version: DAILY_RADAR_VERSION,
    lastRunAt: nowIso,
    lastRunSource: params.source,
    windowHours,
    query: params.query,
    candidateLabel: params.resume.label || params.resume.basics?.fullName || 'Active CV',
    stats,
    items: mergedItems,
    dismissedKeys: Array.from(dismissedSet).slice(-500),
    appliedKeys: Array.from(appliedSet).slice(-500),
    activeProfileSnapshot: {
      query: params.query,
      resume: params.resume,
      updatedAt: nowIso,
    },
  };
}

export function applyDailyRadarAction(
  store: DailyRadarStore,
  params: { jobId: string; action: DailyRadarAction; nowMs?: number }
): DailyRadarStore {
  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  const dismissedSet = new Set<string>(store.dismissedKeys || []);

  const nextItems = (store.items || []).map((item) => {
    if (item.id !== params.jobId && item.canonicalKey !== params.jobId) {
      return item;
    }
    if (params.action === 'dismiss') {
      dismissedSet.add(item.canonicalKey);
      return { ...item, status: 'dismissed' as const, triagedAt: nowIso };
    }
    if (params.action === 'like') {
      dismissedSet.delete(item.canonicalKey);
      return { ...item, status: 'liked' as const, triagedAt: nowIso };
    }
    if (params.action === 'save') {
      dismissedSet.delete(item.canonicalKey);
      return { ...item, status: 'saved' as const, triagedAt: nowIso };
    }
    // undo -> back to pending
    dismissedSet.delete(item.canonicalKey);
    return { ...item, status: 'pending' as const, triagedAt: undefined };
  });

  return {
    ...store,
    stats: recalculateDailyRadarStats(nextItems, store.stats),
    items: nextItems,
    dismissedKeys: Array.from(dismissedSet).slice(-500),
  };
}

export function loadDailyRadarStore(filePath = DEFAULT_STORE_FILE): DailyRadarStore {
  try {
    if (!fs.existsSync(filePath)) return createEmptyDailyRadarStore();
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as DailyRadarStore;
    if (!parsed || !Array.isArray(parsed.items)) return createEmptyDailyRadarStore();
    return {
      ...createEmptyDailyRadarStore(parsed.windowHours || 48),
      ...parsed,
      stats: recalculateDailyRadarStats(parsed.items, parsed.stats),
    };
  } catch {
    return createEmptyDailyRadarStore();
  }
}

export function saveDailyRadarStore(store: DailyRadarStore, filePath = DEFAULT_STORE_FILE): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal persistence failure
  }
}
