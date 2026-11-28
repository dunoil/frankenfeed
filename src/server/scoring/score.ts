import type { FactorName, Item, Profile, ScoreFactor, ScoredItem, SourceType } from '../../shared/types.ts';
import type { ScoringConfig } from '../config.ts';
import { buildReason } from './reason.ts';

/**
 * Scoring formula (version in scoring.config.json, currently 1.1.0). Every function here is pure:
 * no clock, no randomness, no I/O. `now` is always passed in.
 *
 *   score = round4( wR*recency + wS*sourceWeight + wI*interest + wV*velocity )
 *   recency      = 0.5 ^ (ageHours / halfLifeHours)
 *   sourceWeight = highest weight among the item's sources, in [0,1]
 *   interest     = min(1, sum(keywordWeight * (1 if in title, else summaryMatchFactor if in summary)) / saturation)
 *   velocity     = Popularity, the factor shown in the UI. Two measures, one
 *                  log scale each, so the factor still discriminates instead
 *                  of saturating at 1.0 for every trending item:
 *                  HN:     min(1, log10(1 + rate) / log10(1 + saturationRatePerHour)),
 *                          rate = (points + hnCommentWeight*comments) / ageH
 *                  GitHub: min(1, log10(1 + stars) / log10(1 + githubSaturationStars)),
 *                          stars = total stars (a young repo's stars/hour
 *                          equals its star count, so a per-hour rate cannot
 *                          tell trending repos apart)
 *                  ageH = max(ageHours, 1); others: 0
 * Changed 29 Nov 2026 (formula 1.1.0, pre-submission QA): GitHub used to
 * share the HN per-hour saturation (cap 100), so any repo with 100+ stars
 * scored the full 0.20 and the top of the live brief was a GitHub list.
 */

export const FACTOR_ORDER: FactorName[] = ['recency', 'interest', 'velocity', 'sourceWeight'];
export const TOP_COUNT = 5;

const HOUR_MS = 3_600_000;
export const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function ageHours(item: Pick<Item, 'publishedAt'>, now: Date): number {
  return Math.max(0, (now.getTime() - Date.parse(item.publishedAt)) / HOUR_MS);
}

export function recencyValue(age: number, halfLifeHours: number): number {
  return 0.5 ** (age / halfLifeHours);
}

/** Weight for one source: per-feed weight (RSS, matched by name), then profile type weight, then config default. */
export function sourceWeightOf(ref: { sourceType: SourceType; source: string }, profile: Profile, cfg: ScoringConfig): number {
  if (ref.sourceType === 'rss') {
    const sub = profile.rss.find((s) => s.name !== undefined && s.name === ref.source);
    if (sub?.weight !== undefined) return clamp01(sub.weight);
  }
  return clamp01(profile.sourceWeights?.[ref.sourceType] ?? cfg.defaultSourceWeights[ref.sourceType]);
}

export function itemSourceWeight(item: Item, profile: Profile, cfg: ScoringConfig): number {
  const refs = item.sources.length ? item.sources : [{ sourceType: item.sourceType, source: item.source }];
  return Math.max(...refs.map((r) => sourceWeightOf(r, profile, cfg)));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-insensitive keyword match. */
export function hasKeyword(text: string, keyword: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(keyword)}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

export function interestMatch(item: Item, profile: Profile, cfg: ScoringConfig): { raw: number; matched: string[] } {
  let raw = 0;
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const k of profile.interests) {
    if (seen.has(k.keyword)) continue;
    seen.add(k.keyword);
    const w = k.weight ?? 1;
    if (hasKeyword(item.title, k.keyword)) raw += w;
    else if (hasKeyword(item.summary, k.keyword)) raw += w * cfg.interest.summaryMatchFactor;
    else continue;
    matched.push(k.keyword);
  }
  return { raw, matched };
}

/**
 * Popularity measure and the honest detail string for it. HN uses signals
 * per hour of age; GitHub uses total stars, because for a young repo the
 * per-hour rate equals the raw star count, which cannot tell trending repos
 * apart. The detail therefore names the raw signal and the age instead of
 * presenting a count as a per-hour discussion rate: "11067 signals/hour"
 * reads as fabricated, while "11067 total stars, age 0.36h" states what the
 * number actually is.
 */
export type VelocityKind = 'hn' | 'github' | 'none';

export interface VelocityInfo {
  /** HN signals per hour, or GitHub stars per hour (age floored at 1h). Kept for the breakdown `raw` of HN items. */
  rate: number;
  detail: string;
  kind: VelocityKind;
  /** Total GitHub stars (0 unless kind is 'github'). */
  stars: number;
}

