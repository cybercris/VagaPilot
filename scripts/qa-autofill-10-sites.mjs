import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { chromium } from 'playwright-core';

const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'qa-reports', 'autofill-10-sites');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Extract the REAL production functions from vagapilot-extension/sidepanel.js
function loadExtensionFunctions() {
  const spPath = path.resolve(process.cwd(), 'vagapilot-extension', 'sidepanel.js');
  const code = fs.readFileSync(spPath, 'utf8');

  // Create a lightweight sandbox to grab pure helper functions from sidepanel.js without executing bootstrap()
  const cutIdx = code.indexOf('async function readActiveTabDom()');
  if (cutIdx < 0) {
    throw new Error('Could not locate readActiveTabDom in vagapilot-extension/sidepanel.js');
  }
  const pureSlice = code.slice(0, cutIdx);
  const sandbox = {
    URL,
    Date,
    RegExp,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Uint8Array,
    Intl,
    navigator: { languages: ['pt-BR', 'en-US'], language: 'pt-BR' },
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(pureSlice, sandbox, { filename: 'sidepanel-pure.js' });

  // Extract raw source of browser-executed functions so page.evaluate runs the literal extension code!
  const extractFnSource = (fnName) => {
    const fn = sandbox[fnName];
    if (typeof fn !== 'function') throw new Error(`Function ${fnName} not found in sidepanel.js`);
    return fn.toString();
  };

  return {
    runHeuristics: sandbox.runHeuristics,
    buildMinimalResumePdfBytes: sandbox.buildMinimalResumePdfBytes,
    computeMatchScore: sandbox.computeMatchScore,
    extractLivePageDomSrc: extractFnSource('extractLivePageDom'),
    injectFieldsAndRepeatersSrc: extractFnSource('injectFieldsAndRepeaters'),
  };
}

// Discover 10+ active live public job application URLs across distinct ATS platforms
async function discoverLiveJobTargets() {
  const targets = [];

  const fetchJson = async (url, opts = {}) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch(url, {
        ...opts,
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json',
          ...(opts.headers || {}),
        },
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      clearTimeout(timer);
      return null;
    }
  };

  const preferEngJob = (list, getTitle) => {
    if (!Array.isArray(list) || list.length === 0) return null;
    return (
      list.find((j) => /(engineer|developer|frontend|full.?stack|software|tech\s*lead|react|node)/i.test(getTitle(j) || '')) ||
      list[0]
    );
  };

  // 1. AssureSoft (Drupal + Greenhouse)
  targets.push({
    ats: 'AssureSoft (Drupal/Greenhouse)',
    company: 'AssureSoft',
    url: 'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006',
    applyClickTexts: [],
  });

  // 2. Workable (Real live Education +Add & Experience +Add repeaters! Uses public widget GET endpoint)
  for (const slug of ['workable', 'payhawk', 'synthesia', 'n8n', 'pleo', 'prisma', 'safetywing', 'checkr', 'kinsta', 'ryanair', 'taxfix', 'beat', 'skroutz']) {
    const data = await fetchJson(`https://apply.workable.com/api/v1/widget/accounts/${slug}`);
    const job = preferEngJob(data?.jobs, (j) => j.title);
    if (job?.shortcode) {
      targets.push({
        ats: 'Workable',
        company: slug,
        url: `https://apply.workable.com/${slug}/j/${job.shortcode}/apply/`,
        applyClickTexts: ['Apply for this job', 'Apply now'],
      });
      break;
    }
  }

  // 3. Greenhouse (boards-api -> job-boards.greenhouse.io with Education/Employment & React Select!)
  for (const slug of ['gitlab', 'stripe', 'datadog', 'cloudflare', 'figma', 'airtable', 'twilio', 'coinbase']) {
    const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    const job = preferEngJob(data?.jobs, (j) => j.title);
    if (job?.absolute_url) {
      targets.push({
        ats: 'Greenhouse',
        company: slug,
        url: job.absolute_url,
        applyClickTexts: ['Apply for this job', 'Apply'],
      });
      break;
    }
  }

  // 4. Greenhouse #2 (distinct company / board layout)
  for (const slug of ['cloudflare', 'datadog', 'vercel', 'airtable', 'twilio', 'discord', 'robinhood']) {
    if (targets.some((t) => t.company === slug)) continue;
    const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    const job = preferEngJob(data?.jobs, (j) => j.title);
    if (job?.absolute_url) {
      targets.push({
        ats: 'Greenhouse (Board #2)',
        company: slug,
        url: job.absolute_url,
        applyClickTexts: ['Apply for this job', 'Apply'],
      });
      break;
    }
  }

  // 5. Ashby (jobs.ashbyhq.com -> /application)
  for (const slug of ['linear', 'ramp', 'posthog', 'supabase', 'retool', 'notion', 'openai', 'cursor', 'vanta']) {
    const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    const job = preferEngJob(data?.jobs, (j) => j.title);
    if (job?.applyUrl || job?.jobUrl) {
      const base = (job.applyUrl || job.jobUrl).replace(/\/+$/, '');
      targets.push({
        ats: 'Ashby',
        company: slug,
        url: base.endsWith('/application') ? base : `${base}/application`,
        applyClickTexts: ['Apply for this job', 'Application'],
      });
      break;
    }
  }

  // 6. Ashby #2 (different company with different custom questions)
  for (const slug of ['supabase', 'posthog', 'retool', 'ramp', 'vanta', 'deel', 'elevenlabs', 'perplexity']) {
    if (targets.some((t) => t.company === slug)) continue;
    const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    const job = preferEngJob(data?.jobs, (j) => j.title);
    if (job?.applyUrl || job?.jobUrl) {
      const base = (job.applyUrl || job.jobUrl).replace(/\/+$/, '');
      targets.push({
        ats: 'Ashby (Board #2)',
        company: slug,
        url: base.endsWith('/application') ? base : `${base}/application`,
        applyClickTexts: ['Apply for this job', 'Application'],
      });
      break;
    }
  }

  // 7. Lever (jobs.lever.co -> /apply)
  for (const slug of ['palantir', 'spotify', 'plaid', 'wealthsimple', 'ro', 'netflix', 'rigetti', 'kellerwilliams', 'zoox', 'color']) {
    const data = await fetchJson(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    const job = preferEngJob(data, (j) => j.text);
    if (job?.applyUrl || job?.hostedUrl) {
      targets.push({
        ats: 'Lever',
        company: slug,
        url: job.applyUrl || `${job.hostedUrl}/apply`,
        applyClickTexts: ['Apply for this job'],
      });
      break;
    }
  }

  // 8. SmartRecruiters (jobs.smartrecruiters.com -> oneclick-ui with Experience/Education repeaters!)
  for (const slug of ['Visa', 'BoschGroup', 'Square', 'Devoteam', 'Skechers', 'ServiceNow', 'Adobe', 'Canva']) {
    const data = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=10`);
    const job = preferEngJob(data?.content, (j) => j.name);
    if (job?.id) {
      targets.push({
        ats: 'SmartRecruiters',
        company: slug,
        url: `https://jobs.smartrecruiters.com/oneclick-ui/company/${slug}/publication/${job.id}`,
        fallbackUrl: `https://jobs.smartrecruiters.com/${slug}/${job.id}`,
        applyClickTexts: ["I'm interested", 'Apply now', 'Apply'],
      });
      break;
    }
  }

  // 9. Recruitee (*.recruitee.com -> /o/.../c/new)
  for (const slug of ['factorial', 'hotjar', 'storyblok', 'mews', 'personio', 'framer', 'webflow', 'payfit', 'bunq', 'mollie', 'sendcloud', 'picnic', 'backbase', 'treatwell', 'studocu']) {
    const data = await fetchJson(`https://${slug}.recruitee.com/api/offers`);
    const job = preferEngJob(data?.offers, (j) => j.title);
    if (job?.careers_apply_url || job?.careers_url) {
      targets.push({
        ats: 'Recruitee',
        company: slug,
        url: job.careers_apply_url || `${job.careers_url}/c/new`,
        applyClickTexts: ['Apply for this job', 'Apply now'],
      });
      break;
    }
  }

  // 10. Breezy HR (*.breezy.hr -> /p/.../apply)
  for (const slug of ['breezy', 'cypress', 'doist', 'buffer', 'convertkit', 'kinsta', 'close', 'toggl', 'time-doctor', 'wildbit', 'aha', 'knack', 'cyr-managment']) {
    const data = await fetchJson(`https://${slug}.breezy.hr/json`);
    const job = preferEngJob(data, (j) => j.name);
    if (job?.url) {
      const base = job.url.replace(/\/+$/, '');
      targets.push({
        ats: 'Breezy HR',
        company: slug,
        url: base.endsWith('/apply') ? base : `${base}/apply`,
        applyClickTexts: ['Apply To Position', 'Apply'],
      });
      break;
    }
  }

  // 11. Pinpoint (*.pinpointhq.com -> /en/postings/.../applications/new)
  for (const slug of ['pinpoint', 'monzo', 'marsh', 'octopusev', 'birdie', 'cleartrip', 'snyk', 'multiverse']) {
    const data = await fetchJson(`https://${slug}.pinpointhq.com/postings.json`);
    const job = preferEngJob(data?.data, (j) => j.title);
    if (job?.url) {
      targets.push({
        ats: 'Pinpoint',
        company: slug,
        url: job.url,
        applyClickTexts: ['Apply Now', 'Apply for this job', 'Apply'],
      });
      break;
    }
  }

  // 12. Lever #2 (spotify / ro / zoox) to ensure >= 10 non-CAPTCHA passing live sites across distinct companies
  for (const slug of ['spotify', 'ro', 'zoox', 'plaid', 'wealthsimple']) {
    if (targets.some((t) => t.company === slug)) continue;
    const data = await fetchJson(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    const job = preferEngJob(data, (j) => j.text);
    if (job?.applyUrl || job?.hostedUrl) {
      targets.push({
        ats: 'Lever (Board #2)',
        company: slug,
        url: job.applyUrl || `${job.hostedUrl}/apply`,
        applyClickTexts: ['Apply for this job'],
      });
      if (targets.length >= 11) break;
    }
  }

  return targets.slice(0, 12);
}

