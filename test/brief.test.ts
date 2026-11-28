import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBrief, createBriefService, utcDate } from '../src/server/brief.ts';
import { createFileCache } from '../src/server/cache.ts';
import { loadScoringConfig, validateProfile } from '../src/server/config.ts';
import { hackerNewsAdapter } from '../src/server/sources/hackernews.ts';
import { rssAdapter } from '../src/server/sources/rss.ts';
import { githubAdapter } from '../src/server/sources/github.ts';
import { youtubeAdapter } from '../src/server/sources/youtube.ts';
import type { SourceAdapter } from '../src/server/sources/types.ts';
import { HttpError } from '../src/server/http.ts';
import type { Profile, RawItem, SourceType } from '../src/shared/types.ts';
import { fakeHttp, fixture, NOW } from './helpers.ts';

const scoring = loadScoringConfig('src/server/scoring/scoring.config.json');
const profile: Profile = validateProfile({ interests: [{ keyword: 'rust' }] }).profile;
const http = fakeHttp({});

const raw = (title: string, o: Partial<RawItem> = {}): RawItem => ({ title, source: 'S', sourceType: 'rss', url: `https://x.example/${encodeURIComponent(title)}`, publishedAt: '2026-11-28T10:00:00Z', summary: '', signals: {}, ...o });
const stub = (type: SourceType, items: RawItem[], state: 'ok' | 'degraded' | 'failed' = 'ok'): SourceAdapter => ({
  type,
  fetch: async () => ({ items, status: { sourceType: type, state, itemCount: items.length, errors: state === 'ok' ? [] : ['boom'] } }),
});
const thrower = (type: SourceType): SourceAdapter => ({ type, fetch: async () => { throw new Error('kaboom'); } });
const deps = (adapters: SourceAdapter[], now = NOW) => ({ http, scoring, now: () => now, adapters });
const tmp = () => mkdtempSync(join(tmpdir(), 'ff-cache-'));

describe('buildBrief', () => {
  it('merges adapters, dedupes, ranks and records formula version, date and statuses', async () => {
    const b = await buildBrief(profile, deps([
      stub('hn', [raw('Rust thing', { sourceType: 'hn', source: 'Hacker News', url: 'https://blog.example/rust?utm_source=hn', signals: { points: 100, comments: 50 } })]),
      stub('rss', [raw('Rust thing', { url: 'https://blog.example/rust' }), raw('Other')]),
    ]));
    expect(b.date).toBe('2026-11-28');
    expect(b.generatedAt).toBe('2026-11-28T12:00:00.000Z');
    expect(b.formulaVersion).toBe('1.0.0');
    expect(b.stale).toBe(false);
    expect(b.items).toHaveLength(2); // deduped
    expect(b.items[0]!.sources).toHaveLength(2);
    expect(b.items[0]!.title).toMatch(/Rust thing/);
    expect(b.top).toEqual(b.items.map((i) => i.id));
    expect(b.statuses.map((s) => s.sourceType)).toEqual(['rss', 'hn']); // fixed source order
    expect(b.items.every((i) => i.reason.length > 0 && i.breakdown.length === 4)).toBe(true);
  });

  it('survives an adapter that throws: failed status, other sources still in the brief', async () => {
    const b = await buildBrief(profile, deps([thrower('github'), stub('rss', [raw('Fine')])]));
    expect(b.items).toHaveLength(1);
    const gh = b.statuses.find((s) => s.sourceType === 'github')!;
    expect(gh.state).toBe('failed');
    expect(gh.errors[0]).toContain('kaboom');
    expect(b.statuses.find((s) => s.sourceType === 'rss')!.state).toBe('ok');
  });

  it('passes through degraded statuses and corrects itemCount', async () => {
    const a = stub('rss', [raw('One'), raw('Two')], 'degraded');
    const b = await buildBrief(profile, deps([a]));
    expect(b.statuses[0]).toMatchObject({ state: 'degraded', itemCount: 2, errors: ['boom'] });
  });

  it('is reproducible for the same inputs and clock', async () => {
    const adapters = [stub('rss', [raw('A'), raw('B', { publishedAt: '2026-11-28T09:00:00Z' }), raw('Rust C')])];
    const one = await buildBrief(profile, deps(adapters));
    const two = await buildBrief(profile, deps([...adapters]));
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  });

  it('runs the real adapters end to end against fixtures', async () => {
    const fx = fakeHttp({
      'https://blog.example.com/feed': fixture('rss2.xml'),
      'https://github.com/acme/widget/releases.atom': fixture('github-releases.atom'),
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA': new HttpError('status', 'HTTP 500', 'u', { status: 500 }),
      'https://hacker-news.firebaseio.com/v0/topstories.json': '[1]',
      'https://hacker-news.firebaseio.com/v0/item/1.json': JSON.stringify({ id: 1, type: 'story', title: 'Rust 2.0 & the borrow checker', url: 'https://blog.example.com/rust-2', by: 'x', time: Math.floor(Date.parse('2026-11-28T11:00:00Z') / 1000), score: 150, descendants: 90 }),
    });
    const p = validateProfile({ rss: [{ url: 'https://blog.example.com/feed' }], github: { repos: ['acme/widget'] }, youtube: [{ channelId: 'UCsBjURrPoezykLs9EqgamOA' }], interests: [{ keyword: 'rust' }] }).profile;
    const b = await buildBrief(p, { http: fx, scoring, now: () => NOW, adapters: [rssAdapter, githubAdapter, youtubeAdapter, hackerNewsAdapter] });
    expect(b.statuses.map((s) => `${s.sourceType}:${s.state}`)).toEqual(['rss:ok', 'github:ok', 'youtube:failed', 'hn:ok']);
    const rust = b.items.find((i) => i.canonicalUrl === 'https://blog.example.com/rust-2')!;
    expect(rust.sources.map((s) => s.sourceType)).toEqual(['hn', 'rss']); // RSS + HN merged
    expect(rust.signals).toMatchObject({ points: 150, comments: 90 });
    expect(rust.reason).toContain('matches your interest in rust');
    expect(b.items[0]!.id).toBe(rust.id);
  });
});

