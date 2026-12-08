---
name: sdd-living-docs
description: Maintains VagaPilot's living Software Design Document (docs/SDD_VAGAPILOT.md), versioned changelog (docs/HISTORICO_CHAT_VAGAPILOT.md), and README.md incrementally whenever new features, external integrations, API endpoints, database collections, or architectural decisions are introduced.
---

# Living SDD & Incremental Documentation Skill

Trigger this skill whenever a task adds or modifies:
- A new external integration (OAuth provider, API, webhook, cloud service, MCP server).
- A new backend route (`/api/*`), Gemini model/tier routing change, or Firestore collection/rule.
- A new frontend workspace/micro-feature or Chrome Extension architecture change.
- A meaningful engineering trade-off or bug fix driven by real-world constraints.

## Mandatory Update Checklist

1. **Update `docs/SDD_VAGAPILOT.md`:**
   - Update the relevant **Mermaid architecture or sequence diagram** (Client/MFE → BFF → External Service / DB).
   - Add or update the entry in **Section 4 (External Integrations Inventory)** and **Section 5 (Backend BFF API Surface)** or **Section 6 (Firestore Data Model)**.
   - Append a concise **ADR (Architecture Decision Record)** in Section 8 explaining *what* changed and *why* (trade-offs & alternatives rejected).
2. **Update `docs/HISTORICO_CHAT_VAGAPILOT.md`:**
   - Append or update the semantic version entry (`v2.4`, `v2.5`, etc.).
   - When working in a local Git repo (Google Antigravity), include the exact **Git commit SHA** (e.g., `` `a1b2c3d` ``) linked to that version so the full timeline stays traceable.
3. **Update `README.md` & `docs/INIT_LLM_CONTEXT.md`:**
   - Keep the **Version Timeline table**, **Quickstart commands**, and **Architectural Invariants** synchronized so `/init` always loads accurate truth.

## Diagramming Standard
- Always use standard **Mermaid** (`flowchart TB/LR`, `sequenceDiagram`, `erDiagram`) using developer topology vocabulary: `SPA / PWA / MV3 Extension → Express BFF → Cache / External APIs / Firestore`.
- Never document hypothetical or unimplemented integrations as active; mark planned items explicitly as `(Planned)`.
