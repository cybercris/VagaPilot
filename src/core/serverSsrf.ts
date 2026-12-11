import dns from 'node:dns';
import net from 'node:net';
import { validatePublicJobUrl } from './urlUtils.ts';

type UrlValidationResult = ReturnType<typeof validatePublicJobUrl>;

type LookupAddress = { address: string; family: number };
export type DnsLookupFn = (hostname: string) => Promise<LookupAddress[]>;

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, RFC1918 private,
 * link-local / cloud metadata (169.254.0.0/16), CGNAT (100.64.0.0/10),
 * IPv6 ULA/link-local, multicast, or reserved ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIp(ipv4);
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 0 && ip.startsWith('192.0.0.')) return true; // IETF protocol
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
    if (a >= 224) return true; // multicast & reserved (224.0.0.0/4+)
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
    return false;
  }

  return true;
}

async function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  return dns.promises.lookup(hostname, { all: true });
}

/**
 * Full server-side SSRF validator (CWE-918):
 * 1. Runs lexical/protocol/IP-literal checks via `validatePublicJobUrl`.
 * 2. Resolves DNS via `dns.lookup(..., { all: true })` and blocks any hostname
 *    resolving to loopback/private/link-local/metadata IPs (e.g. localtest.me -> 127.0.0.1).
 */
export async function validatePublicJobUrlWithDns(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultLookup
): Promise<UrlValidationResult> {
  const lexical = validatePublicJobUrl(rawUrl);
  if (!lexical.ok) return lexical;

  const parsed = new URL(lexical.url);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: 'Private, loopback, or metadata IP addresses are blocked.' };
    }
    return lexical;
  }

  let addresses: LookupAddress[];
  try {
    addresses = await Promise.race([
      lookupFn(host),
      new Promise<LookupAddress[]>((_resolve, reject) =>
        setTimeout(() => reject(new Error('DNS lookup timed out')), 3000)
      ),
    ]);
  } catch {
    return { ok: false, error: `Could not safely resolve hostname "${host}".` };
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: false, error: `Hostname "${host}" did not resolve to any public address.` };
  }

  for (const entry of addresses) {
    if (isPrivateOrReservedIp(entry.address)) {
      return {
        ok: false,
        error: `Blocked SSRF: hostname "${host}" resolves to a private or loopback IP address.`,
      };
    }
  }

  return lexical;
}

/** Minimal subset of a Playwright `Route`, so the guard is unit-testable without a browser. */
export interface SsrfGuardRoute {
  request(): { url(): string };
  continue(): Promise<void>;
  abort(errorCode?: string): Promise<void>;
}

const NON_NETWORK_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/**
 * Request-level SSRF guard for headless browsers (Playwright `context.route('**\/*', guard.handleRoute)`).
 * Every navigation, redirect hop, sub-resource, XHR and popup request is checked against
 * `validatePublicJobUrlWithDns`, so a public page cannot pivot the browser into loopback,
 * RFC1918 or cloud-metadata addresses. DNS verdicts are cached per origin for the run.
 */
export function createSsrfRequestGuard(lookupFn: DnsLookupFn = defaultLookup) {
  const verdicts = new Map<string, Promise<boolean>>();
  const blocked: string[] = [];

  const isAllowed = async (rawUrl: string): Promise<boolean> => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return false;
    }
    if (NON_NETWORK_SCHEMES.has(parsed.protocol)) return true;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const key = `${parsed.protocol}//${parsed.host}`;
    let verdict = verdicts.get(key);
    if (!verdict) {
      verdict = validatePublicJobUrlWithDns(`${key}/`, lookupFn).then((r) => r.ok);
      verdicts.set(key, verdict);
    }
    if (!(await verdict)) return false;
    // Credentials in the URL are rejected even when the host itself is public.
    return !(parsed.username || parsed.password);
  };

  const handleRoute = async (route: SsrfGuardRoute): Promise<void> => {
    const url = route.request().url();
    if (await isAllowed(url)) {
      await route.continue();
      return;
    }
    if (blocked.length < 50) blocked.push(url.slice(0, 300));
    await route.abort('blockedbyclient');
  };

  return { isAllowed, handleRoute, blocked };
}
