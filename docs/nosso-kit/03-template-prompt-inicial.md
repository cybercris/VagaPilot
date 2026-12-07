# 03 — Template de Prompt Inicial ("Do Zero à Produção Real")

Copie, preencha os blocos entre `[colchetes]` e cole no primeiro prompt do próximo projeto.

---

```markdown
Quero construir [NOME DO PRODUTO]: [DESCREVER EM 2 FRASES O PROBLEMA E O USUÁRIO FINAL].

Antes de escrever código, siga estas regras de engenharia e produto:

1. **Especificação Enxuta (Camada Canônica em `docs/`):**
   - Crie `docs/01-spec-funcional.md`, `docs/02-spec-tecnica.md`, `docs/03-design-system.md`, `docs/04-prd.md`, `docs/criterios-aceitacao.md`, `docs/README.md` e `AGENTS.md` na raiz.
   - Mantenha a v1.0 enxuta: apenas [LISTAR 3–4 MÓDULOS PRINCIPAIS]. Qualquer tela de debug/admin fica escondida atrás de `?dev=1`.
   - Zero dados fictícios no primeiro acesso: onboarding limpo em 1 passo e suporte a [PT-BR / EN].

2. **Execução Real & Live Browser First (Sem Simulação):**
   - Não construa suítes de QA baseadas apenas em mocks quando o fluxo envolve UI ou sites reais.
   - Após implementar cada fluxo principal, **abra a aplicação no Live Browser (navegador ao vivo do agente)**, use como um usuário real (com dados reais), inspecione os prints e corrija bugs funcionais (QA) e atritos visuais/de fluxo (UX) na mesma rodada.
   - Toda ação crítica (envio, salvamento, integração) deve verificar confirmação real antes de marcar sucesso. Nunca tente burlar CAPTCHAs ou proteções anti-bot.

3. **Guardrails de IA / LLM (se aplicável):**
   - Use `AbortSignal.timeout(...)`, deduplicação contra duplo clique (UI + backend), failover automático em `429`/`503`/`quota` para modelo leve e cache para análises repetidas.
   - Isole entradas externas não confiáveis em tags `<UNTRUSTED_...>` e nunca invente dados ausentes.

4. **Segurança, Infra & Qualidade desde o Dia 1:**
   - Autenticação fail-closed em produção nas rotas `/api/*` privadas, guarda SSRF com resolução DNS (`dns.lookup` em URL + redirects), headers de segurança HTTP e zero segredos no repositório.
   - TypeScript limpo (`tsc --noEmit`), testes unitários determinísticos com cobertura LCOV `>= 75%`, build de servidor pré-empacotado (`dist/server.mjs`) e `Dockerfile` non-root (`USER node`).
   - Se o ambiente for Windows PowerShell 5.1, use `npm.cmd` e `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` (nunca `&&`), e `shell: false` em `spawnSync`.
   - Em alterações apenas de documentação/YAML/skills, pule suítes pesadas de E2E/QA para economizar tokens.

5. **Comunicação & Git:**
   - Raciocínio técnico, código, testes e specs técnicas em inglês (ou padrão do projeto); explicações, trade-offs e resumos para mim em **Português do Brasil (PT-BR)**.
   - Commits limpos e organizados por entrega verificada.

Comece auditando o ambiente/repositório atual e propondo a arquitetura + plano antes de codar.
```
