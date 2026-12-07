import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type LiveAgentKind = 'qa' | 'ux' | 'perf';
export type LiveSeverity = 'P0' | 'P1' | 'P2';

export interface LiveActionTiming {
  url: string;
  method: string;
  status: number;
  durationMs: number;
  at: string;
}

export interface LiveDomChecks {
  horizontalOverflowPx: number;
  clippedNavButtons: string[];
  missingH1: boolean;
  unlabeledButtonsCount: number;
  viewportWidth: number;
  viewportHeight: number;
  visibleErrorBanners: string[];
  deadEndAlerts?: string[];
}

export interface LiveInspectPayload {
  tab: string;
  url: string;
  locale?: string;
  consoleErrors?: string[];
  failedRequests?: LiveActionTiming[];
  actionTimings?: LiveActionTiming[];
  domChecks?: LiveDomChecks;
  screenshotBase64?: string;
  includeVisionUx?: boolean;
}

export interface LiveAgentFinding {
  id: string;
  agent: LiveAgentKind;
  severity: LiveSeverity;
  tab: string;
  viewport: string;
  latencyMs?: number;
  title: string;
  evidence: string;
  suspectedFile?: string;
  suggestedFix: string;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface LiveFindingsStore {
  updatedAt: string;
  findings: LiveAgentFinding[];
}

const FINDINGS_FILE = path.resolve(process.cwd(), 'data', 'live-findings.json');

export function computeFindingId(agent: LiveAgentKind, tab: string, title: string): string {
  return createHash('sha256')
    .update(`${agent}::${tab.toLowerCase()}::${title.toLowerCase().trim()}`)
    .digest('hex')
    .slice(0, 12);
}

const TAB_TO_FILE_HINT: Record<string, string> = {
  explore: 'src/components/ExploreJobs.tsx',
  'email-apply': 'src/components/LinkedInEmailApply.tsx',
  resume: 'src/components/ResumeStudio.tsx',
  tracker: 'src/components/JobTracker.tsx',
  copilot: 'src/components/CopilotWorkspace.tsx',
  interview: 'src/components/MockInterview.tsx',
  qa: 'src/components/QaReportViewer.tsx',
  settings: 'src/components/SettingsLgpd.tsx',
};

/**
 * 0ms, 0-token deterministic QA & Performance Agent.
 * Inspects real runtime telemetry from the Live Browser screen and produces structured P0/P1/P2 findings.
 */
export function runDeterministicLiveQaChecks(payload: LiveInspectPayload): LiveAgentFinding[] {
  const now = new Date().toISOString();
  const tab = String(payload.tab || 'unknown');
  const vp = payload.domChecks
    ? `${payload.domChecks.viewportWidth}x${payload.domChecks.viewportHeight}`
    : 'unknown';
  const fileHint = TAB_TO_FILE_HINT[tab] || 'src/App.tsx';
  const out: LiveAgentFinding[] = [];

  const push = (
    agent: LiveAgentKind,
    severity: LiveSeverity,
    title: string,
    evidence: string,
    suggestedFix: string,
    suspectedFile = fileHint,
    latencyMs?: number
  ) => {
    out.push({
      id: computeFindingId(agent, tab, title),
      agent,
      severity,
      tab,
      viewport: vp,
      latencyMs,
      title,
      evidence: evidence.slice(0, 320),
      suspectedFile,
      suggestedFix,
      occurrences: 1,
      firstSeenAt: now,
      lastSeenAt: now,
    });
  };

  // 1. Runtime console / uncaught JS exceptions
  for (const err of (payload.consoleErrors || []).slice(0, 5)) {
    push(
      'qa',
      'P0',
      'Erro de runtime no Console do navegador',
      err,
      'Inspecione o stack trace e trate o estado/exceção no componente antes de renderizar.'
    );
  }

  // 2. Failed HTTP requests (>= 400)
  for (const req of (payload.failedRequests || []).slice(0, 6)) {
    const sev: LiveSeverity = req.status >= 500 || req.status === 0 ? 'P0' : 'P1';
    push(
      'qa',
      sev,
      `Falha HTTP ${req.status} em ${req.method} ${req.url.replace(/^https?:\/\/[^/]+/, '')}`,
      `${req.method} ${req.url} retornou HTTP ${req.status} em ${req.durationMs}ms`,
      req.status >= 500
        ? 'Verifique failover de modelo/timeout em server.ts e garanta mensagem amigável em PT-BR na UI.'
        : 'Valide payload/autenticação da requisição antes do envio.',
      'server.ts',
      req.durationMs
    );
  }

  // 3. Slow actions / Performance bottlenecks
  for (const t of (payload.actionTimings || []).slice(0, 10)) {
    if (t.durationMs >= 15_000) {
      push(
        'perf',
        'P0',
        `Gargalo crítico de latência (${(t.durationMs / 1000).toFixed(1)}s) em ${t.url.replace(/^https?:\/\/[^/]+/, '')}`,
        `${t.method} ${t.url} levou ${t.durationMs}ms (HTTP ${t.status})`,
        'Adicione cache, AbortSignal.timeout mais curto, prévia determinística em 0ms ou fallback para modelo leve.',
        'server.ts',
        t.durationMs
      );
    } else if (t.durationMs >= 5_000) {
      push(
        'perf',
        'P1',
        `Ação lenta (${(t.durationMs / 1000).toFixed(1)}s) em ${t.url.replace(/^https?:\/\/[^/]+/, '')}`,
        `${t.method} ${t.url} levou ${t.durationMs}ms (HTTP ${t.status})`,
        'Exiba feedback progressivo/skeleton com tempo decorrido e otimize payload/cache do endpoint.',
        'server.ts',
        t.durationMs
      );
    }
  }

  // 4. Live DOM Layout, Clipping & WCAG A11y checks
  const dom = payload.domChecks;
  if (dom) {
    if (dom.horizontalOverflowPx > 4) {
      push(
        'qa',
        'P1',
        `Overflow horizontal detectado (+${dom.horizontalOverflowPx}px)`,
        `document.documentElement.scrollWidth excede viewport ${vp} em ${dom.horizontalOverflowPx}px`,
        'Adicione min-w-0, overflow-x-hidden ou flex-wrap no container raiz da aba.'
      );
    }
    if (dom.clippedNavButtons && dom.clippedNavButtons.length > 0) {
      push(
        'qa',
        'P1',
        `Abas cortadas na barra superior (${dom.clippedNavButtons.join(', ')})`,
        `Botões fora da área visível de <nav> em ${vp}: ${dom.clippedNavButtons.join(', ')}`,
        'Compacte controles da direita ou ajuste breakpoints em TopNav.tsx.',
        'src/components/TopNav.tsx'
      );
    }
    if (dom.missingH1) {
      push(
        'qa',
        'P2',
        'Aba sem título semântico <h1> (WCAG 2.2 AA)',
        `Nenhum elemento <h1> visível encontrado na aba "${tab}"`,
        'Adicione um <h1> visível com o título principal da seção para acessibilidade.'
      );
    }
    if (dom.unlabeledButtonsCount > 0) {
      push(
        'qa',
        'P2',
        `${dom.unlabeledButtonsCount} botão(ões) sem texto ou aria-label`,
        `Botões de ícone sem aria-label detectados na aba "${tab}"`,
        'Adicione aria-label descritivo em todos os botões que exibem apenas ícones.'
      );
    }
    for (const banner of (dom.visibleErrorBanners || []).slice(0, 3)) {
      if (/\b(high demand|quota exceeded|failed to fetch|unexpected server error)\b/i.test(banner)) {
        push(
          'ux',
          'P1',
          'Mensagem de erro técnica em inglês exposta na tela',
          banner,
          'Traduza o erro para PT-BR acionável (com causa clara e botão de retry/fallback).',
          'server.ts'
        );
      }
    }
    for (const deadEnd of (dom.deadEndAlerts || []).slice(0, 3)) {
      push(
        'ux',
        'P1',
        'Estado de bloqueio/erro sem saída (Dead-End UX sem CTA de recuperação)',
        deadEnd,
        'Adicione um botão de recuperação em 1 clique ao lado do alerta (ex.: "Enviar p/ Fila Expressa", "Usar parser local" ou "Tentar novamente").'
      );
    }
  }

  return out;
}

export function mergeDeduplicatedFindings(
  existing: LiveAgentFinding[],
  incoming: LiveAgentFinding[]
): LiveAgentFinding[] {
  const byId = new Map<string, LiveAgentFinding>();
  for (const item of existing) {
    byId.set(item.id, { ...item });
  }
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (prev) {
      byId.set(item.id, {
        ...prev,
        severity:
          item.severity === 'P0' || prev.severity === 'P0'
            ? 'P0'
            : item.severity === 'P1' || prev.severity === 'P1'
              ? 'P1'
              : 'P2',
        evidence: item.evidence || prev.evidence,
        latencyMs: item.latencyMs ?? prev.latencyMs,
        occurrences: prev.occurrences + 1,
        lastSeenAt: item.lastSeenAt,
      });
    } else {
      byId.set(item.id, { ...item });
    }
  }

