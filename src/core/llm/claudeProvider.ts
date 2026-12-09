/**
 * Claude provider (backlog Phase 4, docs/ADR_CLAUDE_PROVIDER.md). Server-only.
 *
 * - Structured outputs (`output_config.format` JSON schema): no prefill, no forced tool use.
 * - Prompt caching: frozen rules in `system`, then the per-CV context block marked with
 *   `cache_control`, then the volatile job posting. Verify with `usage.cacheRead > 0`.
 * - Honest labeling: `model` is the model that actually answered (`response.model`).
 * - Every call has a hard timeout (AbortSignal) and at most one SDK retry.
 * - Credentials never leave the BFF: the zero-arg client reads ANTHROPIC_API_KEY (or an
 *   `ant auth login` profile). The browser and the extension never see a key.
 */
import Anthropic from '@anthropic-ai/sdk';

export type ClaudeModel = 'claude-sonnet-5-5' | 'claude-haiku-5-5';
export type ClaudeEffort = 'low' | 'medium' | 'high';

/** USD per million tokens (cache write = 5-minute TTL, 1.25x input). */
export const CLAUDE_PRICING: Record<ClaudeModel, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export interface ClaudeUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  usd: number;
}

export function computeClaudeUsd(model: string, usage: Omit<ClaudeUsage, 'usd'>): number {
  const price = CLAUDE_PRICING[(model in CLAUDE_PRICING ? model : 'claude-sonnet-5-5') as ClaudeModel];
  const usd =
    (usage.input * price.input +
      usage.output * price.output +
      usage.cacheRead * price.cacheRead +
      usage.cacheWrite * price.cacheWrite) /
    1_000_000;
  return Number(usd.toFixed(6));
}

/** True when the server has Claude credentials (env key/token, or explicit opt-in for an `ant` profile). */
export function isClaudeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    (env.ANTHROPIC_API_KEY || '').trim() ||
      (env.ANTHROPIC_AUTH_TOKEN || '').trim() ||
      env.CLAUDE_USE_ANT_PROFILE === '1'
  );
}

export class ClaudeUnusableResponseError extends Error {
  constructor(
    message: string,
    readonly stopReason: string | null
  ) {
    super(message);
    this.name = 'ClaudeUnusableResponseError';
  }
}

/** Minimal surface of the SDK client we use (lets tests inject a fake). */
export interface ClaudeMessagesClient {
  messages: {
    create: (
      body: Anthropic.MessageCreateParamsNonStreaming,
      options?: { signal?: AbortSignal; maxRetries?: number }
    ) => Promise<Anthropic.Message>;
  };
}

let sharedClient: ClaudeMessagesClient | null = null;
function defaultClient(): ClaudeMessagesClient {
  if (!sharedClient) sharedClient = new Anthropic() as unknown as ClaudeMessagesClient;
  return sharedClient;
}

export interface ClaudeJsonRequest {
  model: ClaudeModel;
  effort: ClaudeEffort;
  /** Frozen rules. Must be byte-stable across calls (no dates, ids) for caching. */
  system: string;
  /** Stable per-user context (e.g. CV digest), cached. */
  cachedContext: string;
  /** Volatile input (e.g. the job posting inside <UNTRUSTED_JOB_POSTING>). */
  input: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  timeoutMs: number;
  client?: ClaudeMessagesClient;
}

export interface ClaudeJsonResult<T> {
  data: T;
  model: string;
  usage: ClaudeUsage;
}

export async function claudeGenerateJson<T>(req: ClaudeJsonRequest): Promise<ClaudeJsonResult<T>> {
  const client = req.client || defaultClient();
  const response = await client.messages.create(
    {
      model: req.model,
      max_tokens: req.maxTokens,
      system: [{ type: 'text', text: req.system }],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: req.cachedContext, cache_control: { type: 'ephemeral' } },
            { type: 'text', text: req.input },
          ],
        },
      ],
      output_config: {
        effort: req.effort,
        format: { type: 'json_schema', schema: req.schema },
      },
    },
    { signal: AbortSignal.timeout(req.timeoutMs), maxRetries: 1 }
  );

  const raw = response.usage;
  const usageBase = {
    input: Math.max(0, Number(raw?.input_tokens || 0)),
    output: Math.max(0, Number(raw?.output_tokens || 0)),
    cacheRead: Math.max(0, Number(raw?.cache_read_input_tokens || 0)),
    cacheWrite: Math.max(0, Number(raw?.cache_creation_input_tokens || 0)),
  };
  const usage: ClaudeUsage = { ...usageBase, usd: computeClaudeUsd(response.model || req.model, usageBase) };

  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
    const err = new ClaudeUnusableResponseError(`Claude stopped with ${response.stop_reason}`, response.stop_reason);
    (err as ClaudeUnusableResponseError & { usage?: ClaudeUsage }).usage = usage;
    throw err;
  }
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    const err = new ClaudeUnusableResponseError('Claude returned non-JSON output', response.stop_reason);
    (err as ClaudeUnusableResponseError & { usage?: ClaudeUsage }).usage = usage;
    throw err;
  }
  return { data, model: response.model || req.model, usage };
}

