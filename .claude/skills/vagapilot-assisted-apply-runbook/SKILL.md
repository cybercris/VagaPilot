---
name: vagapilot-assisted-apply-runbook
description: >-
  Runbook for applying to jobs on Cris's behalf with Claude in Chrome ("se candidate", "aplique em vagas",
  "candidaturas", Gupy, Greenhouse, Lever, Workable). Covers job selection, autonomy limits, answering
  screening questions truthfully from the CV + profile, per-job skill highlighting, outcome verification,
  and logging every answer into VagaPilot's application journal for later review.
---

# Assisted Apply Runbook (Claude in Chrome)

## 0. Sources of truth (read before the first application)
- Private auto-memory: `job-application-profile` (current salary, expected range, motivations, front/back split)
  and `autonomous-job-applications` (autonomy limits). Never copy these personal values into repo files.
- CV: the owner's EN / PT-BR PDFs (paths in private memory). Never claim anything not in the CV.
- VagaPilot Settings → "Perfil de candidatura" (v4.5.3+) holds the same profile fields.

## 1. Selection rules
- Recent (≤ 14 days), **remote (Brazil-eligible)** or **hybrid/on-site in Recife-PE**.
- Fit: React/TypeScript front-end or full-stack (Node/.NET/Java). Senior/Pleno III/Especialista level.
- Skip and log the reason when: hard requirement Cris doesn't meet (years in a stack, mandatory language,
  clearance), PwD-only (PcD exclusiva) roles, US/EU-only, internship/junior, take-home required before
  submission, on-site outside Recife, or anything on linkedin.com.
- Check the Gupy "Minhas candidaturas" / ATS history first — never apply twice.

## 2. Autonomy limits (stop only for these)
CAPTCHA/anti-bot, typing a password, creating a new account on a third-party site (ask), LinkedIn,
paid tests, or a question whose truthful answer is unknown and not inferable from CV/profile.
Use signed-in Google SSO buttons freely.

## 3. Answering
- Salary questions: use the profile values (Settings → Perfil de candidatura / private memory), formatted
  as "R$ X,00 por mês" and "Entre R$ A,00 e R$ B,00 por mês (CLT)"; PJ → scale ~1.4x and say "PJ".
  Single-number fields → midpoint of the range.
- Motivation multiple-choice → "Crescimento profissional" (else culture/innovation option).
- Experience questions: cite concrete employers, years and stacks exactly as written in the CV.
- Years-of-experience questions: compute from the CV dates per stack; never round up past the CV.
- Intro ("Apresente-se", cover letter): ≤ 1500 chars, PT-BR for PT jobs, tailored to the job's domain,
  ending with growth/culture/innovation.
- **Highlighted skills (max 3 on Gupy): pick per job** — the 3 strongest overlaps between the job's
  must-haves and the CV (e.g., AWS / CI/CD / React for cloud-heavy roles). Never reuse a fixed trio.

## 4. Verify the outcome (anti-theater)
Only count an application when the ATS shows its confirmation ("Candidatura finalizada!", "Application
submitted", confirmation email). Record the application id/URL.

## 5. Log into VagaPilot (mandatory, same session)
Minhas Candidaturas → Adicionar Vaga → fill title, company, location, ATS, stage **Applied**, job URL,
application URL/id, and the **Diário da candidatura** (every question + answer, intro text, highlighted
skills). Cris reviews these later — missing entries are a failure.

## 6. Batch report
At the end, a PT-BR table: vaga · empresa · modalidade · status (enviada/pulada + motivo) · id. Then run
`/learn` with any errors found.
