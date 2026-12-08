---
name: vagapilot-qa-agent
description: Automated post-prompt QA & visual self-healing agent for VagaPilot. Runs TypeScript lint, unit tests, production build, and Playwright end-to-end verification across all modules + live AssureSoft Greenhouse DOM, generates qa-report.md & 10 screenshots in public/qa-reports/latest/, inspects screenshots for visual/UX regressions, fixes defects automatically, and re-verifies before ending any task.
---

# VagaPilot Post-Prompt QA & Self-Healing Agent

**Token-Conservation Guardrail:** Run this skill **ONLY** when implementing real runtime code, building features, fixing application bugs, or refactoring (`src/`, `server.ts`, or Chrome Extension code). **SKIP** it on docs-only changes, `.md`/skill updates, GitHub UI/ruleset tasks, CI YAML tweaks, or pure Q&A/planning to conserve tokens.

## Step 1: Static & Unit Verification Gate
Run all static and unit tests first:
```bash
npm run lint && npm test && npm run build
```
If `firestore.rules` was touched, also run:
```bash
npx eslint firestore.rules
```
Fix any compilation, type, or unit test failures before starting browser QA.

## Step 2: Automated Playwright End-to-End & Screenshot QA
Ensure the local VagaPilot server is running (`npm run dev` on port `3000`), then execute:
```bash
npm run qa
```
(Or invoke the `vagapilot_run_qa_suite` MCP tool if the `vagapilot-qa` MCP server is connected.)

This script automatically verifies (15 checks):
1. `/api/health` (dual-tier `gemini-4-hydrogen` + `gemini-3.1-flash-lite`), SSRF blocking (`127.0.0.1` + cloud metadata -> HTTP `400`), Chrome Extension CORS preflight (`OPTIONS` -> `204`), and Android PWA `/manifest.webmanifest` (`share_target: "/?shared=1"`).
2. **Scenario 0 (Live External AssureSoft Greenhouse DOM):** `Country (Residence)="Brazil"`, English `<select>` CEFR `C1`, Monthly USD salary, real PDF attached to `<input type="file">` (`files.length === 1`), and spam honeypot `#edit-url` untouched.
3. **Scenario 1 (LinkedIn Email Apply + Honest CV Tailor):** Recruiter email extraction, natural subject/body, truth-locked PDF CV generation (gated behind Gmail confirmation modal).
4. **Scenario 2 (Hiring.cafe + Explore Jobs + Ashby EN Apply):** Live AI job discovery + 1-click autofill & submit to Job Tracker.
5. **Scenario 3 (Match Score + Short Human Cover Note + Gupy PT-BR Apply):** Fast reasoning match score + short cliché-free cover note (`<= 165` words) + Gupy PT-BR autofill & submit.
6. **Core Workspaces & Android Mobile:** Resume Studio + Raw ATS Parser, Job Tracker Kanban/Table, Mock Interview, QA & Drive tab, Settings & LGPD + theme toggle, and Android `390×844` Web Share Target with zero overflow.

## Step 3: Visual Screenshot & Markdown Report Auto-Validation
Inspect `public/qa-reports/latest/report.json`, `public/qa-reports/latest/qa-report.md`, and the key PNG screenshots in `public/qa-reports/latest/`:
- `00-real-assuresoft-greenhouse-autofill.png`
- `01-scenario1-linkedin-email-apply.png`
- `02-scenario2-hiringcafe-explore.png`
- `03-scenario2-ashby-applied.png`
- `04-scenario3-match-score.png`
- `05-scenario3-human-cover-note.png`
- `06-scenario3-gupy-applied.png`
- `07-resume-studio.png`
- `08-job-tracker-applied.png`
- `09-android-mobile-share.png`

Check visually for clipped or wrapping controls, overlapping modals/tooltips, unreadable contrast in dark or light mode, horizontal overflow, or broken states.

## Step 4: Self-Heal Loop (Max 2 Cycles)
If ANY assertion in `report.json` fails OR any visual defect is spotted in the screenshots:
1. Patch the root cause surgically in `src/` or `server.ts`.
2. Re-run `npm run lint && npm test && npm run build && npm run qa`.
3. Re-inspect the affected screenshot(s) to confirm the fix before concluding your response.
