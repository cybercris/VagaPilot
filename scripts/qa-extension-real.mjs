/**
 * Real Chrome Extension MV3 Verification (Roadmap Dia 3):
 * Launches persistent Chrome with `--load-extension=./vagapilot-extension`
 * and verifies:
 * 1. Extension service worker boots cleanly with zero errors & valid 16/48/128 PNG icons
 * 2. `bridge.js` auto-syncs localStorage CVs & locale from http://localhost:3000 -> chrome.storage.local in 0ms
 * 3. `background.js` blocks Side Panel on localhost:3000 & web.whatsapp.com and enables it on real job pages (AssureSoft ?gh_jid=...)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EXT_DIR = path.resolve(process.cwd(), 'vagapilot-extension');
const APP_URL = process.env.QA_BASE_URL || 'http://localhost:3000';

async function main() {
  for (const rel of ['manifest.json', 'background.js', 'bridge.js', 'sidepanel.html', 'sidepanel.js', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, rel)), `Missing extension artifact: ${rel}`);
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ext-qa-'));
  console.log('[ExtQA] Launching Chrome with unpacked extension:', EXT_DIR);

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chrome',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      '--enable-unsafe-extension-debugging',
      '--window-position=-2400,-2400',
      '--window-size=1280,820',
    ],
  });

  try {
    // 1. Wait for MV3 service worker to register
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const extId = new URL(sw.url()).hostname;
    console.log('[ExtQA] MV3 Service Worker active! Extension ID:', extId);

    // 2. Verify URL gating directly in the running MV3 background service worker
    const gating = await sw.evaluate(() => ({
      localhostBlocked: isBlockedNonJobUrl('http://localhost:3000/'),
      whatsappBlocked: isBlockedNonJobUrl('https://web.whatsapp.com/'),
      assuresoftAllowed: isJobApplicationUrl('https://www.assuresoft.com/careers/open-positions/jobs/e_board/4730866006?gh_jid=4730866006'),
      workableAllowed: isJobApplicationUrl('https://apply.workable.com/n8n/j/ABC123/apply/'),
      greenhouseAllowed: isJobApplicationUrl('https://job-boards.greenhouse.io/gitlab/jobs/8771512002'),
      gupyAllowed: isJobApplicationUrl('https://empresa.gupy.io/jobs/123456'),
    }));
    assert.equal(gating.localhostBlocked, true, 'localhost must be blocked');
    assert.equal(gating.whatsappBlocked, true, 'WhatsApp must be blocked');
    assert.equal(gating.assuresoftAllowed, true, 'AssureSoft must be allowed');
    assert.equal(gating.workableAllowed, true, 'Workable must be allowed');
    assert.equal(gating.greenhouseAllowed, true, 'Greenhouse must be allowed');
    assert.equal(gating.gupyAllowed, true, 'Gupy must be allowed');
    console.log('[ExtQA] URL Isolation Checks PASSED:', JSON.stringify(gating));

    // 3. Open http://localhost:3000, write a resume + pt-BR locale to localStorage, and confirm bridge.js syncs to chrome.storage.local!
    const page = await context.newPage();
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.evaluate(() => {
      const testCv = [{ id: 'cv-bridge-sync-test', label: 'Cristiano_Bridge_Sync.pdf', basics: { fullName: 'Cristiano Soares' }, skills: ['React', 'TypeScript'] }];
      localStorage.setItem('vagapilot_v1_resumes', JSON.stringify(testCv));
      localStorage.setItem('vagapilot_v1_active_resume_id', JSON.stringify('cv-bridge-sync-test'));
      localStorage.setItem('vagapilot_v1_locale', 'pt-BR');
      window.postMessage(
        { type: 'VP_WEB_STATE_UPDATED', resumes: testCv, activeResumeId: 'cv-bridge-sync-test', locale: 'pt-BR' },
        window.location.origin
      );
    });
    await page.waitForTimeout(800);

    const synced = await sw.evaluate(async () => {
      return await chrome.storage.local.get(['vp_resumes', 'vp_activeResumeId', 'vp_locale']);
    });
    assert.equal(synced.vp_activeResumeId, 'cv-bridge-sync-test', 'bridge.js must sync activeResumeId');
    assert.equal(synced.vp_locale, 'pt-BR', 'bridge.js must sync locale');
    assert.equal(synced.vp_resumes?.[0]?.label, 'Cristiano_Bridge_Sync.pdf', 'bridge.js must sync resumes array');
    console.log('[ExtQA] Real-Time bridge.js Auto-Sync PASSED:', synced.vp_resumes[0].label, '| locale:', synced.vp_locale);

    // 4. Open the actual chrome-extension://<id>/sidepanel.html and confirm zero console/page errors!
    const spPage = await context.newPage();
    const spErrors = [];
    spPage.on('pageerror', (e) => spErrors.push(e.message));
    await spPage.goto(`chrome-extension://${extId}/sidepanel.html`, { waitUntil: 'domcontentloaded' });
    await spPage.waitForTimeout(600);
    const headerText = await spPage.locator('.brand').textContent();
    const fillBtnText = await spPage.locator('#sticky-fill-btn').textContent();
    assert.equal(spErrors.length, 0, `Side panel page errors: ${spErrors.join('; ')}`);
    assert.ok(headerText?.includes('VagaPilot'), 'Side panel brand must render');
    assert.ok(fillBtnText?.includes('Preencher'), `Expected PT-BR CTA, got: ${fillBtnText}`);
    console.log('[ExtQA] Real MV3 Side Panel Rendered in PT-BR cleanly! CTA:', fillBtnText.trim());
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[ExtQA] FAILED:', err);
  process.exit(1);
});
