# VagaPilot — Living Software Design Document (SDD)

> **Document Status:** Living Document (Active — v2.4 / Real-User v1.0 Pivot)  
> **Owner:** VagaPilot Engineering  
> **Update Rule:** Every new feature, external integration, API route, database schema change, or architectural trade-off MUST increment this document (see Section 9: *Incremental Maintenance Protocol* and `.agent/skills/sdd-living-docs/SKILL.md`).

---

## 1. System Context & High-Level Topology

VagaPilot follows a **BFF (Backend-for-Frontend) + Privacy-First Hybrid Client** architecture:
- **Client Surfaces:**
  1. **Web SPA / Android Mobile PWA** (`React 19`, `Vite 8`, `Tailwind CSS 4`, `vite-plugin-pwa`).
  2. **Chrome Extension Manifest V3 Side Panel** (`chromeExtensionBuilder.ts` generating native `manifest.json`, `background.js`, `content.js`, `sidepanel.html/css/js` — zero `<iframe>`).
- **BFF Server (`server.ts` on Port `3000`):**
  - Serves Vite middleware in dev (or static `dist/` in production).
  - Acts as the sole security boundary holding `GEMINI_API_KEY` (never exposed to browser).
  - Enforces LGPD PII redaction (`piiSanitizer.ts`), SSRF validation (`urlUtils.ts`), CORS for `chrome-extension://`, and 24h SHA-256 caching for match analysis.
- **Client-Direct Cloud Integrations (Zero Server Token Storage):**
  - **Firebase Auth + Cloud Firestore:** per-user private cloud sync (`ownerUid` isolated).
  - **Google Workspace OAuth (`gmail.send`, `drive.file`):** strictly client-side OAuth access tokens kept in memory (never `localStorage`, never stored on the BFF).

```mermaid
flowchart TB
  subgraph Edge["Client Layer (Browser / Mobile / Extension)"]
    SPA["Web SPA\n(React 19 + TS + Tailwind)\n8 Modular Workspaces"]
    PWA["Android PWA\n(manifest.webmanifest +\nWeb Share Target /?shared=1)"]
    EXT["Chrome Extension MV3\n(Native Side Panel + Content Script\n+ Per-URL Multi-Session Cache)"]
  end

  subgraph BFF["Backend-for-Frontend (Express — server.ts :3000)"]
    MW["Middleware Layer\n(JSON 4mb, Extension CORS,\nLGPD PII Sanitizer, SSRF Guard)"]
    AI_ROUTES["/api/ai/* Routes\n(14 Endpoints + Dual-Tier Router)"]
    CACHE[("In-Memory SHA-256 Cache\n(24h TTL, 200 entries)\nPrefers Deep Hydrogen hits")]
    QA_ROUTES["/api/qa/latest/*\n(JSON + Markdown Report Server)"]
  end

  subgraph GoogleAI["Google Gemini API (@google/genai)"]
    LITE["gemini-3.1-flash-lite\n• MINIMAL: Extract, Autofill, Parse, Translate\n• LOW: Fast Match (~5-14s), Short Cover Note, Honest Tailor"]
    HYDRO["gemini-4-hydrogen\n• LOW: Deep Audit Match (1-click),\n  Deep Honest Tailor, Complex Fallback"]
  end

  subgraph CloudDirect["Direct Client-Side Cloud Integrations"]
    FBAUTH["Firebase Auth\n(Google Sign-In)"]
    FS[("Cloud Firestore\n/users/{uid}/*\n(Default-Deny Rules)")]
    GMAIL["Gmail REST API v1\n(Scope: gmail.send)\nMIME + PDF Attachment"]
    DRIVE["Google Drive REST API v3\n(Scope: drive.file)\nFolder + Google Doc + .md + PNGs"]
  end

  subgraph External["External Web Targets"]
    ATS["Live ATS Portals\n(Ashby, Greenhouse, AssureSoft,\nLever, Workday, Gupy, LinkedIn)"]
    HCAFE["Hiring.cafe\n(Encoded Search Launcher)"]
  end

  SPA --> MW
  PWA --> MW
  EXT -->|Direct CORS or Same-Origin Tab Relay| MW
  MW --> AI_ROUTES
  MW --> QA_ROUTES
  AI_ROUTES <--> CACHE
  AI_ROUTES --> LITE
  AI_ROUTES --> HYDRO
  AI_ROUTES -->|SSRF-Validated HTTP Fetch| ATS

  SPA <--> FBAUTH
  SPA <--> FS
  SPA -->|In-Memory OAuth Bearer + Confirm Modal| GMAIL
  SPA -->|In-Memory OAuth Bearer + Confirm Modal| DRIVE
  SPA -->|Deep Link| HCAFE
  EXT -->|Read Live DOM + Inject Values & PDF DataTransfer| ATS
```

---

## 2. Frontend Module Architecture (SPA / Micro-Feature Boundaries)

The frontend is organized into cleanly decoupled feature workspaces (`src/components/`) backed by pure deterministic TypeScript engines (`src/core/`):

```mermaid
flowchart LR
  App["App.tsx\n(Global State, Active CV,\nTheme, Share Target Router,\nFirebase Cloud Sync)"]

  subgraph Workspaces["8 Feature Workspaces (src/components/)"]
    W1["CopilotWorkspace.tsx\n+ CopilotDrawer.tsx\n(Ashby/Gupy Sim + Live Paste)"]
    W2["ExploreJobs.tsx\n(Hiring.cafe + AI Discovery)"]
    W3["LinkedInEmailApply.tsx\n(Post Parser + Honest Tailor + Gmail)"]
    W4["ResumeStudio.tsx\n+ ResumePreview.tsx\n(Multi-CV + Raw ATS Parser)"]
    W5["JobTracker.tsx\n(Kanban + Table Pipeline)"]
    W6["MockInterview.tsx\n(Q&A + Rubric Scoring)"]
    W7["QaDriveReport.tsx\n(QA Matrix + .md + Drive Export)"]
    W8["SettingsLgpd.tsx\n(Prefs + Extension ZIP + LGPD)"]
  end

  subgraph PureCore["Pure Deterministic Core (src/core/ — Unit Tested)"]
    C1["scoring.ts\nWeighted Match + 0ms Pre-Scan"]
    C2["autofillEngine.ts\nATS Heuristics, Select, File, Honeypot"]
    C3["urlUtils.ts\nSSRF Guard, Job URL Detector, Normalizer"]
    C4["piiSanitizer.ts\nLGPD CPF/RG Redactor"]
    C5["gmailService.ts\nRFC 2047 + MIME Multipart PDF Builder"]
    C6["googleDriveService.ts\nDrive Folder + Doc + .md + PNG Uploader"]
    C7["chromeExtensionBuilder.ts\nMV3 Source Generator + ZIP Builder"]
    C8["resumePdfGenerator.ts\nClient-Side jsPDF Exporter"]
  end

  App --> Workspaces
  W1 --> C1 & C2 & C3
  W3 --> C5 & C8
  W4 --> C8
  W7 --> C6
  W8 --> C4 & C7
```

