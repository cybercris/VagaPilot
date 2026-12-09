import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {
  buildChromeExtensionFiles,
  buildHiringCafeUrl,
  createZipBytes,
  isJobApplicationUrl,
  normalizeJobUrl,
  validatePublicJobUrl,
} from './urlUtils.ts';

test('validatePublicJobUrl accepts valid public job board URLs', () => {
  const breezy = validatePublicJobUrl(
    'https://cyr-managment.breezy.hr/p/74c646ff0ff7-junior-shopify-developer'
  );
  assert.equal(breezy.ok, true);

  const gupy = validatePublicJobUrl('https://nuvempay.gupy.io/jobs/8841209');
  assert.equal(gupy.ok, true);
});

test('validatePublicJobUrl blocks SSRF, private IPs, metadata, and non-HTTP protocols', () => {
  const blocked = [
    'http://localhost:3000/api/health',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://192.168.1.1/router',
    'http://172.16.0.1/private',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/job',
  ];

  for (const url of blocked) {
    const res = validatePublicJobUrl(url);
    assert.equal(res.ok, false, `Expected ${url} to be rejected`);
  }
});

test('isJobApplicationUrl enables Side Panel on job sites and blocks WhatsApp/non-job sites', () => {
  const allowed = [
    'https://jobs.ashbyhq.com/3y-health/149b8587-113e-48ed-9128-e0233632ba34',
    'https://jobs.ashbyhq.com/infisical/a7c8a660-ae2a-467c-91dd-db34cfce29e7',
    'https://cyr-managment.breezy.hr/p/74c646ff0ff7-junior-shopify-developer',
    'https://nuvempay.gupy.io/jobs/8841209',
    'https://boards.greenhouse.io/vercel/jobs/12345',
    'https://hiring.cafe/',
    'https://hiringcafe.com/classic?searchState=%7B%22searchQuery%22%3A%22front+end%22%7D',
    'https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006',
    'https://www.linkedin.com/jobs/view/3910293123',
  ];
  for (const u of allowed) {
    assert.equal(isJobApplicationUrl(u), true, `Expected job site ${u} to be allowed`);
  }

  const disallowed = [
    'https://web.whatsapp.com/',
    'https://mail.google.com/mail/u/0/#inbox',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://ais-dev-qltlmnp7e5ujds7sd76gyj-937321927271.us-east1.run.app/',
    'https://github.com/org/repo',
    'chrome://extensions',
  ];
  for (const u of disallowed) {
    assert.equal(isJobApplicationUrl(u), false, `Expected non-job site ${u} to be hidden`);
  }
});

test('normalizeJobUrl shares cache across Ashby Overview & Application tabs while separating different jobs', () => {
  const overview = 'https://jobs.ashbyhq.com/3y-health/149b8587-113e-48ed-9128-e0233632ba34?utm_source=hiringcafe';
  const application = 'https://jobs.ashbyhq.com/3y-health/149b8587-113e-48ed-9128-e0233632ba34/application#form';
  const infisical = 'https://jobs.ashbyhq.com/infisical/a7c8a660-ae2a-467c-91dd-db34cfce29e7';

  assert.equal(normalizeJobUrl(overview), normalizeJobUrl(application));
  assert.notEqual(normalizeJobUrl(overview), normalizeJobUrl(infisical));
});

test('buildHiringCafeUrl encodes searchState query cleanly', () => {
  const url = buildHiringCafeUrl('front end');
  assert.equal(
    url,
    'https://hiringcafe.com/classic?searchState=%7B%22searchQuery%22%3A%22front%20end%22%7D'
  );
});

