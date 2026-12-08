# VagaPilot — Backlog v4.5.x (triaged by Claude Code, 2026-12-08)

> Source: Cris's report of 2026-12-08 (OwlApply side-by-side comparison + real CV PDFs).
> Each item lists the **root cause found in code**, the fix, and the phase. Phases run in order.

## Phase 1 — Correctness & state (v4.5.0)

| # | Problem reported | Root cause (code) | Fix |
|---|---|---|---|
| P1 | Side panel loses state (e.g. "Reescrever currículo") after leaving Chrome / panel reload | `state.sessions` lives only in panel memory (`chromeExtensionSidepanel.ts` `saveCurrentSessionSnapshot`); a panel reload wipes it. Only the match scan cache is persisted. | Persist sessions in `chrome.storage.session` (survives panel reloads, cleared on browser restart), restore in `bootstrap()`. Tailored result is reused only while the CV fingerprint is unchanged; explicit "Gerar novamente" stays available. |
| P2 | Panel flickers / re-renders on every Chrome tab switch (OwlApply stays still) | `render()` always replaces `el.body.innerHTML`, re-binding listeners and resetting scroll, even when nothing changed. | Skip DOM replacement when the rendered HTML is identical; preserve scroll position when it does change. |
| P3 | Match analysis re-runs on a job already analyzed | Cache key is `normUrl::resumeId::locale`. Every Sync / re-import creates a new resume id → cache miss → new Gemini call. | Key the cache by a **CV content fingerprint** (skills + experiences + education), not the id. Editing the CV invalidates it on purpose. |
| P4 | Deep audit must be the default, with fallback to Flash | Default already `deep`, but when Hydrogen fails `generateWithRetry` silently answers with flash-lite and the result is **labeled and cached as `deep` for 7 days** (anti-theater violation; blocks a real deep audit later). | Report the model that actually answered. Fallback results are labeled `deep_fallback_fast`, cached only under the fast key, and the UI shows "Análise rápida (Deep indisponível)" with a 1-click "Tentar Deep de novo". |
| P5 | Rewrite CV says "no degree", skips Key Vault / Docker | `/api/ai/tailor-resume-honest` sends **only headline/summary/skills/experiences** — no education, no languages. The prompt also hard-codes "never add … Kubernetes" as an example (concrete-example leak, violates the global rule). Model may also drop skills (e.g. Docker). | Send education + languages. Remove concrete tech examples from prompts. Post-validate deterministically: final skills = every original skill (reordered), never fewer; additions only if literally present in the source CV text. Same example cleanup in the match prompt (EF Core / SQL Server / Key Vault examples). |
| P6 | PT-BR and EN CVs are the same but get different scores | The match digest is built from whichever CV is active; the translated copy has different wording → different prompt → different LLM ratings and a different cache entry. | Translated CVs get `sourceResumeId`. Matching always evaluates the **canonical (source) CV**; only the explanation language follows the UI locale. Legacy pairs are linked by same email + same companies. |
| P7 | "Preencher para mim!" shows even without a form | The sticky CTA is always rendered. Field detection runs only on match/fill, and SPA tab changes (Ashby `/application`) normalize to the same URL, so fields are never re-probed. | Silent field probe on every raw-URL change. CTA shows **"Sem formulário de candidatura"** (disabled) until real fields or repeaters are detected. |
| P8 | Daily crawler uses a sample CV when no profile snapshot exists | `scripts/daily-radar-crawler.ts` falls back to `createSampleSeniorFullStackResume()` — mock data, violates the zero-mock rule. | Fail with a clear PT-BR message asking to open Vagas do Dia once (which saves the snapshot). |
| P9 | CV content: add Azure (Blob Storage, Key Vault, Microsoft Entra ID) and Kubernetes (Docker) | Content task, decided by Cris: skills list **and** the NTT Data / XP deployment bullet. | Update the CV profile + regenerate PDFs; see §CV. |

## Phase 2 — Daily Radar ranking & infinite feed (v4.5.1, 0 tokens)

| # | Problem | Root cause | Fix |
|---|---|---|---|
| R1 | Off-stack jobs (e.g. PHP) rank high | `matchEstimate = matched / (matched+missing)` over a tiny skill sample; a JD mentioning only one known skill scores 100%. No primary-stack gate. Sort puts the freshness bucket **above** match. | Weighted relevance: title/role-family fit + primary-language gate (penalize/hide when the JD's primary language is absent from the CV) + skill coverage with a minimum sample size + seniority fit + freshness as a tie-breaker, not the first key. Explainable `rankReasons[]`. |
| R2 | Few jobs; want Tinder-like infinite feed | Crawler fetches 2 × 25 leads, keeps 25. | Paginated harvest (cursor) + "load more" when the queue drops below N; dedup across pages; still 0 LLM tokens. LLM (Gemini free tier / Claude later) only to re-rank the top-K on demand, budgeted. |

## Phase 3 — Side panel UI parity (v4.5.2)

| # | Problem | Fix |
|---|---|---|
| U1 | OwlApply follows Chrome zoom; fonts/layout better | Typography in `rem` from a 14px root (current base is 12px with 10–11px text), Inter with system fallback, 4px spacing scale, larger tap targets, consistent card hierarchy. Remove inline `font-size` styles from the generated HTML. |

## Phase 4 — Claude provider (v4.6.0)

See `docs/ADR_CLAUDE_PROVIDER.md`. Provider abstraction (Gemini | Claude), Claude disabled until Cris signs in with `ant auth login` (or sets `ANTHROPIC_API_KEY`), per-route model choice, prompt caching, token/cost tracking in the existing TokenUsageWidget, hard monthly budget.

## Phase 5 — Carried over from the handoff

- Migrate Antigravity automations (07:00 radar, 23:00 interview sync) → Windows Task Scheduler.
- v4.5.0 LinkedIn saved-posts triage (renumbered to follow the phases above).
- Coverage gaps: `googleWorkspaceService.ts`, `liveJobHarvester.ts`, `resumePdfGenerator.ts`, `storage.ts`.

## Also found while triaging (not reported)

- `resumePdfGenerator.ts`: in the generated EN PDF the postgraduate title overlaps its date ("agents)in progress") — long titles are not wrapped before the right-aligned date.
- Match prompt calls the model "Gemini 4 Hydrogen" in user-facing loading text; provider-specific branding should come from the provider layer.
</content>
