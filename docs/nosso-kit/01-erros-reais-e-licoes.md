# 01 — Erros Reais & Lições Aprendidas (`v1.0` → `v3.9.0`)

Este documento registra os **erros concretos** que ocorreram durante o desenvolvimento do VagaPilot e a **regra preventiva** que passa a valer para todo novo produto.

---

## 1. QA, Testes & Browser Real (O Maior Gargalo do Projeto)

### O que erramos
- **Construímos uma suíte QA headless própria antes de usar o Live Browser da IA:** Criamos scripts sintéticos (`qa-agent.mjs`) que validavam seletores e simuladores internos, enquanto **o objetivo real** era a própria IA abrir o **navegador ao vivo (Antigravity Browser / Playwright MCP)**, enxergar a tela com o usuário e testar fluxos reais ponta a ponta.
- **Testamos tarde demais com dados e portais reais:** Bugs graves só apareceram quando rodamos no navegador ao vivo com o PDF real do usuário (`Cristiano_Soares_ENG.pdf`) e vagas reais (VTEX, Brex, QuintoAndar, ElevenLabs, Hiring.cafe → NetBox Labs):
  - Barra superior (`TopNav`) sobrepondo o `<select>` de currículo em `1280px` e cortando à esquerda em split-pane.
  - Botão de envio clicado sem verificar confirmação real no portal (falso positivo de `submitted`).
  - Iframes cross-origin (`brex.com` → `job-boards.greenhouse.io/embed`) ignorados porque a automação olhava só o frame principal.
  - CSP `script-src 'nonce-...'` no Ashby bloqueando `frame.addScriptTag()`.
  - Comboboxes assíncronos (`Location (City)*`, `School*`) falhando validação silenciosamente.
- **Extensão Chrome testada em `channel: 'chrome'` moderno:** Chrome 137+ removeu `--load-extension` no canal estável; o script `qa:ext` travou esperando o *service worker*, atrasando a validação do Side Panel em sites como `hiring.cafe` (que inclusive ficou de fora porque a lista tinha só `hiringcafe.com`).

### Regra para o próximo produto
- **Live Browser Gate obrigatório por entrega de UI/fluxo:** Toda feature com interface ou automação web só é considerada pronta após a IA abrir a aplicação no **Live Browser**, executar o fluxo completo como usuário real (sem mocks no caminho feliz) e inspecionar os prints.
- **Unir UX Critic + QA na mesma rodada ao vivo:** Ao testar no browser, avaliar simultaneamente **bugs funcionais** (console, rede, validação, estado) e **fricção de UX** (cliques extras, texto técnico, layout apertado, demora perceptível).
- **Verificação honesta de pós-ação:** Nunca inferir sucesso apenas por "cliquei no botão". Exigir evidência explícita (mensagem/URL de confirmação, status HTTP ou print validado) e reportar falhas/CAPTCHAs sem mascarar.

---

## 2. Produto, UX & Escopo Inicial (Feature Bloat na v1.0)

### O que erramos
- **Excesso de abas técnicas na tela principal:** No começo, simuladores de desenvolvimento, painéis de QA/Drive, Mock Interview e Settings separados disputavam atenção com o fluxo principal do usuário.
- **Dados fictícios pré-populados:** O app iniciava com perfil fictício ("Lucas Ferreira") e textos em inglês mesmo para navegador em PT-BR, obrigando o usuário real a limpar lixo antes de usar.
- **Busca retornando vagas já aplicadas ou inelegíveis:** Faltou dedup desde o início entre "Vagas Exploradas", "Candidaturas Enviadas" e filtro geográfico rigoroso (localidades multi-país como `UK, USA`, `North America`, `Costa Rica`, `Remote, San Francisco, CA, US` vazavam no filtro Brasil/LATAM).

### Regra para o próximo produto
- **Prompt 1 define as 3–4 telas principais do usuário final:** Tudo que for ferramenta interna (simuladores, QA, métricas de debug) nasce atrás de feature flag (`?dev=1`).
- **Zero dados fake no boot:** Se não houver perfil do usuário, exibir onboarding limpo em 1 passo (upload/importação real) com detecção automática de idioma (`PT-BR` / `EN`).
- **Estados conectados desde a arquitetura inicial:** Se o usuário aplicou/concluiu um item, ele sai automaticamente da fila de descoberta e entra no tracker com link direto e histórico.

