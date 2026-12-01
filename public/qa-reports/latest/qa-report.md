# VagaPilot — Automated Pre-Release QA Verification Report

- **Overall Status:** PASSED
- **Started:** 2026-12-01T19:42:16.255Z
- **Completed:** 2026-12-01T19:43:34.344Z
- **Checks Passed:** 15 / 15
- **Failed Checks:** 0
- **Console / Page Errors:** 0
- **Screenshots Captured:** 10

## End-to-End Scenarios Tested

### [PASS] Real External Job — AssureSoft Greenhouse DOM Autofill (Country, Select, CV PDF, Honeypot)
- Verified live AssureSoft DOM: Country="Brazil", English <select>="19952180006", Salary="$12,100 USD/month", File="Lucas_Ferreira_Senior_FullStack_2026.pdf" (files=1), honeypot untouched

### [PASS] Job #1 — LinkedIn Post → Email Apply + Honest CV Tailor (Hydrogen)
- Extracted denise.martins@getronics.com | Subject: "Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto" | Truth-Locked CV PDF generated via Hydrogen (gated behind Gmail confirmation modal)

### [PASS] Job #2 — Hiring.cafe / Explore Jobs + Ashby EN Apply
- Verified Hiring.cafe URL and discovered 5 live AI-matched jobs
- Autofilled deterministic + AI screening answers on Ashby EN (fullName=Lucas Andrade Ferreira) and submitted to Job Tracker

### [PASS] Job #3 — Hydrogen Match Score + Short Human Cover Note + Gupy PT-BR Apply
- Hydrogen Match Score=92% (14.5s) | Human Cover Note=128 words (0 clichés) | Gupy PT-BR autofilled & submitted

## Full Verification Matrix

