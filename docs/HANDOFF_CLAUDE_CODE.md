# VagaPilot — Handoff to Claude Code (state at `v4.4.0`, 2026-12-08)

> Migrated from Google Antigravity. Read this file + `AGENTS.md` + `docs/04-prd.md` before touching code.
> Owner: Cris (`crssoares.js@gmail.com`), Recife/BR, TCC research project. Reply to him in **PT-BR**.

## 1. Current state
- `main` @ `ceae458` (tag `v4.4.0`), pushed to `github.com/cybercris/VagaPilot`. Working tree clean.
- Quality gates at last run: `tsc --noEmit` clean · unit tests green · LCOV **84.3%** (gate ≥ 75%) · `agents:all` **5/5 PASS** (Security Guardian 0 CRITICAL/0 HIGH, Clean-Room QA 6/6) · `npm run build` + `build:extension` OK.
- Stack: React 19 + Vite 8 + Tailwind 4 SPA · Express BFF `server.ts` (bundled to `dist/server.mjs` via esbuild) · Gemini (`@google/genai`) · Firebase Auth/Firestore · Manifest V3 Chrome Side Panel extension (generated from TS) · Node ≥ 22 · Windows dev box.

## 2. Release history (this migration window)
| Version | What shipped |
|---|---|
| `v4.0.0` | Pre-Computed Assisted **Express Queue** (`src/core/expressQueueEngine.ts`), Side Panel sync via `vp_express_queue`, Anti-Theater QA probe, dead-end alert detector |
| `v4.1.0` | **Vagas do Dia / Daily Radar** (`dailyRadarEngine.ts`, `scripts/daily-radar-crawler.ts`, `npm run harvest:daily`, 0 tokens), Tinder-style + list UI (`DailyRadar.tsx`) |
| `v4.2.0` | OwlApply-calibrated **Match Engine**: verbatim 0-token HTML extractor (`jobPageExtractor.ts`), 3-tier criticality (2.0x/1.5x/1.0x), graded skills strong/partial/missing, `<10ms` deterministic 503 fallback |
| `v4.3.0` | **Zero mock data** (+ Firestore purge of `track-seed-*`), inline PDF preview before Gmail send, auto PT/EN CV, dual attach, concise filenames, ATS Audit cache by CV fingerprint, tracker shows job URL + `appliedAt` |
| `v4.4.0` | **Interview Radar** (Gmail → Minhas Candidaturas → Google Agenda), human-in-the-loop 1-click approval — details below |
| `v4.5.3` | Application Journal (what was sent in each application, reviewable in the job detail) + Application Profile (current salary / range / motivations used by autofill); QA `dryRun` for Express Queue — see `docs/BACKLOG_V4_5.md` |
| `v4.5.2` | LinkedIn safe mode (no script/scroll/click/autofill on linkedin.com) + salary/comment signals from pasted posts — see `docs/BACKLOG_V4_5.md` |
| `v4.5.0` | Backlog phases 2–5: radar ranking, LinkedIn posts triage (search scan / saved / 07:00), DM interview detection, opt-in Claude Deep Audit, automation kit — see `docs/BACKLOG_V4_5.md` |

