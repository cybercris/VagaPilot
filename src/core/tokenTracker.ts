import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { ClaudeBudgetSnapshot } from './llm/claudeBudget';

export interface TokenCallContext {
  actionKey: string;
  actionLabel: string;
}

export interface TokenUsageEvent {
  id: string;
  timestamp: string;
  actionKey: string;
  actionLabel: string;
  model: string;
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs?: number;
  /** Requested model, when a fallback model answered instead. */
  fallbackFrom?: string;
}

export interface ActionTokenSummary {
  actionKey: string;
  actionLabel: string;
  calls: number;
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  avgTokensPerCall: number;
  lastTokens: number;
  estimatedCostUsd: number;
}

export interface ActionTokenEstimate {
  actionKey: string;
  actionLabel: string;
  typicalTokens: string;
  model: string;
  note: string;
}

export interface TokenBudgetConfig {
  dailyTokenLimit: number;
  weeklyTokenLimit: number;
  monthlyTokenLimit: number;
}

interface PersistedTokenStore {
  budget: TokenBudgetConfig;
  byDay: Record<
    string,
    {
      calls: number;
      promptTokens: number;
      outputTokens: number;
      thoughtsTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  >;
  byAction: Record<
    string,
    {
      actionLabel: string;
      calls: number;
      promptTokens: number;
      outputTokens: number;
      thoughtsTokens: number;
      totalTokens: number;
      lastTokens: number;
      estimatedCostUsd: number;
    }
  >;
  recentEvents: TokenUsageEvent[];
}

export interface TokenUsageSnapshot {
  todayKey: string;
  weekStartKey: string;
  weekEndKey: string;
  monthKey: string;
  today: {
    calls: number;
    promptTokens: number;
    outputTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  week: {
    calls: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  month: {
    calls: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  allTime: {
    calls: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  budget: {
    dailyTokenLimit: number;
    weeklyTokenLimit: number;
    monthlyTokenLimit: number;
    remainingToday: number;
    remainingWeek: number;
    remainingMonth: number;
    percentUsedToday: number;
    percentUsedWeek: number;
    percentUsedMonth: number;
    quotaNote: string;
  };
  byAction: ActionTokenSummary[];
  estimates: ActionTokenEstimate[];
  recentEvents: TokenUsageEvent[];
  /** Added by the /api/tokens routes (Phase 4): Claude monthly USD budget. */
  claude?: ClaudeBudgetSnapshot;
}

export const tokenContext = new AsyncLocalStorage<TokenCallContext>();

const DATA_DIR = path.resolve(process.cwd(), 'data');
const TOKEN_STORE_FILE = path.join(DATA_DIR, 'token-usage.json');
const MAX_RECENT_EVENTS = 40;

const DEFAULT_BUDGET: TokenBudgetConfig = {
  dailyTokenLimit: 1_000_000,
  weeklyTokenLimit: 5_000_000,
  monthlyTokenLimit: 15_000_000,
};

// Approximate USD per 1M tokens for transparent cost awareness (indicative API rates)
function estimateUsdCost(model: string, promptTokens: number, outputAndThoughts: number): number {
  const m = String(model || '').toLowerCase();
  const isLite = m.includes('flash-lite') || m.includes('flash');
  const inRatePerM = isLite ? 0.1 : 1.25;
  const outRatePerM = isLite ? 0.4 : 5.0;
  const cost = (promptTokens / 1_000_000) * inRatePerM + (outputAndThoughts / 1_000_000) * outRatePerM;
  return Number(cost.toFixed(6));
}

export const ACTION_TOKEN_ESTIMATES: ActionTokenEstimate[] = [
  {
    actionKey: 'jobs_harvest',
    actionLabel: 'Buscar Vagas Reais (APIs ATS)',
    typicalTokens: '0 tokens',
    model: 'APIs Oficiais (Grátis)',
    note: 'Consulta Greenhouse, Ashby, Lever, Workable, Gupy, Remotive e Jobicy sem gastar IA.',
  },
  {
    actionKey: 'match_fast',
    actionLabel: 'Match Rápido da Vaga',
    typicalTokens: '~2.2k – 3.8k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Analisa habilidades, requisitos e responsabilidades em ~4–8s (cache 24h = 0 tokens na revisita).',
  },
  {
    actionKey: 'match_deep',
    actionLabel: 'Deep audit',
    typicalTokens: '~4.5k – 7.5k tokens',
    model: 'gemini-4-hydrogen',
    note: 'Auditoria profunda de alta precisão (cache 24h = 0 tokens na revisita).',
  },
  {
    actionKey: 'autofill_ai',
    actionLabel: 'Autofill IA (Perguntas de Triagem)',
    typicalTokens: '~1.2k – 2.5k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Só é chamado para campos não cobertos por heurísticas locais (campos padrão = 0 tokens).',
  },
  {
    actionKey: 'linkedin_organic',
    actionLabel: 'Caçador LinkedIn Orgânico (≤7 dias)',
    typicalTokens: '~0 – 2.8k tokens',
    model: 'Guest API + Search Grounding',
    note: 'Vagas públicas = 0 tokens; radar de posts com e-mail de recrutador usa ~1.8k–2.8k tokens.',
  },
  {
    actionKey: 'tailor_resume',
    actionLabel: 'Reescrever Currículo (Honesto)',
    typicalTokens: '~2.8k – 4.8k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Adapta resumo e bullets do seu CV real para a vaga sem inventar nada.',
  },
  {
    actionKey: 'cover_letter',
    actionLabel: 'Gerar Carta de Apresentação',
    typicalTokens: '~1.0k – 1.8k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Nota humana curta (95–135 palavras) baseada nos seus projetos reais.',
  },
  {
    actionKey: 'email_apply_extract',
    actionLabel: 'Extrair Post & Rascunhar E-mail',
    typicalTokens: '~1.5k – 2.6k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Extrai e-mail do recrutador, verifica Anti-Scam e redige o e-mail.',
  },
  {
    actionKey: 'parse_resume',
    actionLabel: 'Importar CV PDF',
    typicalTokens: '~1.8k – 3.5k tokens',
    model: 'gemini-3.1-flash-lite',
    note: 'Executado apenas uma vez quando você sobe um novo currículo em PDF.',
  },
];

export function resolveActionFromRoute(routePath: string, body?: Record<string, unknown>): TokenCallContext {
  const p = String(routePath || '').toLowerCase();
  if (p.includes('/match')) {
    const isDeep = body?.mode !== 'fast';
    return isDeep
      ? { actionKey: 'match_deep', actionLabel: 'Deep audit' }
      : { actionKey: 'match_fast', actionLabel: 'Match Rápido da Vaga' };
  }
  if (p.includes('/autofill')) return { actionKey: 'autofill_ai', actionLabel: 'Autofill IA (Perguntas de Triagem)' };
  if (p.includes('/cover-letter')) return { actionKey: 'cover_letter', actionLabel: 'Gerar Carta de Apresentação' };
  if (p.includes('/tailor-resume')) return { actionKey: 'tailor_resume', actionLabel: 'Reescrever Currículo (Honesto)' };
  if (p.includes('/parse-resume')) return { actionKey: 'parse_resume', actionLabel: 'Importar CV PDF' };
  if (p.includes('/explore-jobs')) return { actionKey: 'explore_ai', actionLabel: 'Busca Web IA (Legado)' };
  if (p.includes('/linkedin-organic')) return { actionKey: 'linkedin_organic', actionLabel: 'Caçador LinkedIn Orgânico (≤7 dias)' };
  if (p.includes('/linkedin-email')) return { actionKey: 'email_apply_extract', actionLabel: 'Extrair Post & Rascunhar E-mail' };
  if (p.includes('/extract-job')) return { actionKey: 'extract_job', actionLabel: 'Extrair Metadados da Vaga' };
  if (p.includes('/chat')) return { actionKey: 'career_chat', actionLabel: 'Chat de Carreira' };
  if (p.includes('/interview')) return { actionKey: 'mock_interview', actionLabel: 'Simulação de Entrevista' };
  if (p.includes('/follow-up')) return { actionKey: 'follow_up', actionLabel: 'E-mail de Follow-up' };
  if (p.includes('/ats-audit')) return { actionKey: 'ats_audit', actionLabel: 'Auditoria ATS do CV' };
  return { actionKey: 'other_ai', actionLabel: `IA (${p || 'outro'})` };
}

let cachedStore: PersistedTokenStore | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emptyStore(): PersistedTokenStore {
  return {
    budget: { ...DEFAULT_BUDGET },
    byDay: {},
    byAction: {},
    recentEvents: [],
  };
}

function loadStore(): PersistedTokenStore {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(TOKEN_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOKEN_STORE_FILE, 'utf8')) as Partial<PersistedTokenStore>;
      cachedStore = {
        budget: {
          dailyTokenLimit: Number(parsed.budget?.dailyTokenLimit) || DEFAULT_BUDGET.dailyTokenLimit,
          weeklyTokenLimit: Number(parsed.budget?.weeklyTokenLimit) || DEFAULT_BUDGET.weeklyTokenLimit,
          monthlyTokenLimit: Number(parsed.budget?.monthlyTokenLimit) || DEFAULT_BUDGET.monthlyTokenLimit,
        },
        byDay: parsed.byDay || {},
        byAction: parsed.byAction || {},
        recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents.slice(0, MAX_RECENT_EVENTS) : [],
      };
      return cachedStore;
    }
  } catch {
    // Fallback cleanly if file is corrupted
  }
  cachedStore = emptyStore();
  return cachedStore;
}

function schedulePersist(immediate = false): void {
  const writeNow = () => {
    try {
      if (!cachedStore) return;
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(TOKEN_STORE_FILE, JSON.stringify(cachedStore, null, 2), 'utf8');
    } catch {
      // Ignore disk write errors in read-only environments
    }
  };
  if (immediate) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    writeNow();
    return;
  }
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeNow();
  }, 400);
}

