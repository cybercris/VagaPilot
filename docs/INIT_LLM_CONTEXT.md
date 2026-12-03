# VagaPilot — Master LLM Bootstrap Context (`/init`)

> **Read this file first when starting a new session in Google Antigravity or any AI coding agent.**  
> **Reasoning Language Rule:** Think critically, design, debug, and write code/docs specs in **English** for maximum precision; always communicate contextual answers, plans, and explanations to the user in **Brazilian Portuguese (PT-BR)** (see `.agent/skills/bilingual-engineering-mindset/SKILL.md`).

---

## 1. Project Snapshot (Current Version: `v2.4` — Real-User `v1.0` Startup Pivot)

- **App Name:** VagaPilot (Privacy-first, local-first AI Career & Job Application Copilot for EN international tech + PT-BR/Gupy/LGPD markets).
- **Stack:** React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + Express BFF (`server.ts`, port `3000`) + Firebase Auth/Firestore (`localhost` authorized!) + Google Workspace OAuth (`gmail.send`, `drive.file`) + Chrome Extension MV3 Side Panel (`v2.4.0` with `bridge.js` real-time auto-sync) + Android PWA (`vite-plugin-pwa`, Web Share Target `/?shared=1`) + Local MCP Server (`mcp/vagapilot-mcp-server.ts`) + Playwright Real-User Simulator & Gemini Vision UX Critic (`scripts/sim-user-critic.mjs`).
- **v1.0 Real-User Surface (`src/core/featureFlags.ts` + `src/core/i18n.ts`):**
  - Auto-detects **PT-BR** for Brazil via browser language AND IANA timezones (`America/Recife`, `America/Sao_Paulo`, etc.), with instant `PT-BR / EN` switcher.
  - Zero pre-filled fake demo data (`Lucas Ferreira` only in `?dev=1`): clean Auth Gate (Google Sign-In + Local Mode) → 1-step real PDF upload with automatic embedded LinkedIn/GitHub hyperlink extraction (`page.getAnnotations()`).
  - **4 visible core tabs:** *Explorar Vagas*, *Candidatura por E-mail*, *Meus Currículos*, *Minhas Candidaturas* + consolidated **Conta & Preferências** popover.
  - Hidden behind `?dev=1` (preserved in code, hidden from v1.0 end-users): `Copilot` web simulators, `Mock Interview` (Beta), `QA & Drive` (Dev), full `Settings`.
- **Current Health Baseline:**
  - `npm test`: **26 / 26 passing** (`scoring`, `piiSanitizer`, `autofillEngine`, `urlUtils` incl. MV3 `v2.4.0` `bridge.js`, `gmailService`, `firestore.rules`)
  - `npm run lint` (`tsc --noEmit`): **0 errors**
  - `npm run build`: **Passes cleanly (~1.8s)**
  - `npm run sim:user`: **7 / 7 real-user steps passing**, **0 console/network errors**, Gemini Vision UX Critic **`92 / 100` (`shipV1Ready: true`, `0 P0 blockers`)**
  - `npm run qa`: **15 / 15 developer E2E checks passing** (runs against `/?dev=1` + live AssureSoft DOM)

---

## 2. Active Startup AI Skill System (`.agent/skills/`)

1. **`bilingual-engineering-mindset`** — Think critically in English; respond contextually in PT-BR.
2. **`vagapilot-product-ux-designer`** — Real-user v1.0 taste, PT-BR/EN parity, zero-jargon copy, educational empty states, feature-flag gatekeeping.
3. **`vagapilot-real-user-critic`** — Autonomous Playwright Real-User Simulator (`npm run sim:user` / MCP) → Gemini Vision Skeptical UX Critic → Self-healing fix loop.
4. **`vagapilot-startup-launch`** — 3-channel launch playbook (Hosted Cloud SaaS + Official Chrome Web Store + GitHub Clone-and-Run), rate limiting, OAuth verification, LGPD `/privacy` & `/terms`.
5. **`vagapilot-ai-calibration`** — Dual-tier Gemini routing, deterministic scoring & JD recall hints, realistic market salary calibration, PDF hyperlink/hyphen fidelity, zero fabrication.
6. **`chrome-extension-sync`** — MV3 Side Panel rules (`tabId`-scoped OwlApply isolation, `bridge.js` real-time CV auto-sync, `node:vm` validation).
7. **`sdd-living-docs`** — Keep `docs/SDD_VAGAPILOT.md`, changelog, and `README.md` synchronized incrementally.
8. **`vagapilot-qa-agent`** — Full developer 15-check Playwright E2E + AssureSoft DOM verification.
9. **`vagapilot-antigravity-handoff`** — Local environment setup & real headed Chrome Extension testing guide.

