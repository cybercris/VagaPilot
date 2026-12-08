import test from 'node:test';
import assert from 'node:assert/strict';
import { filterContradictedGaps, guardBulletCount, reconcileTailoredSkills } from './tailorGuards';
import { buildSidepanelJs } from './chromeExtensionSidepanel';

test('reconcileTailoredSkills keeps every real skill, drops invented ones, honors model order', () => {
  const original = ['React', 'TypeScript', 'Docker', 'Kubernetes', 'Microsoft Azure', 'C#'];
  const model = ['C#', 'microsoft azure', 'Rust', 'React'];
  const out = reconcileTailoredSkills(original, model);
  assert.deepEqual(out.slice(0, 3), ['C#', 'Microsoft Azure', 'React']);
  assert.ok(out.includes('Docker'), 'Docker must never be silently dropped');
  assert.ok(out.includes('Kubernetes'));
  assert.ok(!out.includes('Rust'), 'skills absent from the CV must never be added');
  assert.equal(out.length, original.length);
});

test('reconcileTailoredSkills falls back to the original list when the model returns nothing', () => {
  assert.deepEqual(reconcileTailoredSkills(['A', 'B'], []), ['A', 'B']);
});

test('guardBulletCount rejects rewrites that drop bullets', () => {
  const orig = ['Built BFFs in Node.js', 'Deployed on Azure', 'Docker images'];
  assert.deepEqual(guardBulletCount(orig, ['Built BFFs']), orig);
  assert.deepEqual(guardBulletCount(orig, []), orig);
  const rewritten = ['Built BFF APIs in Node.js', 'Deployed services on Azure', 'Containerized with Docker'];
  assert.deepEqual(guardBulletCount(orig, rewritten), rewritten);
});

test('filterContradictedGaps never reports a missing degree or language the CV already has', () => {
  const education = [
    { institution: 'UniFBV', degree: 'B.S.', field: 'Software Engineering (Computer Science)' },
  ];
  const languages = [{ name: 'English' }, { name: 'Portuguese' }];
  const gaps = filterContradictedGaps(
    [
      'Degree in an Engineering/Technology discipline',
      'Bacharelado em Ciência da Computação',
      'Fluent English',
      'Entity Framework Core',
      'German (C1)',
    ],
    education,
    languages
  );
  assert.deepEqual(gaps, ['Entity Framework Core', 'German (C1)']);
});

test('filterContradictedGaps keeps degree gaps when the CV has no degree', () => {
  assert.deepEqual(filterContradictedGaps(['Bachelor degree required'], [], []), ['Bachelor degree required']);
});

// --- Generated Side Panel JS (lives inside a template string, invisible to tsc) ---

const PANEL_SRC = buildSidepanelJs('http://localhost:3000');

test('generated sidepanel.js is syntactically valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(PANEL_SRC));
});

function extractFn(name: string): string {
  const start = PANEL_SRC.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing ${name}`);
  const next = PANEL_SRC.indexOf('\nfunction ', start + 10);
  return PANEL_SRC.slice(start, next);
}

function loadHelpers(state: Record<string, unknown>) {
  const src = ['cvFingerprint', 'translationFamilySignature', 'getCanonicalResume', 'hasApplicationForm']
    .map(extractFn)
    .join('\n');
  return new Function('state', `${src}; return { cvFingerprint, getCanonicalResume, hasApplicationForm };`)(
    state
  ) as {
    cvFingerprint: (cv: unknown) => string;
    getCanonicalResume: (cv: unknown) => { id: string } | null;
    hasApplicationForm: () => boolean;
  };
}

const enCv = {
  id: 'cv-1700000000000',
  language: 'en',
  basics: { email: 'me@example.com' },
  skills: ['React', 'Docker'],
  experiences: [{ company: 'NTT Data', role: 'Senior', bullets: ['a', 'b'] }],
  education: [{ institution: 'UniFBV', degree: 'B.S.', field: 'CS' }],
};
const ptCv = {
  ...enCv,
  id: 'cv-tr-1800000000000',
  language: 'pt-BR',
  experiences: [{ company: 'NTT Data', role: 'Sênior', bullets: ['x', 'y'] }],
};

test('cvFingerprint is stable across ids and changes when CV content changes', () => {
  const h = loadHelpers({ resumes: [] });
  assert.equal(h.cvFingerprint(enCv), h.cvFingerprint({ ...enCv, id: 'cv-other' }));
  assert.notEqual(h.cvFingerprint(enCv), h.cvFingerprint({ ...enCv, skills: ['React', 'Docker', 'Kubernetes'] }));
});

test('getCanonicalResume maps PT-BR and EN copies to the same source CV', () => {
  const h = loadHelpers({ resumes: [enCv, ptCv] });
  assert.equal(h.getCanonicalResume(ptCv)?.id, enCv.id);
  assert.equal(h.getCanonicalResume(enCv)?.id, enCv.id);
  const linked = { ...ptCv, id: 'cv-tr-2', sourceResumeId: enCv.id, experiences: [] };
  assert.equal(loadHelpers({ resumes: [enCv, linked] }).getCanonicalResume(linked)?.id, enCv.id);
});

test('getCanonicalResume never merges tailored CVs or same-language variants', () => {
  const tailored = { ...ptCv, id: 'cv-tailored-1' };
  assert.equal(loadHelpers({ resumes: [enCv, tailored] }).getCanonicalResume(tailored)?.id, 'cv-tailored-1');
  const variant = { ...enCv, id: 'cv-variant' };
  assert.equal(loadHelpers({ resumes: [enCv, variant] }).getCanonicalResume(variant)?.id, 'cv-variant');
});

test('resolveScanKey migrates legacy id-based cache entries without losing the analysis', () => {
  const src = ['cvFingerprint', 'translationFamilySignature', 'getCanonicalResume', 'getCacheKey', 'resolveScanKey']
    .map(extractFn)
    .join('\n');
  const legacyKey = `https://jobs.example/1::${enCv.id}::pt-BR`;
  const state = { resumes: [enCv], locale: 'pt-BR', scanCache: { [legacyKey]: { evidence: { tier: 'deep' } } } };
  const writes: unknown[] = [];
  const chromeStub = { storage: { local: { set: async (v: unknown) => writes.push(v) } } };
  const { resolveScanKey, getCacheKey } = new Function(
    'state',
    'chrome',
    'SCAN_CACHE_KEY',
    `${src}; return { resolveScanKey, getCacheKey };`
  )(state, chromeStub, 'vp_scan_cache_v5');
  const key = resolveScanKey('https://jobs.example/1', enCv);
  assert.equal(key, getCacheKey('https://jobs.example/1', enCv));
  assert.deepEqual(state.scanCache[key as keyof typeof state.scanCache], { evidence: { tier: 'deep' } });
  assert.ok(!(legacyKey in state.scanCache));
  assert.equal(writes.length, 1);
});

test('hasApplicationForm ignores search/newsletter inputs and detects real forms', () => {
  const none = loadHelpers({ pageFields: [{ label: 'Search jobs', type: 'text' }], detectedRepeaters: {} });
  assert.equal(none.hasApplicationForm(), false);
  const form = loadHelpers({
    pageFields: [
      { label: 'First name', type: 'text' },
      { label: 'Email', type: 'email' },
    ],
    detectedRepeaters: {},
  });
  assert.equal(form.hasApplicationForm(), true);
  const upload = loadHelpers({ pageFields: [{ label: 'Attach', type: 'file' }], detectedRepeaters: {} });
  assert.equal(upload.hasApplicationForm(), true);
});
