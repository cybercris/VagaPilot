---
description: VagaPilot workspace invariants (auto-commit cadence, Deep Audit default, extension rebuilds, and strict git staging hygiene).
---

# VagaPilot Workspace Rules

1. **Auto-Commit & Push After Verified Tasks:** After every successful task (and after QA passes when runtime code changed), automatically commit cleanly and `git push origin main` (with semantic tags on milestone releases).
2. **Scoped Multi-Agent QA:** Run `npm.cmd run agents:all` before committing **only** when modifying real runtime code, features, or refactors (`src/`, `server.ts`, extension runtime, or executable `scripts/`). Skip it on docs/skills/CI-only tasks.
3. **Chrome Extension Sync:** Whenever `src/core/chromeExtensionBuilder.ts` or `src/core/chromeExtensionSidepanel.ts` changes, run `npm.cmd run build:extension` and remind the user to click **Reload** in `chrome://extensions`.
4. **Match Engine Default:** `/api/ai/match` defaults to 3-way parallel `gemini-4-hydrogen` Deep Audit (`isDeepMode = mode !== 'fast'`, 7-day disk cache) with deterministic TypeScript scoring in `src/core/scoring.ts`. Never fabricate resume skills or leak CV skills into JD extraction.
5. **Strict Git Hygiene:** Never stage `dev-dist/`, `data/`, `coverage/`, `.env*`, `vagapilot-extension/`, or personal PDFs.
6. **Unified Versioning & Major-Version Freeze:** Always keep Chrome Extension `manifest.json` (`src/core/chromeExtensionBuilder.ts`) aligned 1:1 with `package.json` (`3.x.y`, enforced by `src/core/urlUtils.test.ts`). **NEVER** advance to major version `4.0.0` unless the user explicitly instructs to do so.
