import assert from 'node:assert/strict';
import test from 'node:test';
import {
  JOURNAL_END,
  JOURNAL_START,
  formatJournalText,
  isJournalEmpty,
  mergeJournalIntoNotes,
  parseApplicationRecord,
  parseJournalText,
  splitNotesAndJournal,
} from './applicationJournal.ts';

const TEXT = [
  'Candidatura: 123456',
  'Link da candidatura: https://acme.gupy.io/candidates/applications/123456',
  'Via: Claude in Chrome',
  'Habilidades destacadas: React, Java, AWS',
  'P: Você possui experiência com microsserviços?',
  'R: Sim. Na empresa X desenhei serviços.',
  'Também usei mensageria.',
  'P: Pretensão salarial CLT?',
  'R: Entre R$ 9.000,00 e R$ 11.000,00 por mês (CLT).',
  'Apresentação:',
  'Sou engenheiro full-stack.',
  '',
  'P: this line belongs to the intro, not a question',
].join('\n');

test('parseJournalText reads headers, multi-line answers and intro', () => {
  const j = parseJournalText(TEXT);
  assert.equal(j.applicationId, '123456');
  assert.equal(j.submittedVia, 'Claude in Chrome');
  assert.deepEqual(j.highlightedSkills, ['React', 'Java', 'AWS']);
  assert.equal(j.answers.length, 2);
  assert.equal(j.answers[0].answer, 'Sim. Na empresa X desenhei serviços.\nTambém usei mensageria.');
  assert.match(j.introText || '', /^Sou engenheiro full-stack\.\n\nP: this line/);
});

test('format → parse round-trips', () => {
  const j = parseJournalText(TEXT);
  assert.deepEqual(parseJournalText(formatJournalText(j)), j);
});

test('notes embed/extract keeps free notes intact', () => {
  const j = parseJournalText(TEXT);
  const notes = mergeJournalIntoNotes('Recrutadora: Ana', j);
  assert.ok(notes.startsWith('Recrutadora: Ana\n\n' + JOURNAL_START));
  assert.ok(notes.endsWith(JOURNAL_END));
  const split = splitNotesAndJournal(notes);
  assert.equal(split.freeNotes, 'Recrutadora: Ana');
  assert.deepEqual(split.journal, j);
  // Editing free notes preserves the journal.
  const edited = mergeJournalIntoNotes('Nova nota', split.journal);
  assert.deepEqual(splitNotesAndJournal(edited).journal, j);
});

test('notes without journal and empty journal', () => {
  assert.deepEqual(splitNotesAndJournal('just notes'), { freeNotes: 'just notes', journal: null });
  assert.equal(mergeJournalIntoNotes('x', null), 'x');
  assert.equal(isJournalEmpty(parseJournalText('random text')), true);
  // Unterminated block still parses.
  const partial = splitNotesAndJournal(`a ${JOURNAL_START}\nCandidatura: 1`);
  assert.equal(partial.journal?.applicationId, '1');
  assert.equal(partial.freeNotes, 'a');
});

test('parseApplicationRecord accepts agent JSON with job fields', () => {
  const rec = parseApplicationRecord(
    JSON.stringify({
      title: 'Dev III',
      company: 'Quod',
      url: 'https://x.gupy.io/job/1',
      journal: {
        applicationId: '42',
        highlightedSkills: ['React', 'Java'],
        answers: [{ question: 'Q1', answer: 'A1' }, null, { question: '', answer: '' }],
        introText: 'Olá',
      },
    })
  );
  assert.equal(rec.job.company, 'Quod');
  assert.equal(rec.job.url, 'https://x.gupy.io/job/1');
  assert.equal(rec.journal?.answers.length, 1);
  assert.deepEqual(rec.journal?.highlightedSkills, ['React', 'Java']);

  const flat = parseApplicationRecord('{"applicationId":"7","highlightedSkills":"A; B"}');
  assert.deepEqual(flat.journal?.highlightedSkills, ['A', 'B']);
  assert.deepEqual(parseApplicationRecord('{broken json').journal, null);
  assert.deepEqual(parseApplicationRecord('   '), { job: {}, journal: null });
  assert.equal(parseApplicationRecord(TEXT).journal?.applicationId, '123456');
});
