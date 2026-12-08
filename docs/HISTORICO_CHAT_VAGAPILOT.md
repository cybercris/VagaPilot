# Histórico Cronológico do Chat & Changelog Versionado — VagaPilot

> **Propósito:** Servir como linha do tempo oficial do projeto e ponto de continuidade exato para a migração do **Google AI Studio** para o **Google Antigravity (ambiente local)**.  
> **Nota sobre Git:** O container efêmero do Google AI Studio não expõe repositório `.git` (`fatal: not a git repository`). Por isso, cada ciclo relevante de prompts foi mapeado para uma **versão semântica oficial do VagaPilot (`v1.0` → `v2.3`)**. Ao importar o projeto no Antigravity local, inicialize o Git (`git init && git commit -m "chore: baseline VagaPilot v2.3 from AI Studio"`) e passe a vincular cada nova versão ao respectivo commit SHA.

---

## Linha do Tempo por Versão (Changelog × Prompts)

### `v1.0` — Fundação do VagaPilot (Core Web App, Scoring Determinístico & Firebase)
- **Intenção / Prompts iniciais:** Construir uma plataforma completa e *privacy-first* de apoio a candidaturas tech (mercado internacional EN + Brasil PT-BR/LGPD) com persistência em nuvem segura.
- **Estado entregue:**
  - Frontend React 19 + Vite + Tailwind CSS + Express BFF (`server.ts` na porta `3000`).
  - **Copilot Workspace (`CopilotWorkspace.tsx` + `CopilotDrawer.tsx`):** simuladores Ashby International (EN), Gupy Brazil (PT-BR) e modo Live Job Paste.
  - **Motor Determinístico (`src/core/scoring.ts`):** cálculo fixo `35% Skills + 45% Requirements (críticos 2x) + 20% Responsibilities` a partir de evidências JSON do Gemini.
  - **Módulos principais:** `ResumeStudio.tsx` (Multi-CV + Raw ATS Parser + PDF), `JobTracker.tsx` (Kanban + Tabela), `MockInterview.tsx`, `SettingsLgpd.tsx` (redação automática de CPF/RG via `piiSanitizer.ts`).
  - **Firebase Auth + Firestore:** regras de segurança (`firestore.rules` + `firebase-blueprint.json`) com *default-deny*, `email_verified` e isolamento estrito por `ownerUid`.

---

### `v1.5` — Extensão Chrome MV3, Fix de Sessão + Fundação de Skills, MCP e Playwright QA
- **Prompt-chave:**
  - Bug relatado: *"activate session is being shown when i click 'analyze fit' and leads to `ais-dev-*.run.app`."*
  - Evolução solicitada: começar a construir **Skills, MCP e um agente Playwright** para testar todas as funcionalidades, tirar prints e auto-validar antes de concluir cada prompt.
- **Estado entregue:**
  - Extensão Chrome Manifest V3 Side Panel nativa (zero `<iframe>`) em `src/core/chromeExtensionBuilder.ts` com **transporte dual-path** (CORS direto para `chrome-extension://` + *Same-Origin Tab Relay* via `chrome.scripting.executeScript` para contornar cookies `SameSite=Lax` do proxy do AI Studio).
  - Criação da base de automação:
    - `mcp/vagapilot-mcp-server.ts` + `mcp/mcp-config.example.json`
    - `.agent/skills/vagapilot-qa-agent/SKILL.md`
    - `.agent/skills/chrome-extension-sync/SKILL.md`
    - `.agent/workflows/post-prompt-qa.md`
    - `scripts/qa-agent.mjs`

---

### `v2.0` — Comportamento Owl Apply (Detecção de Vagas, Cache Isolado & Abertura Confiável)
- **Prompts-chave:**
  - Side panel não deve abrir em sites fora de contexto (ex.: WhatsApp); deve abrir automaticamente em vagas reais (ex.: `jobs.ashbyhq.com/3y-health/...`).
  - Ao navegar entre vagas diferentes (ex.: `3y-health` → `infisical`), o estado antigo permanecia carregado; necessidade de salvar vagas já analisadas para não recalcular sempre.
  - Bug subsequente relatado: extensão parou de abrir (nem automático nem manual) em páginas com Greenhouse embutido como `https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006`.
- **Estado entregue:**
  - `isJobApplicationUrl()` e `normalizeJobUrl()` em `src/core/urlUtils.ts` (e espelhados na extensão): reconhece Ashby, Greenhouse, Lever, Workday, Gupy, LinkedIn Jobs, `/careers/`, `/jobs/` e query `?gh_jid=`, bloqueando WhatsApp/sites genéricos sem nunca quebrar a abertura manual no ícone.
  - Cache por chave normalizada (`normUrl::resumeId`) compartilhando Overview/Application da mesma vaga e isolando completamente vagas distintas.

---

### `v2.1` — LinkedIn Post → Email Apply + Honest CV Tailor + Integração Gmail OAuth
- **Prompts-chave:**
  - Suportar posts de vagas do LinkedIn em 2 modos: (1) enviar o link do post (`urn:li:activity:...`) ou (2) colar o texto do post para extrair o e-mail do recrutador, montar assunto/contexto exato e enviar pelo **Gmail** do usuário com o CV anexado.
  - Adaptar o CV automaticamente para a vaga de forma **honesta** (sem inventar experiências distantes da realidade).
  - Aprovação OAuth do escopo `https://www.googleapis.com/auth/gmail.send`.
- **Estado entregue:**
  - Workspace **`LinkedInEmailApply.tsx`** + serviço **`src/core/gmailService.ts`** (montagem MIME `multipart/mixed` com anexo PDF Base64, proteção CRLF, RFC 2047 UTF-8 para acentos PT-BR e modal de confirmação explícita antes do envio).
  - Endpoints `/api/ai/linkedin-email-draft` e `/api/ai/tailor-resume-honest` (modo *truth-locked* com log de alterações e lista de `untouchedGaps`).
  - Testes unitários de MIME/segurança em `src/core/gmailService.test.ts`.

---

### `v2.2` — Android Mobile PWA + Cenários Reais de Teste + Integração Google Drive OAuth
- **Prompts-chave:**
  - Testar todas as features em ambiente real aplicando para pelo menos 3 vagas (LinkedIn, Hiring.cafe + apply, Match Score), salvar prints/documentos no **Google Drive**, e viabilizar o uso do VagaPilot no **celular Android**.
  - Aprovação OAuth do escopo `https://www.googleapis.com/auth/drive.file`.
  - Diagnóstico do alerta manual `[vite] Error: WebSocket closed without opened` (comportamento esperado do sandbox com `DISABLE_HMR=true`).
- **Estado entregue:**
  - **PWA Android completo:** `vite-plugin-pwa`, `manifest.webmanifest`, `PWAInstallButton.tsx`, barra de navegação inferior mobile (`390×844` sem overflow) e **Web Share Target (`/?shared=1`)** para compartilhar posts do app LinkedIn direto para o VagaPilot.
  - **Google Drive Export (`src/core/googleDriveService.ts` + `src/components/QaDriveReport.tsx`):** upload autenticado client-side de relatório de QA + prints em pasta com timestamp no Drive.

---

