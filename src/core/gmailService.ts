export interface EmailPdfAttachment {
  filename: string;
  base64: string;
}

export interface SendGmailParams {
  to: string;
  from?: string;
  subject: string;
  body: string;
  pdfFilename?: string;
  pdfBase64?: string;
  attachments?: EmailPdfAttachment[];
}

export interface GmailSendResult {
  id: string;
  threadId?: string;
}

/**
 * Strip CR, LF, NUL, and control characters from email header values to prevent MIME header injection.
 */
export function sanitizeHeaderValue(value: string): string {
  return String(value || '')
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizeAttachmentFilename(filename: string): string {
  const cleaned = sanitizeHeaderValue(filename)
    .replace(/["\\/:*?<>|;]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 110);
  if (!cleaned) return 'Resume_CV.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export function isValidEmailAddress(raw: string): boolean {
  const cleaned = sanitizeHeaderValue(raw);
  return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(cleaned);
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes);
}

export function base64UrlEncodeUtf8(text: string): string {
  return utf8ToBase64(text)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Encode header text as RFC 2047 UTF-8 Base64 when non-ASCII characters (e.g. Portuguese accents) are present.
 */
export function encodeRfc2047Utf8(raw: string): string {
  const clean = sanitizeHeaderValue(raw);
  if (!clean) return '';
  if (/^[\x20-\x7e]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

function wrapBase64Lines(base64: string, lineLength = 76): string {
  const compact = base64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < compact.length; i += lineLength) {
    lines.push(compact.slice(i, i + lineLength));
  }
  return lines.join('\r\n');
}

/**
 * Build an RFC 2822 / MIME email (multipart/mixed when a PDF attachment is included).
 * UTF-8 body is base64-encoded so Portuguese accents and special characters are preserved verbatim.
 */
export function buildMimeEmailWithPdf(params: SendGmailParams): string {
  const to = sanitizeHeaderValue(params.to);
  if (!isValidEmailAddress(to)) {
    throw new Error('Recipient email address is invalid.');
  }
  const subject = encodeRfc2047Utf8(params.subject || 'Job Application');
  const from = params.from ? sanitizeHeaderValue(params.from) : '';
  const normalizedBody = String(params.body || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
  const bodyBase64 = wrapBase64Lines(utf8ToBase64(normalizedBody));

  const headers: string[] = [];
  if (from) headers.push(`From: ${from}`);
  headers.push(`To: ${to}`);
  headers.push(`Subject: ${subject}`);
  headers.push('MIME-Version: 1.0');

  const allAttachments: EmailPdfAttachment[] = [];
  if (Array.isArray(params.attachments) && params.attachments.length > 0) {
    for (const att of params.attachments) {
      if (att?.base64 && att.base64.trim().length > 0) {
        allAttachments.push(att);
      }
    }
  } else if (params.pdfBase64 && params.pdfBase64.trim().length > 0) {
    allAttachments.push({
      filename: params.pdfFilename || 'Resume_CV.pdf',
      base64: params.pdfBase64,
    });
  }

  if (allAttachments.length > 0) {
    const boundary = `vagapilot_boundary_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

    const parts: string[] = [
      ...headers,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      bodyBase64,
      '',
    ];

    for (const att of allAttachments) {
      const safeFilename = sanitizeAttachmentFilename(att.filename || 'Resume_CV.pdf');
      const cleanPdfBase64 = wrapBase64Lines(
        att.base64.replace(/^data:application\/pdf;base64,/i, '')
      );
      parts.push(
        `--${boundary}`,
        `Content-Type: application/pdf; name="${safeFilename}"`,
        `Content-Disposition: attachment; filename="${safeFilename}"`,
        'Content-Transfer-Encoding: base64',
        '',
        cleanPdfBase64,
        ''
      );
    }

    parts.push(`--${boundary}--`, '');
    return parts.join('\r\n');
  }

  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: base64');

  return [...headers, '', bodyBase64, ''].join('\r\n');
}

/**
 * Send an email via Gmail REST API using the in-memory OAuth access token.
 * Must only be invoked AFTER explicit user confirmation in the UI.
 */
export async function sendGmailMessage(
  accessToken: string,
  params: SendGmailParams
): Promise<GmailSendResult> {
  if (!accessToken || !accessToken.trim()) {
    throw new Error('Gmail authorization is required before sending. Click "Connect Gmail" first.');
  }

  const mimeMessage = buildMimeEmailWithPdf(params);
  const raw = base64UrlEncodeUtf8(mimeMessage);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    threadId?: string;
    error?: { code?: number; message?: string; status?: string };
  };

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Gmail permission expired or was not granted. Click "Connect Gmail" to re-authorize sending.'
      );
    }
    throw new Error(
      data?.error?.message || `Gmail send failed (HTTP ${response.status}).`
    );
  }

  return {
    id: data.id || 'sent',
    threadId: data.threadId,
  };
}

export interface ApplicationReceiptDetails {
  candidateEmail: string;
  jobTitle: string;
  company: string;
  url?: string;
  location?: string;
  salary?: string;
  atsType?: string;
  resumeLabel?: string;
  appliedAt?: string;
  matchScore?: number;
  fieldsFilled?: number;
  notes?: string;
  trackId?: string;
}

/**
 * Builds a structured self-tracking Gmail confirmation email so the user has an
 * auditable receipt in their inbox (ready for future Gmail Interview/Meeting sync).
 */
export function buildApplicationReceiptEmail(details: ApplicationReceiptDetails): SendGmailParams {
  const safeEmail = sanitizeHeaderValue(details.candidateEmail);
  if (!isValidEmailAddress(safeEmail)) {
    throw new Error('E-mail do candidato inválido para enviar recibo de tracking.');
  }
  const appliedDate = details.appliedAt
    ? new Date(details.appliedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const trackTag = details.trackId || `vp-${Date.now().toString(36)}`;

  const subject = `[VagaPilot Tracking] Você se aplicou: ${details.jobTitle} @ ${details.company}`;
  const bodyLines = [
    `Olá! Registro automático de candidatura concluída pelo VagaPilot:`,
    '',
    `• Vaga: ${details.jobTitle}`,
    `• Empresa: ${details.company}`,
    `• Plataforma (ATS): ${details.atsType || 'Site da empresa'}`,
    `• Localização: ${details.location || 'Não informada'}`,
    `• Faixa Salarial: ${details.salary || 'Não informada'}`,
    `• Link direto da vaga: ${details.url || 'Não informado'}`,
    `• Data/Hora: ${appliedDate}`,
    `• Currículo usado: ${details.resumeLabel || 'Currículo ativo'}`,
    ...(typeof details.matchScore === 'number' ? [`• Compatibilidade (Match): ${details.matchScore}%`] : []),
    ...(typeof details.fieldsFilled === 'number' && details.fieldsFilled > 0
      ? [`• Campos preenchidos: ${details.fieldsFilled}`]
      : []),
    ...(details.notes ? ['', `Observações:`, details.notes] : []),
    '',
    `---`,
    `ID de Rastreamento (para sincronização futura de entrevistas/reuniões no Gmail): [VP-TRACK-ID: ${trackTag}]`,
  ];

  return {
    to: safeEmail,
    from: safeEmail,
    subject,
    body: bodyLines.join('\n'),
  };
}

export async function sendApplicationReceiptViaGmail(
  accessToken: string,
  details: ApplicationReceiptDetails
): Promise<GmailSendResult> {
  const emailParams = buildApplicationReceiptEmail(details);
  return sendGmailMessage(accessToken, emailParams);
}
