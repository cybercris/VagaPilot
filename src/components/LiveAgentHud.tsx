import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bug,
  Check,
  Copy,
  Eye,
  Loader2,
  Radio,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { WorkspaceTab } from './TopNav';
import { getStoredByokGeminiKey } from '../core/geminiService';

interface LiveActionTiming {
  url: string;
  method: string;
  status: number;
  durationMs: number;
  at: string;
}

interface LiveAgentFinding {
  id: string;
  agent: 'qa' | 'ux' | 'perf';
  severity: 'P0' | 'P1' | 'P2';
  tab: string;
  viewport: string;
  latencyMs?: number;
  title: string;
  evidence: string;
  suspectedFile?: string;
  suggestedFix: string;
  occurrences: number;
  lastSeenAt: string;
}

interface LiveAgentHudProps {
  activeTab: WorkspaceTab;
  locale: 'pt-BR' | 'en';
}

/**
 * In-Screen Live QA + UX Agent HUD (`?qa-live=1` or `?dev=1`).
 * Passively collects real action latencies (`fetch`), HTTP >= 400 errors, console exceptions,
 * and live DOM A11y/overflow metrics; captures a live screenshot via html2canvas on demand;
 * streams QA (0ms) + UX Vision Critic findings back inside the screen over SSE (`/api/agents/stream`).
 */
