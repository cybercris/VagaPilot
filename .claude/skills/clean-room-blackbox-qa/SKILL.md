---
name: clean-room-blackbox-qa
description: Context-Isolated Clean-Room Black-Box QA Engineer skill. Tests applications from the outside with ZERO knowledge of builder chat history or internal assumptions — hunting real-world UX & concurrency bugs (rapid double-click spam, missing disabled states, race conditions, empty/invalid inputs, rapid tab switching, console/network errors, and layout breaks). Portable across any web/extension project.
---

# Clean-Room Black-Box QA Skill (Zero-Context Adversarial Tester)

## 1. Why Clean-Room QA Exists (Anti-Confirmation-Bias Rule)
A builder agent that just wrote a feature suffers from **confirmation bias**: it subconsciously tests only the happy path it coded.
A **Clean-Room QA Agent** operates under strict context segregation:
- **Zero Chat History:** Does NOT assume how buttons, APIs, or loading states are supposed to work internally.
- **Skeptical User & Tester Mindset:** Actively tries to **break** the application the way real impatient users do.
- **Execution-Driven Proof:** Every assertion is verified against live DOM state, real network request counts, HTTP status codes, and rendered pixels — never by just reading source code.

## 2. Mandatory Black-Box Test Probes (Run on Every App & Extension)
1. **Idempotency & Double-Click Spam Probe (CRITICAL):**
   - For EVERY async/AI/submit button (e.g., *Deep Audit*, *Analyze*, *Search*, *Save*, *Send*), click rapidly **3–5 times within 200ms**.
   - **Pass Criteria:**
     - Button immediately becomes `disabled` (or visually locked) while in flight.
     - Network interceptor observes **at most 1** outbound request (never 2+ duplicate calls burning tokens or duplicating records!).
2. **Adversarial & Invalid Input Probe:**
   - Submit empty inputs, malformed URLs (`javascript:alert(1)`, `http://127.0.0.1:9999`), broken emails, and overly long strings.
   - **Pass Criteria:** Friendly inline validation error shown; zero `500` responses, zero unhandled JS exceptions.
3. **Rapid Navigation & Refresh Resilience Probe:**
   - Click rapidly across every top-level tab, open/close popovers/drawers, and reload (`F5`).
   - **Pass Criteria:** Zero React/DOM console errors, zero orphaned overlays, state persists cleanly, no unexpected login/onboarding flash for active sessions.
4. **Responsive & Overflow Integrity Probe:**
   - Verify desktop (`1366×900`) and mobile (`390×844`) viewports have zero horizontal overflow (`scrollWidth <= innerWidth + 2`) and zero clipped interactive buttons.
5. **Product Utility Reality Check:**
   - Ask from an outsider's perspective: *"If I just discovered this app today without reading docs, is every visible button useful, obvious, and responsive?"* Flag dead/confusing controls as P1 defects.
6. **Anti-Theater End-to-End Outcome Truthfulness Probe (`CR-OUTCOME-TRUTH` — CRITICAL):**
   - Passing UI mechanics (`200 OK`, disabled buttons) is **NOT** sufficient if the core value promise silently fails or hallucinates downstream.
   - **Outcome Honesty:** Verify automation/submission routes NEVER report `submitted` without verifiable post-submit confirmation; human gates (CAPTCHA, email code, SSO login) MUST surface truthfully (`needs_human_captcha` / `assisted_sidepanel`).
   - **Zero Fabrication & Routing:** Inject synthetic missing skills (e.g., `Rust`, `COBOL`, `Kubernetes`) into a probe job and assert `0%` leakage into generated pitches/payloads, `< 2s` batch preparation, and honest routing (`direct_email` vs. `assisted_sidepanel` vs. `auto_eligible`).
   - **Zero-Dead-End Alerts & Extension Sync:** Assert every error/blocked state includes a 1-click recovery CTA (`deadEndAlerts === 0`) and that Web App queue state (`vagapilot_v1_express_queue`) matches Chrome Extension MV3 (`bridge.js` → `sidepanel.js`) version `1:1`.

## 3. How to Run in VagaPilot (or Any Future Project)
```powershell
npm.cmd run qa:cleanroom
```
Outputs structured JSON & Markdown reports to `public/qa-reports/cleanroom/` (`report.json` + `cleanroom-qa-report.md`).
When spawning an Antigravity subagent for Clean-Room QA, pass **ONLY**:
1. The running URL (`http://127.0.0.1:3000`) and built extension folder (`vagapilot-extension/`)
2. The high-level user goal (1–2 sentences)
3. **NEVER** pass the builder's code diff or explanation of how you fixed a bug — let the Clean-Room QA try to break it blind!
