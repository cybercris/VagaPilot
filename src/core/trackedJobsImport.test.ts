import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalTrackedUrl, mergeTrackedJobs, parseTrackedJobsImport } from './trackedJobsImport.ts';
import type { TrackedJob } from './types.ts';

const NOW = '2026-12-09T12:00:00.000Z';
const base = (over: Partial<TrackedJob>): TrackedJob => ({
  id: 'a',
  title: 'Senior Engineer',
  company: 'Acme',
  location: 'Remote',
  salary: '',
  atsType: 'Gupy',
  language: 'pt-BR',
  description: '',
  stage: 'Bookmarked',
  createdAt: '2026-12-01T00:00:00.000Z',
  notes: '',
  ...over,
});

test('parse accepts an array and a { trackedJobs } bundle, dropping invalid records', () => {
  const arr = parseTrackedJobsImport(
    JSON.stringify([{ title: 'Dev', company: 'X', stage: 'Applied' }, { title: '' }, null]),
    NOW
  );
  assert.equal(arr.length, 1);
  assert.equal(arr[0].stage, 'Applied');
  assert.equal(arr[0].createdAt, NOW);
  const bundle = parseTrackedJobsImport(JSON.stringify({ trackedJobs: [{ title: 'Dev', company: 'X' }] }), NOW);
  assert.equal(bundle[0].stage, 'Bookmarked');
  assert.throws(() => parseTrackedJobsImport('{"foo":1}'));
});

test('parse sanitizes enums and rejects non-http urls', () => {
  const [j] = parseTrackedJobsImport(
    JSON.stringify([{ title: 'T', company: 'C', stage: 'Hacked', atsType: 'Evil', url: 'javascript:alert(1)' }]),
    NOW
  );
  assert.equal(j.stage, 'Bookmarked');
  assert.equal(j.atsType, 'Other');
  assert.equal(j.url, undefined);
});

test('merge upserts by id, url or company+title and never drops existing jobs', () => {
  const existing = [
    base({ id: 'a', url: 'https://acme.gupy.io/jobs/1?utm_source=x' }),
    base({ id: 'b', company: 'Other', title: 'Keep me' }),
  ];
  const incoming = [
    base({ id: 'imp-1', url: 'https://acme.gupy.io/jobs/1', stage: 'Applied', notes: 'sent' }),
    base({ id: 'imp-2', company: 'New', title: 'Fresh', stage: 'Interview' }),
  ];
  const r = mergeTrackedJobs(existing, incoming);
  assert.equal(r.added, 1);
  assert.equal(r.updated, 1);
  assert.equal(r.jobs.length, 3);
  const acme = r.jobs.find((j) => j.id === 'a');
  assert.equal(acme?.stage, 'Applied');
  assert.equal(acme?.notes, 'sent');
  assert.equal(acme?.createdAt, '2026-12-01T00:00:00.000Z');
  assert.ok(r.jobs.some((j) => j.id === 'b'));
  assert.equal(r.changed.length, 2);
});

test('canonical url strips query, hash, trailing apply and slash', () => {
  assert.equal(
    canonicalTrackedUrl('https://X.com/jobs/9/apply/?a=1#top'),
    'https://x.com/jobs/9'
  );
});
