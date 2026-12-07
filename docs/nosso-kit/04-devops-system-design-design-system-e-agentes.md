# 04 — DevOps, CI/CD, System Design, Design System & Fine-Tuning de Agentes (`v4.0`)

> **Propósito:** Consolidar os padrões de produção, arquitetura de sistemas resilientes com IA, Design System acessível e **calibração anti-teatro de agentes de QA e UX** validados na evolução do VagaPilot para **`v4.0.0`**.

---

## 1. DevOps & CI/CD (Do Local ao Container Hardened)

| Camada | Padrão Obrigatório no Nosso Kit | Por que evita dor em produção |
| :--- | :--- | :--- |
| **Build de Servidor** | Pré-empacotar TypeScript (`esbuild` → `dist/server.mjs`) no estágio de build; **nunca** rodar `npx tsx` após `npm ci --omit=dev`. | Elimina falhas de boot em container enxuto e reduz cold-start para `<100ms`. |
| **Container Docker** | Base `node:24-alpine` multi-stage, `USER node` (non-root), `ENV NODE_ENV=production`, `CMD ["node", "dist/server.mjs"]`. | Passa em auditorias CIS/CodeQL e impede escalonamento de privilégio. |
| **GitHub Ruleset (Solo-Dev)** | Proteger `main` contra force-push/deleção com `Repository admin` na bypass list (`Always allow`) e `Required approvals = 0` em PRs. | Permite commits ágeis do dev solo sem travar PRs automáticos do Dependabot. |
| **Gates Paralelos no CI** | 1) `TypeScript Typecheck` (`tsc --noEmit`)<br>2) `LCOV Coverage Gate >= 75%` (cobertura nativa V8 do Node, zero deps)<br>3) `CodeQL SARIF` (`security-extended` + `security-and-quality`)<br>4) `Security & Dependency Guardians` (`0 CRITICAL / 0 HIGH`)<br>5) `Clean-Room Black-Box QA`. | Detecta regressões de tipo, queda de cobertura, vulnerabilidades SAST/CVE e quebras de contrato antes do deploy. |
| **Isolamento de Segredos** | Nunca versionar `.env*`, `data/`, `coverage/`, `dist/`. Em subprocessos de QA, remover `GEMINI_API_KEY` e `APP_ACCESS_TOKEN` do `env` filho. | Zero vazamento em logs de CI ou artefatos de relatório. |
| **Economia de Tokens no CI/QA** | Rodar frota E2E/LLM **apenas** quando código executável (`src/`, `server.ts`, `scripts/`, extensão) mudar; pular em commits exclusivos de docs/YAML. | Reduz custo de API e tempo de pipeline em ~80% em PRs documentais. |

---

## 2. System Design para Aplicações Web + IA + Automação

```mermaid
flowchart TD
  User["Usuário Real (Browser / Extensão MV3)"] --> BFF["BFF Express Hardened\n(Fail-Closed Auth + Rate Limit + DNS-SSRF Guard)"]
  BFF --> Router{"Classificador de Canal\n(Smart Route Engine)"}
  Router -->|"Protocolo Aberto (E-mail/API)"| Auto["Canal 100% Automático\n(Gmail API / Public ATS API)"]
  Router -->|"Portal c/ Anti-Bot / Login / PII"| Queue["Fila Expressa Pré-Calculada\n(0s Pre-Compute -> Side Panel ~8s Human Submit)"]
  Router -->|"Form Público Direto"| Headless["Piloto Automático\n(Com promoção automática p/ Fila Expressa em CAPTCHA)"]
  BFF --> LLM["Resilience Layer de IA\n(Cache 7d -> Modelo Principal -> 3 Fallbacks -> Parser Determinístico <15ms)"]
```

### Invariantes Arquiteturais
1. **Roteamento Honesto entre Automação Pura e Human-in-the-Loop (`Express Queue`):**
   - Quando um domínio externo impõe barreiras anti-bot legítimas (reCAPTCHA no Ashby, código humano de 8 dígitos por e-mail no Greenhouse, login na Gupy/Workday ou `CPF` obrigatório), **não tente burlar controles de acesso**.
   - Desloque todo o trabalho cognitivo e computacional para **pré-cálculo em background** (`Fila Expressa`: match + respostas + pitch + PDF prontos em `0ms` via `bridge.js` → `chrome.storage.local`), reduzindo a etapa humana no navegador autenticado do usuário de **15 minutos para ~8 segundos**.
2. **Degradação Graciosa em 4 Níveis para LLMs:**
   - Cache SHA-256 em disco (`0ms`, `0` tokens) → Modelo de alta precisão com `AbortSignal.timeout` → Cadeia de 3 modelos leves de fallback em `429`/`503`/`quota` → **Fallback determinístico local (`<15ms`)** para fluxos críticos como Onboarding e Escudo Anti-Scam (`0ms`).
