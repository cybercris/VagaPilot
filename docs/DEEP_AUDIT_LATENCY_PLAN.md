# Plano de Otimização de Latência — Deep Audit (`gemini-4-hydrogen`)

> **Escopo deste documento:** Análise técnica e plano incremental de otimização de performance para o **Deep Audit** (`POST /api/ai/match` com `mode: 'deep'` usando `gemini-4-hydrogen`), preservando **100% da precisão, veracidade e motor determinístico** (`computeMatchScore`). **Nenhuma linha do código atual do Deep Audit foi alterada neste momento**, conforme solicitado.

---

## 1. Diagnóstico: Por que o Deep Audit leva >60s na vaga da VTEX?

Exemplo real medido: `https://job-boards.greenhouse.io/vtex/jobs/5224072004` (`Senior Software Engineer, Backend`, JD com ~7.041 caracteres).

Ao analisar `server.ts` (`POST /api/ai/match`, linhas 421–591), identificamos **5 fatores somados** que explicam os >60 segundos no `gemini-4-hydrogen`:

| Fator | Causa Atual no Pipeline | Impacto Estimado na Latência |
| --- | --- | --- |
| **1. Volume de tokens de saída (Output Generation Bound)** | O schema `v4` exige simultaneamente **10–18 skills** + **8–25 requirements** (cada um com `text`, `criticality`, `rating`, `status`, `reason`) + **6–24 responsibilities** (com `text`, `criticality`, `rating`, `aligned`, `status`, `reason`) + `summaryAdvice`. Isso gera ~2.200 a ~3.500 tokens de JSON estruturado. Modelos flagship (`gemini-4-hydrogen`) têm throughput de saída significativamente menor que `flash-lite`, e cada token extra é serial. | **+25s a +38s** (maior gargalo!) |
| **2. Campos redundantes no JSON gerado pelo LLM** | O modelo hoje emite **3 campos deriváveis deterministicamente** para cada item: `status` (100% derivável de `rating`), `aligned` (100% derivável de `rating`), além de repetir o texto integral de cada bullet do JD em `text`. Em 45 itens, são ~600–900 tokens extras desnecessários. | **+6s a +10s** |
| **3. Orçamento de raciocínio (`ThinkingLevel.LOW`) + prompt longo** | Mesmo em `LOW`, o `gemini-4-hydrogen` raciocina internamente sobre todos os 45–60 itens de uma única vez (`thoughtsTokenCount` alto), recebendo até 12.000 chars de JD cru (incluindo boilerplate de "Sobre a empresa", benefícios, diversidade/EEO e rodapé jurídico). | **+10s a +18s** |
| **4. Chamada monolítica (tudo em 1 requisição bloqueante)** | O usuário só vê o resultado quando o último token de `responsibilities` termina de ser gerado. Sem streaming (SSE) nem paralelização por seção. | **Percepção de 60s+ "travado"** |
| **5. Possível retry silencioso em pico de carga (503)** | `generateWithRetry` aguarda `1s + 2s` e refaz toda a chamada em caso de pico transitório. | **+3s a +30s** (ocasional) |

---

## 2. Plano de Melhoria (Sem Alterar o Motor Determinístico de Score)

A grande vantagem da arquitetura do VagaPilot é que **`computeMatchScore()` já é 100% determinístico em TypeScript**. Ou seja, podemos otimizar drasticamente o tempo de resposta do `gemini-4-hydrogen` **sem perder um único ponto de rigor técnico**:

### Fase 1 — Ganhos Rápidos de Alto Impacto (**Meta: 60s → 28–35s**, zero risco de qualidade)
1. **Remover campos redundantes do `responseSchema` e derivá-los em TypeScript (0ms):**
   - Retirar `status` e `aligned` do JSON pedido ao `gemini-4-hydrogen`.
   - O modelo retorna apenas `{ text, criticality, rating, reason }` (e para `skills`: `{ name, matched, evidence }`).
   - Em `server.ts`, preencher `status` e `aligned` deterministicamente a partir de `rating` (`excellent`/`good` → `met`/`aligned`, `fair` → `partial`, `missing` → `missing`) antes de devolver ao frontend.
   - **Ganho esperado:** `-20% a -28%` no tempo total de geração + menos tokens gastos.
