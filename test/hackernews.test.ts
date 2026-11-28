import { describe, it, expect } from 'vitest';
import { hackerNewsAdapter, hnItemToRaw } from '../src/server/sources/hackernews.ts';
import { validateProfile } from '../src/server/config.ts';
import { HttpError } from '../src/server/http.ts';
import { fakeHttp, fixture, NOW } from './helpers.ts';

const BASE = 'https://hacker-news.firebaseio.com/v0';
const items = JSON.parse(fixture('hn-items.json')) as Record<string, unknown>;
const routes = (extra: Record<string, any> = {}) => ({
  [`${BASE}/topstories.json`]: fixture('hn-top.json'),
  ...Object.fromEntries(Object.entries(items).map(([id, v]) => [`${BASE}/item/${id}.json`, JSON.stringify(v)])),
  ...extra,
});
const profile = (hn: object = {}) => validateProfile({ hn }).profile;

describe('hacker news adapter', () => {
  it('maps top stories with points, comments and discussion URL, in ranked order', async () => {
    const r = await hackerNewsAdapter.fetch(profile(), { now: NOW, http: fakeHttp(routes()) });
    expect(r.status).toEqual({ sourceType: 'hn', state: 'ok', itemCount: 3, errors: [] });
    expect(r.items.map((i) => i.title)).toEqual(['Show HN: A tiny Rust web server', 'Ask HN: What are you building?', 'Story without comments field']);
    expect(r.items[0]).toEqual({
      title: 'Show HN: A tiny Rust web server',
      source: 'Hacker News',
      sourceType: 'hn',
      url: 'https://example.com/rust-server?utm_source=hn',
      publishedAt: new Date(1795860000 * 1000).toISOString(),
      author: 'pg',
      summary: '',
      signals: { points: 312, comments: 180, discussionUrl: 'https://news.ycombinator.com/item?id=40000001' },
    });
  });

  it('uses the HN thread as the URL for Ask HN, strips html text, and defaults missing counts to 0', async () => {
    const r = await hackerNewsAdapter.fetch(profile(), { now: NOW, http: fakeHttp(routes()) });
    expect(r.items[1]).toMatchObject({ url: 'https://news.ycombinator.com/item?id=40000002', summary: 'Tell us about it & why. Second para', signals: { points: 95, comments: 240 } });
    expect(r.items[2]).toMatchObject({ url: 'https://news.ycombinator.com/item?id=40000005', signals: { points: 10, comments: 0 } }); // unsafe URL replaced
  });

  it('respects the configured limit and the enabled flag', async () => {
    const http = fakeHttp(routes());
    const r = await hackerNewsAdapter.fetch(profile({ limit: 2 }), { now: NOW, http });
    expect(r.items).toHaveLength(2);
    expect(http.calls.map((c) => c.url)).toEqual([`${BASE}/topstories.json`, `${BASE}/item/40000001.json`, `${BASE}/item/40000002.json`]);
    const off = fakeHttp({});
    const rOff = await hackerNewsAdapter.fetch(profile({ enabled: false }), { now: NOW, http: off });
    expect(rOff.items).toEqual([]);
    expect(off.calls).toHaveLength(0);
  });

  it('fails cleanly when topstories is down', async () => {
    const http = fakeHttp({ [`${BASE}/topstories.json`]: new HttpError('timeout', 'Timeout', 'u') });
    const r = await hackerNewsAdapter.fetch(profile(), { now: NOW, http });
    expect(r.status.state).toBe('failed');
    expect(r.items).toEqual([]);
  });

  it('degrades when some item requests fail but keeps the rest', async () => {
    const http = fakeHttp(routes({ [`${BASE}/item/40000002.json`]: new HttpError('status', 'HTTP 500', 'u', { status: 500 }), [`${BASE}/item/40000005.json`]: '{not json' }));
    const r = await hackerNewsAdapter.fetch(profile(), { now: NOW, http });
    expect(r.status.state).toBe('degraded');
    expect(r.items.map((i) => i.title)).toEqual(['Show HN: A tiny Rust web server']);
    expect(r.status.errors).toHaveLength(2);
  });

  it('hnItemToRaw rejects dead, deleted, non-story and malformed items', () => {
    expect(hnItemToRaw(null)).toBeNull();
    expect(hnItemToRaw({ id: 1, type: 'story', title: 't', time: 1, dead: true })).toBeNull();
    expect(hnItemToRaw({ id: 1, type: 'comment', title: 't', time: 1 })).toBeNull();
    expect(hnItemToRaw({ id: 1, type: 'story', time: 1 })).toBeNull();
  });
});
