# VagaPilot — AI Career & Job Application Copilot

**VagaPilot** is a privacy-first, local-first AI career platform and Chrome Side Panel copilot built for international tech roles (**Ashby, Greenhouse, Lever, LinkedIn, Workday**) and the Brazilian market (**Gupy, CLT/PJ, LGPD PII redaction**).

> **Ready for Google Antigravity Local Handoff:** This repository ships with reusable Agent Skills (`.agent/skills/*/SKILL.md`), Antigravity workflows (`.agent/workflows/init.md`, `.agent/workflows/post-prompt-qa.md`), a full living Software Design Document (`docs/SDD_VAGAPILOT.md`), a versioned changelog/chat timeline (`docs/HISTORICO_CHAT_VAGAPILOT.md`), an LLM bootstrap guide (`docs/INIT_LLM_CONTEXT.md`), an MCP server (`mcp/vagapilot-mcp-server.ts`), and an automated Playwright QA agent (`scripts/qa-agent.mjs`).

---

## Core Capabilities

- **Copilot Workspace & ATS Simulators:** Interactive **Ashby International (EN)** and **Gupy Brazil (PT-BR)** simulators + **Live Job Paste** mode with SSRF-safe URL fetching.
- **Progressive 3-Layer Match Engine:**
  1. **0ms Local Pre-Scan (`computeInstantLocalPreScan`):** Immediate matched/missing stack preview.
  2. **~5–14s Fast Reasoning Pass (`gemini-3.1-flash-lite` + `ThinkingLevel.LOW`):** Structured evidence extraction with deterministic TypeScript scoring (`35% Skills + 45% Requirements [2x critical] + 20% Responsibilities`).
  3. **Optional 1-Click `Deep audit` (`gemini-4-hydrogen` + `ThinkingLevel.LOW`):** Cached for 24h in SHA-256 server cache (0ms on repeat visits).