### `v2.3` — QA Pré-Release na AssureSoft Real, Pipeline Velocidade × Precisão, Multi-Sessão, Cover Note Humana & Exportação para Antigravity *(Versão Atual)*
- **Prompts-chave:**
  - Criar camada de verificação pré-release com Playwright testando todas as abas + vaga real da AssureSoft (`?gh_jid=4730866006`), salvando `.md` + prints exportáveis ao Drive, com **total transparência sobre limitações do AI Studio**.
  - Resolver lentidão da análise separando tarefas leves (**Flash**) vs complexas (**Hydrogen**) sem travar o loading.
  - Corrigir troca de abas / multi-sessão bugada na extensão.
  - Tornar a Cover Letter curta e humana (sem cara de IA).
  - Corrigir *"Fill Application for Me"* para preencher `<select>`, `<input type="file">` (e dropzones customizados) e **`Country (Residence)`**.
  - Preparar documentação completa para migração ao **Google Antigravity**: SDD vivo com diagramas dev, histórico/changelog versionado, `README.md`, skill bilíngue (*pensar em inglês, responder em PT-BR*) e bootstrap `/init` para LLMs.
- **Estado entregue & verificado:**
  - **Inspeção real do DOM AssureSoft (Greenhouse/Drupal) + Autofill Completo:** preenchimento validado ao vivo de `First Name`, `Last Name`, `Email`, `Phone`, `Country (Residence)="Brazil"`, `<select>` de inglês (`C1` / `19952180006`), salário Monthly USD (`$12,100 USD/month`), BRL (`R$/mês` sem conflito com `$`), geração de PDF real injetado via `DataTransfer` em `#edit-resume-upload`, e proteção contra o honeypot `#edit-url` (*"Leave this field blank"*).
  - **Benchmark ao vivo & Pipeline Progressivo em 3 Camadas:**
    - Medição real: `gemini-4-hydrogen` (`ThinkingLevel.LOW` mínimo) levou **46,9s–96,7s** vs `gemini-3.1-flash-lite` (`ThinkingLevel.LOW`) em **~5s–14s**.
    - Solução: **0ms Pre-Scan local** (`computeInstantLocalPreScan`) → **~5–14s Fast Reasoning** (`flash-lite` `LOW`) → botão 1-clique **`Deep Audit (Hydrogen)`** (`gemini-4-hydrogen` salvo em cache SHA-256 24h).
  - **Multi-Sessão na Extensão (`chromeExtensionBuilder.ts`):** sessões isoladas por `normUrl`, scans em segundo plano (`inFlightMatches`) sem bloquear novas abas, debounce de `180ms`.
  - **Cover Note Curta e Autêntica:** 95–135 palavras, 2 parágrafos diretos, zero clichês (validado no QA: 128 palavras em PT-BR, 0 clichês).
  - **QA Suite Expandida (`scripts/qa-agent.mjs`):** **15/15 checks passaram**, **0 erros de console**, **10 screenshots** + `public/qa-reports/latest/qa-report.md` + botão **Download `.md`** e upload completo (Doc + `.md` + PNGs) no Drive.
  - **Pacote de Handoff para Google Antigravity:**
    - `README.md` na raiz do projeto
    - `docs/SDD_VAGAPILOT.md` (SDD vivo com diagramas Mermaid dev e ADRs)
    - `docs/INIT_LLM_CONTEXT.md` + `.agent/workflows/init.md` (comando `/init`)
    - `.agent/skills/bilingual-engineering-mindset/SKILL.md`
    - `.agent/skills/sdd-living-docs/SKILL.md`
    - `.agent/skills/vagapilot-antigravity-handoff/SKILL.md`

---

### `v2.3.1` — Recall Completo de Skills da Vaga, Sinônimos (MUI/Event-Driven/TanStack), Parser PDF Exaustivo & DOM Limpo na AssureSoft *(Versão Atual)*
- **Prompt-chave:**
  - Bug relatado ao navegar para `https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006` com `Cristiano_Soares_ENG.pdf` e `Cristiano_Soares_PTBR.pdf`: VagaPilot retornou `9/9` skills sem capturar **`Event-driven architectures`** nem **`Frontend UI libraries (MUI / Ant Design / TanStack)`** (além de exibir o título genérico `Details | AssureSoft @ assuresoft`).
- **Causas-raiz identificadas e corrigidas:**
  1. **Viés de seleção positiva + limite baixo (`8–12`) em `/api/ai/match` (`server.ts`):** ampliado para `10–18` skills abrangendo Required + Nice-to-Have com checklist determinístico 0ms (`extractJdCatalogSkills`) injetado no prompt, matching por sinônimos (`MUI`↔`Material UI`, `Event-Driven`/`Kafka`/`RabbitMQ`, `TanStack`↔`TanStack Query`, `Micro-Frontends`) e cache bumped para `v3`.
  2. **Truncamento do JD + ruído de `<form>`/`<select>` na extensão (`chromeExtensionBuilder.ts` v2.3.1):** novo walker limpa `<form>`, `<select>`, `<nav>`, `<footer>` antes do corte ampliado (`14.000` chars na extensão / `12.000` no servidor), detecta o título real da vaga (pulando `<h1>Details</h1>`), atualiza o pre-scan local com sinônimos e avança `SCAN_CACHE_KEY` para `vp_scan_cache_v3`.
  3. **Truncamento de currículos densos (`server.ts` & `atsParser.ts`):** `compactResumeForMatch` ampliado (`summary` 1800, 10 experiências × 10 bullets × 350 chars), `/api/ai/parse-resume` promovido para `ThinkingLevel.LOW` com extração exaustiva de todas as categorias de skills e `normalizeExtractedResumeText()` reparando hífens quebrados de PDF (`Event- Driven`, `Event\uFFFDDriven`).
  4. **Calibração Salarial Realista de Mercado + Anti-Invenção + Extração de Hiperlinks de PDF (`autofillEngine.ts`, `atsParser.ts`, `server.ts`, `chromeExtensionBuilder.ts`, `storage.ts`, `SettingsLgpd.tsx`):**
     - Eliminado o preenchimento cego do placeholder legado `$145,000` → `$12,100 USD/month` via `isUneditedTemplateSalary()` e `DEFAULT_SETTINGS` em modo **Auto (Market-Calibrated)**.
     - Novo motor `estimateRealisticMarketSalary()` cruzando **CV (anos, senioridade, inglês, fit de skills) × tipo de empresa (LATAM nearshore como AssureSoft vs produto US/EU direto vs Brasil CLT/PJ) × localização × cargo × faixa da vaga**, servindo de âncora real para `/api/ai/autofill` (`ThinkingLevel.LOW`) com justificativa (`reasoning`) visível em cada campo preenchido.
     - Extração real de hiperlinks embutidos no PDF via `page.getAnnotations()` (capturando `https://www.linkedin.com/in/cybercris/` e `https://github.com/cybercris`) + `normalizeValidProfileUrl()` bloqueando strings literais como `"LinkedIn"` em campos de URL.

---

### `v2.4` — Pivot Real-User v1.0, PT-BR Automático, Extensão Nível OwlApply (`bridge.js`), Onboarding Limpo & MCP Simulador de Usuário Real (`41139bd`)
- **Prompt-chave:**
  - Revisão crítica na visão de usuário real: esconder abas desnecessárias para v1.0 sem apagá-las (`Copilot`, `QA & Drive`, `Mock Interview`, `Settings`), remover pré-preenchimento do Lucas Ferreira exigindo entrada + upload do CV real, traduzir automaticamente para **PT-BR** (Recife/Brasil), eliminar jargões (*"Non-Destructive Tailor"*), corrigir auto-sync de CV para o Side Panel aberto, impedir o Side Panel de abrir no `localhost:3000`, explicar/tratar `auth/unauthorized-domain`, e construir um **MCP Playwright simulador de usuário real + IA crítica de UX**.
