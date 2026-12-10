import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import test from 'node:test';
import {
  authorizeApiRequest,
  buildApiAccessConfig,
  createFirebaseJwksProvider,
  hostnameFromHostHeader,
  isAllowedHostname,
  resolveTrustProxy,
  verifyFirebaseIdToken,
  type JwksProvider,
} from './apiAccessGuard';
import { createAuthorizedFetch } from './apiAuthFetch';

const PROJECT = 'demo-project';
const NOW = 1_800_000_000;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const getKey: JwksProvider = async (kid) => (kid === 'k1' ? publicKey : null);

function b64(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function makeToken(
  claims: Record<string, unknown> = {},
  opts: { kid?: string; alg?: string; key?: KeyObject } = {}
): string {
  const header = b64({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1', typ: 'JWT' });
  const payload = b64({
    aud: PROJECT,
    iss: `https://securetoken.google.com/${PROJECT}`,
    sub: 'uid-123',
    iat: NOW - 60,
    exp: NOW + 3000,
    auth_time: NOW - 60,
    email: 'Owner@Example.com',
    email_verified: true,
    ...claims,
  });
  const sig = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), opts.key ?? privateKey).toString('base64url');
  return `${header}.${payload}.${sig}`;
}

function prodConfig(env: Record<string, string> = { ALLOWED_USER_EMAILS: 'owner@example.com' }) {
  return buildApiAccessConfig(env, { isProd: true, isLoopbackHost: false, defaultProjectId: PROJECT, getKey });
}

test('valid Firebase ID token of an allowlisted, verified account is accepted in production', async () => {
  const decision = await authorizeApiRequest({ authorization: `Bearer ${makeToken()}` }, prodConfig(), NOW);
  assert.deepEqual(decision, { ok: true, principal: { kind: 'firebase', uid: 'uid-123', email: 'owner@example.com' } });
});

test('forged, expired or foreign tokens are rejected with 401', async () => {
  const cases: [string, string][] = [
    ['wrong signer', makeToken({}, { key: other.privateKey })],
    ['wrong audience', makeToken({ aud: 'someone-else' })],
    ['wrong issuer', makeToken({ iss: 'https://securetoken.google.com/someone-else' })],
    ['expired', makeToken({ exp: NOW - 120 })],
    ['issued in the future', makeToken({ iat: NOW + 600 })],
    ['empty subject', makeToken({ sub: '' })],
    ['unknown kid', makeToken({}, { kid: 'rotated' })],
    ['alg none', `${b64({ alg: 'none', kid: 'k1' })}.${b64({ aud: PROJECT })}.x`],
    ['garbage', 'a.b.c'],
  ];
  for (const [label, token] of cases) {
    const decision = await authorizeApiRequest({ authorization: `Bearer ${token}` }, prodConfig(), NOW);
    assert.equal(decision.ok, false, label);
    assert.equal(!decision.ok && decision.status, 401, label);
  }
});

test('valid token of a non-allowlisted or unverified account gets 403; "*" opens to any verified account', async () => {
  const stranger = await authorizeApiRequest(
    { authorization: `Bearer ${makeToken({ email: 'stranger@example.com' })}` },
    prodConfig(),
    NOW
  );
  assert.equal(!stranger.ok && stranger.status, 403);

  const unverified = await authorizeApiRequest(
    { authorization: `Bearer ${makeToken({ email_verified: false })}` },
    prodConfig(),
    NOW
  );
  assert.equal(!unverified.ok && unverified.status, 403);

  const open = await authorizeApiRequest(
    { authorization: `Bearer ${makeToken({ email: 'stranger@example.com' })}` },
    prodConfig({ ALLOWED_USER_EMAILS: '*' }),
    NOW
  );
  assert.equal(open.ok, true);
});

test('production without any credential configured fails closed (503); missing token is 401', async () => {
  const none = await authorizeApiRequest({ authorization: `Bearer ${makeToken()}` }, prodConfig({}), NOW);
  assert.equal(!none.ok && none.status, 503);
  const missing = await authorizeApiRequest({}, prodConfig(), NOW);
  assert.equal(!missing.ok && missing.status, 401);
});

test('APP_ACCESS_TOKEN keeps working for machine clients; loopback dev needs no auth', async () => {
  const cfg = prodConfig({ APP_ACCESS_TOKEN: 'machine-secret-123' });
  assert.equal((await authorizeApiRequest({ 'x-app-access-token': 'machine-secret-123' }, cfg, NOW)).ok, true);
  assert.equal((await authorizeApiRequest({ authorization: 'Bearer machine-secret-123' }, cfg, NOW)).ok, true);
  assert.equal((await authorizeApiRequest({ authorization: 'Bearer wrong' }, cfg, NOW)).ok, false);

  const dev = buildApiAccessConfig({}, { isProd: false, isLoopbackHost: true, defaultProjectId: PROJECT, getKey });
  assert.equal((await authorizeApiRequest({}, dev, NOW)).ok, true);
});

test('verifyFirebaseIdToken returns the identity claims', async () => {
  const id = await verifyFirebaseIdToken(makeToken(), { projectId: PROJECT, getKey, nowSec: NOW });
  assert.deepEqual(id, { uid: 'uid-123', email: 'owner@example.com', emailVerified: true });
});

test('JWKS provider caches keys and refetches on an unknown kid (rate-limited)', async () => {
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  let calls = 0;
  let clock = 0;
  const fakeFetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ keys: [jwk] }), {
      headers: { 'cache-control': 'public, max-age=100' },
    });
  }) as typeof fetch;
  const provider = createFirebaseJwksProvider(fakeFetch, () => clock);
  assert.ok(await provider('k1'));
  assert.ok(await provider('k1'));
  assert.equal(calls, 1);
  assert.equal(await provider('missing'), null);
  assert.equal(calls, 1, 'unknown kid right after a fetch must not hammer Google');
  clock = 120_000;
  assert.ok(await provider('k1'));
  assert.equal(calls, 2, 'expired cache refetches');
});

