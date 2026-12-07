# Índice da Documentação — VagaPilot (`docs/`)

Esta pasta está organizada em **duas camadas**: a **Camada Canônica** (modelo *"Do Prompt à Produção"*, leitura obrigatória para qualquer agente de IA ou desenvolvedor antes de mexer no código) e a **Camada de Profundidade** (arquitetura detalhada, ADRs, planos técnicos e histórico).

---

## 1. Camada Canônica (Leia Primeiro — Referenciada em `AGENTS.md`)

| Ordem | Arquivo | Pergunta que responde |
| :---: | --- | --- |
| **01** | [`01-spec-funcional.md`](./01-spec-funcional.md) | O que o sistema precisa fazer? (Funcionalidades, regras `R1–R6`, perfis, fluxos, estados e exceções) |
| **02** | [`02-spec-tecnica.md`](./02-spec-tecnica.md) | Como é construído? (Arquitetura, módulos, persistência, APIs, auth, performance e segurança) |
| **03** | [`03-design-system.md`](./03-design-system.md) | Como o usuário interage? É acessível? (Tokens, componentes, estados, responsividade e WCAG 2.2 AA) |
| **04** | [`04-prd.md`](./04-prd.md) | O que entregar e o que define que está certo? (PRD consolidado referenciando `01–03` e critérios) |
| **05** | [`criterios-aceitacao.md`](./criterios-aceitacao.md) | Como o agente sabe que terminou? (Cenários BDD Dado/Quando/Então verificáveis) |
| **06** | [`../AGENTS.md`](../AGENTS.md) | Como o agente trabalha neste repositório? (Fluxo, gates, limites e proibições) |

---

## 2. Arquitetura Profunda, Estratégia & Operação

| Arquivo | Finalidade |
| --- | --- |
| [`SDD_VAGAPILOT.md`](./SDD_VAGAPILOT.md) | Living Software Design Document completo com diagramas Mermaid e registro de decisões (`ADR-001` a `ADR-020`). |
| [`nosso-kit/README.md`](./nosso-kit/README.md) | **Nosso Kit de Engenharia & Prompts:** post-mortem dos erros reais no VagaPilot (`v1.0` → `v3.9.0`), checklist de Prompt 0/1 (*Live Browser First*) e template pronto para o próximo produto. |
| [`MULTI_AGENT_BLUEPRINT.md`](./MULTI_AGENT_BLUEPRINT.md) | Arquitetura replicável da frota multi-agente paralela (Clean-Room QA, Security Guardian, Dependency Guardian, CI). |
| [`DEEP_AUDIT_LATENCY_PLAN.md`](./DEEP_AUDIT_LATENCY_PLAN.md) | Estudo e fases de otimização de latência do Deep Audit no `gemini-4-hydrogen`. |
| [`VAGAPILOT_OPENSOURCE_STRATEGY.md`](./VAGAPILOT_OPENSOURCE_STRATEGY.md) | Estratégia de produto PO e arquitetura Multi-LLM (Gemini, Claude, OpenAI, Ollama) para uma versão open-source separada. |
| [`GUIA_PRODUTO_V1.md`](./GUIA_PRODUTO_V1.md) | Guia prático de uso do produto v1.0 e da extensão Chrome Side Panel. |
| [`LAUNCH_ROADMAP_7DAYS.md`](./LAUNCH_ROADMAP_7DAYS.md) | Roadmap de lançamento e distribuição (SaaS, Chrome Web Store e self-hosted). |
| [`INIT_LLM_CONTEXT.md`](./INIT_LLM_CONTEXT.md) | Guia rápido de bootstrap de contexto para novas sessões de LLM. |
| [`HISTORICO_CHAT_VAGAPILOT.md`](./HISTORICO_CHAT_VAGAPILOT.md) | Linha do tempo cronológica e changelog versionado (`v1.0` → `v3.7.0`). |
