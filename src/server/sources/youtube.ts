/**
 * YouTube adapter. No YouTube Data API, no API key, no login.
 *
 * Video discovery: the public channel Atom feed
 *   https://www.youtube.com/feeds/videos.xml?channel_id=<UC...>
 *
 * Transcript retrieval (decided in task 4.3):
 *   1. GET the public watch page  https://www.youtube.com/watch?v=<id>&hl=en
 *   2. Read the inline `ytInitialPlayerResponse` JSON and take
 *      captions.playerCaptionsTracklistRenderer.captionTracks[].
 *   3. Pick a track: manual English, auto English, other manual, other auto.
 *   4. GET that track's baseUrl with fmt=json3 (the URL is only used if it is https on *.youtube.com).
 *   5. Join the caption segments into plain text, then summarize extractively (<= 400 chars).
 *
 * The watch-page request sends the public cookie `CONSENT=YES+1`; without it YouTube redirects to a consent page.
 *
 * Known limits: YouTube may answer from datacenter IPs with a consent page, a 429, or an empty 200
 * body. Every such case is treated as "transcript unavailable": the item keeps the video description
 * as its summary and `signals.transcript = false`, and after a rate limit (or two empty answers)
 * the run stops requesting transcripts. Fetches per run are capped (default 10).
 */
import { HttpError } from '../http.ts';
import type { Http } from '../http.ts';
import type { Profile, RawItem } from '../../shared/types.ts';
import { decodeEntities, findAll, kids, parseXml } from '../xml.ts';
import { parseFeed, truncate } from './feed.ts';
import { errMsg, inWindow, stateFrom } from './types.ts';
import type { SourceAdapter, SourceContext, SourceResult } from './types.ts';

export const SUMMARY_MAX = 400;
const DEFAULT_MAX_TRANSCRIPTS = 10;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export type TranscriptFailure = 'no_player' | 'no_captions' | 'bad_track' | 'empty' | 'parse';

export class TranscriptError extends Error {
  reason: TranscriptFailure;
  constructor(reason: TranscriptFailure, message: string) {
    super(message);
    this.name = 'TranscriptError';
    this.reason = reason;
  }
}

export interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
  kind?: string;
}

export interface Transcript {
  text: string;
  language: string;
  kind: 'manual' | 'asr';
}

// ---------- watch page -> player response ----------

/** Extracts the JSON object assigned to ytInitialPlayerResponse (string- and escape-aware brace matching). */
export function extractPlayerResponse(html: string): any | null {
  const m = /ytInitialPlayerResponse\s*=\s*/.exec(html);
  if (!m) return null;
  const start = html.indexOf('{', m.index + m[0].length - 1);
  if (start === -1 || start > m.index + m[0].length) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Manual English, auto English, other manual, other auto. Ties keep page order. */
export function pickTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const rank = (t: CaptionTrack) => {
    const en = (t.languageCode ?? '').toLowerCase().startsWith('en');
    const asr = t.kind === 'asr';
    return (en ? 0 : 2) + (asr ? 1 : 0);
  };
  let best: CaptionTrack | null = null;
  for (const t of tracks) if (typeof t?.baseUrl === 'string' && (!best || rank(t) < rank(best))) best = t;
  return best;
}

/** Validates the caption host (SSRF guard) and requests the json3 format. */
export function captionUrl(baseUrl: string): string {
  const u = new URL(baseUrl);
  if (u.protocol !== 'https:' || !(u.hostname === 'www.youtube.com' || u.hostname.endsWith('.youtube.com')))
    throw new TranscriptError('bad_track', `Unexpected caption host: ${u.hostname}`);
  u.searchParams.set('fmt', 'json3');
  return u.toString();
}

// ---------- caption bodies -> text ----------