---

## 3. LLMs, Latência, Quotas & Confiabilidade

### O que erramos
- **Chamadas síncronas lentas e sem timeout:** O parse de PDF levava ~`60s` (reduzido depois para `12.8s` com `ThinkingLevel.MINIMAL`) e chamadas sem `AbortSignal.timeout` podiam travar indefinidamente.
- **Falta de failover em `503` / `Quota exceeded`:** Quando o modelo principal (`gemini-4-hydrogen`) atingia o limite de `5 RPM` do Free Tier ou picos de demanda, a rota retornava `500/503` direto para a tela.
- **Confusão entre plano de consumo e API de desenvolvedor:** O usuário assinava **Google AI Pro** (que aumenta cota em apps de consumo como `gemini.google.com` e Antigravity IDE), mas a chave do AI Studio sem *Cloud Billing* continuava presa no **Gemini API Free Tier**.
- **Concorrência de duplo clique & vazamento de contexto:** Cliques rápidos disparavam múltiplas chamadas paralelas idênticas; prompts de extração sem fronteira podiam vazar skills do CV para requisitos da vaga; e faltavam tags `<UNTRUSTED_...>` ao redor de HTML/texto externo.

### Regra para o próximo produto
- **Camada única de Resilience para LLM:** Todo endpoint de IA deve nascer com `AbortSignal.timeout(...)`, lock de idempotência/coalescing para requisições idênticas, fallback automático para modelo rápido (`flash-lite`) em `429`/`503`/`quota` e cache em disco para análises idempotentes.
- **Segurança OWASP LLM01 desde o Prompt 1:** Isolar qualquer texto raspado/externo em tags `<UNTRUSTED_INPUT>...</UNTRUSTED_INPUT>` e proibir cópia de dados de referência no schema extraído.
- **Transparência de custo e cota:** Incluir widget de consumo por ação e deixar explícito na documentação de setup a diferença entre assinatura de consumo e chave API com billing/alerta de orçamento.

---

## 4. Segurança, Infra & Ambiente Windows

### O que erramos (descobertos só na auditoria externa `v3.7.0`)
- **Backend aberto sem guarda de produção:** Rotas `/api/*` e `/api/qa/*` não exigiam token em `NODE_ENV=production` nem retornavam `404` JSON para rotas desconhecidas.
- **SSRF apenas léxico:** Validar só a string da URL deixava passar aliases DNS como `localtest.me -> 127.0.0.1` e redirects para IPs privados/metadata (`169.254.169.254`).
- **Container e dependências:** `Dockerfile` rodava `npx tsx` em runtime após `npm ci --omit=dev`, faltava `USER node`, ferramentas de build estavam em `dependencies` e o bundle SPA passava de `1.79 MB`.
- **Particularidades do Windows PowerShell 5.1:** Comandos com `&&` falhavam, `npm` sem `.cmd` dava erro de execution policy, e `shell: true` em `spawnSync` gerava `DEP0190` e alerta do CodeQL.

### Regra para o próximo produto
- **Baseline DevSecOps no bootstrap:** Middleware `APP_ACCESS_TOKEN` fail-closed em produção, validação SSRF com `dns.lookup(..., { all: true })` em URL + redirects, `dist/server.mjs` pré-empacotado + Docker non-root (`USER node`), `spawnSync(..., { shell: false })` e PowerShell com `; if ($LASTEXITCODE -ne 0)`.
- **Ruleset solo-dev + CI honesto:** Branch ruleset com `Repository admin` bypass + `0` aprovações (evita deadlock em push solo e Dependabot), `CodeQL` + gate de cobertura LCOV (`>= 75%`).
- **Economia de tokens em QA:** Rodar suíte pesada (E2E/multi-agente) **apenas** quando houver mudança de código executável; pular em edições exclusivas de docs/YAML/skills.
