import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConversationInterviewDraft,
  detectCompanyInText,
  detectRoleInText,
  parseLinkedInConversation,
  resolveDayLabel,
  stableHash,
} from './linkedinConversation';
import { classifyInterviewEmail, extractProposedDateTime } from './interviewSyncEngine';

// Synthetic thread in the exact shape LinkedIn produces when a conversation is copied.
// Names and company are fictional; no phone numbers or e-mail addresses.
const THREAD = `Ana Ribeiro
1st degree connection
· 1st
Fundadora da Ponte Talentos | Consultoria de RH | Recrutamento & Seleção
Monday
Ana Ribeiro sent the following message at 7:13 PM
View Ana’s profileAna Ribeiro
Ana Ribeiro   7:13 PM
Olá, João! Atuo como hunter para a Nimbus AI, empresa de São Paulo focada em IA. Temos uma oportunidade para Staff Full-stack Engineer e acredito que seu perfil possa ser aderente. Tem interesse em conversar?

João Lima sent the following message at 7:14 PM
View João’s profileJoão Lima
João Lima (He/Him)  7:14 PM
Olá Ana, tenho interesse sim!(Edited)

Today
Ana Ribeiro sent the following message at 4:18 PM
View Ana’s profileAna Ribeiro
Ana Ribeiro   4:18 PM
Bacana João. Vc tem disponibilidade para conversarmos amanha as 15:30h?

João Lima sent the following messages at 4:59 PM
View João’s profileJoão Lima
João Lima (He/Him)  4:59 PM
Sim, pode me encaminhar o invite pf?


Joao_Lima_PTBR.pdf

146 KB

Download

Ana Ribeiro sent the following messages at 5:02 PM
View Ana’s profileAna Ribeiro
Ana Ribeiro   5:02 PM
Link enviado, ate amanha 😊


Remove reaction
🙂
1
`;

// Tuesday 2026-12-08, 18:00 in Recife (-03:00)
const NOW = '2026-12-08T21:00:00.000Z';

test('parses LinkedIn thread into authored, dated messages without UI noise', () => {
  const parsed = parseLinkedInConversation(THREAD, NOW);
  assert.equal(parsed.counterpartName, 'Ana Ribeiro');
  assert.equal(parsed.selfName, 'João Lima');
  assert.match(parsed.counterpartHeadline || '', /Ponte Talentos/);
  assert.equal(parsed.messages.length, 5);
  assert.equal(parsed.messages[0].sentAtIso, '2026-12-07T19:13:00-03:00');
  assert.equal(parsed.messages[2].sentAtIso, '2026-12-08T16:18:00-03:00');
  assert.equal(parsed.messages[1].text, 'Olá Ana, tenho interesse sim!');
  assert.equal(parsed.messages[3].text, 'Sim, pode me encaminhar o invite pf?');
  assert.equal(parsed.messages[4].text, 'Link enviado, ate amanha 😊');
  for (const m of parsed.messages) {
    assert.doesNotMatch(m.text, /View .*profile|KB$|Download|Remove reaction|\.pdf/);
  }
});

test('resolves LinkedIn day labels relative to now in -03:00', () => {
  assert.equal(resolveDayLabel('Today', '9:05 AM', NOW), '2026-12-08T09:05:00-03:00');
  assert.equal(resolveDayLabel('Ontem', '23:40', NOW), '2026-12-07T23:40:00-03:00');
  assert.equal(resolveDayLabel('Tuesday', '10:00 AM', NOW), '2026-12-01T10:00:00-03:00');
  assert.equal(resolveDayLabel('Dec 20', '1:00 PM', NOW), '2025-12-20T13:00:00-03:00');
  assert.equal(resolveDayLabel('5 de dez.', '14:00', NOW), '2026-12-05T14:00:00-03:00');
  assert.equal(resolveDayLabel('Today', 'later', NOW), undefined);
});

test('detects hunter company, role and agency from the conversation', () => {
  assert.equal(detectCompanyInText('Atuo como hunter para a Nimbus AI, empresa de SP'), 'Nimbus AI');
  assert.equal(detectCompanyInText('Atuo como hunter para a Nimbus AI. Vc tem disponibilidade?'), 'Nimbus AI');
  assert.equal(detectCompanyInText('Sou recruiter at Acme Corp. Let us talk'), 'Acme Corp');
  assert.equal(detectRoleInText('Temos uma oportunidade para Staff Full-stack Engineer e acredito'), 'Staff Full-stack Engineer');
  const draft = buildConversationInterviewDraft(THREAD, { nowIso: NOW, sourceUrl: 'https://www.linkedin.com/messaging/thread/abc/' });
  assert.ok(draft);
  assert.equal(draft.company, 'Nimbus AI');
  assert.equal(draft.roleTitle, 'Staff Full-stack Engineer');
  assert.equal(draft.viaHunter, true);
  assert.equal(draft.recruiterName, 'Ana Ribeiro');
  assert.equal(draft.recruiterAgency, 'Ponte Talentos');
  assert.match(draft.proposalMessage?.text || '', /amanha as 15:30h/);
  assert.equal(draft.input.receivedAt, '2026-12-08T16:18:00-03:00');
  assert.match(draft.input.gmailMessageId, /^li-[0-9a-f]{8}$/);
});