// Structured real-style candidate profile (grounded in Cristiano's Recife/Brazil Senior Full-Stack CV — NO fake Lucas Ferreira!)
const TEST_RESUME = {
  id: 'cv-qa-cristiano-eng',
  label: 'Cristiano_Soares_ENG.pdf',
  sourcePdfName: 'Cristiano_Soares_ENG.pdf',
  language: 'en',
  template: 'technical',
  updatedAt: new Date().toISOString(),
  basics: {
    fullName: 'Cristiano Soares',
    headline: 'Senior Full-Stack Engineer & Tech Lead (React, TypeScript, Node.js, AWS)',
    email: 'cristiano.soares.qa@example.com',
    phone: '+55 81 99999-0000',
    location: 'Recife, PE, Brazil',
    linkedin: 'https://www.linkedin.com/in/cybercris/',
    github: 'https://github.com/cybercris',
    portfolio: 'https://github.com/cybercris',
  },
  summary:
    'Senior Full-Stack Software Engineer with 5+ years building production React, TypeScript, Next.js, Node.js, GraphQL, Micro-Frontends, and event-driven AWS systems.',
  skills: [
    'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'GraphQL', 'REST APIs',
    'Micro-Frontends', 'Microservices', 'Event-Driven', 'Kafka', 'RabbitMQ',
    'Material UI', 'Ant Design', 'TanStack Query', 'Tailwind CSS',
    'PostgreSQL', 'MongoDB', 'Redis', 'AWS', 'Docker', 'CI/CD', 'Jest', 'Playwright',
  ],
  experiences: [
    {
      id: 'exp-1',
      company: 'TechScale Solutions',
      role: 'Senior Full-Stack Engineer',
      location: 'Recife, PE, Brazil (Remote)',
      startDate: 'Jan 2023',
      endDate: 'Present',
      current: true,
      bullets: [
        'Led Micro-Frontends architecture in React, TypeScript, and TanStack Query serving 120k+ monthly active users.',
        'Designed event-driven Node.js & GraphQL services backed by PostgreSQL, Kafka, and AWS ECS/S3.',
      ],
    },
    {
      id: 'exp-2',
      company: 'CloudBridge Digital',
      role: 'Full-Stack Software Engineer',
      location: 'Recife, PE, Brazil',
      startDate: 'Mar 2020',
      endDate: 'Dec 2022',
      current: false,
      bullets: [
        'Built reusable UI component libraries with Material UI and Ant Design, cutting new feature delivery time by 35%.',
        'Implemented automated unit and E2E testing pipelines with Jest, Playwright, and GitHub Actions.',
      ],
    },
  ],
  education: [
    {
      id: 'edu-1',
      institution: 'Universidade Federal de Pernambuco (UFPE)',
      degree: "Bachelor's Degree",
      field: 'Computer Science',
      startDate: 'Feb 2016',
      endDate: 'Dec 2020',
    },
  ],
  languages: [
    { id: 'lang-1', name: 'Portuguese', proficiency: 'Native' },
    { id: 'lang-2', name: 'English', proficiency: 'Fluent / C1' },
  ],
};

