---
name: vagapilot-startup-launch
description: Guides VagaPilot from local prototype to a real-user startup launch across 3 distribution channels (Hosted Cloud SaaS, official Chrome Web Store extension publishing, and clean GitHub self-hosted clone-and-run), enforcing production rate-limiting, Firebase/Google OAuth verification, Privacy/LGPD compliance, and billing/quota guardrails.
---

# VagaPilot Startup Launch & Multi-Channel Distribution Skill

Activate this skill whenever preparing VagaPilot for production deployment, public GitHub release, Chrome Web Store submission, or security/cost hardening before onboarding real external users.

## 1. Three-Channel Launch Architecture

### Channel A — Hosted Cloud SaaS (`https://app.vagapilot.com` or Cloud Run / Railway / Render)
- **Single-Container Build:** `npm run build` compiles Vite SPA + PWA into `dist/`; `server.ts` serves `dist/` statically + `/api/*` BFF endpoints on `PORT` (`process.env.PORT || 3000`).
- **Mandatory Production Guardrails (BEFORE sharing a public URL!):**
  1. **Rate Limiting & Abuse Guard on `/api/ai/*`:** Add per-IP + per-UID rate limits (e.g., 30 req/hour free tier, 200 req/hour signed-in) so bots cannot drain `GEMINI_API_KEY` quota on launch day.
  2. **Auth / Quota Gate:** Require Firebase ID token verification (or optional BYOK — *Bring Your Own Gemini API Key* header in self-hosted mode) on expensive endpoints (`/api/ai/match` deep mode, `/api/ai/tailor-resume-honest`, `/api/ai/explore-jobs`).
  3. **Firebase & Google OAuth Production Setup:**
     - Add production domain (`app.vagapilot.com`) + `localhost` to Firebase Console → *Authentication → Settings → Authorized domains*.
     - Configure Google Cloud OAuth Consent Screen (App Name, Logo, Privacy Policy URL `/privacy`, Terms URL `/terms`) — **note:** `gmail.send` is a **restricted scope** (requires Google OAuth verification for >100 external users; during Week 1 beta, either invite up to 100 beta Test Users in Google Cloud Console OR provide a 1-click `mailto:` / *"Copy Draft + Download Tailored PDF"* fallback that works for unlimited users with zero OAuth restriction!).
  4. **Production CORS:** Allow `chrome-extension://<PUBLISHED_EXTENSION_ID>` + local unpacked dev origins cleanly in `server.ts`.

### Channel B — Official Chrome Web Store Publishing (`vagapilot-extension` MV3)
Required items to pass Google Chrome Web Store review smoothly:
1. **Real PNG Icons in `manifest.json`:** Add `16×16`, `48×48`, and `128×128` PNG icons (`icons/icon16.png`, `icon48.png`, `icon128.png`) — Chrome Web Store rejects manifests without a `128×128` icon.
2. **Production Default Origin + Local Override:** Ship Chrome Web Store build with `DEFAULT_API_ORIGIN = 'https://app.vagapilot.com'` while keeping the Config drawer override for self-hosted/localhost users.
3. **Minimal Permissions Justification:**
   - Document *Single Purpose*: *"AI career copilot Side Panel that scores job fit and assists filling job application forms on recruitment portals."*
   - Provide a public Privacy Policy URL (`/privacy`) stating clearly: zero data resale, LGPD CPF/RG redaction, zero automatic form submission without human review, and `bridge.js` runs strictly on VagaPilot's own web origin.
   - To accelerate review (< 48h vs 5–7 days), consider narrowing `host_permissions` to recognized ATS domains + `activeTab` where feasible, or keep explicit user justification for custom company career portals (`?gh_jid=`).
4. **Store Listing Assets:** 1280×800 screenshots (AssureSoft Match + Autofill + PT-BR UI), 440×280 promo tile, PT-BR + EN store copy.

### Channel C — Open-Source / GitHub Clone-and-Run DX
Ensure any developer can run VagaPilot in under 2 minutes:
```bash
git clone <repo-url> && cd VagaPilot
npm install
cp .env.example .env   # Add GEMINI_API_KEY
npm run build:extension
npm run dev            # Open http://localhost:3000
```
- **Never commit secrets:** Verify `.env`, `vagapilot-extension/` (optional build output), and private credentials stay in `.gitignore`.
- **Clean Repo Hygiene:** Keep `README.md` and `docs/GUIA_PRODUTO_V1.md` crystal clear with screenshots, architecture diagram, and 3-step Chrome Extension install guide.

## 2. Pre-Launch Go / No-Go Checklist
- [ ] `npm run lint` → 0 TypeScript errors
- [ ] `npm test` → 100% unit tests passing (including `firestore.rules.test.ts` and `urlUtils.test.ts` MV3 syntax checks)
- [ ] `npm run build` → clean production + PWA bundle
- [ ] `npm run sim:user` → 7/7 real-user journey passed, 0 console/network errors, AI Vision Critic `overallUserScore >= 88` & `p0Blockers === 0`
- [ ] Rate limiting active on `/api/ai/*` before public SaaS URL goes live
- [ ] `/privacy` & `/terms` accessible for LGPD + Google OAuth + Chrome Web Store compliance
- [ ] Beta Gmail fallback (`Copiar E-mail + Baixar PDF Adaptado`) available for users outside the 100-user OAuth test cap
