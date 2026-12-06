---
name: multi-agent-engineering-standard
description: Portable 2025/2026 Industry-Standard Multi-Agent Software Engineering Architecture (Parallel Orchestrator-Worker, Clean-Room Context-Isolated Black-Box QA, Continuous Security & Dependency Guardians, and Evaluator-Optimizer UX Critic). Designed to be replicated across VagaPilot and any future software project.
---

# Multi-Agent Engineering Standard (Portable Blueprint)

This skill defines the cohesive multi-agent architecture used in VagaPilot and structured for direct reuse across any future web, SaaS, CLI, or Chrome Extension project.

## 1. Core Architectural Laws (Industry Best Practices)
1. **No Self-QA Confirmation Bias (Clean-Room Isolation):** The agent that writes code MUST NOT be the only agent validating it. Black-box QA agents run in a clean context with ZERO builder chat history, testing real UX behavior from the outside (double-click spam, invalid inputs, refresh resilience, network failures, layout breaks).
2. **Parallel Orchestrator-Worker, NOT Chatty Swarms:** Never let 5 agents chat back-and-forth in free-form loops (which burns 10–15x tokens). Use a deterministic **Orchestrator** (`scripts/agents-orchestrator.mjs`) that fans out specialized workers in parallel with strict JSON output contracts and timeout ceilings.
3. **Deterministic Checks First, Frontier LLMs Second:** Run fast, 0-token deterministic guards (TypeScript, unit tests, SAST, secret scan, `npm audit`, Playwright DOM/network assertions) BEFORE spending LLM tokens on blind Vision UX evaluation.
4. **Evaluator-Optimizer Cap (Max 3 Loops):** When an Evaluator agent flags a P0/P1 defect, feed structured JSON findings (file, line, exact reproduction) back to the Builder agent with a hard cap of 3 refinement cycles before escalating to the human.
5. **Continuous Shift-Left Automation:** Pair local on-demand parallel execution (`npm run agents:all`) with continuous GitHub CI/CD (`.github/workflows/multi-agent-ci.yml`) and weekly `.github/dependabot.yml` PRs.

---

## 2. The 5-Agent Cohesive Fleet

| Agent | Role & Scope | Execution Mode | Primary Artifact / Command |
| --- | --- | --- | --- |
| **1. Clean-Room Black-Box QA Agent** | Adversarial outside-in tester (zero chat context): double-click idempotency spam, invalid/SSRF inputs, rapid tab switching, mobile/desktop overflow, zero 5xx/console errors. | Parallel / On-demand | `npm run qa:cleanroom` (`scripts/qa-cleanroom-agent.mjs`) |
| **2. Security Guardian Agent** | OWASP Top 10, OWASP LLM01 (Prompt Injection), secret leaks, SAST, CSRF/DNS-rebinding, SSRF, MV3 extension checks, Firestore rules, `npm audit`. | Parallel / CI / Weekly | `npm run security:strict` (`scripts/security-agent.mjs`) |
| **3. Dependency & Supply-Chain Guardian** | Outdated package triage (safe patch/minor vs. breaking major), lockfile integrity, CVE monitoring + GitHub Dependabot coverage. | Parallel / CI / Weekly | `npm run agents:deps` (`scripts/dep-guardian-agent.mjs` + `.github/dependabot.yml`) |
| **4. Real-User Product & UX Critic** | Independent skeptical user persona + Gemini Vision evaluator scoring real-world usefulness, clarity, i18n, and friction (P0/P1/P2). | Evaluator-Optimizer | `npm run sim:user` (`scripts/sim-user-critic.mjs`) |
| **5. Fleet Orchestrator** | Runs Agents 1, 2, 3 + TypeScript + Unit Tests **in parallel**, aggregates scores & blocks merges on any failure. | Local Gate + GitHub CI | `npm run agents:all` (`scripts/agents-orchestrator.mjs`) / MCP `vagapilot_run_agent_fleet` |

---

## 3. When to Invoke Which Agent (Strict Token-Conservation Policy)
- **ONLY run Multi-Agent QA when implementing real code, building features, fixing runtime bugs, or refactoring** (`src/`, `server.ts`, Chrome Extension runtime, or executable `scripts/`).
- **SKIP Multi-Agent QA on non-code tasks** (documentation/Markdown updates, skill/rule edits, GitHub settings/rulesets, pure Q&A, architecture planning, or minor config/YAML tweaks) to avoid wasting session and LLM tokens.
- **After real code / feature / refactor changes (before commit & push):** Run `npm.cmd run agents:all` (0 Gemini tokens; runs deterministic parallel gates in ~10–14s).
- **After major UI/UX or onboarding overhauls ONLY (explicitly budget-aware):** Run `npm.cmd run sim:user` (uses Gemini Vision tokens — do not run routinely on small backend or refactor tasks).
- **When starting a new future project:** Copy `.agent/skills/`, `.github/dependabot.yml`, `.github/workflows/multi-agent-ci.yml`, and `scripts/*-agent.mjs` into the new repository, adjust `BASE_URL` and domain-specific probes, and you immediately inherit the full multi-agent quality, security, and dependency harness on Day 1.
