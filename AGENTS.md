# AGENTS.md — Guia Operacional para Agentes de IA no VagaPilot

> Compatível com **Google Antigravity**, **Claude Code**, **OpenAI Codex**, **Cursor** e **GitHub Copilot**.
> Complementa `GEMINI.md` e segue o padrão *"Do Prompt à Produção"* organizado em `docs/`.

## Antes de mexer no código
1. Leia [docs/04-prd.md](./docs/04-prd.md) e os documentos referenciados por ele ([01-spec-funcional.md](./docs/01-spec-funcional.md), [02-spec-tecnica.md](./docs/02-spec-tecnica.md), [03-design-system.md](./docs/03-design-system.md), [criterios-aceitacao.md](./docs/criterios-aceitacao.md)).
2. Respeite [docs/02-spec-tecnica.md](./docs/02-spec-tecnica.md) e as ADRs em [docs/SDD_VAGAPILOT.md](./docs/SDD_VAGAPILOT.md); não troque bibliotecas, provedores ou contratos sem alinhar antes.
3. Mantenha os tokens, estados e regras WCAG 2.2 AA de [docs/03-design-system.md](./docs/03-design-system.md).
4. **Comunicação bilíngue:** raciocínio técnico, código, testes e docs técnicas em **inglês** (ou PT-BR nos docs de produto); respostas e resumos ao usuário em **Português do Brasil (PT-BR)**.

## Como trabalhar
- Faça mudanças pequenas, cirúrgicas e focadas no problema real.
- Para regras de negócio, parsers, segurança ou scoring em `src/core/`, escreva ou atualize o teste determinístico **junto** (ou antes) da implementação.
- **Testes proporcionais ao escopo (economia de tokens):**
  - **Código real / feature / bugfix / refactor (`src/`, `server.ts`, extensão, scripts):** rode `npm run lint`, `npm run test:coverage`, `npm run build` e `npm run agents:all` (e `npm run build:extension` se mexer na extensão Chrome).
  - **Alterações somente de documentação, skills, regras ou YAML:** pule a frota pesada de QA para conservar tokens.
- Atualize a documentação viva (`docs/01..04`, `docs/SDD_VAGAPILOT.md`, `README.md`) no mesmo commit quando alterar comportamento, rotas ou arquitetura.

## Pronto quando
- Os cenários relevantes de [docs/criterios-aceitacao.md](./docs/criterios-aceitacao.md) passam.
- `tsc --noEmit`, testes unitários (`LCOV >= 75%`), `Security Guardian` (`0 CRITICAL / 0 HIGH`) e build (`client` + `dist/server.mjs`) estão verdes.
- Nenhum segredo (`.env*`) nem pasta gerada (`dist/`, `dev-dist/`, `data/`, `coverage/`, `vagapilot-extension/`) foi staged no Git.
- Diff limpo, explicado em PT-BR e pronto para commit/push.

## Nunca
- Apagar ou enfraquecer um teste para fazer o build passar.
- Inventar skills/experiências no CV ou vazar skills do CV para requisitos da vaga.
- Burlar CAPTCHAs, proteções anti-bot ou enviar formulários/e-mails sem confirmação do usuário.
- Introduzir `eval()`, `shell: true` em spawns de CLI ou rotas mutáveis abertas sem guarda em produção.
- Inventar regra de negócio ambígua: em caso de dúvida, pergunte antes de assumir.