- **1-Click Smart Autofill (`Fill Application for Me`):** Handles `<input>`, `<select>`, ARIA `[role="combobox"]`, `Country (Residence)`, CEFR English levels (`A1`–`C2`), Monthly USD / BRL salary formatting, programmatic PDF attachment into `<input type="file">` (including hidden dropzones via `DataTransfer`), AI screening Q&A fallback, and anti-spam honeypot protection (`Leave this field blank`).
- **Authentic Short Cover Note Generator:** Strictly 95–135 words, 2 direct paragraphs citing 1–2 real resume projects, cliché-free.
- **Live Multi-ATS Verified Job Harvester (`POST /api/jobs/harvest`):** Queries 7 official public job APIs in parallel (**Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive, Jobicy**) with 5-minute caching, deterministic CV ranking, and real non-expired apply URLs.
- **Anti-Scam & Brazil/LATAM Eligibility Shield (`src/core/scamDetector.ts`):** Scores every job and recruiter email `0–100` (`verified`, `caution`, `high_risk`), flags upfront fees, Telegram/WhatsApp-only interviews, URL shorteners, free webmail recruiters (`@gmail.com`), and ghost jobs (>60 days), while auto-hiding `US/EU-Only` residency traps so Brazil/LATAM-eligible remote USD/EUR roles rise to the top.
- **v4.5.3 Application Journal + Application Profile:** every tracked application can store exactly what was submitted — ATS application id/link, screening questions and answers, intro/cover text, and highlighted skills — and shows it in the job detail (**Minhas Candidaturas → Diário da candidatura**) for later review. Paste plain text (`P:` / `R:` lines) or a JSON record emitted by an agent such as Claude in Chrome. **Conta & Preferências → Perfil de candidatura** stores current salary, expected range and motivations so autofill answers *"Qual a sua última/atual remuneração?"*, *"expectativa salarial"* and *"fatores que influenciaram a candidatura"* without asking twice (device-local).
- **v4.5 LinkedIn Posts + DM Interviews + Opt-in Claude:** Off-stack-aware Daily Radar ranking (primary-language gate, explainable `rankReasons`), **Posts do LinkedIn** triage in Vagas do Dia (deterministic 0-token buckets: e-mail / form / DM / review, from the 1-click LinkedIn search scan, saved posts, paste, or the 07:00 public Google-grounded search), LinkedIn conversation interview detection (paste box, Side Panel on `linkedin.com/messaging`, and LinkedIn message-notification e-mails), recruiter/agency fields in the tracker, opt-in Claude Sonnet provider for Deep Audit (`LLM_PROVIDER_MATCH=claude`, monthly USD cap), and a Windows Task Scheduler kit for the 07:00 radar (`docs/AUTOMATIONS.md`). Nothing is sent or submitted automatically.
- **v4.4 Interview Radar (`Gmail → My Applications → Google Calendar` + Antigravity `23:00` Automation):** Read-only Gmail scan (`gmail.readonly`) with a deterministic zero-token classifier (`src/core/interviewSyncEngine.ts`) that rejects rejections, job-alert digests, plain ACKs and VagaPilot receipts, extracts PT-BR/EN date-times plus Meet/Zoom/Teams/Calendly links, and queues human-in-the-loop cards in **My Applications** (`Approve: Interview + Google Calendar` · `Move to Interview only` · `Dismiss`). Calendar events are created with zero attendees (`sendUpdates=none`) only after explicit approval, with a pre-filled Google Calendar template fallback.
- **v4.1 Daily Morning Job Radar (`Vagas do Dia` + Antigravity `07:00` Scheduled Automation):** Standalone zero-token crawler (`npm run harvest:daily` → `data/daily-recommendations.json`) scheduled daily at `07:00 America/Fortaleza` (`48h` freshness window, permanent dismissal memory, zero skill fabrication) feeding a hybrid **Focus (Tinder-style `←`/`→`/`S`/`Z`) + Quick List** triage workspace wired 1-click into the Express Queue.
- **v4.x Express Queue (`Pre-Compute + Smart Routing + 1-Click Side Panel Submit`):** Deterministically routes each verified lead (`direct_email` via open Gmail API vs. `assisted_sidepanel` for Ashby/Greenhouse/Gupy human-verified portals vs. `auto_eligible`), pre-computes stack match and truth-locked pitches in `<5ms`, syncs in `0ms` via `bridge.js` (`vp_express_queue`) into the Chrome Side Panel (`v4.1.0`), and turns a 15-minute form into an ~8-second human review + 1-click `Submit & Next Tab`.
- **Personal Playwright Autopilot (`npm run autopilot` & `/api/autopilot/*`):** Opens selected ATS forms (including cross-origin Greenhouse iframes and strict-CSP Ashby pages) in real Playwright Chromium, attaches the user's real uploaded CV PDF natively, handles async `Location`/`School`/`Degree`/`Discipline` comboboxes, Education/Experience `+ Add` repeaters, and AI screening answers, hides already-applied roles from future searches, verifies real post-submit confirmation vs. validation errors vs. CAPTCHA/email security codes cleanly (`needs_human_captcha` with 1-click Express Queue promotion, never bypassing CAPTCHAs), and sends structured Gmail tracking receipts (`[VP-TRACK-ID: ...]`).
- **Batch Recruiter Email Queue + 1-Click Copy/PDF (`LinkedInEmailApply.tsx`):** Paste multiple LinkedIn hiring posts separated by `---`, run `0ms` offline scam vetting on recruiter emails, download tailored PDF + copy body in 1 click, or send sequentially via Gmail (`gmail.send`) with 3.5s spacing and Job Tracker logging.
- **OwlApply-Inspired Chrome Side Panel (`v4.2.0`, MV3):** Native HTML/CSS/JS panel (zero `<iframe>`), Express Queue `v4.2` top bar (`Copy Pitch 0s` + `✓ Applied + Next →`), PT-BR/EN auto-localization, crisp PNG brand icons (`16/48/128`), dedicated DOM extractors (`remoteok.com`, `hiring.cafe`, `linkedin.com`, Greenhouse, Ashby, Lever, Gupy), 3-tier criticality (`Crítico` / `Importante` / `Desejável`), graded skills (`✓` strong / `◐` partial / `✕` missing), 4-tier requirement matching (`Excelente` / `Bom` / `Regular` / `Não mencionado` + honest `X/Y` counters), 3 quick actions (`Salvar vaga`, `Gerar carta de apresentação`, `Reescrever currículo`), universal async React-Select + Education/Experience repeater autofill, and live same-origin CV sync.
- **Production Hardening & Self-Hosted Docker:** Sliding-window AI rate limiter (`60 req/min`), optional per-user Gemini API key header (`X-Gemini-Api-Key`), zero-PII `/api/metrics`, `/privacy` & `/terms` legal routes, and ready-to-run `Dockerfile`.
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

