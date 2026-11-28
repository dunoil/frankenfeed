import { describe, it, expect } from 'vitest';
import { parseFeed, stripHtml, truncate } from '../src/server/sources/feed.ts';
import { rssAdapter } from '../src/server/sources/rss.ts';
import { validateProfile } from '../src/server/config.ts';
import { HttpError } from '../src/server/http.ts';
import { fakeHttp, fixture, NOW } from './helpers.ts';

const profileFor = (...urls: string[]) => validateProfile({ rss: urls.map((url) => ({ url })) }).profile;

describe('feed parser', () => {
  it('parses RSS 2.0 with dc:creator, CDATA and content:encoded', () => {
    const f = parseFeed(fixture('rss2.xml'));
    expect(f.format).toBe('rss');
    expect(f.title).toBe('Example Tech Blog');
    expect(f.updated).toBe('2026-11-28T09:00:00.000Z');
    expect(f.entries).toHaveLength(6);
    expect(f.entries[0]).toEqual({
      title: 'Rust 2.0 & the borrow checker',
      link: 'https://blog.example.com/rust-2?utm_source=rss',
      published: '2026-11-28T10:00:00.000Z',
      author: 'Ada Lovelace',
      summary: 'We shipped Rust 2.0 today. Read more.',
    });
    expect(f.entries[5]!.link).toBe('https://blog.example.com/guid-post');
    expect(f.entries[5]!.summary).toBe('Full content body');
  });

  it('parses Atom: alternate link, published/updated, author fallback, escaped html', () => {
    const f = parseFeed(fixture('atom.xml'));
    expect(f.format).toBe('atom');
    expect(f.entries[0]).toMatchObject({ title: 'Atom entry with markup', link: 'https://atom.example.org/posts/1', published: '2026-11-28T05:00:00.000Z', author: 'Feed Author', summary: 'Short summary & more' });
    expect(f.entries[1]!.published).toBeUndefined();
    expect(f.entries[1]!.updated).toBe('2026-11-27T18:00:00.000Z');
    expect(f.entries[1]!.summary).toBe('Body from content');
  });

  it('rejects non-feed documents', () => {
    expect(() => parseFeed(fixture('not-a-feed.html'))).toThrow('Not an RSS or Atom feed');
  });

  it('helpers strip html and truncate on word boundaries', () => {
    expect(stripHtml('<p>a&nbsp;<b>b</b></p><script>x()</script>c')).toBe('a b c');
    expect(truncate('one two three four five six', 15)).toBe('one two three…');
    expect(truncate('short', 15)).toBe('short');
  });
});

describe('rss adapter', () => {
  it('applies date fallback, window filter, link resolution and drops invalid entries', async () => {
    const http = fakeHttp({ 'https://blog.example.com/feed': fixture('rss2.xml') });
    const r = await rssAdapter.fetch(profileFor('https://blog.example.com/feed'), { now: NOW, http });
    expect(r.status).toEqual({ sourceType: 'rss', state: 'ok', itemCount: 3, errors: [] });
    expect(r.items.map((i) => i.title)).toEqual(['Rust 2.0 & the borrow checker', 'Undated post uses the feed date', 'Guid permalink only']);
    expect(r.items[1]).toMatchObject({ url: 'https://blog.example.com/undated', publishedAt: '2026-11-28T09:00:00.000Z', source: 'Example Tech Blog', sourceType: 'rss' });
    expect(r.items[0]).toMatchObject({ author: 'Ada Lovelace', signals: {} });
    expect(http.calls[0]!.opts!.userSupplied).toBe(true);
  });

  it('honors a custom feed name and window', async () => {
    const http = fakeHttp({ 'https://atom.example.org/feed': fixture('atom.xml') });
    const p = validateProfile({ rss: [{ url: 'https://atom.example.org/feed', name: 'My Atom' }] }).profile;
    const wide = await rssAdapter.fetch(p, { now: NOW, http, windowHours: 24 * 30 });
    expect(wide.items.map((i) => i.title)).toEqual(['Atom entry with markup', 'Updated only', 'No dates at all']);
    expect(wide.items[2]!.publishedAt).toBe('2026-11-28T06:00:00.000Z'); // feed updated fallback
    expect(wide.items.every((i) => i.source === 'My Atom')).toBe(true);
    const narrow = await rssAdapter.fetch(p, { now: NOW, http, windowHours: 7 });
    expect(narrow.items.map((i) => i.title)).toEqual(['Atom entry with markup', 'No dates at all']);
  });

  it('excludes entries with no date anywhere', async () => {
    const http = fakeHttp({ 'https://nodate.example.net/f': fixture('rss-nodate.xml') });
    const r = await rssAdapter.fetch(profileFor('https://nodate.example.net/f'), { now: NOW, http });
    expect(r.items).toEqual([]);
    expect(r.status.state).toBe('ok');
  });

  it('isolates a failing feed: degraded when some fail, failed when all fail', async () => {
    const routes = {
      'https://good.example.com/f': fixture('atom.xml'),
      'https://down.example.com/f': new HttpError('status', 'HTTP 500', 'x', { status: 500 }),
      'https://html.example.com/f': fixture('not-a-feed.html'),
    };
    const mixed = await rssAdapter.fetch(profileFor('https://down.example.com/f', 'https://good.example.com/f', 'https://html.example.com/f'), { now: NOW, http: fakeHttp(routes) });
    expect(mixed.status.state).toBe('degraded');
    expect(mixed.items).toHaveLength(3);
    expect(mixed.status.errors).toHaveLength(2);
    const all = await rssAdapter.fetch(profileFor('https://down.example.com/f'), { now: NOW, http: fakeHttp(routes) });
    expect(all.status.state).toBe('failed');
    expect(all.items).toEqual([]);
  });

  it('reports ok with no items when no feeds are subscribed', async () => {
    const r = await rssAdapter.fetch(profileFor(), { now: NOW, http: fakeHttp({}) });
    expect(r.status).toEqual({ sourceType: 'rss', state: 'ok', itemCount: 0, errors: [] });
  });
});