test('buildChromeExtensionFiles generates valid Manifest V3 Side Panel bundle aligned 1:1 with package.json version', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  const files = buildChromeExtensionFiles('https://vagapilot.example.com/');
  assert.equal(files.length, 7);

  const manifest = JSON.parse(files.find((f) => f.filename === 'manifest.json')!.content);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.side_panel.default_path, 'sidepanel.html');
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts[0].js.includes('bridge.js'));

  const html = files.find((f) => f.filename === 'sidepanel.html')!.content;
  assert.doesNotMatch(html, /<iframe/i);
  assert.ok(html.includes('top-tabs'));

  const bgJs = files.find((f) => f.filename === 'background.js')!.content;
  const spJs = files.find((f) => f.filename === 'sidepanel.js')!.content;
  const bridgeJs = files.find((f) => f.filename === 'bridge.js')!.content;

  // Verify all generated JS files have zero syntax errors
  new vm.Script(bgJs, { filename: 'background.js' });
  new vm.Script(spJs, { filename: 'sidepanel.js' });
  new vm.Script(bridgeJs, { filename: 'bridge.js' });

  // LinkedIn safe mode: every script injection goes through the guard; no scroll/click scanners remain.
  assert.equal((spJs.match(/chrome\.scripting\.executeScript\(/g) || []).length, 1);
  assert.ok(spJs.includes('async function safeExecuteScript(options)'));
  assert.ok(spJs.includes('renderLinkedInSafeModeCard'));
  assert.doesNotMatch(spJs, /scanLinkedInPostsInTab|extractOpenLinkedInThread|posts-scan-btn|dm-detect-btn/);
  const hostFn = spJs.match(/function isLinkedInHost\(rawUrl\) \{[\s\S]*?\n\}/);
  assert.ok(hostFn, 'isLinkedInHost must exist');
  const isLinkedInHost = new Function(`${hostFn![0]}; return isLinkedInHost;`)() as (u: string) => boolean;
  assert.equal(isLinkedInHost('https://www.linkedin.com/feed/'), true);
  assert.equal(isLinkedInHost('https://br.linkedin.com/posts/x'), true);
  assert.equal(isLinkedInHost('https://notlinkedin.com/'), false);
  assert.equal(isLinkedInHost('https://jobs.ashbyhq.com/acme'), false);

  // Regression guard: NEVER await before sidePanel.open() (breaks Chrome MV3 user gesture)
  assert.doesNotMatch(bgJs, /onClicked\.addListener\(async/);
  // OwlApply-style strict isolation: disabled globally by default, opened per-tabId only, blocks localhost/127.0.0.1/WhatsApp
  assert.ok(bgJs.includes('setOptions({ enabled: false })'));
  assert.ok(bgJs.includes('open({ tabId: tab.id })'));
  assert.ok(bgJs.includes('web.whatsapp.com'));
  assert.ok(bgJs.includes('127.0.0.1'));
  assert.ok(bgJs.includes("has('gh_jid')"));
  assert.ok(spJs.includes('https://vagapilot.example.com'));
  assert.ok(spJs.includes('handleTabContextChange'));
  assert.ok(spJs.includes('chrome.storage.onChanged'));
  assert.ok(spJs.includes('vagapilot_v1_active_resume_id'));
  assert.ok(spJs.includes('vagapilot_v1_tracked_jobs'));
  assert.ok(spJs.includes('vp_scan_cache_v5'));
  assert.ok(spJs.includes('qa-save-job-btn'));
  assert.ok(spJs.includes('qa-cover-btn'));
  assert.ok(spJs.includes('qa-rewrite-btn'));
  assert.ok(spJs.includes('tailor-resume-honest'));
  assert.ok(spJs.includes('injectFieldsAndRepeaters'));
  assert.ok(spJs.includes('findRepeaterAddButton'));
  assert.ok(spJs.includes('normalizeValidProfileUrl'));
  assert.ok(spJs.includes('isUneditedTemplateSalary'));
  assert.ok(spJs.includes('Vagas similares'));
  assert.ok(bridgeJs.includes('VP_WEB_STATE_UPDATED'));
  assert.ok(bridgeJs.includes('vagapilot_v1_locale'));

  const zip = createZipBytes(files);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
});