### 4. Verification, QA, Autopilot & Extension Commands
```bash
npm run lint             # TypeScript strict check (tsc --noEmit)
npm test                 # 31 deterministic unit tests (node:test via tsx)
npm run build            # Production Vite + PWA bundle
npm run build:extension  # Exports unpacked Chrome Extension MV3 + PNG icons to ./vagapilot-extension/
npm run autopilot        # Personal Playwright Autopilot CLI (defaults to safe --mode=dry_run)
npm run qa               # Full Playwright E2E + live AssureSoft DOM + screenshots + qa-report.md
npm run qa:10sites       # 10 live ATS sites autofill & Education/Experience repeater test
npm run sim:user         # Real-User Recife/PT-BR Playwright Persona + Gemini Vision UX Critic
npm run qa:cleanroom     # Context-Isolated Clean-Room Black-Box QA (5x spam-click, SSRF UI, overflow)
npm run security:strict  # Autonomous AppSec & AI Security Agent (0 CRITICAL/HIGH gate)
npm run agents:deps      # Dependency & Supply-Chain Guardian (outdated, CVEs, Dependabot check)
npm run agents:all       # Parallel Multi-Agent Fleet Orchestrator (runs all gates simultaneously)
npm run mcp              # Starts local VagaPilot MCP Server (stdio)
```

### 5. Docker Self-Hosted Run
```bash
docker build -t vagapilot .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key vagapilot
```

### 6. Load Chrome Extension Locally
1. Run `npm run build:extension` (or click **Baixar Extensão Chrome (.zip)** inside the top-right Account menu).
2. Open `chrome://extensions` in Chrome, enable **Developer mode**, and click **Load unpacked** pointing to `./vagapilot-extension/`.
3. Pin VagaPilot, open any Greenhouse/Ashby/Lever/Workable/Gupy/LinkedIn job, and use the Side Panel.

---

## Version Timeline (Changelog Summary)

> Releases are tagged in Git (`vX.Y.Z`). Early milestones (`v1.0`–`v2.3`) predate the repository and are summarized here.

