// Pure helpers for the UI. No DOM access here, so they run (and are tested) in Node.
import type { Brief, ScoredItem, ScoreFactor, SourceStatus, SourceType } from '../shared/types.ts';

export const THEME_KEY = 'ff-theme';
export type Theme = 'light' | 'dark';

/** Saved choice wins; otherwise follow the OS preference. */
export function resolveTheme(saved: string | null | undefined, prefersDark: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersDark ? 'dark' : 'light';
}

export const otherTheme = (t: Theme): Theme => (t === 'dark' ? 'light' : 'dark');

/** Feed content is untrusted: only plain http(s) links are ever rendered as links. */
export function safeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function hostOf(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function relativeTime(iso: string, now: Date): string {
  const mins = Math.max(0, (now.getTime() - Date.parse(iso)) / 60_000);
  if (Number.isNaN(mins)) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${Math.round(mins)}m ago`;
  const hours = mins / 60;
  if (hours <= 48) return `${Math.round(hours)}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export const SOURCE_LABEL: Record<SourceType, string> = { rss: 'RSS', github: 'GitHub', youtube: 'YouTube', hn: 'Hacker News' };

export interface Banner {
  kind: 'stale' | 'failed' | 'empty' | 'degraded';
  text: string;
}

export function bannersFor(brief: Brief): Banner[] {
  const out: Banner[] = [];
  const bad = brief.statuses.filter((s) => s.state !== 'ok');
  const allFailed = brief.statuses.length > 0 && brief.statuses.every((s) => s.state === 'failed');
  if (brief.stale) {
    out.push({ kind: 'stale', text: `Showing the last good brief, from ${brief.date}. Every source failed on the latest refresh.` });
  } else if (allFailed) {
    out.push({ kind: 'failed', text: 'Every source failed, so there is nothing to show yet. Details are at the bottom of the page.' });
  } else if (brief.items.length === 0) {
    out.push({ kind: 'empty', text: 'No items fell inside the time window. Check your subscriptions or try refreshing later.' });
  }
  if (!allFailed && bad.length) {
    out.push({ kind: 'degraded', text: `Some sources had problems: ${bad.map((s) => `${SOURCE_LABEL[s.sourceType]} (${s.state})`).join(', ')}. The brief uses the rest.` });
  }
  return out;
}

export function statusLine(s: SourceStatus): string {
  const n = s.itemCount === 1 ? '1 item' : `${s.itemCount} items`;
  return `${SOURCE_LABEL[s.sourceType]}: ${s.state}, ${n}`;
}

const FACTOR_LABEL: Record<ScoreFactor['name'], string> = { recency: 'Recency', interest: 'Interest match', velocity: 'Discussion velocity', sourceWeight: 'Source weight' };

export interface BreakdownRow {
  factor: string;
  detail: string;
  value: string;
  weight: string;
  points: string;
}

export function breakdownRows(item: ScoredItem): BreakdownRow[] {
  return item.breakdown.map((f) => ({
    factor: FACTOR_LABEL[f.name],
    detail: f.detail,
    value: f.value.toFixed(3),
    weight: f.weight.toFixed(2),
    points: f.contribution.toFixed(3),
  }));
}

export function refreshErrorMessage(status: number, retryAfterSeconds: number | null): string {
  if (status === 429) {
    const mins = retryAfterSeconds ? Math.max(1, Math.ceil(retryAfterSeconds / 60)) : 10;
    return `The brief was refreshed recently. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.`;
  }
  return 'Refresh failed. The previous brief is still shown.';
}

export function isBrief(v: unknown): v is Brief {
  const b = v as Brief;
  return typeof b === 'object' && b !== null && typeof b.date === 'string' && Array.isArray(b.items) && Array.isArray(b.top) && Array.isArray(b.statuses) && typeof b.generatedAt === 'string';
}

export function topItems(brief: Brief): ScoredItem[] {
  const byId = new Map(brief.items.map((i) => [i.id, i]));
  return brief.top.map((id) => byId.get(id)).filter((i): i is ScoredItem => !!i);
}
