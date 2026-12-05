import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCandidateProfile,
  evaluateDomainAlignment,
  stripHtml,
} from './liveJobHarvester';
import { computeInstantLocalPreScan } from './scoring';
import type { ResumeProfile } from './types';

const FRONTEND_CV: ResumeProfile = {
  id: 'cv-fe',
  label: 'Frontend Senior',
  language: 'en',
  template: 'modern',
  updatedAt: new Date().toISOString(),
  basics: {
    fullName: 'Cristiano Soares',
    headline: 'Senior Frontend Engineer | React, TypeScript, Next.js & Node.js',
    email: 'cris@example.com',
    phone: '+55 81 99999-9999',
    location: 'Recife, PE, Brazil',
    linkedin: 'https://linkedin.com/in/cristiano',
    github: 'https://github.com/cybercris',
    portfolio: '',
  },
  summary: 'Senior Frontend & Full-Stack engineer specializing in React, TypeScript, Next.js, Micro Frontends, and Node.js.',
  skills: ['React', 'TypeScript', 'Next.js', 'JavaScript', 'Node.js', 'Tailwind CSS', 'Less', '.NET'],
  experiences: [
    {
      id: 'exp-1',
      company: 'Tech Corp',
      role: 'Senior Frontend Engineer',
      location: 'Remote',
      startDate: '2022',
      endDate: 'Present',
      current: true,
      bullets: ['Built React + TypeScript micro frontends and design systems'],
    },
  ],
  education: [],
  languages: [{ id: 'lang-en', name: 'English', proficiency: 'Fluent' }],
};

test('stripHtml decodes HTML entities BEFORE stripping tags (fixes Greenhouse &lt;h3&gt; leak)', () => {
  const ghEscaped = '&lt;h3&gt;&lt;span style=&quot;font-size: 14pt;&quot;&gt;ABOUT THE ROLE&lt;/span&gt;&lt;/h3&gt; &lt;p&gt;Build React apps.&lt;/p&gt;';
  const clean = stripHtml(ghEscaped);
  assert.equal(clean.includes('<h3'), false);
  assert.equal(clean.includes('<span'), false);
  assert.ok(clean.includes('ABOUT THE ROLE'));
  assert.ok(clean.includes('Build React apps.'));
});

test('scoring pre-scan does NOT false-positive on "Less" or "Go" in ordinary English prose', () => {
  const jd = 'We want engineers who write clean code with less friction and go beyond expectations using Python and SQL.';
  const res = computeInstantLocalPreScan(['Less', 'Go', 'React', 'TypeScript'], 'React TypeScript', jd);
  assert.equal(res.matchedSkills.includes('Less'), false);
  assert.equal(res.matchedSkills.includes('Go'), false);
});

test('candidate archetype & domain alignment blocks Analytics/Cloud Governance/Backend .NET for Frontend dev', () => {
  const arch = analyzeCandidateProfile(FRONTEND_CV);
  assert.ok(arch.primaryDomain === 'frontend' || arch.primaryDomain === 'fullstack_frontend');

  assert.equal(evaluateDomainAlignment(arch, 'Analytics Engineer - Campaign Intelligence', 'Python SQL dbt').allowed, false);
  assert.equal(evaluateDomainAlignment(arch, 'Senior Software Engineer (Platform Engineer), Cloud Governance', 'AWS Kubernetes Terraform').allowed, false);
  assert.equal(evaluateDomainAlignment(arch, 'Partner Technical Account Engineer', 'GraphQL REST APIs partner alliances').allowed, false);
  assert.equal(evaluateDomainAlignment(arch, 'Senior Software Engineer, Backend', 'Build .NET C# microservices').allowed, false);

  const feFit = evaluateDomainAlignment(arch, 'Senior Frontend Engineer', 'React TypeScript Next.js Design Systems');
  assert.equal(feFit.allowed, true);
  assert.ok(feFit.bonus >= 20);
});
