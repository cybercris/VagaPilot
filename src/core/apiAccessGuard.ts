/**
 * Server-side API access guard (CWE-306 / CWE-345 / CWE-348).
 *
 * - Verifies Firebase Auth ID tokens (RS256 JWTs) against Google's published JWKS using only
 *   `node:crypto` (no static secret ever shipped in the SPA bundle).
 * - Keeps an optional machine-client token (APP_ACCESS_TOKEN) for CLI/extension use.
 * - Host/Origin allowlist (DNS-rebinding/CSRF) limited to loopback + explicit ALLOWED_HOSTS.
 * - `trust proxy` only when TRUST_PROXY is set explicitly, so X-Forwarded-For cannot be forged
 *   to dodge the per-IP rate limiter when the app is not behind a known proxy.
 *
 * Server/CLI only: imports node:crypto.
 */
import { createPublicKey, timingSafeEqual, verify as cryptoVerify, type JsonWebKey, type KeyObject } from 'node:crypto';

export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const CLOCK_SKEW_SEC = 30;

export function parseCsvList(raw: string | undefined, lowercase = true): string[] {
  return (raw || '')
    .split(',')
    .map((v) => (lowercase ? v.trim().toLowerCase() : v.trim()))
    .filter(Boolean);
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Exact-match host allowlist: loopback plus explicitly configured ALLOWED_HOSTS. No wildcard suffixes. */
export function isAllowedHostname(hostname: string, allowedHosts: string[]): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  return LOOPBACK_HOSTNAMES.has(h) || allowedHosts.includes(h);
}

/** Extracts the hostname from a Host header value (handles `[::1]:3000` and `example.com:443`). */
export function hostnameFromHostHeader(rawHost: string): string {
  const host = rawHost.trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.split(':')[0];
}

/**
 * Value for Express `trust proxy`. Off unless TRUST_PROXY is set explicitly:
 * `1`/`true` trusts one hop (e.g. Cloud Run's front end), a positive integer trusts N hops.
 */
export function resolveTrustProxy(env: Record<string, string | undefined>): number | false {
  const raw = (env.TRUST_PROXY || '').trim().toLowerCase();
  if (raw === 'true') return 1;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0 && n <= 10) return n;
  return false;
}

export function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Firebase ID token verification
// ---------------------------------------------------------------------------

export interface FirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export type JwksProvider = (kid: string) => Promise<KeyObject | null>;

export class TokenVerificationError extends Error {}

function decodeSegment(segment: string): Record<string, unknown> {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object') throw new TokenVerificationError('Malformed token segment.');
  return parsed as Record<string, unknown>;
}

export async function verifyFirebaseIdToken(
  token: string,
  opts: { projectId: string; getKey: JwksProvider; nowSec?: number }
): Promise<FirebaseIdentity> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) throw new TokenVerificationError('Malformed token.');
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = decodeSegment(parts[0]);
    claims = decodeSegment(parts[1]);
  } catch {
    throw new TokenVerificationError('Malformed token.');
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new TokenVerificationError('Unsupported token algorithm.');
  }
  const key = await opts.getKey(header.kid);
  if (!key) throw new TokenVerificationError('Unknown signing key.');
  const signatureOk = cryptoVerify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    key,
    Buffer.from(parts[2], 'base64url')
  );
  if (!signatureOk) throw new TokenVerificationError('Invalid token signature.');

  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const { aud, iss, sub, exp, iat, auth_time: authTime, email, email_verified: emailVerified } = claims;
  if (aud !== opts.projectId) throw new TokenVerificationError('Token audience mismatch.');
  if (iss !== `https://securetoken.google.com/${opts.projectId}`) throw new TokenVerificationError('Token issuer mismatch.');
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) throw new TokenVerificationError('Invalid subject.');
  if (typeof exp !== 'number' || exp <= now - CLOCK_SKEW_SEC) throw new TokenVerificationError('Token expired.');
  if (typeof iat !== 'number' || iat > now + CLOCK_SKEW_SEC) throw new TokenVerificationError('Token issued in the future.');
  if (authTime !== undefined && (typeof authTime !== 'number' || authTime > now + CLOCK_SKEW_SEC)) {
    throw new TokenVerificationError('Invalid auth_time.');
  }
  return {
    uid: sub,
    email: typeof email === 'string' ? email.toLowerCase() : '',
    emailVerified: emailVerified === true,
  };
}

/**
 * Fetches Google's securetoken JWKS, honours Cache-Control max-age, and refetches at most once a
 * minute when an unknown `kid` shows up (key rotation).
 */
