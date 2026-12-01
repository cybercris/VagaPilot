import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64UrlEncodeUtf8,
  buildMimeEmailWithPdf,
  encodeRfc2047Utf8,
  isValidEmailAddress,
  sanitizeAttachmentFilename,
  sanitizeHeaderValue,
} from './gmailService.ts';

test('sanitizeHeaderValue strips CRLF header injection payloads', () => {
  const malicious = 'denise.martins@getronics.com\r\nBcc: attacker@evil.com\nX-Injected: 1';
  const clean = sanitizeHeaderValue(malicious);
  assert.equal(clean.includes('\r'), false);
  assert.equal(clean.includes('\n'), false);
  assert.equal(clean, 'denise.martins@getronics.com Bcc: attacker@evil.com X-Injected: 1');
});

test('isValidEmailAddress validates standard recruiter emails and rejects injected headers', () => {
  assert.equal(isValidEmailAddress('denise.martins@getronics.com'), true);
  assert.equal(isValidEmailAddress('recruiting+br@startup.io'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('a@b.com\r\nBcc: evil@x.com'), false);
});

test('encodeRfc2047Utf8 encodes Portuguese accented subjects safely', () => {
  const ascii = encodeRfc2047Utf8('Senior Frontend Engineer | Acme');
  assert.equal(ascii, 'Senior Frontend Engineer | Acme');

  const ptSubject = encodeRfc2047Utf8('Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto');
  assert.ok(ptSubject.startsWith('=?UTF-8?B?'));
  assert.ok(ptSubject.endsWith('?='));
  const decoded = Buffer.from(ptSubject.slice(10, -2), 'base64').toString('utf8');
  assert.equal(decoded, 'Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto');
});

test('buildMimeEmailWithPdf generates multipart/mixed MIME with UTF-8 body and PDF attachment', () => {
  const fakePdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64');
  const mime = buildMimeEmailWithPdf({
    to: 'denise.martins@getronics.com',
    from: 'Cristiano Soares <crssoares.js@gmail.com>',
    subject: 'Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto',
    body: 'Olá, Denise\n\nTenho 7 anos de experiência e segue meu currículo em anexo.\n\nAtenciosamente, Cristiano Soares',
    pdfFilename: 'Cristiano Soares — Front-End Sênior.pdf',
    pdfBase64: fakePdfBase64,
  });

  assert.ok(mime.includes('To: denise.martins@getronics.com\r\n'));
  assert.ok(mime.includes('From: Cristiano Soares <crssoares.js@gmail.com>\r\n'));
  assert.ok(mime.includes('Content-Type: multipart/mixed; boundary="vagapilot_boundary_'));
  assert.ok(mime.includes('Content-Type: text/plain; charset="UTF-8"'));
  assert.ok(mime.includes('Content-Type: application/pdf; name="Cristiano_Soares_Front-End_S_nior.pdf"'));
  assert.ok(mime.includes('Content-Disposition: attachment; filename="Cristiano_Soares_Front-End_S_nior.pdf"'));
  assert.ok(mime.includes(fakePdfBase64));

  const encoded = base64UrlEncodeUtf8(mime);
  assert.equal(encoded.includes('+'), false);
  assert.equal(encoded.includes('/'), false);
  assert.equal(encoded.includes('='), false);
});

test('sanitizeAttachmentFilename prevents path traversal and quotes in Content-Disposition', () => {
  const safe = sanitizeAttachmentFilename('../../etc/passwd"; evil.pdf');
  assert.equal(safe.includes('/'), false);
  assert.equal(safe.includes('"'), false);
  assert.equal(safe.includes(';'), false);
  assert.ok(safe.endsWith('.pdf'));
});
