# PRD — VagaPilot v4.x (Copiloto Pessoal & Fila Expressa Assistida de Candidaturas Tech)

> Este PRD consolida e **REFERENCIA** as especificações do projeto sem duplicar conteúdo.

## Objetivo
Permitir que um engenheiro de software descubra vagas reais e confiáveis (Brasil + internacional remoto USD/EUR), avalie sua aderência real com extração 1-para-1 em segundos e preencha candidaturas ou envie e-mails para recrutadores com máxima qualidade, transparência de custo de IA e zero invenção no currículo.

## Requisitos Funcionais
- Funcionalidades, regras de negócio (`R1`–`R6`), perfis, fluxos e exceções: ver [01-spec-funcional.md](./01-spec-funcional.md).

## Requisitos Não Funcionais
- **Velocidade & Cache:** prévia local de stack em `0ms`; Deep Audit (`gemini-4-hydrogen` paralelo 3 vias) em cache persistente de 7 dias (`< 50ms` em revisitas, `0` tokens) e timeout explícito de `35s`/chamada em execuções frias.
- **Segurança & Privacidade:** fail-closed em produção (Firebase ID token verificado no servidor + `ALLOWED_USER_EMAILS`, ou `APP_ACCESS_TOKEN` para clientes máquina), defesa SSRF léxica + DNS (`validatePublicJobUrlWithDns`), LGPD PII redactor, Firestore `default-deny`, zero segredos no repositório e `CodeQL` + `Security Guardian` verdes (`0 CRITICAL / 0 HIGH`).
- **Qualidade & Cobertura:** `tsc --noEmit` limpo, cobertura LCOV `>= 75%` nos motores `src/core/`, e Clean-Room Black-Box QA `6/6` (incluindo `CR-OUTCOME-TRUTH` anti-falso-positivo e detector Zero-Dead-End UX) em mudanças de runtime.
- **Performance Front-end:** chunk principal SPA enxuto (`< 600 kB` / `~145 kB gzip`) via code-splitting de vendors e PWA funcional.
- **Acessibilidade & UX:** conformidade com [03-design-system.md](./03-design-system.md) (WCAG 2.2 AA, PT-BR/EN automático, zero overflow mobile).

## Critérios de Aceitação
- Todos os cenários de [criterios-aceitacao.md](./criterios-aceitacao.md) precisam passar para considerar uma entrega pronta.

## Dependências Externas
- **Google Gemini API** (`gemini-4-hydrogen` e `gemini-3.1-flash-lite`) via chave em `.env` ou BYOK (`X-Gemini-Api-Key`).
- **Firebase Auth & Cloud Firestore** para autenticação Google e sincronização na nuvem.
- **Google OAuth (`gmail.send`, `drive.file`)** opcional, client-side, sob demanda.
- **APIs públicas de ATS** (Greenhouse, Ashby, Lever, Workable, Gupy, Remotive, Jobicy) e Chromium/Playwright (apenas para Autopilot e QA local).

## Restrições
- Uso pessoal / self-hosted em primeiro lugar (publicação em lojas oficiais Chrome Web Store e multi-LLM open-source vivem em roadmap separado: [VAGAPILOT_OPENSOURCE_STRATEGY.md](./VAGAPILOT_OPENSOURCE_STRATEGY.md)).
- Nunca burlar CAPTCHAs, anti-bots ou controles de acesso de portais de vagas.
- Nunca auto-enviar formulários ou e-mails sem ação/confirmação explícita do usuário.

## Cenários Chave
- **Caminho feliz (Extensão):** abre vaga real na Gupy/Greenhouse → Deep Audit 1-para-1 automático → preenche formulário em verde → usuário revisa e envia.
- **Proteção contra duplo clique & corrida:** 5 cliques rápidos em *Auditoria Profunda* geram exatamente 1 requisição.
- **Defesa contra abuso/SSRF:** tentativa de buscar `http://localtest.me/` ou `169.254.169.254` é bloqueada com HTTP `400`; produção sem `ALLOWED_USER_EMAILS`/`APP_ACCESS_TOKEN` retorna `503`.
- **Proteção Anti-Scam:** vaga com taxa adiantada / entrevista só por Telegram recebe veredito `Alto Risco` e é barrada.
