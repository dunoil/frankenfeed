import { describe, it, expect } from 'vitest';
import { canonicalizeUrl, itemId, normalizeItems } from '../src/server/normalize.ts';
import type { RawItem } from '../src/shared/types.ts';

const W = { rss: 0.7, github: 0.8, youtube: 0.6, hn: 0.7 };
const raw = (o: Partial<RawItem>): RawItem => ({ title: 'T', source: 'S', sourceType: 'rss', url: 'https://a.example/x', publishedAt: '2026-11-28T10:00:00Z', summary: '', signals: {}, ...o });

describe('canonicalizeUrl', () => {
  it('lowercases scheme/host, drops www, fragment, default port, trailing slash', () => {
    expect(canonicalizeUrl('HTTPS://WWW.Example.COM:443/Path/#frag')).toBe('https://example.com/Path');
    expect(canonicalizeUrl('http://example.com:80/')).toBe('http://example.com');
    expect(canonicalizeUrl('https://example.com:8443/a/')).toBe('https://example.com:8443/a');
  });

  it('removes tracking params and sorts the rest', () => {
    expect(canonicalizeUrl('https://e.com/p?b=2&utm_source=x&a=1&ref=hn&fbclid=z&gclid=q&mc_cid=1&UTM_Medium=m')).toBe('https://e.com/p?a=1&b=2');
    expect(canonicalizeUrl('https://e.com/p?utm_source=x')).toBe('https://e.com/p');
    expect(canonicalizeUrl('https://e.com/p?id=7&id=3')).toBe('https://e.com/p?id=3&id=7');
  });

  it('maps equivalent spellings to one value', () => {
    const a = canonicalizeUrl('https://www.example.com/a/b/?x=1&y=2#top');
    expect(canonicalizeUrl('https://example.com/a/b?y=2&x=1&utm_campaign=c')).toBe(a);
  });

  it('rejects invalid and non-http URLs', () => {
    expect(canonicalizeUrl('not a url')).toBeNull();
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalizeUrl('ftp://example.com/x')).toBeNull();
  });
});

describe('itemId', () => {
  it('is 16 hex chars and stable per canonical URL', () => {
    const id = itemId('https://example.com/a');
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(itemId('https://example.com/a')).toBe(id);
    expect(itemId('https://example.com/b')).not.toBe(id);
  });
});

describe('normalizeItems', () => {
  it('produces the common item model', () => {
    const [it1] = normalizeItems([raw({ url: 'https://www.A.example/x/?utm_source=q', author: 'Ann', summary: 'hi', publishedAt: '2026-11-28T10:00:00+02:00' })], W);
    expect(it1).toEqual({
      id: itemId('https://a.example/x'),
      title: 'T',
      source: 'S',
      sourceType: 'rss',
      url: 'https://www.A.example/x/?utm_source=q',
      canonicalUrl: 'https://a.example/x',
      publishedAt: '2026-11-28T08:00:00.000Z',
      author: 'Ann',
      summary: 'hi',
      signals: {},
      sources: [{ sourceType: 'rss', source: 'S', url: 'https://www.A.example/x/?utm_source=q' }],
    });
  });

  it('merges duplicates: earliest date, max signals, all sources, longest summary, best-weighted title', () => {
    const items = normalizeItems(
      [
        raw({ sourceType: 'hn', source: 'Hacker News', title: 'HN title', url: 'https://blog.example/post?utm_source=hn', publishedAt: '2026-11-28T09:00:00Z', summary: '', signals: { points: 300, comments: 120, discussionUrl: 'https://news.ycombinator.com/item?id=1' } }),
        raw({ sourceType: 'rss', source: 'Blog', title: 'Blog title', url: 'https://blog.example/post/', publishedAt: '2026-11-28T08:00:00Z', summary: 'A longer summary from the blog', author: 'Bo' }),
        raw({ sourceType: 'github', source: 'GitHub trending: x', title: 'GH title', url: 'https://www.blog.example/post#readme', publishedAt: '2026-11-28T10:00:00Z', summary: 'short', signals: { stars: 50 } }),
      ],
      W,
    );
    expect(items).toHaveLength(1);
    const m = items[0]!;
    expect(m.title).toBe('GH title'); // github has the highest weight (0.8)
    expect(m.sourceType).toBe('github');
    expect(m.publishedAt).toBe('2026-11-28T08:00:00.000Z');
    expect(m.summary).toBe('A longer summary from the blog');
    expect(m.signals).toEqual({ points: 300, comments: 120, stars: 50, discussionUrl: 'https://news.ycombinator.com/item?id=1' });
    expect(m.sources.map((s) => s.sourceType)).toEqual(['github', 'hn', 'rss']);
    expect(m.id).toBe(itemId('https://blog.example/post'));
  });

  it('is independent of input order and sorted by canonicalUrl', () => {
    const input = [
      raw({ url: 'https://z.example/1', title: 'Z' }),
      raw({ url: 'https://a.example/1', title: 'A1', source: 'S1' }),
      raw({ url: 'https://a.example/1/', title: 'A2', source: 'S2' }),
      raw({ url: 'https://m.example/1', title: 'M', sourceType: 'youtube', signals: { transcript: false } }),
      raw({ url: 'https://m.example/1?utm_x=1', title: 'M2', sourceType: 'youtube', signals: { transcript: true } }),
    ];
    const a = normalizeItems(input, W);
    const b = normalizeItems([...input].reverse(), W);
    expect(b).toEqual(a);
    expect(a.map((i) => i.canonicalUrl)).toEqual(['https://a.example/1', 'https://m.example/1', 'https://z.example/1']);
    expect(a[1]!.signals.transcript).toBe(true);
  });

  it('drops entries with invalid URLs, titles or dates', () => {
    const items = normalizeItems([raw({ url: 'nope' }), raw({ title: '  ' }), raw({ publishedAt: 'garbage' }), raw({})], W);
    expect(items).toHaveLength(1);
  });
});
