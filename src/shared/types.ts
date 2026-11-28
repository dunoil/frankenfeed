export type SourceType = 'rss' | 'github' | 'youtube' | 'hn';

export interface ItemSignals {
  points?: number;
  comments?: number;
  stars?: number;
  /** YouTube: true when the summary came from the real transcript. */
  transcript?: boolean;
  discussionUrl?: string;
}

/** Entry as returned by a source adapter, before normalization (task 5). */
export interface RawItem {
  title: string;
  source: string;
  sourceType: SourceType;
  url: string;
  /** ISO 8601 UTC. */
  publishedAt: string;
  /** Author or channel. */
  author?: string;
  summary: string;
  signals: ItemSignals;
}

export interface SourceRef {
  sourceType: SourceType;
  source: string;
  url: string;
}

/** Normalized item. */
export interface Item extends RawItem {
  /** First 16 hex chars of sha1(canonicalUrl). */
  id: string;
  canonicalUrl: string;
  sources: SourceRef[];
}

export type FactorName = 'recency' | 'sourceWeight' | 'interest' | 'velocity';

export interface ScoreFactor {
  name: FactorName;
  /** Underlying measure: recency = age in hours, interest = weighted keyword matches, velocity (shown as Popularity) = HN signals per hour, or total GitHub stars, sourceWeight = the weight itself. */
  raw: number;
  /** Factor value in [0,1]. */
  value: number;
  weight: number;
  /** value * weight. */
  contribution: number;
  detail: string;
}

export interface ScoredItem extends Item {
  rank: number;
  score: number;
  breakdown: ScoreFactor[];
  reason: string;
  matchedInterests: string[];
}

export type SourceState = 'ok' | 'degraded' | 'failed';

export interface SourceStatus {
  sourceType: SourceType;
  state: SourceState;
  itemCount: number;
  /** Errors and notes, human readable. */
  errors: string[];
}

export interface Brief {
  /** YYYY-MM-DD (UTC). */
  date: string;
  generatedAt: string;
  formulaVersion: string;
  stale: boolean;
  statuses: SourceStatus[];
  /** Ids of the top 5 items. */
  top: string[];
  items: ScoredItem[];
}

export interface Profile {
  rss: { url: string; name?: string; weight?: number }[];
  github: { repos: string[]; topics: string[] };
  youtube: { channelId: string; name?: string }[];
  hn: { enabled: boolean; limit: number };
  interests: { keyword: string; weight?: number }[];
  sourceWeights?: Partial<Record<SourceType, number>>;
}
