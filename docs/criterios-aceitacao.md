# Critérios de Aceitação — VagaPilot

> **Como o agente (ou revisor humano) sabe que uma entrega está pronta:** todos os cenários abaixo aplicáveis à mudança precisam passar antes do commit/merge.

---

## 1. Match Analysis Exaustivo & Honesto

```gherkin
Cenário: Extração 1-para-1 em vaga real (Gupy / Greenhouse) sem vazamento de CV
  Dado que o usuário possui um currículo ativo carregado
  Quando solicita análise de match em uma vaga com requisitos e diferenciais explícitos
  Então o sistema executa Deep Audit paralelo (gemini-4-hydrogen) por padrão
  E extrai todas as habilidades, requisitos e responsabilidades presentes na vaga
  E nunca copia habilidades do currículo que não existam na descrição da vaga
  E calcula as porcentagens deterministicamente em TypeScript (35% / 45% / 20%)

Cenário: Revisita de vaga já auditada usa cache quente
  Dado que a mesma combinação (vaga + currículo + idioma) já foi auditada nos últimos 7 dias
  Quando o usuário abre a vaga novamente sem forçar refresh
  Então o resultado é retornado do cache em menos de 100ms consumindo 0 tokens Gemini
```

## 2. Idempotência & Trava de Concorrência (Clean-Room QA)

```gherkin
Cenário: Cliques repetidos em Auditoria Profunda não duplicam chamadas
  Dado que o usuário está no CopilotDrawer ou no Chrome Side Panel
  Quando clica 5 vezes rapidamente no botão de Auditoria Profunda / Re-auditar
  Então o botão fica desabilitado imediatamente após o primeiro clique
  E exatamente 1 única requisição é enviada para /api/ai/match
```

## 3. Autofill Seguro (Human-in-the-Loop)

```gherkin
Cenário: Preenchimento inteligente sem auto-submit e com proteção anti-honeypot
  Dado uma página de candidatura ATS com inputs, selects/React-Select, upload de CV e campo honeypot oculto
  Quando o usuário clica em "Preencher para mim!"
  Então os campos compatíveis são preenchidos e destacados em verde
  E o PDF do currículo é anexado apenas ao campo de currículo (nunca foto ou carta)
  E campos honeypot (ex.: "Leave this field blank") permanecem intactos
  E o formulário NUNCA é submetido automaticamente sem ação do usuário
```

## 4. Segurança de Servidor, SSRF & Privacidade LGPD

```gherkin
Cenário: Proteção fail-closed de API em produção
  Dado que o servidor roda com NODE_ENV=production sem ALLOWED_USER_EMAILS nem APP_ACCESS_TOKEN
  Quando um cliente chama GET /api/metrics ou POST /api/ai/match
  Então o servidor responde HTTP 503 recusando o acesso
  E GET /api/health continua respondendo HTTP 200
  E rotas /api/qa/* e /api/autopilot/* retornam HTTP 404 JSON

Cenário: SPA autenticada pelo Firebase ID token em produção
  Dado que o servidor roda com NODE_ENV=production e ALLOWED_USER_EMAILS=owner@example.com
  Quando a SPA logada como owner@example.com chama /api/*
  Então a requisição leva "Authorization: Bearer <Firebase ID token>" e o servidor responde normalmente
  E sem token o servidor responde HTTP 401; token de outra conta responde HTTP 403
  E token com assinatura, audiência, emissor ou validade inválidos responde HTTP 401

Cenário: Rate limit não é burlado por X-Forwarded-For forjado
  Dado que o servidor roda sem TRUST_PROXY
  Quando um cliente envia mais de 60 req/min variando o cabeçalho X-Forwarded-For
  Então o servidor responde HTTP 429 (o IP real do socket é usado)

Cenário: Host/Origin restritos a loopback + ALLOWED_HOSTS
  Dado que ALLOWED_HOSTS=vagapilot-abc.a.run.app
  Quando uma requisição chega com Host ou Origin "attacker.a.run.app"
  Então o servidor responde HTTP 403

Cenário: Bloqueio de SSRF por IP literal e por alias DNS
  Dado um payload contendo "http://127.0.0.1/admin", "http://169.254.169.254/" ou "http://localtest.me/"
  Quando enviado para /api/ai/fetch-job-url ou /api/ai/linkedin-email-draft
  Então o servidor bloqueia a requisição com HTTP 400 antes de abrir conexão externa

Cenário: Redação LGPD de CPF/RG
  Dado que a opção de redação LGPD está ativa
  Quando um currículo contendo CPF ou RG é enviado para qualquer endpoint de IA
  Então os documentos são substituídos por marcadores redigidos antes de sair do servidor
```

## 5. Escudo Anti-Scam & Candidatura por E-mail