## 3. v4.4.0 Interview Radar — architecture
- `src/core/interviewSyncEngine.ts` (+ `.test.ts`): deterministic classifier. Rejects rejections (PT/EN), job-alert digests, plain ACKs, `[VagaPilot Tracking]` receipts. Extracts date/time (ISO, `DD/MM às HHhMM`, `10 de dezembro às 14h`, `Dec 12 at 2:30 PM`, `amanhã às 9h30`) as `-03:00` 45-min slots, Meet/Zoom/Teams/Calendly links, matches tracked companies/recruiters. Store: `data/interview-suggestions.json` (git-ignored). Uses `node:fs` → **server/CLI only**.
- `src/core/googleWorkspaceService.ts` (browser-safe): `fetchRecentInterviewEmails` (Gmail REST, `gmail.readonly`), `createGoogleCalendarEvent` (`calendar.events`, **zero attendees**, `sendUpdates=none`), `buildGoogleCalendarTemplateUrl` (0-auth fallback).
- `src/core/firebase.ts`: `WORKSPACE_SCOPES` now = `gmail.send`, `drive.file`, `gmail.readonly`, `calendar.events`. Token in memory only.
- `server.ts`: `GET /api/interviews/suggestions`, `POST /api/interviews/sync-tracker | ingest | decide` (rate-limited, inputs clamped).
- `scripts/ingest-interview-emails.ts` → `npm run interviews:ingest -- --file=<json> [--source=automation|manual]` (works without the server).
- UI: `src/components/InterviewRadarPanel.tsx` rendered at top of `JobTracker.tsx`; `App.tsx` syncs tracker snapshot (debounced) and passes `gmailAccessToken` / `handleConnectGmail`.