2. **Pré-limpeza determinística de ruído do JD (Boilerplate Stripping):**
   - Antes de montar o prompt, remover deterministicamente seções que **não contêm requisitos técnicos**: *Benefits / Benefícios*, *Perks*, *Equal Opportunity Employer / Diversidade*, *Data Privacy notice* e blocos repetitivos de rodapé do ATS.
   - Na vaga da VTEX (`7.041` chars), quase `35–40%` do texto é institucional/benefícios/LGPD — o núcleo técnico real tem ~4.000 chars.
   - **Ganho esperado:** menos tokens de entrada + menos thinking tokens desperdiçados + maior foco nos requisitos reais.
3. **Deduplicação de requisitos vs. responsabilidades via teto objetivo:**
   - Instruir o modelo a extrair todos os itens **distintos** (sem duplicar a mesma competência em 3 bullets parecidos) e limitar `reason` a no máximo 10 palavras objetivas (citação direta de evidência, ex.: *"5+ anos React/TS na empresa X"*).

### Fase 2 — Paralelização Estruturada (**Meta: 30s → 14–20s**, mesma precisão `gemini-4-hydrogen`)
4. **Execução Paralela em 2 Chamadas Especializadas (`Promise.all`):**
   - Em vez de 1 chamada monolítica que gera 3.000 tokens em série:
     - **Chamada A (`gemini-4-hydrogen`):** `skills` + `requirements` + `summaryAdvice` (~1.200 tokens de saída).
     - **Chamada B (`gemini-4-hydrogen`):** `responsibilities` (~900 tokens de saída).
   - Como ambas rodam em paralelo no servidor usando o mesmo `gemini-4-hydrogen`, o tempo de parede cai praticamente pela **metade** (`max(T_A, T_B)` em vez de `T_A + T_B`), mantendo **100% de rigor do Hydrogen**!
   - *Trade-off de tokens:* duplica os tokens de entrada (`resume + cleanJD` ≈ ~1.800 tokens extras), mas com **Implicit Context Caching** da API do Gemini (prefixo idêntico `SYSTEM + RESUME + JD` nas duas chamadas), o custo do prefixo em cache cai em até 75% e o TTFT (Time to First Token) fica menor.

### Fase 3 — Experiência Instantânea / UX Percebida (**Meta: Primeiro feedback útil em <3s**)
5. **Streaming Progressivo via SSE (`text/event-stream`) ou Atualização Incremental:**
   - Hoje o usuário já recebe o `Fast Match` (`flash-lite`, ~4s). Quando clica em **Deep Audit**, em vez de esperar 20–30s com spinner parado, o servidor envia eventos incrementais:
     1. `event: skills` (chega em ~5–8s)
     2. `event: requirements` (chega em ~12–16s)
     3. `event: responsibilities` (chega em ~15–20s)
     4. `event: done` (salva no cache SHA-256 de 24h)
6. **Cache Persistente em Disco (`data/match-cache.json`) além da RAM:**
   - Hoje o `MATCH_CACHE` em `server.ts` é apenas em memória (`Map`). Toda vez que o servidor reinicia, o Deep Audit de vagas já analisadas precisa rodar de novo.
   - Persistir o cache SHA-256 com TTL de 7 dias em `data/match-cache.json` (gitignored) garante **0ms e 0 tokens** ao revisitar qualquer vaga mesmo após reiniciar o PC ou servidor.
7. **Medição Científica com o Novo Rastreador de Tokens (`usageMetadata`):**
   - Com o novo painel de tokens implementado nesta versão (`v3.1.0`), conseguiremos comparar objetivamente antes/depois: `promptTokenCount`, `thoughtsTokenCount`, `candidatesTokenCount` e `elapsedMs` para cada fase acima na própria vaga da VTEX.

---

## 3. Resumo de Impacto Esperado

| Etapa | Latência Estimada (VTEX) | Qualidade Hydrogen | Custo de Tokens |
| --- | --- | --- | --- |
| **Atual (Baseline)** | `~60–75s` | 100% | ~5.000–6.500 tokens |
| **Após Fase 1 (Schema enxuto + JD sem boilerplate)** | `~28–38s` | 100% | **-25% a -35% tokens** |
| **Após Fase 2 (2 chamadas paralelas + prefixo cacheável)** | `~14–22s` | 100% | Similar ao baseline |
| **Após Fase 3 (SSE + Cache persistente em disco)** | `~5–8s` (1º bloco) / `0ms` (revisita) | 100% | `0 tokens` em revisitas |

Quando você autorizar, podemos aplicar a **Fase 1** primeiro (menor risco, reduz tempo **e** reduz gasto de tokens ao mesmo tempo) e medir o ganho real lado a lado na vaga da VTEX.