/** Provider-neutral alias (Gemini and Claude both record through here). */
export function recordLlmUsage(params: Parameters<typeof recordGeminiUsage>[0]): TokenUsageEvent | null {
  return recordGeminiUsage(params);
}

export function recordGeminiUsage(params: {
  model: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  };
  fallbackAction?: TokenCallContext;
  /** Exact cost when the provider reports it (Claude); otherwise estimated from Gemini rates. */
  costUsd?: number;
  latencyMs?: number;
  fallbackFrom?: string;
}): TokenUsageEvent | null {
  const u = params.usageMetadata;
  if (!u) return null;

  const promptTokens = Math.max(0, Number(u.promptTokenCount || 0));
  const outputTokens = Math.max(0, Number(u.candidatesTokenCount || 0));
  const thoughtsTokens = Math.max(0, Number(u.thoughtsTokenCount || 0));
  const totalTokens = Math.max(
    promptTokens + outputTokens + thoughtsTokens,
    Number(u.totalTokenCount || 0)
  );
  if (totalTokens === 0) return null;

  const ctx = tokenContext.getStore() || params.fallbackAction || { actionKey: 'other_ai', actionLabel: 'Chamada Gemini' };
  const cost =
    typeof params.costUsd === 'number' && Number.isFinite(params.costUsd)
      ? Number(params.costUsd.toFixed(6))
      : estimateUsdCost(params.model, promptTokens, outputTokens + thoughtsTokens);
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);

  const event: TokenUsageEvent = {
    id: `tok-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    actionKey: ctx.actionKey,
    actionLabel: ctx.actionLabel,
    model: params.model,
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
    estimatedCostUsd: cost,
    ...(typeof params.latencyMs === 'number' ? { latencyMs: Math.round(params.latencyMs) } : {}),
    ...(params.fallbackFrom ? { fallbackFrom: params.fallbackFrom } : {}),
  };

  const store = loadStore();
  if (!store.byDay[dayKey]) {
    store.byDay[dayKey] = {
      calls: 0,
      promptTokens: 0,
      outputTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }
  store.byDay[dayKey].calls += 1;
  store.byDay[dayKey].promptTokens += promptTokens;
  store.byDay[dayKey].outputTokens += outputTokens;
  store.byDay[dayKey].thoughtsTokens += thoughtsTokens;
  store.byDay[dayKey].totalTokens += totalTokens;
  store.byDay[dayKey].estimatedCostUsd = Number((store.byDay[dayKey].estimatedCostUsd + cost).toFixed(6));

  if (!store.byAction[ctx.actionKey]) {
    store.byAction[ctx.actionKey] = {
      actionLabel: ctx.actionLabel,
      calls: 0,
      promptTokens: 0,
      outputTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      lastTokens: 0,
      estimatedCostUsd: 0,
    };
  }
  const act = store.byAction[ctx.actionKey];
  act.actionLabel = ctx.actionLabel;
  act.calls += 1;
  act.promptTokens += promptTokens;
  act.outputTokens += outputTokens;
  act.thoughtsTokens += thoughtsTokens;
  act.totalTokens += totalTokens;
  act.lastTokens = totalTokens;
  act.estimatedCostUsd = Number((act.estimatedCostUsd + cost).toFixed(6));

  store.recentEvents.unshift(event);
  if (store.recentEvents.length > MAX_RECENT_EVENTS) {
    store.recentEvents.length = MAX_RECENT_EVENTS;
  }

  // Keep only last 90 days in byDay to prevent unbounded file growth
  const dayKeys = Object.keys(store.byDay).sort();
  while (dayKeys.length > 90) {
    const oldest = dayKeys.shift();
    if (oldest) delete store.byDay[oldest];
  }

  schedulePersist(false);
  return event;
}

export function updateTokenBudget(partial: Partial<TokenBudgetConfig> & { resetStats?: boolean }): TokenUsageSnapshot {
  const store = loadStore();
  if (partial.resetStats) {
    store.byDay = {};
    store.byAction = {};
    store.recentEvents = [];
  }
  if (typeof partial.dailyTokenLimit === 'number' && partial.dailyTokenLimit >= 10_000) {
    store.budget.dailyTokenLimit = Math.round(partial.dailyTokenLimit);
  }
  if (typeof partial.weeklyTokenLimit === 'number' && partial.weeklyTokenLimit >= 25_000) {
    store.budget.weeklyTokenLimit = Math.round(partial.weeklyTokenLimit);
  }
  if (typeof partial.monthlyTokenLimit === 'number' && partial.monthlyTokenLimit >= 50_000) {
    store.budget.monthlyTokenLimit = Math.round(partial.monthlyTokenLimit);
  }
  schedulePersist(true);
  return getTokenUsageSnapshot();
}

function getCurrentWeekBounds(now: Date): { weekStartKey: string; weekEndKey: string } {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayOfWeek = d.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(d.getTime() + diffToMonday * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  return {
    weekStartKey: monday.toISOString().slice(0, 10),
    weekEndKey: sunday.toISOString().slice(0, 10),
  };
}

export function getTokenUsageSnapshot(): TokenUsageSnapshot {
  const store = loadStore();
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const { weekStartKey, weekEndKey } = getCurrentWeekBounds(now);
  const monthKey = todayKey.slice(0, 7);

  const today = store.byDay[todayKey] || {
    calls: 0,
    promptTokens: 0,
    outputTokens: 0,
    thoughtsTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
  };

  let weekCalls = 0;
  let weekTokens = 0;
  let weekCost = 0;
  let monthCalls = 0;
  let monthTokens = 0;
  let monthCost = 0;
  let allCalls = 0;
  let allTokens = 0;
  let allCost = 0;

  for (const [day, stats] of Object.entries(store.byDay)) {
    allCalls += stats.calls;
    allTokens += stats.totalTokens;
    allCost += stats.estimatedCostUsd;
    if (day >= weekStartKey && day <= weekEndKey) {
      weekCalls += stats.calls;
      weekTokens += stats.totalTokens;
      weekCost += stats.estimatedCostUsd;
    }
    if (day.startsWith(monthKey)) {
      monthCalls += stats.calls;
      monthTokens += stats.totalTokens;
      monthCost += stats.estimatedCostUsd;
    }
  }

  const dailyLimit = store.budget.dailyTokenLimit;
  const weeklyLimit = store.budget.weeklyTokenLimit;
  const monthlyLimit = store.budget.monthlyTokenLimit;
  const remainingToday = Math.max(0, dailyLimit - today.totalTokens);
  const remainingWeek = Math.max(0, weeklyLimit - weekTokens);
  const remainingMonth = Math.max(0, monthlyLimit - monthTokens);

  const byAction: ActionTokenSummary[] = Object.entries(store.byAction)
    .map(([actionKey, v]) => ({
      actionKey,
      actionLabel: v.actionLabel,
      calls: v.calls,
      promptTokens: v.promptTokens,
      outputTokens: v.outputTokens,
      thoughtsTokens: v.thoughtsTokens,
      totalTokens: v.totalTokens,
      avgTokensPerCall: v.calls > 0 ? Math.round(v.totalTokens / v.calls) : 0,
      lastTokens: v.lastTokens,
      estimatedCostUsd: Number(v.estimatedCostUsd.toFixed(5)),
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens);

  return {
    todayKey,
    weekStartKey,
    weekEndKey,
    monthKey,
    today,
    week: {
      calls: weekCalls,
      totalTokens: weekTokens,
      estimatedCostUsd: Number(weekCost.toFixed(5)),
    },
    month: {
      calls: monthCalls,
      totalTokens: monthTokens,
      estimatedCostUsd: Number(monthCost.toFixed(5)),
    },
    allTime: {
      calls: allCalls,
      totalTokens: allTokens,
      estimatedCostUsd: Number(allCost.toFixed(5)),
    },
    budget: {
      dailyTokenLimit: dailyLimit,
      weeklyTokenLimit: weeklyLimit,
      monthlyTokenLimit: monthlyLimit,
      remainingToday,
      remainingWeek,
      remainingMonth,
      percentUsedToday: Math.min(100, Number(((today.totalTokens / Math.max(1, dailyLimit)) * 100).toFixed(1))),
      percentUsedWeek: Math.min(100, Number(((weekTokens / Math.max(1, weeklyLimit)) * 100).toFixed(1))),
      percentUsedMonth: Math.min(100, Number(((monthTokens / Math.max(1, monthlyLimit)) * 100).toFixed(1))),
      quotaNote:
        'A API do Gemini não expõe endpoint público de saldo financeiro. O VagaPilot soma o usageMetadata exato de cada resposta contra suas cotas Diária, Semanal e Mensal configuráveis.',
    },
    byAction,
    estimates: ACTION_TOKEN_ESTIMATES,
    recentEvents: store.recentEvents,
  };
}

export class TokenBudgetExceededError extends Error {
  readonly period: 'daily' | 'weekly' | 'monthly';

  constructor(period: 'daily' | 'weekly' | 'monthly', label: string, limit: number) {
    super(
      `Cota ${label} de ${limit.toLocaleString('pt-BR')} tokens atingida. Aumente o limite no painel de tokens ou espere o próximo período.`
    );
    this.name = 'TokenBudgetExceededError';
    this.period = period;
  }
}

/** Call before a Gemini request: the limits set in the token panel stop the call, not only the chart. */
export function assertWithinTokenBudget(): void {
  const { today, week, month, budget } = getTokenUsageSnapshot();
  if (today.totalTokens >= budget.dailyTokenLimit) {
    throw new TokenBudgetExceededError('daily', 'diária', budget.dailyTokenLimit);
  }
  if (week.totalTokens >= budget.weeklyTokenLimit) {
    throw new TokenBudgetExceededError('weekly', 'semanal', budget.weeklyTokenLimit);
  }
  if (month.totalTokens >= budget.monthlyTokenLimit) {
    throw new TokenBudgetExceededError('monthly', 'mensal', budget.monthlyTokenLimit);
  }
}