## 4. Open items (priority order)
0. **Active backlog: [`docs/BACKLOG_V4_5.md`](./BACKLOG_V4_5.md)** (phases 1–5, root causes per item). Phase 1 is in the working tree (not committed yet). Review: [`REVIEW_SENIOR_PO_UX_2026-12.md`](./REVIEW_SENIOR_PO_UX_2026-12.md). Claude design: [`ADR_CLAUDE_PROVIDER.md`](./ADR_CLAUDE_PROVIDER.md).
1. **Antigravity automations** (exist only in Antigravity, under `C:\Users\Cris\.gemini\config\sidecars\`): `vagapilot-daily-radar` (07:00) and `vagapilot-interview-sync` (23:00, created 2026-12-08, **not yet enabled / not test-run**). See §6 for Claude Code alternatives.
2. **v4.5.0 (approved by Cris, not started)** — see §5.
3. Coverage gaps worth closing: `googleWorkspaceService.ts` (61%), `liveJobHarvester.ts` (42%), `resumePdfGenerator.ts` (19%), `storage.ts` (50%).

### Deferred by Cris (2026-12-08) — do not propose as next steps
- **Interview Radar live verification** (`http://localhost:3000/?dev=1&qa-live=1` → Minhas Candidaturas → "Verificar Gmail agora", approve/dismiss). Status: **unverified live**.
- **Google OAuth consent for new scopes** (`gmail.readonly` restricted + `calendar.events` on the Firebase project's consent screen; Gmail API + Google Calendar API enablement). Status: **not configured**.
- Consequence (anti-theater): until both are done, in-app Gmail reading and direct Calendar event creation must be treated as **not working**. Working paths without these scopes: the 0-auth `buildGoogleCalendarTemplateUrl` link and `npm run interviews:ingest`.

## 5. v4.5.0 plan — LinkedIn Saved Posts triage + "Posts do LinkedIn" in Vagas do Dia
Approved decisions: build after v4.4.0 · date window selectable in UI · batch review send · include in 07:00 automation.

A. **Saved Posts triage (user-triggered, Chrome Side Panel)**
- **Superseded in v4.5.2 (LinkedIn safe mode):** the extension no longer reads, scrolls or clicks on LinkedIn; posts are copied and pasted into "Posts do LinkedIn". Original plan: user opens `linkedin.com/my-items/saved-posts/` and clicks **"Varrer salvos"** in the Side Panel. Extension reads the live DOM of the user's own tab (no headless login, no background crawling), gentle paced scroll + "see more" expansion, parses relative dates (`13h`, `1w`, `2mo`, `1yr`) → ISO.
- Windows (UI controls): **email default 3 weeks**, **DM-to-recruiter default up to 3 months**; older posts dropped.
- Deterministic 0-token classifier first (job signals: vaga/oportunidade/hiring/contratando, email regex incl. `[at]` obfuscation, ATS/form links; non-job filter: company branding, freelance gigs, mentoring). Gemini only for ambiguous posts, inside `<UNTRUSTED_LINKEDIN_POST>`.
- Buckets: **E-mail** → reuse "Candidatura por E-mail" pipeline (`LinkedInEmailApply.tsx`, `/api/ai/linkedin-email-draft`, auto PT/EN CV, PDF preview) · **DM** → generated DM text + "Abrir perfil" (user pastes/sends) · **Form/ATS** → Express Queue. Dedup vs tracker (URL / company+title / recruiter email).
B. **Batch review & send:** checkbox list, editable subject/body, CV preview → **"Enviar selecionados (N)"** (explicit click required); each send logs `TrackedJob` `Applied` with real `appliedAt`, post URL, recruiter email, Gmail message id.
C. **"Posts do LinkedIn" section in Vagas do Dia:** public Google-grounded search via existing `src/core/linkedinOrganicHunter.ts` (no LinkedIn login), hooked into the 07:00 crawler; prioritize posts with recruiter email; freshness ≤ 3 weeks.
**Hard limits:** no authenticated unattended LinkedIn crawler (ToS + ban risk); no auto-send email/DM.

## 6. Running things outside Antigravity
- Daily Radar (0 tokens, no agent needed): Windows Task Scheduler → `npm.cmd run harvest:daily -- --hours=48 --source=automation` in the repo dir at 07:00.
- Interview Radar needs a mailbox reader. Options: (a) keep using the Antigravity automation; (b) headless Claude Code on a schedule: `claude -p "<prompt from vagapilot-interview-sync sidecar.json>" --allowedTools "Bash(gmail readonly:*),Bash(gcalendar readonly:*),Bash(npm.cmd run interviews:ingest:*)"` (only if the `gmail`/`gcalendar` CLIs stay authenticated); (c) in-app "Verificar Gmail agora" button (already works via OAuth).
- MCP server in repo: `claude mcp add vagapilot -- npx.cmd tsx mcp/vagapilot-mcp-server.ts`.

## 7. Commands
```powershell
npm.cmd run dev              # http://127.0.0.1:3000 (dev; ?dev=1 shows all tabs, &qa-live=1 HUD)
npm.cmd run lint             # tsc --noEmit (~2s) — run first
npm.cmd run test:coverage    # unit tests + LCOV gate >= 75%
npm.cmd run build            # client + dist/server.mjs
npm.cmd run build:extension  # writes vagapilot-extension/ (git-ignored)
npm.cmd run agents:all       # 5-agent QA fleet (needs dev server running)
npm.cmd run interviews:ingest -- --file=data/x.json
npm.cmd run harvest:daily
```
New test files must be added to BOTH `package.json` `test` script and `scripts/test-coverage-gate.mjs` `TEST_FILES`.

## 8. Gotchas learned (do not repeat)
- Mock/seed data must never return (`track-seed-*`, `cv-sample-senior-en`) — Cris is testing with his real Google account.
- `--follow-tags` does NOT push lightweight tags → push tags explicitly.
- Server restarts kill the dev daemon; restart after editing `server.ts`.
- Files that import `node:fs` (`*Engine.ts` stores) must not be imported by React components — put browser code in separate modules.
- LinkedIn post language decides CV language (PT post → PT CV); filenames `Cristiano_Soares_PTBR.pdf` / `_ENG.pdf`.
- QA/UX agents previously "validated" an auto-apply feature that did not really submit — always verify real outcomes (see `.claude/skills/clean-room-blackbox-qa`).

## 9. Skills
Project skills were copied from `.agent/skills/` to `.claude/skills/` (same `SKILL.md` format). Most relevant: `vagapilot-qa-agent`, `clean-room-blackbox-qa`, `vagapilot-security-guardian`, `vagapilot-ai-calibration`, `chrome-extension-sync`, `sdd-living-docs`, `vagapilot-product-ux-designer`.
