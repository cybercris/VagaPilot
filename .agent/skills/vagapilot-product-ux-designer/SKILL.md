---
name: vagapilot-product-ux-designer
description: Enforces real-user v1.0 product taste, clean UI/UX hierarchy, PT-BR/EN auto-localization parity, zero-jargon copy, empty-state onboarding, and strict feature-flag gatekeeping across all VagaPilot web and extension surfaces.
---

# VagaPilot Product Design & UI/UX Craft Skill

Use this skill whenever designing, building, or refactoring ANY user-facing component, screen, empty state, modal, or Chrome Side Panel view in VagaPilot.

## 1. Real-User First-Visit Standard (Zero Demo Leaks)
- **Never pre-fill fake personas** (such as *Lucas Ferreira* or starter fake jobs) in default user mode (`!devMode`). Demo fixtures belong strictly behind `?dev=1` (`src/core/featureFlags.ts`).
- **Clear Onboarding Path:** Every first-time user must land on a clean Auth Gate (Google Sign-In with graceful `auth/unauthorized-domain` fallback + Local Mode) followed by a 1-step real PDF upload that extracts skills and embedded hyperlinks automatically.
- **Educational Empty States:** Never show a blank grid or empty Kanban without explaining *how* real data arrives there (e.g., Chrome Extension saves, Email Apply sends, Explore Jobs bookmarks) and offering 1 clear primary CTA.

## 2. Zero-Jargon Copy & PT-BR / EN Parity (`src/core/i18n.ts`)
- **Speak like a sharp human product, not a backend developer:**
  - NEVER display internal terms to end users: avoid *"Non-Destructive Tailor"*, *"Heuristic"*, *"SSRF"*, *"BFF"*, *"JSON Schema"*, *"Raw ATS Parser"*.
  - Use plain, natural PT-BR with accepted tech vocabulary: *"Adaptar cópia para uma vaga"*, *"Preenchimento automático"*, *"Match"*, *"Currículos"*, *"Minhas Candidaturas"*.
- **PT-BR Expansion Guardrail:** Brazilian Portuguese copy is typically 15–25% longer than English. Never use rigid `h-11` fixed-height buttons with side-by-side wrapping text; always use `min-h-* py-*` and verify buttons, pills, and mobile bottom nav at both `1440×900` and `390×844` in **PT-BR**!
- **Auto-Locale Rule:** Always detect PT-BR via both `navigator.languages` AND Brazilian IANA timezones (`America/Recife`, `America/Sao_Paulo`, etc.) so users running English OS/Chrome in Brazil still get native PT-BR automatically.

## 3. Feature-Flag Discipline (Protect v1.0 Focus)
- Keep the top navigation laser-focused on core user value (**4 tabs max** in v1.0: *Explorar Vagas*, *Candidatura por E-mail*, *Meus Currículos*, *Minhas Candidaturas*) + a clean consolidated **Account & Preferences** popover.
- Any experimental, beta, or developer feature (ATS web simulators, Mock Interview beta, QA & Drive debug panel, full Settings) MUST live behind `src/core/featureFlags.ts` (`?dev=1`) until it passes a Real-User Critic audit with `overallUserScore >= 85` and `0` P0 blockers.
- Keep desktop headers clutter-free: hide mobile PWA install banners on desktop headers and place mobile instructions inside the Account popover.

## 4. Visual Craft & Feedback Standards
- **Both Dark & Light Themes:** Maintain high WCAG contrast (`zinc-950`/`zinc-900` dark, `zinc-50`/`white` light, `emerald-500` primary accent, `amber-500` partial/warning, `rose-500` missing/destructive).
- **Destructive Actions:** Always protect irreversible actions (like *Limpar dados locais*, *Enviar Gmail*, *Excluir CV*) with explicit confirmation.
- **Transparent AI Decisions:** Whenever AI fills a non-CV field (such as market-calibrated salary or screening answers), display a concise 1-sentence `reasoning` right under the field so the user trusts *why* that value was chosen.
