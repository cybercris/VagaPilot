import React, { useEffect, useRef, useState } from 'react';
import { Coins, RefreshCw, RotateCcw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { TokenUsageSnapshot } from '../core/tokenTracker';
import { fetchTokenUsage, updateTokenBudgetApi } from '../core/geminiService';

interface TokenUsageWidgetProps {
  locale: 'pt-BR' | 'en';
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function barColor(pct: number): string {
  if (pct >= 85) return 'bg-rose-500';
  if (pct >= 60) return 'bg-amber-500';
  return 'bg-emerald-500';
}

interface QuotaRowProps {
  title: string;
  subtitle: string;
  spent: number;
  remaining: number;
  limit: number;
  pct: number;
  costUsd: number;
  isPt: boolean;
}

const QuotaRow: React.FC<QuotaRowProps> = ({
  title,
  subtitle,
  spent,
  remaining,
  limit,
  pct,
  costUsd,
  isPt,
}) => (
  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-2.5 space-y-1.5">
    <div className="flex items-center justify-between gap-2">
      <div>
        <span className="text-[11px] font-bold text-zinc-900 dark:text-zinc-100">{title}</span>
        <span className="ml-1.5 text-[10px] text-zinc-500">{subtitle}</span>
      </div>
      <span className="text-[10px] font-mono font-semibold text-zinc-600 dark:text-zinc-300">
        {pct.toFixed(1)}% {isPt ? 'usado' : 'used'}
      </span>
    </div>

    <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all ${barColor(pct)}`}
        style={{ width: `${Math.max(spent > 0 ? 2 : 0, Math.min(100, pct))}%` }}
      />
    </div>

    <div className="flex items-center justify-between gap-2 text-[10.5px]">
      <span className="text-zinc-600 dark:text-zinc-400">
        {isPt ? 'Gasto:' : 'Spent:'}{' '}
        <strong className="font-mono text-zinc-900 dark:text-zinc-100">{fmtTokens(spent)}</strong>
        <span className="text-zinc-400"> / {fmtTokens(limit)}</span>
      </span>
      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
        {isPt ? 'Restam:' : 'Left:'}{' '}
        <strong className="font-mono">{fmtTokens(remaining)}</strong>
        <span className="text-[9.5px] text-zinc-500 ml-1">(~US${costUsd.toFixed(4)})</span>
      </span>
    </div>
  </div>
);

export const TokenUsageWidget: React.FC<TokenUsageWidgetProps> = ({ locale }) => {
  const isPt = locale === 'pt-BR';
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<TokenUsageSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'usage' | 'estimates' | 'recent'>('usage');
  const [editingBudget, setEditingBudget] = useState(false);
  const [dailyInput, setDailyInput] = useState('1000000');
  const [weeklyInput, setWeeklyInput] = useState('5000000');
  const [monthlyInput, setMonthlyInput] = useState('15000000');
  const ref = useRef<HTMLDivElement>(null);
  const [savingProviders, setSavingProviders] = useState(false);
  const [providerError, setProviderError] = useState('');

  const saveProviders = async (patch: { deepAudit?: 'gemini' | 'claude'; webSearch?: 'gemini' | 'claude'; autoFallback?: boolean }) => {
    setSavingProviders(true);
    setProviderError('');
    try {
      const snap = (await updateTokenBudgetApi({ providers: patch })) as TokenUsageSnapshot;
      setData(snap);
    } catch {
      setProviderError(isPt ? 'Não foi possível salvar a escolha da IA.' : 'Could not save the AI choice.');
    } finally {
      setSavingProviders(false);
    }
  };

  const loadUsage = async () => {
    setLoading(true);
    try {
      const snap = (await fetchTokenUsage()) as TokenUsageSnapshot;
      setData(snap);
      setDailyInput(String(snap.budget.dailyTokenLimit));
      setWeeklyInput(String(snap.budget.weeklyTokenLimit));
      setMonthlyInput(String(snap.budget.monthlyTokenLimit));
    } catch {
      // Non-fatal if server offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsage();
    const onUpdated = () => {
      void loadUsage();
    };
    window.addEventListener('vagapilot:tokens-updated', onUpdated);
    return () => window.removeEventListener('vagapilot:tokens-updated', onUpdated);
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadUsage();
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const handleSaveBudget = async () => {
    const daily = Number(dailyInput.replace(/[^\d]/g, ''));
    const weekly = Number(weeklyInput.replace(/[^\d]/g, ''));
    const monthly = Number(monthlyInput.replace(/[^\d]/g, ''));
    if (daily < 10_000 || weekly < 25_000 || monthly < 50_000) return;
    try {
      const snap = (await updateTokenBudgetApi({
        dailyTokenLimit: daily,
        weeklyTokenLimit: weekly,
        monthlyTokenLimit: monthly,
      })) as TokenUsageSnapshot;
      setData(snap);
      setEditingBudget(false);
    } catch {
      // Ignore
    }
  };

  const handleReset = async () => {
    try {
      const snap = (await updateTokenBudgetApi({ resetStats: true })) as TokenUsageSnapshot;
      setData(snap);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-testid="token-usage-btn"
        title={
          isPt
            ? 'Orçamento de Tokens Gemini (Diário, Semanal e Mensal)'
            : 'Gemini Token Budget (Daily, Weekly & Monthly)'
        }
        className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 shrink-0 transition-colors"
      >
        <Coins className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className="font-mono text-[11px] tabular-nums">
          {data ? fmtTokens(data.today.totalTokens) : '0'}
        </span>
        <span className="hidden md:inline text-[10px] text-zinc-500 dark:text-zinc-400">
          {isPt ? 'hoje' : 'today'} · {data ? `${data.budget.percentUsedMonth.toFixed(0)}%` : '0%'} {isPt ? 'mês' : 'mo'}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[410px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl p-4 space-y-3 z-50">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-500" />
              <div>
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {isPt ? 'Orçamento de Tokens Gemini' : 'Gemini Token Budget'}
                </h3>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  {isPt
                    ? 'Visão completa: gasto vs. restante (Dia, Semana e Mês)'
                    : 'Full overview: spent vs. remaining (Day, Week & Month)'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void loadUsage()}
                className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                title={isPt ? 'Atualizar' : 'Refresh'}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setEditingBudget((v) => !v)}
                className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                title={isPt ? 'Configurar cotas' : 'Configure quotas'}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {data && (
            <>
              {/* 3 Clear GitHub-Copilot-Style Budget Bars: Daily, Weekly, Monthly */}
              <div className="space-y-2">
                <QuotaRow
                  title={isPt ? 'Diário' : 'Daily'}
                  subtitle={`(${data.todayKey})`}
                  spent={data.today.totalTokens}
                  remaining={data.budget.remainingToday}
                  limit={data.budget.dailyTokenLimit}
                  pct={data.budget.percentUsedToday}
                  costUsd={data.today.estimatedCostUsd}
                  isPt={isPt}
                />
                <QuotaRow
                  title={isPt ? 'Semanal' : 'Weekly'}
                  subtitle={`(${data.weekStartKey.slice(5)} → ${data.weekEndKey.slice(5)})`}
                  spent={data.week.totalTokens}
                  remaining={data.budget.remainingWeek}
                  limit={data.budget.weeklyTokenLimit}
                  pct={data.budget.percentUsedWeek}
                  costUsd={data.week.estimatedCostUsd}
                  isPt={isPt}
                />
                <QuotaRow
                  title={isPt ? 'Mensal' : 'Monthly'}
                  subtitle={`(${data.monthKey})`}
                  spent={data.month.totalTokens}
                  remaining={data.budget.remainingMonth}
                  limit={data.budget.monthlyTokenLimit}
                  pct={data.budget.percentUsedMonth}
                  costUsd={data.month.estimatedCostUsd}
                  isPt={isPt}
                />
              </div>

              {/* Phase 4: Claude monthly USD budget (only when the server has Claude credentials) */}
              {data.claude?.configured && (
                <div
                  data-testid="claude-budget-card"
                  className={`rounded-lg border p-2.5 space-y-1 ${
                    data.claude.capReached
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                    <span>Claude ({data.claude.monthKey})</span>
                    <span className="font-mono tabular-nums">
                      US$ {data.claude.monthUsd.toFixed(2)} / {data.claude.capUsd.toFixed(2)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full ${data.claude.capReached ? 'bg-amber-500' : 'bg-violet-500'}`}
                      style={{ width: `${Math.min(100, data.claude.capUsd > 0 ? (data.claude.monthUsd / data.claude.capUsd) * 100 : 100)}%` }}
                    />
                  </div>
                  <fieldset data-testid="llm-provider-picker" className="pt-1 space-y-1.5">
                    <legend className="text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                      {isPt ? 'Qual IA usar em cada função' : 'Which AI runs each feature'}
                    </legend>
                    {(
                      [
                        {
                          key: 'deepAudit' as const,
                          label: isPt ? 'Auditoria profunda' : 'Deep audit',
                        },
                        {
                          key: 'webSearch' as const,
                          label: isPt ? 'Busca na web (posts e vagas)' : 'Web search (posts & jobs)',
                        },
                      ]
                    ).map((row) => (
                      <label key={row.key} className="flex items-center justify-between gap-2 text-[10.5px] text-zinc-700 dark:text-zinc-300">
                        <span>{row.label}</span>
                        <select
                          data-testid={`provider-select-${row.key}`}
                          value={data.claude?.providers?.[row.key] ?? 'gemini'}
                          disabled={savingProviders}
                          onChange={(e) => void saveProviders({ [row.key]: e.target.value as 'gemini' | 'claude' })}
                          className="h-6 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1 text-[10.5px]"
                        >
                          <option value="gemini">{row.key === 'webSearch' ? 'Gemini (Google)' : 'Gemini'}</option>
                          <option value="claude">Claude Sonnet</option>
                        </select>
                      </label>
                    ))}
                    <label className="flex items-center gap-1.5 text-[10.5px] text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        data-testid="provider-auto-fallback"
                        checked={data.claude?.providers?.autoFallback ?? true}
                        disabled={savingProviders}
                        onChange={(e) => void saveProviders({ autoFallback: e.target.checked })}
                      />
                      {isPt
                        ? 'Se uma IA falhar por cota ou demora, tentar a outra'
                        : 'If one AI fails on quota or timeout, try the other'}
                    </label>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                      {isPt
                        ? `${data.claude.calls} chamada(s) ao Claude no mês · busca na web custa ~US$ 0,01 por pesquisa + tokens`
                        : `${data.claude.calls} Claude call(s) this month · web search costs ~US$ 0.01 per search + tokens`}
                    </p>
                    {providerError && (
                      <div role="alert" className="flex items-center justify-between gap-2 text-[10px] text-rose-700 dark:text-rose-300">
                        <span>{providerError}</span>
                        <button
                          type="button"
                          onClick={() => void loadUsage()}
                          className="h-6 px-2 rounded border border-rose-500/40 font-semibold"
                        >
                          {isPt ? 'Tentar de novo' : 'Retry'}
                        </button>
                      </div>
                    )}
                  </fieldset>
                  {data.claude.capReached && (
                    <div role="alert" className="flex items-center justify-between gap-2 text-[10px] text-amber-800 dark:text-amber-300">
                      <span>{isPt ? 'Limite mensal do Claude atingido — usando Gemini.' : 'Claude monthly cap reached — using Gemini.'}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = Math.min(500, Math.ceil((data.claude?.capUsd || 5) + 5));
                          try {
                            const snap = (await updateTokenBudgetApi({ claudeMonthlyCapUsd: next })) as TokenUsageSnapshot;
                            setData(snap);
                          } catch {
                            // keep current state; the card stays visible
                          }
                        }}
                        className="h-6 px-2 rounded bg-amber-500 text-zinc-950 font-semibold"
                      >
                        {isPt ? 'Ajustar limite (+US$ 5)' : 'Raise cap (+US$ 5)'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Optional Quota Editor */}
              {editingBudget && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                    {isPt ? 'Ajustar Limites de Cota (Tokens)' : 'Adjust Quota Limits (Tokens)'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="text-[10px] text-zinc-500 block">
                        {isPt ? 'Diário' : 'Daily'}
                      </label>
                      <input
                        type="number"
                        value={dailyInput}
                        onChange={(e) => setDailyInput(e.target.value)}
                        className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-[11px] font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-zinc-500 block">
                        {isPt ? 'Semanal' : 'Weekly'}
                      </label>
                      <input
                        type="number"
                        value={weeklyInput}
                        onChange={(e) => setWeeklyInput(e.target.value)}
                        className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-[11px] font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-zinc-500 block">
                        {isPt ? 'Mensal' : 'Monthly'}
                      </label>
                      <input
                        type="number"
                        value={monthlyInput}
                        onChange={(e) => setMonthlyInput(e.target.value)}
                        className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleReset()}
                      className="text-[11px] text-rose-500 hover:underline flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isPt ? 'Zerar histórico' : 'Reset stats'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveBudget()}
                      className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-semibold"
                    >
                      {isPt ? 'Salvar Cotas' : 'Save Quotas'}
                    </button>
                  </div>
                </div>
              )}

              {/* Sub-tabs */}
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 dark:bg-zinc-950 p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTab('usage')}
                  className={`py-1 rounded-md font-medium ${
                    tab === 'usage'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-zinc-500'
                  }`}
                >
                  {isPt ? 'Por Ação' : 'By Action'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('estimates')}
                  className={`py-1 rounded-md font-medium ${
                    tab === 'estimates'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-zinc-500'
                  }`}
                >
                  {isPt ? 'Estimativa' : 'Estimates'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('recent')}
                  className={`py-1 rounded-md font-medium ${
                    tab === 'recent'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-zinc-500'
                  }`}
                >
                  {isPt ? 'Recentes' : 'Recent'}
                </button>
              </div>

              {/* Tab Content */}
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                {tab === 'usage' &&
                  (data.byAction.length === 0 ? (
                    <p className="text-[11px] text-zinc-500 py-3 text-center">
                      {isPt
                        ? 'Nenhuma chamada IA registrada ainda. Veja "Estimativa" para consultar quanto cada ação consome.'
                        : 'No AI calls recorded yet. Check "Estimates" for expected token costs.'}
                    </p>
                  ) : (
                    data.byAction.map((a) => (
                      <div
                        key={a.actionKey}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                            {a.actionLabel}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {a.calls}x · {isPt ? 'média' : 'avg'}{' '}
                            <span className="font-mono">{fmtTokens(a.avgTokensPerCall)}</span> ·{' '}
                            {isPt ? 'última' : 'last'}{' '}
                            <span className="font-mono">{fmtTokens(a.lastTokens)}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {fmtTokens(a.totalTokens)}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            ~US${a.estimatedCostUsd.toFixed(4)}
                          </div>
                        </div>
                      </div>
                    ))
                  ))}

                {tab === 'estimates' &&
                  data.estimates.map((e) => (
                    <div
                      key={e.actionKey}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                          {e.actionLabel}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${
                            e.typicalTokens.startsWith('0')
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {e.typicalTokens}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500 leading-snug">
                        <span className="font-mono text-zinc-400">{e.model}</span> — {e.note}
                      </div>
                    </div>
                  ))}

                {tab === 'recent' &&
                  (data.recentEvents.length === 0 ? (
                    <p className="text-[11px] text-zinc-500 py-3 text-center">
                      {isPt ? 'Sem chamadas recentes.' : 'No recent calls.'}
                    </p>
                  ) : (
                    data.recentEvents.slice(0, 15).map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-zinc-800 dark:text-zinc-200 truncate">
                            {ev.actionLabel}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            in:{fmtTokens(ev.promptTokens)} · think:{fmtTokens(ev.thoughtsTokens)} · out:
                            {fmtTokens(ev.outputTokens)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] font-mono font-bold text-zinc-800 dark:text-zinc-100">
                            {fmtTokens(ev.totalTokens)}
                          </div>
                          <div className="text-[9px] text-zinc-500">
                            {ev.timestamp.slice(11, 19)}
                          </div>
                        </div>
                      </div>
                    ))
                  ))}
              </div>

              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug border-t border-zinc-200 dark:border-zinc-800 pt-2">
                {data.budget.quotaNote}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
