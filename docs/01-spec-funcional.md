# Especificação Funcional — VagaPilot

> **Escopo:** O que o VagaPilot precisa fazer do ponto de vista de produto, regras de negócio, fluxos e exceções.
> **Referência técnica:** [02-spec-tecnica.md](./02-spec-tecnica.md) · **Critérios de aceitação:** [criterios-aceitacao.md](./criterios-aceitacao.md)

## Funcionalidades
- **Análise de Match 1-para-1 Calibrada (`v4.2.0` — Web App & Chrome Side Panel):** extrai verbatim `100%` dos bullets via HTML/JSON-LD (`0` tokens no `fetch-job-url` + seletores dedicados por portal no Side Panel), avalia skills em 3 níveis (`strong` / `partial` / `missing` distinguindo experiência prática em projetos vs. menção só em tags), classifica criticidade em 3 níveis (`Crítico 2.0x` · `Importante 1.5x` · `Desejável 1.0x`), conta apenas `Excelente + Bom` no numerador `X/Y`, previne auto-contradição entre chamadas paralelas com regra anti-inferência e oferece fallback determinístico local `<10ms` em picos `429/503`.
- **Caçador de Vagas Reais + Escudo Anti-Scam:** coleta vagas ativas em APIs oficiais de ATS (Greenhouse, Ashby, Lever, Workable, Gupy, Remotive, Jobicy) + LinkedIn orgânico (≤7 dias), classifica risco de golpe (`0–100`) e filtra elegibilidade Brasil/LATAM.
- **Preenchimento Inteligente (Human-in-the-Loop):** preenche inputs, `<select>`, React-Select/ARIA comboboxes, upload de PDF via `DataTransfer` e repeaters dinâmicos de Formação/Experiência (`+ Add`), destacando campos em verde sem nunca clicar em *Submit* sem ação do usuário.
- **Vagas do Dia / Radar Matinal (`v4.1.0` + Antigravity Automation `07:00`):** crawler determinístico (`npm run harvest:daily`, `0` tokens Gemini) agendado para 07:00 (`America/Fortaleza`) que varre vagas frescas (`48h` com fallback recente), suprime permanentemente vagas ignoradas/já aplicadas em `data/daily-recommendations.json` e alimenta uma tela híbrida (**Modo Foco estilo Tinder** com atalhos `←` / `→` / `S` / `Z` + **Modo Lista Rápida**) conectada em 1 clique à Fila Expressa Assistida.
- **Fila Expressa Assistida v4.x (`Smart Channel Routing + 1-Click Side Panel`):** pré-computa em `<5ms` o match de stack e pitches honestos (*truth-locked*) para múltiplas vagas selecionadas, classifica o canal ótimo (`direct_email`, `assisted_sidepanel` para Ashby/Greenhouse/Gupy/Workday/LinkedIn com verificação humana, ou `auto_eligible`), sincroniza em `0ms` via `bridge.js` (`vp_express_queue`) com o Chrome Side Panel `v4.1.0` (~8s por candidatura na sessão real do usuário) e oferece promoção em 1 clique a partir de paradas `needs_human_captcha` / `failed`.
- **Candidatura por E-mail (LinkedIn → Gmail):** extrai e-mail do recrutador, verifica Anti-Scam, gera currículo adaptado honesto (*truth-locked*) e envia via Gmail OAuth mediante modal de confirmação explícita.
- **Radar de Entrevistas (`v4.4.0`, Gmail → Minhas Candidaturas → Google Agenda):** varredura somente-leitura do Gmail (manual via **"Verificar Gmail agora"** ou automação Antigravity diária às `23:00 America/Fortaleza`) detecta convites reais de entrevista (descartando rejeições, alertas de vagas, confirmações simples e recibos `[VagaPilot Tracking]`), extrai data/hora PT-BR/EN e links Meet/Zoom/Teams/Calendly e mostra cards pendentes em **Minhas Candidaturas**. Nada é movido ou agendado sem aprovação: **Aprovar (Entrevista + Google Agenda)**, **Só mover para Entrevista** ou **Ignorar** (suprimido para sempre). O evento é criado sem convidados (`sendUpdates=none`) e, sem OAuth, abre um link pré-preenchido do Google Agenda (zero beco sem saída).
- **Gestão de Currículos & Candidaturas:** galeria multi-CV com parser ATS/PDF, reescrita honesta, cartas curtas humanas (95–135 palavras), Kanban/Tabela de candidaturas e monitor de orçamento de tokens (Diário / Semanal / Mensal).

