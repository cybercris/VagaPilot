# Especificação Técnica — VagaPilot

> **Escopo:** Como o VagaPilot é arquitetado, persistido, protegido e implantado.
> **Arquitetura detalhada & ADRs (`ADR-001` a `ADR-022`):** ver [SDD_VAGAPILOT.md](./SDD_VAGAPILOT.md) (não duplicar diagramas aqui).

## Arquitetura
- **Frontend SPA / PWA:** React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + `vite-plugin-pwa` (com `manualChunks` separando `vendor-react`, `vendor-firebase`, `vendor-pdf` e `vendor-ui`).
- **Backend BFF:** Express (`server.ts`, compilado para produção via `esbuild` em `dist/server.mjs` e executado com `node dist/server.mjs`).
- **Extensão Chrome MV3:** Side Panel nativo sem `<iframe>` gerado por `src/core/chromeExtensionBuilder.ts` + `src/core/chromeExtensionSidepanel.ts` (`npm run build:extension` → `vagapilot-extension/`).
- **Motores de IA:** `@google/genai` com `gemini-4-hydrogen` (Deep Audit paralelo 3 vias padrão em `/api/ai/match`) e `gemini-3.1-flash-lite` (demais fluxos rápidos e failover).
- **Deploy:** Docker multi-stage (`node:24-alpine`, `USER node` non-root, `CMD ["node", "dist/server.mjs"]`) pronto para Cloud Run ou VPS Linux; ambiente local ligado em `127.0.0.1:3000`.

## Módulos principais
- `server.ts` — BFF Express, middlewares de segurança, proxy Gemini, cache de match, rate limit e telemetria.
- `src/core/` — Lógica de negócio pura e testada (`scoring.ts`, `jobPageExtractor.ts`, `autofillEngine.ts`, `expressQueueEngine.ts`, `dailyRadarEngine.ts`, `liveAgentsEngine.ts`, `atsParser.ts`, `piiSanitizer.ts`, `urlUtils.ts`, `serverSsrf.ts`, `scamDetector.ts`, `gmailService.ts`, `liveJobHarvester.ts`, `linkedinOrganicHunter.ts`, `tokenTracker.ts`, `autopilotRunner.ts`, `chromeExtension*.ts`).
- `src/core/postSignals.ts` + `src/core/salaryBands.ts` — sinais 0-token de posts colados: salário declarado vs. faixas de mercado (PJ > CLT) e resumo dos comentários (crítica salarial / alerta / elogio). Faixas compartilhadas com o estimador de salário do autofill.
- `src/core/applicationJournal.ts` (v4.5.3) — Diário da candidatura: pergunta/resposta, apresentação, habilidades destacadas, id/link da candidatura no ATS. Persistido como bloco delimitado (`<<<VAGAPILOT_JOURNAL v1>>>` … `<<<END_VAGAPILOT_JOURNAL>>>`) dentro de `TrackedJob.notes`, para funcionar com as regras do Firestore já publicadas (que só aceitam chaves fixas). Aceita texto (`P:`/`R:`) ou JSON vindo de um agente (Claude in Chrome). Próximo passo: campo próprio `journal` + regra no `firestore.rules` quando houver deploy de regras.
- **Perfil de candidatura (v4.5.3):** `UserSettings.currentSalaryBrlMonthly`, `expectedSalaryRangeBrl`, `applicationMotivations` — salvos só no dispositivo (`localStorage`); o `subscribeUserSettings` faz merge para não apagá-los. Usados por `runHeuristicAutofill` (remuneração atual, faixa de pretensão, motivação) antes da regra de textarea → IA. A extensão ainda não lê esses campos.
- **QA sem efeito colateral (v4.5.3):** `POST /api/express-queue/prepare` aceita `dryRun: true` (não grava `data/express-queue.json`); a sonda Clean-Room usa isso.
- **Extensão — modo seguro do LinkedIn (v4.5.2):** nenhum script, rolagem, clique ou autofill em `linkedin.com`; todo `chrome.scripting.executeScript` passa por `safeExecuteScript`. Conteúdo do LinkedIn entra só por copiar e colar.
- `src/components/` — Workspaces React (`CopilotDrawer`, `ExploreJobs`, `LinkedInEmailApply`, `ResumeStudio`, `JobTracker`, `TokenUsageWidget`, `OnboardingGate`).
- `scripts/` — Frota multi-agente (`agents-orchestrator.mjs`, `security-agent.mjs`, `dep-guardian-agent.mjs`, `qa-cleanroom-agent.mjs`, `test-coverage-gate.mjs`).
- `mcp/` — Servidor MCP local (`vagapilot-mcp-server.ts`).

