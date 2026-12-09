import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateRealisticMarketSalary,
  formatBrlAmount,
  formatBrlRange,
  isCurrentSalaryQuestion,
  isMotivationQuestion,
  pickMotivationAnswer,
  extractCountryFromLocation,
  isUneditedTemplateSalary,
  normalizeValidProfileUrl,
  parseResumeDateParts,
  resolveEducationRepeaterField,
  resolveExperienceRepeaterField,
  runHeuristicAutofill,
} from './autofillEngine';
import { createSampleSeniorFullStackResume, SIMULATOR_JOBS } from './sampleData';
import { DEFAULT_SETTINGS } from './storage';
import type { JobPosting, SimulatorFormField } from './types';

test('maps standard Ashby EN fields deterministically and routes auto salary + screening questions to AI', () => {
  const resume = createSampleSeniorFullStackResume();
  const job = SIMULATOR_JOBS.ashby;
  const { resolved, unresolved } = runHeuristicAutofill(
    job.applicationFields!,
    resume,
    DEFAULT_SETTINGS,
    job
  );

  const byId = new Map(resolved.map((m) => [m.fieldId, m]));
  assert.equal(byId.get('fullName')?.value, resume.basics.fullName);
  assert.equal(byId.get('fullName')?.source, 'heuristic');
  assert.equal(byId.get('email')?.value, resume.basics.email);
  assert.equal(byId.get('resumeFile')?.source, 'file');
  assert.equal(byId.get('resumeFile')?.value, resume.sourcePdfName);

  // Default salary is Auto (Market-Calibrated) so salaryExpectation routes to Stage 2 AI along with screening fields
  const unresolvedIds = unresolved.map((f) => f.id);
  assert.deepEqual(unresolvedIds, ['salaryExpectation', 'tsYears', 'usOverlap', 'q1', 'q2']);

  // When user locks a custom explicit salary override, heuristics fill it directly
  const customRes = runHeuristicAutofill(
    job.applicationFields!,
    resume,
    { ...DEFAULT_SETTINGS, salaryUsdYearly: '$95,000 USD/year' },
    job
  );
  const customById = new Map(customRes.resolved.map((m) => [m.fieldId, m]));
  assert.equal(customById.get('salaryExpectation')?.value, '$95,000 USD/year');
});

test('maps Gupy PT-BR fields including English level, availability, custom BRL salary, and CLT/PJ contract', () => {
  const resume = createSampleSeniorFullStackResume();
  const job = SIMULATOR_JOBS.gupy;
  const { resolved, unresolved } = runHeuristicAutofill(
    job.applicationFields!,
    resume,
    { ...DEFAULT_SETTINGS, contractType: 'PJ', salaryBrlMonthly: 'R$ 21.000/mês' },
    job
  );

  const byId = new Map(resolved.map((m) => [m.fieldId, m]));
  assert.equal(byId.get('contractType')?.value, 'PJ');
  assert.equal(byId.get('salaryExpectation')?.value, 'R$ 21.000/mês');
  assert.equal(byId.get('englishLevel')?.value, 'Fluente');
  assert.equal(byId.get('availability')?.value, '30 dias');
  assert.deepEqual(
    unresolved.map((f) => f.id),
    ['q1', 'q2']
  );
});

