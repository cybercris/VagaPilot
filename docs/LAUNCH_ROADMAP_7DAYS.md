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

## Plano Dia a Dia (7 Dias até o Go-Live)

### Dia 1 — Segurança de Produção, Custo & Compliance (Crítico antes de abrir URL pública)
- [ ] **Rate Limiting + Proteção de Cota em `/api/ai/*` (`server.ts`):** limitar chamadas por IP e por usuário autenticado (`express-rate-limit` / token bucket em memória) para evitar que bots ou uso abusivo estourem sua fatura da `GEMINI_API_KEY`.
- [ ] **Opção BYOK (*Bring Your Own Key* — opcional para Self-Hosted / Free Tier):** permitir que usuários open-source/beta insiram sua própria `GEMINI_API_KEY` caso queiram uso ilimitado gratuito.
- [ ] **Páginas `/privacy` e `/terms` (PT-BR + EN):** obrigatórias para LGPD, verificação Google OAuth e aprovação na Chrome Web Store (deixando explícito: zero venda de dados, redação LGPD de CPF/RG, zero envio automático sem confirmação).

### Dia 2 — Polimento UX v1.0 (Zerando os P1s da IA Crítica)
- [ ] Corrigir os 3 pontos P1 levantados pela IA Crítica em `public/qa-reports/user-sim/critic-report.md`:
  1. Tooltip/legenda ainda mais clara explicando **Modo Local** (*"salvo apenas neste navegador"*) vs **Google Cloud**.
  2. Micro-copy deixando evidente a diferença entre **Explorar Vagas** (encontrar/abrir vagas em portais ATS) e **Candidatura por E-mail** (posts do LinkedIn com e-mail de recrutador).
  3. Separar visualmente a zona de perigo (**Limpar dados locais**) no popover da conta com modal de confirmação claro.
- [ ] Adicionar botão **1-clique "Copiar E-mail + Baixar PDF Adaptado"** no **Candidatura por E-mail** (permite uso imediato para usuários ilimitados enquanto o escopo restrito `gmail.send` passa pela verificação oficial do Google!).

### Dia 3 — Extensão Chrome Pronta para Chrome Web Store (`v2.5.0`)
- [ ] Gerar ícones PNG reais da marca VagaPilot (`16×16`, `48×48`, `128×128`) e declarar `icons` + `action.default_icon` no `manifest.json`.
- [ ] Testar a extensão em **Chrome *headed* real** (Playwright `--load-extension=./vagapilot-extension`) validando:
  - `localhost:3000` e `web.whatsapp.com` → Side Panel **bloqueado / nunca abre**;
  - AssureSoft `?gh_jid=4730866006` + Ashby + Gupy → abre só na aba de vaga, auto-sync de CV via `bridge.js` em `0ms` e autofill com salário calibrado + LinkedIn real;
  - Troca rápida entre múltiplas abas sem piscar nem misturar sessões.
- [ ] Preparar o pacote ZIP oficial da Chrome Web Store apontando `DEFAULT_API_ORIGIN` para a URL de produção (mantendo override de `localhost:3000` na Config).

### Dia 4 — Deploy em Produção (Cloud Run / Railway / Render) + Domínio
- [ ] Subir o backend Express + `dist/` com `Dockerfile` limpo (Node 22 Alpine, healthcheck `/api/health`).
- [ ] Configurar domínio próprio (`app.vagapilot.com` ou subdomínio inicial) com HTTPS.
- [ ] Adicionar o domínio de produção no **Firebase Console → Authorized domains** e no **Google Cloud OAuth Console**.
- [ ] Validar login Google + Firestore Sync + Gmail OAuth + Extensão apontando para produção.

### Dia 5 — Submissão na Chrome Web Store + Telemetria Básica
- [ ] Criar conta de desenvolvedor na Chrome Web Store (taxa única US\$ 5) e submeter o ZIP `v2.5.0` com 4 screenshots `1280×800`, tile `440×280`, Single Purpose claro e link da `/privacy`. *(Revisão costuma levar 1–4 dias — submeter no Dia 5 garante aprovação até o Dia 7!)*
- [ ] Adicionar logging estruturado mínimo no BFF (latência por endpoint, taxa de cache hit SHA-256, erros 5xx — **sem nunca logar PII nem texto de currículo**).

### Dia 6 — Experiência GitHub Open-Source / Beta Fechado (10–20 Devs Reais)
- [ ] Revisar `README.md` com GIF/prints reais da v1.0 em PT-BR, passo-a-passo de 2 minutos (`git clone` → `npm install` → `.env` → `npm run build:extension` → `npm run dev`) e link do [GUIA_PRODUTO_V1.md](GUIA_PRODUTO_V1.md).
- [ ] Convidar 10–20 devs (amigos / comunidade de Recife & Brasil) para testar o beta real (adicionando os e-mails como *Test Users* no Google Cloud OAuth para `gmail.send` funcionar imediatamente) e coletar feedback real.
- [ ] Rodar `/launch-readiness` + `npm run sim:user` (nota alvo ≥ 92/100, 0 P0).

### Dia 7 — Lançamento Público v1.0!
- [ ] Publicar link da extensão aprovada na Chrome Web Store + link do Web App + post de lançamento no LinkedIn (mostrando o antes/depois real na AssureSoft e o Match honesto + preenchimento sem invenção!).
- [ ] Monitorar erros 5xx, latência Gemini e feedback dos primeiros usuários para priorizar a `v1.1` (ex.: suporte a `.docx`, melhoria de Mock Interview, mais portais BR como Gupy/Solides/Kenoby).
