import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  Layers,
  List,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sunrise,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type {
  DailyRadarAction,
  DailyRadarStore,
  DailyRecommendationItem,
  ExploredJobLead,
  ResumeProfile,
  UserSettings,
} from '../core/types';
import {
  actOnDailyRecommendationApi,
  fetchDailyRecommendationsApi,
  loadMoreDailyRecommendationsApi,
  prepareExpressQueueApi,
  refreshDailyRecommendationsApi,
} from '../core/geminiService';
import type { AppLocale } from '../core/i18n';
import { ROLE_FAMILY_LABELS } from '../core/radarRanking';
import type { TriagedPost } from '../core/linkedinPostTriage';
import { describePostSignals } from '../core/postSignals';
import { LinkedInPostsPanel } from './LinkedInPostsPanel';

interface DailyRadarProps {
  activeResume: ResumeProfile;
  settings: UserSettings;
  trackedJobs?: Array<{ id?: string; url?: string; notes?: string; title: string; company: string; stage: string }>;
  locale?: AppLocale;
  onSaveLeadToTracker: (lead: ExploredJobLead, stage?: 'Bookmarked' | 'Applied') => void;
  onRouteToEmailApply?: (lead: ExploredJobLead) => void;
  /** L4: email-bucket LinkedIn post -> "Candidatura por E-mail" with the post text. */
  onRoutePostToEmailApply?: (post: TriagedPost) => void;
  onOpenExploreExpressQueue: () => void;
  onPendingCountChange?: (count: number) => void;
}

type ViewMode = 'focus' | 'list';
type ListFilter = 'pending' | 'liked' | 'saved' | 'dismissed';
type LaneFilter = 'all' | 'cv_fit' | 'adjacent';

function lanePill(item: DailyRecommendationItem, isPt: boolean) {
  if (item.lane === 'adjacent') {
    return {
      label: isPt ? 'EM ALTA · ADJACENTE' : 'TRENDING · ADJACENT',
      cls: 'border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300',
    };
  }
  return {
    label: isPt ? 'ADERENTE AO CV' : 'CV FIT',
    cls: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  };
}

function itemToLead(item: DailyRecommendationItem): ExploredJobLead {
  return {
    id: item.id,
    title: item.title,
    company: item.company,
    location: item.location,
    salary: item.salary,
    atsType: item.atsType,
    language: item.language,
    url: item.url,
    summary: item.summary,
    whyItFits: item.whyItFits,
    matchedSkills: item.matchedSkills,
    matchEstimate: item.matchEstimate,
    trustScore: item.trustScore,
    trustVerdict: item.trustVerdict,
    eligibility: item.eligibility,
    publishedAt: item.publishedAt,
    sourceName: item.sourceName,
    recruiterEmail: item.recruiterEmail,
  };
}

function routePill(item: DailyRecommendationItem, isPt: boolean) {
  if (item.routeType === 'direct_email') {
    return {
      label: isPt ? 'E-MAIL DIRETO (~5s)' : 'DIRECT EMAIL (~5s)',
      cls: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
    };
  }
  if (item.routeType === 'assisted_sidepanel') {
    return {
      label: `SIDE PANEL (~${item.estimatedSecondsHuman}s)`,
      cls: 'border-teal-500/40 bg-teal-500/15 text-teal-700 dark:text-teal-300',
    };
  }
  return {
    label: isPt ? 'AUTO / FILA' : 'AUTO / QUEUE',
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  };
}

