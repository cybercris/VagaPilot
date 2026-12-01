import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCountryFromLocation,
  runHeuristicAutofill,
} from './autofillEngine';
import { createSampleSeniorFullStackResume, SIMULATOR_JOBS } from './sampleData';
import { DEFAULT_SETTINGS } from './storage';
import type { JobPosting, SimulatorFormField } from './types';

test('maps standard Ashby EN fields deterministically and leaves screening questions for AI', () => {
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
  assert.equal(byId.get('salaryExpectation')?.value, DEFAULT_SETTINGS.salaryUsdYearly);
  assert.equal(byId.get('resumeFile')?.source, 'file');
  assert.equal(byId.get('resumeFile')?.value, resume.sourcePdfName);

  // Unresolved should include the custom dropdowns + 2 open-ended questions
  const unresolvedIds = unresolved.map((f) => f.id);
  assert.deepEqual(unresolvedIds, ['tsYears', 'usOverlap', 'q1', 'q2']);
});

test('maps Gupy PT-BR fields including English level, availability, BRL salary, and CLT/PJ contract', () => {
  const resume = createSampleSeniorFullStackResume();
  const job = SIMULATOR_JOBS.gupy;
  const { resolved, unresolved } = runHeuristicAutofill(
    job.applicationFields!,
    resume,
    { ...DEFAULT_SETTINGS, contractType: 'PJ' },
    job
  );

  const byId = new Map(resolved.map((m) => [m.fieldId, m]));
  assert.equal(byId.get('contractType')?.value, 'PJ');
  assert.equal(byId.get('salaryExpectation')?.value, DEFAULT_SETTINGS.salaryBrlMonthly);
  assert.equal(byId.get('englishLevel')?.value, 'Fluente');
  assert.equal(byId.get('availability')?.value, '30 dias');
  assert.deepEqual(
    unresolved.map((f) => f.id),
    ['q1', 'q2']
  );
});

test('maps real AssureSoft Greenhouse fields (Country (Residence), English CEFR select, Monthly USD, CV file) and skips honeypot', () => {
  const resume = createSampleSeniorFullStackResume();
  const job: JobPosting = {
    id: 'assuresoft-4730866006',
    title: 'Senior Tech Lead',
    company: 'AssureSoft',
    location: 'LATAM',
    salary: 'Not specified',
    atsType: 'Greenhouse',
    language: 'en',
    url: 'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006',
    description: 'Senior Tech Lead with React, TypeScript, Node.js, GraphQL, AWS.',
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

  const { resolved, unresolved } = runHeuristicAutofill(fields, resume, DEFAULT_SETTINGS, job);
  const byId = new Map(resolved.map((m) => [m.fieldId, m]));

  assert.equal(byId.get('edit-first-name')?.value, 'Lucas');
  assert.equal(byId.get('edit-last-name')?.value, 'Andrade Ferreira');
  assert.equal(byId.get('edit-email')?.value, resume.basics.email);
  assert.equal(byId.get('edit-phone')?.value, resume.basics.phone);
  assert.equal(byId.get('edit-question-8831275006')?.value, '$12,100 USD/month');
  assert.equal(byId.get('edit-question-8831276006')?.value, 'C1');
  assert.equal(byId.get('edit-question-8831277006')?.value, 'Brazil');
  assert.equal(byId.get('edit-question-8831278006')?.value, resume.basics.linkedin);
  assert.equal(byId.get('edit-resume-upload')?.source, 'file');
  assert.equal(byId.get('edit-resume-upload')?.value, resume.sourcePdfName);
  assert.equal(byId.has('edit-url'), false);
  assert.equal(unresolved.length, 0);
});

test('extractCountryFromLocation normalizes Brazilian and international locations cleanly', () => {
  assert.equal(extractCountryFromLocation('São Paulo, SP, Brazil (Remote — Americas / LATAM)', false), 'Brazil');
  assert.equal(extractCountryFromLocation('Curitiba, PR', true), 'Brasil');
  assert.equal(extractCountryFromLocation('Lisbon, Portugal', false), 'Portugal');
});