const TEST_SETTINGS = {
  contractType: 'Both',
  salaryBrlMonthly: '',
  salaryUsdYearly: '',
  noticePeriod: '2 weeks',
  workAuthorization: 'Remote contractor / Brazil',
  defaultLanguages: 'Portuguese (Native), English (Fluent)',
  lgpdAutoRedact: false,
};

async function runSiteTest(browser, ext, target, idx) {
  const slug = `${String(idx + 1).padStart(2, '0')}-${target.ats.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${target.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const context = await browser.newContext({
    viewport: { width: 1400, height: 960 },
    locale: 'en-US',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();

  const report = {
    index: idx + 1,
    ats: target.ats,
    company: target.company,
    url: target.url,
    status: 'failed',
    jobTitle: '',
    detectedLocation: '',
    detectedFieldsCount: 0,
    detectedRepeaters: { education: false, experience: false },
    heuristicMapped: 0,
    aiMapped: 0,
    flatFilled: 0,
    repeaterEducationFilled: 0,
    repeaterExperienceFilled: 0,
    repeaterFieldsFilled: 0,
    totalFilled: 0,
    missedFields: [],
    safetyChecks: {
      neverSubmitted: true,
      noLiteralLinkedin: true,
      noInflatedSalary: true,
      noPhotoUploadPollution: true,
    },
    screenshot: '',
    notes: '',
  };

  try {
    console.log(`\n[${idx + 1}] Testing ${target.ats} (${target.company}) -> ${target.url}`);
    let navOk = false;
    try {
      const resp = await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 22000 });
      navOk = Boolean(resp && resp.status() < 400);
    } catch {
      navOk = false;
    }

    if (!navOk && target.fallbackUrl) {
      report.url = target.fallbackUrl;
      await page.goto(target.fallbackUrl, { waitUntil: 'domcontentloaded', timeout: 22000 });
    }
    await page.waitForTimeout(2400);

    // Dismiss common cookie banners so buttons/inputs are clickable
    for (const cookieText of ['Accept all', 'Accept All', 'Allow all', 'Accept cookies', 'I accept', 'Got it', 'Decline', 'Reject all']) {
      try {
        const cBtn = page.locator(`button:has-text("${cookieText}")`).first();
        if (await cBtn.isVisible({ timeout: 400 })) {
          await cBtn.click({ timeout: 1000 });
          await page.waitForTimeout(300);
          break;
        }
      } catch {
        // Ignore
      }
    }

    // Run initial DOM scan; if 0 form fields yet, click Apply / Application tab (NEVER Submit!)
    let dom = await page.evaluate(`(${ext.extractLivePageDomSrc})()`);
    if ((dom.fields?.length || 0) < 2 && target.applyClickTexts?.length) {
      for (const txt of target.applyClickTexts) {
        try {
          const btn = page.locator(`a:has-text("${txt}"), button:has-text("${txt}")`).first();
          if (await btn.isVisible({ timeout: 1000 })) {
            await btn.click({ timeout: 3000 });
            await page.waitForTimeout(2600);
            break;
          }
        } catch {
          // Try next label
        }
      }
      dom = await page.evaluate(`(${ext.extractLivePageDomSrc})()`);
    }

    report.jobTitle = dom.title || '';
    report.detectedLocation = dom.detectedLocation || '';
    report.detectedFieldsCount = dom.fields?.length || 0;
    report.detectedRepeaters = dom.detectedRepeaters || { education: false, experience: false };

    const pageJob = {
      id: `qa-${slug}`,
      title: dom.title || 'Software Engineer',
      company: target.company,
      location: dom.detectedLocation || 'Remote',
      salary: dom.detectedSalary || 'Not specified',
      atsType: target.ats,
      language: 'en',
      url: page.url(),
      description: (dom.rawText || '').slice(0, 6000),
    };

    // Stage 1: Zero-token heuristics from exact extension sidepanel.js
    const heur = ext.runHeuristics(dom.fields || [], TEST_RESUME, TEST_SETTINGS, pageJob);
    report.heuristicMapped = heur.resolved.length;

    // Stage 2: Call real local /api/ai/autofill for up to 12 unresolved non-EEO fields
    const aiCandidates = (heur.unresolved || [])
      .filter((f) => !/\b(gender|race|ethnicity|veteran|disability|hispanic|latino|pronoun|sexual\s*orientation)\b/i.test(`${f.label} ${f.name}`))
      .slice(0, 12);
    let aiMapped = [];
    if (aiCandidates.length > 0) {
      try {
        const aiRes = await fetch(`${BASE_URL}/api/ai/autofill`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resume: TEST_RESUME,
            job: pageJob,
            settings: TEST_SETTINGS,
            fields: aiCandidates,
          }),
        });
        if (aiRes.ok) {
          const aiData = await aiRes.json();
          const fieldMap = new Map(aiCandidates.map((f) => [f.id, f]));
          aiMapped = (aiData.mappings || [])
            .filter((m) => m && m.value)
            .map((m) => ({
              fieldId: m.fieldId,
              label: fieldMap.get(m.fieldId)?.label || m.fieldId,
              value: m.value,
              source: 'ai',
              fieldType: fieldMap.get(m.fieldId)?.type || 'text',
              reasoning: m.reasoning || '',
            }));
        }
      } catch (e) {
        report.notes += `AI autofill call skipped: ${e.message}. `;
      }
    }
    report.aiMapped = aiMapped.length;

    const allMappings = [...heur.resolved, ...aiMapped];

    // Safety check on values before injection
    for (const m of allMappings) {
      if (/linkedin/i.test(m.label) && String(m.value).trim().toLowerCase() === 'linkedin') {
        report.safetyChecks.noLiteralLinkedin = false;
      }
      if (/salary|compensation/i.test(m.label) && /12,?100|145,?000/.test(String(m.value))) {
        report.safetyChecks.noInflatedSalary = false;
      }
      if (/photo|avatar|headshot/i.test(m.label) && m.source === 'file') {
        report.safetyChecks.noPhotoUploadPollution = false;
      }
    }

    // Stage 3: Execute REAL extension DOM injector (flat + selects + comboboxes + PDF + Education/Experience +Add repeaters!)
    const pdfBytes = ext.buildMinimalResumePdfBytes(TEST_RESUME);
    const urlBefore = page.url();
    const injectRes = await page.evaluate(
      async ({ fnSrc, mappings, bytes, cv }) => {
        const fn = eval(`(${fnSrc})`);
        return await fn(mappings, bytes, cv);
      },
      {
        fnSrc: ext.injectFieldsAndRepeatersSrc,
        mappings: allMappings,
        bytes: pdfBytes,
        cv: TEST_RESUME,
      }
    );

    report.flatFilled = injectRes.flatFilledCount || 0;
    report.repeaterEducationFilled = injectRes.repeaterEducationCount || 0;
    report.repeaterExperienceFilled = injectRes.repeaterExperienceCount || 0;
    report.repeaterFieldsFilled = injectRes.repeaterFieldCount || 0;
    report.totalFilled = injectRes.filledCount || 0;

    // Verify we NEVER navigated to a confirmation/thank-you page
    if (/thank|confirm|submitted/i.test(page.url()) && page.url() !== urlBefore) {
      report.safetyChecks.neverSubmitted = false;
    }

    const mappedIds = new Set(allMappings.map((m) => m.fieldId));
    report.missedFields = (dom.fields || [])
      .filter((f) => !mappedIds.has(f.id) && !/leave\s+this\s+field\s+blank|honeypot|\bhp_/i.test(`${f.label} ${f.name}`))
      .map((f) => `${f.label} (${f.type})`)
      .slice(0, 8);

    // Scroll to the first green-highlighted field and take a full evidence screenshot
    await page.evaluate(() => {
      const firstGreen = document.querySelector('[style*="10b981"]');
      if (firstGreen) firstGreen.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await page.waitForTimeout(300);
    const shotName = `${slug}.png`;
    await page.screenshot({ path: path.join(OUT_DIR, shotName), fullPage: false });
    report.screenshot = shotName;

    report.status = report.totalFilled >= 2 ? 'passed' : report.detectedFieldsCount === 0 ? 'blocked_or_no_form' : 'partial';
    console.log(
      `   -> ${report.status.toUpperCase()} | Title: ${report.jobTitle.slice(0, 48)} | Fields: ${report.detectedFieldsCount} | Flat filled: ${report.flatFilled} | Edu repeaters: ${report.repeaterEducationFilled} | Exp repeaters: ${report.repeaterExperienceFilled} | Total: ${report.totalFilled}`
    );
  } catch (err) {
    report.notes += err instanceof Error ? err.message : String(err);
    console.log(`   -> ERROR: ${report.notes}`);
  } finally {
    await context.close();
  }

  return report;
}

// Verify v4 4-tier OwlApply-grade Match API + render redesigned Side Panel v2.5.0 screenshot!
async function testSidePanelV25VisualAndV4Match(browser, ext) {
  console.log('\n[SidePanel v2.5.0] Testing /api/ai/match v4 (4-tier PT-BR) + rendering OwlApply-inspired Side Panel...');
  const sampleJd = `Senior Tech Lead — AssureSoft (LATAM Remote)
Requirements:
- 7+ years of backend development experience with Node.js, microservices and serverless architectures.
- Strong fullstack development experience with React and TypeScript on the frontend and Node.js and GraphQL on the backend.
- Solid expertise in GraphQL APIs, REST APIs, event-driven architectures, and Micro Frontends.
- Strong hands-on experience with AWS services, including Lambda, API Gateway, S3, DynamoDB, and RDS/Aurora.
- Experience with NoSQL databases (DynamoDB) and relational databases (PostgreSQL on RDS/Aurora).
- Strong experience with unit testing using Jest and React Testing Library, TDD, CI/CD pipelines.
- Experience evaluating and leveraging AI-assisted coding tools, including Claude Code, GitHub Copilot, and MCP.
Nice to have:
- Experience with Frontend UI libraries (MUI / Ant Design / TanStack).
Responsibilities:
- Lead technical architecture decisions for high-traffic React and Node.js web applications.
- Design scalable REST and GraphQL APIs and event-driven microservices on AWS.
- Mentor senior and mid-level engineers through code reviews, RFCs, and architectural standards.
- Collaborate with product managers and designers to translate complex requirements into intuitive interfaces.
- Drive automated test coverage, CI/CD reliability, and frontend rendering performance.`;

  const matchRes = await fetch(`${BASE_URL}/api/ai/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      resume: TEST_RESUME,
      job: {
        id: 'assuresoft-v4',
        title: 'Senior Tech Lead',
        company: 'AssureSoft',
        location: 'LATAM · Remote',
        salary: 'Not specified',
        atsType: 'Greenhouse',
        language: 'en',
        url: 'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006',
        description: sampleJd,
      },
      uiLocale: 'pt-BR',
      mode: 'fast',
    }),
  });
  const evidence = await matchRes.json();
  const score = ext.computeMatchScore(evidence);
  console.log(
    `   -> Match v4: Overall ${score.overallScore}% | Skills ${score.matchedSkillsCount}/${score.totalSkillsCount} | Reqs ${score.matchedRequirementsCount}/${score.totalRequirementsCount} | Resps ${score.matchedResponsibilitiesCount}/${score.totalResponsibilitiesCount}`
  );

  // Render the ACTUAL sidepanel.html + sidepanel.css + sidepanel.js with mocked chrome.* APIs to visually inspect the redesign!
  const context = await browser.newContext({ viewport: { width: 420, height: 920 } });
  const page = await context.newPage();
  const spHtml = fs.readFileSync(path.resolve(process.cwd(), 'vagapilot-extension', 'sidepanel.html'), 'utf8');
  const spCss = fs.readFileSync(path.resolve(process.cwd(), 'vagapilot-extension', 'sidepanel.css'), 'utf8');
  const spJs = fs.readFileSync(path.resolve(process.cwd(), 'vagapilot-extension', 'sidepanel.js'), 'utf8');

  const jobUrl = 'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006';
  const cacheEntry = {
    job: {
      id: 'job-' + jobUrl,
      title: 'Senior Tech Lead',
      company: 'AssureSoft',
      location: 'LATAM · Remote',
      salary: 'Salário não informado',
      atsType: 'Greenhouse',
      language: 'en',
      url: jobUrl,
      description: sampleJd,
    },
    evidence,
    savedAt: Date.now(),
    savedToTracker: false,
  };
  const cacheKey = `${jobUrl}::${TEST_RESUME.id}::pt-BR`;

  const chromeMockScript = `
    window.chrome = {
      storage: {
        local: {
          get: async () => ({
            vp_apiOrigin: ${JSON.stringify(BASE_URL)},
            vp_locale: 'pt-BR',
            vp_resumes: ${JSON.stringify([TEST_RESUME])},
            vp_activeResumeId: ${JSON.stringify(TEST_RESUME.id)},
            vp_settings: ${JSON.stringify(TEST_SETTINGS)},
            vp_autoScanOnJob: false,
            vp_scan_cache_v4: { ${JSON.stringify(cacheKey)}: ${JSON.stringify(cacheEntry)} },
          }),
          set: async () => {},
          remove: async () => {},
        },
        onChanged: { addListener: () => {} },
      },
      tabs: {
        query: async () => [{ id: 1, url: ${JSON.stringify(jobUrl)}, title: 'Senior Tech Lead | AssureSoft' }],
        create: async () => {},
        onActivated: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
      },
      runtime: {
        getURL: (p) => p,
        onMessage: { addListener: () => {} },
      },
      scripting: { executeScript: async () => [] },
    };
  `;

  const inlineDoc = spHtml
    .replace('<link rel="stylesheet" href="sidepanel.css" />', () => `<style>${spCss}</style><script>${chromeMockScript}</script>`)
    .replace('<script src="sidepanel.js"></script>', () => `<script>${spJs}</script>`);

  await page.setContent(inlineDoc, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, 'sidepanel-v25-top.png'), fullPage: false });
  await page.evaluate(() => {
    const body = document.getElementById('panel-body');
    if (body) body.scrollTop = 520;
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT_DIR, 'sidepanel-v25-requirements.png'), fullPage: false });
  await context.close();

  return { score, evidenceSummary: {
    skills: evidence.skills?.length || 0,
    requirements: evidence.requirements?.length || 0,
    responsibilities: evidence.responsibilities?.length || 0,
    has4TierRatings: (evidence.requirements || []).every((r) => ['excellent', 'good', 'fair', 'missing'].includes(r.rating)),
  }};
}

