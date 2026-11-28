import type { FactorName, Item, ScoreFactor } from '../../shared/types.ts';

const TIE_ORDER: FactorName[] = ['recency', 'interest', 'velocity', 'sourceWeight'];
const MAX_PARTS = 3;

export function formatAge(hours: number): string {
  if (hours < 1 / 60) return 'just now';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m ago`;
  if (hours > 48) return `${Math.round(hours / 24)}d ago`;
  return `${Math.round(hours)}h ago`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function velocityText(item: Pick<Item, 'signals'>): string | null {
  const { comments = 0, points = 0, stars = 0 } = item.signals;
  if (comments > 0) return `${plural(comments, 'HN comment', 'HN comments')}`;
  if (points > 0) return `${plural(points, 'HN point', 'HN points')}`;
  if (stars > 0) return `${plural(stars, 'star', 'stars')}`;
  return null;
}

type ReasonItem = Pick<Item, 'source' | 'signals'>;

function partFor(f: ScoreFactor, item: ReasonItem, matched: string[]): string | null {
  switch (f.name) {
    case 'recency':
      return `Published ${formatAge(f.raw)}`;
    case 'interest':
      return matched.length ? `matches your interest in ${matched.join(', ')}` : null;
    case 'velocity':
      return velocityText(item);
    case 'sourceWeight':
      return `from ${item.source}`;
  }
}

/**
 * Human-readable reason from the stored breakdown: the 3 factors that contribute most, rendered with fixed templates in the order recency, interest, popularity, source.
 * Pure: depends only on the item, its breakdown and matched interests.
 * Example: "Published 2h ago, matches your interest in rust, 180 HN comments".
 */
export function buildReason(item: ReasonItem & { breakdown: ScoreFactor[]; matchedInterests: string[] }, _now?: Date): string {
  const top = item.breakdown
    .filter((f) => f.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution || TIE_ORDER.indexOf(a.name) - TIE_ORDER.indexOf(b.name))
    .slice(0, MAX_PARTS)
    // Render in a fixed reading order so the sentence is stable: when, why it matters, how hot, where from.
    .sort((a, b) => TIE_ORDER.indexOf(a.name) - TIE_ORDER.indexOf(b.name));
  const parts: string[] = [];
  for (const f of top) {
    const p = partFor(f, item, item.matchedInterests);
    if (p) parts.push(p);
  }
  // Fallback (R9.4): always state when it was published and where it came from.
  const recency = item.breakdown.find((f) => f.name === 'recency');
  if (parts.length < 2 || !parts.some((p) => p.startsWith('from '))) {
    if (parts.length < 2) {
      if (recency && !parts.some((p) => p.startsWith('Published'))) parts.unshift(`Published ${formatAge(recency.raw)}`);
      if (!parts.some((p) => p.startsWith('from '))) parts.push(`from ${item.source}`);
    }
  }
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
