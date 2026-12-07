# VagaPilot Clean-Room Black-Box QA Report

- **Generated At:** 2026-12-07T16:45:39.572Z
- **Score:** **100/100** (PASS)
- **Probes:** 6/6 passed · Console Errors: 0 · 5xx: 0

| ID | Probe | Status | Evidence |
| --- | --- | --- | --- |
| CR-EXT-DBLCLICK | Extension Side Panel: Deep Audit Double-Click Spam (5x rapid clicks) | PASS | `{"found":true,"disabledImmediately":true,"disabledDuringFlight":true,"callsWhileInFlight":1,"callsAfterDone":1,"deepBadgePresent":true}` |
| CR-WEB-DBLCLICK | Web App CopilotDrawer: Deep Audit Double-Click Spam (5x rapid clicks) | PASS | `disabledDuringFlight=true, outboundMatchCalls=1 (expected 1)` |
| CR-TOKEN-QUOTAS | Token Budget Widget: Daily, Weekly & Monthly Quotas Visible | PASS | `tokenQuotasVisible=true` |
| CR-ADV-SSRF-UI | Adversarial Input: Private Loopback URL Rejected Cleanly in UI | PASS | `ssrfBlockedInUi=true` |
| CR-NAV-LAYOUT | Rapid Tab Stress + Desktop/Mobile Layout Overflow Check | PASS | `tabsClicked=4, desktopOverflow=false, mobileOverflow=false, consoleErrors=0, server5xx=0` |
| CR-OUTCOME-TRUTH | Outcome Truthfulness: Smart Anti-Bot Routing, Zero Skill Fabrication & v4.0 Side Panel Queue Sync | PASS | `status=200, prepMs=27ms, ashbyRoute=assisted_sidepanel, emailRoute=direct_email, zeroFabrication=true, extV4Synced=true` |