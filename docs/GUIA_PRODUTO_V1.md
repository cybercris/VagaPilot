# VagaPilot v1.0 — Guia Coeso do Produto & Arquitetura de Uso Real

> Este guia documenta de forma clara e direta **o que o VagaPilot faz para um usuário real**, como cada aba se conecta às outras e o que fica oculto atrás de *feature flags* para manter a experiência enxuta e sem ruído.

---

## 1. Fluxo Principal do Usuário (4 Passos)

1. **Entrada Limpa + Upload do Seu PDF (Zero Dados Fictícios):**
   - Ao abrir o VagaPilot, você entra com sua conta Google (sincronização em nuvem + envio pelo Gmail) ou em **Modo Local** no navegador.
   - Em 1 passo, você envia seu currículo em PDF (PT-BR ou EN). O VagaPilot extrai todas as skills técnicas, experiências e **seus hiperlinks reais embutidos no PDF** (LinkedIn e GitHub) sem inventar nada.
2. **Explorar Vagas (`Explorar Vagas`):**
   - Sugere buscas automaticamente com base no seu currículo ativo.
   - Permite buscar vagas com IA, abrir buscas filtradas no **Hiring.cafe** ou colar qualquer link direto de vaga (Ashby, Greenhouse, Lever, Gupy) para avaliar Match ou salvar no Tracker.
3. **Extensão Chrome Side Panel (`v2.4.0` — Comportamento Estilo OwlApply):**
   - **Nunca abre** no `localhost:3000`, WhatsApp, Gmail, YouTube ou sites comuns (desabilitada globalmente por padrão e ativada apenas por `tabId` em sites de vagas reais).
   - **Auto-Sync em tempo real (`bridge.js`):** ao subir ou trocar seu currículo em **Meus Currículos**, o Side Panel já aberto atualiza automaticamente em `0ms`.
   - Calcula **Match real** (com recall completo de skills da vaga, incluindo padrões arquiteturais e bibliotecas de UI) e preenche formulários com **calibração salarial realista de mercado** (CV × empresa × local × cargo × requisitos), destacando em verde sem nunca clicar em Enviar automaticamente.
4. **Candidatura por E-mail (`Candidatura por E-mail`) & Funil (`Minhas Candidaturas`):**
   - Cole o texto ou link de um post do LinkedIn → o VagaPilot extrai o e-mail do recrutador, prepara o rascunho no idioma certo, permite criar uma **cópia adaptada honesta do seu CV** (sem sobrescrever o original) e envia pelo seu Gmail somente após sua confirmação.
   - Todas as vagas salvas pela Extensão Chrome, enviadas pelo Gmail ou salvas em Explorar Vagas entram automaticamente no quadro Kanban/Tabela de **Minhas Candidaturas**.

---

## 2. O Que Fica Visível na v1.0 vs Oculto por Feature Flag (`?dev=1`)

| Módulo | Status na v1.0 | Onde fica / Como ativar |
| :--- | :--- | :--- |
| **Explorar Vagas** | **Ativo (Core)** | Barra principal |
| **Candidatura por E-mail** | **Ativo (Core)** | Barra principal |
| **Meus Currículos** | **Ativo (Core)** | Barra principal (inclui Editor, Auditoria ATS, *Adaptar para Vaga (Cria Cópia)* e *Traduzir CV*) |
| **Minhas Candidaturas** | **Ativo (Core)** | Barra principal (Kanban + Tabela conectados à Extensão e ao Email Apply) |
| **Preferências essenciais** *(Idioma PT-BR/EN, Extensão Chrome `.zip`, Salário opcional, LGPD, PWA Mobile)* | **Ativo (Consolidado)** | Menu **Conta & Preferências** no canto superior direito |
| **Simulador Copilot** *(Ashby/Gupy web)* | Oculto (`?dev=1`) | Ativável via toggle *Modo Desenvolvedor* no menu da conta |
| **Mock Interview** *(Beta)* | Oculto (`?dev=1`) | Ativável via *Modo Desenvolvedor* |
| **QA & Drive** *(Debug)* | Oculto (`?dev=1`) | Ativável via *Modo Desenvolvedor* |
| **Settings completo** | Oculto (`?dev=1`) | Ativável via *Modo Desenvolvedor* |

---

## 3. Idioma Automático por Localidade (`PT-BR` / `EN`)

- O VagaPilot detecta automaticamente idioma do navegador e fuso horário brasileiro (ex.: `America/Recife`, `America/Sao_Paulo`) e carrega a interface em **Português do Brasil (PT-BR)** mesmo quando o sistema/Chrome está em inglês.
- Você pode alternar entre **PT-BR** e **EN** a qualquer momento no menu da conta ou na tela de entrada.

---

## 4. Resolução do `Firebase: Error (auth/unauthorized-domain)` no `localhost:3000`

O projeto Firebase configurado originalmente pelo AI Studio (`gen-lang-client-0740873314`) autorizava domínios `*.run.app`, mas não `localhost`.
- **Para liberar o Google Sign-In local:** abra o [Firebase Console](https://console.firebase.google.com/) → selecione o projeto → **Authentication → Settings → Authorized domains** → clique em **Add domain** e adicione `localhost` e `127.0.0.1`.
- Enquanto isso, o VagaPilot exibe essa instrução de forma clara e oferece o **Modo Local** para uso imediato no navegador.

---

## 5. Simulador Playwright de Usuário Real + IA Crítica de UX (MCP)

Para validar o produto como um humano real (e alimentar loops autônomos de melhoria):
- **CLI direto:** `npm run sim:user` (executa a jornada de um dev brasileiro de 1ª viagem em Recife subindo `Cristiano_Soares_ENG.pdf` + envia os 7 screenshots para uma IA Crítica independente com Gemini Vision).
- **Ferramentas MCP (`mcp/vagapilot-mcp-server.ts`):**
  - `vagapilot_sim_user_journey` — executa a jornada Playwright real e salva `public/qa-reports/user-sim/journey.json` + screenshots.
  - `vagapilot_critique_ux_as_user` — gera `public/qa-reports/user-sim/critic-report.md` e `.json` com bloqueadores `P0`, fricções de UX/i18n `P1` e sugestões `P2`.
