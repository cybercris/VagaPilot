---
name: vagapilot-antigravity-handoff
description: Onboarding and local execution guide for migrating VagaPilot from Google AI Studio to Google Antigravity, including local Git baseline initialization, real headed Chrome Extension Side Panel Playwright testing, MCP server wiring, and continuing from v2.3.
---

# VagaPilot — Google Antigravity Local Handoff Skill

Use this skill when setting up VagaPilot locally inside **Google Antigravity** or verifying capabilities that Google AI Studio's cloud container could not execute natively.

## 1. Local Baseline Setup (Run Once After Export)

```bash
# 1. Initialize Git tracking (AI Studio exports without .git)
git init
git add .
git commit -m "chore: import VagaPilot v2.3 baseline from AI Studio"
git tag v2.3.0

# 2. Configure local environment
cp .env.example .env
# Add your real GEMINI_API_KEY inside .env

# 3. Install dependencies & verify baseline
npm install
npm run lint && npm test && npm run build
```

## 2. Unlock Capabilities Impossible in AI Studio Cloud

### A. Real Chrome Extension (`chrome.sidePanel`) E2E Testing with Playwright
AI Studio's headless Chromium could not mount Chrome's native `chrome.sidePanel` frame. In local Antigravity, build the unpacked extension and launch a **headed persistent Chromium context**:

```bash
npm run build:extension
```

Then run a local Playwright script with:
```js
import { chromium } from 'playwright';
import path from 'node:path';

const extPath = path.resolve('./vagapilot-extension');
const context = await chromium.launchPersistentContext('', {
  headless: false,
  args: [
    `--disable-extensions-except=${extPath}`,
    `--load-extension=${extPath}`,
  ],
});
```
Verify these exact scenarios locally:
1. **Non-job site blocking:** Open `https://web.whatsapp.com` → confirm Side Panel does NOT auto-open.
2. **Multi-tab session isolation:** Open Ashby Job A → start Match scan → switch to Ashby Job B / AssureSoft Greenhouse (`?gh_jid=4730866006`) → confirm Job A finishes in background cache while Job B scans cleanly → switch back to Job A and verify 0ms cached restoration.
3. **Real Autofill + PDF Upload:** Trigger **Fill Application for Me** on AssureSoft Greenhouse → verify `Country (Residence)`, English `<select>`, Monthly USD salary, `<input type="file">` PDF attachment (`files.length === 1`), and untouched honeypot `#edit-url`.

### B. Connect the Local VagaPilot MCP Server
Add `mcp/mcp-config.example.json` to your Antigravity MCP configuration so the agent can invoke `vagapilot_run_qa_suite`, `vagapilot_build_extension_bundle`, and health tools directly via `npm run mcp`.

### C. Google Workspace OAuth (`gmail.send` & `drive.file`)
- Keep OAuth tokens strictly client-side in browser memory for the web app.
- For automated QA reporting, run `npm run qa` to regenerate `public/qa-reports/latest/report.json`, `qa-report.md`, and all 10 PNGs, then export via **QA & Drive → Save Doc, .md & Screenshots to Drive** (or configure a local desktop OAuth script if desired).

## 3. Continuity Rules
- Always invoke `/init` (`.agent/workflows/init.md`) at the start of a fresh session.
- Follow `bilingual-engineering-mindset` (think in English, reply in PT-BR).
- Follow `sdd-living-docs` to increment `docs/SDD_VAGAPILOT.md` and `docs/HISTORICO_CHAT_VAGAPILOT.md` (now linking real Git commit hashes!) on every feature or release (`v2.4+`).