test('maps real AssureSoft Greenhouse fields, routes auto salary to AI calibration, rejects literal "LinkedIn", and skips honeypot', () => {
  const resume = {
    ...createSampleSeniorFullStackResume(),
    basics: {
      ...createSampleSeniorFullStackResume().basics,
      linkedin: 'LinkedIn', // Simulates broken PDF anchor-word extraction
    },
  };
  const job: JobPosting = {
    id: 'assuresoft-4730866006',
    title: 'Senior Tech Lead',
    company: 'AssureSoft',
    location: 'LATAM',
    salary: 'Not specified',
    atsType: 'Greenhouse',
    language: 'en',
    url: 'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006',
    description: 'Senior Tech Lead with React, TypeScript, Node.js, GraphQL, event-driven architectures, AWS, DynamoDB.',
  };

  const fields: SimulatorFormField[] = [
    { id: 'edit-first-name', name: 'first_name', label: 'First Name', type: 'text', required: true },
    { id: 'edit-last-name', name: 'last_name', label: 'Last Name', type: 'text', required: true },
    { id: 'edit-email', name: 'email', label: 'Email', type: 'text', required: true },
    { id: 'edit-phone', name: 'phone', label: 'Phone', type: 'text', required: true },
    {
      id: 'edit-question-8831275006',
      name: 'question_8831275006',
      label: 'What is your salary expectation? (Monthly and in USD)',
      type: 'text',
      required: true,
    },
    {
      id: 'edit-question-8831276006',
      name: 'question_8831276006',
      label: 'What is your English level?',
      type: 'select',
      required: true,
      options: ['- Select -', 'None', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
    },
    {
      id: 'edit-question-8831277006',
      name: 'question_8831277006',
      label: 'Country (Residence)',
      type: 'text',
      required: true,
    },
    {
      id: 'edit-question-8831278006',
      name: 'question_8831278006',
      label: 'Linkedin URL',
      type: 'text',
      required: true,
    },
    {
      id: 'edit-resume-upload',
      name: 'files[resume]',
      label: 'Resume/CV',
      type: 'file',
      required: true,
    },
    {
      id: 'edit-url',
      name: 'url',
      label: 'Leave this field blank',
      type: 'text',
      required: false,
    },
  ];

  // Even if legacy template "$145,000 USD/year" is still in stored settings, it must NOT stamp "$12,100 USD/month"
  const legacySettings = { ...DEFAULT_SETTINGS, salaryUsdYearly: '$145,000 USD/year' };
  const { resolved, unresolved } = runHeuristicAutofill(fields, resume, legacySettings, job);
  const byId = new Map(resolved.map((m) => [m.fieldId, m]));

  assert.equal(byId.get('edit-first-name')?.value, 'Lucas');
  assert.equal(byId.get('edit-last-name')?.value, 'Andrade Ferreira');
  assert.equal(byId.get('edit-email')?.value, resume.basics.email);
  assert.equal(byId.get('edit-phone')?.value, resume.basics.phone);
  assert.equal(byId.get('edit-question-8831276006')?.value, 'C1');
  assert.equal(byId.get('edit-question-8831277006')?.value, 'Brazil');
  assert.equal(byId.get('edit-resume-upload')?.source, 'file');
  assert.equal(byId.get('edit-resume-upload')?.value, resume.sourcePdfName);
  assert.equal(byId.has('edit-url'), false);
  // Salary (legacy template) & invalid literal "LinkedIn" are both held out of heuristics
  assert.equal(byId.has('edit-question-8831275006'), false);
  assert.equal(byId.has('edit-question-8831278006'), false);
  assert.deepEqual(
    unresolved.map((f) => f.id),
    ['edit-question-8831275006', 'edit-question-8831278006']
  );

  // Market calibration engine produces realistic LATAM nearshore Tech Lead Monthly USD (~$6,000–$7,600), NEVER $12,100
  const est = estimateRealisticMarketSalary(
    resume,
    job,
    'What is your salary expectation? (Monthly and in USD)',
    DEFAULT_SETTINGS
  );
  assert.equal(est.marketSegment, 'latam_nearshore');
  assert.equal(est.currency, 'USD');
  assert.equal(est.cadence, 'monthly');
  const numericAmount = Number(est.value.replace(/[^0-9]/g, ''));
  assert.ok(
    numericAmount >= 6000 && numericAmount <= 7800,
    `Expected realistic LATAM nearshore monthly USD ($6,000-$7,800), got ${est.value}`
  );
  assert.ok(est.reasoning.toLowerCase().includes('assuresoft'));
});

test('normalizeValidProfileUrl rejects placeholder words and validates real URLs', () => {
  assert.equal(normalizeValidProfileUrl('LinkedIn', 'linkedin'), null);
  assert.equal(normalizeValidProfileUrl('GitHub', 'github'), null);
  assert.equal(normalizeValidProfileUrl('https://linkedin.com/in/cristiano-soares', 'linkedin'), 'https://linkedin.com/in/cristiano-soares');
  assert.equal(normalizeValidProfileUrl('linkedin.com/in/cristiano-soares', 'linkedin'), 'https://linkedin.com/in/cristiano-soares');
  assert.equal(isUneditedTemplateSalary('$145,000 USD/year'), true);
  assert.equal(isUneditedTemplateSalary('$6,800 USD/month'), false);
});

test('extractCountryFromLocation normalizes Brazilian and international locations cleanly', () => {
  assert.equal(extractCountryFromLocation('São Paulo, SP, Brazil (Remote — Americas / LATAM)', false), 'Brazil');
  assert.equal(extractCountryFromLocation('Curitiba, PR', true), 'Brasil');
  assert.equal(extractCountryFromLocation('Lisbon, Portugal', false), 'Portugal');
});

test('parseResumeDateParts and Education/Experience repeater mappers resolve Workable & Greenhouse fields accurately', () => {
  const resume = createSampleSeniorFullStackResume();
  const ptDate = parseResumeDateParts('Mai 2022');
  assert.equal(ptDate.year, '2022');
  assert.equal(ptDate.monthNumber, 5);
  assert.equal(ptDate.isoMonth, '2022-05');
  assert.equal(ptDate.slashMonthYear, '05/2022');

  const presentDate = parseResumeDateParts('Present');
  assert.equal(presentDate.isPresent, true);

  const edu = resume.education[0];
  assert.equal(
    resolveEducationRepeaterField(edu, { keyText: 'school institution', inputType: 'text' }),
    edu.institution
  );
  assert.equal(
    resolveEducationRepeaterField(edu, { keyText: 'field of study major', inputType: 'text' }),
    edu.field
  );
  assert.equal(
    resolveEducationRepeaterField(edu, {
      keyText: 'degree',
      inputType: 'select',
      options: ['Select', "Bachelor's", "Master's", 'Doctorate'],
    }),
    "Bachelor's"
  );

  const exp = resume.experiences[0];
  assert.equal(
    resolveExperienceRepeaterField(exp, { keyText: 'job title role', inputType: 'text' }),
    exp.role
  );
  assert.equal(
    resolveExperienceRepeaterField(exp, { keyText: 'company employer', inputType: 'text' }),
    exp.company
  );
  assert.equal(
    resolveExperienceRepeaterField(exp, { keyText: 'i currently work here', inputType: 'checkbox' }),
    true
  );
  const summary = resolveExperienceRepeaterField(exp, { keyText: 'summary description', inputType: 'textarea' });
  assert.equal(typeof summary, 'string');
  assert.ok((summary as string).includes(exp.bullets[0].slice(0, 20)));
});

test('application profile answers current salary, salary range and motivation (Gupy-style questions)', () => {
  const resume = createSampleSeniorFullStackResume();
  const job = SIMULATOR_JOBS.gupy;
  const fields: SimulatorFormField[] = [
    { id: 'q_current', name: 'q_current', label: 'Qual a sua última / atual remuneração?', type: 'text', required: true },
    { id: 'q_expect', name: 'q_expect', label: 'Qual a sua expectativa salarial?', type: 'text', required: true },
    {
      id: 'q_motiv',
      name: 'q_motiv',
      label: 'Quais foram os principais fatores que influenciaram a sua candidatura nesta vaga?',
      type: 'select',
      required: true,
      options: ['Remuneração / benefícios', 'Crescimento profissional', 'Outros'],
    },
  ];
  const settings = {
    ...DEFAULT_SETTINGS,
    salaryBrlMonthly: '',
    currentSalaryBrlMonthly: '8500',
    expectedSalaryRangeBrl: '9.000 a 11k',
    applicationMotivations: 'Crescimento profissional, cultura, inovação',
  };
  const { resolved } = runHeuristicAutofill(fields, resume, settings, job);
  const byId = new Map(resolved.map((m) => [m.fieldId, m]));
  assert.equal(byId.get('q_current')?.value, 'R$ 8.500,00 por mês');
  assert.equal(byId.get('q_expect')?.value, 'Entre R$ 9.000,00 e R$ 11.000,00 por mês');
  assert.equal(byId.get('q_motiv')?.value, 'Crescimento profissional');
});

test('profile helpers: question detection, BRL formatting, motivation picking', () => {
  assert.equal(isCurrentSalaryQuestion('qual a sua última remuneração'), true);
  assert.equal(isCurrentSalaryQuestion('what is your current salary?'), true);
  assert.equal(isCurrentSalaryQuestion('pretensão salarial atual'), false);
  assert.equal(isCurrentSalaryQuestion('nome completo'), false);
  assert.equal(isMotivationQuestion('why do you want to join us?'), true);
  assert.equal(formatBrlAmount('R$ 8.500,00'), 'R$ 8.500,00 por mês');
  assert.equal(formatBrlAmount('a combinar'), 'a combinar');
  assert.equal(formatBrlRange('9000-11000'), 'Entre R$ 9.000,00 e R$ 11.000,00 por mês');
  assert.equal(formatBrlRange('13 mil'), 'R$ 13.000,00 por mês');
  assert.equal(formatBrlRange(''), '');
  assert.equal(pickMotivationAnswer(undefined, 'Crescimento, inovação'), 'Crescimento, inovação');
  assert.equal(pickMotivationAnswer(['A', 'B'], 'Crescimento'), '');
  assert.equal(pickMotivationAnswer(['x'], ' , '), '');
});