export function LiveAgentHud({ activeTab, locale }: LiveAgentHudProps) {
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [findings, setFindings] = useState<LiveAgentFinding[]>([]);
  const [timings, setTimings] = useState<LiveActionTiming[]>([]);
  const [filterSev, setFilterSev] = useState<'ALL' | 'P0' | 'P1' | 'P2'>('ALL');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const consoleErrorsRef = useRef<string[]>([]);
  const failedRequestsRef = useRef<LiveActionTiming[]>([]);
  const timingsRef = useRef<LiveActionTiming[]>([]);

  // 1. Passive Runtime Telemetry Interceptor (fetch timings + >=400 errors + console.error)
  useEffect(() => {
    const origFetch = window.fetch.bind(window);
    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      // Do not instrument the HUD's own endpoints
      if (url.includes('/api/agents/')) {
        return origFetch(input, init);
      }
      const method = (init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET') || 'GET').toUpperCase();
      const t0 = performance.now();
      try {
        const res = await origFetch(input, init);
        const durationMs = Math.round(performance.now() - t0);
        if (url.includes('/api/')) {
          const entry: LiveActionTiming = {
            url: url.replace(window.location.origin, ''),
            method,
            status: res.status,
            durationMs,
            at: new Date().toISOString(),
          };
          timingsRef.current = [entry, ...timingsRef.current].slice(0, 15);
          setTimings([...timingsRef.current]);
          if (res.status >= 400) {
            failedRequestsRef.current = [entry, ...failedRequestsRef.current].slice(0, 10);
          }
        }
        return res;
      } catch (err) {
        const durationMs = Math.round(performance.now() - t0);
        if (url.includes('/api/')) {
          const entry: LiveActionTiming = {
            url: url.replace(window.location.origin, ''),
            method,
            status: 0,
            durationMs,
            at: new Date().toISOString(),
          };
          failedRequestsRef.current = [entry, ...failedRequestsRef.current].slice(0, 10);
          timingsRef.current = [entry, ...timingsRef.current].slice(0, 15);
          setTimings([...timingsRef.current]);
        }
        throw err;
      }
    };
    window.fetch = wrappedFetch;

    const origConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      const msg = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : String(a))).join(' ');
      if (msg && !/websocket|ws:\/\//i.test(msg)) {
        consoleErrorsRef.current = [msg.slice(0, 240), ...consoleErrorsRef.current].slice(0, 10);
      }
      origConsoleError(...args);
    };

    const onWinError = (ev: ErrorEvent) => {
      if (ev.message) {
        consoleErrorsRef.current = [ev.message.slice(0, 240), ...consoleErrorsRef.current].slice(0, 10);
      }
    };
    window.addEventListener('error', onWinError);

    return () => {
      window.fetch = origFetch;
      console.error = origConsoleError;
      window.removeEventListener('error', onWinError);
    };
  }, []);

  // 2. Real-time Server-Sent Events (SSE) subscription for live QA + UX streaming
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/agents/stream');
      es.onopen = () => setConnected(true);
      es.onerror = () => setConnected(false);
      es.addEventListener('snapshot', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { findings?: LiveAgentFinding[] };
          if (Array.isArray(data.findings)) setFindings(data.findings);
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('qa_findings', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { findings?: LiveAgentFinding[]; added?: number };
          if (Array.isArray(data.findings)) setFindings(data.findings);
          setStatusMsg(`QA (0ms) concluído (${data.added ?? 0} achados). Aguardando UX Vision...`);
        } catch {
          // Ignore
        }
      });
      es.addEventListener('ux_findings', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            findings?: LiveAgentFinding[];
            uxScore?: number;
            summary?: string;
            error?: string;
          };
          if (Array.isArray(data.findings)) setFindings(data.findings);
          setAuditing(false);
          setStatusMsg(
            data.error
              ? `QA salvo · UX Vision indisponível: ${data.error}`
              : `UX Vision concluído (${data.uxScore ?? '--'}/100): ${data.summary || 'achados atualizados'}`
          );
        } catch {
          setAuditing(false);
        }
      });
    } catch {
      setConnected(false);
    }

    return () => {
      if (es) es.close();
    };
  }, []);

  const collectDomChecks = () => {
    const horizontalOverflowPx = Math.max(
      0,
      Math.round(document.documentElement.scrollWidth - window.innerWidth)
    );
    const clippedNavButtons: string[] = [];
    const nav = document.querySelector('nav[aria-label="Main workspaces"]');
    if (nav) {
      const navRect = nav.getBoundingClientRect();
      nav.querySelectorAll('button').forEach((btn) => {
        const r = btn.getBoundingClientRect();
        if (r.width > 0 && (r.right > navRect.right + 4 || r.left < navRect.left - 4)) {
          clippedNavButtons.push((btn.textContent || '').replace(/\s+/g, ' ').trim());
        }
      });
    }
    const missingH1 = !Array.from(document.querySelectorAll('h1')).some((h) => {
      const r = h.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    let unlabeledButtonsCount = 0;
    document.querySelectorAll('button').forEach((btn) => {
      if (btn.closest('[data-live-agent-hud="true"]')) return;
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const txt = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
      if (!txt && !aria) unlabeledButtonsCount += 1;
    });
    const alertNodes = Array.from(document.querySelectorAll('[role="alert"]')).filter(
      (n) => !n.closest('[data-live-agent-hud="true"]')
    );
    const visibleErrorBanners = alertNodes
      .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 4);
    const deadEndAlerts = alertNodes
      .filter((n) => {
        const hasActionInside = Boolean(n.querySelector('button, a[href]'));
        const parentHasAction = Boolean(n.parentElement?.querySelector('button, a[href]'));
        return !hasActionInside && !parentHasAction;
      })
      .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 3);

    return {
      horizontalOverflowPx,
      clippedNavButtons,
      missingH1,
      unlabeledButtonsCount,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      visibleErrorBanners,
      deadEndAlerts,
    };
  };

  const handleRunLiveInspect = async (includeVisionUx: boolean) => {
    setAuditing(true);
    setStatusMsg(includeVisionUx ? 'Capturando print e disparando QA + UX Vision...' : 'Rodando QA determinístico (0ms)...');
    let screenshotBase64: string | undefined;

    if (includeVisionUx) {
      try {
        const html2canvas = (await import('html2canvas')).default;
        const canvas = await html2canvas(document.body, {
          useCORS: true,
          scale: 0.75,
          logging: false,
          ignoreElements: (el) => el.getAttribute?.('data-live-agent-hud') === 'true',
          windowWidth: window.innerWidth,
          windowHeight: window.innerHeight,
          height: window.innerHeight,
          width: window.innerWidth,
          scrollY: -window.scrollY,
        });
        screenshotBase64 = canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
      } catch {
        screenshotBase64 = undefined;
      }
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const byok = getStoredByokGeminiKey();
    if (byok) headers['X-Gemini-Api-Key'] = byok;

    try {
      const res = await fetch('/api/agents/live-inspect', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tab: activeTab,
          url: window.location.href,
          locale,
          consoleErrors: consoleErrorsRef.current,
          failedRequests: failedRequestsRef.current,
          actionTimings: timingsRef.current,
          domChecks: collectDomChecks(),
          screenshotBase64,
          includeVisionUx,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data?.error || `Falha HTTP ${res.status}`);
        setAuditing(false);
        return;
      }
      if (!includeVisionUx) {
        setStatusMsg(`QA (0ms) finalizado: ${data.qaFindingsCount ?? 0} achados nesta tela.`);
        setAuditing(false);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Erro ao acionar agentes.');
      setAuditing(false);
    }
  };

  const handleClearFindings = async () => {
    await fetch('/api/agents/live-findings', { method: 'DELETE' }).catch(() => undefined);
    setFindings([]);
    consoleErrorsRef.current = [];
    failedRequestsRef.current = [];
    setStatusMsg('Achados limpos.');
  };

  const handleCopyFixPrompt = async () => {
    const prompt = [
      'Corrija os seguintes achados coletados ao vivo pelo HUD QA + UX no VagaPilot:',
      ...findings.map(
        (f) =>
          `- [${f.severity}][${f.agent.toUpperCase()}][aba:${f.tab}] ${f.title} (${f.suspectedFile || 'app'}) — Evidência: ${f.evidence} | Sugestão: ${f.suggestedFix}`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const [dockSide, setDockSide] = useState<'right' | 'left'>('right');
  const p0 = findings.filter((f) => f.severity === 'P0').length;
  const p1 = findings.filter((f) => f.severity === 'P1').length;
  const p2 = findings.filter((f) => f.severity === 'P2').length;
  const visibleFindings = filterSev === 'ALL' ? findings : findings.filter((f) => f.severity === filterSev);

  return (
    <div
      data-live-agent-hud="true"
      data-testid="live-agent-hud"
      className={`no-print fixed bottom-4 ${dockSide === 'right' ? 'right-4' : 'left-4'} z-50`}
    >
      {!open ? (
        <button
          type="button"
          data-testid="live-agent-hud-toggle"
          onClick={() => setOpen(true)}
          className="h-10 px-3.5 rounded-full border border-emerald-500/50 bg-zinc-950/95 text-zinc-100 shadow-2xl hover:border-emerald-400 flex items-center gap-2 text-xs font-semibold transition-all"
        >
          <Radio className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400 animate-pulse' : 'text-zinc-500'}`} />
          <span>QA + UX Live</span>
          {(p0 > 0 || p1 > 0) && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[10px]">
              {p0} P0 · {p1} P1
            </span>
          )}
        </button>
      ) : (
        <div
          data-testid="live-agent-hud-panel"
          className="w-[380px] max-w-[calc(100vw-2rem)] max-h-[82vh] rounded-2xl border border-zinc-700 bg-zinc-950/98 text-zinc-100 shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 bg-zinc-900/80">
            <div className="flex items-center gap-2 min-w-0">
              <Radio className={`w-4 h-4 shrink-0 ${connected ? 'text-emerald-400 animate-pulse' : 'text-amber-400'}`} />
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-tight truncate">
                  QA + UX Live na Tela
                </p>
                <p className="text-[10px] text-zinc-400 font-mono truncate">
                  aba: {activeTab} · SSE {connected ? 'online' : 'reconectando'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDockSide((s) => (s === 'right' ? 'left' : 'right'))}
                title="Alternar lado do painel (Esquerda / Direita)"
                className="px-1.5 py-0.5 rounded border border-zinc-700 hover:bg-zinc-800 text-[10px] font-mono text-zinc-300"
              >
                {dockSide === 'right' ? '← Esq' : 'Dir →'}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar HUD QA + UX"
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="p-3 border-b border-zinc-800 space-y-2 bg-zinc-950">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="live-hud-inspect-full-btn"
                disabled={auditing}
                onClick={() => handleRunLiveInspect(true)}
                className="h-8 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-[11px] font-bold flex items-center justify-center gap-1.5"
              >
                {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                <span>Auditar QA + UX</span>
              </button>
              <button
                type="button"
                data-testid="live-hud-inspect-qa-btn"
                disabled={auditing}
                onClick={() => handleRunLiveInspect(false)}
                className="h-8 px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-zinc-200 text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Bug className="w-3.5 h-3.5 text-amber-400" />
                <span>QA Rápido (0 tok)</span>
              </button>
            </div>
            {statusMsg && (
              <p className="text-[10px] text-emerald-300/90 leading-snug">{statusMsg}</p>
            )}
          </div>

          {/* Live Action Latency Strip */}
          {timings.length > 0 && (
            <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-900/40 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                <Activity className="w-3 h-3 text-emerald-400" />
                <span>Latência Recente das Ações</span>
              </div>
              <div className="space-y-0.5 max-h-20 overflow-y-auto font-mono text-[10px]">
                {timings.slice(0, 4).map((t, idx) => (
                  <div key={`${t.at}-${idx}`} className="flex items-center justify-between gap-2">
                    <span className="truncate text-zinc-300">
                      {t.method} {t.url}
                    </span>
                    <span
                      className={`shrink-0 ${
                        t.status >= 400 || t.status === 0
                          ? 'text-rose-400 font-bold'
                          : t.durationMs >= 5000
                            ? 'text-amber-400 font-semibold'
                            : 'text-emerald-400'
                      }`}
                    >
                      {t.status} · {t.durationMs}ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Severity Filters */}
          <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-1 text-[10px]">
            <div className="flex items-center gap-1">
              {(['ALL', 'P0', 'P1', 'P2'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setFilterSev(sev)}
                  className={`px-2 py-0.5 rounded font-mono font-semibold ${
                    filterSev === sev
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sev === 'ALL'
                    ? `Todos (${findings.length})`
                    : `${sev} (${sev === 'P0' ? p0 : sev === 'P1' ? p1 : p2})`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyFixPrompt}
                disabled={findings.length === 0}
                title="Copiar prompt pronto para o Antigravity corrigir"
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-emerald-400 disabled:opacity-40"
              >
                {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleClearFindings}
                title="Limpar achados"
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Streamed Findings Feed */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {visibleFindings.length === 0 ? (
              <div className="text-center py-6 space-y-1.5 text-zinc-500 text-xs">
                <Sparkles className="w-5 h-5 mx-auto text-emerald-500/60" />
                <p>Nenhum achado registrado ainda.</p>
                <p className="text-[10px]">
                  Clique em <strong>Auditar QA + UX</strong> acima para analisar esta tela ao vivo.
                </p>
              </div>
            ) : (
              visibleFindings.map((f) => (
                <div
                  key={f.id}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 space-y-1 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${
                          f.severity === 'P0'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : f.severity === 'P1'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        }`}
                      >
                        {f.severity}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[9px] uppercase">
                        {f.agent}
                      </span>
                      <span className="text-[9px] text-zinc-500 font-mono">{f.tab}</span>
                    </div>
                    {f.occurrences > 1 && (
                      <span className="text-[9px] font-mono text-zinc-400">×{f.occurrences}</span>
                    )}
                  </div>
                  <p className="font-semibold text-zinc-100 leading-snug">{f.title}</p>
                  <p className="text-[10px] text-zinc-400 leading-snug break-words">{f.evidence}</p>
                  <p className="text-[10px] text-emerald-300/90 leading-snug">
                    → {f.suggestedFix}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
