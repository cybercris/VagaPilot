# CLAUDE.md — VagaPilot (Claude Code entrypoint)

@AGENTS.md
@docs/HANDOFF_CLAUDE_CODE.md

## Workspace invariants (migrated from GEMINI.md)
1. After every verified task: commit cleanly and `git push origin main` (push tags explicitly: `git push origin vX.Y.Z`).
2. Run `npm.cmd run agents:all` before committing ONLY when runtime code changed (`src/`, `server.ts`, extension runtime, executable `scripts/`). Skip on docs/skills/CI-only changes.
3. Whenever `src/core/chromeExtensionBuilder.ts` or `src/core/chromeExtensionSidepanel.ts` changes: `npm.cmd run build:extension` and remind the user to click **Reload** in `chrome://extensions`.
4. `/api/ai/match` defaults to Deep Audit (`isDeepMode = mode !== 'fast'`, 7-day disk cache) + deterministic scoring in `src/core/scoring.ts`. Never fabricate resume skills or leak CV skills into JD extraction.
5. Never stage `dev-dist/`, `dist/`, `data/`, `coverage/`, `.env*`, `vagapilot-extension/`, or personal PDFs.
6. Keep `package.json` version, extension `manifest.json` (`src/core/chromeExtensionBuilder.ts`), TopNav badge, `expressQueueEngine.ts`, `dailyRadarEngine.ts`, `ExploreJobs.tsx`, `App.tsx` aligned 1:1 at `4.x.y` (enforced by `src/core/urlUtils.test.ts`). **NEVER** bump to `5.0.0` unless the user explicitly asks.

## Global engineering rules (user-level)
- Code, comments, tests and technical docs in **English**; all explanations to the user in **Brazilian Portuguese (PT-BR)**.
- Windows PowerShell 5.1: use `npm.cmd` / `npx.cmd`, chain with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` (never `&&`). Avoid inline `node -e` with double quotes; write a script file instead.
- Spawn CLIs with `spawnSync(process.execPath, [entry, ...args], { shell: false })` — never `shell: true`.
- Untrusted external text in LLM prompts goes inside `<UNTRUSTED_...>` tags. All external fetches use `AbortSignal.timeout(...)`.
- Production: fail-closed auth on `/api/*` (except `/api/health`), `/api/qa/*` disabled, JSON 404 for unmatched `/api/*`, DNS-rebinding SSRF checks on every redirect hop.
- Anti-theater QA: never call a feature "passing" based on HTTP 200 or screenshots alone; verify the real outcome. Never mark CAPTCHA/human-gated flows as submitted.
- Zero-Dead-End UX: every error/alert renders a 1-click recovery CTA; localized errors (no raw English JSON leaks).
- Never bypass CAPTCHAs/anti-bot, never send emails/DMs or submit forms without explicit user confirmation.