| Version | Milestone | Highlights |
| --- | --- | --- |
| **v1.0** | Core Platform & Firebase | React 19 + Express BFF, Ashby EN & Gupy PT-BR simulators, deterministic match scoring, Resume Studio, Job Tracker, Mock Interview, LGPD PII redactor, Firebase Auth/Firestore security rules. |
| **v1.5** | Chrome MV3 Extension + MCP/QA Foundation | Native Side Panel extension (zero iframe), CORS + same-origin tab relay fixing "Activate Session", initial `.agent/skills/`, `.agent/workflows/`, `mcp/vagapilot-mcp-server.ts`, and `scripts/qa-agent.mjs`. |
| **v2.0** | Owl-Apply UX & URL Normalization | Job-site-only activation (blocks WhatsApp/non-job sites), `normalizeJobUrl()` cache isolation across different jobs, reliable opening on Greenhouse embeds (e.g., AssureSoft `?gh_jid=`). |
| **v2.1** | LinkedIn Email Apply + Gmail OAuth | `LinkedInEmailApply.tsx`, `gmailService.ts` (MIME + PDF attachment, RFC 2047 UTF-8, CRLF protection), Honest Truth-Locked CV Tailor (`/api/ai/tailor-resume-honest`), Gmail confirmation modal. |
| **v2.2** | Android PWA + Google Drive QA Export | `vite-plugin-pwa`, Web Share Target `/?shared=1`, mobile bottom nav, Google Drive OAuth (`drive.file`), `QaDriveReport.tsx` exporting Google Doc + screenshots. |
| **v2.3** | Progressive Dual-Tier Speed, Multi-Session Extension, Full Autofill & Antigravity Handoff | 3-layer match pipeline (`0ms` local pre-scan → `~5–14s` Flash-Lite `LOW` → 1-click `Deep Audit (Hydrogen)` + 24h cache), per-URL isolated extension sessions, short human cover notes (95–135w), full AssureSoft DOM autofill (`<select>`, `Country (Residence)`, Monthly USD, PDF `DataTransfer` upload, honeypot guard), `.md` QA export, Living SDD, Bilingual Skill & `/init` bootstrap. |
| **v2.3.1** | Exhaustive JD Skill Recall, Synonym Matching & Clean AssureSoft DOM Scraping | Fixed omitted JD skills (`Event-driven architectures`, `MUI / Ant Design / TanStack`) via 0ms `extractJdCatalogSkills()` recall hints + anti-cherry-picking `/api/ai/match` (`v3` cache), synonym/hyphen normalization in `scoring.ts` & MV3 extension (`v2.3.1`), form-stripped 14k-char DOM extraction + real role heading detection, non-truncating `compactResumeForMatch`, and exhaustive `ThinkingLevel.LOW` PDF resume parsing (`normalizeExtractedResumeText`). |
| **v2.4.0** | v1.0 Real-User Product Refocus & PT-BR Auto-Localization | Auth-first onboarding (zero pre-loaded Lucas Ferreira demo CV), 4-tab clean user nav, feature-flag gated Dev Mode, Recife/PT-BR & EN auto-localization, live CV sync to Chrome Side Panel, Real-User Persona Simulator + Gemini Vision UX Critic (`npm run sim:user`). |
| **v2.5.0** | OwlApply Side Panel Parity, 4-Tier Matching & 10-Site Autofill | 4-tier requirement scoring (`Excelente`/`Bom`/`Regular`/`Não mencionado` + `Crítico`/`Desejável`), OwlApply-inspired Side Panel with quick actions (`Salvar vaga`, `Gerar carta`, `Reescrever currículo`), Education/Experience `+ Add` repeater engine verified across 10 live ATS sites (`npm run qa:10sites`). |
| **v3.0.0** | Personal Job Hunter, Anti-Scam Shield, Live Multi-ATS Harvester & Autopilot | `scamDetector.ts` (0–100 trust score + Brazil/LATAM geo-eligibility filter), `liveJobHarvester.ts` (7 official ATS/job APIs), `autopilotRunner.ts` + CLI (`npm run autopilot`) with Dry-Run/Auto-Submit + clean CAPTCHA handoff, Batch Recruiter Email Queue + 1-click Copy/PDF, rate limiter + custom Gemini key + `/api/metrics` + `/privacy` + `/terms` + PNG brand icons + `Dockerfile`. |
| **v3.1.0** | AI Token Monitor, Paginated CV-Deep Harvester, Organic LinkedIn (≤7d), Universal React-Select Autofill & Zero-Freeze Extension `v2.6.0` | Live Gemini token telemetry (`tokenTracker.ts` + `TokenUsageWidget.tsx` + `/api/tokens/*`), Deep Audit optimization plan (`docs/DEEP_AUDIT_LATENCY_PLAN.md`), 20/page diversified & CV-deep `liveJobHarvester.ts` (479+ scanned, fixes Greenhouse HTML entities & `"Less"`/`"Go"` false positives), `linkedinOrganicHunter.ts` (≤7d jobs + recruiter posts auto-routed to Email/Autopilot), 15/15 live VTEX Greenhouse React-Select autofill, lightweight zero-freeze Chrome Extension `v2.6.0` (auto-disabled on `localhost:3000`), and `vagapilot-clean-code-refactor` skill. |
| **v3.2.0** | Parallel Deep Audit Optimization, Daily/Weekly/Monthly Token Quotas, Auth Splash Guard, Background Deep Audit & OSS Multi-LLM Strategy | Phases 1–3 Deep Audit optimization (`stripJdBoilerplate`, lean schema + deterministic `status`/`aligned`, parallel dual-call `gemini-4-hydrogen` + 7-day disk cache `data/match-cache.json`), GitHub Copilot-style Daily/Weekly/Monthly spent-vs-remaining token budget bars, zero-flash Auth/Cloud hydration splash on `localhost:3000`, MV3 background-persisted Deep Audit (`VP_BG_DEEP_AUDIT`), and PO + Multi-LLM (`Gemini`/`Claude`/`OpenAI`/`Ollama`) Open-Source launch blueprint (`docs/VAGAPILOT_OPENSOURCE_STRATEGY.md`). |
| **v3.3.0** | Autonomous Security Guardian Agent, Skill, MCP Tool & Full AppSec Hardening (`100/100`) | Created `vagapilot-security-guardian` skill, `/security-audit` workflow, executable `scripts/security-agent.mjs` (`npm run security:strict`), and MCP tool `vagapilot_security_audit`. Hardened `server.ts` (`127.0.0.1` loopback default, DNS-rebinding Host allowlist, Cross-Site CSRF guard, defensive HTTP headers, `<UNTRUSTED_JOB_POSTING>` OWASP LLM01 defense), `autopilotRunner.ts` (pre/post-redirect SSRF guard + eliminated `eval`), Chrome MV3 (`sender.id` + `http(s)` checks), and patched `@grpc/grpc-js >= 1.14.0` (0 CRITICAL / 0 HIGH CVEs). |
| **v3.4.0** | 4-Layer Deep Audit Idempotency Lock & Portable Parallel Multi-Agent Fleet Architecture | Fixed Deep Audit rapid double-click bug across UI (`disabled` + `useRef`/`state.loading`), MV3 Service Worker (`bgInFlightPromises`), and Express server (`INFLIGHT_MATCHES` promise coalescing). Built industry-standard Parallel Multi-Agent Fleet (`npm run agents:all`, MCP `vagapilot_run_agent_fleet`, `.github/workflows/multi-agent-ci.yml`, `.github/dependabot.yml`) with Clean-Room Black-Box QA (`npm run qa:cleanroom`), Dependency Guardian (`npm run agents:deps`), Security Guardian, and reusable skills (`clean-room-blackbox-qa`, `multi-agent-engineering-standard`) + `docs/MULTI_AGENT_BLUEPRINT.md`. |
| **v3.5.0** | 3-Way Parallel Hydrogen Deep Audit Default & 100% 1-to-1 Gupy/ATS Extraction Parity | Made 3-way parallel `gemini-4-hydrogen` (`skills` \| `requirements` \| `responsibilities` + 35s `AbortSignal.timeout` + 7-day `hydrogen-v7::` disk cache) the default Match Analysis across Web App, Express API, and Chrome Extension `v2.7.0` (`vp_scan_cache_v5`). Expanded `SKILL_SYNONYM_CATALOG` for Mobile/Observability/Push/CI stacks, stripped Gupy PT-BR benefits/process boilerplate, fixed DOM container selection for multi-section ATS pages, and enforced strict 1-to-1 JD-grounded extraction with zero CV-skill leakage. |
| **v3.6.0** | GitHub Branch Protection Ruleset, CodeQL SARIF Scanning & LCOV Coverage Gate (`>= 75%`) | Protected `main` via active GitHub Ruleset (`Repository admin` bypass, deletion/force-push lock, PR gate + Copilot Code Review). Added `.github/workflows/codeql.yml` (`security-extended` + `security-and-quality` SARIF scan) and zero-dependency Node V8 LCOV coverage gate (`npm run test:coverage` + `coverage-gate` job in `multi-agent-ci.yml`, baseline **85.7% lines**). |
| **v3.7.0** | Production Auth Guard, DNS-Resolved SSRF Defense, Bundled `dist/server.mjs`, Non-Root Docker & Bundle Splitting | Hardened all external audit findings: fail-closed `APP_ACCESS_TOKEN` (`timingSafeEqual`) API auth + `/api/qa/*` disabled in prod, `validatePublicJobUrlWithDns` blocking DNS SSRF (`localtest.me`), `esbuild` `dist/server.mjs` fixing `npm start`, non-root `node:24-alpine` `Dockerfile` (no `npx`), expanded rate limiting + `trust proxy` + `ALLOWED_EXTENSION_IDS`, MIT `LICENSE`, removed `bun.lock`/`dev-dist/` from Git, cleaned `package.json`, and Vite vendor chunk splitting (`1.79 MB -> 592 kB` main chunk). |
| **v3.8.0** | Live Browser Bug-Sweep, 4x Faster PDF Parse, Bulletproof 503/Quota Failover, Strict Geo-Filter & Tracker Auto-Applied | Fixed 6 real bugs found via live visible-browser E2E + UX Critic (`92/100`): TopNav overlap/clipping, 22s timeout + 2x `flash-lite` failover on `gemini-4-hydrogen` 503/Free-Tier quota spikes, `ThinkingLevel.MINIMAL` PDF parse (`60s -> 12.8s`) + PUA glyph stripping, PcD *laudo*/accessibility/Education-repeater autofill guards (`v2.8.0` extension), multi-country US/EU/APAC geo-filter, PT-BR `CopilotDrawer`, and URL-deduplicated automatic `Applied` tracking. |
| **v4.0.0** | Express Queue | Pre-computed assisted Express Queue, Side Panel sync (`vp_express_queue`), anti-theater QA probe. |
| **v4.1.0** | Vagas do Dia | Zero-token Daily Radar crawler (`npm run harvest:daily`) + Focus/List triage UI. |
| **v4.2.0** | Match Engine calibration | Verbatim 0-token HTML extractor, 3-tier criticality, graded skills, deterministic fallback. |
| **v4.3.0** | Zero mock data | Firestore seed purge, inline PDF preview before Gmail send, auto PT/EN CV, ATS audit cache. |
| **v4.4.0** | Interview Radar | Gmail → Minhas Candidaturas → Google Agenda with 1-click human approval. |
| **v4.5.0–4.5.2** | LinkedIn posts, DM interviews, opt-in Claude, LinkedIn safe mode | See [`docs/BACKLOG_V4_5.md`](docs/BACKLOG_V4_5.md). The extension never scripts `linkedin.com`. |
| **v4.5.3** | Application Journal + Application Profile | Reviewable record of every answer sent; current salary / range / motivation autofill; QA probes no longer overwrite the real Express Queue (`dryRun`). Validated by applying to real jobs with Claude in Chrome. |

