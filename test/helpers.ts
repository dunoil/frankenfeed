import { readFileSync } from 'node:fs';
import { HttpError } from '../src/server/http.ts';
import type { Http, HttpOptions, HttpResponse } from '../src/server/http.ts';

export const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

export type Route = string | Error | { status: number; headers?: Record<string, string> } | (() => string | Error);

/** Fake Http: routes are exact URLs (or [prefix] via startsWith keys ending in '*'). Records every call. */
export function fakeHttp(routes: Record<string, Route>): Http & { calls: { url: string; opts?: HttpOptions }[] } {
  const calls: { url: string; opts?: HttpOptions }[] = [];
  const fn = (async (url: string, opts?: HttpOptions): Promise<HttpResponse> => {
    calls.push({ url, ...(opts ? { opts } : {}) });
    let r = routes[url];
    if (r === undefined) {
      const key = Object.keys(routes).find((k) => k.endsWith('*') && url.startsWith(k.slice(0, -1)));
      if (key) r = routes[key];
    }
    if (typeof r === 'function') r = r();
    if (r === undefined) throw new HttpError('status', `HTTP 404 for ${url}`, url, { status: 404 });
    if (r instanceof Error) throw r;
    if (typeof r === 'object') throw new HttpError(r.status === 429 ? 'rate_limited' : 'status', `HTTP ${r.status} for ${url}`, url, { status: r.status, headers: r.headers ?? {} });
    return { status: 200, url, headers: {}, text: r };
  }) as Http & { calls: typeof calls };
  fn.calls = calls;
  return fn;
}

export const NOW = new Date('2026-11-28T12:00:00Z');