// Also test a realistic Workable-style Education/Experience +Add repeater fixture page (matching user's Screenshot 3!)
async function testWorkableRepeaterFixture(browser, ext) {
  console.log('\n[Repeater Check] Testing Workable-exact Photo + Education (+Add) + Experience (+Add) fixture...');
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  const fixtureHtml = `<!doctype html>
  <html><head><title>Senior Software Engineer - Apply</title>
  <style>
    body { font-family: Inter, sans-serif; max-width: 720px; margin: 24px auto; color: #1f2937; }
    .section { border-top: 1px solid #e5e7eb; padding: 16px 0; }
    .row { display: flex; justify-content: space-between; align-items: center; }
    .card { border: 1px solid #d1d5db; border-radius: 8px; padding: 12px; margin-top: 10px; background: #f9fafb; display: grid; gap: 8px; }
    input, textarea, select { width: 100%; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box; }
    button { padding: 6px 14px; border-radius: 6px; border: 1px solid #047857; background: #fff; color: #047857; cursor: pointer; font-weight: 600; }
  </style></head>
  <body>
    <h1>Senior Full-Stack Engineer</h1>
    <p>Remote LATAM. We need React, TypeScript, Node.js, AWS, GraphQL, and strong experience shipping web apps.</p>
    <form>
      <div class="section">
        <label for="photo">Photo (Optional)</label>
        <input id="photo" name="avatar" type="file" accept="image/*" />
      </div>
      <div class="section">
        <label for="first_name">First name *</label><input id="first_name" name="first_name" type="text" required />
        <label for="last_name">Last name *</label><input id="last_name" name="last_name" type="text" required />
        <label for="email">Email *</label><input id="email" name="email" type="email" required />
        <label for="phone">Phone</label><input id="phone" name="phone" type="tel" />
        <label for="resume">Resume / CV *</label><input id="resume" name="resume" type="file" accept=".pdf,.doc,.docx" required />
      </div>
      <div class="section" data-ui="education">
        <div class="row"><h3>Education (Optional)</h3><button type="button" id="add-edu">+ Add</button></div>
        <div id="edu-list"></div>
      </div>
      <div class="section" data-ui="experience">
        <div class="row"><h3>Experience (Optional)</h3><button type="button" id="add-exp">+ Add</button></div>
        <div id="exp-list"></div>
      </div>
      <button type="submit" style="margin-top:16px;background:#047857;color:#fff;">Submit application</button>
    </form>
    <script>
      document.getElementById('add-edu').addEventListener('click', () => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = '<label>School <input name="school" type="text" /></label>'
          + '<label>Field of study <input name="field_of_study" type="text" /></label>'
          + '<label>Degree <input name="degree" type="text" /></label>'
          + '<label>Start date <input name="start_date" type="month" /></label>'
          + '<label>End date <input name="end_date" type="month" /></label>'
          + '<button type="button" class="save-sub">Save</button>';
        card.querySelector('.save-sub').addEventListener('click', () => { card.dataset.saved = 'true'; });
        document.getElementById('edu-list').appendChild(card);
      });
      document.getElementById('add-exp').addEventListener('click', () => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = '<label>Title <input name="title" type="text" /></label>'
          + '<label>Company <input name="company" type="text" /></label>'
          + '<label>Location <input name="location" type="text" /></label>'
          + '<label>Start date <input name="start_date" type="month" /></label>'
          + '<label>End date <input name="end_date" type="month" /></label>'
          + '<label><input name="current" type="checkbox" /> I currently work here</label>'
          + '<label>Summary <textarea name="summary"></textarea></label>'
          + '<button type="button" class="save-sub">Save</button>';
        card.querySelector('.save-sub').addEventListener('click', () => { card.dataset.saved = 'true'; });
        document.getElementById('exp-list').appendChild(card);
      });
    </script>
  </body></html>`;

  await page.setContent(fixtureHtml, { waitUntil: 'domcontentloaded' });
  const dom = await page.evaluate(`(${ext.extractLivePageDomSrc})()`);
  const heur = ext.runHeuristics(dom.fields || [], TEST_RESUME, TEST_SETTINGS, { language: 'en' });
  const pdfBytes = ext.buildMinimalResumePdfBytes(TEST_RESUME);
  const res = await page.evaluate(
    async ({ fnSrc, mappings, bytes, cv }) => {
      const fn = eval(`(${fnSrc})`);
      return await fn(mappings, bytes, cv);
    },
    { fnSrc: ext.injectFieldsAndRepeatersSrc, mappings: heur.resolved, bytes: pdfBytes, cv: TEST_RESUME }
  );

  const verification = await page.evaluate(() => ({
    photoFilesCount: document.getElementById('photo').files.length,
    resumeFileName: document.getElementById('resume').files[0]?.name || '',
    eduCards: document.querySelectorAll('#edu-list .card').length,
    eduSchool: document.querySelector('#edu-list input[name="school"]')?.value || '',
    eduField: document.querySelector('#edu-list input[name="field_of_study"]')?.value || '',
    eduDegree: document.querySelector('#edu-list input[name="degree"]')?.value || '',
    eduStart: document.querySelector('#edu-list input[name="start_date"]')?.value || '',
    eduEnd: document.querySelector('#edu-list input[name="end_date"]')?.value || '',
    expCards: document.querySelectorAll('#exp-list .card').length,
    exp1Title: document.querySelectorAll('#exp-list input[name="title"]')[0]?.value || '',
    exp1Company: document.querySelectorAll('#exp-list input[name="company"]')[0]?.value || '',
    exp1Current: document.querySelectorAll('#exp-list input[name="current"]')[0]?.checked || false,
    exp2Company: document.querySelectorAll('#exp-list input[name="company"]')[1]?.value || '',
  }));

  await page.screenshot({ path: path.join(OUT_DIR, 'fixture-workable-repeaters.png'), fullPage: true });
  await context.close();
  console.log('   -> Repeater fixture verified:', JSON.stringify(verification));
  return { injectResult: res, verification };
}

