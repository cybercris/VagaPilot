---
description: Run VagaPilot startup pre-launch readiness audit across TypeScript, tests, production build, MV3 Chrome Web Store bundle, security/rate-limit checks, and Playwright Real-User UX Critic.
---

1. Load `.agent/skills/vagapilot-startup-launch/SKILL.md`, `.agent/skills/vagapilot-product-ux-designer/SKILL.md`, and `.agent/skills/vagapilot-real-user-critic/SKILL.md`.
2. Run static and deterministic checks:
   - `npm run lint` (0 errors)
   - `npm test` (all unit + Firestore rules + MV3 extension syntax tests passing)
   - `npm run build` (clean Vite + PWA production bundle)
   - `npm run build:extension` (verify all 7 MV3 files including `bridge.js` export cleanly)
3. Verify local server health (`http://127.0.0.1:3000/api/health`) and run the Real-User Simulator + Gemini Vision UX Critic (`npm run sim:user`).
4. Inspect `public/qa-reports/user-sim/critic-report.md` and the captured PNG screenshots; confirm `p0Blockers === 0`, `consoleErrors === 0`, and `overallUserScore >= 88`.
5. Audit production blockers from `docs/LAUNCH_ROADMAP_7DAYS.md` (rate limiting on `/api/ai/*`, Firebase Authorized Domains, `/privacy` & `/terms`, Chrome Web Store PNG icons, BYOK / Gmail fallback) and report a crisp Go/No-Go checklist in **PT-BR**.