---

## 3. Core Sequence Diagrams (Runtime Data Flows)

### 3.1 Progressive 3-Layer Match Pipeline (Speed × Accuracy)

Solves the real-world latency bottleneck discovered during live benchmarking (`gemini-4-hydrogen` measured **47s–97s** vs `gemini-3.1-flash-lite` with `ThinkingLevel.LOW` measured **~5s–14s**):

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Web Copilot / Chrome Side Panel
  participant Local as scoring.ts (0ms Local JS)
  participant BFF as server.ts (/api/ai/match)
  participant Cache as SHA-256 Match Cache (24h)
  participant Lite as gemini-3.1-flash-lite (LOW)
  participant Hydro as gemini-4-hydrogen (LOW)

  User->>UI: Open Job / Click "Analyze Fit"
  UI->>Local: computeInstantLocalPreScan(cv, jd)
  Local-->>UI: 0ms Matched/Missing Stack Preview
  UI->>BFF: POST /api/ai/match { mode: "fast", resume, job }
  BFF->>Cache: Check deepCacheKey (Hydrogen) then fastCacheKey
  alt Cache Hit (Deep Hydrogen or Fast)
    Cache-->>BFF: Cached Evidence (0ms)
    BFF-->>UI: Evidence + cached: true
  else Cache Miss
    BFF->>Lite: Structured JSON Evidence Prompt (ThinkingLevel.LOW)
    Lite-->>BFF: Skills, Requirements, Responsibilities, Advice (~5-14s)
    BFF->>Cache: Store under fastCacheKey (24h TTL)
    BFF-->>UI: Evidence (tier: "fast")
  end
  UI->>Local: computeMatchScore(evidence)
  Local-->>UI: Deterministic % Score + Verdict

  opt User clicks "Deep Audit (Hydrogen)"
    User->>UI: Click "Deep Audit (Hydrogen)"
    UI->>BFF: POST /api/ai/match { mode: "deep", forceRefresh: true }
    BFF->>Hydro: Deep Evidence Verification (ThinkingLevel.LOW)
    Hydro-->>BFF: High-Precision Evidence
    BFF->>Cache: Store under deepCacheKey (24h TTL)
    BFF-->>UI: Upgraded Evidence (tier: "deep", cached for future 0ms hits)
  end
```

### 3.2 LinkedIn Post → Honest CV Tailor → Gmail Send Flow

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as LinkedInEmailApply.tsx
  participant BFF as server.ts
  participant Gemini as Gemini Flash-Lite (LOW/MINIMAL)
  participant PDF as resumePdfGenerator.ts (jsPDF)
  participant Gmail as Gmail API (gmail.send)

  User->>UI: Paste LinkedIn URL or Post Text (or Android Share Target)
  UI->>BFF: POST /api/ai/linkedin-email-draft { postUrl, postText, resume, settings }
  Note over BFF: SSRF validation on postUrl + optional LGPD PII redaction
  BFF->>Gemini: Extract recruiter email, exact requested subject, role & draft body
  Gemini-->>BFF: Structured draft + detected recruiter email
  BFF-->>UI: Populated To / Subject / Body

  opt Honest CV Tailoring (Truth-Locked)
    User->>UI: Click "Tailor CV Honestly"
    UI->>BFF: POST /api/ai/tailor-resume-honest { resume, jobContext }
    BFF->>Gemini: Reorder & highlight real matching experience (zero fabrication)
    Gemini-->>BFF: Tailored CV JSON + changesLog + untouchedGaps
    BFF-->>UI: Updated Tailored Resume
    UI->>PDF: Generate clean binary PDF from Tailored Resume
  end

  User->>UI: Click "Review & Send via Gmail"
  UI-->>User: Explicit Confirmation Modal (Recipient, Subject, PDF filename)
  User->>UI: Confirm Send
  UI->>Gmail: POST /gmail/v1/users/me/messages/send (RFC 2822 MIME + Base64 PDF, Bearer OAuth)
  Gmail-->>UI: Message ID (200 OK)
  UI-->>User: Toast confirmation + auto-log to Job Tracker ("Applied")
```

