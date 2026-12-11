import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildTrackedJobDocPayload, trackedJobFromDoc } from './trackedJobDoc';
import type { TrackedJob } from './types';

const SERVER_TS = { __serverTimestamp: true };

function sampleJob(overrides: Partial<TrackedJob> = {}): TrackedJob {
  return {
    id: 'job-123',
    title: 'Senior Frontend Engineer',
    company: 'Acme',
    location: 'Remote',
    salary: '',
    atsType: 'Greenhouse',
    language: 'en',
    url: 'https://boards.greenhouse.io/acme/jobs/1',
    description: 'Build things.',
    stage: 'Interview',
    createdAt: '2026-12-01T10:00:00.000Z',
    appliedAt: '2026-12-02T10:00:00.000Z',
    notes: 'Call scheduled',
    recruiterName: 'Ana Ribeiro',
    recruiterAgency: 'Hunter Partners',
    viaHunter: true,
    ...overrides,
  };
}

test('tracked job survives a save -> read round trip including recruiter fields', () => {
  const job = sampleJob();
  const { safeId, payload } = buildTrackedJobDocPayload('uid-1', job, SERVER_TS);
  assert.equal(safeId, 'job-123');
  assert.equal(payload.ownerUid, 'uid-1');
  assert.equal(payload.serverUpdatedAt, SERVER_TS);

  const roundTrip = trackedJobFromDoc(payload, safeId);
  for (const key of Object.keys(job) as (keyof TrackedJob)[]) {
    assert.deepEqual(roundTrip[key], job[key], `field "${key}" was lost or changed in cloud sync`);
  }
});

test('recruiter fields are omitted when empty and clamped when oversized', () => {
  const { payload: empty } = buildTrackedJobDocPayload(
    'uid-1',
    sampleJob({ recruiterName: undefined, recruiterAgency: '', viaHunter: false }),
    SERVER_TS
  );
  assert.equal('recruiterName' in empty, false);
  assert.equal('recruiterAgency' in empty, false);
  assert.equal('viaHunter' in empty, false);

  const { payload: big } = buildTrackedJobDocPayload(
    'uid-1',
    sampleJob({ recruiterName: 'x'.repeat(500), recruiterAgency: 'y'.repeat(500) }),
    SERVER_TS
  );
  assert.equal((big.recruiterName as string).length, 160);
  assert.equal((big.recruiterAgency as string).length, 200);
});

test('every field written by the payload builder is allowed by firestore.rules (create and update)', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const start = rules.indexOf('function isValidTrackedJob');
  const end = rules.indexOf('function isValidInterviewReport');
  const validator = rules.slice(start, end);
  const createAllowList = validator.slice(validator.indexOf('data.keys().hasOnly(['));
  const matchStart = rules.indexOf('match /users/{userId}/trackedJobs/{jobId}');
  const updateBlock = rules.slice(matchStart, rules.indexOf('match /users/{userId}/interviewReports'));

  const { payload } = buildTrackedJobDocPayload('uid-1', sampleJob({ closedSubStatus: 'Rejected', matchScore: 80 }), SERVER_TS);
  for (const key of Object.keys(payload)) {
    assert.match(createAllowList, new RegExp(`'${key}'`), `create rule rejects field "${key}"`);
    if (key !== 'id' && key !== 'ownerUid' && key !== 'createdAt') {
      assert.match(updateBlock, new RegExp(`'${key}'`), `update rule rejects field "${key}"`);
    }
  }
  assert.match(validator, /isOptionalString\(data, 'recruiterName', 160\)/);
  assert.match(validator, /isOptionalString\(data, 'recruiterAgency', 200\)/);
  assert.match(validator, /!\('viaHunter' in data\) \|\| data\.viaHunter is bool/);
});
