---
name: vagapilot-clean-code-refactor
description: Systematic Clean Code, Performance, Memory Leak, and Bug-Sweep Code Review skill for VagaPilot (Express BFF, React SPA, Core TS Engines, and Manifest V3 Chrome Extension). Use to audit existing code, eliminate code smells, prevent browser freezes, and verify every fix with automated tests before committing.
---

# VagaPilot Clean Code, Performance & Bug-Sweep Skill

Use this skill whenever reviewing, refactoring, or hardening VagaPilot after rapid feature delivery.

## 1. Non-Negotiable Review Principles
1. **Evidence First:** Never guess a bug or bottleneck — read the exact lines, inspect runtime/DOM behavior, or reproduce with a test before changing code.
2. **Small, Focused Modules:** Keep business logic pure and unit-testable inside `src/core/` (separate from React UI in `src/components/` and HTTP transport in `server.ts`).
3. **Zero Silent Data Corruption:**
   - Decode HTML entities **before** stripping tags (avoid leaking `<h3><span>...` from Greenhouse/Gupy).
   - Never match common English/Portuguese stop-words (`less`, `go`, `rest`, `next`, `flow`, `base`) as technical skills without strict context/word-case rules.
   - Always validate external URLs with SSRF guards and sanitize PII when LGPD mode is enabled.
4. **Deterministic Guardrails Over Blind LLM Trust:** Keep scoring, anti-scam trust checks, domain fit penalties, deduplication, and daily caps deterministic in TypeScript.

## 2. Chrome Extension MV3 Performance & Memory Checklist
Chrome freezes almost always trace back to one of these antipatterns — audit and eliminate every one:
- [ ] **Tab-Event Storm Prevention (`background.js`):** Cache the last applied `(url, isJob)` state per `tabId` in a `Map` (cleaned up on `chrome.tabs.onRemoved`). NEVER call `chrome.sidePanel.setOptions`, `chrome.action.setBadgeText`, or `chrome.runtime.sendMessage` redundantly on unchanged or background tabs!
- [ ] **Active-Tab-Only Side Panel Listeners (`sidepanel.js`):** Ignore `chrome.tabs.onUpdated` for non-active tabs. Do NOT listen to triple redundant signals (`tabs.onActivated` + `tabs.onUpdated` + `VP_TAB_CHANGED`) without strict deduplication and debouncing (`>= 250ms`).
- [ ] **No Side Panel on VagaPilot's Own App (`localhost` / `127.0.0.1` / `appOrigin`):** Enforce `sidePanel.setOptions({ enabled: false })` on service worker startup + every activation on blocked hosts, AND self-close (`window.close()`) if opened on blocked non-job origins.
- [ ] **Bounded `chrome.storage.local` Footprint:** Cap `scanCache` to `<= 35` lightweight entries (NEVER store 14KB raw `description` strings inside `chrome.storage.local`; keep only title/company/url/evidence summary). Cap in-memory `state.sessions` to `<= 15` entries with LRU eviction.
- [ ] **DOM & Timer Hygiene:** Never wipe and rebuild `el.body.innerHTML` inside a 1-second `setInterval` — update only the elapsed counter `textContent` node! Always clear timers on unload/tab switch.
- [ ] **Bridge Deduplication (`bridge.js`):** Hash/compare serialized payload before calling `chrome.storage.local.set()` so React state renders on `localhost:3000` don't hammer Chrome extension storage.

## 3. Web App & Express BFF Performance & Code Smell Checklist
- [ ] **Bounded In-Memory Caches (`server.ts` & `src/core/`):** Every `Map` (`MATCH_CACHE`, `HARVEST_CACHE`, `rateBuckets`) must have explicit TTL expiry AND max-size eviction so memory never grows unbounded.
- [ ] **AbortController Timeouts:** Every external `fetch()` must have a finite timeout (`AbortController`) and `clearTimeout` in `finally`.
- [ ] **AI Token Visibility:** Every Gemini call must pass through centralized usage tracking (`recordTokenUsage`) capturing `promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, and `totalTokenCount`.
- [ ] **React Render & Effect Hygiene:** Check `useEffect` cleanup functions (intervals, event listeners, polling timers), avoid unnecessary re-renders, and keep derived filters memoized (`useMemo`).
- [ ] **TypeScript Strictness & Error Handling:** Zero `any` leaks where concrete interfaces exist; every async UI action handles errors cleanly with user-friendly PT-BR/EN feedback (never unhandled promise rejections).

## 4. Mandatory Refactor & Verification Loop
After every bug-sweep or refactor pass:
1. Run `npm.cmd run lint` (`tsc --noEmit`) — must pass with **0 errors**.
2. Run `npm.cmd test` — all unit tests must pass; add regression unit tests for every bug fixed.
3. Run `npm.cmd run build` and `npm.cmd run build:extension` — verify clean production bundle & MV3 extension syntax.
4. Run relevant Playwright verification (`npm.cmd run qa` / `npm.cmd run sim:user` / live form check).
5. Commit and push cleanly once all checks are green (never staging `.env*`, `data/`, personal PDFs, or private QA screenshots).
