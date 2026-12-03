# VagaPilot — AI Career & Job Application Copilot

**VagaPilot** is a privacy-first, local-first AI career platform and Chrome Side Panel copilot built for international tech roles (**Ashby, Greenhouse, Lever, LinkedIn, Workday**) and the Brazilian market (**Gupy, CLT/PJ, LGPD PII redaction**).

> **Ready for Google Antigravity Local Handoff:** This repository ships with reusable Agent Skills (`.agent/skills/*/SKILL.md`), Antigravity workflows (`.agent/workflows/init.md`, `.agent/workflows/post-prompt-qa.md`), a full living Software Design Document (`docs/SDD_VAGAPILOT.md`), a versioned changelog/chat timeline (`docs/HISTORICO_CHAT_VAGAPILOT.md`), an LLM bootstrap guide (`docs/INIT_LLM_CONTEXT.md`), an MCP server (`mcp/vagapilot-mcp-server.ts`), and an automated Playwright QA agent (`scripts/qa-agent.mjs`).

---

## Core Capabilities

- **Copilot Workspace & ATS Simulators:** Interactive **Ashby International (EN)** and **Gupy Brazil (PT-BR)** simulators + **Live Job Paste** mode with SSRF-safe URL fetching.
- **Progressive 3-Layer Match Engine:**
  1. **0ms Local Pre-Scan (`computeInstantLocalPreScan`):** Immediate matched/missing stack preview.
  2. **~5–14s Fast Reasoning Pass (`gemini-3.1-flash-lite` + `ThinkingLevel.LOW`):** Structured evidence extraction with deterministic TypeScript scoring (`35% Skills + 45% Requirements [2x critical] + 20% Responsibilities`).
  3. **Optional 1-Click `Deep Audit (Hydrogen)` (`gemini-4-hydrogen` + `ThinkingLevel.LOW`):** Cached for 24h in SHA-256 server cache (0ms on repeat visits).
- **1-Click Smart Autofill (`Fill Application for Me`):** Handles `<input>`, `<select>`, ARIA `[role="combobox"]`, `Country (Residence)`, CEFR English levels (`A1`–`C2`), Monthly USD / BRL salary formatting, programmatic PDF attachment into `<input type="file">` (including hidden dropzones via `DataTransfer`), AI screening Q&A fallback, and anti-spam honeypot protection (`Leave this field blank`).
- **Authentic Short Cover Note Generator:** Strictly 95–135 words, 2 direct paragraphs citing 1–2 real resume projects, cliché-free.
- **LinkedIn Post → Email Apply + Honest CV Tailor + Gmail OAuth:** Paste a LinkedIn post URL or text to extract the recruiter email, draft a natural PT-BR/EN application email, generate a truth-locked tailored PDF CV (zero fabrication), and send via your **Gmail (`gmail.send`)** only after explicit confirmation.
- **Chrome Extension (Manifest V3 Side Panel — v2.2.1):** Native HTML/CSS/JS panel (zero `<iframe>`), job-site-only activation (blocks WhatsApp/unrelated sites), per-URL multi-session state isolation, background scan persistence, dual-path API transport (direct CORS + same-origin tab relay), and 1-click exportable ZIP.
- **Resume Studio & ATS Parser:** Multi-CV gallery, structured editor, raw ATS text parser audit, and clean PDF generation (`jsPDF`).
- **Job Tracker & Mock Interview:** Kanban + Table pipeline views, follow-up drafts, and role-tailored interview practice with scoring.
- **Android Mobile PWA:** Installable PWA (`manifest.webmanifest`), bottom navigation bar, and **Web Share Target (`/?shared=1`)** to share LinkedIn posts straight into Email Apply from Android.
- **Automated Playwright QA & Google Drive Export:** `npm run qa` tests all tabs + the live AssureSoft Greenhouse form, generating `public/qa-reports/latest/report.json`, `qa-report.md`, and 10 PNG screenshots exportable to Google Drive (`drive.file`) as a timestamped folder (Google Doc + `.md` + PNGs).