| Scenario | Check | Result | Duration | Evidence / Output |
| --- | --- | --- | --- | --- |
| Backend & Security | `api_health_dual_tier` | PASS | — | HTTP 200 accuracy=gemini-4-hydrogen fast=gemini-3.1-flash-lite |
| Backend & Security | `api_ssrf_guard` | PASS | — | Blocked loopback URL with HTTP 400 |
| Backend & Security | `api_linkedin_ssrf_guard` | PASS | — | Blocked cloud metadata URL on LinkedIn parser with HTTP 400 |
| Backend & Security | `api_extension_cors` | PASS | — | OPTIONS HTTP 204, ACAO=chrome-extension://vagapilottestextensionid, ACAC=true |
| Android Mobile PWA | `pwa_android_manifest` | PASS | — | /manifest.webmanifest name="VagaPilot" share_target="/?shared=1" icons=3 |
| Scenario 0: Real AssureSoft Greenhouse DOM | `real_assuresoft_greenhouse_dom_autofill` | PASS | 3.58s | Verified live AssureSoft DOM: Country="Brazil", English <select>="19952180006", Salary="$12,100 USD/month", File="Lucas_Ferreira_Senior_FullStack_2026.pdf" (files=1), honeypot untouched |
| Core Platform | `shell_and_topnav` | PASS | 0.35s | TopNav, Copilot Active CV selector, 0ms Instant Stack Preview, and zero horizontal overflow verified |
| Scenario 1: LinkedIn Email Apply (Job #1) | `scenario1_linkedin_email_and_honest_tailor` | PASS | 14.73s | Extracted denise.martins@getronics.com \| Subject: "Desenvolvedor Front-End Sênior \| Getronics \| Vaga em aberto" \| Truth-Locked CV PDF generated via Hydrogen (gated behind Gmail confirmation modal) |
| Scenario 2: Hiring.cafe & Explore Jobs (Job #2) | `scenario2_hiringcafe_and_ai_discovery` | PASS | 8.53s | Verified Hiring.cafe URL and discovered 5 live AI-matched jobs |
| Scenario 2: Hiring.cafe & Explore Jobs (Job #2) | `scenario2_ashby_en_autofill_and_apply` | PASS | 9.79s | Autofilled deterministic + AI screening answers on Ashby EN (fullName=Lucas Andrade Ferreira) and submitted to Job Tracker |
| Scenario 3: Match Score, Short Cover Note & Gupy PT-BR (Job #3) | `scenario3_hydrogen_match_and_gupy_apply` | PASS | 29.73s | Hydrogen Match Score=92% (14.5s) \| Human Cover Note=128 words (0 clichés) \| Gupy PT-BR autofilled & submitted |
| Core Workspaces | `resume_studio_and_ats_parser` | PASS | 0.78s | Resume Studio Multi-CV Gallery & Raw ATS Parser verified |
| Core Workspaces | `job_tracker_applied_verification` | PASS | 0.94s | Job Tracker Kanban & Table views verified with newly applied jobs |
| Core Workspaces | `mock_interview_qa_drive_and_settings` | PASS | 0.80s | Mock Interview, QA & Drive tab, Settings & LGPD, and light/dark theme toggle verified |
| Android Mobile PWA | `android_mobile_share_target_and_layout` | PASS | 2.54s | Android 390x844 layout, bottom navigation bar, and Share -> VagaPilot routing verified with zero overflow |

## Screenshots Captured

1. **Real AssureSoft Greenhouse Form: Country (Residence), English <select>, Monthly USD & PDF File Attached** (Scenario 0: Real AssureSoft Greenhouse DOM) — `00-real-assuresoft-greenhouse-autofill.png`
2. **LinkedIn Post -> Recruiter Email & Honest Tailored CV PDF (Hydrogen)** (Scenario 1: LinkedIn Email Apply (Job #1)) — `01-scenario1-linkedin-email-apply.png`
3. **Hiring.cafe Launcher + AI-Matched Live Job Leads** (Scenario 2: Hiring.cafe & Explore Jobs (Job #2)) — `02-scenario2-hiringcafe-explore.png`
4. **Job #2 Applied via Ashby EN 1-Click Autofill & Submit** (Scenario 2: Hiring.cafe & Explore Jobs (Job #2)) — `03-scenario2-ashby-applied.png`
5. **Gemini 4 Hydrogen Match Score (92% in 14.5s)** (Scenario 3: Match Score, Short Cover Note & Gupy PT-BR (Job #3)) — `04-scenario3-match-score.png`
6. **Authentic Short Human Cover Note (128 words, cliché-free)** (Scenario 3: Match Score, Short Cover Note & Gupy PT-BR (Job #3)) — `05-scenario3-human-cover-note.png`
7. **Job #3 Applied via Gupy PT-BR 1-Click Autofill & Submit** (Scenario 3: Match Score, Short Cover Note & Gupy PT-BR (Job #3)) — `06-scenario3-gupy-applied.png`
8. **Resume Studio & Raw ATS Parser Preview** (Core Workspaces) — `07-resume-studio.png`
9. **Job Tracker Kanban showing Applied Jobs** (Core Workspaces) — `08-job-tracker-applied.png`
10. **Android Phone (390x844) Web Share Target -> Email Apply** (Android Mobile PWA) — `09-android-mobile-share.png`

## Errors & Observations

- Zero VagaPilot console errors and zero uncaught page exceptions detected.

## Known Platform Limitations & Recommendations

- **Google Drive Auto-Upload:** Google Workspace OAuth (`drive.file`) is client-side only for security, so headless AI Studio cannot upload directly without your tap. Open **QA & Drive** and click **Save Doc, .md & Screenshots to Drive** to push this exact report, `.md` file, and all PNGs into a timestamped Drive folder.
- **Chrome Extension `sidePanel` UI:** Headless Chromium cannot mount Chrome's native `chrome.sidePanel` frame directly, so our QA agent tests the real external AssureSoft Greenhouse DOM (`Country (Residence)`, `<select>`, `<input type="file">` PDF attach, honeypot guard) directly in Chromium and validates all extension heuristics via unit tests.
