import test from 'node:test';
import assert from 'node:assert/strict';
import { runHeuristicAutofill } from './autofillEngine';
import { createSampleSeniorFullStackResume, SIMULATOR_JOBS } from './sampleData';
import { DEFAULT_SETTINGS } from './storage';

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

test('maps Gupy PT-BR fields using BRL salary and Brazilian CLT/PJ contract option', () => {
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
  assert.deepEqual(
    unresolved.map((f) => f.id),
    ['englishLevel', 'availability', 'q1', 'q2']
  );
});
