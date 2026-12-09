import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeComments,
  analyzePostSignals,
  assessSalary,
  describePostSignals,
  detectContract,
  parseDeclaredSalary,
  splitPostAndComments,
} from './postSignals.ts';
import { extractFormUrls, triagePost } from './linkedinPostTriage.ts';

const POST = [
  'Recruiter Name',
  'Talent Acquisition',
  '3w •',
  'Desenvolvedor(a) Backend SÊNIOR | Acme | 100% Remoto | PJ',
  '➡️ Contratação: PJ',
  '💲 Remuneração: R$ 8.972/mês (valor declarado no anúncio)',
  '✅ Vale-alimentação: R$ 2.040/mês',
  '✅ Plano de saúde: reembolso de até R$ 850/mês',
  'Estamos contratando! Link da vaga: https://lnkd.in/abc123',
  'Desenvolvedor Backend Sênior',
  'acme.gupy.io',
  '82',
  '12',
  '',
  'Most relevant',
  'Person A Verified Profile 2ndPerson A  • 2nd',
  'Backend Engineer | Java',
  '3w',
  'Follow',
  'Salário baixo para sênior, PJ com horário semi-flexível já é sinal de alerta.',
  'Fujam disso. Seu burnout aparecerá em pouco tempo.… more',
  'Show translation',
  '24 reactions24',
  'Person B  • 1st',
  'Full Stack Developer',
  '3w',
  'Mandei',
  'Person C  • 1st',
  'Senior Engineer',
  '3w',
  'up',
  '1 reaction1',
  'Person D Premium Profile 2ndPerson D  • 2nd',
  'Senior Software Engineer',
  '3w',
  'Follow',
  'R$8.972 (PJ) para um Senior? Que loucura',
  'Person E  • 2nd',
  'PHP Developer',
  '2w',
  'Será que precisa levar o chicote?',
  'Person F  • 2nd',
  'Java Engineer',
  '3w',
  'Interessado',
].join('\n');

test('splits pasted post body from comments by author header lines', () => {
  const { body, comments } = splitPostAndComments(POST);
  assert.ok(body.includes('Remuneração'));
  assert.ok(!body.includes('Fujam'));
  assert.equal(comments.length, 6);
  assert.ok(comments[0].startsWith('Salário baixo'));
  assert.ok(!comments[0].includes('Backend Engineer | Java'), 'headline is not part of the comment');
  assert.equal(comments[1], 'Mandei');
});

test('parses the declared salary and skips benefit lines', () => {
  const s = parseDeclaredSalary(POST);
  assert.ok(s);
  assert.equal(s!.currency, 'BRL');
  assert.equal(s!.monthlyMax, 8972);
  assert.equal(parseDeclaredSalary('Vale-refeição: R$ 1.200/mês'), undefined);
  const range = parseDeclaredSalary('Faixa salarial: R$ 12k a R$ 15k CLT');
  assert.deepEqual([range!.min, range!.max, range!.cadence], [12000, 15000, 'monthly']);
  const usd = parseDeclaredSalary('Salary: $60,000 - $80,000 per year');
  assert.deepEqual([usd!.currency, usd!.monthlyMin, usd!.monthlyMax], ['USD', 5000, 6667]);
});

test('flags below-market PJ senior pay; PJ band is higher than CLT', () => {
  const a = assessSalary(POST);
  assert.equal(a!.contract, 'PJ');
  assert.equal(a!.seniority, 'senior');
  assert.equal(a!.verdict, 'below');
  assert.ok(a!.bandMin! > 8972);
  const clt = assessSalary('Vaga Sênior CLT\nSalário: R$ 16.000/mês');
  const pj = assessSalary('Vaga Sênior PJ\nSalário: R$ 16.000/mês');
  assert.equal(clt!.verdict, 'within');
  assert.equal(pj!.verdict, 'below');
  assert.equal(assessSalary('Vaga backend\nSalário: R$ 9.000')!.verdict, 'unknown');
  assert.equal(assessSalary('Sem salário informado'), undefined);
  assert.equal(detectContract('Contratação CLT ou PJ'), 'CLT');
});

test('classifies comments into salary critique, red flags and noise', () => {
  const { comments } = splitPostAndComments(POST);
  const c = analyzeComments(comments);
  assert.equal(c.total, 6);
  assert.equal(c.salaryCritiques, 2);
  assert.ok(c.redFlags >= 2);
  assert.equal(c.noise, 3);
  assert.ok(c.quotes.length >= 2 && c.quotes.length <= 5);
  assert.ok(c.quotes.every((q) => q.text.length <= 140));
  const positive = analyzeComments(['Trabalhei lá, ótima empresa, recomendo!']);
  assert.equal(positive.positive, 1);
});

test('describes signals in PT-BR with a warning tone', () => {
  const lines = describePostSignals(analyzePostSignals(POST), true);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].tone, 'warn');
  assert.match(lines[0].text, /abaixo do mercado/);
  assert.match(lines[1].text, /criticam o salário/);
  assert.deepEqual(describePostSignals({}, true), []);
});

test('triage keeps comments out of the bucket and routes bare ATS preview hosts to form', () => {
  assert.deepEqual(extractFormUrls('Vaga\nacme.gupy.io\n'), ['https://acme.gupy.io/']);
  assert.deepEqual(extractFormUrls('contato: rh@acme.gupy.io'), []);
  const item = triagePost({ text: POST }, { source: 'paste', nowIso: '2026-12-08T12:00:00.000Z' });
  assert.equal(item.bucket, 'form');
  assert.equal(item.formUrls[0], 'https://acme.gupy.io/');
  assert.ok(!item.text.includes('Fujam'));
  assert.equal(item.signals?.salary?.verdict, 'below');
  assert.equal(item.signals?.community?.salaryCritiques, 2);
});