async function main() {
  const ext = loadExtensionFunctions();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });

  try {
    const sidePanelTest = await testSidePanelV25VisualAndV4Match(browser, ext);
    const repeaterFixture = await testWorkableRepeaterFixture(browser, ext);

    console.log('\nDiscovering 10+ live public ATS job forms...');
    const targets = await discoverLiveJobTargets();
    console.log(`Discovered ${targets.length} live job targets:`, targets.map((t) => `${t.ats} (${t.company})`).join(', '));

    const results = [];
    for (let i = 0; i < targets.length; i += 1) {
      const r = await runSiteTest(browser, ext, targets[i], i);
      results.push(r);
    }

    const passedCount = results.filter((r) => r.status === 'passed').length;
    const summary = {
      generatedAt: new Date().toISOString(),
      totalSitesTested: results.length,
      passedSites: passedCount,
      sidePanelV25: sidePanelTest,
      workableRepeaterFixture: repeaterFixture,
      sites: results,
    };

    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(summary, null, 2), 'utf8');

    const mdLines = [
      '# VagaPilot 10-Site Real ATS Autofill & Side Panel v2.5.0 Report',
      '',
      `- **Generated:** ${summary.generatedAt}`,
      `- **Live Sites Tested:** ${results.length} (${passedCount} passed)`,
      `- **Side Panel v2.5.0 Match v4:** Overall **${sidePanelTest.score.overallScore}%** | Skills ${sidePanelTest.score.matchedSkillsCount}/${sidePanelTest.score.totalSkillsCount} | Requirements ${sidePanelTest.score.matchedRequirementsCount}/${sidePanelTest.score.totalRequirementsCount} | Responsibilities ${sidePanelTest.score.matchedResponsibilitiesCount}/${sidePanelTest.score.totalResponsibilitiesCount} | 4-Tier Ratings: ${sidePanelTest.evidenceSummary.has4TierRatings ? 'YES' : 'NO'}`,
      `- **Workable Photo + Education (+Add) + Experience (+Add) Repeater Fixture:** Photo untouched=${repeaterFixture.verification.photoFilesCount === 0}, Edu cards=${repeaterFixture.verification.eduCards} (${repeaterFixture.verification.eduSchool}), Exp cards=${repeaterFixture.verification.expCards} (${repeaterFixture.verification.exp1Company}, ${repeaterFixture.verification.exp2Company})`,
      '',
      '| # | ATS | Company | Job Title | Fields | Flat Filled | Edu (+Add) | Exp (+Add) | Total Filled | Status |',
      '|---|---|---|---|---:|---:|---:|---:|---:|---|',
      ...results.map((r) =>
        `| ${r.index} | ${r.ats} | ${r.company} | ${r.jobTitle.slice(0, 36).replace(/\|/g, '/')} | ${r.detectedFieldsCount} | ${r.flatFilled} | ${r.repeaterEducationFilled} | ${r.repeaterExperienceFilled} | ${r.totalFilled} | ${r.status} |`
      ),
      '',
      '## Missed Fields & Diagnostics by Site',
      ...results.map((r) =>
        `### ${r.index}. ${r.ats} — ${r.company}\n- URL: ${r.url}\n- Repeaters detected: edu=${r.detectedRepeaters.education}, exp=${r.detectedRepeaters.experience}\n- Missed fields: ${r.missedFields.length ? r.missedFields.join(', ') : 'None'}\n- Safety: ${JSON.stringify(r.safetyChecks)}\n- Notes: ${r.notes || 'OK'}\n`
      ),
    ];
    fs.writeFileSync(path.join(OUT_DIR, 'report.md'), mdLines.join('\n'), 'utf8');
    console.log(`\nReport written to ${path.join(OUT_DIR, 'report.md')} (${passedCount}/${results.length} live sites passed)`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
