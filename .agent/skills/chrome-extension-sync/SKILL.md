---
name: chrome-extension-sync
description: Guidelines for developing, testing, and exporting VagaPilot's native Manifest V3 Chrome Side Panel extension (zero iframe, live DOM reader/autofill, and automatic same-origin tab relay).
---

# VagaPilot Chrome Side Panel Extension Skill

## Architecture Rules
1. **Zero `<iframe>` Embedding:** Never embed VagaPilot inside an `<iframe>` in `sidepanel.html`. Render native MV3 HTML/CSS/JS (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`) so host `X-Frame-Options` / `CSP frame-ancestors` never refuse the panel.
2. **Dual-Path API Transport (`apiPost`):**
   - **Strategy 1:** Direct `fetch()` with `credentials: 'include'` (works directly against `http://localhost:3000` or public hosts with CORS middleware in `server.ts`).
   - **Strategy 2 (Same-Origin Tab Relay):** If direct `fetch()` receives a non-JSON proxy redirect (such as AI Studio `ais-dev-*.run.app` `SameSite=Lax` cookies), automatically locate or open a VagaPilot tab and run `fetch('/api/ai/...', { credentials: 'same-origin' })` inside that tab via `chrome.scripting.executeScript`.
3. **Human-in-the-Loop Live DOM Autofill:**
   - Use native `HTMLInputElement.prototype` / `HTMLTextAreaElement.prototype` value setters + `input` & `change` bubbling events so React/Vue ATS forms (Ashby, Gupy, Greenhouse, Lever, Breezy) register every populated value.
   - Highlight filled inputs in emerald (`#10b981`) and **NEVER** programmatically click Submit.
4. **Validation Before Export:**
   - Validate generated extension JS syntax with `node:vm` (`npm test` + syntax check).
   - Run `npm run build:extension` (or MCP tool `vagapilot_build_extension_bundle`) to update `./vagapilot-extension/` directly for Chrome `chrome://extensions` → **Reload**.
