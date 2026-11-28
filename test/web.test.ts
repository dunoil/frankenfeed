import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { bannersFor, breakdownRows, hostOf, isBrief, otherTheme, refreshErrorMessage, relativeTime, resolveTheme, safeHttpUrl, statusLine, THEME_KEY, topItems } from '../src/web/view.ts';
import type { Brief, ScoredItem } from '../src/shared/types.ts';

const item = (o: Partial<ScoredItem> = {}): ScoredItem => ({
  id: 'a1', rank: 1, score: 0.5, reason: 'Published 2h ago, from S', matchedInterests: [], title: 'T', source: 'S', sourceType: 'rss', url: 'https://x.example/a', canonicalUrl: 'https://x.example/a',
  publishedAt: '2026-11-28T10:00:00.000Z', summary: '', signals: {}, sources: [],
  breakdown: [
    { name: 'recency', raw: 2, value: 0.8909, weight: 0.35, contribution: 0.311815, detail: 'age 2h, half-life 12h' },
    { name: 'interest', raw: 0, value: 0, weight: 0.3, contribution: 0, detail: 'no interest matched' },
    { name: 'velocity', raw: 0, value: 0, weight: 0.2, contribution: 0, detail: 'no popularity signals' },
    { name: 'sourceWeight', raw: 0.7, value: 0.7, weight: 0.15, contribution: 0.105, detail: 'weight 0.7' },
  ],
  ...o,
});
const brief = (o: Partial<Brief> = {}): Brief => ({ date: '2026-11-28', generatedAt: '2026-11-28T12:00:00.000Z', formulaVersion: '1.0.0', stale: false, statuses: [{ sourceType: 'rss', state: 'ok', itemCount: 1, errors: [] }], top: ['a1'], items: [item()], ...o });

describe('view helpers', () => {
  it('resolves the theme: saved choice wins, otherwise the OS preference', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme('garbage', false)).toBe('light');
    expect(otherTheme('dark')).toBe('light');
  });

  it('theme-init.js uses the same storage key and only accepts light or dark', () => {
    const js = readFileSync('src/web/public/theme-init.js', 'utf8');
    expect(js).toContain(`'${THEME_KEY}'`);
    expect(js).toContain("'light'");
    expect(js).toContain("'dark'");
  });

  it('only allows http(s) links', () => {
    expect(safeHttpUrl('https://a.example/x')).toBe('https://a.example/x');
    expect(safeHttpUrl('http://a.example')).toBe('http://a.example/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'vbscript:x', 'file:///etc/passwd', 'not a url', '', undefined]) expect(safeHttpUrl(bad)).toBeNull();
    expect(hostOf('https://www.example.com/a')).toBe('example.com');
  });

  it('formats relative times', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(relativeTime('2026-11-28T11:59:40Z', now)).toBe('just now');
    expect(relativeTime('2026-11-28T11:30:00Z', now)).toBe('30m ago');
    expect(relativeTime('2026-11-28T10:00:00Z', now)).toBe('2h ago');
    expect(relativeTime('2026-11-25T12:00:00Z', now)).toBe('3d ago');
  });

  it('picks the top items in order and tolerates missing ids', () => {
    const b = brief({ top: ['b2', 'zz', 'a1'], items: [item(), item({ id: 'b2', rank: 2 })] });
    expect(topItems(b).map((i) => i.id)).toEqual(['b2', 'a1']);
  });

  it('builds breakdown rows with formatted numbers', () => {
    const rows = breakdownRows(item());
    expect(rows[0]).toEqual({ factor: 'Recency', detail: 'age 2h, half-life 12h', value: '0.891', weight: '0.35', points: '0.312' });
    expect(rows.map((r) => r.factor)).toEqual(['Recency', 'Interest match', 'Popularity', 'Source weight']);
  });

  it('shows stale, empty, failed and degraded banners', () => {
    expect(bannersFor(brief())).toEqual([]);
    expect(bannersFor(brief({ stale: true, date: '2026-11-27' }))[0]).toMatchObject({ kind: 'stale' });
    expect(bannersFor(brief({ stale: true, date: '2026-11-27' }))[0]!.text).toContain('2026-11-27');
    expect(bannersFor(brief({ items: [], top: [] }))[0]!.kind).toBe('empty');
    const failed = brief({ items: [], top: [], statuses: [{ sourceType: 'rss', state: 'failed', itemCount: 0, errors: ['x'] }] });
    expect(bannersFor(failed).map((b) => b.kind)).toEqual(['failed']);
    const mixed = bannersFor(brief({ statuses: [{ sourceType: 'rss', state: 'ok', itemCount: 1, errors: [] }, { sourceType: 'github', state: 'degraded', itemCount: 0, errors: [] }, { sourceType: 'youtube', state: 'failed', itemCount: 0, errors: [] }] }));
    expect(mixed).toHaveLength(1);
    expect(mixed[0]!.text).toContain('GitHub (degraded), YouTube (failed)');
  });

  it('describes sources and refresh errors', () => {
    expect(statusLine({ sourceType: 'hn', state: 'ok', itemCount: 1, errors: [] })).toBe('Hacker News: ok, 1 item');
    expect(refreshErrorMessage(429, 300)).toContain('5 minutes');
    expect(refreshErrorMessage(429, 30)).toContain('1 minute.');
    expect(refreshErrorMessage(500, null)).toContain('Refresh failed');
  });

  it('validates API responses', () => {
    expect(isBrief(brief())).toBe(true);
    expect(isBrief({ items: [] })).toBe(false);
    expect(isBrief(null)).toBe(false);
  });
});

