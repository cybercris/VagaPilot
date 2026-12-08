import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDmDraft,
  buildLinkedInContentSearchUrl,
  buildPostSearchQueries,
  detectPostLanguage,
  detectPostRole,
  dismissLinkedInPost,
  extractFormUrls,
  extractPostEmails,
  mergeLinkedInPosts,
  parseRelativePostAge,
  triagePosts,
  type RawLinkedInPost,
} from './linkedinPostTriage';
import type { ResumeProfile } from './types';

const NOW = '2026-12-08T12:00:00.000Z';

test('extracts recruiter emails including [at]/[dot] obfuscation and skips noreply', () => {
  assert.deepEqual(extractPostEmails('Envie CV para talentos [at] nimbus [dot] com'), ['talentos@nimbus.com']);
  assert.deepEqual(extractPostEmails('mande para rh(arroba)acme.com.br hoje'), ['rh@acme.com.br']);
  assert.deepEqual(extractPostEmails('jobs@acme.io ou noreply@acme.io'), ['jobs@acme.io']);
  assert.deepEqual(extractPostEmails('sem e-mail aqui'), []);
});

test('extracts ATS and form links, ignores LinkedIn links', () => {
  const urls = extractFormUrls('Aplique: https://jobs.ashbyhq.com/nimbus/123. Perfil: https://www.linkedin.com/in/x', [
    'https://forms.gle/AbC123',
    'https://docs.google.com/forms/d/e/xyz/viewform',
    'https://www.linkedin.com/jobs/view/1/',
  ]);
  assert.ok(urls.includes('https://jobs.ashbyhq.com/nimbus/123'));
  assert.ok(urls.includes('https://forms.gle/AbC123'));
  assert.ok(urls.some((u) => u.startsWith('https://docs.google.com/forms')));
  assert.ok(!urls.some((u) => u.includes('linkedin.com')));
});

test('parses LinkedIn relative ages in EN and PT', () => {
  assert.equal(parseRelativePostAge('13h •', NOW), '2026-12-07T23:00:00.000Z');
  assert.equal(parseRelativePostAge('2d', NOW), '2026-12-06T12:00:00.000Z');
  assert.equal(parseRelativePostAge('1w', NOW), '2026-12-01T12:00:00.000Z');
  assert.equal(parseRelativePostAge('3 sem', NOW), '2026-11-17T12:00:00.000Z');
  assert.equal(parseRelativePostAge('2 m', NOW), '2026-10-09T12:00:00.000Z');
  assert.equal(parseRelativePostAge('5m', NOW), '2026-12-08T11:55:00.000Z');
  assert.equal(parseRelativePostAge('2mo', NOW), '2026-10-09T12:00:00.000Z');
  assert.equal(parseRelativePostAge('1yr', NOW), '2025-12-08T12:00:00.000Z');
  assert.equal(parseRelativePostAge('Editado', NOW), undefined);
});