export function DailyRadar({
  activeResume,
  settings,
  trackedJobs = [],
  locale = 'pt-BR',
  onSaveLeadToTracker,
  onRouteToEmailApply,
  onRoutePostToEmailApply,
  onOpenExploreExpressQueue,
  onPendingCountChange,
}: DailyRadarProps) {
  const isPt = locale === 'pt-BR';
  const [store, setStore] = useState<DailyRadarStore | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowHours, setWindowHours] = useState<number>(48);
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const [listFilter, setListFilter] = useState<ListFilter>('pending');
  const [lastTriagedId, setLastTriagedId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [laneFilter, setLaneFilter] = useState<LaneFilter>('all');
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreExhausted, setLoadMoreExhausted] = useState(false);

  const appliedUrls = useMemo(
    () =>
      trackedJobs
        .filter((j) => j.url && (j.stage === 'Applied' || j.stage === 'Interview' || j.stage === 'Offer'))
        .map((j) => j.url as string),
    [trackedJobs]
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDailyRecommendationsApi();
      setStore(data);
      if (data.windowHours) setWindowHours(data.windowHours);
      onPendingCountChange?.(data.stats.pendingCount);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isPt
            ? 'Não foi possível carregar o Radar Matinal.'
            : 'Failed to load Daily Radar.'
      );
    } finally {
      setLoading(false);
    }
  }, [isPt, onPendingCountChange]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const handleRefresh = useCallback(
    async (customHours?: number) => {
      setRefreshing(true);
      setError(null);
      try {
        const updated = await refreshDailyRecommendationsApi({
          resume: activeResume,
          windowHours: customHours ?? windowHours,
          appliedUrls,
        });
        setStore(updated);
        setLoadMoreExhausted(!updated.feedCursor?.hasMore);
        onPendingCountChange?.(updated.stats.pendingCount);
        setFeedbackBanner(
          isPt
            ? `Radar atualizado (${updated.stats.totalScanned} vagas varridas · 0 tokens IA · ${updated.stats.pendingCount} pendentes).`
            : `Radar updated (${updated.stats.totalScanned} scanned · 0 AI tokens · ${updated.stats.pendingCount} pending).`
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : isPt
              ? 'Falha ao atualizar o Radar Matinal.'
              : 'Failed to refresh Daily Radar.'
        );
      } finally {
        setRefreshing(false);
      }
    },
    [activeResume, appliedUrls, isPt, onPendingCountChange, windowHours]
  );

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || loadMoreExhausted) return;
    setLoadingMore(true);
    setError(null);
    try {
      const updated = await loadMoreDailyRecommendationsApi({ appliedUrls });
      setStore(updated);
      onPendingCountChange?.(updated.stats.pendingCount);
      if (updated.loadMoreExhausted) setLoadMoreExhausted(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : isPt ? 'Falha ao carregar mais vagas.' : 'Failed to load more jobs.'
      );
      setLoadMoreExhausted(true); // stop auto-retries; the alert keeps a manual retry
    } finally {
      setLoadingMore(false);
    }
  }, [appliedUrls, isPt, loadMoreExhausted, loadingMore, onPendingCountChange]);

  const syncLikedToExpressQueue = useCallback(
    async (nextStore: DailyRadarStore) => {
      const likedItems = nextStore.items.filter((i) => i.status === 'liked');
      if (likedItems.length === 0) return;
      try {
        const prepared = await prepareExpressQueueApi({
          jobs: likedItems.map(itemToLead),
          resume: activeResume,
          settings,
        });
        localStorage.setItem('vagapilot_v1_express_queue', JSON.stringify(prepared));
        window.dispatchEvent(new CustomEvent('vagapilot:express-queue-updated', { detail: prepared }));
      } catch {
        // Non-fatal: user still has liked items persisted in store
      }
    },
    [activeResume, settings]
  );

  const handleAction = useCallback(
    async (item: DailyRecommendationItem, action: DailyRadarAction) => {
      if (actingId) return;
      setActingId(item.id);
      setError(null);
      try {
        const updated = await actOnDailyRecommendationApi({ jobId: item.id, action });
        setStore(updated);
        onPendingCountChange?.(updated.stats.pendingCount);
        if (action !== 'undo') {
          setLastTriagedId(item.id);
        } else {
          setLastTriagedId(null);
        }

        if (action === 'like') {
          onSaveLeadToTracker(itemToLead(item), 'Bookmarked');
          await syncLikedToExpressQueue(updated);
          setFeedbackBanner(
            isPt
              ? `⚡ "${item.title} @ ${item.company}" aprovada e sincronizada na Fila Expressa v4.1!`
              : `⚡ "${item.title} @ ${item.company}" approved and synced to Express Queue v4.1!`
          );
        } else if (action === 'save') {
          onSaveLeadToTracker(itemToLead(item), 'Bookmarked');
          setFeedbackBanner(
            isPt
              ? `Salva para depois: ${item.company} (${item.title}).`
              : `Saved for later: ${item.company} (${item.title}).`
          );
        } else if (action === 'dismiss') {
          setFeedbackBanner(
            isPt
              ? `Ignorada permanentemente: ${item.company} (não aparecerá nos próximos dias).`
              : `Permanently dismissed: ${item.company}.`
          );
        } else if (action === 'undo') {
          setFeedbackBanner(
            isPt
              ? `Ação desfeita: ${item.company} voltou para vagas pendentes.`
              : `Undone: ${item.company} restored to pending.`
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : isPt
              ? 'Erro ao registrar ação.'
              : 'Failed to record action.'
        );
      } finally {
        setActingId(null);
      }
    },
    [actingId, isPt, onPendingCountChange, onSaveLeadToTracker, syncLikedToExpressQueue]
  );

  const allPendingItems = useMemo(
    () => (store?.items || []).filter((i) => i.status === 'pending'),
    [store]
  );
  const cvFitCount = useMemo(() => allPendingItems.filter((i) => i.lane !== 'adjacent').length, [allPendingItems]);
  const adjacentCount = allPendingItems.length - cvFitCount;
  const pendingItems = useMemo(
    () =>
      laneFilter === 'all'
        ? allPendingItems
        : laneFilter === 'adjacent'
          ? allPendingItems.filter((i) => i.lane === 'adjacent')
          : allPendingItems.filter((i) => i.lane !== 'adjacent'),
    [allPendingItems, laneFilter]
  );

  // R2 infinite feed: fetch the next page when the queue runs low (once per drop; stops when exhausted).
  const canLoadMore = Boolean(store?.feedCursor?.hasMore) && !loadMoreExhausted;
  useEffect(() => {
    if (loading || refreshing || loadingMore || !canLoadMore) return;
    if (allPendingItems.length >= 5) return;
    void handleLoadMore();
  }, [allPendingItems.length, canLoadMore, handleLoadMore, loading, loadingMore, refreshing]);
  const likedItems = useMemo(
    () => (store?.items || []).filter((i) => i.status === 'liked'),
    [store]
  );
  const savedItems = useMemo(
    () => (store?.items || []).filter((i) => i.status === 'saved'),
    [store]
  );
  const dismissedItems = useMemo(
    () => (store?.items || []).filter((i) => i.status === 'dismissed'),
    [store]
  );

  const currentFocusCard = pendingItems[0] || null;

  // Keyboard shortcuts in Focus (Tinder) mode: ← Dismiss · → Like + Express Queue · S Save · Z Undo
  useEffect(() => {
    if (viewMode !== 'focus') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowLeft' && currentFocusCard) {
        e.preventDefault();
        void handleAction(currentFocusCard, 'dismiss');
      } else if (e.key === 'ArrowRight' && currentFocusCard) {
        e.preventDefault();
        void handleAction(currentFocusCard, 'like');
      } else if ((e.key === 's' || e.key === 'S') && currentFocusCard) {
        e.preventDefault();
        void handleAction(currentFocusCard, 'save');
      } else if ((e.key === 'z' || e.key === 'Z') && lastTriagedId && store) {
        const lastItem = store.items.find((i) => i.id === lastTriagedId);
        if (lastItem) {
          e.preventDefault();
          void handleAction(lastItem, 'undo');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, currentFocusCard, handleAction, lastTriagedId, store]);

  const listItems = useMemo(() => {
    if (listFilter === 'pending') return pendingItems;
    if (listFilter === 'liked') return likedItems;
    if (listFilter === 'saved') return savedItems;
    return dismissedItems;
  }, [dismissedItems, likedItems, listFilter, pendingItems, savedItems]);

  const lastRunLabel = useMemo(() => {
    if (!store?.lastRunAt) {
      return isPt ? 'Ainda não executado hoje' : 'Not run yet today';
    }
    try {
      const d = new Date(store.lastRunAt);
      return `${d.toLocaleDateString(isPt ? 'pt-BR' : 'en-US')} às ${d.toLocaleTimeString(
        isPt ? 'pt-BR' : 'en-US',
        { hour: '2-digit', minute: '2-digit' }
      )} (${store.lastRunSource === 'automation' ? 'Automação 07:00' : isPt ? 'Manual' : 'Manual'})`;
    } catch {
      return store.lastRunAt;
    }
  }, [isPt, store]);

  return (
    <div className="h-full overflow-y-auto bg-zinc-50 dark:bg-zinc-950">
      <div className="max-w-5xl mx-auto p-4 lg:p-6 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl lg:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Sunrise className="w-5 h-5 text-emerald-500" />
                <span>{isPt ? 'Vagas Recomendadas do Dia' : 'Daily Job Radar'}</span>
              </h1>
              <span className="px-2 py-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                {isPt ? 'Automação 07:00 · 0 tok IA' : '07:00 Automation · 0 AI tok'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isPt
                ? `Última varredura: ${lastRunLabel} · Janela de ${windowHours}h · Ignoradas nunca reaparecem.`
                : `Last scan: ${lastRunLabel} · ${windowHours}h freshness window · Dismissed jobs stay hidden.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Freshness Window Selector */}
            <select
              aria-label={isPt ? 'Janela de publicação' : 'Freshness window'}
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              className="h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-xs text-zinc-800 dark:text-zinc-200"
            >
              <option value={24}>{isPt ? 'Últimas 24h' : 'Last 24h'}</option>
              <option value={48}>{isPt ? 'Últimas 48h' : 'Last 48h'}</option>
              <option value={72}>{isPt ? 'Últimos 3 dias' : 'Last 3 days'}</option>
            </select>

            {/* Hybrid View Toggle (Focus Tinder vs List) */}
            <div
              role="group"
              aria-label={isPt ? 'Modo de visualização' : 'View mode'}
              className="inline-flex rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5"
            >
              <button
                type="button"
                data-testid="radar-mode-focus-btn"
                onClick={() => setViewMode('focus')}
                className={`h-8 px-2.5 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'focus'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{isPt ? 'Foco (Tinder)' : 'Focus Cards'}</span>
              </button>
              <button
                type="button"
                data-testid="radar-mode-list-btn"
                onClick={() => setViewMode('list')}
                className={`h-8 px-2.5 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'list'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>{isPt ? 'Lista Rápida' : 'Quick List'}</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="radar-refresh-btn"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              className="h-9 px-3.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              {refreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {refreshing
                  ? isPt
                    ? 'Varrendo portais...'
                    : 'Scanning...'
                  : isPt
                    ? 'Atualizar Radar Agora'
                    : 'Refresh Radar Now'}
              </span>
            </button>
          </div>
        </div>

        {/* Express Queue Handoff Strip when Liked Jobs Exist */}
        {likedItems.length > 0 && (
          <div className="rounded-xl border border-teal-500/40 bg-teal-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Zap className="w-4 h-4 text-teal-500 shrink-0" />
              <div className="text-xs">
                <p className="font-semibold text-zinc-900 dark:text-zinc-50">
                  {isPt
                    ? `${likedItems.length} vaga(s) curtida(s) pronta(s) na Fila Expressa v4.1`
                    : `${likedItems.length} liked job(s) ready in Express Queue v4.1`}
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  {isPt
                    ? 'Sincronizado em 0ms com o Chrome Side Panel (~8s por candidatura sem brigar com CAPTCHA).'
                    : 'Synced in 0ms with Chrome Side Panel (~8s per application).'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={likedItems[0].url}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isPt ? 'Abrir 1ª no Chrome' : 'Open 1st in Chrome'}</span>
              </a>
              <button
                type="button"
                onClick={onOpenExploreExpressQueue}
                className="h-8 px-3 rounded-md border border-teal-500/40 bg-white/80 dark:bg-zinc-900 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/10"
              >
                {isPt ? 'Gerenciar Fila Expressa' : 'Open Express Queue'}
              </button>
            </div>
          </div>
        )}

        {/* Zero-Dead-End Error Alert */}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              className="h-7 px-3 rounded-md bg-rose-500 text-white text-[11px] font-semibold hover:bg-rose-400"
            >
              {isPt ? 'Tentar novamente' : 'Retry'}
            </button>
          </div>
        )}

        {feedbackBanner && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{feedbackBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              aria-label="Fechar aviso"
              className="text-emerald-700 dark:text-emerald-300 hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              label: isPt ? 'Novas para triar' : 'Pending review',
              value: pendingItems.length,
              tone: 'text-emerald-600 dark:text-emerald-400',
            },
            {
              label: isPt ? 'Curtidas (Fila Expressa)' : 'Liked (Express)',
              value: likedItems.length,
              tone: 'text-teal-600 dark:text-teal-400',
            },
            {
              label: isPt ? 'Salvas p/ depois' : 'Saved later',
              value: savedItems.length,
              tone: 'text-sky-600 dark:text-sky-400',
            },
            {
              label: isPt ? 'Ignoradas (ocultas)' : 'Dismissed',
              value: dismissedItems.length,
              tone: 'text-zinc-500 dark:text-zinc-400',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5"
            >
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{stat.label}</p>
              <p className={`font-mono text-lg font-bold tabular-nums ${stat.tone}`}>{stat.value}</p>
            </div>
          ))}
        </div>

        {/* R3 lanes + R4 market thermometer */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_minmax(0,340px)] gap-3">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2">
            <div role="group" aria-label={isPt ? 'Faixa de vagas' : 'Job lane'} className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `${isPt ? 'Todas' : 'All'} (${allPendingItems.length})` },
                  { id: 'cv_fit', label: `${isPt ? 'Aderente ao seu CV' : 'Fits your CV'} (${cvFitCount})` },
                  { id: 'adjacent', label: `${isPt ? 'Em alta e adjacente' : 'Trending & adjacent'} (${adjacentCount})` },
                ] as Array<{ id: LaneFilter; label: string }>
              ).map((lane) => (
                <button
                  key={lane.id}
                  type="button"
                  data-testid={`radar-lane-${lane.id}`}
                  aria-pressed={laneFilter === lane.id}
                  onClick={() => setLaneFilter(lane.id)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${
                    laneFilter === lane.id
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-500'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {lane.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {isPt
                ? 'Ordenadas por relevância (área, stack principal, requisitos cobertos e senioridade); a data só desempata. "Em alta e adjacente" traz áreas em crescimento que o seu CV cobre em parte, sem inflar a nota.'
                : 'Ranked by relevance (role family, primary stack, covered requirements, seniority); recency only breaks ties. "Trending & adjacent" shows growing areas your CV partly covers, without inflating the score.'}
              {(store?.stats.skippedOffStack || 0) > 0 && (
                <span data-testid="radar-offstack-count">
                  {isPt
                    ? ` ${store?.stats.skippedOffStack} vaga(s) fora do seu stack ou nível foram ocultadas.`
                    : ` ${store?.stats.skippedOffStack} job(s) outside your stack or level were hidden.`}
                </span>
              )}
            </p>
          </div>

          <div
            data-testid="radar-market-thermometer"
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2"
          >
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-50">
              {isPt ? 'Termômetro do mercado' : 'Market thermometer'}
            </p>
            {!store?.thermometer || store.thermometer.totalObservations === 0 ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? 'Ainda sem dados. Cada varredura registra as vagas vistas; a tendência aparece depois de 14 dias de histórico.'
                  : 'No data yet. Each scan records the jobs seen; trends appear after 14 days of history.'}
              </p>
            ) : (
              <>
                <ul className="space-y-1">
                  {store.thermometer.families.filter((f) => f.family !== 'other').slice(0, 5).map((f) => {
                    const delta = f.delta30Pct ?? f.delta7Pct;
                    return (
                      <li key={f.family} className="flex items-center justify-between text-[11px]">
                        <span className="text-zinc-700 dark:text-zinc-300">
                          {isPt ? ROLE_FAMILY_LABELS[f.family].pt : ROLE_FAMILY_LABELS[f.family].en}
                        </span>
                        <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400 flex items-center gap-1">
                          {isPt ? `${f.last7} em 7d · ${f.last30} em 30d` : `${f.last7} in 7d · ${f.last30} in 30d`}
                          {typeof delta === 'number' &&
                            (delta >= 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400 flex items-center">
                                <TrendingUp className="w-3 h-3" />+{delta}%
                              </span>
                            ) : (
                              <span className="text-rose-600 dark:text-rose-400 flex items-center">
                                <TrendingDown className="w-3 h-3" />
                                {delta}%
                              </span>
                            ))}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {!store.thermometer.hasBaseline7 && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {isPt
                      ? `Coletando histórico (${store.thermometer.historyDays} dia(s)); a variação aparece com 14 dias.`
                      : `Collecting history (${store.thermometer.historyDays} day(s)); change appears after 14 days.`}
                  </p>
                )}
                {store.thermometer.topSkills30.length > 0 && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {isPt ? 'Mais pedidas (30d): ' : 'Most requested (30d): '}
                    {store.thermometer.topSkills30.slice(0, 6).map((s) => s.skill).join(', ')}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-500 mx-auto" />
            <p className="text-xs text-zinc-500">
              {isPt ? 'Carregando Vagas Recomendadas do Dia...' : 'Loading Daily Job Radar...'}
            </p>
          </div>
        ) : viewMode === 'focus' ? (
          /* ================= FOCUS / TINDER TRIAGE MODE ================= */
          currentFocusCard ? (
            <div
              data-testid="radar-focus-card"
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm overflow-hidden"
            >
              {/* Card Top Meta Bar */}
              <div className="px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    title={isPt ? 'Relevância: área, stack principal, requisitos cobertos e senioridade' : 'Relevance: role family, primary stack, covered requirements and seniority'}
                    className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    {isPt ? `Relevância ${currentFocusCard.matchEstimate}%` : `${currentFocusCard.matchEstimate}% relevance`}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${lanePill(currentFocusCard, isPt).cls}`}>
                    {lanePill(currentFocusCard, isPt).label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-500" />
                    {isPt ? currentFocusCard.freshnessLabelPt : currentFocusCard.freshnessLabelEn}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${
                      routePill(currentFocusCard, isPt).cls
                    }`}
                  >
                    {routePill(currentFocusCard, isPt).label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    {isPt ? `Verificada (${currentFocusCard.trustScore})` : `Verified (${currentFocusCard.trustScore})`}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-zinc-500">
                  {isPt ? `1 de ${pendingItems.length} restantes` : `1 of ${pendingItems.length} left`}
                </span>
              </div>

              {/* Main Card Body */}
              <div className="p-5 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                      {currentFocusCard.company} · {currentFocusCard.atsType}
                    </p>
                    <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-50">
                      {currentFocusCard.title}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {currentFocusCard.location} · {currentFocusCard.salary}
                    </p>
                  </div>
                  <a
                    href={currentFocusCard.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-700 hover:border-emerald-500/50 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isPt ? 'Abrir vaga original' : 'Open original job'}</span>
                  </a>
                </div>

                {/* Why this route & summary */}
                <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed bg-zinc-50 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5">
                  {currentFocusCard.summary}
                </p>

                {(isPt ? currentFocusCard.rankReasonsPt : currentFocusCard.rankReasonsEn)?.length ? (
                  <div data-testid="radar-rank-reasons" className="space-y-1">
                    <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                      {isPt ? 'Por que esta vaga apareceu' : 'Why this job is here'}
                    </p>
                    <ul className="flex flex-wrap gap-1.5">
                      {(isPt ? currentFocusCard.rankReasonsPt : currentFocusCard.rankReasonsEn)!.map((r) => (
                        <li
                          key={r}
                          className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-300"
                        >
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* Matched & Missing Skills */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      {isPt ? 'Skills comprovadas no seu CV' : 'Matched skills in your CV'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {currentFocusCard.matchedSkills.length > 0 ? (
                        currentFocusCard.matchedSkills.map((sk) => (
                          <span
                            key={sk}
                            className="px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-medium text-emerald-800 dark:text-emerald-300"
                          >
                            {sk}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-zinc-500">
                          {isPt ? 'Stack geral compatível com perfil' : 'General profile fit'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                      {isPt ? 'Lacunas reais (não inventadas)' : 'Honest gaps (not fabricated)'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {currentFocusCard.missingSkills.length > 0 ? (
                        currentFocusCard.missingSkills.map((sk) => (
                          <span
                            key={sk}
                            className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300"
                          >
                            {sk}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          {isPt ? 'Nenhuma lacuna crítica detectada!' : 'No critical gaps detected!'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Pre-computed Honest Pitch */}
                <div className="rounded-lg border border-teal-500/30 bg-teal-500/5 p-3 space-y-1">
                  <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isPt
                        ? 'Pitch pré-calculado (0s no Side Panel · 100% baseado no seu CV)'
                        : 'Pre-computed pitch (0s in Side Panel · 100% CV-grounded)'}
                    </span>
                  </p>
                  <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    {currentFocusCard.preComputedPitch}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {isPt ? currentFocusCard.routeReasonPt : currentFocusCard.routeReasonEn}
                  </p>
                </div>
              </div>

              {/* Tactile Tinder-Style Action Bar + Keyboard Hints */}
              <div className="px-5 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="radar-dismiss-btn"
                    disabled={actingId !== null}
                    onClick={() => void handleAction(currentFocusCard, 'dismiss')}
                    className="h-10 px-4 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2 transition-colors"
                  >
                    <X className="w-4 h-4" />
                    <span>{isPt ? 'Ignorar (←)' : 'Dismiss (←)'}</span>
                  </button>

                  {lastTriagedId && (
                    <button
                      type="button"
                      data-testid="radar-undo-btn"
                      disabled={actingId !== null}
                      onClick={() => {
                        const prevItem = store?.items.find((i) => i.id === lastTriagedId);
                        if (prevItem) void handleAction(prevItem, 'undo');
                      }}
                      className="h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-medium flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isPt ? 'Desfazer (Z)' : 'Undo (Z)'}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="radar-save-btn"
                    disabled={actingId !== null}
                    onClick={() => void handleAction(currentFocusCard, 'save')}
                    className="h-10 px-4 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Bookmark className="w-4 h-4" />
                    <span>{isPt ? 'Salvar (S)' : 'Save (S)'}</span>
                  </button>

                  {currentFocusCard.routeType === 'direct_email' && onRouteToEmailApply && (
                    <button
                      type="button"
                      onClick={() => onRouteToEmailApply(itemToLead(currentFocusCard))}
                      className="h-10 px-4 rounded-xl border border-sky-500/50 bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-sky-400"
                    >
                      <Mail className="w-4 h-4" />
                      <span>{isPt ? 'Enviar por E-mail' : 'Email Apply'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="radar-like-btn"
                    disabled={actingId !== null}
                    onClick={() => void handleAction(currentFocusCard, 'like')}
                    className="h-10 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold flex items-center gap-2 shadow-sm transition-colors"
                  >
                    <Heart className="w-4 h-4 fill-current" />
                    <span>{isPt ? 'Curtir + Fila Expressa (→)' : 'Like + Express Queue (→)'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Zero-Dead-End Empty Focus State */
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-8 text-center space-y-4">
              <Sunrise className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                  {store?.lastRunAt
                    ? isPt
                      ? 'Você zerou todas as vagas recomendadas de hoje!'
                      : "You've triaged all of today's recommendations!"
                    : isPt
                      ? 'Seu Radar Matinal ainda não rodou hoje'
                      : 'Your Daily Radar has not run yet today'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                  {isPt
                    ? 'A automação das 07:00 varre novas vagas automaticamente, ou você pode atualizar agora mesmo com 0 tokens IA.'
                    : 'The 07:00 automation scans fresh postings every morning, or you can run a live 0-token scan right now.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefresh()}
                  className="h-9 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>{isPt ? 'Rodar Radar Agora (0 tok)' : 'Run Radar Now (0 tok)'}</span>
                </button>
                {laneFilter !== 'all' && allPendingItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLaneFilter('all')}
                    className="h-9 px-4 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {isPt ? `Ver todas as faixas (${allPendingItems.length})` : `Show all lanes (${allPendingItems.length})`}
                  </button>
                )}
                {canLoadMore && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="h-9 px-4 rounded-md border border-emerald-500/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 flex items-center gap-1.5"
                  >
                    {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>{isPt ? 'Carregar mais vagas' : 'Load more jobs'}</span>
                  </button>
                )}
                {(likedItems.length > 0 || savedItems.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('list');
                      setListFilter(likedItems.length > 0 ? 'liked' : 'saved');
                    }}
                    className="h-9 px-4 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {isPt
                      ? `Ver Curtidas / Salvas (${likedItems.length + savedItems.length})`
                      : `View Liked / Saved (${likedItems.length + savedItems.length})`}
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          /* ================= QUICK LIST MODE ================= */
          <div data-testid="radar-list-view" className="space-y-3">
            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'pending', label: `${isPt ? 'Pendentes' : 'Pending'} (${pendingItems.length})` },
                  { id: 'liked', label: `${isPt ? 'Curtidas / Fila' : 'Liked / Queue'} (${likedItems.length})` },
                  { id: 'saved', label: `${isPt ? 'Salvas' : 'Saved'} (${savedItems.length})` },
                  { id: 'dismissed', label: `${isPt ? 'Ignoradas' : 'Dismissed'} (${dismissedItems.length})` },
                ] as Array<{ id: ListFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setListFilter(pill.id)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${
                    listFilter === pill.id
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-500'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {listItems.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 text-center space-y-3">
                <p className="text-xs text-zinc-500">
                  {isPt ? 'Nenhuma vaga nesta categoria ainda.' : 'No jobs in this filter yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  className="h-8 px-3.5 rounded-md bg-emerald-500 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isPt ? 'Atualizar Radar Agora' : 'Refresh Radar'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {listItems.map((item) => {
                  const route = routePill(item, isPt);
                  return (
                    <article
                      key={item.id}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            {item.matchEstimate}%
                          </span>
                          {item.lane && (
                            <span className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${lanePill(item, isPt).cls}`}>
                              {lanePill(item, isPt).label}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
                            {isPt ? item.freshnessLabelPt : item.freshnessLabelEn}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${route.cls}`}>
                            {route.label}
                          </span>
                          <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                            {item.company} · {item.atsType}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {item.location} · {item.salary}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1 hover:border-emerald-500/50"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{isPt ? 'Abrir' : 'Open'}</span>
                        </a>
                        {item.status !== 'liked' && (
                          <button
                            type="button"
                            disabled={actingId !== null}
                            onClick={() => void handleAction(item, 'like')}
                            className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-bold flex items-center gap-1"
                          >
                            <Zap className="w-3 h-3" />
                            <span>{isPt ? 'Fila Expressa' : 'Express Queue'}</span>
                          </button>
                        )}
                        {item.status === 'pending' && (
                          <button
                            type="button"
                            disabled={actingId !== null}
                            onClick={() => void handleAction(item, 'save')}
                            className="h-8 px-2.5 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-semibold"
                          >
                            {isPt ? 'Salvar' : 'Save'}
                          </button>
                        )}
                        {item.status !== 'dismissed' ? (
                          <button
                            type="button"
                            disabled={actingId !== null}
                            onClick={() => void handleAction(item, 'dismiss')}
                            className="h-8 px-2.5 rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-semibold"
                          >
                            {isPt ? 'Ignorar' : 'Dismiss'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actingId !== null}
                            onClick={() => void handleAction(item, 'undo')}
                            className="h-8 px-2.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 text-[11px] font-semibold"
                          >
                            {isPt ? 'Restaurar' : 'Restore'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
                {listFilter === 'pending' && canLoadMore && (
                  <button
                    type="button"
                    data-testid="radar-load-more-btn"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-1.5"
                  >
                    {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>{isPt ? 'Carregar mais vagas (0 tok)' : 'Load more jobs (0 tok)'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {onRoutePostToEmailApply && (
          <LinkedInPostsPanel
            activeResume={activeResume}
            locale={locale}
            trackedJobs={trackedJobs}
            onRouteToEmailApply={onRoutePostToEmailApply}
            onSaveToTracker={(post) =>
              onSaveLeadToTracker({
                id: post.id,
                title: post.roleTitle || (isPt ? 'Vaga em post do LinkedIn' : 'LinkedIn post job'),
                company: post.authorName ? `via ${post.authorName}` : 'LinkedIn',
                location: isPt ? 'A confirmar' : 'TBD',
                salary: post.signals?.salary
                  ? `${post.signals.salary.declared.raw}${post.signals.salary.contract ? ` ${post.signals.salary.contract}` : ''}`
                  : isPt ? 'Não informado' : 'Not specified',
                atsType: 'LinkedIn',
                language: post.language,
                url: post.formUrls[0] || post.url || '',
                summary: post.text.slice(0, 300),
                fullDescription: post.text,
                whyItFits: [...post.reasons, ...describePostSignals(post.signals || {}, isPt).map((l) => l.text)].join(' · '),
                matchedSkills: [],
                recruiterEmail: post.emails[0],
                publishedAt: post.postedAt,
                sourceName: 'Post do LinkedIn',
              })
            }
          />
        )}
      </div>
    </div>
  );
}