---

## High-Level Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients (Frontend / Edge)"]
    Web["React 19 + Vite SPA\n& Android PWA (Share Target)"]
    Ext["Chrome Extension MV3\nNative Side Panel"]
  end

  subgraph BFF["Express BFF (server.ts :3000)"]
    Proxy["/api/ai/* Proxy\n(PII Redactor + SSRF Guard + CORS)"]
    Cache["24h SHA-256 Match Cache"]
    QAapi["/api/qa/latest/*"]
  end

  subgraph Cloud["External Services & Cloud Integrations"]
    Gemini["Gemini API (Dual-Tier)\nflash-lite (LOW/MINIMAL) + 4-hydrogen (Deep)"]
    Firebase["Firebase Auth + Cloud Firestore\n(ownerUid isolated rules)"]
    Gmail["Gmail API (Client OAuth)\ngmail.send"]
    Drive["Google Drive API (Client OAuth)\ndrive.file"]
    ATS["External Job Portals\nAshby / Greenhouse / Gupy / LinkedIn"]
  end

  Web -->|HTTPS JSON| Proxy
  Ext -->|CORS / Same-Origin Relay| Proxy
  Ext -->|DOM Read & DataTransfer PDF| ATS
  Proxy <--> Cache
  Proxy --> Gemini
  Proxy -->|SSRF-Guarded Fetch| ATS
  Web <-->|SDK Auth & Sync| Firebase
  Web -->|Bearer Token + Confirm Modal| Gmail
  Web -->|Bearer Token + Confirm Modal| Drive
  Web --> QAapi
```

---

## Local Quickstart (Google Antigravity / Local Machine)

### 1. Prerequisites
- Node.js `>= 22.x`
- A Gemini API key (`GEMINI_API_KEY`)
- Optional: Playwright Chromium (`npx playwright install chromium`) for local E2E QA

### 2. Environment Setup
Copy `.env.example` to `.env` and configure your keys:
```bash
cp .env.example .env
# Set GEMINI_API_KEY=... in .env
```

### 3. Install & Run
```bash
npm install
npm run dev          # Starts Express BFF + Vite middleware on http://localhost:3000
```

### 4. Verification, QA & Extension Commands
```bash
npm run lint             # TypeScript strict check (tsc --noEmit)
npm test                 # 23 deterministic unit tests (node:test via tsx)
npm run build            # Production Vite + PWA bundle
npm run qa               # Full Playwright E2E + live AssureSoft DOM + 10 screenshots + qa-report.md
npm run build:extension  # Exports unpacked Chrome Extension MV3 to ./vagapilot-extension/
npm run mcp              # Starts local VagaPilot MCP Server (stdio)
```

### 5. Load Chrome Extension Locally
1. Run `npm run build:extension` (or download the ZIP inside the app under **Settings → Chrome Extension**).
2. Open `chrome://extensions` in Chrome, enable **Developer mode**, and click **Load unpacked** pointing to `./vagapilot-extension/`.
3. Pin VagaPilot, open any Ashby/Greenhouse/Gupy/LinkedIn job, and test the live Side Panel.

---

## Version Timeline (Changelog Summary)

> Note: AI Studio's cloud container does not expose a `.git` repository, so project history is tracked by semantic milestones (`v1.0` → `v2.3`). When moving to local Antigravity, initialize Git (`git init && git add . && git commit -m "chore: import VagaPilot v2.3 from AI Studio"`) to begin commit-linked tracking.

