# VagaPilot — Roadmap de Lançamento da Startup em 7 Dias (Real Users v1.0)

> **Meta:** Colocar o VagaPilot v1.0 nas mãos de usuários reais em **7 dias**, funcionando tanto **hospedado na nuvem (SaaS + Chrome Web Store)** quanto **open-source / local (`git clone` + extensão unpacked)**.

---

## Arquitetura de Lançamento (3 Canais Simultâneos)

```mermaid
flowchart TB
  User["Usuário Real (Dev Brasil / LATAM)"]

  subgraph SaaS["Canal 1: Web App SaaS (Zero Setup)"]
    Cloud["Cloud Run / Railway / Render\nExpress BFF + Vite dist/ + Rate Limit"]
    Auth["Firebase Auth (Google Sign-In)\n+ Firestore (ownerUid isolado)"]
  end

  subgraph CWS["Canal 2: Chrome Web Store Oficial"]
    Ext["VagaPilot Side Panel v2.5\n(Ícones PNG 16/48/128 + bridge.js\n+ isolamento estrito por tabId)"]
  end

  subgraph OSS["Canal 3: GitHub Self-Hosted (BYOK)"]
    Repo["git clone → npm install → .env\n→ npm run build:extension → npm run dev"]
  end

  User --> Cloud
  User --> Ext
  User --> Repo
  Cloud <--> Auth
  Ext <-->|HTTPS CORS + bridge.js auto-sync| Cloud
```

---

## Plano Dia a Dia (Escopo Pessoal Concluído — Lojas Oficiais Excluídas)

> **Pivot de Escopo (`v3.0.0`):** Foco 100% em **uso pessoal para conseguir um emprego dev melhor no Brasil ou na gringa**, com **Caçador Multi-ATS Real + Escudo Anti-Scam + Piloto Automático (Formulários & E-mails em Lote)**. Submissão na Chrome Web Store e deploy SaaS multi-tenant público foram mantidos fora do escopo pessoal conforme solicitado.

### Dia 1 — Segurança, Cota, BYOK & LGPD
- [x] **Rate Limiting + Proteção de Cota em `/api/ai/*` (`server.ts`):** token bucket deslizante por IP (padrão `60 req/min`, configurável via `AI_RATE_LIMIT_PER_MIN`).
- [x] **Opção BYOK (*Bring Your Own Key*):** suporte ao header `X-Gemini-Api-Key` nos 16 endpoints `/api/ai/*` + campo opcional no menu **Conta & Preferências** (`TopNav.tsx`).
- [x] **Páginas `/privacy` e `/terms` (PT-BR):** servidas diretamente em `server.ts` com links no menu de conta.

### Dia 2 — Polimento UX v1.0 (P1s da IA Crítica Zerados)
- [x] Legenda/tooltip explícita diferenciando **Modo Local** (*"Salvo apenas neste navegador"*) vs **Google Cloud**.
- [x] Micro-copy clara separando **Explorar Vagas** (portais ATS + Piloto Automático) vs **Candidatura por E-mail** (posts com e-mail de recrutador + lote).
- [x] Zona de perigo visualmente isolada (**Limpar dados locais**) com confirmação explícita em `TopNav.tsx`.
- [x] Botão **1-clique "Copiar E-mail + Baixar PDF"** + **Escudo Anti-Scam** + **Fila Automática em Lote** em `LinkedInEmailApply.tsx`.

### Dia 3 — Extensão Chrome `v2.5.0` (Uso Pessoal Unpacked — sem Chrome Web Store)
- [x] Ícones PNG reais da marca VagaPilot (`16×16`, `48×48`, `128×128`) gerados automaticamente em `vagapilot-extension/icons/` e declarados no `manifest.json`.
- [x] Layout nível OwlApply em PT-BR + 3 ações rápidas (**Salvar vaga**, **Gerar carta de apresentação**, **Reescrever currículo**) + **Vagas similares**.
- [x] Motor multi-ATS com repeaters `Education (+ Add)` / `Experience (+ Add)` testado em **10+ sites reais ao vivo** (`npm run qa:10sites`).
- [ ] *(Fora do escopo pessoal)* Submissão paga na Chrome Web Store oficial.

### Dia 4 — Portabilidade & Container Local
- [x] `Dockerfile` (Node 22 Alpine com healthcheck `/api/health`) e `.dockerignore` prontos para rodar isolado a qualquer momento.
- [ ] *(Fora do escopo pessoal)* Deploy público SaaS com domínio pago.

### Dia 5 — Caçador Multi-ATS Real, Escudo Anti-Scam & Observabilidade
- [x] **Caçador de Vagas Reais (`src/core/liveJobHarvester.ts` / `POST /api/jobs/harvest`):** varre 7 fontes oficiais ao vivo (Greenhouse, Ashby, Lever, Workable, Gupy Brasil, Remotive, Jobicy) sem links inventados.
- [x] **Escudo Anti-Scam & Elegibilidade Brasil/LATAM (`src/core/scamDetector.ts`):** pontua `0–100`, bloqueia golpes (Telegram, taxas, cripto, `@gmail.com`, `bit.ly`) e filtra automaticamente vagas `US/EU-Only`.
- [x] **Telemetria zero-PII (`GET /api/metrics`):** chamadas por endpoint, latência média, cache SHA-256 e erros 5xx sem nunca logar dados pessoais.

### Dia 6 & 7 — Piloto Automático Pessoal (Formulários + E-mail em Lote) & QA Completo
- [x] **Piloto Automático Playwright (`src/core/autopilotRunner.ts` + `/api/autopilot/*` + `npm run autopilot`):** modo **Simulação (`dry_run`)** e modo **Envio Automático (`auto_submit`)** armado pelo usuário com limite diário, deduplicação (`data/autopilot-history.json`), print de confirmação e **pausa automática em CAPTCHAs humanos** (nunca tenta burlar CAPTCHA).
- [x] **Piloto Automático de E-mails em Lote (`LinkedInEmailApply.tsx`):** cola vários posts separados por `---`, valida Anti-Scam e envia em sequência via Gmail com intervalo seguro e CV em PDF anexado.
- [x] **Verificação End-to-End:** `npm run lint` (0 erros), `npm test` (31/31), `npm run build`, `npm run build:extension`, `npm run qa:10sites`, `npm run autopilot` e `npm run sim:user`.