- **Estado entregue & verificado:**
  - **Superfície v1.0 limpa (`src/core/featureFlags.ts` + `src/core/i18n.ts` + `OnboardingGate.tsx` + `TopNav.tsx`):** apenas 4 abas core em PT-BR (**Explorar Vagas**, **Candidatura por E-mail**, **Meus Currículos**, **Minhas Candidaturas**), menu consolidado **Conta & Preferências**, onboarding 1-passo com upload real de PDF (zero Lucas Ferreira) e recuperação amigável do `auth/unauthorized-domain`.
  - **Extensão Chrome `v2.4.0` (`chromeExtensionBuilder.ts`):** `setOptions({ enabled: false })` global + abertura estrita por `tabId` (nunca abre em `localhost`/`127.0.0.1`/WhatsApp), correção das chaves `vagapilot_v1_active_resume_id` e `vagapilot_v1_tracked_jobs`, e `bridge.js` + `chrome.storage.onChanged` atualizando o Side Panel aberto em `0ms` ao subir um novo CV.
  - **MCP Simulador de Usuário Real + IA Crítica (`scripts/sim-user-critic.mjs` + `mcp/vagapilot-mcp-server.ts`):** ferramentas `vagapilot_sim_user_journey` e `vagapilot_critique_ux_as_user` + `npm run sim:user` + guia de produto em `docs/GUIA_PRODUTO_V1.md`.

---

### `v2.5.0` — Side Panel Nível OwlApply (PT-BR + 3 Ações Rápidas), Classificação Exaustiva em 4 Níveis & Motor Multi-ATS com `Education`/`Experience (+ Add)`
- **Prompt-chave:**
  - Comparar e superar o layout do OwlApply no Side Panel com ações rápidas (**Salvar vaga**, **Gerar carta de apresentação**, **Reescrever currículo** + **Vagas similares**), elevar a classificação de **Requisitos** e **Responsabilidades** para 4 níveis (`Excelente`, `Bom`, `Regular`, `Não mencionado` + `Crítico`/`Desejável` + contadores `X/Y`), corrigir o preenchimento automático de **Education** e **Experience** (incluindo botões dinâmicos `+ Add`), e validar o motor de autofill em **pelo menos 10 sites/vagas reais diferentes**.
- **Estado entregue & verificado:**
  - **Classificação 4-tier exaustiva (`types.ts`, `scoring.ts`, `server.ts` `/api/ai/match` `v4`, `CopilotDrawer.tsx`):** extração granular de requisitos (`8–25`) e responsabilidades (`6–24`) com pesos determinísticos (`excellent=1.0`, `good=0.8`, `fair=0.5`, `missing=0.0`), contadores `X/Y` e `uiLocale` em PT-BR.
  - **Redesign do Side Panel `v2.5.0` (`chromeExtensionBuilder.ts` + `chromeExtensionSidepanel.ts`):** abas no topo (`Início`, `Preenchimento`, `Carta`, `Chat`), hero card com localização/salário, barra gradiente + sub-barras, card **Currículo atual** + 3 blocos de ação rápida (**Salvar vaga**, **Gerar carta de apresentação**, **Reescrever currículo** com diff honesto + download de PDF adaptado + ativação 1-clique), accordions colapsáveis e **Vagas similares** (`/?explore=...`, Hiring.cafe, LinkedIn).
  - **Motor de Autofill Multi-ATS + Repeaters (`autofillEngine.ts` + `injectFieldsAndRepeaters`):** abre e preenche dinamicamente seções `Education (+ Add)` e `Experience (+ Add)` (Workable, Greenhouse, SmartRecruiters, Breezy), trata Shadow DOM + iframes same-origin, React-Select comboboxes (`skipBlur`), ignora `Photo (Optional)` e `Cover Letter` file uploads, e nunca envia formulários automaticamente.
  - **Validação ao vivo em 10+ sites reais (`scripts/qa-autofill-10-sites.mjs` / `npm run qa:10sites`):** **10/10 sites públicos sem CAPTCHA aprovados** (AssureSoft, Workable `skroutz` com repeater `Experience + Add` ao vivo, Greenhouse `gitlab` & `cloudflare`, Ashby `linear` & `supabase`, Lever `palantir` & `spotify`, Recruitee `personio`, Breezy HR `breezy`) + fixture Workable `Photo + Education (+Add) + Experience (+Add)` 100% verificado.

---

### `v3.0.0` — Caçador Pessoal Multi-ATS Ao Vivo, Escudo Anti-Scam, Piloto Automático (Formulários + E-mail em Lote) & Conclusão do Roadmap Pessoal (`eb92798`)
- **Prompt-chave:**
  - Concluir 100% do roadmap para **uso pessoal** (excluindo publicação em lojas oficiais), focado em encontrar vagas dev reais e confiáveis no Brasil e na gringa (filtrando scams e empresas não confiáveis) e automatizar candidaturas em formulários e e-mails de recrutadores.
- **Estado entregue & verificado:**
  - **Escudo Anti-Scam & Elegibilidade Brasil/LATAM (`src/core/scamDetector.ts` + testes unitários):** avalia cada vaga/e-mail (`0–100`), bloqueia golpes (Telegram, taxas antecipadas, cripto, encurtadores `bit.ly`, e-mails gratuitos suspeitos) e oculta automaticamente vagas restritas a residentes US/EU (`56` filtradas em tempo real).
  - **Caçador Multi-ATS Real (`src/core/liveJobHarvester.ts` + `POST /api/jobs/harvest`):** coleta vagas reais e ativas diretamente das APIs oficiais de **Greenhouse**, **Ashby**, **Lever**, **Workable**, **Gupy Brasil**, **Remotive** e **Jobicy** (`103` vagas analisadas em ~4s), ranqueadas por Match × Confiança.
  - **Piloto Automático Pessoal (`src/core/autopilotRunner.ts` + `/api/autopilot/*` + `scripts/autopilot-apply.mjs` + UI em `ExploreJobs.tsx`):** modos `Simulação (dry_run)` e `Envio Automático (auto_submit)` com limite diário, deduplicação (`data/autopilot-history.json`), print de evidência, sincronização automática com **Minhas Candidaturas** e pausa segura em CAPTCHAs humanos (`needs_human_captcha`).
  - **Candidatura por E-mail em Lote + Copiar/PDF 1-Clique (`LinkedInEmailApply.tsx`):** escudo Anti-Scam no e-mail do recrutador, botão 1-clique **Copiar E-mail + Baixar PDF**, e **Fila em Lote** que extrai múltiplos posts (`---`), bloqueia golpes e envia via Gmail com espaçamento anti-spam.
  - **Hardening completo do Roadmap Pessoal:** Rate limiting (`/api/ai/*`), BYOK (`X-Gemini-Api-Key`), telemetria zero-PII (`/api/metrics`), `/privacy` e `/terms`, polimento UX `TopNav.tsx` (Modo Local vs Cloud + Zona de Perigo), ícones PNG da marca (`16/48/128`) na extensão e `Dockerfile`.

---

