import { createHash } from 'node:crypto';
import type { Item, ItemSignals, RawItem, SourceRef, SourceType } from '../shared/types.ts';

const TRACKING_PARAM = /^(utm_.*|mc_.*|ref|fbclid|gclid)$/i;
const TYPE_ORDER: SourceType[] = ['github', 'hn', 'rss', 'youtube'];

/**
 * Canonical form used for dedupe and ids: lowercase scheme and host, no `www.`, no fragment,
 * no default port, no tracking params (utm_*, mc_*, ref, fbclid, gclid), sorted query, no trailing slash.
 * Returns null for URLs that are invalid or not http(s).
 */
export function canonicalizeUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!host) return null;
  const port = u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) ? `:${u.port}` : '';
  const path = u.pathname.replace(/\/+$/, '');
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k));
  params.sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const query = params.length ? '?' + params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&') : '';
  return `${u.protocol}//${host}${port}${path}${query}`;
}

/** Stable id: first 16 hex chars of sha1(canonicalUrl). */
export function itemId(canonicalUrl: string): string {
  return createHash('sha1').update(canonicalUrl).digest('hex').slice(0, 16);
}

const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const typeRank = (t: SourceType) => TYPE_ORDER.indexOf(t);

/**
 * Normalizes raw adapter output: canonicalizes URLs, drops invalid ones, and merges entries that share a
 * canonicalUrl. The result does not depend on input order and is sorted by canonicalUrl.
 *
 * Merge rules (R6.3): earliest publishedAt, max of numeric signals, OR of `transcript`, all contributing
 * sources, longest summary. Title, source, author and url come from the member with the highest source
 * weight (ties: source type, source name, title, url in code-unit order).
 */
export function normalizeItems(raw: RawItem[], weights: Record<SourceType, number>): Item[] {
  const groups = new Map<string, RawItem[]>();
  for (const r of raw) {
    const c = canonicalizeUrl(r.url);
    if (!c || !r.title?.trim() || Number.isNaN(Date.parse(r.publishedAt))) continue;
    const g = groups.get(c);
    if (g) g.push(r);
    else groups.set(c, [r]);
  }
  const out: Item[] = [];
  for (const [canonicalUrl, members] of groups) {
    members.sort(
      (a, b) =>
        cmp(weights[b.sourceType], weights[a.sourceType]) ||
        cmp(typeRank(a.sourceType), typeRank(b.sourceType)) ||
        cmp(a.source, b.source) ||
        cmp(a.title, b.title) ||
        cmp(a.url, b.url) ||
        cmp(a.publishedAt, b.publishedAt),
    );
    const primary = members[0]!;
    const refs = new Map<string, SourceRef>();
    for (const m of members) refs.set(`${m.sourceType}\u0000${m.source}\u0000${m.url}`, { sourceType: m.sourceType, source: m.source, url: m.url });
    const sources = [...refs.values()].sort((a, b) => cmp(typeRank(a.sourceType), typeRank(b.sourceType)) || cmp(a.source, b.source) || cmp(a.url, b.url));

    const signals: ItemSignals = {};
    for (const key of ['points', 'comments', 'stars'] as const) {
      const vals = members.map((m) => m.signals[key]).filter((v): v is number => typeof v === 'number');
      if (vals.length) signals[key] = Math.max(...vals);
    }
    if (members.some((m) => m.signals.transcript !== undefined)) signals.transcript = members.some((m) => m.signals.transcript === true);
    const discussion = members.map((m) => m.signals.discussionUrl).filter((v): v is string => !!v).sort();
    if (discussion[0]) signals.discussionUrl = discussion[0];

    const summary = members.map((m) => m.summary).reduce((best, s) => (s.length > best.length || (s.length === best.length && s < best) ? s : best), '');
    const publishedAt = members.map((m) => new Date(m.publishedAt).toISOString()).sort()[0]!;
    out.push({
      id: itemId(canonicalUrl),
      title: primary.title.trim(),
      source: primary.source,
      sourceType: primary.sourceType,
      url: primary.url,
      canonicalUrl,
      publishedAt,
      ...(primary.author ? { author: primary.author } : {}),
      summary,
      signals,
      sources,
    });
  }
  return out.sort((a, b) => cmp(a.canonicalUrl, b.canonicalUrl));
}