3. **Defesa em Profundidade no BFF:**
   - Autenticação `APP_ACCESS_TOKEN` (`crypto.timingSafeEqual`) fail-closed (`503`) em produção; endpoints de dev/QA (`/api/qa/*`, `/api/agents/*`) desligados em produção com `404` JSON; validação SSRF léxica + resolução DNS real (`dns.lookup(..., { all: true })`) em cada hop de redirect; e fronteiras `<UNTRUSTED_...>` (OWASP LLM01).
4. **Paridade 1:1 de Versão Multi-Superfície:**
   - Quando o produto possui Web App + Extensão Chrome, manter `manifest.json` e `package.json` sincronizados 1:1 com teste automatizado (`assert.equal(manifest.version, pkg.version)`).

---

## 3. Design System & Craft de Produto (WCAG 2.2 AA + Zero Dead-End UX)

1. **Orçamento de Largura Responsivo (Anti-Clipping):**
   - Testar obrigatoriamente em **`862×698` (split-screen ao lado do agente/IDE)**, **`1280×800` (laptop padrão)** e **`390×844` (mobile)**.
   - Na barra superior (`TopNav`), manter no máximo 4–5 destinos primários; ferramentas secundárias (`Sample CV`, switches de debug, chaves BYOK) vivem dentro do menu `Conta & Preferências` com `max-h-[calc(100vh-4.5rem)] overflow-y-auto`.
2. **Regra "Zero Dead-End UX" (Nenhum Erro sem Saída):**
   - Toda mensagem de erro, bloqueio externo (`503`, cota, CAPTCHA, campo sensível) ou estado vazio **deve** trazer uma ação de recuperação imediata em **1 clique** no próprio card (ex.: *"⚡ Enviar p/ Fila Expressa"*, *"Usar estruturação local"*, *"Tentar novamente"*).
3. **Paridade de Idioma sem Vazamento:**
   - Zero mensagens cruas em inglês da API (`"This model is currently experiencing high demand..."`) em interface PT-BR — interceptar e traduzir na borda do BFF (`extractReadableError`).
4. **Acessibilidade Semântica & Ações Não-Bloqueantes:**
   - `<h1>` único e visível por rota/aba, fechamento por tecla `Escape` em todos os drawers/modais, `aria-label` em botões de ícone, e **proibição de chamadas bloqueantes de renderer** como `window.print()` em botões primários de exportação (preferir geração de Blob PDF em `<500ms`).

---

## 4. Fine-Tuning dos Agentes de QA e UX (Por que Falharam Antes & Como Corrigimos)

### Diagnóstico Post-Mortem: "Teatro de QA" (*Happy-Surface Bias*)
Na `v3.8`, nossos agentes deram **98/100 (QA)** e **92/100 (UX)** enquanto a aplicação automática falhava na vida real por 3 motivos:
1. **Validavam mecânica de UI, não o desfecho real (*Outcome Truthfulness*):** checavam se o clique retornava `HTTP 200` e abria cards, sem verificar se o formulário externo realmente confirmava o envio ou caía em iframe cross-origin, CSP `nonce` ou código de segurança por e-mail.
2. **UX Critic avaliava estética estática em vez de cumprimento da promessa:** tirava prints das abas vazias sem executar a promessa central do produto até o fim e sem penalizar estados sem saída (*Dead-Ends*).
3. **Falta de telemetria dentro da tela:** os agentes rodavam isolados fora da sessão real de uso.

### Novo Padrão Obrigatório dos Agentes (`v4.0+`)
- **Clean-Room QA (`CR-OUTCOME-TRUTH`):** além de duplo-clique, SSRF e overflow, todo projeto deve ter ao menos 1 probe que audita a **verdade do desfecho principal** (zero falso-positivo de sucesso, zero fabricação de dados, roteamento correto diante de barreiras externas e sincronização 1:1 entre superfícies).
- **UX Vision Critic (Rubrica de 4 Eixos orientada a Desfecho):**
  1. **40% Honestidade da Promessa Principal (Anti-Teatro)**
  2. **25% UX de Falha & Recuperação (Zero Dead-End)**
  3. **20% Velocidade Percebida & Pré-Cálculo (`<1s`)**
  4. **15% Hierarquia Visual, A11y & Paridade PT-BR**
- **HUD `QA + UX Live` na Tela (`?qa-live=1` + SSE + MCP):** coletor passivo no browser (`fetch` ms, HTTP `>=400`, `console.error`, clipping, `deadEndAlerts` sem botão de ação) + streaming SSE para auditar qualquer tela real sob demanda.
