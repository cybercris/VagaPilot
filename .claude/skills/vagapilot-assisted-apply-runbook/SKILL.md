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
- **Before uploading, copy the CV PDFs into `data/candidaturas/cv/`**: `file_upload` rejects files under
  `Downloads`. (Failure 2026-12-09: uploads blocked until the CVs were copied.)

## 1. Selection rules
- Recent (≤ 14 days), **remote (Brazil-eligible)** or **hybrid/on-site in Recife-PE**.
- Fit: React/TypeScript front-end or full-stack (Node/.NET/Java). Senior/Pleno III/Especialista level.
- Skip and log the reason when: hard requirement Cris doesn't meet (years in a stack, mandatory language,
  clearance), PwD-only (PcD exclusiva) roles, US/EU-only, internship/junior, take-home required before
  submission, on-site outside Recife, or anything on linkedin.com.
- Check the Gupy "Minhas candidaturas" / ATS history first — never apply twice.
- **Measure supply before accepting a quota.** Count the matching jobs first, then tell Cris the real
  number ("N matches this window"); never pad the batch with weak fits to reach a target. (Failure
  2026-12-09: "20 in 14 days" was asked; real supply was ~15–20 jobs in total.)
- **Discovery sources that worked:** `portal.gupy.io/job-search/term=X&workplaceTypes[]=remote` (read
  `__NEXT_DATA__` → `initialJobList`) and `jobs.workable.com` (location Brazil, remote). VagaPilot's radar
  missed every Gupy job (dead API, frozen product) — do not rely on it for discovery.

## 2. Autonomy limits (stop only for these)
CAPTCHA/anti-bot, typing a password, creating a new account on a third-party site (ask), LinkedIn,
paid tests, a request for **CPF, date of birth, CEP/address or a signature** (incl. Gupy "Candidatura
rápida" without login, which asks for CPF), personal stories/references/video, or a question whose
truthful answer is unknown and not inferable from CV/profile. Log each stop under "Pendentes do Cris"
with exactly what he must provide.
Use signed-in Google SSO buttons freely.

## 3. Answering
- Salary questions: use the profile values (Settings → Perfil de candidatura / private memory), formatted
  as "R$ X,00 por mês" and "Entre R$ A,00 e R$ B,00 por mês (CLT)"; PJ → scale ~1.4x and say "PJ".
  Single-number fields → midpoint of the range.
- Motivation multiple-choice → "Crescimento profissional" (else culture/innovation option).
- Experience questions: cite concrete employers, years and stacks exactly as written in the CV.
- Years-of-experience questions: compute from the CV dates per stack; never round up past the CV.
  If the form's lowest option still exceeds the computed value, **skip the job** (log why) instead of
  picking the inflated option.
- **Inferred answers** (non-compete clauses, "have you used product X?", notice period, availability)
  must be marked `INFERIDO` in the journal and listed in the batch report for Cris to confirm.
- Intro ("Apresente-se", cover letter): ≤ 1500 chars, PT-BR for PT jobs, tailored to the job's domain,
  ending with growth/culture/innovation.
- **Highlighted skills (max 3 on Gupy): pick per job** — the 3 strongest overlaps between the job's
  must-haves and the CV (e.g., AWS / CI/CD / React for cloud-heavy roles). Never reuse a fixed trio.

## 3b. ATS quirks (seen 2026-12-09)
- Gupy: do **not** click "Rejeitar cookies" (javascript href navigates to the company home and drops the
  form) — ignore the banner.
- Gupy: an empty "Perguntas criadas pela empresa" step is normal → "Salvar e continuar".
- Gupy: masked salary fields read digits as reais — type `5000` for R$ 5.000,00 (no cents digits) and re-read the
  rendered value before submitting (extra cents digits inflate it 100x).
- Gupy: JS fill works with the native value setter + `input` event.
- Workable: consent questions may be date fields; some jobs require extra attachments (references) →
  stop if unavailable.
- Cris's Chrome runs the OwlApply extension, which also hooks forms — ignore its overlays.

## 4. Verify the outcome (anti-theater)
Only count an application when the ATS shows its confirmation ("Candidatura finalizada!", "Application
submitted", confirmation email). Record the application id/URL.

## 5. Log into VagaPilot (mandatory, same session)
Preferred: write one JSON record per application and load them via Minhas Candidaturas → "Importar
candidaturas" (merge-import, never wipes existing jobs). Manual fallback: Adicionar Vaga → fill title, company, location, ATS, stage **Applied**, job URL,
application URL/id, and the **Diário da candidatura** (every question + answer, intro text, highlighted
skills). Cris reviews these later — missing entries are a failure.

## 6. Batch report
At the end, a PT-BR table: vaga · empresa · modalidade · status (enviada/pulada + motivo) · id.
**Dedupe the scoreboard against the records file before reporting the count** (failure 2026-12-09: a
duplicate row reported 26 instead of 24). Then run
`/learn` with any errors found.
