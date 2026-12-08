# VagaPilot — Backlog v4.5.x (triaged by Claude Code, 2026-12-08)

> Source: Cris's report of 2026-12-08 (OwlApply side-by-side comparison + real CV PDFs).
> Each item lists the **root cause found in code**, the fix, and the phase. Phases run in order.

## Phase 1 — Correctness & state (v4.5.0) — ✅ done 2026-12-08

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

## Phase 2 — Daily Radar ranking & infinite feed (v4.5.1, 0 tokens) — ✅ done 2026-12-08

| # | Problem | Root cause | Fix |
|---|---|---|---|
| R1 | Off-stack jobs (e.g. PHP) rank high | `matchEstimate = matched / (matched+missing)` over a tiny skill sample; a JD mentioning only one known skill scores 100%. No primary-stack gate. Sort puts the freshness bucket **above** match. | Weighted relevance: title/role-family fit + primary-language gate (penalize/hide when the JD's primary language is absent from the CV) + skill coverage with a minimum sample size + seniority fit + freshness as a tie-breaker, not the first key. Explainable `rankReasons[]`. |
| R2 | Few jobs; want Tinder-like infinite feed | Crawler fetches 2 × 25 leads, keeps 25. | Paginated harvest (cursor) + "load more" when the queue drops below N; dedup across pages; still 0 LLM tokens. LLM (Gemini free tier / Claude later) only to re-rank the top-K on demand, budgeted. |
| R3 | Feed should follow the market, not only the CV (2026-12: React/frontend slow, AI roles growing) | Ranking only measures CV fit; no notion of adjacent, growing role families. | Two lanes in Vagas do Dia: **"Aderente ao seu CV"** (R1 score) and **"Em alta e adjacente"** (e.g. AI/LLM/agents roles where the CV covers a meaningful share of requirements: TS/Node/full-stack + LLM integration). Every adjacent card shows an explicit reason ("cobre 6/9 requisitos; IA em alta"). Never inflate CV fit to make a job qualify; missing skills stay listed as missing. |
| R4 | No view of what the market is asking for | Harvested jobs are not aggregated over time. | **Market thermometer**: deterministic counts per role family / key skill over rolling 7 and 30 days from our own harvested data (Daily Radar + LinkedIn posts, L3), e.g. "React −20% no mês, IA +35%". 0 tokens. The trend sets how much space the adjacent lane (R3) gets in the feed. |

## Phase 3 — Side panel UI parity (v4.5.2) — ✅ done 2026-12-08

| # | Problem | Fix |
|---|---|---|
| U1 | OwlApply follows Chrome zoom; fonts/layout better | Typography in `rem` from a 14px root (current base is 12px with 10–11px text), Inter with system fallback, 4px spacing scale, larger tap targets, consistent card hierarchy. Remove inline `font-size` styles from the generated HTML. |

## Phase 4 — Claude provider (v4.6.0) — ✅ done 2026-12-08 (opt-in, default stays Gemini)

See `docs/ADR_CLAUDE_PROVIDER.md`. Provider abstraction (Gemini | Claude), Claude disabled until Cris signs in with `ant auth login` (or sets `ANTHROPIC_API_KEY`), per-route model choice, prompt caching, token/cost tracking in the existing TokenUsageWidget, hard monthly budget.

**Shipped:** `src/core/llm/claudeProvider.ts` (structured JSON output, cached CV prefix, `AbortSignal.timeout`, refusal/max_tokens = error) + `src/core/llm/claudeBudget.ts` (ledger `data/claude-usage.json`, monthly USD cap). `match.deep` goes to `claude-sonnet-5-5` only when `LLM_PROVIDER_MATCH=claude`, credentials exist and the cap is not reached; any error or the cap falls back to Gemini. Live check: one deep match ≈ US$ 0.02–0.03, ~6K tokens read from the prompt cache on repeat; cached results keep the `modelUsed` label. Pending: the Gemini-vs-Sonnet eval before changing the default.

## Phase 5 — LinkedIn & automations (designed with Cris, 2026-12-08)

**Hard limit (unchanged from the handoff):** no unattended, logged-in LinkedIn robot (inbox reader or search crawler). It violates LinkedIn's User Agreement and risks restricting the account Cris needs for the job search. Everything that touches linkedin.com runs in Cris's own tab, only when he clicks. Nothing is sent (email/DM) without his explicit click.

| # | Need | Design |
|---|---|---|
| L1 | Nightly pass over the day's messages to catch interviews (trigger: a hunter interview arrived via LinkedIn DM, 2026-12-08) | Read **Gmail, not LinkedIn**: LinkedIn emails each new message ("X sent you a message") with its text, and calendar invites arrive by email too. A 23:00 scheduled task in the Claude desktop app reads the day's mail through the Gmail connector (LinkedIn message notifications, calendar invites, recruiter emails), writes the JSON and runs `npm run interviews:ingest -- --source=automation`. Deterministic classifier, 0 LLM tokens for classification. Cris approves each suggestion with 1 click in the morning. Prerequisite: LinkedIn → Settings → Notifications → Messages → email ON. Why not the app's own OAuth: an unattended job needs a refresh token, and with the Google Cloud consent screen in "Testing" refresh tokens for sensitive/restricted scopes expire every 7 days. |
| L2 ✅ | Messages Gmail misses (LinkedIn may skip the email when the message was already read in the app) | Side Panel button **"Detectar entrevista nesta conversa"** on `linkedin.com/messaging`: reads only the open thread in Cris's tab, runs the same classifier, creates a suggestion. Also a **"Colar conversa"** box in the Interview Radar panel (paste chat text → same classifier). Data model: `TrackedJob` gets an optional **"via recrutador/hunter"** (name + agency) so the hunter's company (e.g. a recruitment consultancy) is never mistaken for the hiring company. Relative dates ("amanhã às 15:30h") resolve against the message date, not the scan date. **Shipped 2026-12-08:** `src/core/linkedinConversation.ts` (parser, day labels, hunter/company/role detection, stable `li-` ids), `POST /api/interviews/from-conversation`, classifier channel `linkedin_dm`, relative dates `hoje`/weekdays/`15:30h`, `TrackedJob.recruiterName/recruiterAgency/viaHunter`, Side Panel card on `/messaging`, `?tab=tracker` deep link. |
| L3 | LinkedIn job **posts** from today / yesterday / up to past week, with a coherent boolean search | Two complementary layers. (a) **07:00 automation, no LinkedIn login:** public Google search via `src/core/linkedinOrganicHunter.ts` with a date restriction, e.g. `site:linkedin.com/posts ("vaga" OR "hiring" OR "contratando") ("React" OR "frontend") ("senior" OR "sênior")`; honest limitation: Google indexes only part of LinkedIn posts, with delay. (b) **Full coverage, 1 click:** the app generates the exact LinkedIn content-search URL (boolean query + `datePosted` past-24h / past-week + sort by date); Cris opens it and clicks **"Varrer resultados"** in the Side Panel, which reads his tab's DOM with gentle paced scroll and "see more" expansion (same model as the saved-posts triage). Queries are derived from the CV primary stack **and** the R3 adjacent families (e.g. AI/LLM), not hard-coded. |
| L4 | Each post asks for something different | Deterministic bucketing first (email regex incl. `[at]` obfuscation, ATS/form links, "me chama no inbox"/"DM me"), Gemini only for ambiguous posts inside `<UNTRUSTED_LINKEDIN_POST>`. **Form/ATS** → Express Queue. **Recruiter email** → "Candidatura por E-mail" pipeline (PT post → PT CV, EN → EN). **DM requested** → draft message + "Abrir perfil" (Cris sends). Dedup against the tracker (post URL, company+title, recruiter email). Freshness ≤ 7 days; results also feed the R4 thermometer. |
| L5 | LinkedIn saved-posts triage (original v4.5.0 plan in the handoff §5) | Unchanged; shares the L3(b)/L4 reader and buckets. |

Also carried over:
- Migrate the 07:00 Daily Radar to Windows Task Scheduler (`npm.cmd run harvest:daily -- --hours=48 --source=automation`, 0 tokens); the 23:00 interview sync becomes L1.
- Coverage gaps: `googleWorkspaceService.ts`, `liveJobHarvester.ts`, `resumePdfGenerator.ts`, `storage.ts`.

## Also found while triaging (not reported)

- `resumePdfGenerator.ts`: in the generated EN PDF the postgraduate title overlaps its date ("agents)in progress") — long titles are not wrapped before the right-aligned date.
- Match prompt calls the model "Gemini 4 Hydrogen" in user-facing loading text; provider-specific branding should come from the provider layer.
</content>
