import type { Profile, RawItem } from '../../shared/types.ts';
import { stripHtml, truncate } from './feed.ts';
import { errMsg } from './types.ts';
import type { SourceAdapter, SourceContext, SourceResult } from './types.ts';

const BASE = 'https://hacker-news.firebaseio.com/v0';
const CONCURRENCY = 8;
const SUMMARY_MAX = 500;
const MAX_ERRORS_LISTED = 3;

interface HnItem {
  id?: unknown;
  type?: unknown;
  title?: unknown;
  url?: unknown;
  text?: unknown;
  by?: unknown;
  time?: unknown;
  score?: unknown;
  descendants?: unknown;
  deleted?: unknown;
  dead?: unknown;
}

/** Converts one HN API item into a RawItem, or null when it is not a usable story. */
export function hnItemToRaw(it: HnItem | null): RawItem | null {
  if (!it || it.deleted || it.dead || it.type !== 'story') return null;
  if (typeof it.id !== 'number' || typeof it.title !== 'string' || !it.title.trim() || typeof it.time !== 'number') return null;
  const discussionUrl = `https://news.ycombinator.com/item?id=${it.id}`;
  let url = discussionUrl;
  if (typeof it.url === 'string') {
    try {
      const u = new URL(it.url);
      if (u.protocol === 'http:' || u.protocol === 'https:') url = u.toString();
    } catch {
      // keep the discussion URL
    }
  }
  return {
    title: it.title.trim(),
    source: 'Hacker News',
    sourceType: 'hn',
    url,
    publishedAt: new Date(it.time * 1000).toISOString(),
    ...(typeof it.by === 'string' ? { author: it.by } : {}),
    summary: typeof it.text === 'string' ? truncate(stripHtml(it.text), SUMMARY_MAX) : '',
    signals: {
      points: typeof it.score === 'number' ? it.score : 0,
      comments: typeof it.descendants === 'number' ? it.descendants : 0,
      discussionUrl,
    },
  };
}

export const hackerNewsAdapter: SourceAdapter = {
  type: 'hn',
  async fetch(profile: Profile, ctx: SourceContext): Promise<SourceResult> {
    if (!profile.hn.enabled) return { items: [], status: { sourceType: 'hn', state: 'ok', itemCount: 0, errors: [] } };

    let ids: number[];
    try {
      const raw = JSON.parse((await ctx.http(`${BASE}/topstories.json`)).text) as unknown;
      if (!Array.isArray(raw)) throw new Error('Unexpected topstories response');
      ids = raw.filter((x): x is number => Number.isInteger(x)).slice(0, profile.hn.limit);
    } catch (e) {
      return { items: [], status: { sourceType: 'hn', state: 'failed', itemCount: 0, errors: [`topstories: ${errMsg(e)}`] } };
    }

    // Fetch details with bounded concurrency; results keep the top-stories order.
    const results: (RawItem | null)[] = new Array(ids.length).fill(null);
    const errors: string[] = [];
    let failed = 0;
    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= ids.length) return;
        try {
          const text = (await ctx.http(`${BASE}/item/${ids[i]}.json`)).text;
          results[i] = hnItemToRaw(JSON.parse(text) as HnItem | null);
        } catch (e) {
          failed++;
          errors.push(`item ${ids[i]}: ${errMsg(e)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));

    const items = results.filter((r): r is RawItem => r !== null);
    const listed = errors.sort().slice(0, MAX_ERRORS_LISTED);
    if (errors.length > MAX_ERRORS_LISTED) listed.push(`...and ${errors.length - MAX_ERRORS_LISTED} more item errors`);
    const state = ids.length > 0 && failed >= ids.length ? 'failed' : failed > 0 ? 'degraded' : 'ok';
    return { items, status: { sourceType: 'hn', state, itemCount: items.length, errors: listed } };
  },
};
