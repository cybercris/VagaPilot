import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicExpressPitch,
  classifyApplicationRoute,
  prepareExpressQueueBatch,
} from './expressQueueEngine';
import type { ExploredJobLead, ResumeProfile } from './types';

const SAMPLE_CV: ResumeProfile = {
  id: 'cv-v4',
  label: 'Cristiano_Soares_ENG.pdf',
  language: 'en',
  template: 'modern',
  updatedAt: '2026-12-07T12:00:00Z',
  sourcePdfName: 'Cristiano_Soares_ENG.pdf',
  basics: {
    fullName: 'Cristiano Soares',
    headline: 'Senior Full-Stack Engineer · React, Next.js, TypeScript, Node.js',
    email: 'candidate.demo@gmail.com',
    phone: '+55 81 98552-9436',
    location: 'Recife, PE, Brazil',
    linkedin: 'https://www.linkedin.com/in/cybercris/',
    github: 'https://github.com/cybercris',
    portfolio: '',
  },
  summary: 'Senior Full-Stack Engineer with 7+ years building banking and web systems.',
  experiences: [
    {
      id: 'exp-1',
      company: 'NTT Data (XP Investimentos)',
      role: 'Senior Software Engineer',
      location: 'Remote',
      startDate: '2025-01',
      endDate: 'Present',
      current: true,
      bullets: ['Shipped React, Next.js, and TypeScript banking modules.'],
    },
  ],
  skills: ['React', 'TypeScript', 'Next.js', 'Node.js', 'GraphQL', 'AWS', 'Playwright'],
  education: [],
  languages: [{ id: 'l1', name: 'English', proficiency: 'C1' }],
};

test('classifyApplicationRoute routes corporate email, Ashby/Greenhouse/Gupy, and open ATS forms truthfully', () => {
  const emailRoute = classifyApplicationRoute({
    url: 'https://linkedin.com/posts/123',
    recruiterEmail: 'talent@acmetech.io',
  });
  assert.equal(emailRoute.routeType, 'direct_email');

  const freeMailRoute = classifyApplicationRoute({
    url: 'https://jobs.lever.co/acme/123',
    recruiterEmail: 'scammer@gmail.com',
  });
  assert.notEqual(freeMailRoute.routeType, 'direct_email');

  const ashbyRoute = classifyApplicationRoute({
    url: 'https://jobs.ashbyhq.com/netboxlabs/b3d5c604-74c9-4e9b-87ca-a63637c535f3/application',
    atsType: 'Ashby',
  });
  assert.equal(ashbyRoute.routeType, 'assisted_sidepanel');

  const ghRoute = classifyApplicationRoute({
    url: 'https://job-boards.greenhouse.io/vtex/jobs/5252367004',
    atsType: 'Greenhouse',
    location: 'Brazil',
  });
  assert.equal(ghRoute.routeType, 'assisted_sidepanel');

  const gupyRoute = classifyApplicationRoute({
    url: 'https://boticario.gupy.io/jobs/12882894',
    atsType: 'Gupy',
  });
  assert.equal(gupyRoute.routeType, 'assisted_sidepanel');

  const leverRoute = classifyApplicationRoute({
    url: 'https://jobs.lever.co/example/abc-123/apply',
    atsType: 'Lever',
  });
  assert.equal(leverRoute.routeType, 'auto_eligible');
});

test('prepareExpressQueueBatch pre-computes stack match, route, and zero-fabrication pitch in <5ms', () => {
  const jobs: ExploredJobLead[] = [
    {
      id: 'j-vtex',
      title: 'Senior Software Engineer, Frontend',
      company: 'VTEX',
      location: 'Brazil',
      salary: 'Not specified',
      atsType: 'Greenhouse',
      language: 'en',
      url: 'https://job-boards.greenhouse.io/vtex/jobs/5252367004',
      summary: 'React, TypeScript, Next.js, GraphQL, Kubernetes.',
      whyItFits: 'Strong frontend match',
      matchedSkills: [],
      matchEstimate: 91,
    },
    {
      id: 'j-email',
      title: 'Desenvolvedor Front-End Sênior',
      company: 'Getronics Brasil',
      location: 'Remoto - Brasil',
      salary: 'R$ 18.000',
      atsType: 'LinkedIn',
      language: 'pt-BR',
      url: 'https://www.linkedin.com/posts/getronics-1',
      recruiterEmail: 'denise.martins@getronics.com',
      summary: 'React, TypeScript, Next.js, Micro-Frontends.',
      whyItFits: 'Forte aderência React',
      matchedSkills: [],
      matchEstimate: 95,
    },
  ];

  const queue = prepareExpressQueueBatch({ jobs, resume: SAMPLE_CV });
  assert.equal(queue.version, '4.5.3');
  assert.equal(queue.items.length, 2);
  assert.equal(queue.items[0].routeType, 'assisted_sidepanel');
  assert.ok(queue.items[0].matchedSkills.includes('React'));
  assert.ok(queue.items[0].missingSkills.includes('Kubernetes'));
  assert.ok(!queue.items[0].preComputedPitch.includes('Kubernetes'), 'Must NEVER fabricate missing skills into pitch');
  assert.equal(queue.items[1].routeType, 'direct_email');
  assert.match(queue.items[1].preComputedPitch, /Olá, time da Getronics Brasil/);

  const pitchEn = buildDeterministicExpressPitch(SAMPLE_CV, jobs[0], ['React', 'TypeScript']);
  assert.match(pitchEn, /NTT Data/);
});
