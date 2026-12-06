# Multi-Agent Engineering Blueprint — Padrão Replicável para VagaPilot e Projetos Futuros

Este documento consolida a arquitetura multi-agente adotada no **VagaPilot (`v3.4.0+`)**, alinhada às melhores práticas de engenharia de agentes de IA de 2025/2026 (**Orchestrator-Worker Paralelo**, **Clean-Room Black-Box QA**, **Continuous Security & Dependency Guardians** e **Evaluator-Optimizer**), pronta para ser replicada como template em qualquer projeto futuro.

---

## 1. Arquitetura da Frota de Agentes (Paralela + Contínua)

```mermaid
flowchart TD
  Trigger["Evento: Antes do Commit (Local) | Push / PR (CI) | Cron Semanal (Segunda 09h)"]
  Orch["Orquestrador Paralelo\nscripts/agents-orchestrator.mjs\n(npm run agents:all)"]

  subgraph ParallelFleet["Execução Paralela com Contexto Isolado (0 acoplamento entre workers)"]
    A1["1. Security Guardian Agent\nscripts/security-agent.mjs\n(Secrets, SAST, OWASP Web+LLM,\nCSRF/SSRF, MV3, npm audit)"]
    A2["2. Dependency Guardian\nscripts/dep-guardian-agent.mjs\n+ .github/dependabot.yml\n(Outdated, CVEs, Lockfile)"]
    A3["3. Clean-Room Black-Box QA\nscripts/qa-cleanroom-agent.mjs\n(Zero chat context: 5x double-click,\ninputs adversariais, overflow, 5xx)"]
    A4["4. TypeScript + Unit Gate\ntsc --noEmit + node:test\n(36+ invariantes determinísticos)"]
  end

  subgraph EvaluatorLoop["Evaluator-Optimizer (Utilidade & UX de Usuário Real)"]
    A5["5. Real-User Product Critic\nscripts/sim-user-critic.mjs\n(Persona real + Gemini Vision\nP0/P1/P2 sem viés do dev)"]
  end

  Score["Scorecard Unificado\npublic/qa-reports/fleet/fleet-report.md\nPASS -> Commit & Push | FAIL -> Corrige & Re-executa"]

  Trigger --> Orch
  Orch --> A1
  Orch --> A2
  Orch --> A3
  Orch --> A4
  A1 --> Score
  A2 --> Score
  A3 --> Score
  A4 --> Score
  Score --> A5
```

---

## 2. Por Que Esta Arquitetura Evita Bugs Reais (Caso Real: Double-Click no Deep Audit)

- **O erro clássico:** quando o mesmo agente que escreveu o código testa o próprio código, ele clica **uma vez**, espera terminar, vê verde e declara sucesso (*confirmation bias*).
- **A correção Clean-Room:** o **Clean-Room Black-Box QA Agent** (`scripts/qa-cleanroom-agent.mjs`) não lê o histórico do chat nem confia no código — ele abre o app e a extensão construída em Playwright e **ataca como um tester impaciente**:
  1. **Teste de Idempotência / Spam de Cliques (5x em <200ms):** clica 5 vezes seguidas no botão *Auditoria Profunda* tanto na extensão (`#deep-audit-btn`) quanto no Web App (`[data-testid="deep-audit-btn"]`), falhando imediatamente se o botão não ficar `disabled` ou se mais de **1** chamada de rede sair!
  2. **Teste Adversarial de Inputs:** cola URLs perigosas (`http://127.0.0.1:9999/secret`), testa envio vazio e verifica tratamento limpo sem erro `500`.
  3. **Teste de Estresse de Navegação & Layout:** troca rapidamente por todas as abas e valida Desktop (`1366×900`) e Mobile (`390×844`) sem overflow horizontal.
  4. **Avaliação de Utilidade Real (`sim:user`):** um segundo modelo (Gemini Vision) avalia os prints como usuário real cético, apontando o que é útil, o que é confuso e o que sobra.

---

## 3. Catálogo de Comandos & Execução Contínua

| Comando / Automação | O que faz | Quando roda |
| --- | --- | --- |
| `npm.cmd run agents:all` | Executa **toda a frota em paralelo** (Security + Deps + Types + Unit + Clean-Room QA) e gera `public/qa-reports/fleet/fleet-report.md` | Antes de cada commit/push (local) |
| `npm.cmd run qa:cleanroom` | Roda apenas o **Clean-Room Black-Box QA Agent** (Web + Extensão Chrome) | Ao alterar UI, botões async ou extensão |
| `npm.cmd run security:strict` | Roda o **Security Guardian Agent** (falha se houver `CRITICAL`/`HIGH`) | Antes de releases / novas rotas API |
| `npm.cmd run agents:deps` | Roda o **Dependency & Supply-Chain Guardian** (relatório de outdated + CVEs + Dependabot) | Semanalmente / antes de atualizar pacotes |
| `npm.cmd run sim:user` | Roda o **Real-User Product & UX Critic** (Playwright + Gemini Vision) | Ao mudar fluxos de produto/onboarding/UI |
| `.github/workflows/multi-agent-ci.yml` | Roda automaticamente a frota no GitHub Actions em todo `push`/`PR` e toda segunda-feira | Contínuo (CI/CD + Cron semanal) |
| `.github/dependabot.yml` | Abre PRs automáticos semanais para `npm`, `github-actions` e `docker` | Contínuo no GitHub |

---

## 4. Como Replicar Este Padrão em Qualquer Projeto Futuro (Template 3 Passos)

1. **Copie a camada de governança e automação:**
   - `.agent/skills/multi-agent-engineering-standard/SKILL.md`
   - `.agent/skills/clean-room-blackbox-qa/SKILL.md`
   - `.agent/skills/vagapilot-security-guardian/SKILL.md`
   - `.agent/skills/vagapilot-clean-code-refactor/SKILL.md`
   - `.agent/skills/bilingual-engineering-mindset/SKILL.md`
   - `.github/dependabot.yml` + `.github/workflows/multi-agent-ci.yml`
2. **Copie os 4 scripts executáveis:**
   - `scripts/agents-orchestrator.mjs`
   - `scripts/security-agent.mjs`
   - `scripts/dep-guardian-agent.mjs`
   - `scripts/qa-cleanroom-agent.mjs`
3. **Adicione os scripts no `package.json` do novo projeto:**
   ```json
   "security": "node scripts/security-agent.mjs",
   "security:strict": "node scripts/security-agent.mjs --strict",
   "qa:cleanroom": "node scripts/qa-cleanroom-agent.mjs --strict",
   "agents:deps": "node scripts/dep-guardian-agent.mjs",
   "agents:all": "node scripts/agents-orchestrator.mjs"
   ```
   Em menos de 5 minutos, qualquer novo projeto nasce com **QA Black-Box isolado, Blindagem AppSec/OWASP, Dependabot contínuo, CI paralelo e Scorecard unificado**.
