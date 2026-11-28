import type { Brief, Profile, RawItem, SourceStatus, SourceType } from '../shared/types.ts';
import type { ScoringConfig } from './config.ts';
import type { Http } from './http.ts';
import type { BriefCache } from './cache.ts';
import { normalizeItems } from './normalize.ts';
import { rankItems } from './scoring/score.ts';
import { githubAdapter } from './sources/github.ts';
import { hackerNewsAdapter } from './sources/hackernews.ts';
import { rssAdapter } from './sources/rss.ts';
import { youtubeAdapter } from './sources/youtube.ts';
import type { SourceAdapter } from './sources/types.ts';

export const SOURCE_ORDER: SourceType[] = ['rss', 'github', 'youtube', 'hn'];
export const defaultAdapters: SourceAdapter[] = [rssAdapter, githubAdapter, youtubeAdapter, hackerNewsAdapter];

export interface BriefDeps {
  http: Http;
  scoring: ScoringConfig;
  /** Injected clock: read once per build and used for scoring and the cache date. */
  now: () => Date;
  adapters?: SourceAdapter[];
}

export const utcDate = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Builds a brief: runs every adapter in isolation (Promise.allSettled), normalizes, dedupes, scores and ranks.
 * An adapter that throws or rejects becomes a `failed` status; it never fails the brief (R7.2, R7.3).
 */
export async function buildBrief(profile: Profile, deps: BriefDeps): Promise<Brief> {
  const now = deps.now();
  const adapters = deps.adapters ?? defaultAdapters;
  const ctx = { now, http: deps.http, windowHours: deps.scoring.windowHours };

  const settled = await Promise.allSettled(adapters.map((a) => a.fetch(profile, ctx)));
  const raw: RawItem[] = [];
  const statuses: SourceStatus[] = [];
  settled.forEach((r, i) => {
    const type = adapters[i]!.type;
    if (r.status === 'fulfilled') {
      raw.push(...r.value.items);
      statuses.push({ ...r.value.status, sourceType: type, itemCount: r.value.items.length });
    } else {
      const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
      statuses.push({ sourceType: type, state: 'failed', itemCount: 0, errors: [`adapter crashed: ${msg}`] });
    }
  });
  statuses.sort((a, b) => SOURCE_ORDER.indexOf(a.sourceType) - SOURCE_ORDER.indexOf(b.sourceType));

  const weights = { ...deps.scoring.defaultSourceWeights, ...(profile.sourceWeights ?? {}) } as Record<SourceType, number>;
  const ranked = rankItems(normalizeItems(raw, weights), profile, deps.scoring, now);
  return {
    date: utcDate(now),
    generatedAt: now.toISOString(),
    formulaVersion: deps.scoring.formulaVersion,
    stale: false,
    statuses,
    top: ranked.top,
    items: ranked.items,
  };
}

export const allSourcesFailed = (b: Brief): boolean => b.statuses.length > 0 && b.statuses.every((s) => s.state === 'failed');

export interface BriefService {
  /** Serves today's cached brief, or builds one. `force` rebuilds even if today's brief is cached. */
  getBrief(profile: Profile, opts?: { force?: boolean }): Promise<Brief>;
}

/**
 * Serve-today logic with caching (R11):
 *  - cached brief for today's UTC date -> served as is, sources are not fetched;
 *  - otherwise build; on success replace the cache atomically;
 *  - if every source failed, keep the previous cached brief and serve it marked `stale` (R7.4, R11.5);
 *    with no previous brief, return the (empty) failed brief without caching it so the next call retries.
 * Concurrent calls share one in-flight build.
 */
export function createBriefService(deps: BriefDeps, cache: BriefCache): BriefService {
  let inflight: Promise<Brief> | null = null;
  return {
    async getBrief(profile, opts = {}) {
      if (!opts.force) {
        const today = cache.read(utcDate(deps.now()));
        if (today) return today;
      }
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const built = await buildBrief(profile, deps);
          if (allSourcesFailed(built)) {
            const previous = cache.latest();
            return previous ? { ...previous, stale: true } : built;
          }
          cache.write(built);
          return built;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
  };
}
