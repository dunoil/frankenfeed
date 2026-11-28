import type { Profile, RawItem } from '../../shared/types.ts';
import { parseFeed, truncate } from './feed.ts';
import { errMsg, inWindow, stateFrom } from './types.ts';
import type { SourceAdapter, SourceContext, SourceResult } from './types.ts';

const SUMMARY_MAX = 500;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const rssAdapter: SourceAdapter = {
  type: 'rss',
  async fetch(profile: Profile, ctx: SourceContext): Promise<SourceResult> {
    const items: RawItem[] = [];
    const errors: string[] = [];
    let failed = 0;

    for (const sub of profile.rss) {
      try {
        const res = await ctx.http(sub.url, {
          userSupplied: true,
          headers: { accept: 'application/atom+xml, application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5' },
        });
        const feed = parseFeed(res.text);
        const source = sub.name ?? (feed.title || hostOf(sub.url));
        for (const e of feed.entries) {
          // Date fallback (R2.2): entry date, then feed date, else exclude.
          const published = e.published ?? e.updated ?? feed.updated;
          if (!published || !e.title || !e.link) continue;
          let url: string;
          try {
            const u = new URL(e.link, res.url);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
            url = u.toString();
          } catch {
            continue;
          }
          if (!inWindow(published, ctx)) continue;
          items.push({
            title: e.title,
            source,
            sourceType: 'rss',
            url,
            publishedAt: published,
            ...(e.author ? { author: e.author } : {}),
            summary: truncate(e.summary, SUMMARY_MAX),
            signals: {},
          });
        }
      } catch (e) {
        failed++;
        errors.push(`${sub.url}: ${errMsg(e)}`);
      }
    }

    return {
      items,
      status: { sourceType: 'rss', state: stateFrom(profile.rss.length, failed), itemCount: items.length, errors },
    };
  },
};