describe('file cache', () => {
  it('writes atomically (no temp files left), reads by date and finds the latest', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    const b1 = await buildBrief(profile, deps([stub('rss', [raw('A', { publishedAt: '2026-11-26T10:00:00Z' })])], new Date('2026-11-26T12:00:00Z')));
    const b2 = await buildBrief(profile, deps([stub('rss', [raw('B', { publishedAt: '2026-11-27T10:00:00Z' })])], new Date('2026-11-27T12:00:00Z')));
    cache.write(b1);
    cache.write(b2);
    expect(readdirSync(dir).sort()).toEqual(['brief-2026-11-26.json', 'brief-2026-11-27.json']);
    expect(cache.read('2026-11-26')).toEqual(b1);
    expect(cache.latest()).toEqual(b2);
    expect(cache.read('2026-01-01')).toBeNull();
    rmSync(dir, { recursive: true });
  });

  it('treats corrupt or mismatched files as missing and rejects bad dates', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    writeFileSync(join(dir, 'brief-2026-11-28.json'), '{ not json');
    writeFileSync(join(dir, 'brief-2026-11-27.json'), JSON.stringify({ date: '2026-11-20', items: [] }));
    expect(cache.read('2026-11-28')).toBeNull();
    expect(cache.read('2026-11-27')).toBeNull();
    expect(cache.latest()).toBeNull();
    expect(() => cache.read('../etc/passwd')).toThrow('Invalid brief date');
    rmSync(dir, { recursive: true });
  });

  it('creates the directory on first write', async () => {
    const dir = join(tmp(), 'nested', 'data');
    const cache = createFileCache(dir);
    cache.write(await buildBrief(profile, deps([stub('rss', [raw('A')])])));
    expect(cache.read('2026-11-28')).toBeTruthy();
  });
});

