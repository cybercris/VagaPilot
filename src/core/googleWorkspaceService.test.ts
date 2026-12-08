import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGoogleCalendarTemplateUrl,
  createGoogleCalendarEvent,
  fetchRecentInterviewEmails,
} from './googleWorkspaceService';

type FetchCall = { url: string; init?: RequestInit };

function mockFetch(handler: (url: string, init?: RequestInit) => Response): { calls: FetchCall[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('fetchRecentInterviewEmails requires a token', async () => {
  await assert.rejects(() => fetchRecentInterviewEmails(''), /Conecte sua conta Google/);
});

test('fetchRecentInterviewEmails lists, fetches and decodes messages; skips failed ones', async () => {
  const { calls, restore } = mockFetch((url) => {
    if (url.includes('/messages?q=')) return json({ messages: [{ id: 'm1' }, { id: 'm2' }] });
    if (url.includes('/messages/m1')) {
      return json({
        id: 'm1',
        threadId: 't1',
        snippet: 'Convite para entrevista',
        internalDate: String(Date.UTC(2026, 11, 8, 12, 0, 0)),
        payload: {
          mimeType: 'multipart/alternative',
          headers: [
            { name: 'From', value: 'Recruiter <recruiter@example.test>' },
            { name: 'Subject', value: 'Entrevista técnica' },
          ],
          parts: [
            { mimeType: 'text/html', body: { data: b64url('<p>Olá</p><a href="https://meet.google.com/abc-defg-hij">Meet</a>') } },
          ],
        },
      });
    }
    return json({}, 500);
  });
  try {
    const out = await fetchRecentInterviewEmails('tok', undefined, 99);
    assert.equal(out.length, 1);
    assert.equal(out[0].gmailMessageId, 'm1');
    assert.equal(out[0].subject, 'Entrevista técnica');
    assert.match(out[0].fromEmail ?? '', /recruiter@example\.test/);
    assert.match(out[0].bodyText ?? '', /meet\.google\.com\/abc-defg-hij/);
    assert.equal(out[0].receivedAt, '2026-12-08T12:00:00.000Z');
    // maxResults is clamped to 25 and the bearer token is sent.
    assert.match(calls[0].url, /maxResults=25/);
    assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, 'Bearer tok');
    assert.ok(calls[0].init?.signal, 'list call must carry an AbortSignal timeout');
  } finally {
    restore();
  }
});

test('fetchRecentInterviewEmails maps 401 to a localized reconnect error', async () => {
  const { restore } = mockFetch(() => json({}, 401));
  try {
    await assert.rejects(() => fetchRecentInterviewEmails('tok'), /Conectar Google/);
  } finally {
    restore();
  }
});

test('createGoogleCalendarEvent posts without attendees and returns the link', async () => {
  const { calls, restore } = mockFetch(() => json({ id: 'evt1', htmlLink: 'https://calendar.google.com/event?eid=1' }));
  try {
    const res = await createGoogleCalendarEvent('tok', {
      title: 'Entrevista — Acme',
      startIso: '2026-12-10T14:00:00-03:00',
      endIso: '2026-12-10T14:45:00-03:00',
      description: 'Detalhes',
      location: 'https://meet.google.com/abc-defg-hij',
    });
    assert.deepEqual(res, { id: 'evt1', htmlLink: 'https://calendar.google.com/event?eid=1' });
    assert.match(calls[0].url, /sendUpdates=none/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.attendees, undefined);
    assert.equal(body.start.timeZone, 'America/Fortaleza');
  } finally {
    restore();
  }
});

test('createGoogleCalendarEvent surfaces HTTP failures and requires a token', async () => {
  await assert.rejects(
    () => createGoogleCalendarEvent('', { title: 't', startIso: '', endIso: '', description: '' }),
    /Conecte sua conta Google/
  );
  const { restore } = mockFetch(() => json({}, 500));
  try {
    await assert.rejects(
      () => createGoogleCalendarEvent('tok', { title: 't', startIso: 'x', endIso: 'y', description: '' }),
      /HTTP 500/
    );
  } finally {
    restore();
  }
});

test('buildGoogleCalendarTemplateUrl encodes dates and optional fields', () => {
  const url = new URL(
    buildGoogleCalendarTemplateUrl({
      title: 'Entrevista',
      startIso: '2026-12-10T14:00:00-03:00',
      endIso: '2026-12-10T14:45:00-03:00',
      description: 'Detalhes',
      location: 'Online',
      timezone: 'America/Recife',
    })
  );
  assert.equal(url.searchParams.get('dates'), '20261210T170000Z/20261210T174500Z');
  assert.equal(url.searchParams.get('location'), 'Online');
  assert.equal(url.searchParams.get('ctz'), 'America/Recife');
  const noDates = new URL(
    buildGoogleCalendarTemplateUrl({ title: 'x', startIso: 'bad', endIso: 'bad', description: '' })
  );
  assert.equal(noDates.searchParams.get('dates'), null);
});
