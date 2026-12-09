# ADR — Claude as a second LLM provider in VagaPilot (v4.6.0)

- **Status:** Implemented for `match.deep` (2026-12-08), opt-in. Enable with `LLM_PROVIDER_MATCH=claude` in `.env` plus credentials (`ant auth login` or `ANTHROPIC_API_KEY`). Default stays Gemini until the eval in §7.3 runs. Monthly cap: `CLAUDE_MONTHLY_USD_CAP` (default US$ 5; env wins over the UI value). Other routes (`tailor`, …) are not migrated yet.
- **Update (2026-12-09, v4.5.1):** live web search can run on Claude (`web_search_20260209`, Sonnet 5.5) for Explorar Vagas, the LinkedIn organic hunter and the 07:00 posts step. Per-feature choice + auto-fallback are saved from the UI (`data/llm-preferences.json`); links not returned by the search are dropped. Measured: ~US$ 0.13 per query (5 searches), ~23 s.
- **Context:** Everything was built on Gemini (`@google/genai`), with Gemini types leaking into `server.ts` (`Type`, `ThinkingLevel`, `generateWithRetry`, `recordGeminiUsage`). Cris wants Claude for match analysis (Sonnet), Claude token tracking, and cost control ("tokens first").

## 1. Access & credentials (important)

- The **Claude Pro** plan (claude.ai) does **not** include API access. The API is billed per token on a separate **Claude Console** account.
- Local dev (Cris's Windows box): **`ant auth login`** (browser sign-in to the Console, no key on disk). The SDK's zero-arg client picks it up. Alternative: `ANTHROPIC_API_KEY` in `.env` (git-ignored).
- **Workload Identity Federation** (the Console banner) only applies when VagaPilot runs inside a cloud/CI identity provider (GCP Cloud Run, AWS, Azure, GitHub Actions). Not applicable locally; revisit at hosted launch.
- Credentials live **only on the BFF**. The extension and SPA never see a key (same as today's Gemini BYOK header, which should be removed for Claude).

## 2. Provider abstraction

```ts
// src/core/llm/provider.ts (server-only)
export type LlmRoute = 'match.deep' | 'match.fast' | 'tailor' | 'cover' | 'autofill' | 'extract' | 'chat';
export interface JsonRequest<T> {
  route: LlmRoute;
  system: string;            // stable rules (cacheable)
  stableContext?: string;    // e.g. CV digest (cacheable per user)
  input: string;             // volatile: job text inside <UNTRUSTED_JOB_POSTING>
  schema: JsonSchema;        // one schema format, translated per provider
  timeoutMs: number;         // AbortSignal.timeout
}
export interface LlmResult<T> {
  data: T;
  provider: 'gemini' | 'claude' | 'local';
  model: string;             // the model that ACTUALLY answered (honest labeling)
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; usd: number };
}
export interface LlmProvider { generateJson<T>(req: JsonRequest<T>): Promise<LlmResult<T>> }
```

- `GeminiProvider` wraps today's `generateWithRetry` (schema translated to `Type.*`).
- `ClaudeProvider` uses `@anthropic-ai/sdk` with **structured outputs** (`output_config.format` JSON schema) — no prefill, no forced tool use.
- `routeTable` decides provider + model + effort per route, with an ordered failover chain: `claude → gemini → deterministic local`. Every hop is reported in `LlmResult.model` (the v4.5.0 fix for silent fallbacks generalizes here).

## 3. Model per route (proposal — Cris decides cost/quality)

| Route | Default | Why |
|---|---|---|
| `match.deep` | `claude-sonnet-5-5`, effort `medium` | Cris asked for Sonnet in match analysis; extraction + rating needs judgment. |
| `tailor` | `claude-sonnet-5-5`, effort `medium` | Truth-locked rewriting; guarded deterministically after (`tailorGuards.ts`). |
| `match.fast`, `extract`, `autofill` | Gemini flash-lite (free tier) | High volume, low judgment; keeps Claude spend near zero. Option: `claude-haiku-5-5` ($0.10/$0.50 per MTok) if Gemini quality/limits hurt. |
| `cover`, `chat` | Gemini (free) until measured | Low stakes. |

Notes: Sonnet 5.5 cannot fully disable thinking; control cost with `output_config.effort` (`low`/`medium`). Add the server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`).

## 4. Cost model (rough, before measurement)

One deep match ≈ 6K input tokens (rules + CV digest + JD) and ≈ 2.5K output.
- Sonnet 5.5 ($2 in / $10 out per MTok): ≈ **US$ 0.037** per match; with prompt caching of rules + CV prefix (cache reads $0.10/MTok) ≈ **US$ 0.03**.
- 100 deep matches/month ≈ **US$ 3–4**. Haiku 5.5 for the same ≈ US$ 0.2.
- The v4.5.0 fixes already cut repeat spend: content-fingerprint cache (no re-analysis on Sync), PT=EN canonical CV (one analysis per job, not two).

## 5. Prompt caching layout (Claude)

`system` = frozen rules (byte-stable, no dates) → `stableContext` = CV digest (stable per CV fingerprint) with `cache_control` → `input` = job posting. Verify with `usage.cache_read_input_tokens` > 0 on the second job analyzed.

## 6. Budget guard & telemetry

- Extend `tokenTracker.ts` from Gemini-only to `{ provider, model, usage, usd }` entries; `TokenUsageWidget` shows Claude vs Gemini spend.
- Hard monthly **USD cap** (default US$ 5): when reached, Claude routes fail over to Gemini and the UI shows "Limite mensal do Claude atingido — usando Gemini" with a 1-click "Ajustar limite".
- Set a matching spend limit in the Console as a second, server-independent guard.

## 7. Rollout

1. Extract `GeminiProvider` behind the interface (no behavior change, tests green).
2. Add `ClaudeProvider` + route table, flag `LLM_PROVIDER_MATCH=claude` (default `gemini`).
3. Build a small eval: 15 real JDs × Cris's CV with hand-labeled critical gaps; compare Gemini vs Sonnet on accuracy and cost before switching the default.
4. Switch `match.deep` default only if the eval wins.

## Alternatives considered

- **`claude -p` (Claude Code + Pro subscription) as a local provider:** works for personal automation (e.g. the 23:00 interview sync) but is not a product backend and does not scale to other users. Kept as an option for scheduled personal jobs only.
- **Replace Gemini entirely:** rejected for now — the Gemini free tier covers high-volume routes at zero cost.
</content>
