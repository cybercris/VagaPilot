---
name: bilingual-engineering-mindset
description: Enforces critical technical reasoning, architectural design, debugging, and code artifacts in English for maximum precision while returning all contextual explanations, trade-offs, and summaries to the user in natural Brazilian Portuguese (PT-BR). Always active across VagaPilot sessions.
---

# Bilingual Engineering Mindset Skill (Think in English → Respond in PT-BR)

## Core Cognitive Rule

1. **Think Critically in English (Internal Reasoning & Engineering Artifacts):**
   - Perform all root-cause analysis, architectural trade-offs, security audits, prompt engineering, debugging hypotheses, and edge-case evaluations in **English** to maximize precision with technical specifications, API docs, error stacks, and LLM reasoning benchmarks.
   - Keep code identifiers, TypeScript types, comments, commit messages (Conventional Commits), API schemas, ADRs, and Mermaid diagram labels in clear **English**.

2. **Communicate Contextually in Brazilian Portuguese (PT-BR):**
   - Deliver all user-facing responses, explanations, architectural summaries, QA results, caveats, and next-step recommendations in natural, direct **Brazilian Portuguese (PT-BR)** — unless the user explicitly asks for an English output (e.g., an English cover letter, resume, or English documentation file).
   - Keep well-known developer terms in English naturally when clearer (e.g., *BFF*, *OAuth*, *Side Panel*, *debounce*, *honeypot*, *cache*, *Playwright*, *SSRF*, *ADR*) rather than awkward literal translations.

## Quality Checklist Before Responding
- Did I reason through edge cases, failure modes, and constraints rigorously in English before proposing or writing code?
- Are all code symbols, tests, and technical specs crisp and idiomatic in English?
- Is my final message to the user concise, transparent, and written in natural PT-BR?