### 3.3 Chrome Extension MV3 Multi-Session & Dual-Path Autofill Flow

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant Tab as Active ATS Tab (e.g., AssureSoft Greenhouse)
  participant BG as background.js (Service Worker)
  participant SP as sidepanel.js (Per-URL Session Manager)
  participant BFF as server.ts (/api/ai/*)

  User->>Tab: Navigate to Job URL
  BG->>BG: isJobApplicationUrl(url) (Blocks WhatsApp / non-job sites)
  BG-->>SP: TAB_CONTEXT_CHANGED (180ms debounce)
  SP->>SP: Save snapshot of previous URL -> state.sessions[prevUrl]
  SP->>SP: Restore state.sessions[normUrl] or scanCache[normUrl::cvId] (0ms)

  User->>SP: Click "Fill Application for Me"
  SP->>Tab: chrome.scripting.executeScript(readActiveTabDom)
  Note over Tab: Extracts inputs, <select>, ARIA [role=combobox], hidden <input type=file>, skips honeypots
  Tab-->>SP: PageFields[] + JobMetadata
  SP->>SP: Stage 1 Heuristics (First/Last Name, Country, English A1-C2, Monthly USD/BRL, PDF bytes)
  SP->>Tab: Inject Stage 1 values + DataTransfer PDF into <input type=file> + Green Outline

  opt Unresolved Screening Questions / Dropdowns Remain
    SP->>BFF: POST /api/ai/autofill (Direct CORS or Same-Origin VagaPilot Tab Relay)
    BFF-->>SP: Stage 2 AI Field Mappings
    SP->>Tab: Inject Stage 2 answers + Dispatch React/Vue input & change events
  end
  Note over Tab: NEVER clicks Submit automatically (Human-in-the-Loop rule)
```

### 3.4 Automated QA Agent → Markdown Report → Google Drive Export

```mermaid
sequenceDiagram
  autonumber
  participant Agent as QA Agent / Developer
  participant PW as scripts/qa-agent.mjs (Playwright Chromium)
  participant RealSite as Live AssureSoft Greenhouse Page
  participant App as Local VagaPilot (http://127.0.0.1:3000)
  participant FS as public/qa-reports/latest/
  participant Drive as Google Drive API (drive.file)

  Agent->>PW: npm run qa
  PW->>RealSite: Open ?gh_jid=4730866006 & test live DOM autofill + PDF + honeypot
  PW->>App: Execute Scenarios 1-3 + All Workspaces + Android 390x844 PWA
  PW->>FS: Write report.json + qa-report.md + 10 PNG screenshots
  Note over Agent,Drive: Client-side OAuth boundary: User clicks 1 button in UI to upload
  Agent->>App: Open "QA & Drive" tab -> Click "Save Doc, .md & Screenshots to Drive"
  App->>Drive: Create timestamped folder -> Upload Google Doc + .md + 10 PNGs (Bearer OAuth)
  Drive-->>App: Shareable Folder, Doc & Markdown URLs
```

---

## 4. Complete External Integrations Inventory

| Integration | Direction & Layer | Auth / Security Mechanism | Purpose & Endpoints / Files |
| --- | --- | --- | --- |
| **Google Gemini API (`@google/genai`)** | BFF (`server.ts`) → Google AI | Server-side `process.env.GEMINI_API_KEY` (never sent to client) | Dual-tier routing: `gemini-3.1-flash-lite` (`MINIMAL`/`LOW`) for speed + `gemini-4-hydrogen` (`LOW`) for Deep Audit & 503 failover. |
| **Firebase Authentication** | Client SPA → Firebase | Google Sign-In OAuth popup (`src/core/firebase.ts`) | User identity (`uid`, `email_verified`) gating Firestore access and multi-device sync. |
| **Cloud Firestore** | Client SPA ↔ Firestore | `firestore.rules` (default-deny, `request.auth.uid == userId`, `email_verified`, `serverUpdatedAt`) | Persists `/users/{uid}/profile/settings`, `/resumes/{id}`, `/trackedJobs/{id}`, `/interviewReports/{id}`. |
| **Gmail API v1** | Client SPA → `googleapis.com/gmail` | Client-side OAuth scope `https://www.googleapis.com/auth/gmail.send` (in-memory token + confirmation modal) | Sends RFC 2822 MIME multipart emails with tailored PDF CV attached (`src/core/gmailService.ts`). |
| **Google Drive API v3** | Client SPA → `googleapis.com/drive` | Client-side OAuth scope `https://www.googleapis.com/auth/drive.file` (in-memory token + confirmation modal) | Creates timestamped QA folder and uploads formatted Google Doc, `qa-report.md`, and 10 PNG screenshots (`src/core/googleDriveService.ts`). |
| **External ATS Portals** | BFF Fetch & Extension Content Script → Public Web | `validatePublicJobUrl()` SSRF guard (blocks RFC1918, loopback, link-local, metadata IPs) | Reads job descriptions & autofills live forms (Ashby, Greenhouse/AssureSoft, Lever, Workday, Gupy, LinkedIn). |
| **Hiring.cafe** | Client SPA → Browser Deep Link | URL-encoded `searchState` (`buildHiringCafeUrl()`) | Opens pre-filtered live job searches matching the user's active CV stack. |
| **Model Context Protocol (MCP)** | Local LLM Host ↔ `mcp/vagapilot-mcp-server.ts` | Local stdio transport (`npm run mcp`) | Exposes QA runner, extension builder, and health inspection tools to local IDEs/Antigravity. |

---

## 5. Backend BFF API Surface (`server.ts`)

| Endpoint | Method | Gemini Tier & Thinking | Purpose |
| --- | --- | --- | --- |
| `/api/health` | `GET` | — | Health check + returns `{ accuracy: "gemini-4-hydrogen", fast: "gemini-3.1-flash-lite" }`. |
| `/api/ai/match` | `POST` | `fast`: `flash-lite` (`LOW`) · `deep`: `4-hydrogen` (`LOW`) | Evidence-based match analysis with 24h SHA-256 cache (prefers cached Deep Hydrogen hits). |
| `/api/ai/cover-letter` | `POST` | `flash-lite` (`LOW`) / optional `deepMode` | Short authentic human cover note (95–135 words, 2 paragraphs, cliché-free). |
| `/api/ai/tailor-resume-honest` | `POST` | `flash-lite` (`LOW`) / optional `deepMode` | Truth-locked CV tailoring returning `changesLog` and `untouchedGaps`. |
| `/api/ai/autofill` | `POST` | `flash-lite` (`MINIMAL`) | Stage 2 AI resolution for unresolved `<select>` options and open screening questions. |
| `/api/ai/extract-job` | `POST` | `flash-lite` (`MINIMAL`) | Parses pasted raw JD text into structured metadata (`atsType`, `language`, `salary`). |
| `/api/ai/fetch-job-url` | `POST` | `flash-lite` (`MINIMAL`) | SSRF-guarded fetch + structured extraction of external job URLs. |
| `/api/ai/linkedin-email-draft` | `POST` | `flash-lite` (`MINIMAL`) | Extracts recruiter email, exact requested subject, and drafts PT-BR/EN application email. |
| `/api/ai/explore-jobs` | `POST` | `flash-lite` (`MINIMAL`) | Discovers AI-matched job leads with structured quota-safe fallback. |
| `/api/ai/parse-resume` | `POST` | `flash-lite` (`MINIMAL`) | Parses uploaded raw CV text into structured `ResumeProfile` JSON. |
| `/api/ai/translate-resume` | `POST` | `flash-lite` (`MINIMAL`) | Translates structured `ResumeProfile` between EN and PT-BR. |
| `/api/ai/ats-audit` | `POST` | `4-hydrogen` (`LOW`) | Deep ATS compatibility & bullet impact audit. |
| `/api/ai/optimize-bullet` | `POST` | `4-hydrogen` (`LOW`) | Rewrites single resume experience bullet with STAR impact framing. |
| `/api/ai/follow-up` | `POST` | `flash-lite` (`MINIMAL`) | Generates concise recruiter follow-up message. |
| `/api/ai/interview-questions` | `POST` | `flash-lite` (`MINIMAL`) | Generates targeted mock interview questions from job + CV. |
| `/api/ai/interview-evaluate` | `POST` | `4-hydrogen` (`LOW`) | Evaluates candidate mock interview answers with rubric feedback. |
| `/api/ai/chat` | `POST` | `4-hydrogen` (`LOW`) | Contextual career advisor chat grounded in active CV and job. |
| `/api/qa/latest` | `GET` | — | Returns `public/qa-reports/latest/report.json`. |
| `/api/qa/latest/markdown` | `GET` | — | Serves `public/qa-reports/latest/qa-report.md` (`text/markdown`). |

---

## 6. Cloud Firestore Data Model (`firebase-blueprint.json`)

```mermaid
erDiagram
  USER_ROOT ||--|| USER_SETTINGS : "/users/{uid}/profile/settings"
  USER_ROOT ||--o{ RESUME_DOC : "/users/{uid}/resumes/{resumeId}"
  USER_ROOT ||--o{ TRACKED_JOB_DOC : "/users/{uid}/trackedJobs/{jobId}"
  USER_ROOT ||--o{ INTERVIEW_REPORT_DOC : "/users/{uid}/interviewReports/{reportId}"

  USER_SETTINGS {
    string ownerUid
    string activeResumeId
    enum contractType "CLT|PJ|Both|International"
    string salaryBrlMonthly
    string salaryUsdYearly
    string noticePeriod
    boolean lgpdAutoRedact
    enum theme "dark|light"
    timestamp serverUpdatedAt
  }

  RESUME_DOC {
    string id
    string ownerUid
    string label
    enum template "simple|modern|technical"
    object basics
    string summary
    array experiences
    array skills
    timestamp serverUpdatedAt
  }

  TRACKED_JOB_DOC {
    string id
    string ownerUid
    string title
    string company
    enum atsType "Ashby|Greenhouse|Lever|LinkedIn|Workday|Gupy|Other"
    enum stage "Bookmarked|Applied|Interview|Offer|Closed"
    int matchScore
    object matchEvidence
    timestamp serverUpdatedAt
  }

  INTERVIEW_REPORT_DOC {
    string id
    string ownerUid
    string jobTitle
    enum interviewType
    int overallScore
    array questionReviews
    timestamp serverUpdatedAt
  }
```

---

## 7. Security, Privacy & Reliability Guardrails

1. **Zero Secret Leakage:** `GEMINI_API_KEY` stays strictly in `server.ts`. Client OAuth access tokens (`gmail.send`, `drive.file`) stay in React/module memory only—never written to `localStorage`, cookies, or server logs.
2. **LGPD PII Sanitizer (`src/core/piiSanitizer.ts`):** Recursively redacts Brazilian CPF and RG patterns before AI payloads leave the client/server when enabled.
3. **SSRF Protection (`src/core/urlUtils.ts`):** Rejects non-HTTP(S) schemes, `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254` (cloud metadata), and IPv6 loopback/ULA addresses with HTTP `400`.
4. **MIME Header Injection Defense (`src/core/gmailService.ts`):** Strips `\r`/`\n` from headers, validates recipient email syntax, sanitizes attachment filenames, and encodes UTF-8 subjects via RFC 2047.
5. **Anti-Spam Honeypot Guard (`src/core/autofillEngine.ts` + Extension):** Explicitly skips hidden/honeypot inputs like Drupal/Greenhouse `#edit-url` (*"Leave this field blank"*).
6. **Human-in-the-Loop Guarantee:** Neither the Web Copilot nor the Chrome Extension ever auto-clicks final Submit, sends Gmail, or uploads to Google Drive without explicit user confirmation.

---

## 8. Architecture Decision Records (ADRs)

| ADR | Decision | Context & Rationale |
| --- | --- | --- |
| **ADR-001** | Deterministic TypeScript Match Scoring | LLMs drift on arithmetic. Gemini returns strict JSON evidence only; `scoring.ts` computes exact percentages (`35/45/20`) and verdicts reproducibly. |
| **ADR-002** | Native MV3 Side Panel (Zero `<iframe>`) | Major ATS portals & AI Studio proxy headers block cross-origin iframes via CSP/`X-Frame-Options`. Native HTML/CSS/JS inside `sidepanel.html` never gets blocked. |
| **ADR-003** | Dual-Path Extension API Transport | Direct `fetch` works on `localhost:3000` and CORS-enabled hosts; AI Studio's `ais-dev-*.run.app` auth proxy requires same-origin cookies, solved via `chrome.scripting.executeScript` tab relay. |
| **ADR-004** | Progressive 3-Layer Match Latency Pipeline | Live benchmark showed `gemini-4-hydrogen` (`LOW` minimum) taking 47–97s vs `gemini-3.1-flash-lite` (`LOW`) taking 5–14s. Pairing 0ms local pre-scan + fast reasoning default + 1-click Hydrogen Deep Audit (cached 24h) gives Owl-Apply speed without sacrificing deep audit accuracy. |
| **ADR-005** | Per-URL Extension Multi-Session Isolation | Rapid tab switching previously wiped in-flight scans and leaked prior job state. Isolating `state.sessions[normUrl]` + background `inFlightMatches` + 180ms debounce eliminates lost scans and restores visited tabs in 0ms. |
| **ADR-006** | Client-Side Google Workspace OAuth | Keeps user Gmail/Drive tokens off the BFF server completely; every write action is gated by an explicit confirmation modal. |
| **ADR-007** | Exhaustive JD Skill Recall + Synonym-Aware Matching + Clean DOM Scraping | Live testing on AssureSoft Greenhouse (`?gh_jid=4730866006`) revealed positive-selection bias (`9/9` matched-only skills omitting `Event-driven architectures` and `Frontend UI libraries (MUI / Ant Design / TanStack)`), `<form>`/`<select>` DOM noise truncating Nice-to-Have sections, and dense 3-page PDF skills/bullets being truncated in `compactResumeForMatch` and `/api/ai/parse-resume`. Solved via 0ms deterministic `extractJdCatalogSkills()` recall hints fed into `/api/ai/match` (`v3` cache), synonym/hyphen normalization (`MUI`↔`Material UI`, `Event-Driven`, `Micro-Frontends`, `TanStack`), form-stripped 14k-char DOM extraction + smart role-heading detection in the MV3 extension (`v2.3.1`), and exhaustive `ThinkingLevel.LOW` resume parsing. |
| **ADR-008** | Market-Calibrated Salary & Anti-Fabrication Autofill + PDF Hyperlink Extraction | Real AssureSoft autofill showed legacy template default `$145,000 USD/year` blindly dividing to `$12,100 USD/month` (unrealistic for LATAM nearshore) and PDF link text filling literal `"LinkedIn"` into `Linkedin URL`. Solved via: (1) `estimateRealisticMarketSalary()` crossing CV seniority/years/English/skill-fit × employer model (LATAM nearshore vs direct US/EU remote vs Brazil CLT/PJ) × location × posted JD range as a grounded anchor for Stage 2 `/api/ai/autofill` (`ThinkingLevel.LOW`), defaulting Settings salaries to blank Auto mode and ignoring untouched legacy demo placeholders; (2) `normalizeValidProfileUrl()` blocking placeholder words on both client and server; (3) `pdfjs` `page.getAnnotations()` extracting real embedded LinkedIn/GitHub hyperlinks from uploaded PDFs; and (4) displaying 1-sentence `reasoning` under every autofilled field card. |
| **ADR-009** | Real-User v1.0 Product Surface, PT-BR Auto-Locale, OwlApply Tab-Scoped Extension & Real-User Critic MCP | User review exposed feature overload (`Copilot` web simulators, `QA & Drive`, raw `Mock Interview`, `Settings` tab), fake pre-filled Lucas Ferreira data, Side Panel opening on `localhost:3000`, missing live CV sync to the open Side Panel, and English UI for Brazil users. Solved via: (1) `featureFlags.ts` hiding dev/beta tabs behind `?dev=1` (preserving all code) to ship 4 focused core tabs (`Explorar Vagas`, `Candidatura por E-mail`, `Meus Currículos`, `Minhas Candidaturas`) + consolidated Account/Preferences popover; (2) `i18n.ts` auto-detecting PT-BR via browser language & Brazilian IANA timezones (`America/Recife`); (3) `OnboardingGate.tsx` (Auth Gate + friendly `auth/unauthorized-domain` recovery + 1-step PDF upload, zero fake data); (4) Extension MV3 `v2.4.0` disabling global Side Panel (`enabled: false`), opening strictly per-`tabId` (never on `localhost`/`127.0.0.1`/WhatsApp), fixing `vagapilot_v1_active_resume_id` / `vagapilot_v1_tracked_jobs` keys, and adding `bridge.js` + `chrome.storage.onChanged` for 0ms live CV sync; and (5) `scripts/sim-user-critic.mjs` + MCP tools `vagapilot_sim_user_journey` and `vagapilot_critique_ux_as_user` enabling autonomous Playwright real-user + Gemini Vision UX critique loops. |
| **ADR-010** | OwlApply-Grade Side Panel v2.5.0, 4-Tier Exhaustive Match Classification & Multi-ATS Education/Experience Repeater Autofill | Side-by-side comparison with OwlApply and real Workable/Greenhouse/Ashby/Lever testing exposed 4 gaps: (1) Side Panel lacked top-tab navigation, PT-BR localization, inline Quick Actions (`Salvar vaga`, `Gerar carta de apresentação`, `Reescrever currículo`), and `Vagas similares`; (2) `/api/ai/match` summarized requirements/responsibilities into 5–8 coarse items instead of exhaustive 4-tier ratings (`Excelente`/`Bom`/`Regular`/`Não mencionado` + `X/Y` counters); (3) dynamic `+ Add` Education & Experience repeaters (Workable/Greenhouse/SmartRecruiters/Breezy) were not opened or populated; and (4) React-Select comboboxes (`job-boards.greenhouse.io`) closed prematurely on `blur` and Cover Letter file inputs received CV PDFs. Solved via: `src/core/chromeExtensionSidepanel.ts` (`v2.5.0`, `vp_scan_cache_v4`), 4-tier weights (`1.0 / 0.8 / 0.5 / 0.0`) in `src/core/scoring.ts` & `/api/ai/match` (`v4`), `parseResumeDateParts` + `resolveEducationRepeaterField` + `resolveExperienceRepeaterField` in `src/core/autofillEngine.ts` + `injectFieldsAndRepeaters` with Shadow DOM/same-origin iframe traversal and photo/cover-letter file guards, and `scripts/qa-autofill-10-sites.mjs` (`npm run qa:10sites`) validated across 10+ live public ATS job sites. |
| **ADR-011** | Personal Autonomous Job Hunter, Anti-Scam Shield, Live Multi-ATS Harvester & Guarded Autopilot (`v3.0.0`) | User pivoted scope to personal high-leverage job hunting (Brazil + international USD/EUR remote) while protecting against international job scams and US-only auto-reject traps. Solved via: (1) `src/core/scamDetector.ts` (`evaluateJobTrust`, `detectGeoEligibility`) scoring every job/email 0–100 and blocking Telegram/upfront-fee/crypto/webmail scams + filtering `us_eu_restricted` roles; (2) `src/core/liveJobHarvester.ts` (`POST /api/jobs/harvest`) harvesting 100+ live active jobs in parallel directly from Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive, and Jobicy APIs with 0ms CV pre-scoring; (3) `src/core/autopilotRunner.ts` (`/api/autopilot/*` + `scripts/autopilot-apply.mjs`) offering user-controlled `dry_run` and `auto_submit` batch Playwright filling with daily cap, URL dedup (`data/autopilot-history.json`, gitignored), screenshot proof, and strict zero-bypass CAPTCHA handoff (`needs_human_captcha`); (4) Batch Recruiter Email Queue + 1-click Copy/PDF + Anti-Scam shield in `LinkedInEmailApply.tsx`; and (5) personal roadmap hardening (sliding-window `/api/ai/*` rate-limiter, BYOK `X-Gemini-Api-Key`, zero-PII `/api/metrics`, `/privacy` & `/terms`, PNG extension icons `16/48/128`, and `Dockerfile`). |
| **ADR-012** | AI Token Telemetry, Deep CV Profile Pagination, Organic LinkedIn (≤7d), Universal React-Select Autofill & Zero-Freeze Extension v2.6.0 (`v3.1.0`) | Real-user audit exposed 5 concrete issues: (1) zero visibility into Gemini token usage/quota per action; (2) Greenhouse HTML-escaped summaries (`&lt;h3&gt;`), `"Less"`/`"Go"` prose false positives, and VTEX-only/off-domain (Analytics/Cloud Governance/Backend-.NET) leads in Job Harvester; (3) Greenhouse Remix React-Select comboboxes (`On Data Privacy`, `Are you based in Brazil?`, `English level`, `Country`) failed to open/select because synthetic events hit `.select__value-container` and collided with hidden `.iti__country` `[role="option"]` nodes; (4) Chrome Extension tab-event IPC storms and 150-entry 4MB `chrome.storage.local` scan cache caused browser freezes and Side Panel lingering on `localhost:3000`; and (5) lack of an organic LinkedIn (≤7d) job & recruiter-post hunter. Solved via: `src/core/tokenTracker.ts` (`AsyncLocalStorage` + `data/token-usage.json` + `/api/tokens/*` + `TokenUsageWidget.tsx`), `docs/DEEP_AUDIT_LATENCY_PLAN.md` (optimization plan without modifying Deep Audit code), deep candidate archetype + company-diversified 20/page paginated `liveJobHarvester.ts` + `decodeHtmlEntities`-first `stripHtml` + stop-word guard in `scoring.ts`, `src/core/linkedinOrganicHunter.ts` (`/api/jobs/linkedin-organic` + 1-click Email/Autopilot routing), `PointerEvent`+`MouseEvent(button:0)`+`aria-controls` visible-only React-Select autofill (5/5 VTEX dropdowns + 15/15 fields verified live), lightweight Extension `v2.6.0` (per-tab `tabStateCache`, active-tab-only messaging, 30-entry compact cache, `localhost` auto-close), and `.agent/skills/vagapilot-clean-code-refactor/SKILL.md`. |
| **ADR-013** | Parallel Deep Audit Optimization (`gemini-4-hydrogen`), Copilot-Style Daily/Weekly/Monthly Token Quotas, Auth Splash Guard, Background-Persisted Deep Audit & Open-Source Multi-LLM Strategy (`v3.2.0`) | Implemented Phases 1–3 of `docs/DEEP_AUDIT_LATENCY_PLAN.md` (`stripJdBoilerplate`, lean schema deriving `status`/`aligned` in 0ms TS, parallel dual-call `Promise.all` on `gemini-4-hydrogen` with shared cacheable context prefix, and 7-day persistent disk cache `data/match-cache.json`). Upgraded `tokenTracker.ts` & `TokenUsageWidget.tsx` with clear Daily, Weekly (Mon–Sun), and Monthly spent-vs-remaining progress bars. Fixed Google Auth onboarding flash on `localhost:3000` via `authReady` + `cloudResumesHydrated` branded loading splash in `App.tsx`. Moved Extension Deep Audit fetch into MV3 `background.js` (`VP_BG_DEEP_AUDIT`) so tab switches/closing Side Panel never cancel in-flight Deep Audits. Authored separate PO + Multi-LLM (Gemini/Claude/OpenAI/Ollama) Open-Source strategy document (`docs/VAGAPILOT_OPENSOURCE_STRATEGY.md`). |
| **ADR-014** | Autonomous Security Guardian Agent, Skill, MCP Tool & Defense-in-Depth Hardening (`v3.3.0`) | Built `.agent/skills/vagapilot-security-guardian/SKILL.md`, `.agent/workflows/security-audit.md`, `scripts/security-agent.mjs` (`npm run security` / `npm run security:strict`), and MCP tool `vagapilot_security_audit` auditing 6 layers (git secret leaks, SAST sinks, Express network/CSRF/DNS-rebinding/headers/SSRF/OWASP LLM01 prompt-injection boundaries, Chrome MV3 message sender & URL validation, Firestore/LGPD/SSRF/MIME invariant tests, and `npm audit` supply-chain CVEs). Hardened every baseline finding (0/100 → 100/100): bound `server.ts` to `127.0.0.1` by default (`ENV HOST=0.0.0.0` only in `Dockerfile`), added DNS-rebinding `Host` allowlist + Cross-Site `Sec-Fetch-Site`/`Origin` CSRF guard + HTTP security headers (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP: same-origin-allow-popups`, disabled `x-powered-by`), added `<UNTRUSTED_JOB_POSTING>` OWASP LLM01 boundaries, enforced pre- & post-redirect `validatePublicJobUrl` SSRF defense + removed `eval()` in `autopilotRunner.ts`, validated `sender?.id === chrome.runtime.id` + `http(s)` schemes in Extension MV3, and patched `@grpc/grpc-js >= 1.14.0` via `package.json` override (0 CRITICAL / 0 HIGH CVEs). |
| **ADR-015** | 4-Layer Deep Audit Idempotency Lock & Portable Parallel Multi-Agent Engineering Architecture (`v3.4.0`) | Rapid repeated clicks on *Auditoria Profunda* spawned duplicate concurrent Deep Audit calls because `#deep-audit-btn` lacked a `disabled` lock and `handleAnalyzeMatch` bypassed in-flight deduplication for `mode === 'deep'`, which builder-biased self-QA failed to catch. Solved across 4 layers: (1) synchronous `disabled` + `useRef`/`state.loading` guards in `CopilotDrawer.tsx` & `chromeExtensionSidepanel.ts`; (2) `bgInFlightPromises` deduplication in MV3 `background.js`; (3) server-side `INFLIGHT_MATCHES` promise coalescing in `server.ts`; and (4) established a portable 2025/2026 industry-standard Multi-Agent Fleet (`scripts/agents-orchestrator.mjs` / `npm run agents:all` + MCP `vagapilot_run_agent_fleet` + `.github/workflows/multi-agent-ci.yml` + `.github/dependabot.yml`) coordinating 5 isolated specialist agents in parallel: Clean-Room Black-Box QA (`scripts/qa-cleanroom-agent.mjs` with 5x spam-click idempotency & adversarial probes), Security Guardian (`scripts/security-agent.mjs`), Dependency Guardian (`scripts/dep-guardian-agent.mjs`), Deterministic Type/Unit Gate, and Real-User Vision Critic (`sim:user`), codified as reusable skills (`clean-room-blackbox-qa`, `multi-agent-engineering-standard`) and `docs/MULTI_AGENT_BLUEPRINT.md`. |
| **ADR-016** | 3-Way Parallel Hydrogen Deep Audit as Match Default & 100% 1-to-1 Exhaustive Gupy/ATS Extraction (`v3.5.0`) | Live comparison against OwlApply on Grupo Boticário Gupy (`jobId: 12882894`) showed 4 root causes of truncated match results: (1) default match ran `gemini-3.1-flash-lite` quick scan instead of Hydrogen Deep Audit; (2) `extractLivePageDom()` could clip to small `[data-testid="job-description"]` sub-blocks instead of `<main id="main">`; (3) `stripJdBoilerplate()` kept ~3.5k chars of Gupy PT-BR benefits/process footers (`INFORMAÇÕES ADICIONAIS`, `ETAPAS DO PROCESSO`, `SOBRE O GRUPO`); and (4) `SKILL_SYNONYM_CATALOG` lacked Mobile/Observability/Push/CI skills (`Android`, `iOS`, `Bitrise`, `Firebase`, `Sentry / New Relic`, `Maestro`, `Re.Pack / Module Federation`, `Push Notifications`) while 2-call Hydrogen compressed bullets. Solved by: making **3-way parallel `gemini-4-hydrogen`** (`skills` \| `requirements` \| `responsibilities` sharing identical cacheable prefix + 35s per-call `AbortSignal.timeout`) the **default** for `/api/ai/match` (`hydrogen-v7::` 7-day disk cache), `geminiService.ts`, `CopilotDrawer.tsx`, `tokenTracker.ts`, and Extension `v2.7.0` (`vp_scan_cache_v5`), enforcing strict 1-to-1 JD-grounded extraction with an explicit anti-CV-leak rule, picking the richest DOM container in `extractLivePageDom()`, and stripping Gupy PT-BR boilerplate. Verified live: Gupy extracted **20 skills / 19 requirements / 14/14 responsibilities** (`42ms` warm cache), and VTEX extracted **4 exact JD-only skills (0 CV leaks) / 10 requirements / 3 responsibilities** (`24.5s` cold / `15ms` warm). |
| **ADR-017** | GitHub Branch Protection Ruleset, CodeQL Security/Quality SARIF Workflow & Zero-Dependency LCOV Coverage Gate (`v3.6.0`) | Configured active GitHub Repository Ruleset (`Protect main (Solo Dev + Multi-Agent Gate)`) protecting `main` against deletion and force pushes with `Repository admin` bypass (preserving solo-dev local velocity while gating external/Dependabot PRs + automatic Copilot code review). Added `.github/workflows/codeql.yml` + `.github/codeql/codeql-config.yml` (`security-extended` + `security-and-quality` SARIF scanning ignoring minified bundles) and zero-dependency Node V8 LCOV coverage gate (`scripts/test-coverage-gate.mjs` / `npm run test:coverage` + `coverage-gate` job in `.github/workflows/multi-agent-ci.yml`) enforcing `>= 75%` line coverage (current baseline **85.7% lines** across core engines) and publishing LCOV artifacts + `$GITHUB_STEP_SUMMARY` Markdown tables. |
| **ADR-018** | External Audit Hardening: Production Fail-Closed Auth (`APP_ACCESS_TOKEN`), DNS-Resolved SSRF Guard, Bundled `dist/server.mjs` + Non-Root Docker & Vendor Chunk Splitting (`v3.7.0`) | Addressed every high/medium/hygiene finding from external architectural & AppSec code review: (1) added constant-time `timingSafeEqual` `APP_ACCESS_TOKEN` auth middleware on `/api/*` (except `/api/health`) that fails closed (`503`) in `NODE_ENV=production` or non-loopback deployments when unconfigured, disabled `/api/qa/*` & `/qa-reports` in production with JSON `404` fallback for unmatched `/api/*`, and stripped server secrets from QA subprocess env; (2) created `src/core/serverSsrf.ts` (`validatePublicJobUrlWithDns` using `dns.lookup(..., { all: true })` blocking DNS aliases like `localtest.me -> 127.0.0.1` + IPv4-mapped IPv6/CGNAT/metadata) wired across all server URL fetch & redirect hops; (3) added `build:server` (`esbuild` -> `dist/server.mjs`), fixed `npm start`, upgraded `Dockerfile` to `node:24-alpine` + `USER node` + `CMD ["node", "dist/server.mjs"]` (eliminating runtime `npx tsx`), and aligned CI to Node 24; (4) expanded rate limiting across `/api/ai`, `/api/jobs`, `/api/autopilot` with `trust proxy` in prod and added `ALLOWED_EXTENSION_IDS` CORS pinning; (5) upgraded `security-agent.mjs` to enforce all new controls and renamed `TypeScript Typecheck Gate` honestly; and (6) added MIT `LICENSE`, removed duplicate `bun.lock` & tracked `dev-dist/`, cleaned `package.json` (`vagapilot@3.7.0`, moved build tools to `devDependencies`), and split Vite vendor chunks (`1.79 MB -> 592 kB` main chunk). |
| **ADR-019** | Live E2E Bug-Sweep, 4x Faster PDF Parse, Bulletproof 503/Quota Failover, Strict Geo-Filter & Tracker Auto-Applied Dedup (`v3.8.0`) | Live visible-browser E2E testing with real CV PDF and 5 real ATS applications exposed 6 concrete UX & runtime gaps: (1) header nav overlapped CV `<select>` at 1280px and clipped left on split-pane (`justify-center` + `overflow-x-auto`); (2) `/api/ai/match` returned 503/500 when `gemini-4-hydrogen` hit Free-Tier 5 RPM quota or high-demand spikes; (3) `/api/ai/parse-resume` took ~60s and raw PDF text retained PUA icon glyphs (`\uE000-\uF8FF`); (4) Autopilot attached CV PDF to optional PcD *laudo médico* inputs, selected optional accessibility options, and spawned duplicate Education rows on Greenhouse; (5) multi-country non-LATAM locations (`UK, USA`, `Spain/UK/Ireland`, `Greece`, `Asia`, `Bangalore, India`, `Remote U.S.`, `USA timezones`) leaked past `Ocultar vagas US/EU-Only`; and (6) saving + running Autopilot duplicated cards in `Minhas Candidaturas` and left submitted jobs in `Bookmarked`. Resolved across `TopNav.tsx`, `server.ts` (22s timeout + 2-attempt `gemini-3.1-flash-lite` failover on `503`/`quota`/`limit:`, `ThinkingLevel.MINIMAL` parse cutting CV import `60s -> 12.8s`), `atsParser.ts`, `scamDetector.ts`, `autofillEngine.ts`, `chromeExtensionSidepanel.ts` (`v2.8.0`), `CopilotDrawer.tsx` (PT-BR), `ExploreJobs.tsx`, and `App.tsx` (URL-normalized dedup + automatic `Applied` stage). Verified by Multi-Agent QA (`98/100`), UX Critic (`92/100`, 0 P0), and live browser (`200 OK` Deep Audit `98%` on Brex, 39 US/EU jobs filtered cleanly). |
| **ADR-020** | Real-World End-to-End Autopilot Hardening (Cross-Origin Iframes, CSP-Safe Ashby, Async Comboboxes, Honest Verification), Hide Already-Applied Jobs, Gmail Tracking Receipts & `hiring.cafe` Support (`v3.9.0`) | Real-world `auto_submit` testing across VTEX, Brex, QuintoAndar, ElevenLabs, and NetBox Labs (discovered live on `hiring.cafe`) uncovered 6 critical production gaps: (1) embedded ATS iframes (`brex.com` -> `job-boards.greenhouse.io/embed`) were skipped by main-frame-only evaluation; (2) Ashby's strict `script-src 'nonce-...'` CSP blocked `frame.addScriptTag()`; (3) async Greenhouse comboboxes (`Location (City)`, `School`, `Degree`, `Discipline`) and plural/adjective required EEO/English/AI-policy questions failed validation, while Ashby's `"Autofill from resume"` file input competed with `_systemfield_resume`; (4) post-submit blindly marked `submitted` without distinguishing real confirmation vs. Greenhouse 8-character email verification codes vs. Ashby reCAPTCHA vs. validation errors; (5) actively applied jobs still appeared in `Explorar Vagas`, and `North America` / `Costa Rica` / `Remote, San Francisco, CA, US` leaked past Brazil geo-filtering; and (6) `hiring.cafe` (`.cafe` TLD) was missing from Side Panel URL gating, and users lacked structured Gmail tracking receipts for future interview sync. Resolved via `findBestAppFrame(page)` + CDP `frame.evaluate` (bypassing Ashby CSP) + native Playwright `setInputFiles` with the user's exact uploaded PDF + honest post-submit confirmation/CAPTCHA/email-code/validation verifier in `autopilotRunner.ts`; async combobox polling + fallbacks + required EEO/English/AI-policy/work-auth heuristics in `chromeExtensionSidepanel.ts` (Extension `v2.9.0` with `hiring.cafe` support); already-applied exclusion across `liveJobHarvester.ts` (`data/autopilot-history.json` + `excludeAppliedUrls`) and `ExploreJobs.tsx`; stricter `scamDetector.ts` geo-filter; and `buildApplicationReceiptEmail()` + `sendApplicationReceiptViaGmail()` (`[VP-TRACK-ID: ...]`) wired in `gmailService.ts`, `ExploreJobs.tsx`, and `JobTracker.tsx`. Verified live: VTEX reached **25/25 fields (0 validation errors)** triggering Greenhouse's 8-char human email code; NetBox Labs (Ashby via Hiring.cafe) & ElevenLabs filled 100% of required fields with clean reCAPTCHA handoff; `excludeAppliedUrls` hid applied roles cleanly (`filteredAlreadyApplied: 2`). |
| **ADR-021** | Live Full-App QA/UX Audit Fixes (Non-Blocking PDF Export, 4-Model LLM Failover, `<15ms` Local Resume Parser, `0ms` Offline Anti-Scam) & In-Screen Live QA + UX Agent HUD (`?qa-live=1` + SSE + MCP) (`v3.10.0`) | An 87-step timed Live Browser + `sim:user` + API latency audit across all 7 flows exposed 3 P0 blockers (`Exportar PDF` calling blocking `window.print()` in `ResumeStudio.tsx`, Onboarding/AI routes failing with raw English 503/quota errors during Gemini spikes, and Anti-Scam waiting 50s on Gemini instead of running offline) plus P1 UI/UX/perf gaps (`TopNav` clipping at 862px/1280px, `Conta` popover overflow, non-live `Explorar Vagas` dropdowns, 25–30s un-timed-out LinkedIn Search Grounding, missing `<h1>` & PT-BR Kanban labels, `Escape` missing on `CopilotDrawer`, duplicate `MockInterview` target jobs). Resolved via: direct `jsPDF` Blob download (`<500ms`), 4-model failover (`gemini-4-hydrogen` -> `gemini-3.1-flash-lite` -> `gemini-2.5-flash` -> `gemini-2.5-flash-lite`) + PT-BR error localization + `<15ms` deterministic `parseResumeLocally()` fallback in `atsParser.ts`, `0ms` offline `evaluateJobTrust()` pre-check in `LinkedInEmailApply.tsx`, compact `TopNav` + scrollable `Conta` popover + contract selector, instant `useMemo` filtering + stricter domain/seniority alignment + `AbortSignal.timeout(8_500)` on LinkedIn Grounding, and **In-Screen Live QA + UX Agent HUD** (`src/components/LiveAgentHud.tsx` + `src/core/liveAgentsEngine.ts` + dev-only SSE `/api/agents/stream` & `POST /api/agents/live-inspect` + MCP tool `vagapilot_get_live_findings`) allowing users and agents to audit any live screen with 0ms QA + Gemini Vision UX streaming directly inside the viewport. |
| **ADR-022** | VagaPilot `v4.0.0` — Pre-Computed Assisted Express Queue (`Pre-Compute + Smart Anti-Bot Routing + 1-Click Chrome Side Panel Submit`) & Anti-Theater Outcome-Driven QA/UX Agent Fine-Tuning | Live production testing across VTEX, NetBox Labs, ElevenLabs, QuintoAndar, and Brex proved that while automated form filling reaches 100% (`25/25` fields on VTEX), major ATS portals legitimately enforce human verification at final submit (Ashby reCAPTCHA, Greenhouse 8-character email security code, Gupy login, Brazilian `CPF *`). Rather than attempting unethical/fragile anti-bot evasion, `v4.0.0` introduces **Smart Channel Routing & Pre-Computed Express Queue** (`src/core/expressQueueEngine.ts`, `/api/express-queue/*`, `ExploreJobs.tsx`, `bridge.js` `vp_express_queue` 0ms sync, and Chrome Side Panel `v4.0.0` `#express-next-btn`): deterministically routing `direct_email` (open Gmail API), `assisted_sidepanel` (Ashby/Greenhouse/Gupy pre-computed in `<5ms` for ~8s human review + 1-click Submit & Next Tab), and `auto_eligible` (with 1-click promotion to Express Queue on `needs_human_captcha`). Simultaneously fine-tuned all QA & UX evaluators (`scripts/qa-cleanroom-agent.mjs` Probe 6 `CR-OUTCOME-TRUTH`, `src/core/liveAgentsEngine.ts` Dead-End UX detector, and 4-Axis Anti-Theater rubric in `sim-user-critic.mjs` & `/api/agents/live-inspect`) plus codified DevOps/CI-CD, System Design, Design System & Agent Fine-Tuning standards in `docs/nosso-kit/04-devops-system-design-design-system-e-agentes.md`. |
| **ADR-023** | Portfolio review hardening (2026-12-10): Firebase ID token API auth, lazy Playwright, DNS SSRF per browser request, explicit trust proxy, exact Host allowlist | (1) The SPA sends the signed-in user's Firebase ID token on every same-origin `/api/*` call (`src/core/apiAuthFetch.ts`); `src/core/apiAccessGuard.ts` verifies it with `node:crypto` against Google's JWKS (no `firebase-admin`, no static secret in the bundle) and requires `ALLOWED_USER_EMAILS` so a public deploy cannot be used by any Google account to spend the Gemini key; `APP_ACCESS_TOKEN` stays for machine clients. (2) `playwright-core` (devDependency) is loaded with dynamic `import()` and `/api/autopilot/*` is registered only outside production, so `npm ci --omit=dev` images boot (`src/core/serverBundle.test.ts` + CI `docker-smoke` job). (3) `autopilotRunner.ts` uses `validatePublicJobUrlWithDns` and `context.route('**/*', ssrfGuard.handleRoute)`. (4) `trust proxy` only with explicit `TRUST_PROXY`; Host/Origin accept loopback + exact `ALLOWED_HOSTS` (no `*.run.app`). (5) Recruiter fields synced to Firestore via pure `src/core/trackedJobDoc.ts` + rules allowlist. Remaining limitation: Playwright resolves DNS itself, so a host that rebinds between our check and Chrome's lookup is only mitigated, not eliminated. |

---

## 9. Incremental Maintenance Protocol (Living SDD Rules)

Whenever a feature, endpoint, integration, or schema changes in future Antigravity iterations:
1. **Update Diagram(s):** Add any new external API, worker, database table, or frontend workspace to Sections 1–3.
2. **Update Inventory & API Tables:** Log new OAuth scopes, environment variables, or `/api/*` routes in Sections 4–5.
3. **Add an ADR:** Record non-obvious trade-offs in Section 8 so future sessions don't regress past fixes.
4. **Bump Version & Changelog:** Increment the semantic version in `README.md` and append the release entry in `docs/HISTORICO_CHAT_VAGAPILOT.md` (with the corresponding `git` commit hash once initialized locally!).