  const order: Record<LiveSeverity, number> = { P0: 0, P1: 1, P2: 2 };
  return Array.from(byId.values())
    .sort((a, b) => order[a.severity] - order[b.severity] || b.lastSeenAt.localeCompare(a.lastSeenAt))
    .slice(0, 80);
}

export function loadLiveFindingsStore(): LiveFindingsStore {
  try {
    if (fs.existsSync(FINDINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FINDINGS_FILE, 'utf8')) as Partial<LiveFindingsStore>;
      return {
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        findings: Array.isArray(parsed.findings) ? parsed.findings : [],
      };
    }
  } catch {
    // Clean fallback
  }
  return { updatedAt: new Date().toISOString(), findings: [] };
}

export function saveLiveFindingsStore(findings: LiveAgentFinding[]): LiveFindingsStore {
  const store: LiveFindingsStore = {
    updatedAt: new Date().toISOString(),
    findings,
  };
  fs.mkdirSync(path.dirname(FINDINGS_FILE), { recursive: true });
  fs.writeFileSync(FINDINGS_FILE, JSON.stringify(store, null, 2), 'utf8');
  return store;
}

export function summarizeLiveFindings(findings: LiveAgentFinding[]) {
  return {
    total: findings.length,
    p0: findings.filter((f) => f.severity === 'P0').length,
    p1: findings.filter((f) => f.severity === 'P1').length,
    p2: findings.filter((f) => f.severity === 'P2').length,
  };
}
