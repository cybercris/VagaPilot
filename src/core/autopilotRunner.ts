import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { evaluateJobTrust } from './scamDetector';
import { createSsrfRequestGuard, validatePublicJobUrlWithDns } from './serverSsrf';
import { buildChromeExtensionFiles } from './urlUtils';
import type {
  AutopilotJobResult,
  AutopilotRunState,
  ExploredJobLead,
  ResumeProfile,
  UserSettings,
} from './types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const HISTORY_FILE = path.join(DATA_DIR, 'autopilot-history.json');
const SHOT_DIR = path.resolve(process.cwd(), 'public', 'qa-reports', 'autopilot');

interface AutopilotHistoryFile {
  appliedByUrl: Record<
    string,
    {
      title: string;
      company: string;
      appliedAt: string;
      status: string;
    }
  >;
  dailySubmitted: Record<string, number>; // YYYY-MM-DD -> count
}

function todayIsoKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeUrlForDedup(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'source', 'gh_src'].forEach((k) =>
      u.searchParams.delete(k)
    );
    return u.toString().replace(/\/(application|apply)\/?$/i, '').replace(/\/+$/, '');
  } catch {
    return String(rawUrl || '').split('#')[0].replace(/\/+$/, '');
  }
}

export function loadAutopilotHistory(): AutopilotHistoryFile {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')) as Partial<AutopilotHistoryFile>;
      return {
        appliedByUrl: parsed.appliedByUrl || {},
        dailySubmitted: parsed.dailySubmitted || {},
      };
    }
  } catch {
    // Fallback to clean history
  }
  return { appliedByUrl: {}, dailySubmitted: {} };
}

function saveAutopilotHistory(history: AutopilotHistoryFile): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
}