test('buckets posts by channel and drops non-job, old and candidate posts', () => {
  const posts: RawLinkedInPost[] = [
    { text: 'Estamos contratando Desenvolvedor Frontend Sênior (React)! Envie seu CV para vagas@nimbus.com', postedLabel: '1d', url: 'https://www.linkedin.com/feed/update/urn:li:activity:1/' },
    { text: 'We are hiring a Senior Full-stack Engineer. Apply here: https://jobs.lever.co/acme/abc', postedLabel: '3d', url: 'https://www.linkedin.com/feed/update/urn:li:activity:2/' },
    { text: 'Vaga para Senior React Developer remoto, interessados me chama no inbox!', postedLabel: '6 sem', authorName: 'Bia Souza', url: 'https://www.linkedin.com/feed/update/urn:li:activity:3/' },
    { text: 'Oportunidade: Tech Lead Node.js. Detalhes no link da empresa, venha fazer parte do time.', postedLabel: '2d', url: 'https://www.linkedin.com/feed/update/urn:li:activity:4/' },
    { text: '#opentowork Sou desenvolvedor React buscando nova oportunidade, contatos bem-vindos', postedLabel: '1d' },
    { text: 'Orgulho de anunciar nosso novo escritório em Recife, obrigado time!', postedLabel: '1d' },
    { text: 'Contratando Senior Frontend Engineer, envie CV para old@acme.com', postedLabel: '2mo', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7/' },
  ];
  const r = triagePosts(posts, { nowIso: NOW, source: 'search_tab', candidate: { name: 'Joao Lima', headline: 'Senior Frontend Engineer' } });
  assert.equal(r.counts.email, 1);
  assert.equal(r.counts.form, 1);
  assert.equal(r.counts.dm, 1);
  assert.equal(r.counts.review, 1);
  assert.equal(r.droppedNotJob, 2);
  assert.equal(r.droppedTooOld, 1);
  assert.deepEqual(r.items.map((i) => i.bucket), ['email', 'form', 'dm', 'review']);
  const dm = r.items.find((i) => i.bucket === 'dm');
  assert.match(dm?.dmDraft || '', /^Olá, Bia!/);
  assert.match(dm?.dmDraft || '', /Senior Frontend Engineer/);
  assert.equal(r.items[0].language, 'pt-BR');
  assert.equal(r.items[1].language, 'en');
});

test('flags posts already in the tracker (url, form or recruiter email)', () => {
  const r = triagePosts(
    [{ text: 'Estamos contratando React Developer, envie CV para vagas@nimbus.com', postedLabel: '1d' }],
    { nowIso: NOW, source: 'paste', trackedJobs: [{ id: 't1', url: '', notes: 'Enviado para vagas@nimbus.com', title: 'x', company: 'Nimbus' }] }
  );
  assert.equal(r.duplicates, 1);
  assert.equal(r.items[0].duplicateOfTrackedJobId, 't1');
});

test('store merge keeps newest batch, honors dismissals', () => {
  const r = triagePosts(
    [
      { text: 'Hiring Senior React Engineer, email jobs@acme.io', postedLabel: '1d', url: 'https://www.linkedin.com/feed/update/a/' },
      { text: 'Hiring Senior Node Developer at https://jobs.ashbyhq.com/acme/1', postedLabel: '1d', url: 'https://www.linkedin.com/feed/update/b/' },
    ],
    { nowIso: NOW, source: 'saved_posts' }
  );
  let store = mergeLinkedInPosts(null, r.items, 'saved_posts', NOW);
  assert.equal(store.items.length, 2);
  store = dismissLinkedInPost(store, store.items[0].id);
  assert.equal(store.items.length, 1);
  store = mergeLinkedInPosts(store, r.items, 'search_tab', NOW);
  assert.equal(store.items.length, 1, 'dismissed post must not come back');
});

test('search queries come from the CV and include the adjacent AI lane', () => {
  const resume = {
    id: 'r1',
    label: 'cv',
    basics: { fullName: 'Joao Lima', headline: 'Senior Frontend Engineer (React, TypeScript)', email: '', phone: '', location: '', linkedin: '', github: '', portfolio: '' },
    summary: 'Senior frontend engineer with React and TypeScript.',
    skills: ['React', 'TypeScript', 'Node.js'],
    experiences: [{ company: 'X', role: 'Senior Frontend Engineer', startDate: '2020', endDate: '', bullets: ['Built React apps in TypeScript'] }],
    education: [],
  } as unknown as ResumeProfile;
  const qs = buildPostSearchQueries(resume);
  assert.ok(qs.length >= 2);
  assert.match(qs[0].keywords, /"React"/);
  assert.match(qs[0].keywords, /"senior"/);
  assert.ok(qs.some((q) => q.lane === 'adjacent' && /AI Engineer/.test(q.keywords)));
  const url = buildLinkedInContentSearchUrl(qs[0].keywords, 'past-24h');
  assert.match(url, /^https:\/\/www\.linkedin\.com\/search\/results\/content\/\?/);
  assert.equal(new URL(url).searchParams.get('datePosted'), '"past-24h"');
  assert.equal(new URL(url).searchParams.get('sortBy'), '"date_posted"');
});

test('detects role titles in English and Portuguese word order', () => {
  assert.equal(detectPostRole('Estamos contratando Desenvolvedor Frontend Sênior (React)!'), 'Desenvolvedor Frontend Sênior');
  assert.equal(detectPostRole('Vaga: Engenheiro de Software Pleno, remoto'), 'Engenheiro de Software Pleno');
  assert.equal(detectPostRole('We are hiring a Senior Full-stack Engineer'), 'Senior Full-stack Engineer');
  assert.equal(detectPostRole('Bom dia a todos'), undefined);
});

test('language detection and DM draft in English', () => {
  assert.equal(detectPostLanguage('We are hiring for our remote team, the role requires experience'), 'en');
  assert.match(buildDmDraft({ language: 'en', authorName: 'Sam Lee', roleTitle: 'AI Engineer' }), /^Hi Sam! I saw your post about the AI Engineer role/);
});
