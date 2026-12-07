# Nosso Kit — Playbook de Engenharia & Prompts (`docs/nosso-kit/`)

> **Origem:** Lições reais extraídas da construção do **VagaPilot (`v1.0` → `v3.9.0`)**.  
> **Propósito:** Complementar o kit canônico *"Do Prompt à Produção"* (`01-spec-funcional.md` → `04-prd.md`) com os **erros que realmente cometemos**, **o que quebrou em produção/browser real** e um **template de Prompt Inicial** para não repetirmos esses gargalos no próximo produto.

---

## Estrutura do Kit

| Ordem | Arquivo | Para que serve | Quando usar |
| :---: | --- | --- | --- |
| **01** | [`01-erros-reais-e-licoes.md`](./01-erros-reais-e-licoes.md) | Post-mortem honesto dos erros de arquitetura, QA, UX, LLM, extensão e segurança do VagaPilot | Leitura rápida antes de começar qualquer novo projeto |
| **02** | [`02-checklist-prompt-inicial.md`](./02-checklist-prompt-inicial.md) | Checklist objetivo de requisitos que precisam entrar **no Prompt 0 / Prompt 1** | Durante a definição de escopo e arquitetura inicial |
| **03** | [`03-template-prompt-inicial.md`](./03-template-prompt-inicial.md) | Prompt mestre pronto para copiar e colar ao iniciar o próximo produto | No primeiro prompt de um repositório novo |
| **04** | [`04-devops-system-design-design-system-e-agentes.md`](./04-devops-system-design-design-system-e-agentes.md) | Padrões de **DevOps/CI-CD, System Design resiliente, Design System WCAG/Zero-Dead-End e Fine-Tuning Anti-Teatro de Agentes QA/UX** (`v4.0`) | Arquitetura, revisão de qualidade e criação de Skills reutilizáveis |

---

## Regra de Ouro do Nosso Kit

1. **Live Browser First (Nada de QA só no papel):** Testes unitários e scripts headless não substituem abrir a aplicação no **navegador ao vivo do agente** (Antigravity Browser / Playwright MCP) como usuário real, clicando nos fluxos críticos, subindo arquivos reais e inspecionando os prints.
2. **Sem Simulação onde o Usuário Quer Execução Real:** Se a funcionalidade promete agir no mundo real (aplicar em vaga, enviar e-mail, integrar API), valide ponta a ponta com confirmação verificável — nunca dê status de "sucesso" sem checar o retorno real.
3. **Produto Enxuto Antes de Feature Bloat:** Na v1.0, exponha apenas as 3–4 jornadas principais sem jargão técnico nem dados falsos pré-carregados; esconda ferramentas de dev/debug atrás de flag (`?dev=1`).
4. **Segurança & Resiliência de LLM no Dia 1:** Auth fail-closed, guarda SSRF com DNS, timeout + failover de modelo e isolamento de prompt (`<UNTRUSTED_...>`) custam minutos no início e horas no refactoring tardio.
5. **HUD `QA + UX Live` Dentro da Tela (`?qa-live=1`):** Referência implementada no VagaPilot (`src/components/LiveAgentHud.tsx` + `src/core/liveAgentsEngine.ts` + SSE `/api/agents/stream` + MCP `vagapilot_get_live_findings`) para auditar qualquer tela ao vivo com QA `0ms` + UX Vision em tempo real, pronto para replicar no próximo produto.
