import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeBrazilianPiiText, sanitizePiiPayload } from './piiSanitizer';

test('redacts formatted and labeled Brazilian CPF and RG numbers accurately', () => {
  const input =
    'Candidato Lucas Andrade, CPF: 123.456.789-00, RG 12.345.678-X, telefone +55 (11) 98421-3309, pretensão R$ 18.000/mês.';
  const result = sanitizeBrazilianPiiText(input);

  assert.equal(result.redactedCount, 2);
  assert.ok(result.sanitized.includes('[REDACTED_CPF]'));
  assert.ok(result.sanitized.includes('[REDACTED_RG]'));
  assert.ok(!result.sanitized.includes('123.456.789-00'));
  assert.ok(!result.sanitized.includes('12.345.678-X'));
  // Non-PII numbers stay intact
  assert.ok(result.sanitized.includes('+55 (11) 98421-3309'));
  assert.ok(result.sanitized.includes('R$ 18.000/mês'));
});

test('recursively sanitizes nested payload objects and tallies total redactions', () => {
  const payload = {
    resume: {
      summary: 'CPF 98765432100 e RG: 44.333.222-1',
      bullets: ['Scaled API to 1.8M tx/month with 99.97% uptime', 'Backup doc 111.222.333-44'],
    },
  };
  const { sanitized, redactedCount } = sanitizePiiPayload(payload);

  assert.equal(redactedCount, 3);
  assert.ok(sanitized.resume.summary.includes('[REDACTED_CPF]'));
  assert.ok(sanitized.resume.summary.includes('[REDACTED_RG]'));
  assert.equal(sanitized.resume.bullets[0], 'Scaled API to 1.8M tx/month with 99.97% uptime');
  assert.equal(sanitized.resume.bullets[1], 'Backup doc [REDACTED_CPF]');
});