describe('frontend safety rules', () => {
  const files = readdirSync('src/web').filter((f) => f.endsWith('.ts'));
  it('never uses innerHTML-style sinks, eval or inline handlers', () => {
    expect(files.length).toBeGreaterThan(2);
    for (const f of files) {
      const src = readFileSync(`src/web/${f}`, 'utf8');
      for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'dangerouslySet']) expect(src.includes(bad)).toBe(false);
    }
    const html = readFileSync('src/web/index.html', 'utf8');
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i); // no inline scripts (CSP script-src 'self')
  });
});

// ---- contrast (WCAG 2.x) for both themes ----
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
function vars(css: string, selectorStart: string): Record<string, string> {
  const start = css.indexOf(selectorStart);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map((m) => [m[1]!, m[2]!]));
}

describe('theme contrast', () => {
  const css = readFileSync('src/web/styles.css', 'utf8');
  const themes: Record<string, Record<string, string>> = {
    'light (default)': vars(css, ':root {'),
    'dark (OS preference)': vars(css, ":root:not([data-theme='light']) {"),
    'dark (chosen)': vars(css, ":root[data-theme='dark'] {"),
  };
  for (const [name, t] of Object.entries(themes)) {
    it(`${name}: text pairs meet WCAG AA (4.5:1)`, () => {
      expect(Object.keys(t).length).toBeGreaterThanOrEqual(15);
      const pairs: [string, string][] = [
        ['fg', 'bg'], ['fg', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['link', 'bg'], ['link', 'surface'],
        ['accent-fg', 'accent'], ['ok', 'bg'], ['warn', 'bg'], ['bad', 'bg'], ['ok', 'surface'], ['warn', 'surface'], ['bad', 'surface'],
        ['banner-fg', 'banner-bg'], ['badge-fg', 'badge-bg'],
        ['badge-rss-fg', 'badge-rss-bg'], ['badge-github-fg', 'badge-github-bg'],
        ['badge-youtube-fg', 'badge-youtube-bg'], ['badge-hn-fg', 'badge-hn-bg'],
      ];
      for (const [f, b] of pairs) {
        expect(t[f]).toBeDefined();
        expect(t[b]).toBeDefined();
        const r = ratio(t[f]!, t[b]!);
        expect(r).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it('the two dark definitions are identical', () => {
    expect(themes['dark (OS preference)']).toEqual(themes['dark (chosen)']);
  });
});

// ---- render.ts against a minimal fake DOM ----
import { installFakeDom } from './fakedom.ts';
import type { FakeNode } from './fakedom.ts';

describe('rendering', () => {
  installFakeDom();
  const now = new Date('2026-11-28T12:00:00Z');
  const hostile = item({
    id: 'h1',
    title: '<img src=x onerror=alert(1)> & friends',
    reason: '<script>alert(1)</script> reason',
    summary: '<b>bold</b> summary',
    source: '<i>src</i>',
    url: 'javascript:alert(1)',
    signals: { discussionUrl: 'data:text/html,evil' },
  });

  it('renders feed text as text and refuses non-http links', async () => {
    const { renderItem } = await import('../src/web/render.ts');
    const li = renderItem(hostile, now, { summary: true }) as unknown as FakeNode;
    expect(li.textContent).toContain('<img src=x onerror=alert(1)> & friends');
    expect(li.textContent).toContain('<script>alert(1)</script> reason');
    expect(li.find('a')).toHaveLength(0); // javascript: and data: URLs are not turned into links
    expect(li.find('img')).toHaveLength(0);
    expect(li.find('script')).toHaveLength(0);
  });

  it('renders each card with rank, reason, source, a safe original link and a breakdown table', async () => {
    const { renderItem } = await import('../src/web/render.ts');
    const good = item({ id: 'g1', rank: 3, title: 'Real post', url: 'https://www.example.com/post', signals: { discussionUrl: 'https://news.ycombinator.com/item?id=1' } });
    const li = renderItem(good, now, { summary: false }) as unknown as FakeNode;
    const links = li.find('a');
    expect(links.map((a) => a.attrs.href)).toEqual(['https://www.example.com/post', 'https://news.ycombinator.com/item?id=1']);
    for (const a of links) {
      expect(a.attrs.target).toBe('_blank');
      expect(a.attrs.rel).toBe('noopener noreferrer');
    }
    expect(li.textContent).toContain('#3');
    expect(li.textContent).toContain('0.50'); // the numeric score sits next to the rank, not only inside the breakdown
    expect(li.textContent).toContain('Why it ranks: Published 2h ago, from S');
    expect(li.textContent).toContain('example.com');
    expect(li.find('table')).toHaveLength(1);
    expect(li.find('tr')).toHaveLength(6); // header + 4 factors + total
    expect(li.find('details')).toHaveLength(1);
  });

  it('renders the top 5 section and builds the full list lazily on first open', async () => {
    const { renderTop, renderFullList } = await import('../src/web/render.ts');
    const items = [1, 2, 3, 4, 5, 6, 7].map((n) => item({ id: `i${n}`, rank: n, title: `Item ${n}` }));
    const b = brief({ items, top: items.slice(0, 5).map((i) => i.id) });
    const top = renderTop(b, now) as unknown as FakeNode;
    expect(top.find('li').filter((l) => l.attrs.class === 'card')).toHaveLength(5);
    expect(top.textContent).toContain('Top 5 for today');
    const full = renderFullList(b, now) as unknown as FakeNode;
    const details = full.find('details')[0]!;
    expect(full.find('li')).toHaveLength(0); // nothing built before it is opened
    details.open = true;
    details.fire('toggle');
    expect(full.find('li').filter((l) => l.attrs.class === 'card')).toHaveLength(7);
    details.fire('toggle');
    expect(full.find('li').filter((l) => l.attrs.class === 'card')).toHaveLength(7); // built only once
    expect(full.textContent).toContain('Full ranked list (7)');
  });

  it('renders banners and source statuses with errors', async () => {
    const { renderBanners, renderStatuses } = await import('../src/web/render.ts');
    const b = brief({ stale: true, statuses: [{ sourceType: 'github', state: 'degraded', itemCount: 0, errors: ['rate limit <b>hit</b>'] }] });
    const banners = renderBanners(b) as unknown as FakeNode[];
    expect(banners.map((n) => n.attrs.class)).toEqual(['banner banner-stale', 'banner banner-degraded']);
    const st = renderStatuses(b) as unknown as FakeNode;
    expect(st.textContent).toContain('GitHub: degraded, 0 items');
    expect(st.textContent).toContain('rate limit <b>hit</b>');
    expect(st.textContent).toContain('1.0.0');
  });

  it('states the dedupe when fetched items exceed the ranked list', async () => {
    const { renderStatuses } = await import('../src/web/render.ts');
    const b = brief({ statuses: [
      { sourceType: 'rss', state: 'ok', itemCount: 3, errors: [] },
      { sourceType: 'github', state: 'ok', itemCount: 20, errors: [] },
      { sourceType: 'youtube', state: 'ok', itemCount: 1, errors: [] },
      { sourceType: 'hn', state: 'ok', itemCount: 60, errors: [] },
    ] });
    const st = renderStatuses(b) as unknown as FakeNode;
    expect(st.textContent).toContain('84 items fetched; 1 in this brief after removing duplicates and items outside the time window.');
    const noDup = renderStatuses(brief()) as unknown as FakeNode;
    expect(noDup.textContent).not.toContain('after removing duplicates and items outside the time window');
  });
});
