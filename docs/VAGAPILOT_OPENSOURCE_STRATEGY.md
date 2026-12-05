# VagaPilot Open-Source Edition — Estratégia de Produto (PO) & Arquitetura Multi-LLM

> **Documento estratégico separado (somente planejamento/documentação).**
> Define a separação clara entre o **VagaPilot Personal (uso interno do Cristiano)** e o **VagaPilot Open Source (`vagapilot-oss`)**, pensado para lançamento público no GitHub/LinkedIn e adoção autônoma por desenvolvedores no Brasil, LATAM e exterior — com suporte agnóstico a **Gemini, Claude (Anthropic), OpenAI e Ollama (100% local/grátis)**.

---

## 1. Visão de Produto (PO): Duas Versões, Dois Objetivos

Lançar uma ferramenta open-source no LinkedIn exige **foco cirúrgico, confiança imediata e zero risco de bloqueio/spam**. O que faz sentido para um usuário avançado rodando localmente na própria máquina **não** é o mesmo que um usuário comum espera no primeiro clique.

| Dimensão | **VagaPilot Personal (Este Repo)** | **VagaPilot OSS (Projeto Público Separado)** |
| --- | --- | --- |
| **Público-alvo** | Cristiano (uso diário pessoal de alta alavancagem) | Devs BR/LATAM/Globais que viram seu post no LinkedIn |
| **Automação de envio** | Piloto Automático com `Dry-Run` e `Auto-Submit` + Caçador LinkedIn Orgânico | **Human-in-the-Loop estrito:** preenche 100% do formulário em verde + anexa PDF, mas **sempre** deixa o botão *Submit* para o humano clicar (zero risco de ToS, zero reputação de "spam bot") |
| **Provedor de IA** | Gemini (`flash-lite` + `4-hydrogen`) | **BYOK Multi-LLM:** Gemini, **Claude (Sonnet/Haiku)**, OpenAI (`gpt-4.1-mini` / `gpt-4o`) ou **Ollama local (grátis/offline)** |
| **Onboarding** | Local ou Firebase pessoal | **Zero-Setup (< 2 minutos):** Extensão Chrome + 1 chave API (ou Ollama) OU `npx vagapilot` / Docker 1 comando — **sem obrigar criar projeto Firebase!** |
| **Superfície de UI** | Web App completo + Autopilot CLI + LinkedIn Hunter | **Extensão Chrome First** + Mini Web App ultra enxuto (3 abas apenas) |

---

## 2. O Que Realmente Importa para Usuários Reais (Corte de Escopo PO)

Se você postar no LinkedIn: *"Criei uma extensão open-source que lê vagas no Brasil e na gringa, avisa se é golpe ou US-Only, calcula seu match honesto e preenche formulários chatos (inclusive Formação e Experiência) com 1 clique — usando sua própria chave do Gemini ou Claude"*, o usuário espera **5 coisas impecáveis** e **ZERO ruído**:

### As 5 Features Essenciais do `VagaPilot OSS` (Core v1.0)
1. **Escudo Anti-Scam & Filtro Brasil/LATAM Instantâneo (0 tokens):**
   - Badge imediato na vaga aberta no Chrome: `Verificada 95/100` vs `⚠ Alerta de Golpe` + `✓ Elegível Brasil/LATAM` vs `⛔ Restrita US/EU-Only`.
   - *Por que viraliza:* resolve a maior dor real de devs BR buscando vaga em dólar!
2. **Match Honesto em 4 Níveis (`Excelente / Bom / Regular / Não mencionado`):**
   - Score 100% determinístico em TypeScript + evidências reais do CV (nunca inventa skill).
   - Mostra rapidamente se vale gastar 15 minutos na vaga ou pular.
3. **Autofill Universal 1-Clique (com Repeaters `Education / Experience + Add` + PDF):**
   - Preenche Greenhouse (inclusive React-Select), Ashby, Lever, Workable, Gupy e Breezy em verde, anexa o CV em PDF e responde perguntas de triagem usando evidências reais — **sem nunca clicar em Enviar sozinho**.
4. **Adaptador Honesto de Currículo + Carta Curta (95–135 palavras):**
   - 1 clique no Side Panel: reescreve resumo e bullets destacando o que você **realmente fez** para aquela vaga + gera PDF limpo pronto para anexar.
