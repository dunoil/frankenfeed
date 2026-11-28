import { describe, it, expect } from 'vitest';
import { githubAdapter, isGithubRateLimit, parseSearchResponse } from '../src/server/sources/github.ts';
import { validateProfile } from '../src/server/config.ts';
import { HttpError } from '../src/server/http.ts';
import { fakeHttp, fixture, NOW } from './helpers.ts';

const RELEASES = 'https://github.com/acme/widget/releases.atom';
const profile = (repos: string[], topics: string[] = []) => validateProfile({ github: { repos, topics } }).profile;
const searchUrl = (topic: string) =>
  'https://api.github.com/search/repositories?q=' +
  encodeURIComponent(`topic:${topic} created:>2026-10-29 pushed:>2026-11-26`) +
  '&sort=stars&order=desc&per_page=10';

describe('github adapter', () => {
  it('parses releases.atom within the window', async () => {
    const http = fakeHttp({ [RELEASES]: fixture('github-releases.atom') });
    const r = await githubAdapter.fetch(profile(['acme/widget']), { now: NOW, http });
    expect(r.status).toEqual({ sourceType: 'github', state: 'ok', itemCount: 1, errors: [] });
    expect(r.items[0]).toEqual({
      title: 'acme/widget: v2.1.0',
      source: 'GitHub releases: acme/widget',
      sourceType: 'github',
      url: 'https://github.com/acme/widget/releases/tag/v2.1.0',
      publishedAt: '2026-11-28T08:00:00.000Z',
      author: 'octocat',
      summary: "What's Changed Faster startup Fix crash on empty config",
      signals: {},
    });
    expect(http.calls[0]!.opts?.userSupplied).toBeUndefined(); // fixed public host, not user-supplied
  });

  it('searches trending-style repos with stars as a signal, no auth header', async () => {
    const http = fakeHttp({ [searchUrl('llm')]: fixture('github-search.json') });
    const r = await githubAdapter.fetch(profile([], ['llm']), { now: NOW, http });
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toEqual({
      title: 'someone/fast-llm',
      source: 'GitHub trending: llm',
      sourceType: 'github',
      url: 'https://github.com/someone/fast-llm',
      publishedAt: '2026-11-28T09:30:00.000Z',
      author: 'someone',
      summary: 'A tiny, fast LLM inference runtime Language: Rust.',
      signals: { stars: 2400 },
    });
    const headers = Object.keys(http.calls[0]!.opts!.headers!).map((h) => h.toLowerCase());
    expect(headers).not.toContain('authorization');
  });

  it('dedupes a repo found under several topics', async () => {
    const body = fixture('github-search.json');
    const http = fakeHttp({ [searchUrl('llm')]: body, [searchUrl('rust')]: body });
    const r = await githubAdapter.fetch(profile([], ['llm', 'rust']), { now: NOW, http });
    expect(r.items).toHaveLength(1);
  });

  it('degrades and stops all further GitHub requests on rate limit', async () => {
    const limited = new HttpError('status', 'HTTP 403', 'u', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    const http = fakeHttp({ [RELEASES]: fixture('github-releases.atom'), 'https://github.com/acme/other/releases.atom': limited, [searchUrl('llm')]: fixture('github-search.json') });
    const r = await githubAdapter.fetch(profile(['acme/widget', 'acme/other', 'acme/third'], ['llm']), { now: NOW, http });
    expect(r.status.state).toBe('degraded');
    expect(r.items).toHaveLength(1); // the release fetched before the limit is kept
    expect(http.calls.map((c) => c.url)).toEqual([RELEASES, 'https://github.com/acme/other/releases.atom']);
    expect(r.status.errors.join(' ')).toContain('rate limit');
  });

  it('degrades on 429 from the search API', async () => {
    const http = fakeHttp({ [searchUrl('llm')]: new HttpError('rate_limited', 'HTTP 429', 'u', { status: 429, retryAfterMs: 3_600_000 }) });
    const r = await githubAdapter.fetch(profile([], ['llm', 'rust']), { now: NOW, http });
    expect(r.status.state).toBe('degraded');
    expect(http.calls).toHaveLength(1);
  });

  it('isolates a missing repo from the others and fails only when all fail', async () => {
    const http = fakeHttp({ [RELEASES]: fixture('github-releases.atom') });
    const mixed = await githubAdapter.fetch(profile(['acme/widget', 'acme/missing']), { now: NOW, http });
    expect(mixed.status.state).toBe('degraded');
    expect(mixed.items).toHaveLength(1);
    const none = await githubAdapter.fetch(profile(['acme/missing']), { now: NOW, http });
    expect(none.status.state).toBe('failed');
  });

  it('classifies rate-limit errors', () => {
    expect(isGithubRateLimit(new HttpError('status', 'x', 'u', { status: 403, headers: { 'retry-after': '60' } }))).toBe(true);
    expect(isGithubRateLimit(new HttpError('status', 'x', 'u', { status: 403, headers: { 'x-ratelimit-remaining': '12' } }))).toBe(false);
    expect(isGithubRateLimit(new HttpError('status', 'x', 'u', { status: 404 }))).toBe(false);
    expect(isGithubRateLimit(new Error('plain'))).toBe(false);
  });

  it('rejects malformed search JSON', () => {
    expect(() => parseSearchResponse('{"message":"Validation Failed"}')).toThrow('Unexpected GitHub search response');
  });
});