---

## Documentation & Agent Skills Index

- **Agent Operating Manual:** [`AGENTS.md`](AGENTS.md) · [`CLAUDE.md`](CLAUDE.md) (Claude Code) · [`GEMINI.md`](GEMINI.md) · [`docs/README.md`](docs/README.md) · [`docs/HANDOFF_CLAUDE_CODE.md`](docs/HANDOFF_CLAUDE_CODE.md)
- **Claude Code skills (`.claude/skills/`):** same skills as `.agent/skills/` plus `vagapilot-assisted-apply-runbook` (applying with Claude in Chrome and logging the Application Journal).
- **Canonical Engineering Specs ("Do Prompt à Produção"):**
  - [`docs/01-spec-funcional.md`](docs/01-spec-funcional.md) — Functional Spec & Business Rules (`R1–R6`)
  - [`docs/02-spec-tecnica.md`](docs/02-spec-tecnica.md) — Technical Spec, APIs & Security Controls
  - [`docs/03-design-system.md`](docs/03-design-system.md) — Design System, UX States & WCAG 2.2 AA Accessibility
  - [`docs/04-prd.md`](docs/04-prd.md) — Consolidated PRD & Non-Functional Requirements
  - [`docs/criterios-aceitacao.md`](docs/criterios-aceitacao.md) — Verifiable BDD Acceptance Criteria