export function createFirebaseJwksProvider(
  fetchImpl: typeof fetch = fetch,
  nowMs: () => number = Date.now
): JwksProvider {
  let keys = new Map<string, KeyObject>();
  let expiresAt = 0;
  let lastFetch = 0;
  let inflight: Promise<void> | null = null;

  const refresh = async () => {
    lastFetch = nowMs();
    const res = await fetchImpl(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new TokenVerificationError(`JWKS fetch failed (${res.status}).`);
    const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    const next = new Map<string, KeyObject>();
    for (const jwk of body.keys || []) {
      if (typeof jwk.kid === 'string' && jwk.kty === 'RSA') {
        next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
      }
    }
    keys = next;
    const maxAge = Number(/max-age=(\d+)/i.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
    expiresAt = nowMs() + Math.min(maxAge, 6 * 3600) * 1000;
  };

  const ensure = async (force: boolean) => {
    if (!force && nowMs() < expiresAt) return;
    if (force && nowMs() - lastFetch < 60_000) return;
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    await inflight;
  };

  return async (kid: string) => {
    await ensure(false);
    if (!keys.has(kid)) await ensure(true);
    return keys.get(kid) ?? null;
  };
}

// ---------------------------------------------------------------------------
// Request authorization decision
// ---------------------------------------------------------------------------

export interface ApiAccessConfig {
  /** Auth is mandatory in production and on non-loopback binds, or whenever a credential is configured. */
  requireAuth: boolean;
  firebaseProjectId: string;
  /** Lowercased e-mails allowed to call the API with a Firebase ID token; `*` = any verified account. */
  allowedUserEmails: string[];
  /** Optional machine-client token (CLI, MCP, unpacked extension). Never embedded in the SPA. */
  appAccessToken: string;
  getKey: JwksProvider;
}

export type ApiAccessDecision =
  | { ok: true; principal: { kind: 'anonymous-local' } | { kind: 'firebase'; uid: string; email: string } | { kind: 'app-token' } }
  | { ok: false; status: 401 | 403 | 503; error: string };

export function buildApiAccessConfig(
  env: Record<string, string | undefined>,
  opts: { isProd: boolean; isLoopbackHost: boolean; defaultProjectId: string; getKey: JwksProvider }
): ApiAccessConfig {
  const allowedUserEmails = parseCsvList(env.ALLOWED_USER_EMAILS);
  const appAccessToken = (env.APP_ACCESS_TOKEN || '').trim();
  return {
    requireAuth: opts.isProd || !opts.isLoopbackHost || Boolean(appAccessToken) || allowedUserEmails.length > 0,
    firebaseProjectId: (env.FIREBASE_PROJECT_ID || '').trim() || opts.defaultProjectId,
    allowedUserEmails,
    appAccessToken,
    getKey: opts.getKey,
  };
}

export async function authorizeApiRequest(
  headers: { authorization?: string | string[]; 'x-app-access-token'?: string | string[] },
  config: ApiAccessConfig,
  nowSec?: number
): Promise<ApiAccessDecision> {
  if (!config.requireAuth) return { ok: true, principal: { kind: 'anonymous-local' } };

  if (!config.appAccessToken && config.allowedUserEmails.length === 0) {
    return {
      ok: false,
      status: 503,
      error:
        'API desativada: configure ALLOWED_USER_EMAILS (login Google/Firebase) ou APP_ACCESS_TOKEN antes de expor o VagaPilot fora do localhost.',
    };
  }

  const authHeader = String(headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerToken = String(headers['x-app-access-token'] || '').trim();
  const supplied = bearer || headerToken;
  if (!supplied) {
    return { ok: false, status: 401, error: 'Faça login com sua conta Google para usar o VagaPilot.' };
  }

  if (config.appAccessToken && constantTimeTokenMatch(supplied, config.appAccessToken)) {
    return { ok: true, principal: { kind: 'app-token' } };
  }

  if (config.allowedUserEmails.length === 0) {
    return { ok: false, status: 401, error: 'Credencial inválida. Entre novamente com sua conta Google.' };
  }

  // No user-controlled pre-check decides whether verification runs: every remaining credential
  // goes through full signature + claims verification (malformed input simply fails it).
  let identity: FirebaseIdentity;
  try {
    identity = await verifyFirebaseIdToken(bearer, {
      projectId: config.firebaseProjectId,
      getKey: config.getKey,
      nowSec,
    });
  } catch {
    return { ok: false, status: 401, error: 'Sessão expirada ou inválida. Entre novamente com sua conta Google.' };
  }
  const allowAny = config.allowedUserEmails.includes('*');
  if (!identity.emailVerified || (!allowAny && !config.allowedUserEmails.includes(identity.email))) {
    return { ok: false, status: 403, error: 'Esta conta Google não tem acesso a esta instalação do VagaPilot.' };
  }
  return { ok: true, principal: { kind: 'firebase', uid: identity.uid, email: identity.email } };
}
