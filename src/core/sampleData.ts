import type { JobPosting, ResumeProfile, TrackedJob } from './types';

export function createSampleSeniorFullStackResume(id = 'cv-sample-senior-en'): ResumeProfile {
  return {
    id,
    label: 'Lucas Ferreira — Senior Full-Stack (EN)',
    language: 'en',
    template: 'modern',
    updatedAt: new Date().toISOString(),
    sourcePdfName: 'Lucas_Ferreira_Senior_FullStack_2026.pdf',
    basics: {
      fullName: 'Lucas Andrade Ferreira',
      headline: 'Senior Full-Stack Engineer (TypeScript, React, Node.js, Distributed Systems)',
      email: 'lucas.ferreira.dev@example.com',
      phone: '+55 (11) 98421-3309',
      location: 'São Paulo, SP, Brazil (Remote — Americas / LATAM)',
      linkedin: 'https://linkedin.com/in/lucas-ferreira-eng',
      github: 'https://github.com/lucasferreira-dev',
      portfolio: 'https://lucasferreira.dev',
    },
    summary:
      'Senior Full-Stack Software Engineer with 7+ years designing high-throughput web applications, developer tooling, and fintech APIs using TypeScript, React, Node.js, and PostgreSQL. Proven record reducing latency by 42%, scaling checkout infrastructure to 1.8M monthly transactions, and mentoring cross-functional product squads across Brazil and US time zones.',
    experiences: [
      {
        id: 'exp-1',
        company: 'PagFlow Fintech',
        role: 'Senior Full-Stack Software Engineer',
        location: 'São Paulo, Brazil (Remote)',
        startDate: 'Mar 2023',
        endDate: 'Present',
        current: true,
        bullets: [
          'Architected a React 19 + TypeScript merchant portal and design system adopted by 42,000+ SMB merchants, cutting UI bundle size by 38% and improving LCP from 3.4s to 1.2s.',
          'Led migration of PIX & card settlement microservices from legacy monolith to Node.js, Express, and PostgreSQL with idempotency keys, handling 1.8M transactions/month at 99.97% uptime.',
          'Built an internal CLI and preview-environment GitHub Actions pipeline that shortened PR review-to-production lead time from 2.5 days to 4 hours across 18 engineers.',
        ],
      },
      {
        id: 'exp-2',
        company: 'CloudMetrics Inc.',
        role: 'Full-Stack Engineer (US Remote Contractor)',
        location: 'Austin, TX (Remote from Brazil)',
        startDate: 'Jan 2021',
        endDate: 'Feb 2023',
        current: false,
        bullets: [
          'Developed real-time observability dashboards in React, TypeScript, and WebSockets visualizing 500k+ telemetry events per minute with sub-100ms filter responsiveness.',
          'Implemented Redis caching and PostgreSQL composite indexing on reporting queries, reducing P95 API response time from 1,450ms to 210ms and saving $4,200/month in RDS compute.',
          'Collaborated asynchronously with US product and design teams, authoring RFCs and raising automated Playwright & Jest test coverage from 44% to 86%.',
        ],
      },
      {
        id: 'exp-3',
        company: 'Veloce Digital Commerce',
        role: 'Mid-Level Software Engineer',
        location: 'São Paulo, Brazil',
        startDate: 'Jun 2019',
        endDate: 'Dec 2020',
        current: false,
        bullets: [
          'Built headless storefront checkout flows in Next.js and Node.js serving 350k monthly active shoppers, lifting mobile conversion rate by 14.5%.',
          'Integrated anti-fraud webhooks, Boleto/PIX payment gateways, and automated observability alerts in Datadog.',
        ],
      },
    ],
    skills: [
      'TypeScript',
      'React',
      'Next.js',
      'Node.js',
      'Express',
      'PostgreSQL',
      'Redis',
      'GraphQL',
      'REST APIs',
      'Tailwind CSS',
      'Docker',
      'AWS (ECS, S3, RDS)',
      'CI/CD & GitHub Actions',
      'Playwright & Jest',
      'System Design',
      'Design Systems',
    ],
    education: [
      {
        id: 'edu-1',
        institution: 'Universidade de São Paulo (USP)',
        degree: 'B.S.',
        field: 'Computer Science',
        startDate: '2015',
        endDate: '2019',
      },
    ],
    languages: [
      { id: 'lang-1', name: 'Portuguese', proficiency: 'Native' },
      { id: 'lang-2', name: 'English', proficiency: 'Fluent (C1 — Daily US remote work)' },
      { id: 'lang-3', name: 'Spanish', proficiency: 'Conversational (B1)' },
    ],
  };
}