- **LLM Quick Bootstrap (`/init`):** [`.agent/workflows/init.md`](.agent/workflows/init.md) · [`docs/INIT_LLM_CONTEXT.md`](docs/INIT_LLM_CONTEXT.md)
- **Living Software Design Document (SDD + Mermaid Diagrams + ADRs):** [`docs/SDD_VAGAPILOT.md`](docs/SDD_VAGAPILOT.md)
- **AI Costs & Model Routing (measured spend, which model per task, token-saving habits):** [`docs/CUSTOS_IA.md`](docs/CUSTOS_IA.md)
- **Chronological Chat History & Versioned Changelog:** [`docs/HISTORICO_CHAT_VAGAPILOT.md`](docs/HISTORICO_CHAT_VAGAPILOT.md)
- **Security Spec & Firestore Blueprint:** [`security_spec.md`](security_spec.md) · [`firebase-blueprint.json`](firebase-blueprint.json) · [`firestore.rules`](firestore.rules)
- **Latest QA Verification Report:** [`public/qa-reports/latest/qa-report.md`](public/qa-reports/latest/qa-report.md)
- **Reusable Antigravity Skills (`.agent/skills/`):**
  - `bilingual-engineering-mindset` — Think critically in English; respond contextually in PT-BR.
  - `sdd-living-docs` — Incrementally maintain `docs/SDD_VAGAPILOT.md`, changelog, and `README.md`.
  - `vagapilot-antigravity-handoff` — Local Antigravity migration, real Chrome Extension Playwright testing & roadmap.
  - `vagapilot-qa-agent` — Automated post-prompt QA & visual self-healing loop.
  - `chrome-extension-sync` — Manifest V3 Side Panel development, syntax validation, and bundle export.