### `v3.1.0` — Monitor de Tokens Gemini, Caçador Paginado (20+/pág, Perfil Profundo), LinkedIn Orgânico (≤7d), Autofill Universal React-Select & Extensão v2.6.0 Zero-Freeze (`086507e`)
- **Prompt-chave:**
  - Visibilidade total de gasto/saldo de tokens Gemini por ação, plano documentado de otimização de latência do Deep Audit (sem alterar o código do Deep Audit), corrigir o Caçador de Vagas (HTML escapado, falsos positivos `Less`/`.NET`, só 6 vagas VTEX → 20+ vagas paginadas e extremamente aderentes ao perfil Frontend/Full-Stack com data de postagem), motor de vagas orgânicas do LinkedIn (≤7 dias) com roteamento automático para E-mail/Formulário, autofill universal 100% funcional nos campos VTEX Greenhouse + Gupy + ATS gringos, desativar Side Panel em `localhost:3000`, resolver travamentos/memória da extensão Chrome, e criar skill de Clean Code & Refactor + varredura de bugs.
- **Estado entregue & verificado:**
  - **Monitor de Tokens Gemini (`src/core/tokenTracker.ts`, `TokenUsageWidget.tsx`, `/api/tokens/usage`, `/api/tokens/budget`):** contabiliza `usageMetadata` oficial (entrada/raciocínio/saída) via `AsyncLocalStorage` em 100% das rotas IA sem tocar no código do Deep Audit, exibe saldo restante da cota configurável, breakdown por ação, estimativas pré-chamada (`0 tokens` para Harvest ATS) e histórico em tempo real no topo do app.
  - **Plano de Otimização do Deep Audit (`docs/DEEP_AUDIT_LATENCY_PLAN.md`):** análise detalhada (60s → 14–22s em 3 fases) sem modificar o código do motor atual.
  - **Caçador Multi-ATS Paginado & Perfil Profundo (`src/core/liveJobHarvester.ts`, `src/core/scoring.ts`, `ExploreJobs.tsx`):** decodificação HTML antes do strip (zero `<h3><span>` vazado), bloqueio de falsos positivos em prosa (`Less`, `Go`, etc.), `analyzeCandidateProfile` + `evaluateDomainAlignment` filtrando 181 vagas fora de área (`Analytics`, `Cloud Governance`, `Backend .NET/Java/Rust`, `TAM`), 479+ vagas varridas em 8 ecossistemas, diversidade por empresa (`16` empresas diferentes na Página 1 de 20 vagas), filtro por data (`7/14/30 dias`) e botão **Carregar mais vagas**.
  - **Caçador LinkedIn Orgânico (≤7 dias) (`src/core/linkedinOrganicHunter.ts`, `POST /api/jobs/linkedin-organic`):** combina LinkedIn Guest API (`f_TPR=r604800`, 0 tokens) + Radar de Posts de Recrutadores via Search Grounding, validados com Anti-Scam e roteados com 1 clique para **Aplicar por E-mail** ou **Piloto Automático** (`12` vagas reais ≤7d validadas ao vivo: Tractian, Webmotors, BairesDev, Growth Acceleration Partners).
  - **Autofill Universal React-Select (`chromeExtensionSidepanel.ts`):** corrigida interação com React-Select / Greenhouse Remix (`PointerEvent` + `MouseEvent(button:0)` em `.select__control` + `aria-controls` + filtro de opções visíveis excluindo `.iti__country`), heuristics de compliance (Privacy/LGPD, AI transcription, Brasil, Inglês, PCD, parentes) e skip de `requiredInput` — **15/15 campos e 5/5 dropdowns React-Select preenchidos ao vivo na vaga real da VTEX (`5224072004`)**.
  - **Extensão Chrome `v2.6.0` Leve / Zero-Freeze (`chromeExtensionBuilder.ts`, `chromeExtensionSidepanel.ts`):** memoização `tabStateCache` (fim do storm de `tabs.onUpdated`), mensagens apenas para aba ativa, dedup no `bridge.js`, cache compacto (`30` entradas sem JDs de 14KB → -95% de storage), cap de `12` sessões em RAM e auto-fechamento estrito em `localhost:3000`/`127.0.0.1`.
  - **Skill de Clean Code & Refactor:** `.agent/skills/vagapilot-clean-code-refactor/SKILL.md` + `36/36` testes unitários passando.

---

### `v3.2.0` — Otimização Paralela do Deep Audit (`gemini-4-hydrogen`), Cotas Diária/Semanal/Mensal de Tokens, Correção do Flash de Onboarding, Deep Audit em Background na Extensão & Estratégia Open-Source Multi-LLM (`52581b1`)
- **Prompt-chave:**
  - Implementar o plano de latência do Deep Audit (`docs/DEEP_AUDIT_LATENCY_PLAN.md`), dar visão completa estilo GitHub Copilot para tokens (Diário, Semanal e Mensal — gasto vs. restante), manter o Deep Audit vivo ao trocar de aba na extensão, eliminar o flash da tela de onboarding ao abrir `localhost:3000` já logado no Google, e criar documentação estratégica separada (visão PO + arquitetura Multi-LLM Gemini/Claude/OpenAI/Ollama) para uma futura versão Open-Source pública.
- **Estado entregue & verificado:**
  - **Deep Audit Otimizado (Fases 1–3 em `server.ts`):** `stripJdBoilerplate()`, schema enxuto com derivação determinística de `status`/`aligned` em 0ms TS, execução paralela em 2 chamadas `gemini-4-hydrogen` (`Promise.all` com prefixo compartilhado cacheável) e cache SHA-256 persistente em disco (`data/match-cache.json`, TTL 7 dias → `0ms` e `0 tokens` em revisitas).
  - **Orçamento Completo de Tokens (`src/core/tokenTracker.ts` + `TokenUsageWidget.tsx`):** 3 barras claras estilo GitHub Copilot (**Diário**, **Semanal Seg–Dom** e **Mensal**) exibindo gasto, limite, saldo restante, `% usado` e custo estimado, todas editáveis.
  - **Zero Flash de Onboarding (`src/App.tsx`):** splash de restauração de sessão enquanto `authReady` + hidratação inicial de currículos do Firestore resolvem — usuários já logados no Google entram direto na área logada sem piscar onboarding.
  - **Deep Audit Persistente em Background na Extensão (`chromeExtensionBuilder.ts` + `chromeExtensionSidepanel.ts`):** delegado ao MV3 Service Worker (`VP_BG_DEEP_AUDIT`), escrevendo direto em `chrome.storage.local` e retomando/exibindo automaticamente ao voltar para a aba da vaga.
  - **Estratégia Open-Source & Multi-LLM (`docs/VAGAPILOT_OPENSOURCE_STRATEGY.md`):** plano completo de produto PO (VagaPilot Personal vs. `vagapilot-oss`), corte de escopo, arquitetura `LlmProvider` agnóstica (**Gemini, Claude, OpenAI, Ollama local**), distribuição zero-backend e playbook de lançamento no LinkedIn.

---

### `v3.3.0` — Skill & Agente Autônomo de Segurança (`vagapilot-security-guardian`), Ferramenta MCP & Hardening Completo AppSec/OWASP (`100/100`) (`be772e0`)
- **Prompt-chave:**
  - Criar skill e agente dedicado para manter o VagaPilot continuamente blindado contra vulnerabilidades modernas (OWASP Web, OWASP LLM, extensão Chrome, Firebase, vazamento de credenciais e cadeia de suprimentos).