export const SIMULATOR_JOBS: Record<'ashby' | 'gupy', JobPosting> = {
  ashby: {
    id: 'sim-ashby-en',
    title: 'Senior Frontend / Developer Platform Engineer',
    company: 'Vercelia Cloud',
    location: 'Remote — Americas (US / LATAM overlap)',
    salary: '$140,000 – $165,000 USD/year',
    atsType: 'Ashby',
    language: 'en',
    url: 'https://jobs.ashbyhq.com/vercelia-cloud/senior-frontend-platform',
    isSimulator: true,
    simulatorKey: 'ashby',
    description: `About Vercelia Cloud
Vercelia Cloud builds instant preview infrastructure and developer workflows used by over 90,000 engineering teams worldwide. We are hiring a Senior Frontend / Developer Platform Engineer to own our web dashboard, CLI developer experience, and real-time build log streaming.

What You Will Do
- Architect fast, accessible React and TypeScript interfaces for deployment pipelines, live build logs, and team permissions.
- Own and evolve our shared component library and design system tokens with strict Web Vitals budgets.
- Collaborate with backend platform engineers on GraphQL/REST API contracts, edge caching, and WebSocket streaming.
- Improve internal developer experience through CI/CD tooling, automated end-to-end tests, and clear RFC documentation.
- Partner with Design and Product to ship polished workflows in an async-first, high-autonomy engineering culture.

Requirements (Must-Have)
- 5+ years of production software engineering experience with deep expertise in TypeScript and modern React.
- Proven track record optimizing web performance (Core Web Vitals, bundle splitting, rendering bottlenecks) at scale.
- Experience working with Node.js tooling, REST or GraphQL APIs, and automated testing (Playwright, Vitest, or Jest).
- Strong written and spoken English communication skills with at least 4 hours overlap with US Eastern Time (ET).

Nice to Have (Preferred)
- Experience building developer tools, CLIs, or cloud observability dashboards.
- Production experience with Rust or Go for edge runtime services.
- Familiarity with Kubernetes operator dashboards or Terraform providers.

Compensation & Benefits
$140,000 – $165,000 USD/year (contractor or EOR available in LATAM), equity grant, $3,000 home office budget, and flexible PTO.`,
    applicationFields: [
      {
        id: 'fullName',
        name: 'fullName',
        label: 'Full Name',
        type: 'text',
        required: true,
        placeholder: 'Jane Doe',
        semanticHint: 'fullName',
      },
      {
        id: 'email',
        name: 'email',
        label: 'Email Address',
        type: 'email',
        required: true,
        placeholder: 'jane@example.com',
        semanticHint: 'email',
      },
      {
        id: 'phone',
        name: 'phone',
        label: 'Phone Number',
        type: 'tel',
        required: true,
        placeholder: '+1 (555) 000-0000',
        semanticHint: 'phone',
      },
      {
        id: 'location',
        name: 'location',
        label: 'Current Location (City, Country)',
        type: 'text',
        required: true,
        placeholder: 'São Paulo, Brazil',
        semanticHint: 'location',
      },
      {
        id: 'linkedin',
        name: 'linkedin',
        label: 'LinkedIn Profile URL',
        type: 'url',
        required: true,
        placeholder: 'https://linkedin.com/in/...',
        semanticHint: 'linkedin',
      },
      {
        id: 'github',
        name: 'github',
        label: 'GitHub / Portfolio URL',
        type: 'url',
        required: false,
        placeholder: 'https://github.com/...',
        semanticHint: 'github',
      },
      {
        id: 'contractType',
        name: 'contractType',
        label: 'Preferred Engagement Model',
        type: 'select',
        required: true,
        options: [
          'US Full-Time (W-2)',
          'International Contractor (PJ / Deel)',
          'Employer of Record (EOR / CLT)',
          'Open to Contractor or EOR',
        ],
        semanticHint: 'contractType',
      },
      {
        id: 'salaryExpectation',
        name: 'salaryExpectation',
        label: 'Annual Compensation Expectation (USD)',
        type: 'text',
        required: true,
        placeholder: '$150,000 USD/year',
        semanticHint: 'salaryExpectation',
      },
      {
        id: 'resumeFile',
        name: 'resumeFile',
        label: 'Resume / CV (PDF)',
        type: 'file',
        required: true,
        semanticHint: 'resumeFile',
      },
      {
        id: 'tsYears',
        name: 'tsYears',
        label: 'How many years of production TypeScript & React experience do you have?',
        type: 'select',
        required: true,
        options: ['1–2 years', '3–4 years', '5–7 years', '8+ years'],
      },
      {
        id: 'usOverlap',
        name: 'usOverlap',
        label: 'Can you maintain at least 4 hours of daily overlap with US Eastern Time?',
        type: 'select',
        required: true,
        options: [
          'Yes — full Americas overlap',
          'Yes — 4 to 6 hours overlap',
          'No — limited overlap',
        ],
      },
      {
        id: 'q1',
        name: 'q1',
        label:
          'Describe a measurable frontend performance or developer-experience improvement you owned end-to-end.',
        type: 'textarea',
        required: true,
        placeholder: 'Share context, metrics, and your specific role...',
      },
      {
        id: 'q2',
        name: 'q2',
        label:
          'Why are you interested in Vercelia Cloud, and how do you handle gaps like Rust/Go if a project crosses into edge tooling?',
        type: 'textarea',
        required: true,
        placeholder: 'Tell us what excites you about developer platforms...',
      },
    ],
  },
  gupy: {
    id: 'sim-gupy-pt',
    title: 'Engenheiro(a) Full-Stack Sênior (React / Node.js)',
    company: 'NuvemPay Tecnologia',
    location: 'São Paulo, SP — Remoto ou Híbrido',
    salary: 'R$ 16.000 – R$ 20.000/mês (CLT ou PJ)',
    atsType: 'Gupy',
    language: 'pt-BR',
    url: 'https://nuvempay.gupy.io/jobs/engenheiro-fullstack-senior',
    isSimulator: true,
    simulatorKey: 'gupy',
    description: `Sobre a NuvemPay Tecnologia
A NuvemPay é uma fintech brasileira de infraestrutura de pagamentos PIX, cobrança recorrente e conciliação financeira para mais de 60 mil empresas. Buscamos um(a) Engenheiro(a) Full-Stack Sênior para liderar tecnicamente entregas no squad de Checkout & Experiência do Lojista.

Responsabilidades
- Projetar e evoluir interfaces web em React e TypeScript de alta performance para o painel do lojista.
- Construir e manter APIs resilientes em Node.js (Express/NestJS) integradas a PostgreSQL, Redis e filas assíncronas.
- Garantir qualidade de código com testes automatizados (Jest, Playwright), observabilidade e revisões técnicas (code review).
- Apoiar na definição de arquitetura, chaves de idempotência para transações financeiras e mentoria de devs plenos.
- Trabalhar próximo a Produto e Design na priorização de melhorias que impactam conversão e confiabilidade.

Requisitos Obrigatórios
- Experiência sólida (5+ anos) em desenvolvimento Full-Stack com TypeScript, React e Node.js.
- Vivência prática com bancos relacionais (PostgreSQL), otimização de queries e cache com Redis.
- Experiência com integração de meios de pagamento (PIX, cartão, webhooks) ou sistemas de alta criticidade.
- Familiaridade com Docker, CI/CD (GitHub Actions) e cloud AWS.

Diferenciais (Desejáveis)
- Experiência com mensageria Apache Kafka ou RabbitMQ em alta escala.
- Vivência com NestJS e arquitetura orientada a eventos.
- Inglês avançado para documentação técnica e parceiros internacionais.

Modelo de Contratação e Benefícios
CLT (R$ 16.000 – R$ 18.500 + VR/VA R$ 1.800, Plano de Saúde SulAmérica, PLR) ou PJ (até R$ 20.000/mês). Trabalho 100% remoto no Brasil.`,
    applicationFields: [
      {
        id: 'fullName',
        name: 'fullName',
        label: 'Nome Completo',
        type: 'text',
        required: true,
        placeholder: 'Seu nome completo',
        semanticHint: 'fullName',
      },
      {
        id: 'email',
        name: 'email',
        label: 'E-mail',
        type: 'email',
        required: true,
        placeholder: 'voce@exemplo.com.br',
        semanticHint: 'email',
      },
      {
        id: 'phone',
        name: 'phone',
        label: 'Telefone / WhatsApp',
        type: 'tel',
        required: true,
        placeholder: '+55 (11) 99999-0000',
        semanticHint: 'phone',
      },
      {
        id: 'location',
        name: 'location',
        label: 'Cidade / Estado',
        type: 'text',
        required: true,
        placeholder: 'São Paulo, SP',
        semanticHint: 'location',
      },
      {
        id: 'linkedin',
        name: 'linkedin',
        label: 'Perfil do LinkedIn',
        type: 'url',
        required: true,
        placeholder: 'https://linkedin.com/in/...',
        semanticHint: 'linkedin',
      },
      {
        id: 'github',
        name: 'github',
        label: 'GitHub ou Portfólio',
        type: 'url',
        required: false,
        placeholder: 'https://github.com/...',
        semanticHint: 'github',
      },
      {
        id: 'contractType',
        name: 'contractType',
        label: 'Modelo de Contratação Preferido (CLT / PJ)',
        type: 'select',
        required: true,
        options: ['CLT', 'PJ', 'Aceito CLT ou PJ'],
        semanticHint: 'contractType',
      },
      {
        id: 'salaryExpectation',
        name: 'salaryExpectation',
        label: 'Pretensão Salarial Mensal (BRL)',
        type: 'text',
        required: true,
        placeholder: 'R$ 18.000/mês',
        semanticHint: 'salaryExpectation',
      },
      {
        id: 'resumeFile',
        name: 'resumeFile',
        label: 'Currículo em PDF',
        type: 'file',
        required: true,
        semanticHint: 'resumeFile',
      },
      {
        id: 'englishLevel',
        name: 'englishLevel',
        label: 'Nível de Inglês',
        type: 'select',
        required: true,
        options: ['Básico', 'Intermediário', 'Avançado', 'Fluente'],
      },
      {
        id: 'availability',
        name: 'availability',
        label: 'Disponibilidade para Início',
        type: 'select',
        required: true,
        options: ['Imediata', '15 dias', '30 dias', 'A combinar'],
      },
      {
        id: 'q1',
        name: 'q1',
        label:
          'Conte sobre um desafio técnico relevante que você resolveu envolvendo pagamentos, alta disponibilidade ou otimização de performance.',
        type: 'textarea',
        required: true,
        placeholder: 'Descreva contexto, arquitetura adotada e resultado mensurável...',
      },
      {
        id: 'q2',
        name: 'q2',
        label:
          'Por que você quer fazer parte da NuvemPay e qual sua preferência entre modelo CLT ou PJ?',
        type: 'textarea',
        required: true,
        placeholder: 'Compartilhe sua motivação e expectativa...',
      },
    ],
  },
};