| Version | Milestone | Highlights |
| --- | --- | --- |
| **v1.0** | Core Platform & Firebase | React 19 + Express BFF, Ashby EN & Gupy PT-BR simulators, deterministic match scoring, Resume Studio, Job Tracker, Mock Interview, LGPD PII redactor, Firebase Auth/Firestore security rules. |
| **v1.5** | Chrome MV3 Extension + MCP/QA Foundation | Native Side Panel extension (zero iframe), CORS + same-origin tab relay fixing "Activate Session", initial `.agent/skills/`, `.agent/workflows/`, `mcp/vagapilot-mcp-server.ts`, and `scripts/qa-agent.mjs`. |
| **v2.0** | Owl-Apply UX & URL Normalization | Job-site-only activation (blocks WhatsApp/non-job sites), `normalizeJobUrl()` cache isolation across different jobs, reliable opening on Greenhouse embeds (e.g., AssureSoft `?gh_jid=`). |
| **v2.1** | LinkedIn Email Apply + Gmail OAuth | `LinkedInEmailApply.tsx`, `gmailService.ts` (MIME + PDF attachment, RFC 2047 UTF-8, CRLF protection), Honest Truth-Locked CV Tailor (`/api/ai/tailor-resume-honest`), Gmail confirmation modal. |
| **v2.2** | Android PWA + Google Drive QA Export | `vite-plugin-pwa`, Web Share Target `/?shared=1`, mobile bottom nav, Google Drive OAuth (`drive.file`), `QaDriveReport.tsx` exporting Google Doc + screenshots. |
| **v2.3** | Progressive Dual-Tier Speed, Multi-Session Extension, Full Autofill & Antigravity Handoff | 3-layer match pipeline (`0ms` local pre-scan → `~5–14s` Flash-Lite `LOW` → 1-click `Deep Audit (Hydrogen)` + 24h cache), per-URL isolated extension sessions, short human cover notes (95–135w), full AssureSoft DOM autofill (`<select>`, `Country (Residence)`, Monthly USD, PDF `DataTransfer` upload, honeypot guard), `.md` QA export, Living SDD, Bilingual Skill & `/init` bootstrap. |
| **v2.3.1** | Exhaustive JD Skill Recall, Synonym Matching & Clean AssureSoft DOM Scraping | Fixed omitted JD skills (`Event-driven architectures`, `MUI / Ant Design / TanStack`) via 0ms `extractJdCatalogSkills()` recall hints + anti-cherry-picking `/api/ai/match` (`v3` cache), synonym/hyphen normalization in `scoring.ts` & MV3 extension (`v2.3.1`), form-stripped 14k-char DOM extraction + real role heading detection, non-truncating `compactResumeForMatch`, and exhaustive `ThinkingLevel.LOW` PDF resume parsing (`normalizeExtractedResumeText`). |

---

## Documentation & Agent Skills Index

- **LLM Quick Bootstrap (`/init`):** [`.agent/workflows/init.md`](.agent/workflows/init.md) · [`docs/INIT_LLM_CONTEXT.md`](docs/INIT_LLM_CONTEXT.md)
- **Living Software Design Document (SDD + Mermaid Diagrams):** [`docs/SDD_VAGAPILOT.md`](docs/SDD_VAGAPILOT.md)
- **Chronological Chat History & Versioned Changelog:** [`docs/HISTORICO_CHAT_VAGAPILOT.md`](docs/HISTORICO_CHAT_VAGAPILOT.md)
- **Security Spec & Firestore Blueprint:** [`security_spec.md`](security_spec.md) · [`firebase-blueprint.json`](firebase-blueprint.json) · [`firestore.rules`](firestore.rules)
- **Latest QA Verification Report:** [`public/qa-reports/latest/qa-report.md`](public/qa-reports/latest/qa-report.md)
- **Reusable Antigravity Skills (`.agent/skills/`):**
  - `bilingual-engineering-mindset` — Think critically in English; respond contextually in PT-BR.
  - `sdd-living-docs` — Incrementally maintain `docs/SDD_VAGAPILOT.md`, changelog, and `README.md`.
  - `vagapilot-antigravity-handoff` — Local Antigravity migration, real Chrome Extension Playwright testing & roadmap.
  - `vagapilot-qa-agent` — Automated post-prompt QA & visual self-healing loop.
  - `chrome-extension-sync` — Manifest V3 Side Panel development, syntax validation, and bundle export.
