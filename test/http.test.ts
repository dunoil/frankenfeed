import { describe, it, expect } from 'vitest';
import { createHttp, assertPublicUrl, isPrivateAddress, parseRetryAfter, HttpError, USER_AGENT } from '../src/server/http.ts';

const publicResolve = async () => ['93.184.216.34'];
const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};
const resp = (status: number, body = '', headers: Record<string, string> = {}) => new Response(body, { status, headers });

async function catchErr(p: Promise<unknown>): Promise<HttpError> {
  try {
    await p;
  } catch (e) {
    return e as HttpError;
  }
  throw new Error('expected rejection');
}

describe('private address blocking', () => {
  it('flags private, loopback, link-local and reserved addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '::1', '::', 'fe80::1', 'fd12:3456::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'ff02::1'])
      expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111']) expect(isPrivateAddress(ip)).toBe(false);
  });

  it('rejects unsafe user URLs', async () => {
    const bad = ['http://localhost/feed', 'http://127.0.0.1/feed', 'http://2130706433/feed', 'http://[::1]/feed', 'http://169.254.169.254/latest/meta-data', 'http://intranet/feed', 'http://printer.local/feed', 'http://svc.internal/x', 'file:///etc/passwd', 'ftp://example.com/x', 'https://user:pw@example.com/feed', 'https://example.com:22/feed']; // scan-ignore: fake credential used to test the scanner
    for (const u of bad) expect((await catchErr(assertPublicUrl(u, publicResolve))).kind).toBe('blocked');
  });

  it('rejects hosts that resolve to private addresses and accepts public ones', async () => {
    expect((await catchErr(assertPublicUrl('https://evil.example.com/f', async () => ['10.0.0.5']))).kind).toBe('blocked');
    expect((await catchErr(assertPublicUrl('https://evil.example.com/f', async () => ['8.8.8.8', '127.0.0.1']))).kind).toBe('blocked');
    expect((await assertPublicUrl('https://example.com/feed.xml', publicResolve)).hostname).toBe('example.com');
  });

  it('blocks a redirect to a private address for user-supplied URLs', async () => {
    const http = createHttp({
      resolveHost: publicResolve,
      fetch: async (u) => (String(u).startsWith('https://example.com') ? resp(302, '', { location: 'http://127.0.0.1/admin' }) : resp(200, 'secret')),
    });
    expect((await catchErr(http('https://example.com/feed', { userSupplied: true }))).kind).toBe('blocked');
  });
});

describe('http helper', () => {
  it('sends a generic User-Agent and returns the body', async () => {
    let ua = '';
    const http = createHttp({ fetch: async (_u, init) => ((ua = (init!.headers as Record<string, string>)['user-agent']!), resp(200, 'hi')) });
    expect((await http('https://example.com/')).text).toBe('hi');
    expect(ua).toBe(USER_AGENT);
    expect(ua).not.toMatch(/key|token|secret/i);
  });

  it('retries twice with exponential backoff, then succeeds', async () => {
    const s = noSleep();
    let n = 0;
    const http = createHttp({ sleep: s.sleep, fetch: async () => (++n < 3 ? resp(503) : resp(200, 'ok')) });
    expect((await http('https://example.com/')).text).toBe('ok');
    expect(n).toBe(3);
    expect(s.waits).toEqual([500, 1000]);
  });

  it('gives up after 2 retries and does not retry 404', async () => {
    const s = noSleep();
    let n = 0;
    const http = createHttp({ sleep: s.sleep, fetch: async () => (n++, resp(500)) });
    expect((await catchErr(http('https://example.com/'))).status).toBe(500);
    expect(n).toBe(3);
    n = 0;
    const http404 = createHttp({ sleep: s.sleep, fetch: async () => (n++, resp(404)) });
    expect((await catchErr(http404('https://example.com/'))).status).toBe(404);
    expect(n).toBe(1);
  });

  it('retries network errors', async () => {
    const s = noSleep();
    let n = 0;
    const http = createHttp({ sleep: s.sleep, fetch: async () => { if (++n < 2) throw new TypeError('boom'); return resp(200, 'ok'); } });
    expect((await http('https://example.com/')).text).toBe('ok');
  });

  it('times out slow requests', async () => {
    const http = createHttp({
      sleep: async () => {},
      fetch: (_u, init) => new Promise((_res, rej) => init!.signal!.addEventListener('abort', () => rej(new Error('aborted')))),
    });
    const e = await catchErr(http('https://example.com/', { timeoutMs: 20, retries: 0 }));
    expect(e.kind).toBe('timeout');
  });

  it('honors a short Retry-After on 429', async () => {
    const s = noSleep();
    let n = 0;
    const http = createHttp({ sleep: s.sleep, fetch: async () => (++n === 1 ? resp(429, '', { 'retry-after': '3' }) : resp(200, 'ok')) });
    expect((await http('https://example.com/')).text).toBe('ok');
    expect(s.waits).toEqual([3000]);
  });

  it('surfaces a long Retry-After instead of waiting', async () => {
    const s = noSleep();
    const http = createHttp({ sleep: s.sleep, fetch: async () => resp(429, '', { 'retry-after': '3600' }) });
    const e = await catchErr(http('https://example.com/'));
    expect(e.kind).toBe('rate_limited');
    expect(e.retryAfterMs).toBe(3_600_000);
    expect(s.waits).toEqual([]);
  });

  it('parses Retry-After seconds and dates', () => {
    expect(parseRetryAfter('120')).toBe(120_000);
    expect(parseRetryAfter('Sat, 28 Nov 2026 12:00:30 GMT', Date.parse('2026-11-28T12:00:00Z'))).toBe(30_000);
    expect(parseRetryAfter('junk')).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
  });

  it('follows safe redirects and enforces the size cap', async () => {
    const http = createHttp({ fetch: async (u) => (String(u).endsWith('/a') ? resp(301, '', { location: '/b' }) : resp(200, 'final')) });
    const r = await http('https://example.com/a');
    expect(r.text).toBe('final');
    expect(r.url).toBe('https://example.com/b');
    const big = createHttp({ fetch: async () => resp(200, 'x'.repeat(100)) });
    expect((await catchErr(big('https://example.com/', { maxBytes: 10 }))).kind).toBe('too_large');
  });
});