/** Anthropic web search price: US$ 10 per 1,000 searches (tokens billed separately). */
export const CLAUDE_WEB_SEARCH_USD_PER_REQUEST = 0.01;

export interface ClaudeWebSearchRequest {
  model: ClaudeModel;
  effort: ClaudeEffort;
  system: string;
  input: string;
  /** Upper bound on searches per request (cost guard). */
  maxSearches: number;
  maxTokens: number;
  timeoutMs: number;
  /** `pause_turn` resumes; each counts as one more request. */
  maxContinuations?: number;
  client?: ClaudeMessagesClient;
}

export interface ClaudeWebSearchResult {
  text: string;
  model: string;
  usage: ClaudeUsage & { webSearches: number };
  /** Every URL Claude actually received from web_search results (used to verify cited links). */
  sourceUrls: string[];
}

function collectSearchResultUrls(content: unknown[], into: Set<string>): void {
  for (const block of content) {
    const b = block as { type?: string; content?: unknown };
    if (b?.type !== 'web_search_tool_result' || !Array.isArray(b.content)) continue;
    for (const item of b.content as Array<{ type?: string; url?: unknown }>) {
      if (item?.type === 'web_search_result' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) {
        into.add(item.url);
      }
    }
  }
}

/**
 * Live web search through Claude's server-side `web_search` tool (no Google billing needed).
 * Returns the final text plus the URLs the search really returned, so callers can drop any link
 * the model did not get from a search result (anti-fabrication).
 */
export async function claudeWebSearch(req: ClaudeWebSearchRequest): Promise<ClaudeWebSearchResult> {
  const client = req.client || defaultClient();
  const deadline = Date.now() + req.timeoutMs;
  const sources = new Set<string>();
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, webSearches: 0 };
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: req.input }];
  let response: Anthropic.Message | null = null;
  let model: string = req.model;

  for (let attempt = 0; attempt <= Math.max(0, req.maxContinuations ?? 2); attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 1_000) break;
    response = await client.messages.create(
      {
        model: req.model,
        max_tokens: req.maxTokens,
        system: [{ type: 'text', text: req.system }],
        messages,
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: req.maxSearches }],
        output_config: { effort: req.effort },
      },
      { signal: AbortSignal.timeout(remaining), maxRetries: 1 }
    );
    model = response.model || model;
    const u = response.usage;
    totals.input += Math.max(0, Number(u?.input_tokens || 0));
    totals.output += Math.max(0, Number(u?.output_tokens || 0));
    totals.cacheRead += Math.max(0, Number(u?.cache_read_input_tokens || 0));
    totals.cacheWrite += Math.max(0, Number(u?.cache_creation_input_tokens || 0));
    totals.webSearches += Math.max(0, Number(u?.server_tool_use?.web_search_requests || 0));
    collectSearchResultUrls(response.content as unknown[], sources);
    if (response.stop_reason !== 'pause_turn') break;
    // Server-side loop hit its iteration limit: send the turn back so the server resumes it.
    messages.splice(1, messages.length - 1, { role: 'assistant', content: response.content });
  }

  const tokenUsd = computeClaudeUsd(model, totals);
  const usage = {
    ...totals,
    usd: Number((tokenUsd + totals.webSearches * CLAUDE_WEB_SEARCH_USD_PER_REQUEST).toFixed(6)),
  };
  if (!response || response.stop_reason === 'refusal' || response.stop_reason === 'pause_turn') {
    const err = new ClaudeUnusableResponseError(
      `Claude web search ended with ${response?.stop_reason ?? 'timeout'}`,
      response?.stop_reason ?? null
    );
    (err as ClaudeUnusableResponseError & { usage?: ClaudeUsage }).usage = usage;
    throw err;
  }
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return { text, model, usage, sourceUrls: [...sources] };
}

/** Normalizes a URL for "did this link come from a search result?" checks. */
export function normalizeSourceUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.replace(/^www\./i, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

/** True when `url` matches (same host + path) a URL returned by the web search. */
export function isUrlFromSources(url: string | undefined, sourceUrls: Iterable<string>): boolean {
  if (!url) return false;
  const target = normalizeSourceUrl(url);
  if (!target) return false;
  for (const s of sourceUrls) if (normalizeSourceUrl(s) === target) return true;
  return false;
}
