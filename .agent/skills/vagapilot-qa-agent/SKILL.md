---
name: vagapilot-qa-agent
description: Automated post-prompt QA & visual self-healing agent for VagaPilot. Runs TypeScript lint, unit tests, production build, and headless Playwright end-to-end verification across all modules, inspects screenshots for visual/UX regressions, fixes defects automatically, and re-verifies before ending any task.
---

# VagaPilot Post-Prompt QA & Self-Healing Agent

Run this skill automatically after implementing any feature, UI adjustment, backend route, or Chrome extension update — **before reporting completion to the user**.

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
Ensure the dev server is running (`npm run dev` on port `3000`), then execute:
```bash
npm run qa
```
(Or invoke the `vagapilot_run_qa_suite` MCP tool if the `vagapilot-qa` MCP server is connected.)

This script automatically verifies:
1. `/api/health`, SSRF blocking (`127.0.0.1` -> HTTP `400`), and Chrome Extension CORS preflight (`OPTIONS` -> `204`).
2. Zero console errors, zero uncaught page errors, zero horizontal overflow at `1440x900`.
3. Interactive ATS Simulator (Ashby EN + Gupy PT-BR heuristic autofill with green highlights, never auto-submitting).
4. Live Job Paste Mode (`Fetch from URL`), Explore Jobs (Hiring.cafe URL + Chrome Side Panel v2.1 ZIP), Resume Studio (Multi-CV Gallery + Raw ATS preview), Job Tracker (Kanban + Table), Mock Interview, and Settings/LGPD (dark & light theme).

## Step 3: Visual Screenshot Auto-Validation
Open and inspect `qa-artifacts/report.json` AND inspect every generated PNG inside `qa-artifacts/`:
- `01-copilot-ashby.png`
- `02-autofill-gupy.png`
- `03-explore-extension.png`
- `04-resume-studio.png`
- `05-job-tracker.png`
- `06-mock-interview.png`
- `07-settings-lgpd.png`
- `08-light-mode.png`

Check visually for:
- Clipped or wrapping nav buttons, overlapping modals/tooltips, unreadable contrast in dark or light mode, broken layouts, or dead buttons.

## Step 4: Self-Heal Loop (Max 2 Cycles)
If ANY assertion in `report.json` fails OR any visual defect is spotted in the screenshots:
1. Patch the root cause surgically in `src/` or `server.ts`.
2. Re-run `npm run lint && npm test && npm run build && npm run qa`.
3. Re-inspect the affected screenshot(s) to confirm the fix before concluding your response.