const clean = (s: string) =>
  decodeEntities(s)
    .replace(/\[[^\]]{1,30}\]/g, ' ') // [Music], [Applause]
    .replace(/>>+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Parses json3, srv1 (<text>) and srv3 (<p><s>) caption bodies into plain text. */
export function parseTranscript(body: string): string {
  const b = body.trim();
  if (!b) throw new TranscriptError('empty', 'Empty caption response');
  let parts: string[] = [];
  if (b.startsWith('{')) {
    let data: { events?: { segs?: { utf8?: string }[] }[] };
    try {
      data = JSON.parse(b);
    } catch {
      throw new TranscriptError('parse', 'Invalid json3 captions');
    }
    parts = (data.events ?? []).map((ev) => (ev.segs ?? []).map((s) => s.utf8 ?? '').join(''));
  } else if (b.startsWith('<')) {
    const doc = parseXml(b);
    const texts = findAll(doc, 'text');
    if (texts.length) parts = texts.map((t) => t.text);
    else parts = findAll(doc, 'p').map((p) => (kids(p, 's').length ? kids(p, 's').map((s) => s.text).join('') : p.text));
  } else throw new TranscriptError('parse', 'Unrecognized caption format');
  const text = clean(parts.map((p) => clean(p)).filter(Boolean).join(' '));
  if (!text) throw new TranscriptError('empty', 'Captions contained no text');
  return text;
}

export async function fetchTranscript(videoId: string, http: Http): Promise<Transcript> {
  const page = await http(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
    retries: 1,
    maxBytes: 8_000_000,
    // CONSENT=YES+1 is YouTube's public "consent given" cookie. Without it the watch page redirects to a
    // consent page and no caption tracks are found (verified on the owner's machine). It is not a credential.
    headers: { 'accept-language': 'en-US,en;q=0.9', accept: 'text/html', cookie: 'CONSENT=YES+1' },
  });
  const player = extractPlayerResponse(page.text);
  if (!player) throw new TranscriptError('no_player', 'No player response on watch page (consent page or layout change)');
  const tracks: CaptionTrack[] = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track = pickTrack(tracks);
  if (!track) throw new TranscriptError('no_captions', 'Video has no caption tracks');
  const res = await http(captionUrl(track.baseUrl), { retries: 1 });
  return {
    text: parseTranscript(res.text),
    language: track.languageCode ?? 'und',
    kind: track.kind === 'asr' ? 'asr' : 'manual',
  };
}

// ---------- extractive summary ----------

const STOP = new Set(
  'the and for are but not you all can had her was one our out has have that this with from they will would there their what about which when your said them been were then than into just also more some like very much over such only other these those its his how who why get got did does doing here out off per via let lets going gonna really actually basically'.split(' '),
);
const FILLER = /\b(subscribe|smash|like button|thanks for watching|see you next time|hit the bell|link in the description|sponsor)\b/i;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const tokens = (s: string) => (s.toLowerCase().match(/[a-z0-9][a-z0-9'+#.-]*/g) ?? []).map((t) => t.replace(/[.'-]+$/, '')).filter((t) => t.length > 2 && !STOP.has(t));