describe('brief service (serve-today, refresh, stale fallback)', () => {
  const counting = (items: RawItem[], state: 'ok' | 'failed' = 'ok') => {
    const calls = { n: 0 };
    const a: SourceAdapter = { type: 'rss', fetch: async () => (calls.n++, { items: state === 'ok' ? items : [], status: { sourceType: 'rss', state, itemCount: items.length, errors: state === 'ok' ? [] : ['down'] } }) };
    return { a, calls };
  };

  it('builds once, then serves today from cache without fetching sources', async () => {
    const dir = tmp();
    const { a, calls } = counting([raw('A')]);
    const svc = createBriefService(deps([a]), createFileCache(dir));
    const first = await svc.getBrief(profile);
    const second = await svc.getBrief(profile);
    expect(calls.n).toBe(1);
    expect(second).toEqual(first);
    expect(JSON.parse(readFileSync(join(dir, 'brief-2026-11-28.json'), 'utf8')).date).toBe('2026-11-28');
    rmSync(dir, { recursive: true });
  });

  it('rebuilds on force and replaces the cache', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    const { a, calls } = counting([raw('A')]);
    const svc = createBriefService(deps([a]), cache);
    await svc.getBrief(profile);
    const { a: a2 } = counting([raw('A'), raw('B')]);
    const svc2 = createBriefService(deps([a2]), cache);
    const forced = await svc2.getBrief(profile, { force: true });
    expect(forced.items).toHaveLength(2);
    expect(cache.read('2026-11-28')!.items).toHaveLength(2);
    expect(calls.n).toBe(1);
    rmSync(dir, { recursive: true });
  });

  it('builds a new brief on a new UTC day', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    let now = new Date('2026-11-28T23:00:00Z');
    const { a, calls } = counting([raw('A')]);
    const svc = createBriefService({ http, scoring, now: () => now, adapters: [a] }, cache);
    await svc.getBrief(profile);
    now = new Date('2026-11-29T00:30:00Z');
    const next = await svc.getBrief(profile);
    expect(calls.n).toBe(2);
    expect(next.date).toBe('2026-11-29');
    expect(utcDate(now)).toBe('2026-11-29');
    rmSync(dir, { recursive: true });
  });

  it('serves the previous brief as stale when every source fails, and keeps the cache untouched', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    const yesterday = await buildBrief(profile, deps([stub('rss', [raw('Y', { publishedAt: '2026-11-27T10:00:00Z' })])], new Date('2026-11-27T12:00:00Z')));
    cache.write(yesterday);
    const before = readFileSync(join(dir, 'brief-2026-11-27.json'), 'utf8');
    const { a } = counting([], 'failed');
    const svc = createBriefService(deps([a]), cache);
    const served = await svc.getBrief(profile);
    expect(served.stale).toBe(true);
    expect(served.date).toBe('2026-11-27');
    expect(served.items.map((i) => i.title)).toEqual(['Y']);
    expect(readdirSync(dir)).toEqual(['brief-2026-11-27.json']);
    expect(readFileSync(join(dir, 'brief-2026-11-27.json'), 'utf8')).toBe(before);
    rmSync(dir, { recursive: true });
  });

  it("keeps today's good brief when a forced refresh fails entirely", async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    const good = counting([raw('Good')]);
    await createBriefService(deps([good.a]), cache).getBrief(profile);
    const bad = counting([], 'failed');
    const served = await createBriefService(deps([bad.a]), cache).getBrief(profile, { force: true });
    expect(served.stale).toBe(true);
    expect(served.items.map((i) => i.title)).toEqual(['Good']);
    expect(cache.read('2026-11-28')!.stale).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it('with nothing cached and every source failing, returns the failed brief uncached so the next call retries', async () => {
    const dir = tmp();
    const cache = createFileCache(dir);
    const bad = counting([], 'failed');
    const svc = createBriefService(deps([bad.a]), cache);
    const b = await svc.getBrief(profile);
    expect(b.stale).toBe(false);
    expect(b.items).toEqual([]);
    expect(b.statuses[0]!.state).toBe('failed');
    expect(readdirSync(dir)).toEqual([]);
    await svc.getBrief(profile);
    expect(bad.calls.n).toBe(2);
    rmSync(dir, { recursive: true });
  });

  it('shares one in-flight build between concurrent calls', async () => {
    const dir = tmp();
    const { a, calls } = counting([raw('A')]);
    const svc = createBriefService(deps([a]), createFileCache(dir));
    const [x, y] = await Promise.all([svc.getBrief(profile), svc.getBrief(profile)]);
    expect(calls.n).toBe(1);
    expect(y).toEqual(x);
    rmSync(dir, { recursive: true });
  });
});
