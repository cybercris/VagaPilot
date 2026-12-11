# VagaPilot — AI Career & Job Application Copilot

**VagaPilot is a local-first job-application copilot: a React 19 web app, an Express BFF with Gemini, and a Manifest V3 Chrome Side Panel that matches your CV against a job, fills ATS forms with your review, and tracks every application.**

> **Why it exists:** paid browser agents (Claude in Chrome, Gemini in Chrome) can now search and apply for you, but not everyone pays for Claude Pro or Gemini Pro. VagaPilot is built for **manual job search assisted by a personal Gemini API key, aiming at the free tier**: you search and decide, it matches, drafts and tracks. It is also a fallback when paid-agent quotas run out. No longer actively developed; kept as a public engineering case study.

![Match score view: deterministic score with critical / important / nice-to-have requirements](public/qa-reports/latest/04-scenario3-match-score.png)

## Run it locally

Prerequisites: Node.js `>= 22` and a Gemini API key.

```bash
cp .env.example .env     # set GEMINI_API_KEY
npm install
npm run dev              # http://127.0.0.1:3000 (Express BFF + Vite)
```

On `127.0.0.1` the API needs no extra configuration. Sign in with Google in the app to sync data to Firestore.

### Docker (production mode)

```bash
docker build -t vagapilot .
docker run -p 3000:3000 \
  -e GEMINI_API_KEY=your_key \
  -e ALLOWED_USER_EMAILS=you@example.com \
  vagapilot
```

In production every `/api/*` route except `/api/health` requires the Firebase ID token of a signed-in account listed in `ALLOWED_USER_EMAILS` (the web app sends it automatically). Without `ALLOWED_USER_EMAILS` or `APP_ACCESS_TOKEN` the API fails closed with `503`. On a public host also set `ALLOWED_HOSTS=<your-hostname>`, and `TRUST_PROXY=1` only if a reverse proxy you control (e.g. Cloud Run) sits in front. See [`.env.example`](.env.example).

### Chrome extension

1. `npm run build:extension` writes `./vagapilot-extension/`.
2. Open `chrome://extensions`, enable **Developer mode**, **Load unpacked** → `./vagapilot-extension/`.
3. Open a Greenhouse / Ashby / Lever / Workable / Gupy job page and use the Side Panel.

## Quality gates (what the numbers mean)

```bash
npm run lint             # tsc --noEmit
npm test                 # node:test unit tests (151 tests across 29 files)
npm run test:coverage    # same tests + V8 line coverage gate (>= 75%)
npm run build            # client bundle + dist/server.mjs
npm run security:strict  # automated security checklist + npm audit (0 CRITICAL / 0 HIGH gate)
npm run agents:all       # runs the gates above in parallel
```

- **Coverage is coverage of tested modules:** V8 only measures files that a test loads. At the last run that was 37 of the 68 files under `src/` (87.5% of their lines). React components and browser/SDK glue have no unit tests; the coverage report lists every file it does not cover.
- **The security score is a self-made automated checklist** (pattern checks such as auth guard, SSRF guard, headers, non-root Docker, plus `npm audit`). It is not a penetration test or an independent audit. CodeQL runs separately in CI.
- CI (`.github/workflows/multi-agent-ci.yml`) also builds the Docker image, starts it and checks `/api/health` and that a protected route returns `401` without a token.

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
- **Personal Playwright Autopilot (`npm run autopilot` & `/api/autopilot/*`, local development only):** Opens selected ATS forms (including cross-origin Greenhouse iframes and strict-CSP Ashby pages) in real Playwright Chromium, attaches the user's real uploaded CV PDF natively, handles async `Location`/`School`/`Degree`/`Discipline` comboboxes, Education/Experience `+ Add` repeaters, and AI screening answers, hides already-applied roles from future searches, verifies real post-submit confirmation vs. validation errors vs. CAPTCHA/email security codes cleanly (`needs_human_captcha` with 1-click Express Queue promotion, never bypassing CAPTCHAs), and sends structured Gmail tracking receipts (`[VP-TRACK-ID: ...]`).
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

## Release history

See [`CHANGELOG.md`](CHANGELOG.md).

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