export function createStarterTrackedJobs(): TrackedJob[] {
  const now = new Date();
  const daysAgo = (d: number) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() - d);
    return dt.toISOString();
  };
  const daysAhead = (d: number) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  };

  return [
    {
      id: 'track-seed-1',
      title: 'Staff Frontend Engineer — Design Systems',
      company: 'Linearity Labs',
      location: 'Remote (Americas)',
      salary: '$155,000 – $175,000 USD/yr',
      atsType: 'Greenhouse',
      language: 'en',
      url: 'https://boards.greenhouse.io/linearitylabs/jobs/49102',
      description:
        'Lead React 19 + TypeScript design system architecture, accessibility standards, and performance budgets for developer collaboration products.',
      stage: 'Interview',
      matchScore: 86,
      resumeIdUsed: 'cv-sample-senior-en',
      resumeLabelUsed: 'Lucas Ferreira — Senior Full-Stack (EN)',
      createdAt: daysAgo(9),
      appliedAt: daysAgo(8),
      followUpDate: daysAhead(2),
      notes: 'Passed recruiter screen; system design panel scheduled for Thursday.',
    },
    {
      id: 'track-seed-2',
      title: 'Engenheiro(a) de Software Sênior — Checkout PIX',
      company: 'ContaBrisa Pagamentos',
      location: 'São Paulo, SP (Remoto)',
      salary: 'R$ 17.500/mês CLT',
      atsType: 'Gupy',
      language: 'pt-BR',
      url: 'https://contabrisa.gupy.io/jobs/88231',
      description:
        'Desenvolvimento Full-Stack com Node.js, TypeScript, React e PostgreSQL para fluxos de pagamento instantâneo PIX e conciliação.',
      stage: 'Applied',
      matchScore: 91,
      resumeIdUsed: 'cv-sample-senior-en',
      resumeLabelUsed: 'Lucas Ferreira — Senior Full-Stack (EN)',
      createdAt: daysAgo(7),
      appliedAt: daysAgo(7),
      followUpDate: daysAhead(0),
      notes: 'Candidatura enviada via Gupy há 7 dias — pronto para follow-up.',
    },
    {
      id: 'track-seed-3',
      title: 'Senior Full-Stack Engineer (Node / React)',
      company: 'StripeOps LatAm',
      location: 'Remote — LATAM',
      salary: '$135,000 USD/yr',
      atsType: 'Lever',
      language: 'en',
      description:
        'Build merchant analytics and payout reconciliation APIs in TypeScript, Node.js, React, and AWS.',
      stage: 'Bookmarked',
      matchScore: 82,
      resumeIdUsed: 'cv-sample-senior-en',
      resumeLabelUsed: 'Lucas Ferreira — Senior Full-Stack (EN)',
      createdAt: daysAgo(2),
      applyByDate: daysAhead(5),
      notes: 'Tailor summary to emphasize AWS ECS and payout settlement scale.',
    },
  ];
}
