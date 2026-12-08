---
name: vagapilot-real-user-critic
description: Runs VagaPilot's Playwright Real-User Persona Simulator and independent Gemini Vision UX Critic (via npm run sim:user or MCP tools), interprets P0/P1/P2 findings objectively, fixes visual and UX defects autonomously, and re-verifies until v1.0 ship-ready.
---

# VagaPilot Real-User Simulator & Autonomous UX Critic Skill

Use this skill after any UI, onboarding, i18n, Chrome Extension, Explore Jobs, Email Apply, or Resume Studio change — or during `/goal` autonomous improvement loops.

## 1. Architecture of the Two-Agent Feedback Loop
1. **Playwright Real-User Simulator (`scripts/sim-user-critic.mjs --journey` / MCP `vagapilot_sim_user_journey`):**
   - Launches real local Chrome via `playwright-core` with clean storage, `locale: 'pt-BR'`, `timezoneId: 'America/Recife'`, and ZERO `?dev=1` flag.
   - Walks through the real first-time user flow: Auth Gate (zero Lucas Ferreira leak) → Local Mode → uploads real `public/Cristiano_Soares_ENG.pdf` (verifying embedded `linkedin.com` & `github.com` extraction) → parses CV via Gemini → verifies clean 4-tab PT-BR navigation → inspects Explorar Vagas, Candidatura por E-mail, Meus Currículos, Minhas Candidaturas, and Account Popover.
   - Records every console error, HTTP 4xx/5xx failure, step latency, and captures 7 screenshots in `public/qa-reports/user-sim/`.
2. **Independent Gemini Vision UX Critic (`scripts/sim-user-critic.mjs --critique` / MCP `vagapilot_critique_ux_as_user`):**
   - Sends the actual PNG screenshots + interaction telemetry to an independent Gemini Vision instance prompted strictly as a **skeptical first-time Brazilian senior software engineer** (NOT the developer who wrote the code).
   - Scores strictly by the **4-Axis Anti-Theater & Outcome-Obsessed UX Rubric** (penalizing static-screen theater):
     1. **Core Outcome Honesty (`40%`):** Does the flow deliver its real promise without over-promising headless automation on human-gated portals?
     2. **Zero-Dead-End Recovery UX (`25%`):** Does every alert, quota limit, or CAPTCHA pause provide an immediate 1-click recovery CTA (`deadEndAlerts === 0`)?
     3. **Perceived Speed & Non-Blocking Flows (`20%`):** `< 100ms` feedback, `< 15ms` deterministic previews, Blob/jsPDF exports (never blocking `window.print()`), and preserved tab state (`sessionStorage`).
     4. **Responsive Width Budget, WCAG 2.2 AA & PT-BR Copy (`15%`):** Zero clipped `<nav>` tabs or truncated `<select>` labels across `862px` split-screen, `1280px` desktop, and `390px` mobile; zero raw English API error leaks.
   - Generates `public/qa-reports/user-sim/critic-report.json` and `critic-report.md` with `overallUserScore (0–100)`, `shipV1Ready`, `p0Blockers`, `p1UxFrictions`, and `p2PolishSuggestions`.
3. **In-Screen Live QA + UX Agent HUD (`?qa-live=1` / `/api/agents/live-inspect`):**
   - Use `?qa-live=1` during interactive verification to stream `0ms` deterministic QA checks (nav clipping, `deadEndAlerts`, 5xx/slow fetches, raw English error leaks) alongside optional Gemini Vision critiques via SSE (`/api/agents/stream`).

## 2. Autonomous Self-Healing Execution Loop
1. Ensure local dev server is running (`http://127.0.0.1:3000`) and `.env` has `GEMINI_API_KEY`.
2. Run `npm run sim:user` (both journey + Vision UX Critic in one pass).
3. **Inspect BOTH the JSON/Markdown report AND the actual PNG screenshots** (`read_file` on `public/qa-reports/user-sim/*.png`) — human-level visual inspection often catches button text clipping, untranslated sub-cards, and alignment glitches immediately.
4. **Fix Priority Order:**
   - **P0 Blockers:** MUST be fixed immediately (`0` allowed).
   - **P1 UX / i18n Frictions:** Fix all concrete copy/translation/layout/clarity issues.
   - **P2 Polish:** Batch high-leverage polish improvements when scoped cleanly.
5. Re-run `npm run lint && npm test && npm run sim:user` until:
   - `journey.passed === true`
   - `consoleErrors.length === 0` and `failedRequests.length === 0`
   - `critique.p0Blockers.length === 0`
   - `critique.overallUserScore >= 88` and `critique.shipV1Ready === true`.

## 3. Headed Real Chrome Extension E2E Checklist (Multi-Tab OwlApply Parity)
When validating Chrome Extension changes (`v2.4.0+`) in headed Chrome (`--load-extension=./vagapilot-extension`):
- Open `http://localhost:3000` → confirm Side Panel does **NOT** open or flash (clicking icon on `localhost` must remain blocked).
- Open `https://web.whatsapp.com` → confirm Side Panel stays closed/disabled.
- Open a real job (`https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006`) → confirm green `JOB` badge appears and Side Panel opens strictly on that `tabId`.
- Upload/switch a CV in the open `localhost:3000` tab → confirm `bridge.js` + `chrome.storage.onChanged` updates the open Side Panel's Active CV dropdown in `0ms` without clicking *Sync CVs*.
- Switch back and forth between job tab ↔ `localhost:3000` ↔ second job tab → confirm isolated per-URL state and zero flicker.
