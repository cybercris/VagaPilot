# Custos de IA — medição, roteamento de modelos e "como conseguir um emprego gastando menos tokens"

> Documento vivo. Medição de 2026-12-09. Regras reutilizáveis na skill global `ai-cost-model-routing`.

## 1. Onde o dinheiro (e o limite) foi parar

Há **duas contas diferentes**, e só uma aparece no painel da Anthropic Console:

| Fonte | O que mede | Números (até 2026-12-09) |
|---|---|---|
| **API Anthropic** (chave usada pelo VagaPilot) | chamadas do app ao Claude | US$ 0,65 de US$ 5 em créditos · 8 chamadas · ~160 mil tokens de entrada / 11 mil de saída → **~US$ 0,08 e ~20 mil tokens de entrada por chamada** |
| **API Gemini** (estimativa do próprio app, `data/token-usage.json`) | match, extração, Deep Audit, harvest | 5 dias · ~190 chamadas · ~730 mil tokens · ~US$ 0,87 estimados |
| **Plano Claude Pro** (Claude Code / Claude in Chrome) | sessões de desenvolvimento e de candidatura | uma única sessão longa no modelo mais forte chegou a ~330 mil tokens de contexto e consumiu **70% da janela de 5 h** e 27% do limite semanal |

**Leitura:** em dinheiro, o app está barato. O gasto que pesa é o **limite do plano consumido por sessões longas** do Claude Code. Cada turno reenvia o histórico inteiro, então os passos ficam cada vez mais caros.

### Por que cada chamada do Claude na API custou tanto
`data/llm-preferences.json` estava com `webSearch: "claude"`. A busca web do Claude injeta os resultados da pesquisa no contexto (~20 mil tokens por chamada).
**Ação tomada:** voltou para `webSearch: "gemini"` com `autoFallback: true`. O grounding do Gemini é usado primeiro, e o Claude só entra se o Gemini falhar (por exemplo, com erro 429).

## 2. Qual modelo usar em cada situação

| Tarefa | Escolha | Por quê |
|---|---|---|
| Score de match, dedup, classificação de posts e e-mails, extração de HTML | **Código determinístico (0 tokens)**: `scoring.ts`, `linkedinPostTriage.ts`, `interviewSyncEngine.ts`, `jobPageExtractor.ts` | Previsível, testável e grátis |
| Extração em lote, resumo, triagem ambígua | Gemini Flash-Lite (ou Claude Haiku) | Volume alto e tarefa simples |
| Busca web / vagas do dia | Grounding do Gemini, com o Claude só como fallback | Evita ~20 mil tokens por chamada |
| Deep Audit de uma vaga | Gemini (padrão); Claude opcional com teto mensal | Qualidade suficiente com cache de 7 dias |
| Candidatar-se pelo navegador (Claude in Chrome) | Modelo da classe **Sonnet**, sessão nova, skill `vagapilot-assisted-apply-runbook` | Tarefa repetitiva que não precisa do modelo mais forte |
| Código do dia a dia, docs, testes | Sonnet | Bom custo-benefício |
| Arquitetura, estratégia de produto, depuração difícil, revisão final | Modelo mais forte (Opus), em sessão curta | Onde a qualidade compensa o custo |

## 3. Hábitos que mais economizam no Claude Code
1. **Uma tarefa por sessão.** Codar e se candidatar na mesma conversa foi o principal desperdício.
2. **Lotes repetitivos em sessão ou subagente separado** e com modelo mais barato; só o resultado volta.
3. **No navegador:** ler a página como texto (`get_page_text` / `find`) em vez de screenshot; screenshots em escala 0,5; agrupar ações em lote (`browser_batch`).
4. **Skills em vez de repetir instruções** (runbook de candidatura, perfil na memória): o agente não precisa redescobrir nada.
5. **Checagens de 0 token primeiro** (`tsc`, testes) e só depois os agentes de QA/visão que usam LLM.

## 4. "Como conseguir um emprego gastando menos tokens" — roteiro de palestra
1. **O custo escondido:** dinheiro na API × limite do plano × contexto que cresce a cada turno.
2. **Determinístico primeiro:** 80% da triagem de vagas é regra (stack, senioridade, localização, salário declarado), e regra custa 0 tokens.
3. **Memória > prompt:** perfil de candidatura e CV guardados uma vez, nunca reexplicados.
4. **O modelo certo para cada etapa:** descobrir vagas (barato) → decidir (determinístico + um LLM pequeno) → escrever a apresentação (modelo médio) → revisar estratégia (modelo forte, raramente).
5. **Agente de navegador com runbook:** sessão curta, sem screenshots desnecessários, registrando o que foi enviado (Diário da candidatura).
6. **Medir:** tokens por funcionalidade, teto mensal e alerta. "Não dá para economizar o que não se mede."
7. **Números reais** deste projeto (seção 1) como estudo de caso.