## Regras de negócio
- **R1 — Honestidade Absoluta (Zero Invenção):** nunca inventar habilidades, experiências ou empresas ausentes do CV ativo, nem vazar skills do CV para dentro da lista de requisitos da vaga.
- **R2 — Scoring 100% Determinístico:** a IA extrai evidências estruturadas (4 níveis: `excellent`, `good`, `fair`, `missing`), mas todo cálculo de porcentagem e veredito acontece em TypeScript (`src/core/scoring.ts`).
- **R3 — Human-in-the-Loop & Respeito a CAPTCHAs:** a extensão e o modo `dry_run` nunca submetem formulários automaticamente; em `auto_submit` armado pelo usuário, qualquer CAPTCHA pausa a vaga em `needs_human_captcha` (nunca tenta burlar).
- **R4 — Privacidade LGPD First:** redação automática opcional de CPF/RG antes do envio ao Gemini; tokens OAuth (Gmail/Drive) existem apenas em memória; `GEMINI_API_KEY` nunca sai do servidor.
- **R5 — Idempotência de Auditoria:** múltiplos cliques rápidos em *Analisar / Auditoria Profunda* devem travar o botão e coalescer em 1 única chamada (4 camadas: UI, Extensão, Service Worker, Servidor).
- **R7 — Rastreabilidade do que foi enviado (v4.5.3):** toda candidatura registrada guarda o que foi enviado (respostas, apresentação, habilidades destacadas, id da candidatura) no Diário da candidatura, e a tela de detalhe exibe isso para revisão. Perguntas recorrentes (remuneração atual, pretensão, motivação) vêm do Perfil de candidatura; o usuário não deve precisar informar duas vezes.
- **R6 — Isolamento da Extensão por Contexto:** o Side Panel nunca ativa em `localhost`, `127.0.0.1`, WhatsApp, Gmail ou sites que não sejam páginas de vaga.

## Perfis e permissões
| Perfil / Modo | Match & Autofill | Salvar no Tracker | Gmail / Drive OAuth | Autopilot & Rotas `/api/*` | Rotas `/api/qa/*` |
| --- | --- | --- | --- | --- | --- |
| **Usuário Local (`127.0.0.1`, dev)** | sim | localStorage + Firestore (se logado) | sim (com confirmação explícita) | sim | sim (`?dev=1`) |
| **Usuário Autenticado (Produção / Docker)** | sim (login Google; ID token Firebase verificado no servidor, conta em `ALLOWED_USER_EMAILS`) | Firestore isolado por `ownerUid` | sim (com confirmação explícita) | sim (ID token ou `APP_ACCESS_TOKEN` de cliente máquina) | desabilitado (`404`) |
| **Visitante Não Autenticado (Produção)** | não (`401`/`503`) | não (`default-deny` Firestore) | não | bloqueado (`401`/`503`) | desabilitado (`404`) |

## Fluxos principais
1. **Análise & Candidatura via Extensão Chrome:** Usuário abre vaga real → Side Panel detecta URL/DOM completo → Deep Audit (`gemini-4-hydrogen` ou cache 7d) exibe score + lacunas → usuário aciona *Salvar vaga* / *Carta* / *Reescrever CV* / *Preencher para mim!* → revisa campos verdes → envia manualmente.
2. **Descoberta & Triagem no Web App:** Usuário autentica no Google (sem flash de onboarding) → importa CV em PDF → busca vagas no Caçador Multi-ATS ou LinkedIn ≤7d → filtra `Verificada` + elegível Brasil/LATAM → analisa fit ou envia para fila de candidatura/e-mail.
3. **Candidatura por E-mail:** Usuário cola post do LinkedIn → sistema extrai e-mail + checa Anti-Scam + redige corpo conciso + anexa PDF → usuário confirma no modal → envia pelo Gmail.
4. **Fila Expressa Assistida (`v4.0.0`):** Usuário seleciona N vagas em *Explorar Vagas* (ou promove bloqueios `needs_human_captcha`) → clica *Preparar Fila Expressa* → motor pré-computa canais + pitches zero-invenção → sincroniza com `chrome.storage.local.vp_express_queue` → no Side Panel `v4.0.0`, usuário autofilla, copia pitch (`0s`) e avança (`✓ Aplicada + Próxima →`) salvando no Tracker.

## Validações
- URLs externas validadas léxica e via resolução DNS (`validatePublicJobUrlWithDns`) bloqueando protocolos não-HTTP(S), credenciais embutidas, loopback, RFC1918, CGNAT e metadata cloud (`169.254.169.254`).
- E-mails de recrutador validados contra CRLF header injection; anexos sanitizados contra path traversal.
- Salário em modo `Auto` calibrado por senioridade/mercado (nunca divide placeholders antigos cegamente); URLs de perfil rejeitam palavras literais como `"LinkedIn"`.
- Campos honeypot ocultos (ex.: `#edit-url` *"Leave this field blank"*) são sempre ignorados.

## Estados de uma vaga no Tracker
`Bookmarked` > `Applied` > `Interview` > `Offer` | `Closed`

## Estados de execução do Autopilot
`queued` > `running` > `filled_dry_run` | `submitted` | `needs_human_captcha` | `failed` | `skipped_duplicate`

## Exceções
- **Página de vaga com login/bloqueio de bot:** retorna HTTP `422` orientando colar a descrição manualmente.
- **Timeout/503 na API Gemini:** `AbortSignal.timeout(35s)` por chamada + retry com backoff, cadeia de failover em 4 modelos (`gemini-4-hydrogen` → `gemini-3.1-flash-lite` → `gemini-2.5-flash` → `gemini-2.5-flash-lite`) e parser determinístico local (`parseResumeLocally` em `<15ms`) com mensagens amigáveis em PT-BR e zero dead-end UX.
- **Produção sem `ALLOWED_USER_EMAILS` nem `APP_ACCESS_TOKEN`:** servidor falha fechado (`503`) em todas as rotas `/api/*` exceto `/api/health`. O Piloto Automático Playwright (`/api/autopilot/*`) existe só em desenvolvimento local.
- **Rate limit atingido:** retorna HTTP `429` informando o teto por minuto.

## Critérios de aceitação
Ver [criterios-aceitacao.md](./criterios-aceitacao.md).
