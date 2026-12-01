# VagaPilot — Master LLM Bootstrap Context (`/init`)

> **Read this file first when starting a new session in Google Antigravity or any AI coding agent.**  
> **Reasoning Language Rule:** Think critically, design, debug, and write code/docs specs in **English** for maximum precision; always communicate contextual answers, plans, and explanations to the user in **Brazilian Portuguese (PT-BR)** (see `.agent/skills/bilingual-engineering-mindset/SKILL.md`).

---

## 1. Project Snapshot (Current Version: `v2.3`)

- **App Name:** VagaPilot (Privacy-first, local-first AI Career & Job Application Copilot for EN international tech + PT-BR/Gupy/LGPD markets).
- **Stack:** React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + Express BFF (`server.ts`, port `3000`) + Firebase Auth/Firestore + Google Workspace OAuth (`gmail.send`, `drive.file`) + Chrome Extension MV3 Side Panel + Android PWA (`vite-plugin-pwa`, Web Share Target `/?shared=1`) + Local MCP Server + Playwright QA Agent.
- **Current Health Baseline:**
  - `npm test`: **23 / 23 passing** (`scoring`, `piiSanitizer`, `autofillEngine`, `urlUtils`, `gmailService`, `firestore.rules`)
  - `npm run lint` (`tsc --noEmit`): **0 errors**
  - `npm run build`: **Passes cleanly**
  - `npm run qa`: **15 / 15 checks passing**, **0 console/page errors**, **10 screenshots** + `public/qa-reports/latest/qa-report.md`

---

## 2. Canonical Reading Order for `/init`

1. `README.md` — Quickstart, commands, feature overview, version table.
2. `docs/SDD_VAGAPILOT.md` — Living Software Design Document (Mermaid architecture & sequence diagrams, API routes, Firestore schema, integrations, ADRs 001–006).
3. `docs/HISTORICO_CHAT_VAGAPILOT.md` — Chronological prompt history mapped to versions `v1.0` → `v2.3`.
4. `.agent/skills/*/SKILL.md` — Active reusable Antigravity skills:
   - `bilingual-engineering-mindset` (Think in EN, reply in PT-BR)
   - `sdd-living-docs` (Keep SDD, changelog & README updated on every iteration)
   - `vagapilot-antigravity-handoff` (Local Antigravity testing & real Chrome Extension E2E guide)
   - `vagapilot-qa-agent` (Pre-release Playwright verification + visual self-healing)
   - `chrome-extension-sync` (Native MV3 Side Panel rules & export)

---

## 3. Hard-Won Architectural Invariants (DO NOT BREAK)

1. **Deterministic Scoring:** Gemini extracts JSON evidence only; `src/core/scoring.ts` computes all percentages (`35% Skills + 45% Requirements [2x critical] + 20% Responsibilities`).
2. **Gemini Dual-Tier Model Strategy:**
   - `gemini-4-hydrogen` requires at least `ThinkingLevel.LOW` (rejects `MINIMAL`) and takes ~47–97s per call. Use it for **1-click `Deep Audit (Hydrogen)`** (cached 24h in SHA-256 server cache) and deep audits—NEVER put it on blocking fast paths without progressive feedback.
   - `gemini-3.1-flash-lite` with `ThinkingLevel.LOW` (~5–14s) powers interactive Match Analysis, Short Human Cover Note (95–135 words), and Honest CV Tailoring; `ThinkingLevel.MINIMAL` powers Autofill, Extraction, Parsing, Translation, and LinkedIn drafts.
   - Always pair Match loading with 0ms `computeInstantLocalPreScan()`.
3. **Autofill & Real ATS Edge Cases (AssureSoft Greenhouse Verified):**
   - Check `wantsBrl` (`r$|brl|reais`) **before** matching `$` for USD (`R$/mês` contains `$`!).
   - Always skip spam honeypots (`Leave this field blank`, `#edit-url`).
   - Support native `<select>`, ARIA `[role="combobox"]`, `Country (Residence)`, CEFR English (`A1`–`C2`), and hidden `<input type="file">` CV dropzones (injecting a real generated PDF via `new DataTransfer()`).
   - **Never** programmatically submit job forms, send Gmail, or upload to Drive without explicit human confirmation.
4. **Chrome Extension MV3 Rules:**
   - Zero `<iframe>` in `sidepanel.html`.
   - Maintain per-URL isolated `state.sessions[normUrl]` + background `state.inFlightMatches` + 180ms debounce.
   - Keep `isJobApplicationUrl()` blocking non-job sites (e.g., WhatsApp) while preserving manual icon open and embedded Greenhouse pages (`?gh_jid=`).
5. **Security Boundaries:**
   - `GEMINI_API_KEY` stays strictly in `server.ts`.
   - Google Workspace OAuth tokens (`gmail.send`, `drive.file`) remain client-side in memory only.
   - Keep SSRF guard (`validatePublicJobUrl`), LGPD PII redactor (`piiSanitizer`), and Firestore owner isolation intact.

---

## 4. Essential Local Commands

```bash
npm run dev              # Express BFF + Vite on http://localhost:3000
npm run lint             # tsc --noEmit
npm test                 # 23 unit tests (node:test via tsx)
npm run build            # Vite production + PWA build
npm run qa               # Full Playwright E2E + live AssureSoft DOM + 10 PNGs + qa-report.md
npm run build:extension  # Build unpacked MV3 extension to ./vagapilot-extension/
npm run mcp              # Start local MCP server (stdio)
```

---

## 5. Immediate Next Priorities in Local Antigravity

1. Initialize local Git (`git init`) and tag `v2.3.0` as the AI Studio migration baseline.
2. Add a local headed Playwright test (`scripts/qa-extension-real.mjs`) loading `./vagapilot-extension/` via `chromium.launchPersistentContext` to verify the real Chrome Side Panel UI across multi-tab navigation (`Ashby` → `AssureSoft` → `WhatsApp` blocked).
3. Continue incrementing `docs/SDD_VAGAPILOT.md` and `docs/HISTORICO_CHAT_VAGAPILOT.md` on every feature/commit (`v2.4+`).
