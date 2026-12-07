# 02 — Checklist do Prompt Inicial (Para o Próximo Produto)

Use este checklist ao escrever o **Prompt 0 / Prompt 1** de qualquer nova aplicação. Se algum item não estiver explícito no início, a IA tende a improvisar atalhos que cobram juros altos depois.

---

## A. Objetivo, Escopo & Experiência Real (UX)
- [ ] Definir **quais são as 3–4 telas principais** do usuário final (tudo que for ferramenta interna/debug vai atrás de `?dev=1`).
- [ ] Exigir **zero dados fake/demo** pré-carregados e onboarding limpo em 1 passo.
- [ ] Definir idioma padrão e auto-detecção (`PT-BR` / `EN`) desde o primeiro layout.
- [ ] Deixar claro o que precisa ser **execução real** vs. o que pode ser mock (por padrão: **zero simulação** em fluxos principais).

## B. Estratégia de Testes com Live Browser (Antigravity / Playwright MCP)
- [ ] Instruir explicitamente no início: **"Teste a aplicação diretamente no Live Browser (navegador ao vivo da IA), como usuário real, antes de dar qualquer entrega como concluída."**
- [ ] Exigir que cada teste ao vivo inclua visão de **QA** (erros de console/rede, validação, race condition, double-click) **e de UX** (clareza, layout em `1280px` e mobile, tempo percebido).
- [ ] Exigir **verificação honesta pós-ação**: se envolver portais externos/extensão, validar iframes, CSP, redirecionamentos, popups e confirmação real — e **nunca** mascarar CAPTCHA ou falha de validação.
- [ ] Regra de economia de tokens: pular suítes pesadas em mudanças somente de documentação/YAML/skills.

## C. IA / LLMs (Velocidade, Custo & Guardrails)
- [ ] Definir timeout explícito (`AbortSignal.timeout`) e failover automático (`429`/`503`/`quota`) para modelo leve.
- [ ] Exigir lock de idempotência contra duplo clique (UI `disabled` + deduplicação em backend).
- [ ] Isolar texto externo não confiável em `<UNTRUSTED_...>` (OWASP LLM01) e proibir fabricação/vazamento de dados entre origem e alvo.
- [ ] Separar claramente cache persistente, telemetria de tokens e configuração de API Key / Billing.

## D. Segurança, Infra & Automação desde o Dia 1
- [ ] Autenticação fail-closed em rotas mutáveis/privadas quando `NODE_ENV=production` ou bind não-loopback.
- [ ] Proteção SSRF léxica + DNS (`dns.lookup(..., { all: true })`) para qualquer fetch de URL informada pelo usuário ou redirecionada.
- [ ] Build de servidor pré-empacotado (`esbuild`/`tsc`) + `Dockerfile` non-root (`USER node`).
- [ ] Git hygiene (`.gitignore` cobrindo `.env*`, `dist/`, `coverage/`, `data/`, artefatos locais) + CI (`typecheck`, testes unitários com LCOV `>= 75%`, `CodeQL`).
- [ ] Compatibilidade com o SO local (ex.: Windows PowerShell 5.1 com `npm.cmd`, sem `&&`, e `spawnSync(..., { shell: false })`).