## Persistência e Dados
- **Cloud Firestore (`firestore.rules`):** `users/{uid}`, `resumes/{id}`, `trackedJobs/{id}`, `interviewReports/{id}` — `default-deny`, `email_verified`, isolamento por `ownerUid`, `hasOnly`/`hasAll` e `serverUpdatedAt == request.time`.
- **Estado Local do Navegador / Extensão:** `localStorage` (`vagapilot_v1_*`, incluindo `vagapilot_v1_express_queue`) e `chrome.storage.local` (`vp_scan_cache_v5`, `vp_express_queue`, `vp_resumes`, `vp_settings`, `vp_locale`).
- **Cache/Telemetria em Disco (`data/`, ignorado no Git):** `data/match-cache.json` (TTL 7 dias, chave SHA-256 `hydrogen-v8::`), `data/token-usage.json` (cotas Diária/Semanal/Mensal), `data/autopilot-history.json`, `data/express-queue.json`, `data/daily-recommendations.json` e `data/interview-suggestions.json` (Radar de Entrevistas v4.4.0).

## APIs (resumo)
- `GET  /api/health` — status do servidor e modelos ativos (única rota pública sem token em produção).
- `POST /api/ai/match` — Deep Audit paralelo 3 vias (`gemini-4-hydrogen` padrão; `mode: 'fast'` opcional) + coalescência `INFLIGHT_MATCHES`.
- `POST /api/ai/autofill | cover-letter | tailor-resume-honest | parse-resume | fetch-job-url | linkedin-email-draft | chat`
- `POST /api/jobs/harvest` & `POST /api/jobs/linkedin-organic` — coleta multi-ATS paginada + radar LinkedIn ≤7d.
- `POST /api/autopilot/run | stop` & `GET /api/autopilot/status` — automação Playwright controlada com verificação pós-envio honesta.
- `POST /api/express-queue/prepare | advance` & `GET /api/express-queue/current` — Fila Expressa Assistida v4.x (roteamento inteligente de canal + pré-cálculo `<5ms` zero-invenção).
- `GET  /api/recommendations/daily` & `POST /api/recommendations/refresh | load-more | action | sync-profile` — Radar Matinal (`Vagas do Dia`, `0` tokens). Ranking determinístico em `src/core/radarRanking.ts`: relevância = área + trava de stack principal (experiência > lista de skills) + requisitos cobertos (amostra mínima) + senioridade; a data só desempata. Duas faixas (`cv_fit` / `adjacent`, ex.: IA/LLM), vagas `off_stack` ocultadas e contadas. `load-more` pagina o feed (`feedCursor`). `GET daily` devolve o `thermometer` (contagens 7/30 dias por área a partir de `marketObservations`, que nunca vão para o cliente). Coleta compartilhada servidor/crawler em `src/core/dailyRadarHarvest.ts`.
- `GET  /api/linkedin/posts` & `POST /api/linkedin/posts/triage | dismiss` — triagem de posts de vaga do LinkedIn (`0` tokens, `src/core/linkedinPostTriage.ts`): balde por canal (e-mail, incluindo `[at]`/`[dot]`; formulário/ATS; DM; revisar), janelas de data, deduplicação contra o tracker, rascunho de DM só com o headline do CV. Origem: aba do próprio usuário via Side Panel (busca de conteúdo ou salvos, só após clique), busca pública das 07:00 ou texto colado. Store `data/linkedin-posts.json`. Nunca envia e-mail/DM sozinho.
- `POST /api/interviews/from-conversation` — uma conversa do LinkedIn (colada no painel ou lida da aba aberta pelo Side Panel, só após clique) vira sugestão de entrevista. Parser determinístico `src/core/linkedinConversation.ts` (`0` tokens): datas relativas ancoradas na data da mensagem que propôs o horário, hunter/consultoria separados da empresa contratante (`TrackedJob.recruiterName/recruiterAgency/viaHunter`). Nada é enviado ao recrutador.
- `GET  /api/interviews/suggestions` & `POST /api/interviews/sync-tracker | ingest | decide` — Radar de Entrevistas v4.4.0 (classificador determinístico `src/core/interviewSyncEngine.ts`, `0` tokens; ingestão standalone `npm run interviews:ingest` para a Automation `23:00`). Gmail/Agenda no cliente via `src/core/googleWorkspaceService.ts` (escopos `gmail.readonly` + `calendar.events`, token só em memória, `AbortSignal.timeout(15s)`, eventos sem convidados).
- `GET  /api/agents/stream` & `POST /api/agents/live-inspect` — HUD de QA + UX em tempo real (`?qa-live=1`).
- `GET  /api/tokens/usage` & `POST /api/tokens/budget` — telemetria e cotas de tokens. O campo `claude` traz o orçamento mensal do Claude (`monthUsd`, `capUsd`, `capReached`, `cacheReadTokens`); `budget` aceita `claudeMonthlyCapUsd` (0–500).
- Provedor Claude opcional (`src/core/llm/`): com `LLM_PROVIDER_MATCH=claude` e credencial no servidor (`ant auth login` ou `ANTHROPIC_API_KEY`), o Deep Audit de `/api/ai/match` usa `claude-sonnet-5-5` (JSON estruturado, prefixo do CV em cache). Teto mensal em USD (`CLAUDE_MONTHLY_USD_CAP`, padrão 5); ao atingir o teto ou em erro, volta para o Gemini. `modelUsed` indica quem respondeu, inclusive em resultados do cache.
- Escolha de IA por função (v4.5.1): o card de orçamento salva em `data/llm-preferences.json` qual provedor roda a Auditoria profunda e a busca na web (Gemini com Google grounding ou Claude com `web_search_20260209`), e se uma falha por cota/timeout tenta o outro (`autoFallback`, padrão ligado). `POST /api/tokens/budget` aceita `providers`. A busca via Claude (`src/core/llm/webSearchRouting.ts`) só aceita links que vieram dos resultados da própria busca, decodifica a data real dos posts do LinkedIn pelo id da atividade (`linkedInActivityDate`) e cobra US$ 0,01 por pesquisa + tokens no mesmo teto mensal. Rotas: `/api/ai/explore-jobs`, `/api/jobs/linkedin-organic` e o passo de posts do crawler das 07:00 (1 consulta, até 3 pesquisas).
- `GET  /api/metrics` — métricas operacionais zero-PII.
- `GET/POST /api/qa/*` — disponível apenas fora de `NODE_ENV=production`.