/** Deterministic extractive summary: up to 3 highest-scoring sentences by term frequency, in original order. */
export function summarizeTranscript(text: string, max = SUMMARY_MAX): string {
  let pieces = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  // Auto-generated captions often have no punctuation: split long runs into 25-word chunks.
  pieces = pieces.flatMap((p) => {
    const w = words(p);
    if (w.length <= 40) return [p];
    const out: string[] = [];
    for (let i = 0; i < w.length; i += 25) out.push(w.slice(i, i + 25).join(' '));
    return out;
  });
  let cands = pieces.map((s, index) => ({ s, index })).filter((c) => words(c.s).length >= 4);
  const nonFiller = cands.filter((c) => !FILLER.test(c.s));
  if (nonFiller.length) cands = nonFiller;
  if (!cands.length) return truncate(text, max);

  const tf = new Map<string, number>();
  for (const c of cands) for (const t of tokens(c.s)) tf.set(t, (tf.get(t) ?? 0) + 1);
  const scored = cands.map((c) => {
    const toks = tokens(c.s);
    const uniq = new Set(toks);
    let sum = 0;
    for (const t of uniq) sum += tf.get(t) ?? 0;
    return { ...c, score: sum / Math.sqrt(Math.max(toks.length, 1)) };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const chosen: typeof scored = [];
  let len = 0;
  for (const c of scored) {
    if (chosen.length === 3) break;
    const add = c.s.length + (chosen.length ? 1 : 0);
    if (len + add > max) {
      if (!chosen.length) chosen.push({ ...c, s: truncate(c.s, max) });
      continue;
    }
    chosen.push(c);
    len += add;
  }
  chosen.sort((a, b) => a.index - b.index);
  return chosen.map((c) => c.s).join(' ');
}

// ---------- adapter ----------

interface Candidate {
  videoId: string;
  title: string;
  url: string;
  published: string;
  channel: string;
  description: string;
}

const isBlock = (e: unknown) => e instanceof HttpError && (e.kind === 'rate_limited' || e.status === 429 || e.status === 403);

export const youtubeAdapter: SourceAdapter = {
  type: 'youtube',
  async fetch(profile: Profile, ctx: SourceContext): Promise<SourceResult> {
    const errors: string[] = [];
    const cands: Candidate[] = [];
    let failed = 0;

    for (const ch of profile.youtube) {
      const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`;
      try {
        const feed = parseFeed((await ctx.http(url)).text);
        for (const e of feed.entries) {
          const published = e.published ?? e.updated;
          if (!e.videoId || !VIDEO_ID_RE.test(e.videoId) || !e.title || !published || !inWindow(published, ctx)) continue;
          cands.push({
            videoId: e.videoId,
            title: e.title,
            url: e.link || `https://www.youtube.com/watch?v=${e.videoId}`,
            published,
            channel: ch.name ?? e.author ?? feed.title,
            description: e.summary,
          });
        }
      } catch (e) {
        failed++;
        errors.push(`${url}: ${errMsg(e)}`);
      }
    }

    // Newest first; deterministic tie-break on video id. Duplicate ids (same video in two feeds) are dropped.
    cands.sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0));
    const seen = new Set<string>();
    const unique = cands.filter((c) => !seen.has(c.videoId) && seen.add(c.videoId));

    let budget = ctx.maxTranscripts ?? DEFAULT_MAX_TRANSCRIPTS;
    let stop = false;
    let consecutiveEmpty = 0;
    let skippedByCap = 0;
    let unavailable = 0;
    const items: RawItem[] = [];

    for (const c of unique) {
      let summary = truncate(c.description, SUMMARY_MAX);
      let transcript = false;
      if (stop) {
        // transcript fetching stopped after a block
      } else if (budget <= 0) skippedByCap++;
      else {
        budget--;
        try {
          const t = await fetchTranscript(c.videoId, ctx.http);
          summary = summarizeTranscript(t.text);
          transcript = true;
          consecutiveEmpty = 0;
        } catch (e) {
          unavailable++;
          if (isBlock(e)) stop = true;
          if (e instanceof TranscriptError && e.reason === 'empty' && ++consecutiveEmpty >= 2) stop = true;
        }
      }
      items.push({
        title: c.title,
        source: c.channel,
        sourceType: 'youtube',
        url: c.url,
        publishedAt: c.published,
        author: c.channel,
        summary,
        signals: { transcript },
      });
    }

    if (skippedByCap) errors.push(`transcript cap reached: ${skippedByCap} video(s) use the description`);
    if (unavailable) errors.push(`transcripts unavailable for ${unavailable} video(s); descriptions used${stop ? ' (transcript fetching stopped after a block)' : ''}`);
    return {
      items,
      status: { sourceType: 'youtube', state: stateFrom(profile.youtube.length, failed), itemCount: items.length, errors },
    };
  },
};