- **Estado entregue & verificado:**
  - **Skill, Workflow & Agente Executável:** `.agent/skills/vagapilot-security-guardian/SKILL.md`, `.agent/workflows/security-audit.md`, `scripts/security-agent.mjs` (`npm run security` / `npm run security:strict`), e ferramenta MCP `vagapilot_security_audit` em `mcp/vagapilot-mcp-server.ts` gerando `public/qa-reports/security/security-report.md` e `report.json`.
  - **Hardening completo de todos os achados da 1ª auditoria (`0/100 → 100/100`, 0 CRITICAL / 0 HIGH):**
    - `server.ts`: bind padrão em `127.0.0.1` (`HOST=0.0.0.0` apenas no `Dockerfile`), proteção contra DNS Rebinding (allowlist de `Host`), proteção CSRF cross-site em `/api/*` (`Sec-Fetch-Site` + `Origin`), desabilitado `x-powered-by`, headers defensivos (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP: same-origin-allow-popups`) e delimitadores `<UNTRUSTED_JOB_POSTING>` contra Prompt Injection (OWASP LLM01).
    - `autopilotRunner.ts`: proteção SSRF pré e pós-redirect via `validatePublicJobUrl()` (bloqueando `file://`, `localhost`, RFC1918, metadata cloud) e eliminação completa de `eval()` via `page.addScriptTag()`.
    - Extensão MV3 (`chromeExtensionBuilder.ts` + `chromeExtensionSidepanel.ts`): verificação `sender?.id === chrome.runtime.id`, validação de protocolo `http(s)` em `apiOrigin` e `chrome.tabs.create`.
    - Dependências (`package.json`): override `@grpc/grpc-js >= 1.14.0` eliminando os 4 alertas HIGH de `npm audit` sem quebrar Firebase v13.

---

### `v3.4.0` — Trava 4-Camadas contra Duplo Clique no Deep Audit & Frota Multi-Agente Paralela/Contínua (Padrão Replicável de Mercado) (`5d1f594`)
- **Prompt-chave:**
  - Corrigir múltiplos disparos ao clicar repetidamente em "Auditoria Profunda", resolver o viés do agente de QA criando um **QA Clean-Room Black-Box** sem contexto do chat, e estruturar toda a frota de agentes seguindo os melhores padrões de IA de 2025/2026 (execução paralela e contínua, Dependabot/Dependency Guardian, Security Guardian, Clean-Room QA e Product Critic) com skills e blueprint replicáveis para projetos futuros.
- **Estado entregue & verificado:**
  - **Trava 4-Camadas no Deep Audit:** botão `disabled` + lock síncrono em `CopilotDrawer.tsx` (`matchInFlightRef`) e `chromeExtensionSidepanel.ts` (`#deep-audit-btn` + `state.loading` + `inFlightMatches`), coalescência no MV3 Service Worker (`bgInFlightPromises`) e coalescência no servidor (`INFLIGHT_MATCHES` em `server.ts`).
  - **Clean-Room Black-Box QA Agent (`scripts/qa-cleanroom-agent.mjs` + `.agent/skills/clean-room-blackbox-qa/SKILL.md`):** testa a aplicação e a extensão construída às cegas como tester real — incluindo ataque de **5 cliques rápidos** no Deep Audit (Web + Extensão), inputs adversariais SSRF na UI, validação das cotas Diária/Semanal/Mensal e estresse de navegação/overflow Desktop & Mobile.
  - **Dependency & Supply-Chain Guardian (`scripts/dep-guardian-agent.mjs` + `.github/dependabot.yml`):** auditoria de `npm outdated`, `npm audit`, lockfile e Dependabot semanal (`npm`, `github-actions`, `docker`).
  - **Orquestrador Paralelo & CI Contínuo (`scripts/agents-orchestrator.mjs`, `npm run agents:all`, MCP `vagapilot_run_agent_fleet`, `.github/workflows/multi-agent-ci.yml`):** executa todos os agentes especialistas em paralelo e consolida em `public/qa-reports/fleet/fleet-report.md`.
  - **Padrão Replicável para Projetos Futuros:** `.agent/skills/multi-agent-engineering-standard/SKILL.md` + `docs/MULTI_AGENT_BLUEPRINT.md`.

---

### `v3.5.0` — Deep Audit (`gemini-4-hydrogen` Paralelo 3-Vias) como Padrão do Match Analysis & Extração Exaustiva 1-para-1 (Paridade OwlApply na Gupy e Todos os ATS) (`21f52ea`)
- **Prompt-chave:**
  - Atingir extração 100% completa de habilidades, requisitos e responsabilidades igual ao OwlApply na vaga do Grupo Boticário (Gupy) e tornar o **Deep Audit (`gemini-4-hydrogen`) o padrão direto** do Match Analysis sem passar antes pelo `flash-lite`.
- **Estado entregue & verificado:**
  - **Deep Audit Paralelo em 3 Vias como Padrão (`server.ts`, `geminiService.ts`, `CopilotDrawer.tsx`, `tokenTracker.ts`, Extensão `v2.7.0`):** `/api/ai/match` agora roda `gemini-4-hydrogen` por padrão (`isDeepMode = mode !== 'fast'`) em 3 chamadas paralelas (`skills` | `requirements` | `responsibilities`) com prefixo compartilhado cacheável, `AbortSignal.timeout(35_000)` por chamada (impedindo travamentos de socket) e cache persistente `hydrogen-v7::` de 7 dias (`15–42ms` em cache quente).
  - **Extração 1-para-1 Sem Vazamento de CV (`server.ts` + `src/core/scoring.ts`):** ampliação do `SKILL_SYNONYM_CATALOG` com stack Mobile/Observabilidade/Push/CI (`Android`, `iOS`, `React Native Testing Library`, `Maestro`, `Sentry / New Relic`, `Bitrise`, `Firebase`, `Push Notifications (FCM / Salesforce Marketing Cloud)`, `Re.Pack / Module Federation`, `IA assistida`), remoção de boilerplate Gupy PT-BR (`INFORMAÇÕES ADICIONAIS`, `ETAPAS DO PROCESSO`, `SOBRE O GRUPO`) e regra estrita anti-vazamento de skills do CV.
  - **Extensão Chrome `v2.7.0` (`vp_scan_cache_v5`):** seleção inteligente do container DOM mais rico (`<main>` em vez de sub-bloco `[data-testid="job-description"]`), Deep Audit direto como padrão via MV3 Service Worker (`VP_BG_DEEP_AUDIT`) preservando cache quente de 7 dias no servidor.
  - **Benchmarks Ao Vivo & Frota Multi-Agente:** Gupy Grupo Boticário extraiu **20 skills / 19 requisitos / 14/14 responsabilidades** (`42ms` cache); VTEX extraiu **4 skills exatas (0 vazamentos do CV) / 10 requisitos / 3 responsabilidades** (`24.5s` frio / `15ms` cache); `npm run agents:all` **5/5 PASS (98/100 em 14.1s)** com 37/37 testes unitários verdes.

---

### `v3.6.0` — GitHub Ruleset na `main`, Workflow CodeQL (Security + Quality SARIF) & Gate de Cobertura LCOV (`>= 75%`) (`e186b37`)
- **Prompts-chave:**
  - Configurar o Ruleset de proteção da branch `main` no GitHub para dev solo e adicionar os workflows de **CodeQL + Test Coverage** para habilitar status checks e code scanning no Ruleset.
- **Estado entregue & verificado:**
  - **GitHub Repository Ruleset (`Protect main (Solo Dev + Multi-Agent Gate)`):** ativo na `main` com `Repository admin` bypass, bloqueio de deleção/force-push, PR obrigatório com `0` aprovações para dev solo e Copilot Code Review automático.
  - **CodeQL Security & Quality (`.github/workflows/codeql.yml` + `.github/codeql/codeql-config.yml`):** análise contínua `javascript-typescript` com queries `security-extended` e `security-and-quality` (ignorando bundles minificados em `dist/`, `dev-dist/`, `public/`).
  - **Gate de Cobertura LCOV sem dependências extras (`scripts/test-coverage-gate.mjs` + `npm run test:coverage` + job `coverage-gate` em `.github/workflows/multi-agent-ci.yml`):** gera `coverage/lcov.info` via cobertura nativa V8 do Node, publica tabela Markdown no `$GITHUB_STEP_SUMMARY` e valida cobertura mínima `>= 75%` (baseline atual: **85.7% de linhas** nos motores `src/core/`).

---

### `v3.7.0` — Hardening Pós-Auditoria Externa: Auth Fail-Closed em Produção, SSRF com Resolução DNS, `dist/server.mjs` + Docker Non-Root & Code-Splitting (`b423074`)
- **Prompt-chave:**
  - Revisar e corrigir todos os achados críticos, médios e de higiene apontados no relatório de auditoria externa (`A1–A3`, `M1–M4`, `M6`, `B2–B4`, `B6–B7` + performance de bundle).
- **Estado entregue & verificado:**
  - **Autenticação Fail-Closed (`A1` em `server.ts`):** middleware `APP_ACCESS_TOKEN` com `timingSafeEqual` em todas as rotas `/api/*` (exceto `/api/health`); em `NODE_ENV=production` ou host não-loopback sem token configurado retorna `503` (fail-closed); `/api/qa/*` e `/qa-reports` ficam desabilitados em produção (retornando JSON `404`), e `GEMINI_API_KEY` / `APP_ACCESS_TOKEN` são removidos do `env` do subprocesso de QA.
  - **Servidor Bundlado & Docker Non-Root (`A2` + `A3` + `M3`):** `npm run build:server` (`esbuild` → `dist/server.mjs`), `npm start` funcional (`node dist/server.mjs`), `Dockerfile` em `node:24-alpine` com `USER node` (sem `npx tsx` em runtime) e CI alinhado para Node 24.
  - **SSRF com Resolução DNS Real (`M1` em `src/core/serverSsrf.ts` + `serverSsrf.test.ts`):** `validatePublicJobUrlWithDns` resolve via `dns.lookup(..., { all: true })` bloqueando aliases como `localtest.me -> 127.0.0.1`, metadata `169.254.169.254`, CGNAT e IPv4-mapped IPv6 em todas as URLs e redirects.
  - **Rate Limit, `trust proxy` & Extensão CORS (`M2` + `M6`):** rate limit estendido para `/api/ai`, `/api/jobs` e `/api/autopilot`, `app.set('trust proxy', 1)` em produção, e `ALLOWED_EXTENSION_IDS` para pin de extensão em produção.
  - **Higiene, Honestidade de Gates & Performance (`M4`, `B2–B4`, `B6–B7`):** `LICENSE` (MIT), remoção de `bun.lock` e `dev-dist/` do Git, `package.json` limpo (`vagapilot@3.7.0`, build tools em `devDependencies`), `security-agent.mjs` checando auth/DNS-SSRF/Docker/CORS, `TypeScript Typecheck Gate` renomeado com precisão, e `manualChunks` no `vite.config.ts` reduzindo o chunk principal de `1.79 MB` para **`592 kB` (`144 kB gzip`)**.

---

### `v3.8.0` — Varredura E2E no Browser Real, Parse de PDF 4x Mais Rápido, Failover 503/Quota, Filtro Geo Estrito & Deduplicação no Tracker (`e9662a3`)
- **Estado entregue & verificado:**
  - Parse de CV 4x mais rápido (`60s -> 12.8s` com `ThinkingLevel.MINIMAL` + limpeza de ícones PUA `\uE000-\uF8FF`).
  - Failover resiliente para `gemini-3.1-flash-lite` em `503`/`quota`/`limit:` no `/api/ai/match`.
  - Correção de sobreposição no `TopNav.tsx`, `CopilotDrawer.tsx` em PT-BR, filtro geográfico multi-país, guardrails de campos PcD/acessibilidade na extensão `v2.8.0` e deduplicação automática por URL em `Minhas Candidaturas` (`Applied`). UX Critic (`sim:user`): **92/100 (0 P0)**.

---

### `v3.9.0` — Piloto Automático Real (Iframes, Ashby CSP-Safe, Comboboxes Assíncronos, Verificação Honesta), Ocultação de Vagas Aplicadas, Recibo Gmail & Suporte `hiring.cafe` (`7f84d8f`)
- **Prompt-chave:**
  - Ocultar da busca vagas já aplicadas ativamente e salvá-las em `Minhas Candidaturas` com link direto; corrigir preenchimento incompleto e verificação real de envio no Piloto Automático; testar fluxo ao vivo no **Hiring.cafe** + Side Panel; e enviar recibo estruturado no Gmail para tracking futuro de entrevistas.
- **Estado entregue & verificado:**
  - **Piloto Automático Hardened (`src/core/autopilotRunner.ts` + `chromeExtensionSidepanel.ts`):** `findBestAppFrame(page)` para iframes cross-origin (Brex/Greenhouse), injeção via CDP `frame.evaluate` (contornando CSP `nonce` do Ashby em ElevenLabs/NetBox Labs), upload nativo `setInputFiles` com o PDF real do usuário, combate a corrida de navegação em agregadores (Jobicy/Remotive), comboboxes assíncronos (`Location (City)`, `School`, `Degree`, `Discipline`) com polling/fallback, perguntas obrigatórias de inglês Yes/No, política de IA, autorização de trabalho e EEO, skip do widget `"Autofill from resume"` e de laudo médico PcD, além de verificação pós-envio honesta (distinguindo confirmação real vs. código de 8 dígitos por e-mail do Greenhouse vs. reCAPTCHA do Ashby vs. erros de validação — **25/25 campos na VTEX sem erros de validação**).
  - **Ocultação de Vagas Já Aplicadas & Geo-Filter (`liveJobHarvester.ts`, `scamDetector.ts`, `ExploreJobs.tsx`, `App.tsx`):** vagas com `status === 'submitted'` ou `stage !== 'Bookmarked'` são excluídas automaticamente no backend (`data/autopilot-history.json` + `excludeAppliedUrls`) e no live-filter do frontend (`filteredAlreadyApplied`), e `North America` / `Costa Rica` / `Remote, San Francisco, CA, US` passaram a ser bloqueadas no filtro Brasil/LATAM.
  - **Recibo Estruturado de Tracking no Gmail (`gmailService.ts`, `gmailService.test.ts`, `ExploreJobs.tsx`, `JobTracker.tsx`):** envio automático opcional ao confirmar candidatura e botão 1-clique **"Recibo no Gmail"** no drawer de `Minhas Candidaturas` (`[VagaPilot Tracking] Você se aplicou: ...` com URL direta, ATS, salário, CV usado e `[VP-TRACK-ID: ...]`).
  - **Extensão Chrome Side Panel `v2.9.0` (`chromeExtensionBuilder.ts`, `urlUtils.ts`):** suporte nativo ao domínio `hiring.cafe` (além de `hiringcafe.com`), validado no fluxo ao vivo **Hiring.cafe → NetBox Labs (Ashby, Remote LATAM \$85K–\$98K)**.

---

### `v3.10.0` — Auditoria Completa ao Vivo (87 Passos), Correções P0/P1 de Resiliência & UX, e HUD `QA + UX Live` Dentro da Tela (`?qa-live=1` + SSE + MCP) (`a0eea8d` / `ca46611`)
- **Prompt-chave:**
  - Testar todos os fluxos possíveis no Live Browser junto com agentes de QA e UX (cronometrando cada ação em `ms`), corrigir todos os bugs/gargalos encontrados e implementar a infra para chamar e receber respostas de QA + UX diretamente dentro da tela.
- **Estado entregue & verificado:**
  - **Correções P0:** `Exportar PDF` em `ResumeStudio.tsx` trocado de `window.print()` bloqueante para download Blob `jsPDF` (`<500ms`); cadeia de failover de **4 modelos** (`gemini-4-hydrogen` → `gemini-3.1-flash-lite` → `gemini-2.5-flash` → `gemini-2.5-flash-lite`) + erros traduzidos em PT-BR + parser determinístico local `<15ms` (`parseResumeLocally` em `atsParser.ts`) impedindo travamento de Onboarding em `503`; Escudo Anti-Scam (`evaluateJobTrust`) em `0ms` offline antes de chamar Gemini em `LinkedInEmailApply.tsx`.
  - **Correções P1:** `TopNav.tsx` compactado + popover `Conta` com scroll interno e seletor `Regime preferido`; filtros instantâneos `0ms` em `ExploreJobs.tsx` + bloqueio de cargos não-dev/Júnior; `AbortSignal.timeout(8_500)` no LinkedIn Orgânico; `<h1>` semântico e colunas Kanban PT-BR em `JobTracker.tsx`; `Escape` fechando `CopilotDrawer.tsx`; deduplicação em `MockInterview.tsx`.
  - **HUD `QA + UX Live` dentro da tela (`?qa-live=1`):** `src/components/LiveAgentHud.tsx` + `src/core/liveAgentsEngine.ts` + rotas dev-only SSE (`GET /api/agents/stream`, `POST /api/agents/live-inspect`, `GET/DELETE /api/agents/live-findings`) + tool MCP `vagapilot_get_live_findings` + alinhamento 1:1 de versão Web/Extensão.

---

### `v4.0.0` — Fila Expressa Assistida (`Pre-Compute + Smart Routing + Side Panel 1-Click Submit`), Fine-Tuning Anti-Teatro de Agentes QA/UX & Expansão DevOps/System Design no Kit (`fb346ad`)
- **Prompt-chave:**
  - Criar a **`v4.0.0`** com a **Fila Expressa Pré-Calculada** (roteamento inteligente entre E-mail Direto, Side Panel Assistido ~8s e Autopilot, sem tentar burlar controles anti-bot), refinar (fine-tuning) os agentes de QA e UX para nunca mais aprovarem "teatro de UI" quando o desfecho principal falha, e expandir o `docs/nosso-kit/` + propostas `/learn` com DevOps, CI/CD, System Design e Design System.
- **Estado entregue & verificado:**
  - **Motor de Fila Expressa `v4.0.0` (`src/core/expressQueueEngine.ts`, `expressQueueEngine.test.ts`, `/api/express-queue/*`, `ExploreJobs.tsx`, Extensão `v4.0.0`):** classifica cada vaga deterministicamente (`direct_email` vs. `assisted_sidepanel` p/ Ashby/Greenhouse/Gupy vs. `auto_eligible`), pré-calcula stack match + pitch honesto sem fabricar skills em `<5ms`, sincroniza em `0ms` via `bridge.js` (`vp_express_queue`) com o Side Panel `v4.0.0` (banner **⚡ Fila Expressa** com `Copiar Pitch (0s)` e `✓ Aplicada + Próxima →`), e adiciona recuperação em 1 clique nos cards `needs_human_captcha` do Piloto Automático.
  - **Fine-Tuning Anti-Teatro de QA & UX (`scripts/qa-cleanroom-agent.mjs` Probe 6 `CR-OUTCOME-TRUTH`, `src/core/liveAgentsEngine.ts`, `scripts/sim-user-critic.mjs`, `server.ts`):** Clean-Room QA agora valida **6/6 probes** incluindo verdade de desfecho, zero fabricação de skills e sincronia v4.0 da extensão; HUD detecta **Dead-End UX** (alertas sem botão de recuperação); e Vision UX Critic audita pela **Rubrica de 4 Eixos** (40% Honestidade de Desfecho, 25% Zero Dead-End Recovery, 20% Velocidade Percebida, 15% Hierarquia/WCAG/PT-BR).
  - **Expansão do Nosso Kit:** `docs/nosso-kit/04-devops-system-design-design-system-e-agentes.md` cobrindo DevOps/CI-CD, System Design resiliente, Design System WCAG/Zero-Dead-End e calibração de agentes.

---

### `v4.1.0` — Vagas Recomendadas do Dia (`Radar Matinal` Híbrido Tinder + Lista) & Automação Agendada Antigravity (`07:00 America/Fortaleza`) (`12ef921`)
- **Prompt-chave:**
  - Criar uma **Automation do Antigravity** agendada todo dia de manhã (`07:00 America/Fortaleza`) integrada à aplicação para varrer vagas recentes (`48h`, `0` tokens IA) e alimentar uma nova seção **Vagas do Dia** em formato híbrido (**Modo Foco estilo Tinder** com atalhos `←` / `→` / `S` / `Z` + **Modo Lista Rápida**), conectada diretamente à Fila Expressa Assistida.
- **Estado entregue & verificado:**
  - **Motor & Crawler Matinal (`src/core/dailyRadarEngine.ts`, `dailyRadarEngine.test.ts`, `scripts/daily-radar-crawler.ts`, `npm run harvest:daily`):** varredura standalone `0` tokens Gemini (roda mesmo com `localhost:3000` fechado), janela de frescor `48h` com fallback recente ordenado por aderência, persistência em `data/daily-recommendations.json`, supressão permanente de `dismissedKeys`/`appliedKeys`, zero invenção de skills no pitch e `94.96%` de cobertura LCOV.
  - **BFF & UI Híbrida (`server.ts` `/api/recommendations/*`, `src/components/DailyRadar.tsx`, `TopNav.tsx` badge `Vagas do Dia`, `App.tsx`):** alternância em 1 clique entre **Foco (Tinder)** e **Lista Rápida**, atalhos de teclado (`←` Ignorar · `→` Curtir + Fila Expressa · `S` Salvar · `Z` Desfazer), sincronização automática do CV ativo/candidaturas para a varredura das 07:00 e handoff instantâneo das vagas curtidas para a Fila Expressa `v4.1.0` + Chrome Side Panel `v4.1.0`.
  - **Automação Antigravity (`Radar Matinal de Vagas (VagaPilot)`):** sidecar agendado (`CRON_TZ=America/Fortaleza 0 7 * * *`) pronto para ativação no painel de Automations.

---

### `v4.2.0` — Motor de Match Analysis Calibrado (Benchmark OwlApply: 3 Níveis de Criticidade, Skills Graduais, Extrator Verbatim 0-Token & Fallback 503) (`6bf3814`)
- **Prompt-chave:**
  - Comparar o motor de Match Analysis do VagaPilot contra o OwlApply na vaga real da **BHG Financial (RemoteOK)** e em outras vagas reais (**QuintoAndar Greenhouse**, **Canonical Jobicy**), alinhando extração DOM/URL e calibrando o scoring para capturar 100% das informações sem inflacionar notas.
- **Estado entregue & verificado:**
  - **Extrator Verbatim 0-Token (`src/core/jobPageExtractor.ts`, `jobPageExtractor.test.ts`, `/api/ai/fetch-job-url`):** substituiu o resumo com perda do `urlContext` por extração HTML→Texto verbatim SSRF-safe (preferindo `.markdown` de `8.965` chars sobre JSON-LD truncado do RemoteOK, `<900ms`, `0` tokens Gemini); elevou a captura da BHG Financial de `10`→**`18/18` Requisitos** e `7`→**`24/24` Responsabilidades** (paridade exata 1-para-1 com OwlApply) e no QuintoAndar de `6`→**`14` Requisitos** (detectando requisito crítico eliminatório PcD).
  - **Scoring Calibrado (`src/core/scoring.ts`, `scoring.test.ts`, `server.ts` `hydrogen-v8::`, `CopilotDrawer.tsx`, `chromeExtensionSidepanel.ts` `v4.2.0`):** criticidade em 3 níveis (`Crítico 2.0x` · `Importante 1.5x` · `Desejável 1.0x`), skills graduais (`strong 1.0` · `partial 0.5` · `missing 0.0` com pílula âmbar `◐`), catálogo expandido (`Azure`, `GCP`, `SQL Server`, `Entity Framework Core`, `ASP.NET Core`, `Background Jobs`, `SFTP`, `Linux`), regra anti-inferência/anti-duplicação Req×Resp, seletores DOM dedicados no Side Panel (`remoteok.com`, `hiring.cafe`, `linkedin.com`) e fallback determinístico local `<10ms` em picos `429/503`.

---

### `v4.3.0` — Dados 100% Reais (Zero Mock + Purga Firestore), Prévia Inline de PDF no Gmail, Auto-Idioma PT/EN + Dual Attach, Cache de ATS Audit & Detalhes Completos no Tracker (`1d820a6`)
- **Prompt-chave:**
  - Remover todos os dados mockados (`track-seed-*` / Linearity Labs Greenhouse falso em "Entrevista" e Lucas Ferreira) inclusive limpando vazamentos no Firestore; adicionar prévia real do PDF antes de enviar pelo Gmail com auto-seleção de idioma PT-BR/EN, opção de enviar PDF original ou PT+EN juntos e nomes de arquivo concisos; persistir ATS Audit por fingerprint do CV; corrigir nome de arquivo na tradução para PT-BR (`ENG` → `PTBR`); e expor link direto + data de aplicação + localização nos detalhes de `Minhas Candidaturas`.
- **Estado entregue & verificado:**
  - **Zero Dados Mockados (`App.tsx`):** removida toda injeção automática de `createStarterTrackedJobs` e `createSampleSeniorFullStackResume` e adicionada purga automática de `track-seed-*` / `cv-sample-senior-en` no `localStorage` e Firestore.
  - **Gmail Preview, Idioma Coerente & PDF Modern (`LinkedInEmailApply.tsx`, `resumePdfGenerator.ts`, `gmailService.ts`):** prévia inline `<iframe src={blobUrl}>` no card e no modal de confirmação do Gmail, auto-seleção do CV no idioma da vaga, preservação dos bytes do PDF original (`rawPdfBase64`) por padrão, envio duplo opcional `PT-BR + EN` em `multipart/mixed`, nomes concisos (`Cristiano_Soares_PTBR.pdf` / `Cristiano_Soares_ENG.pdf`) e tipografia `Modern` emerald no `jsPDF`.
  - **ATS Audit Persistente & Tradução Limpa (`ResumeStudio.tsx`):** cache em `localStorage` por fingerprint de conteúdo do CV (`0ms` / `0` tokens ao revisitar sem editar) e renomeação correta `ENG → PTBR` + limpeza de `rawPdfBase64` ao traduzir.
  - **Tracker Completo (`JobTracker.tsx`):** campos de **Link Direto da Vaga** (com botão 1-clique *Abrir vaga original*), **Data de Aplicação (`appliedAt`)** e **Localização** nos detalhes da candidatura.

---

### `v4.4.0` — Radar de Entrevistas (Gmail → Minhas Candidaturas → Google Agenda) + Automação Antigravity `23:00` *(Versão Atual)*
- **Prompt-chave:**
  - Integrar "Minhas Candidaturas" à conta Google real (Gmail + Agenda) para detectar convites de entrevista enviados por recrutadores, com **aprovação humana em 1 clique** (nunca mover etapa ou agendar sozinho) e automação diária do Antigravity às `23:00`.
- **Estado entregue & verificado:**
  - **Motor determinístico (`src/core/interviewSyncEngine.ts` + `interviewSyncEngine.test.ts`, `0` tokens):** filtro estrito de falsos positivos (rejeições PT/EN, alertas de vagas, confirmações simples, recibos `[VagaPilot Tracking]`), extração de data/hora (ISO, `DD/MM às HHhMM`, "10 de dezembro às 14h", "Dec 12 at 2:30 PM", "amanhã às 9h30"), links Meet/Zoom/Teams/Calendly, casamento com empresas/recrutadores rastreados e supressão permanente de e-mails ignorados (`94.92%` LCOV).
  - **BFF + CLI (`server.ts` `/api/interviews/*`, `scripts/ingest-interview-emails.ts`, `npm run interviews:ingest`):** persistência em `data/interview-suggestions.json` (Git-ignored), funciona mesmo com `localhost:3000` fechado.
  - **Google Workspace no cliente (`src/core/googleWorkspaceService.ts`, `firebase.ts`):** escopos `gmail.readonly` + `calendar.events`, token só em memória, timeout de 15s, evento sem convidados (`sendUpdates=none`) e fallback com link pré-preenchido do Google Agenda.
  - **UI (`src/components/InterviewRadarPanel.tsx` em `JobTracker.tsx`, `App.tsx`):** card "Radar de Entrevistas" com "Verificar Gmail agora", data/hora editável, **Aprovar: Entrevista + Google Agenda** / **Só mover para Entrevista** / **Ignorar**, recuperação 1-clique "Conectar Google" em erros.
  - **Planejado para `v4.5.0`:** Triagem de **Posts Salvos do LinkedIn** via Side Panel (janela selecionável: 3 semanas e-mail / 3 meses DM, envio em lote com revisão) + seção "Posts do LinkedIn" em Vagas do Dia por busca pública.

---

## O Que Fazer Agora no Google Antigravity (Onde Paramos)

1. **Inicializar Git local:** `git init && git add . && git commit -m "chore: import VagaPilot v2.3 from AI Studio"` (a partir daqui, vincule cada nova feature/versão `v2.4+` ao hash do commit neste arquivo).
2. **Rodar `/init` no Antigravity:** o workflow `.agent/workflows/init.md` carregará automaticamente toda a arquitetura, ADRs, histórico e skills.
3. **Executar os 2 cenários que o AI Studio não conseguia simular nativamente:**
   - **Teste E2E real da Extensão Chrome (Side Panel real):** rodar Playwright com `chromium.launchPersistentContext(..., { args: ['--load-extension=./vagapilot-extension'] })` em modo headed local para testar a UI real do `chrome.sidePanel` trocando entre abas (Ashby `3y-health` → `infisical` → AssureSoft) e validar o preenchimento ao vivo pela extensão.
   - **Sincronização/Upload automatizado no Google Drive local (opcional):** se desejar automação headless local com credencial OAuth pessoal de desktop/CLI ou continuar usando o botão 1-clique na aba **QA & Drive**.
