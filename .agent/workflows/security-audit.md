---
description: Run VagaPilot's automated AppSec & AI Security Agent (secrets scan, SAST, SSRF/CSRF/XSS/LLM prompt injection audit, Chrome MV3 checks, Firestore rules, and npm supply-chain audit), fix CRITICAL/HIGH issues, and re-verify.
---

# Security Audit & Hardening Workflow (`/security-audit`)

1. Read `.agent/skills/vagapilot-security-guardian/SKILL.md`.
2. Execute the automated Security Agent:
   ```powershell
   npm.cmd run security
   ```
3. Inspect the generated report at `public/qa-reports/security/security-report.md` (and `report.json`).
4. Fix all `CRITICAL` and `HIGH` findings (and actionable `MEDIUM` findings) across `server.ts`, `src/`, `vagapilot-extension`, `firestore.rules`, or `package.json`.
5. Rebuild extension bundle if extension code changed (`npm.cmd run build:extension`), run security regression tests (`npm.cmd test`), TypeScript check (`npm.cmd run lint`), and re-run `npm.cmd run security` until `0 CRITICAL` and `0 HIGH` findings remain.
6. Commit and push cleanly once all security & QA checks pass.
