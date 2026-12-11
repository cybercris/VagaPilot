/**
 * Browser-safe fetch wrapper that attaches the signed-in user's Firebase ID token
 * (`Authorization: Bearer <idToken>`) to same-origin `/api/*` requests, so the production BFF
 * can verify who is calling. No static secret is ever embedded in the bundle.
 */
export type IdTokenGetter = () => Promise<string | null>;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function isSameOriginApiRequest(input: RequestInfo | URL, origin: string): boolean {
  try {
    const url = new URL(requestUrl(input), origin);
    return url.origin === origin && url.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

export function createAuthorizedFetch(baseFetch: typeof fetch, getIdToken: IdTokenGetter, origin: string): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isSameOriginApiRequest(input, origin)) return baseFetch(input, init);
    let token: string | null = null;
    try {
      token = await getIdToken();
    } catch {
      token = null;
    }
    if (!token) return baseFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('authorization')) headers.set('Authorization', `Bearer ${token}`);
    return baseFetch(input, { ...init, headers });
  };
}
