# Design System, UX e Acessibilidade — VagaPilot

> **Escopo:** Linguagem visual, padrões de interação, responsividade (Desktop, Android PWA e Chrome Side Panel) e requisitos WCAG 2.2 AA.

## Tokens Visuais
- **Superfícies (Dark Default — OwlApply-inspired):**
  - `bg.canvas` `#09090b` (Web App) / `#0d1216` (Side Panel)
  - `bg.card` `#18181b` (`zinc-900`) / `#131b22` (Side Panel)
  - `border.subtle` `#27272a` (`zinc-800`) / `rgba(148, 163, 184, 0.16)`
- **Acentos & Semântica:**
  - `brand.primary` `#10b981` (`emerald-500`) / `#2dd4bf` (`teal-400`)
  - `semantic.excellent` `#10b981` · `semantic.good` `#14b8a6` · `semantic.fair` `#f59e0b` (`amber-500`) · `semantic.missing` `#f43f5e` (`rose-500`)
- **Tipografia:**
  - UI & Títulos: `Inter`, `system-ui`, `sans-serif`
  - Números, percentuais, badges de score e tokens: `JetBrains Mono` / `tabular-nums`
- **Escala & Forma:**
  - Raios: `6px` (`rounded-md` botões/inputs), `8px` (`rounded-lg` cards), `12px` (`rounded-xl` painéis/modais), `9999px` (pills/chips)
  - Espaçamento base: `4 / 8 / 12 / 16 / 24px`

## Componentes Canônicos
- **Navegação Principal (v1.0 Clean Surface):** 4 abas core (`Explorar Vagas`, `Candidatura por E-mail`, `Meus Currículos`, `Minhas Candidaturas`) + popover de Conta/Preferências + Widget de Tokens. Ferramentas de desenvolvimento ficam sob `?dev=1`.
- **Match Score Card:** percentual grande (`tabular-nums`), barra principal + 3 sub-barras (`Habilidades`, `Requisitos`, `Responsabilidades`), pill de veredito, acordeões colapsáveis com contadores `X/Y` e tags 4-níveis (`Excelente`, `Bom`, `Regular`, `Não mencionado` + `Crítico` / `Desejável`).
- **Quick Actions Grid (Side Panel):** `Salvar vaga`, `Gerar carta de apresentação`, `Reescrever currículo` + CTA fixo inferior `Preencher para mim!`.
- **Trust & Eligibility Pills:** `Verificada` (`emerald`), `Atenção` (`amber`), `Alto Risco` (`rose`), `Elegível Brasil/LATAM`.
- **Modais de Confirmação Obrigatória:** usados antes de qualquer envio Gmail, upload Google Drive ou ativação de `Auto-Submit`.

## Estados e Feedbacks Obrigatórios
- **Todo botão de ação assíncrona:** `normal`, `hover`, `focus-visible`, `loading` (spinner + texto de status/timer), `disabled` (com trava síncrona impedindo duplo clique).
- **Toda lista/busca:** `loading` (skeleton/indicador claro), `empty` (empty-state acionável orientando o próximo passo), `error` (`role="alert"` com mensagem humana e ação de recuperação), `populated`.
- **Onboarding Auth:** exibir splash limpo de restauração de sessão enquanto Firebase Auth + Firestore hidratam (zero flash de onboarding para usuários já logados).
- **Feedback nunca depende apenas de cor:** todo status combina ícone (`✓`, `✕`, `⚠`, `★`) + texto explícito + cor.

## Localização & Tom de Voz
- **Auto-locale PT-BR / EN:** detecta idioma do navegador e fusos horários brasileiros (`America/Sao_Paulo`, `America/Recife`, etc.), sincronizando `vp_locale` entre Web App e Chrome Side Panel.
- **Zero jargão interno na UI:** copiar linguagem natural de candidato (nunca expor termos internos como "stage 1 heuristic", "BFF", "mode fast" em telas do usuário final).

## Responsividade
- **Desktop (`>= 1024px`):** navegação superior + drawer lateral direito/esquerdo (`CopilotDrawer`).
- **Mobile / Android PWA (`390x844`, `< 640px`):** barra de navegação inferior, zero overflow horizontal (`scrollWidth <= clientWidth`), suporte a Web Share Target (`/?shared=1`).
- **Chrome Side Panel (`360px–420px`):** layout vertical de coluna única com abas superiores compactas, cabeçalho de vaga fixo e botão CTA fixo no rodapé.

## Acessibilidade (WCAG 2.2 AA)
- Contraste mínimo `4.5:1` em texto normal e `3:1` em elementos grandes/ícones interativos (tanto em tema escuro quanto claro).
- Navegação 100% operável por teclado (`Tab`, `Enter`, `Escape` fechando drawers/modais) com anel de foco sempre visível (`focus-visible:ring`).
- Hierarquia semântica de títulos (`h1` único por visão principal, sem saltos desordenados).
- Todo campo de formulário associado a `<label for>` ou `aria-label`; mensagens de erro expostas com `role="alert"`.
- HTML semântico (`<button>`, `<nav>`, `<main>`, `<select>`) antes de atributos ARIA customizados; ícones decorativos com `aria-hidden="true"`.