test('classifier turns the DM proposal into a high-confidence slot for the next day', () => {
  const draft = buildConversationInterviewDraft(THREAD, { nowIso: NOW });
  assert.ok(draft);
  const s = classifyInterviewEmail(draft.input, []);
  assert.ok(s, 'expected a suggestion');
  assert.equal(s.proposedStartIso, '2026-12-09T15:30:00-03:00');
  assert.equal(s.proposedEndIso, '2026-12-09T16:15:00-03:00');
  assert.equal(s.company, 'Nimbus AI');
  assert.equal(s.roleTitle, 'Staff Full-stack Engineer');
  assert.equal(s.channel, 'linkedin_dm');
  assert.equal(s.viaHunter, true);
  assert.equal(s.confidence, 'high');
});

test('same thread yields the same id; a DM without a slot or link is not an interview', () => {
  const a = buildConversationInterviewDraft(THREAD, { nowIso: NOW });
  const b = buildConversationInterviewDraft(THREAD, { nowIso: NOW });
  assert.equal(a?.input.gmailMessageId, b?.input.gmailMessageId);
  assert.notEqual(stableHash('x'), stableHash('y'));

  const noSlot = buildConversationInterviewDraft('Oi! Tenho uma vaga de Desenvolvedor React Sênior, tem interesse em conversar?', { nowIso: NOW });
  assert.ok(noSlot);
  assert.equal(classifyInterviewEmail(noSlot.input, []), null);

  const rejection = buildConversationInterviewDraft('Infelizmente seguimos com outro perfil, mas podemos conversar amanhã às 10h sobre outras vagas.', { nowIso: NOW });
  assert.equal(classifyInterviewEmail(rejection!.input, []), null);
  assert.equal(buildConversationInterviewDraft('   ', { nowIso: NOW }), null);
});

test('relative dates: today, tomorrow late at night, weekdays and trailing h', () => {
  // Message sent 22:30 -03:00 on Dec 8 (= 01:30Z Dec 9): "amanhã" is Dec 9, not Dec 10.
  assert.equal(
    extractProposedDateTime('Podemos conversar amanhã às 10h?', '2026-12-09T01:30:00.000Z').proposedStartIso,
    '2026-12-09T10:00:00-03:00'
  );
  assert.equal(extractProposedDateTime('hoje às 16h30 fica bom?', NOW).proposedStartIso, '2026-12-08T16:30:00-03:00');
  assert.equal(extractProposedDateTime('quinta às 14h', NOW).proposedStartIso, '2026-12-10T14:00:00-03:00');
  assert.equal(extractProposedDateTime('na terça-feira, 9h30', NOW).proposedStartIso, '2026-12-15T09:30:00-03:00');
  assert.equal(extractProposedDateTime('on Friday at 3pm', NOW).proposedStartIso, '2026-12-11T15:00:00-03:00');
  assert.equal(extractProposedDateTime('hoje tenho 3 vagas', NOW).proposedStartIso, undefined);
});

test('plain pasted text without LinkedIn headers becomes one message sent now', () => {
  const parsed = parseLinkedInConversation('Oi, podemos conversar quinta às 14h?', NOW);
  assert.equal(parsed.messages.length, 1);
  assert.equal(parsed.messages[0].sentAtIso, NOW);
});

test('L1: LinkedIn message-notification e-mails are DMs, not digests', () => {
  const s = classifyInterviewEmail(
    {
      gmailMessageId: 'gm-li-notice-1',
      receivedAt: '2026-12-08T16:20:00-03:00',
      fromEmail: 'Ana Ribeiro via LinkedIn <messages-noreply@linkedin.com>',
      subject: 'Ana Ribeiro enviou uma mensagem',
      bodyText:
        'Ana Ribeiro\nAtuo como hunter para a Nimbus AI. Vc tem disponibilidade para conversarmos amanha as 15:30h?\nResponder\nVer conversa',
    },
    []
  );
  assert.ok(s, 'notification with a slot must become a suggestion');
  assert.equal(s.channel, 'linkedin_dm');
  assert.equal(s.recruiterName, 'Ana Ribeiro');
  assert.equal(s.company, 'Nimbus AI');
  assert.equal(s.viaHunter, true);
  assert.equal(s.proposedStartIso, '2026-12-09T15:30:00-03:00');

  // Plain notification without a slot or link stays out; job-alert digests stay rejected.
  assert.equal(
    classifyInterviewEmail(
      { gmailMessageId: 'gm-li-notice-2', receivedAt: NOW, fromEmail: 'messages-noreply@linkedin.com', subject: 'Bia Souza sent you a message', bodyText: 'Hi! Thanks for connecting.' },
      []
    ),
    null
  );
  assert.equal(
    classifyInterviewEmail(
      { gmailMessageId: 'gm-li-alert', receivedAt: NOW, fromEmail: 'jobalerts-noreply@linkedin.com', subject: 'Job alert: 30 new React jobs', bodyText: 'Entrevista amanhã às 10h? Not really, this is a digest.' },
      []
    ),
    null
  );
});