test('Host allowlist accepts loopback and explicit ALLOWED_HOSTS only (no *.run.app wildcard)', () => {
  assert.equal(isAllowedHostname('localhost', []), true);
  assert.equal(isAllowedHostname('127.0.0.1', []), true);
  assert.equal(isAllowedHostname('[::1]', []), true);
  assert.equal(isAllowedHostname('attacker-app.a.run.app', []), false);
  assert.equal(isAllowedHostname('vagapilot-xyz.a.run.app', ['vagapilot-xyz.a.run.app']), true);
  assert.equal(isAllowedHostname('evil.com', ['vagapilot-xyz.a.run.app']), false);
  assert.equal(isAllowedHostname('', []), false);
  assert.equal(hostnameFromHostHeader('Example.com:8080'), 'example.com');
  assert.equal(hostnameFromHostHeader('[::1]:3000'), '[::1]');
});

test('trust proxy is off unless TRUST_PROXY is set explicitly', () => {
  assert.equal(resolveTrustProxy({ NODE_ENV: 'production' }), false);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: '' }), false);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: 'false' }), false);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: '1' }), 1);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: 'true' }), 1);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: '2' }), 2);
  assert.equal(resolveTrustProxy({ TRUST_PROXY: '999' }), false);
});

test('SPA fetch wrapper attaches the Firebase ID token to same-origin /api calls only', async () => {
  const seen: { url: string; auth: string | null }[] = [];
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return new Response('{}');
  }) as typeof fetch;
  const origin = 'https://vagapilot.example';
  const wrapped = createAuthorizedFetch(base, async () => 'id-token-abc', origin);

  await wrapped('/api/tokens/usage');
  await wrapped(`${origin}/api/ai/match`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  await wrapped('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  await wrapped('/api/x', { headers: { Authorization: 'Bearer explicit' } });
  await wrapped('/index.html');

  assert.deepEqual(seen.map((s) => s.auth), ['Bearer id-token-abc', 'Bearer id-token-abc', null, 'Bearer explicit', null]);

  const signedOut = createAuthorizedFetch(base, async () => null, origin);
  seen.length = 0;
  await signedOut('/api/tokens/usage');
  assert.equal(seen[0].auth, null);
});