function loadExtensionAutofillBundle() {
  const files = buildChromeExtensionFiles({ appOrigin: 'http://localhost:3000' });
  const spJs = files.find((f) => f.filename === 'sidepanel.js')?.content || '';
  const cutIdx = spJs.indexOf('async function readActiveTabDom()');
  if (cutIdx < 0) throw new Error('Extension sidepanel bundle missing readActiveTabDom');

  const pureSlice = spJs.slice(0, cutIdx);
  const sandbox: Record<string, unknown> = {
    URL,
    Date,
    RegExp,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Uint8Array,
    Intl,
    navigator: { languages: ['pt-BR', 'en-US'], language: 'pt-BR' },
    document: { getElementById: () => null, querySelectorAll: () => [] },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(pureSlice, sandbox, { filename: 'autopilot-ext-pure.js' });

  return {
    runHeuristics: sandbox.runHeuristics as (
      fields: Array<Record<string, unknown>>,
      resume: ResumeProfile,
      settings: UserSettings,
      job: Record<string, unknown>
    ) => { resolved: Array<Record<string, unknown>>; unresolved: Array<Record<string, unknown>> },
    buildMinimalResumePdfBytes: sandbox.buildMinimalResumePdfBytes as (cv: ResumeProfile) => number[],
    extractLivePageDomSrc: (sandbox.extractLivePageDom as () => unknown).toString(),
    injectFieldsAndRepeatersSrc: (sandbox.injectFieldsAndRepeaters as () => unknown).toString(),
  };
}

let activeRunState: AutopilotRunState | null = null;
let abortRequested = false;

export function getAutopilotStatus(): AutopilotRunState {
  const hist = loadAutopilotHistory();
  const dailyCount = hist.dailySubmitted[todayIsoKey()] || 0;
  if (activeRunState) {
    return { ...activeRunState, dailyAppliedCount: dailyCount };
  }
  return {
    runId: '',
    running: false,
    mode: 'dry_run',
    startedAt: '',
    total: 0,
    completed: 0,
    dailyAppliedCount: dailyCount,
    maxPerDay: 10,
    results: [],
  };
}

export function stopAutopilotRun(): boolean {
  if (!activeRunState || !activeRunState.running) return false;
  abortRequested = true;
  return true;
}

export interface StartAutopilotOptions {
  jobs: ExploredJobLead[];
  resume: ResumeProfile;
  settings: UserSettings;
  mode: 'dry_run' | 'auto_submit';
  maxPerDay?: number;
  baseUrl?: string;
}

/**
 * Starts a background Playwright personal autopilot run across the selected verified jobs.
 * NEVER attempts to bypass CAPTCHAs/anti-bot gates — pauses cleanly on any CAPTCHA and hands off to user.
 */
export function startAutopilotBatch(opts: StartAutopilotOptions): AutopilotRunState {
  if (activeRunState?.running) {
    throw new Error('Já existe uma execução do Piloto Automático em andamento.');
  }

  const jobs = (opts.jobs || []).slice(0, 15);
  if (jobs.length === 0) {
    throw new Error('Selecione ao menos 1 vaga para iniciar o Piloto Automático.');
  }

  const hist = loadAutopilotHistory();
  const maxPerDay = Math.max(1, Math.min(25, opts.maxPerDay || 10));
  const dailyCount = hist.dailySubmitted[todayIsoKey()] || 0;

  abortRequested = false;
  activeRunState = {
    runId: `ap-${Date.now()}`,
    running: true,
    mode: opts.mode === 'auto_submit' ? 'auto_submit' : 'dry_run',
    startedAt: new Date().toISOString(),
    total: jobs.length,
    completed: 0,
    dailyAppliedCount: dailyCount,
    maxPerDay,
    currentJobLabel: `${jobs[0].title} @ ${jobs[0].company}`,
    results: jobs.map((j) => ({
      jobId: j.id,
      title: j.title,
      company: j.company,
      atsType: j.atsType,
      url: j.url,
      status: 'queued',
      fieldsDetected: 0,
      fieldsFilled: 0,
      repeaterEduFilled: 0,
      repeaterExpFilled: 0,
      captchaDetected: false,
      message: 'Na fila...',
    })),
  };

  // Run asynchronously so the UI can poll /api/autopilot/status live
  void executeAutopilotBatch(opts, activeRunState).catch((err) => {
    if (activeRunState) {
      activeRunState.running = false;
      activeRunState.finishedAt = new Date().toISOString();
      activeRunState.currentJobLabel = err instanceof Error ? err.message : 'Autopilot error';
    }
  });

  return getAutopilotStatus();
}

async function executeAutopilotBatch(
  opts: StartAutopilotOptions,
  runState: AutopilotRunState
): Promise<void> {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const ext = loadExtensionAutofillBundle();
  const baseUrl = opts.baseUrl || `http://127.0.0.1:${process.env.PORT || 3000}`;
  const pdfBytes = ext.buildMinimalResumePdfBytes(opts.resume);

  // playwright-core is a devDependency: load it lazily so the production server bundle
  // (installed with `npm ci --omit=dev`) never needs it at startup.
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  // SSRF Defense (CWE-918): every request the headless browser makes (navigations, redirect hops,
  // sub-resources, XHR, popups) is DNS-checked against loopback/RFC1918/metadata ranges.
  const ssrfGuard = createSsrfRequestGuard();

  try {
    for (let i = 0; i < opts.jobs.length; i += 1) {
      if (abortRequested) {
        for (let k = i; k < runState.results.length; k += 1) {
          if (runState.results[k].status === 'queued') {
            runState.results[k].status = 'failed';
            runState.results[k].message = 'Cancelado pelo usuário.';
          }
        }
        break;
      }

      const job = opts.jobs[i];
      const rec = runState.results[i];
      runState.currentJobLabel = `${job.title} @ ${job.company}`;
      rec.status = 'running';
      rec.message = 'Abrindo vaga e verificando segurança...';

      const hist = loadAutopilotHistory();
      const todayKey = todayIsoKey();
      const normUrl = normalizeUrlForDedup(job.url);

      // Guardrail 1: Anti-scam check
      const trust = evaluateJobTrust({
        title: job.title,
        company: job.company,
        url: job.url,
        location: job.location,
        salary: job.salary,
        description: job.fullDescription || job.summary,
      });
      if (trust.verdict === 'high_risk') {
        rec.status = 'skipped_low_trust';
        rec.message = `Bloqueada pelo escudo Anti-Scam (${trust.trustScore}/100): ${trust.redFlags[0] || 'alto risco'}.`;
        rec.finishedAt = new Date().toISOString();
        runState.completed += 1;
        continue;
      }

      // Guardrail 2: Deduplication against previously submitted jobs
      if (runState.mode === 'auto_submit' && hist.appliedByUrl[normUrl]) {
        rec.status = 'skipped_duplicate';
        rec.message = `Já aplicada anteriormente em ${hist.appliedByUrl[normUrl].appliedAt.slice(0, 10)}.`;
        rec.finishedAt = new Date().toISOString();
        runState.completed += 1;
        continue;
      }

      // Guardrail 3: Daily cap in auto_submit mode
      if (runState.mode === 'auto_submit' && (hist.dailySubmitted[todayKey] || 0) >= runState.maxPerDay) {
        rec.status = 'failed';
        rec.message = `Limite diário de segurança atingido (${runState.maxPerDay}/dia).`;
        rec.finishedAt = new Date().toISOString();
        runState.completed += 1;
        continue;
      }

      const context = await browser.newContext({
        viewport: { width: 1366, height: 920 },
        locale: job.language === 'pt-BR' ? 'pt-BR' : 'en-US',
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });
      await context.route('**/*', ssrfGuard.handleRoute);
      const page = await context.newPage();

      try {
        // Resolve direct /apply URL for Lever & Ashby when needed
        let targetUrl = job.url;
        if (/jobs\.lever\.co\/[^/]+\/[^/]+\/?$/i.test(targetUrl) && !targetUrl.endsWith('/apply')) {
          targetUrl = `${targetUrl.replace(/\/+$/, '')}/apply`;
        } else if (/jobs\.ashbyhq\.com\/[^/]+\/[^/]+\/?$/i.test(targetUrl) && !targetUrl.endsWith('/application')) {
          targetUrl = `${targetUrl.replace(/\/+$/, '')}/application`;
        }

        // SSRF Defense (CWE-918): strictly reject file://, localhost, RFC1918, and cloud metadata IPs before navigation
        const urlGuard = await validatePublicJobUrlWithDns(targetUrl);
        if (!urlGuard.ok) {
          rec.status = 'skipped_low_trust';
          rec.message = `URL bloqueada pela proteção SSRF: ${urlGuard.error || 'endereço não público'}.`;
          rec.finishedAt = new Date().toISOString();
          runState.completed += 1;
          await context.close();
          continue;
        }

        await page.goto(urlGuard.url, { waitUntil: 'domcontentloaded', timeout: 22000 });
        await page.waitForTimeout(2200);

        // Re-validate final URL after any HTTP redirect
        const postRedirectGuard = await validatePublicJobUrlWithDns(page.url());
        if (!postRedirectGuard.ok) {
          rec.status = 'skipped_low_trust';
          rec.message = 'Redirecionamento bloqueado pela proteção SSRF (host privado/não público).';
          rec.finishedAt = new Date().toISOString();
          runState.completed += 1;
          await context.close();
          continue;
        }

        // Dismiss non-intrusive cookie banners
        for (const cTxt of ['Accept all', 'Accept All', 'Allow all', 'Accept cookies', 'I accept', 'Got it']) {
          try {
            const btn = page.locator(`button:has-text("${cTxt}")`).first();
            if (await btn.isVisible({ timeout: 300 })) {
              await btn.click({ timeout: 800 });
              await page.waitForTimeout(250);
              break;
            }
          } catch {
            // Ignore
          }
        }

        // Strict CAPTCHA / Anti-Bot detection (NEVER bypass — hand off cleanly to human!)
        const captchaHit = await page.evaluate(() => {
          const text = (document.body?.innerText || '').toLowerCase();
          if (
            /verification required|slide right to secure|verify you are human|just a moment\.\.\.|checking your browser|captcha/i.test(
              text
            )
          ) {
            return true;
          }
          const challengeFrames = document.querySelectorAll(
            'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .cf-turnstile, .g-recaptcha, .h-captcha'
          );
          // Invisible reCAPTCHA badge on Greenhouse doesn't block form filling unless visible challenge is active;
          // only treat interactive visible challenge iframes or Turnstile/hCaptcha as blocking!
          for (const frame of Array.from(challengeFrames)) {
            const rect = frame.getBoundingClientRect();
            const src = (frame.getAttribute('src') || '').toLowerCase();
            if (src.includes('bframe') || src.includes('hcaptcha') || src.includes('turnstile')) {
              if (rect.width > 80 && rect.height > 50) return true;
            }
          }
          return false;
        });

        // Helper: find the real ATS application frame (handles cross-origin Greenhouse/Lever/Ashby/Workable iframes like brex.com!)
        const findBestAppFrame = async () => {
          const atsFrameRx =
            /greenhouse\.io\/embed\/job_app|job-boards\.greenhouse\.io|boards\.greenhouse\.io|jobs\.ashbyhq\.com|jobs\.lever\.co|apply\.workable\.com|jobs\.smartrecruiters\.com|breezy\.hr|gupy\.io/i;
          let bestFrame = page.mainFrame();
          let bestScore = -1;
          for (const fr of page.frames()) {
            try {
              const fUrl = fr.url();
              if (!fUrl || fUrl === 'about:blank') continue;
              const stats = await fr.evaluate(() => {
                const inputs = document.querySelectorAll(
                  'input:not([type="hidden"]):not([type="search"]):not([type="submit"]):not([type="button"]), select, textarea, [role="combobox"]'
                ).length;
                const hasEmailOrFile = Boolean(
                  document.querySelector('input[type="email"], input[type="file"], input[name*="email" i], input[id*="email" i], input[id*="first_name" i]')
                );
                return { inputs, hasEmailOrFile };
              });
              const score =
                stats.inputs * 2 +
                (stats.hasEmailOrFile ? 20 : 0) +
                (atsFrameRx.test(fUrl) ? 15 : 0);
              if (score > bestScore) {
                bestScore = score;
                bestFrame = fr;
              }
            } catch {
              // Skip inaccessible frame
            }
          }
          return bestFrame;
        };

        let activePage = page;
        let targetFrame = await findBestAppFrame();

        // Scan live DOM on targetFrame; if landing on an aggregator or JD overview (< 3 fields / no email+name input),
        // click Apply / follow external ATS link (handling new tabs cleanly with SSRF check!)
        let dom = (await targetFrame.evaluate(`(${ext.extractLivePageDomSrc})()`)) as {
          title?: string;
          rawText?: string;
          fields?: Array<Record<string, unknown>>;
          detectedRepeaters?: { education: boolean; experience: boolean };
        };

        const hasRealFormFields = (fList: Array<Record<string, unknown>> | undefined) =>
          (fList || []).some((f) => {
            const k = `${f.label || ''} ${f.name || ''} ${f.id || ''} ${f.type || ''}`.toLowerCase();
            return /email|first.?name|full.?name|resume|curr[ií]culo|file/.test(k);
          });

        if (!hasRealFormFields(dom.fields) && !captchaHit) {
          for (const applyLabel of [
            'Apply for this job',
            'Apply for this position',
            'Apply now',
            'Apply Now',
            'Apply on company site',
            'Application',
            'Candidatar-se',
            'Apply',
          ]) {
            try {
              const loc = targetFrame
                .locator(`a:has-text("${applyLabel}"), button:has-text("${applyLabel}")`)
                .first();
              if (!(await loc.isVisible({ timeout: 500 }))) continue;

              const href = await loc.getAttribute('href').catch(() => null);
              if (href && /^https?:\/\//i.test(href)) {
                const extGuard = await validatePublicJobUrlWithDns(href);
                if (extGuard.ok) {
                  await activePage.goto(extGuard.url, { waitUntil: 'domcontentloaded', timeout: 22000 });
                  await activePage.waitForTimeout(2400);
                  break;
                }
              }

              const popupPromise = context.waitForEvent('page', { timeout: 3500 }).catch(() => null);
              await loc.click({ timeout: 2500 });
              const popup = await popupPromise;
              if (popup) {
                await popup.waitForLoadState('domcontentloaded', { timeout: 18000 }).catch(() => undefined);
                const popGuard = await validatePublicJobUrlWithDns(popup.url());
                if (popGuard.ok) {
                  activePage = popup;
                  await activePage.waitForTimeout(2200);
                }
              } else {
                await activePage.waitForTimeout(2200);
              }
              break;
            } catch {
              // Try next label
            }
          }
          targetFrame = await findBestAppFrame();
          dom = (await targetFrame.evaluate(`(${ext.extractLivePageDomSrc})()`)) as typeof dom;
        }

        const fields = dom.fields || [];
        rec.fieldsDetected = fields.length;

        if (captchaHit && fields.length === 0) {
          rec.captchaDetected = true;
          rec.status = 'needs_human_captcha';
          const shotFile = `${runState.runId}-${i + 1}-captcha.png`;
          await activePage.screenshot({ path: path.join(SHOT_DIR, shotFile) });
          rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
          rec.message = 'Portal protegido por verificação anti-bot/CAPTCHA. Abra o link no Chrome para concluir manualmente.';
          rec.finishedAt = new Date().toISOString();
          runState.completed += 1;
          await context.close();
          continue;
        }

        if (fields.length === 0 && !dom.detectedRepeaters?.education && !dom.detectedRepeaters?.experience) {
          rec.status = 'failed';
          const shotFile = `${runState.runId}-${i + 1}-noform.png`;
          await activePage.screenshot({ path: path.join(SHOT_DIR, shotFile) });
          rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
          rec.message = 'Nenhum formulário aberto detectado (pode exigir login no portal ou redirecionar para site externo).';
          rec.finishedAt = new Date().toISOString();
          runState.completed += 1;
          await context.close();
          continue;
        }

        // Stage 1: Zero-token heuristics
        const pageJob = {
          id: job.id,
          title: dom.title || job.title,
          company: job.company,
          location: job.location,
          salary: job.salary,
          atsType: job.atsType,
          language: job.language,
          url: activePage.url(),
          description: (dom.rawText || job.fullDescription || job.summary || '').slice(0, 6000),
        };
        const heur = ext.runHeuristics(fields, opts.resume, opts.settings, pageJob);

        // Stage 2: Call local /api/ai/autofill for unresolved non-EEO fields
        const aiCandidates = (heur.unresolved || [])
          .filter(
            (f) =>
              !/\b(gender|race|ethnicity|veteran|disability|hispanic|latino|pronoun|sexual\s*orientation)\b/i.test(
                `${f.label || ''} ${f.name || ''}`
              )
          )
          .slice(0, 14);

        let aiMapped: Array<Record<string, unknown>> = [];
        if (aiCandidates.length > 0) {
          try {
            const aiResp = await fetch(`${baseUrl}/api/ai/autofill`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                resume: opts.resume,
                job: pageJob,
                settings: opts.settings,
                fields: aiCandidates,
              }),
            });
            if (aiResp.ok) {
              const data = (await aiResp.json()) as {
                mappings?: Array<{ fieldId: string; value: string; reasoning?: string }>;
              };
              const fMap = new Map(aiCandidates.map((f) => [String(f.id), f]));
              aiMapped = (data.mappings || [])
                .filter((m) => m && m.value)
                .map((m) => ({
                  fieldId: m.fieldId,
                  label: fMap.get(m.fieldId)?.label || m.fieldId,
                  value: m.value,
                  source: 'ai',
                  fieldType: fMap.get(m.fieldId)?.type || 'text',
                  reasoning: m.reasoning || '',
                }));
            }
          } catch {
            // Keep heuristics even if AI call fails
          }
        }

        const allMappings = [...heur.resolved, ...aiMapped];

        // Stage 3: Attach real uploaded CV PDF natively via Playwright setInputFiles (bypasses DataTransfer limits & uses exact user PDF!)
        const rawPdfB64 = String(opts.resume.rawPdfBase64 || '').replace(/^data:application\/pdf;base64,/i, '').trim();
        const realPdfBuf = rawPdfB64 ? Buffer.from(rawPdfB64, 'base64') : Buffer.from(Uint8Array.from(pdfBytes));
        const pdfFileName =
          opts.resume.sourcePdfName ||
          `${(opts.resume.basics?.fullName || 'Candidate').trim().replace(/\s+/g, '_')}_CV.pdf`;
        let nativeFileUploaded = false;
        try {
          const fileMappings = allMappings.filter((m) => m.fieldType === 'file');
          for (const fm of fileMappings) {
            const fLoc = targetFrame.locator(`[data-vagapilot-id="${String(fm.fieldId).replace(/"/g, '\\"')}"]`).first();
            if ((await fLoc.count()) > 0) {
              await fLoc.setInputFiles({
                name: pdfFileName.toLowerCase().endsWith('.pdf') ? pdfFileName : `${pdfFileName}.pdf`,
                mimeType: 'application/pdf',
                buffer: realPdfBuf,
              });
              nativeFileUploaded = true;
            }
          }
        } catch {
          nativeFileUploaded = false;
        }

        // Inject flat fields + selects + comboboxes + repeaters via CDP Runtime.evaluate
        // (COMPLETELY BYPASSES strict CSP 'script-src nonce-...' on Ashby/ElevenLabs/Linear!)
        const nonFileMappings = nativeFileUploaded
          ? allMappings.filter((m) => m.fieldType !== 'file')
          : allMappings;
        const fallbackPdfBytes = nativeFileUploaded ? [] : pdfBytes;
        const safeResumeForDom = { ...opts.resume, rawPdfBase64: undefined };

        const runInjectOnFrame = async () =>
          (await targetFrame.evaluate(
            `(${ext.injectFieldsAndRepeatersSrc})(${JSON.stringify(nonFileMappings)}, ${JSON.stringify(fallbackPdfBytes)}, ${JSON.stringify(safeResumeForDom)})`
          )) as {
            filledCount: number;
            repeaterEducationCount: number;
            repeaterExperienceCount: number;
          };

        let injectRes: { filledCount: number; repeaterEducationCount: number; repeaterExperienceCount: number };
        try {
          injectRes = await runInjectOnFrame();
        } catch (injErr) {
          if (injErr instanceof Error && /Execution context was destroyed/i.test(injErr.message)) {
            await activePage.waitForLoadState('domcontentloaded', { timeout: 12000 }).catch(() => undefined);
            await activePage.waitForTimeout(1500);
            targetFrame = await findBestAppFrame();
            injectRes = await runInjectOnFrame();
          } else {
            throw injErr;
          }
        }

        rec.fieldsFilled = (injectRes.filledCount || 0) + (nativeFileUploaded ? 1 : 0);
        rec.repeaterEduFilled = injectRes.repeaterEducationCount || 0;
        rec.repeaterExpFilled = injectRes.repeaterExperienceCount || 0;

        // Scroll targetFrame (and parent iframe element if embedded, e.g. Brex) into view cleanly
        try {
          if (targetFrame !== activePage.mainFrame()) {
            const iframeEl = await targetFrame.frameElement();
            await iframeEl.scrollIntoViewIfNeeded().catch(() => undefined);
          }
          await targetFrame.evaluate(() => {
            const g = document.querySelector('[style*="10b981"]');
            if (g) g.scrollIntoView({ behavior: 'instant', block: 'center' });
          });
        } catch {
          // Ignore cross-nav scroll errors
        }
        await activePage.waitForTimeout(350);

        if (runState.mode === 'dry_run') {
          const shotFile = `${runState.runId}-${i + 1}-dryrun.png`;
          await activePage.screenshot({ path: path.join(SHOT_DIR, shotFile) });
          rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
          rec.status = 'filled_dry_run';
          rec.message = `Simulação concluída: ${rec.fieldsFilled} campo(s) preenchidos em verde (não enviado).`;
        } else {
          // Mode: auto_submit (explicitly armed by user!)
          // Re-verify no blocking CAPTCHA widget before submitting
          const hasInteractiveCaptcha = await targetFrame.evaluate(() => {
            const els = document.querySelectorAll(
              '.h-captcha, .cf-turnstile, iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], iframe[title*="recaptcha challenge"]'
            );
            for (const el of Array.from(els)) {
              const r = el.getBoundingClientRect();
              if (r.width > 60 && r.height > 40) return true;
            }
            return false;
          });
          if (hasInteractiveCaptcha || captchaHit) {
            const shotFile = `${runState.runId}-${i + 1}-captcha-handoff.png`;
            await activePage.screenshot({ path: path.join(SHOT_DIR, shotFile) });
            rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
            rec.captchaDetected = true;
            rec.status = 'needs_human_captcha';
            rec.message = `Formulário preenchido (${rec.fieldsFilled} campos), mas exige verificação humana — abra o link para finalizar.`;
          } else {
            // Locate primary Submit button on targetFrame safely
            const submitLoc = targetFrame
              .locator(
                'button[type="submit"]:visible, input[type="submit"]:visible, button:has-text("Submit application"):visible, button:has-text("Submit Application"):visible, button:has-text("Send application"):visible, button:has-text("Enviar candidatura"):visible'
              )
              .last();
            if (await submitLoc.isVisible({ timeout: 1500 }).catch(() => false)) {
              const preSubmitUrl = targetFrame.url();
              await submitLoc.scrollIntoViewIfNeeded().catch(() => undefined);
              await activePage.waitForTimeout(300);
              await submitLoc.click({ timeout: 5000 });
              await activePage.waitForTimeout(5500);

              // HONEST POST-SUBMIT VERIFICATION: never falsely mark submitted if validation failed or CAPTCHA popped!
              const verify = await targetFrame
                .evaluate((beforeUrl: string) => {
                  const bodyText = (document.body?.innerText || '').toLowerCase();
                  const curUrl = window.location.href;
                  const confirmedRx =
                    /thank\s+you\s+for\s+applying|application\s+(?:has\s+been\s+)?(?:submitted|received)|we\s+(?:have\s+)?received\s+your\s+application|successfully\s+submitted|your\s+application\s+was\s+successfully|your\s+application\s+is\s+in|candidatura\s+enviada|obrigado\s+por\s+se\s+candidatar|inscri[çc][aã]o\s+realizada/i;
                  const confirmedUrlRx = /confirmation|thank-?you|applied|submitted|success/i;
                  const confirmed =
                    confirmedRx.test(bodyText) ||
                    (curUrl !== beforeUrl && confirmedUrlRx.test(curUrl));

                  // Check if interactive CAPTCHA appeared after clicking Submit
                  let postCaptcha = false;
                  const cFrames = document.querySelectorAll(
                    'iframe[src*="bframe"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], iframe[title*="recaptcha challenge"]'
                  );
                  for (const cf of Array.from(cFrames)) {
                    const r = cf.getBoundingClientRect();
                    if (r.width > 80 && r.height > 60) postCaptcha = true;
                  }
                  if (/verify\s+you\s+are\s+human|confirm\s+you(?:'|’)?re\s+a\s+human|complete\s+the\s+captcha|verification\s+code\s+was\s+sent\s+to|security\s+code\s+sent\s+to\s+your\s+email|enter\s+the\s+(?:\d+-character\s+)?(?:verification|security)\s+code|check\s+your\s+email\s+for\s+a\s+(?:verification|security)\s+code/i.test(bodyText)) {
                    postCaptcha = true;
                  }

                  // Check for visible required-field validation errors
                  const invalidNodes = Array.from(
                    document.querySelectorAll(
                      '[aria-invalid="true"], .field-error, .error-message, [class*="error-msg"], [class*="helper-error"], [class*="error_message"], [role="alert"]'
                    )
                  ).filter((n) => {
                    const r = n.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && (n.textContent || '').trim().length > 0;
                  });
                  if (invalidNodes[0]) {
                    invalidNodes[0].scrollIntoView({ behavior: 'instant', block: 'center' });
                  }
                  const errorSnippets = invalidNodes
                    .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60))
                    .slice(0, 3);
                  const hasValidationMsg =
                    errorSnippets.length > 0 ||
                    /\b(this\s+field\s+is\s+required|is\s+required|please\s+fill\s+out|campo\s+obrigat[óo]rio|preencha\s+este\s+campo)\b/i.test(
                      bodyText
                    );

                  return { confirmed, postCaptcha, hasValidationMsg, errorSnippets };
                }, preSubmitUrl)
                .catch(() => ({
                  confirmed: /confirmation|thank-?you|applied/i.test(activePage.url()),
                  postCaptcha: false,
                  hasValidationMsg: false,
                  errorSnippets: [] as string[],
                }));

              const capturePostShot = async (shotFile: string) => {
                const shotPath = path.join(SHOT_DIR, shotFile);
                if (targetFrame !== activePage.mainFrame()) {
                  try {
                    const iframeEl = await targetFrame.frameElement();
                    await iframeEl.scrollIntoViewIfNeeded();
                    await activePage.waitForTimeout(200);
                    await iframeEl.screenshot({ path: shotPath });
                    return;
                  } catch {
                    // Fallback to page screenshot
                  }
                }
                await activePage.screenshot({ path: shotPath });
              };

              if (verify.confirmed && !verify.hasValidationMsg) {
                const shotFile = `${runState.runId}-${i + 1}-submitted.png`;
                await capturePostShot(shotFile);
                rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;

                const nextHist = loadAutopilotHistory();
                nextHist.appliedByUrl[normUrl] = {
                  title: job.title,
                  company: job.company,
                  appliedAt: new Date().toISOString(),
                  status: 'submitted',
                };
                nextHist.dailySubmitted[todayKey] = (nextHist.dailySubmitted[todayKey] || 0) + 1;
                saveAutopilotHistory(nextHist);
                runState.dailyAppliedCount = nextHist.dailySubmitted[todayKey];

                rec.status = 'submitted';
                rec.message = `Candidatura CONFIRMADA e enviada (${rec.fieldsFilled} campos). Print de confirmação salvo!`;
              } else if (verify.postCaptcha) {
                const shotFile = `${runState.runId}-${i + 1}-captcha-post.png`;
                await capturePostShot(shotFile);
                rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
                rec.captchaDetected = true;
                rec.status = 'needs_human_captcha';
                rec.message = `Formulário preenchido (${rec.fieldsFilled} campos), mas o portal exibiu verificação humana/código de segurança ao enviar — conclua manualmente pelo link.`;
              } else {
                const shotFile = `${runState.runId}-${i + 1}-validation.png`;
                await capturePostShot(shotFile);
                rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
                rec.status = 'failed';
                rec.message = verify.errorSnippets.length
                  ? `Envio não confirmado — campos pendentes: ${verify.errorSnippets.join(' | ')}`
                  : `Botão enviar clicado (${rec.fieldsFilled} campos), mas sem confirmação visível do portal — revise o print antes de marcar como aplicada.`;
              }
            } else {
              const shotFile = `${runState.runId}-${i + 1}-nosubmit.png`;
              await activePage.screenshot({ path: path.join(SHOT_DIR, shotFile) });
              rec.screenshotUrl = `/qa-reports/autopilot/${shotFile}`;
              rec.status = 'filled_dry_run';
              rec.message = `Preenchidos ${rec.fieldsFilled} campos, mas botão Submit não estava visível — revise manualmente.`;
            }
          }
        }
      } catch (err) {
        rec.status = 'failed';
        rec.message = err instanceof Error ? err.message : 'Erro ao processar vaga.';
      } finally {
        rec.finishedAt = new Date().toISOString();
        runState.completed += 1;
        await context.close();
      }
    }
  } finally {
    await browser.close();
    runState.running = false;
    runState.finishedAt = new Date().toISOString();
    runState.currentJobLabel = undefined;
  }
}
