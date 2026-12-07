import assert from 'node:assert/strict';
import test from 'node:test';
import { detectGeoEligibility, evaluateJobTrust } from './scamDetector';

test('evaluateJobTrust gives high verified score to official Greenhouse LATAM remote role', () => {
  const res = evaluateJobTrust({
    title: 'Senior Full-Stack Engineer',
    company: 'GitLab',
    url: 'https://job-boards.greenhouse.io/gitlab/jobs/8771512002',
    location: 'Remote, LATAM / Brazil',
    description:
      'We are hiring a Senior Full-Stack Engineer experienced in TypeScript, React, Node.js, PostgreSQL, and AWS to build scalable developer workflows. Strong engineering culture, transparent compensation, and async collaboration across Americas timezones.',
    sourceVerified: true,
    publishedAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
  });

  assert.equal(res.verdict, 'verified');
  assert.ok(res.trustScore >= 85, `Expected >=85, got ${res.trustScore}`);
  assert.equal(res.eligibility, 'latam_brazil_friendly');
  assert.equal(res.isEligibleForBrazil, true);
  assert.equal(res.redFlags.length, 0);
});

test('evaluateJobTrust flags Telegram + upfront fee + bit.ly as high_risk scam', () => {
  const res = evaluateJobTrust({
    title: 'Remote React Developer $500/day',
    company: 'Confidential Company',
    url: 'https://bit.ly/fake-dev-job',
    location: 'Worldwide',
    description:
      'No experience needed earn $500/day! Interview via Telegram only at t.me/fakehr. Small registration fee required and buy equipment with our check.',
    recruiterEmail: 'hr.recruiter99@gmail.com',
  });

  assert.equal(res.verdict, 'high_risk');
  assert.ok(res.trustScore < 30, `Expected <30, got ${res.trustScore}`);
  assert.ok(res.redFlags.length >= 3);
});

test('detectGeoEligibility flags US-only restrictions while allowing Brazil & Global remote', () => {
  assert.equal(
    detectGeoEligibility('Remote (US Only)', 'Must reside in the United States without sponsorship.'),
    'us_eu_restricted'
  );
  assert.equal(detectGeoEligibility('UK, USA', 'Remote Frontend Engineer'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('Spain / UK / Ireland', 'EMEA Engineering'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('Canada, USA', 'North America Remote'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('North America', 'Senior Fullstack Engineer'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('Costa Rica', 'Full Stack Technical Developer'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('Remote, San Francisco, CA, US', 'Developer Relations Engineer'), 'us_eu_restricted');
  assert.equal(detectGeoEligibility('Philippines', 'Remote developer'), 'us_eu_restricted');
  assert.equal(
    detectGeoEligibility('Remote - Worldwide', 'Open to engineers anywhere in the world.'),
    'global_remote'
  );
  assert.equal(
    detectGeoEligibility('Remoto - Brasil (CLT ou PJ)', 'Vaga 100% remota no Brasil.'),
    'brazil_only'
  );
  assert.equal(
    detectGeoEligibility('LATAM Remote', 'Hiring Senior React/Node engineers in Brazil and LATAM.'),
    'latam_brazil_friendly'
  );
});
