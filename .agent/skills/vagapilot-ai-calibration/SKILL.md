---
name: vagapilot-ai-calibration
description: Governs all Gemini prompt engineering, dual-tier model routing, deterministic guardrails, market-calibrated salary estimation, PDF hyperlink/hyphen fidelity, and anti-fabrication truthfulness rules across VagaPilot.
---

# VagaPilot AI Calibration, Grounding & Prompt Engineering Skill

Activate this skill whenever editing `/api/ai/*` prompts in `server.ts`, `src/core/scoring.ts`, `src/core/autofillEngine.ts`, or `src/core/atsParser.ts`.

## 1. Dual-Tier Model Strategy (Speed × Accuracy × Cost)
- **`gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL`):** Extraction, translation, LinkedIn post parsing, follow-up drafts, interview questions (< 4s).
- **`gemini-3.1-flash-lite` (`ThinkingLevel.LOW`):** Default interactive Match Analysis (~4–10s), Short Human Cover Note (95–135 words), Honest CV Tailoring, Stage 2 Autofill (market-calibrated salary + screening questions), and exhaustive PDF Resume Parsing (~4–8s).
- **`gemini-4-hydrogen` (`ThinkingLevel.LOW` minimum — rejects `MINIMAL`):** Optional 1-click **Deep Audit (Hydrogen)** (cached 24h in SHA-256 server cache), ATS Resume Audit, Career Chat, and Interview Rubric Evaluation.
- **Always pair Match loading with 0ms `computeInstantLocalPreScan()`** and bump SHA-256 cache key versions (`v3`, `v4`...) whenever changing match prompts!

## 2. Deterministic Guardrails Over LLM Arithmetic & Recall
1. **Deterministic Scoring (`src/core/scoring.ts`):** LLMs NEVER compute final percentages. Gemini extracts structured JSON evidence only; TypeScript computes `35% Skills + 45% Requirements [critical 2x] + 20% Responsibilities`.
2. **Anti-Cherry-Picking Recall Hints:** Before calling `/api/ai/match`, run 0ms `extractJdCatalogSkills(cleanDescription)` and inject the detected JD skills into the prompt so architectural patterns (*Event-driven architectures*, *Microservices*, *Serverless*) and UI library groups (*MUI / Ant Design / TanStack*) are NEVER omitted.
3. **Synonym & Punctuation Boundary Normalization:** Recognize synonyms (`MUI` ↔ `Material UI`, `TanStack` ↔ `TanStack Query`, `Event-driven` ↔ `Event-Driven` / `Kafka` / `RabbitMQ` / `SQS` / `SNS`, `Micro Frontends` ↔ `Micro-Frontends`), repair line-wrapped PDF hyphens (`Event- Driven` → `Event-Driven`), and allow sentence-ending periods (`Micro Frontends.`) without breaking `.NET` / `Node.js`.

## 3. Zero-Fabrication & Grounded Estimation Rules
- **Salary Calibration (`estimateRealisticMarketSalary()`):** NEVER paste hardcoded demo salaries (`$145,000` → `$12,100 USD/month`). Cross ALL real variables: CV years/seniority/English/skill-fit × employer model (*LATAM nearshore consultancy* like AssureSoft/BairesDev/Globant vs direct US/EU product startup vs Brazil CLT/PJ) × location × role level × posted JD range. Always feed the deterministic market anchor into `/api/ai/autofill` and surface a 1-sentence `reasoning` to the user.
- **Profile URLs (`normalizeValidProfileUrl()` + `page.getAnnotations()`):** Extract real embedded PDF hyperlinks (`linkedin.com/in/...`, `github.com/...`) on upload, and strictly reject placeholder words like `"LinkedIn"` or `"GitHub"` on both client heuristics and server post-validation.
- **Dense Multi-Page CVs:** Never aggressively slice senior resumes (`compactResumeForMatch`: 1800-char summary, 10 experiences × 10 bullets × 350 chars, 100% of `skills[]`).
- **Cover Notes:** Strictly 95–135 words, 2 plain human paragraphs grounded in 1–2 real resume projects, zero AI buzzwords/clichés.

## 4. Regression Test Requirement
Every real-world AI/extraction defect caught on a live job posting (e.g., AssureSoft Greenhouse, Getronics LinkedIn, Gupy PT-BR) MUST add a deterministic unit test in `src/core/*.test.ts` before closing the task.