**Slash Workflows (`.agent/workflows/`):** `/init`, `/post-prompt-qa`, `/launch-readiness`.

---

## 3. Hard-Won Architectural Invariants (DO NOT BREAK — ADRs 001–009)

1. **Deterministic Scoring + Exhaustive JD Recall:** Gemini extracts JSON evidence only; `src/core/scoring.ts` computes all percentages (`35% Skills + 45% Requirements [2x critical] + 20% Responsibilities`), runs 0ms `computeInstantLocalPreScan()`, and injects 0ms `extractJdCatalogSkills()` recall hints into `/api/ai/match` (`v3` cache) so architectural patterns (*Event-driven architectures*) and UI library groups (*MUI / Ant Design / TanStack*) are NEVER cherry-picked away.
2. **Gemini Dual-Tier Strategy:** `gemini-3.1-flash-lite` (`LOW` / `MINIMAL`) powers interactive Match, Short Cover Notes (95–135w), Honest Tailoring, Stage 2 Autofill, and exhaustive PDF Resume Parsing; `gemini-4-hydrogen` (`LOW` minimum) powers optional 1-click **Deep Audit (Hydrogen)** (24h SHA-256 cache) and deep audits.
3. **Realistic Grounded Autofill & PDF Fidelity:**
   - **Market-calibrated salary (`estimateRealisticMarketSalary()`):** NEVER paste hardcoded template defaults (`$145,000` → `$12,100/mo`); cross CV × Employer type (LATAM nearshore vs direct US/EU remote vs Brazil CLT/PJ) × Location × Role × Posted JD range, and render 1-sentence `reasoning` under AI fields.
   - **Real Profile URLs:** Extract embedded hyperlinks via `pdfjs` `page.getAnnotations()` and reject placeholder words (`"LinkedIn"`, `"GitHub"`) via `normalizeValidProfileUrl()`.
   - **Real ATS guards:** Check `wantsBrl` before `$`, skip honeypots (`#edit-url`), support `<select>`, ARIA `combobox`, `Country (Residence)`, CEFR English (`A1`–`C2`), and `DataTransfer` PDF attach. **Never** auto-submit forms, send Gmail, or upload to Drive without explicit human confirmation.
4. **Chrome Extension MV3 `v2.4.0` (OwlApply Parity):**
   - Zero `<iframe>` in `sidepanel.html`.
   - **Global default `enabled: false`**; enable & open strictly per-`tabId` (`open({ tabId })`, zero `await` before `open`) on recognized job URLs only — **NEVER** on `localhost`, `127.0.0.1`, VagaPilot app host, or WhatsApp.
   - Real-time CV auto-sync via `bridge.js` (`VP_WEB_STATE_UPDATED` → `chrome.storage.local` → `chrome.storage.onChanged`).
5. **Security Boundaries:** `GEMINI_API_KEY` stays strictly in `server.ts`; Google Workspace OAuth tokens stay client-side in memory only; keep SSRF guard, LGPD PII redactor, and Firestore owner isolation intact.

---

## 4. Essential Local Commands

```bash
npm run dev              # Express BFF + Vite on http://localhost:3000
npm run lint             # tsc --noEmit
npm test                 # 26 unit + security + MV3 syntax tests
npm run build            # Vite production + PWA build
npm run build:extension  # Export unpacked MV3 extension v2.4.0 (7 files) to ./vagapilot-extension/
npm run sim:user         # Real-User Playwright Simulator (Recife/PT-BR) + Gemini Vision UX Critic
npm run qa               # Full 15-check developer Playwright E2E (?dev=1) + live AssureSoft DOM
npm run mcp              # Start local VagaPilot MCP server (stdio — 6 tools incl. Real-User Critic)
```

---

## 5. Immediate Startup Launch Priorities (`docs/LAUNCH_ROADMAP_7DAYS.md`)

1. **Day 1 (Production Guardrails):** Add `/api/ai/*` rate limiting + optional BYOK header + `/privacy` & `/terms` pages (LGPD + Google OAuth + Chrome Web Store compliance).
2. **Day 2 (UX Polish):** Clear the 3 P1s from `critic-report.md` + add 1-click *"Copiar E-mail + Baixar PDF Adaptado"* fallback in Email Apply (works for unlimited beta users before `gmail.send` OAuth verification completes).
3. **Day 3–5 (Chrome Web Store + Cloud Deploy):** Add real 16/48/128 PNG extension icons, run headed Chrome Extension multi-tab test, deploy Express + `dist/` with Dockerfile, and submit `v2.5.0` to Chrome Web Store!
