import { HttpError } from '../http.ts';
import type { Profile, RawItem } from '../../shared/types.ts';
import { parseFeed, truncate } from './feed.ts';
import { DEFAULT_WINDOW_HOURS, errMsg, inWindow, stateFrom } from './types.ts';
import type { SourceAdapter, SourceContext, SourceResult } from './types.ts';

const SEARCH_BASE = 'https://api.github.com/search/repositories';
const PER_TOPIC = 10;
const CREATED_WITHIN_DAYS = 30;
const SUMMARY_MAX = 500;

/** GitHub throttling: HTTP 429, or 403 with an exhausted quota or a Retry-After header (secondary limit). */
export function isGithubRateLimit(e: unknown): boolean {
  if (!(e instanceof HttpError)) return false;
  if (e.kind === 'rate_limited' || e.status === 429) return true;
  return e.status === 403 && (e.headers['x-ratelimit-remaining'] === '0' || e.headers['retry-after'] !== undefined);
}

const day = (d: Date) => d.toISOString().slice(0, 10);

interface SearchRepo {
  full_name?: unknown;
  html_url?: unknown;
  description?: unknown;
  language?: unknown;
  stargazers_count?: unknown;
  pushed_at?: unknown;
  created_at?: unknown;
  owner?: { login?: unknown };
}

export function parseSearchResponse(text: string): SearchRepo[] {
  const data = JSON.parse(text) as { items?: unknown };
  if (!data || !Array.isArray(data.items)) throw new Error('Unexpected GitHub search response');
  return data.items as SearchRepo[];
}

export const githubAdapter: SourceAdapter = {
  type: 'github',
  async fetch(profile: Profile, ctx: SourceContext): Promise<SourceResult> {
    const items: RawItem[] = [];
    const errors: string[] = [];
    let attempted = 0;
    let failed = 0;
    let rateLimited = false;
    const windowHours = ctx.windowHours ?? DEFAULT_WINDOW_HOURS;

    // 1. Releases via the public Atom feed (no API, no auth).
    for (const repo of profile.github.repos) {
      if (rateLimited) break;
      attempted++;
      const url = `https://github.com/${repo}/releases.atom`;
      try {
        const res = await ctx.http(url, { headers: { accept: 'application/atom+xml, application/xml;q=0.9, */*;q=0.5' } });
        const feed = parseFeed(res.text);
        for (const e of feed.entries) {
          const published = e.published ?? e.updated ?? feed.updated;
          if (!published || !e.link || !e.title || !inWindow(published, ctx)) continue;
          items.push({
            title: `${repo}: ${e.title}`,
            source: `GitHub releases: ${repo}`,
            sourceType: 'github',
            url: e.link,
            publishedAt: published,
            ...(e.author ? { author: e.author } : {}),
            summary: truncate(e.summary, SUMMARY_MAX),
            signals: {},
          });
        }
      } catch (e) {
        failed++;
        errors.push(`${url}: ${errMsg(e)}`);
        if (isGithubRateLimit(e)) rateLimited = true;
      }
    }

    // 2. Trending-style repos via the unauthenticated search API: recently created, recently pushed, most starred.
    const seen = new Set<string>();
    for (const topic of profile.github.topics) {
      if (rateLimited) break;
      attempted++;
      const q = `topic:${topic} created:>${day(new Date(ctx.now.getTime() - CREATED_WITHIN_DAYS * 86_400_000))} pushed:>${day(new Date(ctx.now.getTime() - windowHours * 3_600_000))}`;
      const url = `${SEARCH_BASE}?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${PER_TOPIC}`;
      try {
        const res = await ctx.http(url, { headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
        for (const r of parseSearchResponse(res.text)) {
          const name = typeof r.full_name === 'string' ? r.full_name : '';
          const link = typeof r.html_url === 'string' ? r.html_url : '';
          const published = typeof r.pushed_at === 'string' ? r.pushed_at : typeof r.created_at === 'string' ? r.created_at : '';
          if (!name || !link.startsWith('https://github.com/') || !published || Number.isNaN(Date.parse(published))) continue;
          const iso = new Date(published).toISOString();
          if (seen.has(name) || !inWindow(iso, ctx)) continue;
          seen.add(name);
          const stars = typeof r.stargazers_count === 'number' ? r.stargazers_count : 0;
          const bits = [typeof r.description === 'string' ? r.description : '', typeof r.language === 'string' ? `Language: ${r.language}.` : ''];
          const owner = typeof r.owner?.login === 'string' ? r.owner.login : undefined;
          items.push({
            title: name,
            source: `GitHub trending: ${topic}`,
            sourceType: 'github',
            url: link,
            publishedAt: iso,
            ...(owner ? { author: owner } : {}),
            summary: truncate(bits.filter(Boolean).join(' '), SUMMARY_MAX),
            signals: { stars },
          });
        }
      } catch (e) {
        failed++;
        errors.push(`topic ${topic}: ${errMsg(e)}`);
        if (isGithubRateLimit(e)) rateLimited = true;
      }
    }

    if (rateLimited) errors.push('GitHub rate limit reached: remaining GitHub requests skipped for this run');
    return {
      items,
      status: { sourceType: 'github', state: rateLimited ? 'degraded' : stateFrom(attempted, failed), itemCount: items.length, errors },
    };
  },
};
