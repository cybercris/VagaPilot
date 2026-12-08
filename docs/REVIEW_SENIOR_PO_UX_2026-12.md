# VagaPilot — Senior / PO / UX review of the Gemini-era build (Claude Code, 2026-12-08)

Scope: code and product as of `v4.4.0` (`42673b2`). Findings are ranked by impact. "Fixed" = shipped in the v4.5.0 working tree.

## What is genuinely good (keep it)

- **LLM extracts, code scores.** `scoring.ts` computes the match deterministically from LLM-extracted evidence; that is the right split (testable, explainable, cheap to re-weight).
- **Security baseline above average for a solo project:** DNS-rebinding SSRF checks, `<UNTRUSTED_…>` boundaries, PII redaction, fail-closed prod auth, Firestore rules tests.
- **Cost awareness:** disk match cache, request coalescing, 0-token deterministic fallbacks, 0-token daily crawler.
- **Honesty rules are explicit** in prompts and docs (truth-locked tailoring, no auto-submit).

## Engineering findings

| # | Severity | Finding | Recommendation |
|---|---|---|---|
| E1 | High | **3,400-line side panel written as JS inside a TS template string** (`chromeExtensionSidepanel.ts`). No type checking, no lint, escaping hazards (`\\\\d`), untestable without string surgery. Most extension bugs live here. | Move to real TS modules bundled by esbuild into `sidepanel.js` (`src/extension/panel/*.ts`). Split: state store, DOM extractor, autofill injector, renderers. v4.5.0 added a syntax test + helper tests as a stopgap. |
| E2 | High | **Silent model fallback labeled as the requested tier** (deep answered by flash-lite, cached 7 days as "deep"). | Fixed: served-model tracking, `deep_fallback_fast` tier, cached under the fast key. Generalize in the provider layer (ADR). |
| E3 | High | **Prompt examples leaking into outputs** ("never add Kubernetes", "Azure ≠ Key Vault", "EF Core / SQL Server") — concrete examples bias sparse inputs and contradicted Cris's real CV. | Fixed in match + tailor prompts. Rule: no concrete technology examples in prompts; state the principle. |
| E4 | High | **Tailor prompt omitted education/languages** → "no degree" claims. Skills could be dropped. | Fixed: full context + deterministic `tailorGuards.ts` (never drop/add skills or bullets, filter contradicted gaps). |
| E5 | Medium | `server.ts` is a 3,100-line monolith mixing routes, prompts, schemas, caches and Gemini plumbing. | Split into `server/routes/*`, `server/prompts/*`, `server/llm/*` while introducing the provider layer — same PR series, behavior-preserving. |
| E6 | Medium | Version string duplicated in 7 files, kept aligned by a test. | Single `src/version.ts` imported everywhere (manifest generated from it). |
| E7 | Medium | Mock/sample data still reachable (crawler fallback — fixed; `sampleData.ts` still imported by `App.tsx`). | Keep samples only behind `?dev=1` and out of production bundles. |
| E8 | Medium | `getAiClient` sends `User-Agent: aistudio-build` (AI Studio leftover). | Remove; identify as VagaPilot. |
| E9 | Low | Comments/strings are marketing-style ("0ms!", "NEVER!", "OwlApply-grade", "Hydrogen") and leak internal model names to the UI. | Neutral technical comments; provider-neutral UI copy (partly fixed in the panel). |
| E10 | Low | Tests cover `src/core` well but not server routes or React components. | Add route tests with an in-process Express app + stubbed provider; a few RTL tests for the tracker/radar critical paths. |
| E11 | Low | Docs sprawl (20+ files, overlapping history/SDD/handoff/launch docs). | Keep the 6 canonical docs + ADRs + one changelog; archive the rest under `docs/archive/`. |

## Product (PO) findings

- **Core loop first:** discover → match → tailor → apply → track. Everything else (mock interview, Interview Radar, express queue, live agents HUD) competes for attention. Recommend a "v1 core" scope with feature flags off by default for the rest until the loop is excellent.
- **Daily Radar relevance is the product's front door** — a PHP job on day one destroys trust faster than a missing feature. Phase 2 of the backlog addresses ranking before adding more sources.
- **Trust signals in the UI:** always show *which* analysis ran (deep / quick / local) and *why* a job ranks where it does. Partly shipped in v4.5.0 (tier pills).
- **Success metrics to instrument (local, privacy-safe):** % of radar jobs liked, time from job open → applied, number of re-analyses avoided by cache, monthly LLM spend.

## UX findings (side panel vs OwlApply reference)

- **Typography:** base 12px with many 10–11px texts and inline `font-size` styles; below comfortable reading size and inconsistent. Move to rem-based scale from a 14px root (Phase 3).
- **Stability:** full `innerHTML` re-render on every tab switch caused flicker and lost scroll/input. Fixed (identical markup → no DOM swap; scroll preserved).
- **State continuity:** panel state was memory-only. Fixed (`chrome.storage.session`).
- **Honest CTAs:** "Preencher para mim!" appeared without a form. Fixed ("Sem formulário de candidatura" until a real form is detected).
- **Density:** the home card stacks score, sub-bars, critical box, advice, CV picker and 3 actions; consider collapsing advice and moving the CV picker to the header (as the reference does with "Currículo atual").

## What I would have done differently

1. Built the extension as a typed bundle from day one (E1) — the template-string approach saved an hour early and cost weeks later.
2. Put a provider interface in front of the LLM from the first route; switching to Claude would then be a config change.
3. Made "which model answered" part of every response contract, so fallback honesty is structural instead of per-route.
4. Created a 15-case eval set from real JDs before tuning prompts, instead of iterating on prompts against single screenshots.
</content>
