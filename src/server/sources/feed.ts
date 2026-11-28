import { decodeEntities, findAll, kid, kidText, kids, parseXml } from '../xml.ts';
import type { XmlNode } from '../xml.ts';

export interface FeedEntry {
  title: string;
  link: string;
  /** Entry's own published date (ISO) when valid. */
  published?: string;
  updated?: string;
  author?: string;
  summary: string;
  /** yt:videoId, for YouTube feeds. */
  videoId?: string;
}

export interface ParsedFeed {
  format: 'rss' | 'atom';
  title: string;
  /** Feed-level date (lastBuildDate / pubDate / updated), ISO. */
  updated?: string;
  entries: FeedEntry[];
}

/** Turns an HTML fragment into plain text: removes tags, decodes entities, collapses whitespace. */
export function stripHtml(html: string): string {
  const noScript = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
  const text = noScript.replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, ' ').replace(/<[^>]*>/g, ' ');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…';
}

export function toIso(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const t = Date.parse(v.trim());
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

function atomLink(entry: XmlNode): string {
  const links = kids(entry, 'link');
  const alt = links.find((l) => (l.attrs.rel ?? 'alternate') === 'alternate' && l.attrs.href) ?? links.find((l) => l.attrs.href);
  return alt?.attrs.href?.trim() ?? '';
}

function atomAuthor(entry: XmlNode, feed: XmlNode): string | undefined {
  const a = kidText(kid(entry, 'author'), 'name') || kidText(kid(feed, 'author'), 'name');
  return a || undefined;
}

/** Parses RSS 2.0, RSS 1.0 (RDF) and Atom feeds. Throws if the document is not a feed. */
export function parseFeed(xml: string): ParsedFeed {
  const doc = parseXml(xml);
  const feed = kid(doc, 'feed');
  if (feed) {
    const entries = kids(feed, 'entry').map((e): FeedEntry => {
      const group = kid(e, 'media:group');
      const mediaDesc = kidText(group, 'media:description');
      const raw = kidText(e, 'summary') || kidText(e, 'content') || mediaDesc;
      const author = atomAuthor(e, feed);
      const published = toIso(kidText(e, 'published'));
      const updated = toIso(kidText(e, 'updated'));
      const videoId = kidText(e, 'yt:videoId');
      return {
        title: stripHtml(kidText(e, 'title')),
        link: atomLink(e),
        ...(published ? { published } : {}),
        ...(updated ? { updated } : {}),
        ...(author ? { author } : {}),
        summary: stripHtml(raw),
        ...(videoId ? { videoId } : {}),
      };
    });
    const updated = toIso(kidText(feed, 'updated'));
    return { format: 'atom', title: stripHtml(kidText(feed, 'title')), ...(updated ? { updated } : {}), entries };
  }
  const rss = kid(doc, 'rss') ?? kid(doc, 'rdf:RDF');
  if (rss) {
    const channel = kid(rss, 'channel') ?? rss;
    const items = findAll(rss, 'item');
    const entries = items.map((it): FeedEntry => {
      const raw = kidText(it, 'description') || kidText(it, 'content:encoded');
      const author = kidText(it, 'dc:creator') || kidText(it, 'author');
      const published = toIso(kidText(it, 'pubDate')) ?? toIso(kidText(it, 'dc:date'));
      return {
        title: stripHtml(kidText(it, 'title')),
        link: (kidText(it, 'link') || (kid(it, 'guid')?.attrs.isPermaLink === 'false' ? '' : kidText(it, 'guid'))).trim(),
        ...(published ? { published } : {}),
        ...(author ? { author: stripHtml(author) } : {}),
        summary: stripHtml(raw),
      };
    });
    const updated = toIso(kidText(channel, 'lastBuildDate')) ?? toIso(kidText(channel, 'pubDate')) ?? toIso(kidText(channel, 'dc:date'));
    return { format: 'rss', title: stripHtml(kidText(channel, 'title')), ...(updated ? { updated } : {}), entries };
  }
  throw new Error('Not an RSS or Atom feed');
}