5. **Painel Enxuto de 3 Abas (opcional no browser):**
   - **Explorar Vagas Verificadas** (APIs oficiais Greenhouse/Ashby/Lever/Workable/Gupy/Remotive — `0 tokens`, filtrado por perfil + data + anti-scam)
   - **Meu Currículo** (upload de PDF com extração de links + editor limpo)
   - **Minhas Candidaturas** (Kanban sincronizado automaticamente quando você salva/preenche uma vaga)

### O Que FICA DE FORA do `VagaPilot OSS` (Para Não Virar Frankenstein)
- ❌ Simuladores internos de ATS (`Copilot Tab` Ashby/Gupy fake) — confunde usuário final.
- ❌ Aba `QA & Drive` / scripts internos de Playwright / `Mock Interview` cru.
- ❌ Obrigatoriedade de Firebase Auth/Firestore (no OSS, **IndexedDB / LocalStorage + Backup JSON** é padrão; Sync na nuvem é plugin opcional).
- ❌ Envio em massa sem revisão humana (`auto_submit` em lote) — evita banimentos de conta e protege a reputação do projeto open-source.

---

## 3. Arquitetura Multi-LLM Agnóstica (Gemini, Claude, OpenAI & Ollama)

Para que qualquer dev use o modelo que já paga (ex.: **Claude 3.7/4 Sonnet** ou **Claude Haiku**, **Gemini Flash/Pro**, **GPT-4.1-mini**, ou **Ollama Llama/Qwen local**), o `VagaPilot OSS` substitui chamadas diretas ao SDK `@google/genai` por um **Adapter Pattern fino (`LlmProvider`)**:

```mermaid
flowchart LR
  Core["Core Engines (100% Agnostic)\nscoring.ts · scamDetector.ts · autofillEngine.ts"]
  Router["LlmRouter (src/llm/router.ts)\nTier: 'fast' | 'deep' + Structured JSON Validation"]
  Gemini["GeminiAdapter\nflash-lite / 2.5-pro / 4-hydrogen"]
  Claude["AnthropicClaudeAdapter\nclaude-3-5-haiku / claude-sonnet-4"]
  OpenAI["OpenAiAdapter\ngpt-4.1-mini / gpt-4.1"]
  Ollama["OllamaLocalAdapter\nhttp://localhost:11434 (qwen2.5 / llama3.1)"]

  Core --> Router
  Router --> Gemini
  Router --> Claude
  Router --> OpenAI
  Router --> Ollama
```

### Contrato TypeScript Unificado (`src/llm/types.ts`)
```ts
export type LlmProviderId = 'gemini' | 'anthropic' | 'openai' | 'ollama';
export type LlmTier = 'fast' | 'deep';

export interface LlmStructuredRequest<TSchema = Record<string, unknown>> {
  tier: LlmTier;
  systemPrompt: string;
  userPrompt: string;
  jsonSchema?: TSchema; // Quando definido, exige saída JSON estrita
  maxOutputTokens?: number;
  temperature?: number;
}

export interface LlmUsage {
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens?: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface LlmResponse<T = unknown> {
  text: string;
  parsedJson?: T;
  model: string;
  provider: LlmProviderId;
  usage: LlmUsage;
}

export interface LlmProvider {
  readonly id: LlmProviderId;
  generateStructured<T>(req: LlmStructuredRequest): Promise<LlmResponse<T>>;
}
```

### Mapeamento Inteligente por Provedor (Fast vs. Deep)
| Provedor | Modo `fast` (Match Rápido, Autofill, Carta) | Modo `deep` (Deep Audit Paralelo) | Como garante JSON Estrito |
| --- | --- | --- | --- |
| **Google Gemini** | `gemini-2.5-flash-lite` / `3.1-flash-lite` | `gemini-2.5-pro` / `4-hydrogen` | `responseMimeType: 'application/json'` + `responseSchema` |
| **Anthropic Claude** | `claude-haiku-4-5` | `claude-sonnet-4-5` | **Tool Use forçado** (`tool_choice: { type: 'tool', name: 'emit_result' }` com `input_schema`) — 100% determinístico! |
| **OpenAI** | `gpt-4.1-mini` | `gpt-4.1` | `response_format: { type: 'json_schema', strict: true }` |
| **Ollama (Local / Grátis)** | `qwen2.5:7b` / `llama3.1:8b` | `qwen2.5:14b` / `deepseek-r1:14b` | `format: jsonSchema` nativo do Ollama + fallback `zod` parser |