export function velocityRate(item: Item, age: number, cfg: ScoringConfig): VelocityInfo {
  const ageH = Math.max(age, 1);
  const s = item.signals;
  const hn = ((s.points ?? 0) + cfg.velocity.hnCommentWeight * (s.comments ?? 0)) / ageH;
  const gh = (s.stars ?? 0) / ageH;
  if (hn >= gh && hn > 0) {
    return { rate: hn, detail: `${s.points ?? 0} points, ${s.comments ?? 0} comments, age ${round4(age)}h`, kind: 'hn', stars: 0 };
  }
  if (gh > 0) {
    return { rate: gh, detail: `${s.stars ?? 0} total stars, age ${round4(age)}h`, kind: 'github', stars: s.stars ?? 0 };
  }
  return { rate: 0, detail: 'no popularity signals', kind: 'none', stars: 0 };
}

/**
 * Popularity value in [0,1] from a VelocityInfo. HN saturates on its
 * per-hour rate (cap 100); GitHub saturates on total stars (cap 20000), so
 * a 150-star repo and an 11000-star repo no longer score the same.
 */
export function velocityValue(info: VelocityInfo, cfg: ScoringConfig): number {
  if (info.kind === 'github') return clamp01(Math.log10(1 + info.stars) / Math.log10(1 + cfg.velocity.githubSaturationStars));
  if (info.kind === 'hn') return clamp01(Math.log10(1 + info.rate) / Math.log10(1 + cfg.velocity.saturationRatePerHour));
  return 0;
}

export interface ScoreResult {
  score: number;
  breakdown: ScoreFactor[];
  matchedInterests: string[];
}

export function scoreItem(item: Item, profile: Profile, cfg: ScoringConfig, now: Date): ScoreResult {
  const age = ageHours(item, now);
  const match = interestMatch(item, profile, cfg);
  const vel = velocityRate(item, age, cfg);
  const sw = itemSourceWeight(item, profile, cfg);
  const raws: Record<FactorName, { raw: number; value: number; detail: string }> = {
    recency: { raw: age, value: recencyValue(age, cfg.recencyHalfLifeHours), detail: `age ${round4(age)}h, half-life ${cfg.recencyHalfLifeHours}h` },
    interest: { raw: match.raw, value: clamp01(match.raw / cfg.interest.saturation), detail: match.matched.length ? `matched: ${match.matched.join(', ')}` : 'no interest matched' },
    velocity: { raw: vel.kind === 'github' ? vel.stars : vel.rate, value: velocityValue(vel, cfg), detail: vel.detail },
    sourceWeight: { raw: sw, value: sw, detail: `weight ${sw}` },
  };
  const breakdown = FACTOR_ORDER.map((name): ScoreFactor => {
    const f = raws[name];
    const weight = cfg.weights[name];
    return { name, raw: round6(f.raw), value: round6(f.value), weight, contribution: round6(f.value * weight), detail: f.detail };
  });
  const score = round4(FACTOR_ORDER.reduce((sum, name) => sum + raws[name].value * cfg.weights[name], 0));
  return { score, breakdown, matchedInterests: match.matched };
}

/** Score desc, then publishedAt desc, then canonicalUrl asc (code-unit order). */
export function compareScored(a: Pick<ScoredItem, 'score' | 'publishedAt' | 'canonicalUrl'>, b: Pick<ScoredItem, 'score' | 'publishedAt' | 'canonicalUrl'>): number {
  if (a.score !== b.score) return b.score - a.score;
  const ta = Date.parse(a.publishedAt);
  const tb = Date.parse(b.publishedAt);
  if (ta !== tb) return tb - ta;
  return a.canonicalUrl < b.canonicalUrl ? -1 : a.canonicalUrl > b.canonicalUrl ? 1 : 0;
}

/**
 * Scores and ranks items. Items older than the window (or dated more than 1 h in the future) are dropped first.
 * Same items, profile, config and `now` always give the same order, whatever the input order.
 */
export function rankItems(items: Item[], profile: Profile, cfg: ScoringConfig, now: Date): { items: ScoredItem[]; top: string[] } {
  const cutoff = now.getTime() - cfg.windowHours * HOUR_MS;
  const scored = items
    .filter((i) => {
      const t = Date.parse(i.publishedAt);
      return t >= cutoff && t <= now.getTime() + HOUR_MS;
    })
    .map((i) => {
      const r = scoreItem(i, profile, cfg, now);
      return { ...i, rank: 0, score: r.score, breakdown: r.breakdown, reason: '', matchedInterests: r.matchedInterests } as ScoredItem;
    })
    .sort(compareScored);
  scored.forEach((s, idx) => {
    s.rank = idx + 1;
    s.reason = buildReason(s, now);
  });
  return { items: scored, top: scored.slice(0, TOP_COUNT).map((s) => s.id) };
}
