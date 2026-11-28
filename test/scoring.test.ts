import { describe, it, expect } from 'vitest';
import { loadScoringConfig, validateProfile } from '../src/server/config.ts';
import { scoreItem, rankItems, recencyValue, velocityValue, hasKeyword, compareScored, round4 } from '../src/server/scoring/score.ts';
import { buildReason, formatAge } from '../src/server/scoring/reason.ts';
import type { Item, Profile } from '../src/shared/types.ts';

const cfg = loadScoringConfig('src/server/scoring/scoring.config.json');
const NOW = new Date('2026-11-28T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const profile: Profile = validateProfile({ interests: [{ keyword: 'rust' }, { keyword: 'llm', weight: 1 }], rss: [{ url: 'https://b.example/f', name: 'Fav Blog', weight: 1 }] }).profile;

let n = 0;
const mk = (o: Partial<Item> = {}): Item => {
  const i = ++n;
  const url = `https://site${i}.example/post`;
  return { id: `id${i}`, title: `Post ${i}`, source: 'Blog', sourceType: 'rss', url, canonicalUrl: url, publishedAt: hoursAgo(2), summary: '', signals: {}, sources: [{ sourceType: 'rss', source: 'Blog', url }], ...o };
};

describe('factor functions', () => {
  it('recency halves every 12 hours', () => {
    expect(recencyValue(0, 12)).toBe(1);
    expect(recencyValue(12, 12)).toBe(0.5);
    expect(recencyValue(24, 12)).toBe(0.25);
  });

  it('popularity saturates per source: HN on signals/hour, GitHub on total stars', () => {
    expect(velocityValue({ rate: 0, detail: '', kind: 'none', stars: 0 }, cfg)).toBe(0);
    expect(velocityValue({ rate: 100, detail: '', kind: 'hn', stars: 0 }, cfg)).toBe(1);
    expect(velocityValue({ rate: 10_000, detail: '', kind: 'hn', stars: 0 }, cfg)).toBe(1);
    expect(velocityValue({ rate: 9, detail: '', kind: 'hn', stars: 0 }, cfg)).toBeGreaterThan(0.4);
    expect(velocityValue({ rate: 9, detail: '', kind: 'hn', stars: 0 }, cfg)).toBeLessThan(0.6);
    expect(velocityValue({ rate: 0, detail: '', kind: 'github', stars: 20000 }, cfg)).toBe(1);
    expect(velocityValue({ rate: 0, detail: '', kind: 'github', stars: 0 }, cfg)).toBe(0);
  });

  it('GitHub popularity differentiates star counts instead of saturating at 100 stars', () => {
    const at = (stars: number) =>
      scoreItem(mk({ title: 'Repo', sourceType: 'github', publishedAt: hoursAgo(0.5), signals: { stars } }), profile, cfg, NOW).breakdown.find(
        (f) => f.name === 'velocity',
      )!;
    const low = at(150);
    const high = at(11000);
    expect(low.value).toBeGreaterThan(0);
    expect(low.value).toBeLessThan(high.value);
    expect(high.value).toBeLessThan(1);
    expect(high.raw).toBe(11000);
    expect(low.detail).toBe('150 total stars, age 0.5h');
  });

  it('matches keywords as whole words, case-insensitively', () => {
    expect(hasKeyword('Learning RUST today', 'rust')).toBe(true);
    expect(hasKeyword('Trustworthy systems', 'rust')).toBe(false);
    expect(hasKeyword('c++ templates', 'c++')).toBe(true);
    expect(hasKeyword('rust-lang news', 'rust')).toBe(true);
  });
});

describe('scoreItem', () => {
  it('computes the documented formula', () => {
    // age 12h -> recency 0.5; weight rss 0.7; interest: "rust" in title -> 1/2 = 0.5; HN 100 pts + 50 comments at 12h -> rate 16.67
    const item = mk({ title: 'Rust news', publishedAt: hoursAgo(12), signals: { points: 100, comments: 50 } });
    const r = scoreItem(item, profile, cfg, NOW);
    const rate = (100 + 2 * 50) / 12;
    const vel = Math.log10(1 + rate) / Math.log10(101);
    const expected = 0.35 * 0.5 + 0.15 * 0.7 + 0.3 * 0.5 + 0.2 * vel;
    expect(r.score).toBe(round4(expected));
    expect(r.matchedInterests).toEqual(['rust']);
    expect(r.breakdown.map((f) => f.name)).toEqual(['recency', 'interest', 'velocity', 'sourceWeight']);
  });

  it('velocity detail names the raw signal, never a fabricated per-hour rate', () => {
    // A young GitHub item: the rate equals the raw star count (age floored at 1h),
    // so the detail must say "total stars", not "signals/hour".
    const gh = scoreItem(
      mk({ title: 'Repo', sourceType: 'github', publishedAt: hoursAgo(0.3586), signals: { stars: 11067 } }),
      profile, cfg, NOW,
    ).breakdown.find((f) => f.name === 'velocity')!;
    expect(gh.detail).toBe('11067 total stars, age 0.3586h');
    expect(gh.detail).not.toContain('signals/hour');
    const hn = scoreItem(
      mk({ title: 'Post', publishedAt: hoursAgo(12), signals: { points: 100, comments: 50 } }),
      profile, cfg, NOW,
    ).breakdown.find((f) => f.name === 'velocity')!;
    expect(hn.detail).toBe('100 points, 50 comments, age 12h');
  });

  it('stores a breakdown whose contributions sum to the score (within rounding)', () => {
    const r = scoreItem(mk({ title: 'LLM and Rust', summary: '', signals: { stars: 500 } }), profile, cfg, NOW);
    const sum = r.breakdown.reduce((s, f) => s + f.contribution, 0);
    expect(Math.abs(sum - r.score)).toBeLessThan(1e-4);
    for (const f of r.breakdown) {
      expect(f.value).toBeGreaterThanOrEqual(0);
      expect(f.value).toBeLessThanOrEqual(1);
      expect(f.contribution).toBe(Math.round(f.value * f.weight * 1e6) / 1e6);
    }
  });

  it('counts summary-only matches at half weight and saturates interest at 1', () => {
    const a = scoreItem(mk({ summary: 'about rust' }), profile, cfg, NOW).breakdown.find((f) => f.name === 'interest')!;
    expect(a.value).toBe(0.25);
    const b = scoreItem(mk({ title: 'rust llm' }), profile, cfg, NOW).breakdown.find((f) => f.name === 'interest')!;
    expect(b.value).toBe(1);
  });

  it('uses per-feed weight and the best weight among merged sources', () => {
    const fav = scoreItem(mk({ source: 'Fav Blog', sources: [{ sourceType: 'rss', source: 'Fav Blog', url: 'https://x.example' }] }), profile, cfg, NOW);
    expect(fav.breakdown.find((f) => f.name === 'sourceWeight')!.value).toBe(1);
    const merged = scoreItem(mk({ sources: [{ sourceType: 'rss', source: 'Blog', url: 'u' }, { sourceType: 'github', source: 'GH', url: 'u2' }] }), profile, cfg, NOW);
    expect(merged.breakdown.find((f) => f.name === 'sourceWeight')!.value).toBe(0.8);
  });

  it('never goes negative for future-dated items within skew', () => {
    const r = scoreItem(mk({ publishedAt: hoursAgo(-0.5) }), profile, cfg, NOW);
    expect(r.breakdown[0]!.value).toBe(1);
  });
});

describe('ranking determinism', () => {
  const pool = (): Item[] => [
    mk({ title: 'Rust 2.0', publishedAt: hoursAgo(1), signals: { points: 200, comments: 180 } }),
    mk({ title: 'Plain post', publishedAt: hoursAgo(3) }),
    mk({ title: 'LLM release', publishedAt: hoursAgo(5), sourceType: 'github', sources: [{ sourceType: 'github', source: 'GH', url: 'u' }], signals: { stars: 900 } }),
    mk({ title: 'Older', publishedAt: hoursAgo(30) }),
    mk({ title: 'Too old', publishedAt: hoursAgo(60) }),
    mk({ title: 'Another', publishedAt: hoursAgo(8), summary: 'rust inside' }),
    mk({ title: 'Seventh', publishedAt: hoursAgo(9) }),
  ];

  it('drops items outside the window, ranks 1..n and returns the top 5 ids', () => {
    const r = rankItems(pool(), profile, cfg, NOW);
    expect(r.items.map((i) => i.title)).not.toContain('Too old');
    expect(r.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.top).toEqual(r.items.slice(0, 5).map((i) => i.id));
    expect(r.items[0]!.title).toBe('Rust 2.0');
    for (let i = 1; i < r.items.length; i++) expect(r.items[i - 1]!.score).toBeGreaterThanOrEqual(r.items[i]!.score);
  });

  it('gives identical output on repeated runs and for shuffled/reversed input', () => {
    const items = pool();
    const a = JSON.stringify(rankItems(items, profile, cfg, NOW));
    expect(JSON.stringify(rankItems(items, profile, cfg, NOW))).toBe(a);
    expect(JSON.stringify(rankItems([...items].reverse(), profile, cfg, NOW))).toBe(a);
    const shuffled = [items[3]!, items[0]!, items[5]!, items[1]!, items[6]!, items[2]!, items[4]!];
    expect(JSON.stringify(rankItems(shuffled, profile, cfg, NOW))).toBe(a);
  });

  it('breaks score ties by publishedAt desc, then canonicalUrl asc', () => {
    const x = { score: 0.5, publishedAt: '2026-11-28T10:00:00.000Z', canonicalUrl: 'https://b.example/' };
    expect(compareScored(x, { ...x, publishedAt: '2026-11-28T09:00:00.000Z' })).toBeLessThan(0); // newer first
    expect(compareScored(x, { ...x, canonicalUrl: 'https://c.example/' })).toBeLessThan(0);
    expect(compareScored({ ...x, canonicalUrl: 'https://B.example/' }, x)).toBeLessThan(0); // code-unit order: uppercase first
    expect(compareScored(x, { ...x })).toBe(0);
    const a = mk({ publishedAt: hoursAgo(2), canonicalUrl: 'https://zzz.example/' });
    const b = mk({ publishedAt: hoursAgo(2), canonicalUrl: 'https://aaa.example/' });
    const r = rankItems([a, b], profile, cfg, NOW);
    expect(r.items[0]!.score).toBe(r.items[1]!.score);
    expect(r.items.map((i) => i.canonicalUrl)).toEqual(['https://aaa.example/', 'https://zzz.example/']);
  });

  it('same inputs but a different `now` change recency, not the formula version', () => {
    const items = pool();
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(rankItems(items, profile, cfg, later).items[0]!.score).not.toBe(rankItems(items, profile, cfg, NOW).items[0]!.score);
  });
});

describe('reasons', () => {
  const at = (it: Item) => rankItems([it], profile, cfg, NOW).items[0]!;

  it('renders the spec example shape for an HN story matching an interest', () => {
    const r = at(mk({ title: 'Show HN: tiny Rust server', source: 'Hacker News', sourceType: 'hn', publishedAt: hoursAgo(2), signals: { points: 300, comments: 180 } }));
    expect(r.reason).toBe('Published 2h ago, matches your interest in rust, 180 HN comments');
  });

  it('reasons are stable snapshots', () => {
    expect(at(mk({ title: 'Plain', publishedAt: hoursAgo(0.5) })).reason).toBe('Published 30m ago, from Blog');
    expect(at(mk({ title: 'Plain', publishedAt: hoursAgo(30) })).reason).toBe('Published 30h ago, from Blog');
    expect(at(mk({ title: 'Plain', publishedAt: hoursAgo(47) })).reason).toBe('Published 47h ago, from Blog');
    expect(at(mk({ title: 'llm and rust', publishedAt: hoursAgo(1) })).reason).toBe('Published 1h ago, matches your interest in rust, llm, from Blog');
    expect(at(mk({ title: 'Repo', sourceType: 'github', source: 'GitHub trending: llm', sources: [{ sourceType: 'github', source: 'GitHub trending: llm', url: 'u' }], publishedAt: hoursAgo(4), signals: { stars: 1 } })).reason).toBe('Published 4h ago, 1 star, from GitHub trending: llm');
    expect(at(mk({ title: 'Pts', source: 'Hacker News', sourceType: 'hn', publishedAt: hoursAgo(1), signals: { points: 40, comments: 0 } })).reason).toBe('Published 1h ago, 40 HN points, from Hacker News');
  });

  it('every ranked item has a non-empty reason that mentions recency and source when nothing else applies', () => {
    for (const i of rankItems(
      [mk(), mk({ title: 'rust' }), mk({ signals: { stars: 5 } })],
      profile,
      cfg,
      NOW,
    ).items) {
      expect(i.reason.length).toBeGreaterThan(10);
    }
    expect(at(mk()).reason).toMatch(/^Published .* from Blog$/);
  });

  it('is derived from the breakdown only: same input twice gives the same text', () => {
    const item = mk({ title: 'Rust', signals: { comments: 3 } });
    const r = at(item);
    expect(buildReason(r)).toBe(r.reason);
    expect(buildReason({ ...r })).toBe(r.reason);
  });

  it('formats ages', () => {
    expect(formatAge(0)).toBe('just now');
    expect(formatAge(0.25)).toBe('15m ago');
    expect(formatAge(2)).toBe('2h ago');
    expect(formatAge(72)).toBe('3d ago');
  });
});