> **Dica de Ouro para Claude:** a Anthropic suporta **Prompt Caching explícito** (`cache_control: { type: 'ephemeral' }`) no bloco `JOB + RESUME` compartilhado entre as 2 chamadas paralelas do Deep Audit — cortando custo de entrada em até **90%** e latência em **~50%**!

---

## 4. Distribuição & Modelo de Execução (Zero Atrito)

Para maximizar estrelas no GitHub e uso real sem você gastar \$1 com servidor/API de terceiros:

1. **Modo 1 — Extensão Chrome Standalone (ZERO Backend! — Recomendado para 90% dos usuários):**
   - A própria extensão MV3 fala **direto** com a API escolhida pelo usuário (`generativelanguage.googleapis.com`, `api.anthropic.com` com header `anthropic-dangerous-direct-browser-access: true`, `api.openai.com`, ou `http://localhost:11434` do Ollama) usando a chave salva localmente em `chrome.storage.local`!
   - **Custo de infraestrutura para você: \$0/mês.**
   - **Privacidade absoluta:** o currículo do usuário **nunca passa por servidor seu** — vai direto do navegador dele para o provedor de IA que ele escolheu.
2. **Modo 2 — Self-Hosted Web App + Extensão (`1 comando`):**
   ```bash
   docker run -p 3000:3000 -e LLM_PROVIDER=anthropic -e ANTHROPIC_API_KEY=sk-ant-... ghcr.io/cybercris/vagapilot-oss
   ```
   Ou via `npx vagapilot-oss` (Node 22+, zero configuração).
3. **Licença Recomendada:** **MIT** (máxima adoção e contribuições da comunidade) ou **AGPL-3.0** (se quiser impedir que empresas fechem o código em SaaS pago sem retribuir).

---

## 5. Roteiro de Lançamento no LinkedIn & GitHub (Playbook PO)

### Estrutura do Repositório Separado (`vagapilot-oss`)
```text
vagapilot-oss/
├── packages/
│   ├── core/          # scoring, scamDetector, liveJobHarvester, autofillEngine, llm adapters
│   ├── extension/     # Chrome MV3 Side Panel (standalone BYOK: Gemini / Claude / OpenAI / Ollama)
│   └── web/           # Mini Web App 3 abas (Explorar Vagas, Meu CV, Minhas Candidaturas)
├── docker-compose.yml
├── README.md          # GIF de 20s + tabela comparativa + instalação em 3 passos
└── LICENSE
```

### Checklist antes de postar no LinkedIn
1. **GIF/Vídeo curto (25 segundos, sem áudio necessário):**
   - 0–6s: Abre vaga real no Greenhouse → Side Panel mostra `86% Match`, `Verificada 100/100`, `Elegível Brasil/LATAM`.
   - 6–15s: Clica em **Preencher para mim!** → todos os campos, React-Selects, Formação/Experiência e PDF ficam verdes em segundos.
   - 15–25s: Mostra a troca de provedor (`Gemini` / `Claude` / `Ollama`) + painel transparente de tokens gastos.
2. **Ângulo narrativo forte (alta tração orgânica no LinkedIn):**
   - *"Cansado de perder tempo com vagas US-Only disfarçadas, golpes na gringa e formulários de 40 campos repetindo o currículo, criei uma ferramenta 100% open-source e privacy-first (funciona com sua chave Gemini, Claude, OpenAI ou Ollama local)..."*
3. **Diferenciais que geram confiança imediata:**
   - **Anti-invenção (Truth-Locked):** nunca mente no CV do candidato.
   - **Zero telemetria / Zero servidor obrigatório:** seus dados ficam no seu navegador.
   - **Escudo Anti-Scam + Filtro US/EU-Only:** feito sob medida para devs BR/LATAM.

---

## 6. Próximo Passo Quando Quiser Iniciar o `vagapilot-oss`
Quando você decidir criar o repositório público separado, podemos gerar o monorepo `vagapilot-oss/` extraindo apenas o núcleo limpo (`core` + `extension standalone multi-LLM` + `web 3 abas`), mantendo este repositório (`VagaPilot`) como sua central pessoal turbinada com Piloto Automático e Caçador Orgânico do LinkedIn.
