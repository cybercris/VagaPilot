export interface QaCheckItem {
  name: string;
  scenario?: string;
  passed: boolean;
  detail: string;
  durationMs?: number;
}

export interface QaScreenshotItem {
  filename: string;
  label: string;
  scenario: string;
  publicUrl: string;
}

export interface QaReportPayload {
  startedAt: string;
  completedAt: string;
  baseUrl: string;
  passed: boolean;
  summary: {
    totalChecks: number;
    passedChecks: number;
    failedChecks: number;
    consoleOrPageErrors: number;
    screenshotsCaptured: number;
    jobsTestedCount?: number;
  };
  scenarios?: Array<{
    id: string;
    title: string;
    status: 'passed' | 'failed';
    highlights: string[];
  }>;
  checks: QaCheckItem[];
  errors: string[];
  screenshots: QaScreenshotItem[];
}

export interface DriveUploadProgress {
  step: string;
  completed: number;
  total: number;
}

export interface DriveExportResult {
  folderId: string;
  folderUrl: string;
  docId: string;
  docUrl: string;
  markdownFileId?: string;
  markdownUrl?: string;
  uploadedScreenshots: Array<{
    filename: string;
    label: string;
    fileId: string;
    webViewLink: string;
  }>;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function createDriveFolder(accessToken: string, name: string): Promise<{ id: string; webViewLink: string }> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        'Google Drive permission expired or was not granted. Click "Connect Google Workspace" to authorize Drive & Gmail.'
      );
    }
    throw new Error(data.error?.message || `Failed to create Drive folder (HTTP ${res.status}).`);
  }
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/drive/folders/${data.id}`,
  };
}

async function uploadMultipartToDrive(
  accessToken: string,
  metadata: Record<string, unknown>,
  contentBlob: Blob,
  contentType: string
): Promise<{ id: string; webViewLink: string }> {
  const boundary = `vagapilot_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadataPart =
    `${delimiter}Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(metadata);
  const mediaHeader = `${delimiter}Content-Type: ${contentType}\r\n\r\n`;

  const multipartBody = new Blob([metadataPart, mediaHeader, contentBlob, closeDelimiter], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    webViewLink?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.id) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        'Google Drive permission expired or missing. Please reconnect your Google account.'
      );
    }
    throw new Error(data.error?.message || `Google Drive upload failed (HTTP ${res.status}).`);
  }

  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export function buildQaReportHtml(
  report: QaReportPayload,
  uploadedScreenshots: Array<{
    filename: string;
    label: string;
    scenario: string;
    webViewLink: string;
  }>
): string {
  const statusBadge = report.passed ? 'PASSED' : 'NEEDS REVIEW';
  const scenarioRows = (report.scenarios || [])
    .map(
      (sc) => `
      <div style="border:1px solid #d4d4d8;border-radius:8px;padding:12px;margin-bottom:12px;">
        <h3 style="margin:0 0 6px 0;font-size:15px;">${escapeHtml(sc.title)} — ${
          sc.status === 'passed' ? 'PASSED' : 'FAILED'
        }</h3>
        <ul style="margin:0;padding-left:18px;">
          ${sc.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
        </ul>
      </div>`
    )
    .join('');

  const checkRows = report.checks
    .map(
      (c) => `
      <tr>
        <td style="border:1px solid #d4d4d8;padding:6px 8px;">${escapeHtml(c.scenario || 'Core')}</td>
        <td style="border:1px solid #d4d4d8;padding:6px 8px;"><strong>${escapeHtml(c.name)}</strong></td>
        <td style="border:1px solid #d4d4d8;padding:6px 8px;">${c.passed ? 'PASS' : 'FAIL'}</td>
        <td style="border:1px solid #d4d4d8;padding:6px 8px;">${escapeHtml(c.detail)}</td>
      </tr>`
    )
    .join('');

  const screenshotRows = uploadedScreenshots
    .map(
      (s) => `
      <li>
        <strong>${escapeHtml(s.label)}</strong> (${escapeHtml(s.scenario)}) —
        <a href="${escapeHtml(s.webViewLink)}">${escapeHtml(s.filename)}</a>
      </li>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>VagaPilot Automated QA Report</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#18181b;line-height:1.5;">
  <h1 style="margin-bottom:4px;">VagaPilot — Automated End-to-End QA Report</h1>
  <p style="color:#52525b;margin-top:0;">
    <strong>Status:</strong> ${statusBadge} &nbsp;|&nbsp;
    <strong>Run Completed:</strong> ${escapeHtml(report.completedAt)} &nbsp;|&nbsp;
    <strong>Checks Passed:</strong> ${report.summary.passedChecks}/${report.summary.totalChecks} &nbsp;|&nbsp;
    <strong>Console/Page Errors:</strong> ${report.summary.consoleOrPageErrors} &nbsp;|&nbsp;
    <strong>Screenshots:</strong> ${uploadedScreenshots.length}
  </p>

  <h2>3-Job End-to-End Test Scenarios</h2>
  ${scenarioRows || '<p>All automated checks executed against live VagaPilot instance.</p>'}

  <h2>Uploaded Verification Screenshots (Google Drive Links)</h2>
  <ol>${screenshotRows}</ol>

  <h2>Detailed Verification Matrix</h2>
  <table style="border-collapse:collapse;width:100%;font-size:12px;">
    <thead>
      <tr style="background:#f4f4f5;">
        <th style="border:1px solid #d4d4d8;padding:6px 8px;text-align:left;">Scenario</th>
        <th style="border:1px solid #d4d4d8;padding:6px 8px;text-align:left;">Check</th>
        <th style="border:1px solid #d4d4d8;padding:6px 8px;text-align:left;">Result</th>
        <th style="border:1px solid #d4d4d8;padding:6px 8px;text-align:left;">Evidence / Output</th>
      </tr>
    </thead>
    <tbody>${checkRows}</tbody>
  </table>

  ${
    report.errors.length > 0
      ? `<h2>Errors Captured</h2><ul>${report.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>`
      : '<p style="margin-top:16px;color:#047857;"><strong>Zero browser console errors and zero uncaught page errors detected.</strong></p>'
  }
</body>
</html>`;
}

export function buildQaReportMarkdown(
  report: QaReportPayload,
  uploadedScreenshots?: Array<{
    filename: string;
    label: string;
    scenario: string;
    webViewLink: string;
  }>
): string {
  const lines: string[] = [];
  lines.push('# VagaPilot — Automated Playwright QA Verification Report');
  lines.push('');
  lines.push(`- **Status:** ${report.passed ? 'PASSED' : 'NEEDS REVIEW'}`);
  lines.push(`- **Started:** ${report.startedAt}`);
  lines.push(`- **Completed:** ${report.completedAt}`);
  lines.push(`- **Checks Passed:** ${report.summary.passedChecks} / ${report.summary.totalChecks}`);
  lines.push(`- **Failed Checks:** ${report.summary.failedChecks}`);
  lines.push(`- **Console / Page Errors:** ${report.summary.consoleOrPageErrors}`);
  lines.push(`- **Screenshots Captured:** ${uploadedScreenshots ? uploadedScreenshots.length : report.screenshots.length}`);
  lines.push('');

  if (report.scenarios && report.scenarios.length > 0) {
    lines.push('## End-to-End Scenarios');
    lines.push('');
    for (const sc of report.scenarios) {
      lines.push(`### ${sc.status === 'passed' ? '[PASS]' : '[FAIL]'} ${sc.title}`);
      for (const h of sc.highlights) {
        lines.push(`- ${h}`);
      }
      lines.push('');
    }
  }

  lines.push('## Verification Matrix (All Checks)');
  lines.push('');
  lines.push('| Scenario | Check | Status | Duration | Evidence / Details |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const c of report.checks) {
    const dur = typeof c.durationMs === 'number' ? `${(c.durationMs / 1000).toFixed(2)}s` : '—';
    const detail = String(c.detail || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    lines.push(`| ${c.scenario || 'Core'} | \`${c.name}\` | ${c.passed ? 'PASS' : 'FAIL'} | ${dur} | ${detail} |`);
  }
  lines.push('');

  lines.push('## Screenshots');
  lines.push('');
  if (uploadedScreenshots && uploadedScreenshots.length > 0) {
    uploadedScreenshots.forEach((s, i) => {
      lines.push(`${i + 1}. **${s.label}** (${s.scenario}) — [${s.filename}](${s.webViewLink})`);
    });
  } else {
    report.screenshots.forEach((s, i) => {
      lines.push(`${i + 1}. **${s.label}** (${s.scenario}) — \`${s.filename}\``);
    });
  }
  lines.push('');

  lines.push('## Errors & Observations');
  lines.push('');
  if (report.errors.length === 0) {
    lines.push('- Zero console errors and zero uncaught page exceptions detected.');
  } else {
    for (const e of report.errors) {
      lines.push(`- ${e}`);
    }
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Creates a timestamped folder in the user's Google Drive, uploads all QA screenshots,
 * uploads a raw Markdown (.md) report, and creates a formatted Google Doc linking every screenshot.
 * Must only be called AFTER explicit user confirmation in the UI.
 */
export async function exportQaReportToGoogleDrive(
  accessToken: string,
  report: QaReportPayload,
  onProgress?: (progress: DriveUploadProgress) => void
): Promise<DriveExportResult> {
  if (!accessToken || !accessToken.trim()) {
    throw new Error('Google Drive authorization is required first.');
  }

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const folderName = `VagaPilot QA Report — ${stamp}`;
  const totalSteps = report.screenshots.length + 3;
  let completed = 0;

  onProgress?.({ step: `Creating Drive folder "${folderName}"...`, completed, total: totalSteps });
  const folder = await createDriveFolder(accessToken, folderName);
  completed += 1;

  const uploadedScreenshots: Array<{
    filename: string;
    label: string;
    scenario: string;
    fileId: string;
    webViewLink: string;
  }> = [];

  for (const shot of report.screenshots) {
    onProgress?.({
      step: `Uploading screenshot ${shot.filename}...`,
      completed,
      total: totalSteps,
    });
    const imgRes = await fetch(shot.publicUrl);
    if (!imgRes.ok) {
      completed += 1;
      continue;
    }
    const imgBlob = await imgRes.blob();
    const uploaded = await uploadMultipartToDrive(
      accessToken,
      {
        name: shot.filename,
        parents: [folder.id],
        description: `${shot.scenario}: ${shot.label}`,
      },
      imgBlob,
      'image/png'
    );
    uploadedScreenshots.push({
      filename: shot.filename,
      label: shot.label,
      scenario: shot.scenario,
      fileId: uploaded.id,
      webViewLink: uploaded.webViewLink,
    });
    completed += 1;
  }

  onProgress?.({
    step: 'Uploading Markdown QA Report (.md)...',
    completed,
    total: totalSteps,
  });

  const mdContent = buildQaReportMarkdown(report, uploadedScreenshots);
  const mdResult = await uploadMultipartToDrive(
    accessToken,
    {
      name: `VagaPilot-QA-Report-${stamp.replace(/[: ]/g, '-')}.md`,
      mimeType: 'text/markdown',
      parents: [folder.id],
    },
    new Blob([mdContent], { type: 'text/markdown; charset=UTF-8' }),
    'text/markdown'
  );
  completed += 1;

  onProgress?.({
    step: 'Creating formatted Google Doc QA Report...',
    completed,
    total: totalSteps,
  });

  const html = buildQaReportHtml(report, uploadedScreenshots);
  const docResult = await uploadMultipartToDrive(
    accessToken,
    {
      name: `VagaPilot QA Test Report (${stamp})`,
      mimeType: 'application/vnd.google-apps.document',
      parents: [folder.id],
    },
    new Blob([html], { type: 'text/html; charset=UTF-8' }),
    'text/html'
  );
  completed += 1;

  onProgress?.({ step: 'Complete!', completed, total: totalSteps });

  return {
    folderId: folder.id,
    folderUrl: folder.webViewLink,
    docId: docResult.id,
    docUrl: `https://docs.google.com/document/d/${docResult.id}/edit`,
    markdownFileId: mdResult.id,
    markdownUrl: mdResult.webViewLink,
    uploadedScreenshots: uploadedScreenshots.map(({ filename, label, fileId, webViewLink }) => ({
      filename,
      label,
      fileId,
      webViewLink,
    })),
  };
}
