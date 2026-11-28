import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const USER_AGENT = 'FrankenFeed/0.1 (+https://github.com/dunoil/frankenfeed; personal briefing reader)';

export type HttpErrorKind = 'timeout' | 'network' | 'status' | 'blocked' | 'rate_limited' | 'too_large';

export class HttpError extends Error {
  kind: HttpErrorKind;
  url: string;
  status?: number;
  headers: Record<string, string>;
  retryAfterMs?: number;
  constructor(
    kind: HttpErrorKind,
    message: string,
    url: string,
    extra: { status?: number; headers?: Record<string, string>; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'HttpError';
    this.kind = kind;
    this.url = url;
    if (extra.status !== undefined) this.status = extra.status;
    this.headers = extra.headers ?? {};
    if (extra.retryAfterMs !== undefined) this.retryAfterMs = extra.retryAfterMs;
  }
}

export interface HttpOptions {
  headers?: Record<string, string>;
  /** Per-attempt timeout. Default 10 000 ms. */
  timeoutMs?: number;
  /** Retries after the first attempt. Default 2. */
  retries?: number;
  /** True for URLs from the user's profile: enables private-address blocking. */
  userSupplied?: boolean;
  /** Maximum body size. Default 5 MB. */
  maxBytes?: number;
}

export interface HttpResponse {
  status: number;
  url: string;
  headers: Record<string, string>;
  text: string;
}

export type Http = (url: string, opts?: HttpOptions) => Promise<HttpResponse>;

export interface HttpDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Resolves a hostname to its IP addresses. Defaults to dns.lookup. */
  resolveHost?: (host: string) => Promise<string[]>;
  userAgent?: string;
}

const BACKOFF_BASE_MS = 500;
const MAX_RETRY_AFTER_WAIT_MS = 10_000;
const MAX_REDIRECTS = 5;
const ALLOWED_USER_PORTS = new Set(['', '80', '443', '8080', '8443']);

// ---------- address checks ----------

function isPrivateIPv4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  const [a, b] = [p[0] ?? 0, p[1] ?? 0];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (p[2] ?? 0) === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function expandIPv6(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0] ?? '';
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const o = v4[1]!.split('.').map(Number);
    s = s.slice(0, -v4[1]!.length) + ((o[0]! << 8) | o[1]!).toString(16) + ':' + ((o[2]! << 8) | o[3]!).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array(fill).fill('0'), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/** True for loopback, private, link-local, multicast, reserved and unspecified addresses. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isPrivateIPv4(ip);
  if (kind !== 6) return true; // not an IP: treat as unsafe
  const g = expandIPv6(ip);
  if (!g) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [number, number, number, number, number, number, number, number];
  if (g.every((x) => x === 0)) return true; // ::
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return true; // ::1
  const embedded = `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) return isPrivateIPv4(embedded); // ::ffff:a.b.c.d
  if (g0 === 0x64 && g1 === 0xff9b) return isPrivateIPv4(embedded); // NAT64
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  return false;
}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.intranet', '.corp'];

/**
 * Rejects URLs a user-supplied subscription must never reach: non-http(s), credentials,
 * unusual ports, local/internal names, and hosts that are or resolve to private addresses.
 * Note: fetch resolves DNS again, so a DNS-rebinding race is reduced but not eliminated.
 */
export async function assertPublicUrl(
  rawUrl: string,
  resolveHost: (host: string) => Promise<string[]> = defaultResolve,
): Promise<URL> {
  const blocked = (why: string) => new HttpError('blocked', `Blocked URL (${why}): ${rawUrl}`, rawUrl);
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw blocked('invalid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw blocked('protocol');
  if (u.username || u.password) throw blocked('credentials in URL');
  if (!ALLOWED_USER_PORTS.has(u.port)) throw blocked('port');
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw blocked('private address');
    return u;
  }
  if (!host.includes('.') || BLOCKED_SUFFIXES.some((s) => host.endsWith(s)) || host === 'localhost') throw blocked('local hostname');
  let addrs: string[];
  try {
    addrs = await resolveHost(host);
  } catch (e) {
    throw new HttpError('network', `DNS lookup failed for ${host}: ${(e as Error).message}`, rawUrl);
  }
  if (addrs.length === 0 || addrs.some(isPrivateAddress)) throw blocked('resolves to private address');
  return u;
}

async function defaultResolve(host: string): Promise<string[]> {
  return (await lookup(host, { all: true })).map((a) => a.address);
}

// ---------- retry helpers ----------

/** Parses Retry-After (delta-seconds or HTTP date) into milliseconds. */
export function parseRetryAfter(value: string | undefined, nowMs = Date.now()): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : Math.max(0, t - nowMs);
}

async function readBody(res: Response, maxBytes: number, url: string): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError('too_large', `Response exceeds ${maxBytes} bytes`, url);
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}

function headersToObject(h: Headers): Record<string, string> {
  const o: Record<string, string> = {};
  h.forEach((v, k) => (o[k.toLowerCase()] = v));
  return o;
}

/** Creates an HTTP GET function with timeout, retries, backoff, Retry-After and SSRF guard. */
export function createHttp(deps: HttpDeps = {}): Http {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ua = deps.userAgent ?? USER_AGENT;

  async function once(url: string, o: HttpOptions): Promise<HttpResponse> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (o.userSupplied) await assertPublicUrl(current, deps.resolveHost);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 10_000);
      try {
        const res = await doFetch(current, {
          method: 'GET',
          redirect: 'manual',
          signal: ctrl.signal,
          headers: { 'user-agent': ua, accept: '*/*', ...(o.headers ?? {}) },
        });
        const headers = headersToObject(res.headers);
        if (res.status >= 300 && res.status < 400 && headers.location) {
          await res.body?.cancel();
          current = new URL(headers.location, current).toString();
          continue;
        }
        if (res.status >= 200 && res.status < 300) {
          const text = await readBody(res, o.maxBytes ?? 5_000_000, current);
          return { status: res.status, url: current, headers, text };
        }
        await res.body?.cancel();
        const retryAfterMs = parseRetryAfter(headers['retry-after']);
        const kind: HttpErrorKind = res.status === 429 ? 'rate_limited' : 'status';
        throw new HttpError(kind, `HTTP ${res.status} for ${current}`, current, {
          status: res.status,
          headers,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        });
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (ctrl.signal.aborted) throw new HttpError('timeout', `Timeout after ${o.timeoutMs ?? 10_000} ms for ${current}`, current);
        throw new HttpError('network', `Network error for ${current}: ${(e as Error).message}`, current);
      } finally {
        clearTimeout(timer);
      }
    }
    throw new HttpError('network', `Too many redirects for ${url}`, url);
  }

  return async (url, opts = {}) => {
    const retries = opts.retries ?? 2;
    let attempt = 0;
    for (;;) {
      try {
        return await once(url, opts);
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        const retryable =
          e.kind === 'timeout' ||
          e.kind === 'network' ||
          e.kind === 'rate_limited' ||
          (e.kind === 'status' && (e.status ?? 0) >= 500);
        if (!retryable || attempt >= retries) throw e;
        let wait = BACKOFF_BASE_MS * 2 ** attempt;
        if (e.retryAfterMs !== undefined) {
          // A long Retry-After is surfaced to the caller instead of blocking the whole brief.
          if (e.retryAfterMs > MAX_RETRY_AFTER_WAIT_MS) throw e;
          wait = Math.max(wait, e.retryAfterMs);
        }
        await sleep(wait);
        attempt++;
      }
    }
  };
}
