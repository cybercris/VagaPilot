---
description: Run full post-prompt verification (TypeScript lint, unit tests, Vite build, Playwright E2E + screenshot visual inspection, and auto-fix loop) before completing a task.
---

1. Run `npm run lint && npm test && npm run build`.
2. Ensure the local VagaPilot server is running on `http://localhost:3000`.
3. Run `npm run qa` (or call the `vagapilot_run_qa_suite` MCP tool).
4. Read `qa-artifacts/report.json` and visually inspect all screenshots in `qa-artifacts/`.
5. If any check failed or any screenshot shows a visual/layout bug, fix the code and repeat steps 1–4 until all checks and screenshots are green.