```gherkin
Cenário: Detecção de golpe internacional
  Dado uma vaga exigindo entrevista apenas via Telegram e taxa adiantada de equipamento
  Quando avaliada pelo detector Anti-Scam
  Então recebe veredito "high_risk" e fica sinalizada/filtrada antes da candidatura

Cenário: Envio por Gmail exige confirmação explícita
  Dado um rascunho de candidatura por e-mail pronto com PDF anexado
  Quando o usuário clica em enviar pelo Gmail
  Então o sistema abre o modal de confirmação mostrando destinatário, assunto e anexo antes de chamar a API do Gmail
```

## 6. Experiência, Mobile & Acessibilidade (WCAG 2.2 AA)

```gherkin
Cenário: Sessão autenticada sem flash de onboarding
  Dado um usuário já autenticado no Google no localhost:3000
  Quando recarrega a página
  Então vê apenas o splash de restauração enquanto a sessão hidrata e entra direto na área logada

Cenário: Navegação responsiva e por teclado
  Dado o Web App aberto em viewport Desktop (1366x900) e Mobile (390x844)
  Quando o usuário alterna entre abas e controles usando apenas o teclado
  Então o foco permanece visível em todos os elementos interativos
  E não ocorre overflow horizontal nem erro 5xx ou console error
```

## 7. Fila Expressa Assistida v4.0 & Zero-Dead-End UX

```gherkin
Cenário: Roteamento inteligente anti-bot e pitch pré-computado zero-invenção (<5ms)
  Dado um lote de vagas contendo portais com verificação humana (Ashby/Greenhouse/Gupy) e vagas com e-mail direto
  Quando o usuário aciona "Preparar Fila Expressa" (/api/express-queue/prepare)
  Então os portais protegidos recebem rota "assisted_sidepanel" e e-mails diretos recebem "direct_email"
  E o pitch pré-computado menciona apenas habilidades comprovadamente presentes no currículo ativo (zero alucinação)
  E a fila sincroniza automaticamente via bridge.js com o Chrome Side Panel v4.0.0

Cenário: Zero-Dead-End Recovery em paradas por verificação humana
  Dado uma vaga que pausou em "needs_human_captcha" ou erro externo
  Quando exibida na tela de resultados ou alertas
Cenário: Radar Matinal (Vagas do Dia) deduplicado e persistente entre execuções
  Dado uma varredura matinal (npm run harvest:daily ou POST /api/recommendations/refresh) com janela de 48h
  Quando o usuário ignora uma vaga no Modo Foco (←) ou Modo Lista
  Então a chave canônica da vaga é salva em dismissedKeys e nunca mais reaparece nas manhãs seguintes
  E quando o usuário curte uma vaga (→), ela é promovida automaticamente para a Fila Expressa Assistida sincronizada com o Side Panel

Cenário: Radar de Entrevistas exige aprovação humana antes de mover etapa ou agendar (v4.4.0)
  Dado um e-mail real de recrutador com convite de entrevista, data/hora e link do Google Meet
  Quando a varredura do Gmail (manual ou automação das 23:00) é executada
  Então um card pendente aparece em "Minhas Candidaturas" com empresa, assunto, data/hora editável e link da reunião
  E nenhuma candidatura muda de etapa e nenhum evento é criado até o usuário clicar em "Aprovar"
  E rejeições, alertas de vagas, confirmações simples e recibos "[VagaPilot Tracking]" nunca geram cards
  E ao clicar em "Ignorar" o e-mail é suprimido permanentemente nas próximas varreduras
  E ao aprovar com Agenda o evento é criado sem convidados ou, sem permissão OAuth, abre o Google Agenda pré-preenchido
```

## 8. Diário da Candidatura & Perfil de Candidatura (v4.5.3)
- **Dado** que registrei uma vaga em Minhas Candidaturas com o Diário preenchido (texto `P:`/`R:` ou JSON), **quando** abro o detalhe da vaga, **então** vejo cada pergunta com a resposta enviada, a apresentação, as habilidades destacadas e o link da candidatura.
- **Dado** que edito as Notas de uma vaga com Diário, **então** o Diário continua intacto (teste `applicationJournal.test.ts`).
- **Dado** que preenchi Remuneração atual = `8500`, Faixa = `9000-11000` e Motivações = `Crescimento profissional, ...`, **quando** o autofill encontra "Qual a sua última / atual remuneração?", "Qual a sua expectativa salarial?" e "fatores que influenciaram a candidatura", **então** responde `R$ 8.500,00 por mês`, `Entre R$ 9.000,00 e R$ 11.000,00 por mês` e a opção "Crescimento profissional" (teste em `autofillEngine.test.ts`).
- **Dado** que a frota `agents:all` roda, **então** `data/express-queue.json` do usuário não recebe dados sintéticos (`dryRun`).

