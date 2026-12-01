---
description: Run full post-prompt verification (TypeScript lint, unit tests, Vite build, Playwright E2E + live AssureSoft DOM + screenshot visual inspection, living SDD check, and auto-fix loop) before completing a task.
---

1. Run `npm run lint && npm test && npm run build`.
2. Ensure the local VagaPilot server is running on `http://localhost:3000`.
3. Run `npm run qa` (or call the `vagapilot_run_qa_suite` MCP tool).
4. Read `public/qa-reports/latest/report.json` and `public/qa-reports/latest/qa-report.md`, and visually inspect the screenshots in `public/qa-reports/latest/`.
5. If any new feature, endpoint, or integration was added, follow `.agent/skills/sdd-living-docs/SKILL.md` to update `docs/SDD_VAGAPILOT.md`, `docs/HISTORICO_CHAT_VAGAPILOT.md`, and `README.md`.
6. If any check failed or any screenshot shows a visual/layout bug, fix the code and repeat steps 1–4 until all checks and screenshots are green.