## Autenticação e autorização
- **Web/Cloud:** Firebase Auth (Google Sign-In) + Firestore Rules estritas por `ownerUid`.
- **API em Produção / Non-Loopback (`src/core/apiAccessGuard.ts`):** a SPA envia o **Firebase ID token** do usuário logado (`src/core/apiAuthFetch.ts`, `Authorization: Bearer`); o servidor verifica RS256 contra o JWKS público do Google (`aud`/`iss` = projeto Firebase, `exp`/`iat`, `email_verified`) e exige conta em `ALLOWED_USER_EMAILS` (`*` = qualquer conta verificada). `APP_ACCESS_TOKEN` (`timingSafeEqual`) continua opcional para clientes máquina (CLI/MCP/extensão) e nunca vai para o bundle. Fail-closed (`503`) se nenhum dos dois estiver configurado em `NODE_ENV=production` ou `HOST != loopback`.
- **OAuth Google Workspace (`gmail.send`, `drive.file`):** tokens client-side apenas em memória + modal de confirmação antes de cada escrita.

## Padrões de Engenharia
- Toda regra de cálculo, sanitização, detecção de golpes e validação SSRF vive em `src/core/` (nunca dentro de componente React).
- Inputs externos (descrições de vagas, posts) sempre encapsulados em `<UNTRUSTED_JOB_POSTING>` (OWASP LLM01) com `AbortSignal.timeout(...)` explícito.
- Erros de API padronizados em `{ error: string }` com status HTTP semântico (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `503`).
- Scripts Node invocam sub-CLIs com `spawnSync(process.execPath, [cli, ...], { shell: false })` (zero `shell: true`, zero `eval()`).

## Performance e segurança
- **Headers defensivos:** `x-powered-by` desabilitado, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP: same-origin-allow-popups`.
- **Defesa de rede:** bind padrão `127.0.0.1`, allowlist de `Host` (DNS rebinding), guarda CSRF (`Sec-Fetch-Site` + `Origin`), pin de extensão via `ALLOWED_EXTENSION_IDS`, `trust proxy` só com `TRUST_PROXY` explícito (senão `X-Forwarded-For` forjado burlaria o limite por IP), Host/Origin limitados a loopback + `ALLOWED_HOSTS` exatos (sem curinga `*.run.app`), HSTS em produção e rate limit deslizante em `/api/ai`, `/api/jobs` e `/api/autopilot`.
- **SSRF:** validação léxica + resolução DNS real (`validatePublicJobUrlWithDns`) em URLs iniciais e em cada redirect.
- **CI/CD & Cadeia de Suprimentos:** Branch `main` protegida por Ruleset exigindo `Parallel Multi-Agent Gate`, `Test Coverage Gate (LCOV >= 75%)`, `CodeQL` (`security-extended` + `security-and-quality`) e Dependabot semanal.
