import { describe, it, expect } from 'vitest';
import { youtubeAdapter, extractPlayerResponse, pickTrack, captionUrl, parseTranscript, fetchTranscript, summarizeTranscript, TranscriptError } from '../src/server/sources/youtube.ts';
import { validateProfile } from '../src/server/config.ts';
import { HttpError } from '../src/server/http.ts';
import { fakeHttp, fixture, NOW } from './helpers.ts';

const CH = 'UCsBjURrPoezykLs9EqgamOA';
const FEED = `https://www.youtube.com/feeds/videos.xml?channel_id=${CH}`;
const WATCH = (id: string) => `https://www.youtube.com/watch?v=${id}&hl=en`;
const profile = (...ids: string[]) => validateProfile({ youtube: ids.map((channelId) => ({ channelId })) }).profile;
const CAPTION_EN = 'https://www.youtube.com/api/timedtext?v=aaaaaaaaa01&lang=en&fmt=json3';

async function reason(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof TranscriptError ? e.reason : `other:${(e as Error).message}`;
  }
  return 'resolved';
}

describe('transcript retrieval method (watch page -> captionTracks -> json3)', () => {
  it('extracts ytInitialPlayerResponse even with braces and quotes inside strings', () => {
    const pr = extractPlayerResponse(fixture('yt-watch.html'))!;
    expect(pr.videoDetails.videoId).toBe('aaaaaaaaa01');
    expect(pr.captions.playerCaptionsTracklistRenderer.captionTracks).toHaveLength(3);
    expect(extractPlayerResponse(fixture('yt-consent.html'))).toBeNull();
  });

  it('prefers manual English, then auto English, then other manual', () => {
    const tracks = [
      { baseUrl: 'u-de', languageCode: 'de' },
      { baseUrl: 'u-en-asr', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'u-en', languageCode: 'en' },
    ];
    expect(pickTrack(tracks)!.baseUrl).toBe('u-en');
    expect(pickTrack(tracks.slice(0, 2))!.baseUrl).toBe('u-en-asr');
    expect(pickTrack([{ baseUrl: 'u-fr-asr', languageCode: 'fr', kind: 'asr' }, { baseUrl: 'u-de', languageCode: 'de' }])!.baseUrl).toBe('u-de');
    expect(pickTrack([])).toBeNull();
  });

  it('forces fmt=json3 and refuses non-YouTube caption hosts', () => {
    expect(captionUrl('https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=srv3')).toBe('https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=json3');
    expect(() => captionUrl('https://evil.example.com/api/timedtext?v=x')).toThrow('host');
    expect(() => captionUrl('http://www.youtube.com/api/timedtext?v=x')).toThrow('host');
    expect(() => captionUrl('https://www.youtube.com.evil.com/x')).toThrow('host');
  });

  it('parses json3, srv1 and srv3 caption bodies', () => {
    expect(parseTranscript(fixture('yt-transcript.json3'))).toContain('Rust is a systems programming language. It focuses on safety.');
    expect(parseTranscript(fixture('yt-transcript.json3'))).not.toContain('[Music]');
    expect(parseTranscript(fixture('yt-transcript-srv1.xml'))).toBe("Hello and welcome 'everyone' We cover Node & TypeScript today.");
    expect(parseTranscript(fixture('yt-transcript-srv3.xml'))).toBe('Hello from srv3. Second line & done.');
  });

  it('treats an empty 200 body as unavailable (the known block signature)', () => {
    expect(() => parseTranscript('   ')).toThrow('Empty caption');
  });

  it('fetches a transcript end to end with a fake http', async () => {
    const http = fakeHttp({ [WATCH('aaaaaaaaa01')]: fixture('yt-watch.html'), [CAPTION_EN]: fixture('yt-transcript.json3') });
    const t = await fetchTranscript('aaaaaaaaa01', http);
    expect(t.language).toBe('en');
    expect(t.kind).toBe('manual');
    expect(t.text).toContain('Borrowing lets you reference a value');
    expect(http.calls.map((c) => c.url)).toEqual([WATCH('aaaaaaaaa01'), CAPTION_EN]);
  });

  it('sends the public consent cookie on the watch-page request only', async () => {
    const http = fakeHttp({ [WATCH('aaaaaaaaa01')]: fixture('yt-watch.html'), [CAPTION_EN]: fixture('yt-transcript.json3') });
    await fetchTranscript('aaaaaaaaa01', http);
    expect(http.calls[0]!.url).toBe(WATCH('aaaaaaaaa01'));
    expect(http.calls[0]!.opts!.headers!.cookie).toBe('CONSENT=YES+1');
    expect(http.calls[1]!.opts?.headers?.cookie).toBeUndefined();
  });

  it('reports why a transcript is unavailable', async () => {
    const nocap = fakeHttp({ [WATCH('aaaaaaaaa02')]: fixture('yt-watch-nocaptions.html') });
    expect(await reason(fetchTranscript('aaaaaaaaa02', nocap))).toBe('no_captions');
    const consent = fakeHttp({ [WATCH('aaaaaaaaa02')]: fixture('yt-consent.html') });
    expect(await reason(fetchTranscript('aaaaaaaaa02', consent))).toBe('no_player');
    const empty = fakeHttp({ [WATCH('aaaaaaaaa01')]: fixture('yt-watch.html'), [CAPTION_EN]: '' });
    expect(await reason(fetchTranscript('aaaaaaaaa01', empty))).toBe('empty');
  });
});

describe('extractive summary', () => {
  const text = parseTranscript(fixture('yt-transcript.json3'));

  it('is at most 400 chars, deterministic, and drops filler', () => {
    const s = summarizeTranscript(text);
    expect(s.length).toBeLessThanOrEqual(400);
    expect(s.length).toBeGreaterThan(40);
    expect(summarizeTranscript(text)).toBe(s);
    expect(s).not.toContain('subscribe');
    expect(s).toMatch(/Rust|ownership|Ownership|Borrowing/);
  });

  it('keeps sentences in original order and respects the limit on long input', () => {
    const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} talks about databases and indexes in depth.`).join(' ');
    const s = summarizeTranscript(long, 400);
    expect(s.length).toBeLessThanOrEqual(400);
    const nums = [...s.matchAll(/number (\d+)/g)].map((m) => Number(m[1]));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
  });

  it('chunks unpunctuated auto-generated captions', () => {
    const words = Array.from({ length: 300 }, (_, i) => (i % 7 === 0 ? 'kubernetes' : `word${i}`)).join(' ');
    const s = summarizeTranscript(words, 400);
    expect(s.length).toBeLessThanOrEqual(400);
    expect(s).toContain('kubernetes');
  });
});

describe('youtube adapter', () => {
  const routes = () => ({
    [FEED]: fixture('yt-feed.xml'),
    [WATCH('aaaaaaaaa01')]: fixture('yt-watch.html'),
    [CAPTION_EN]: fixture('yt-transcript.json3'),
    [WATCH('aaaaaaaaa02')]: fixture('yt-watch-nocaptions.html'),
  });

  it('summarizes from the transcript and falls back to the description without one', async () => {
    const r = await youtubeAdapter.fetch(profile(CH), { now: NOW, http: fakeHttp(routes()) });
    expect(r.status.state).toBe('ok');
    expect(r.items.map((i) => i.title)).toEqual(['Rust in 100 seconds', 'Yesterday evening upload']); // newest first, old video dropped
    const [a, b] = r.items;
    expect(a).toMatchObject({ source: 'Example Channel', sourceType: 'youtube', author: 'Example Channel', url: 'https://www.youtube.com/watch?v=aaaaaaaaa01', publishedAt: '2026-11-28T07:00:00.000Z', signals: { transcript: true } });
    expect(a!.summary).not.toBe('Description of the Rust video. Subscribe & like.');
    expect(a!.summary.length).toBeLessThanOrEqual(400);
    expect(b).toMatchObject({ summary: 'Second video description', signals: { transcript: false } });
  });

  it('caps transcript fetches per run (default 10, configurable)', async () => {
    const http = fakeHttp(routes());
    const r = await youtubeAdapter.fetch(profile(CH), { now: NOW, http, maxTranscripts: 1 });
    const watchCalls = http.calls.filter((c) => c.url.includes('/watch?')).length;
    expect(watchCalls).toBe(1);
    expect(r.items[1]).toMatchObject({ summary: 'Second video description', signals: { transcript: false } });
    expect(r.status.errors.join(' ')).toContain('cap');
  });

  it('falls back when transcripts are blocked, and stops after rate limiting', async () => {
    const http = fakeHttp({ ...routes(), [WATCH('aaaaaaaaa01')]: new HttpError('rate_limited', 'HTTP 429', 'u', { status: 429 }) });
    const r = await youtubeAdapter.fetch(profile(CH), { now: NOW, http });
    expect(r.items).toHaveLength(2);
    expect(r.items.every((i) => i.signals.transcript === false)).toBe(true);
    expect(http.calls.filter((c) => c.url.includes('/watch?'))).toHaveLength(1);
    expect(r.status.state).toBe('ok');
  });

  it('isolates a failing channel feed', async () => {
    const other = 'UC9-y-6csu5WGm29I7JiwpnA';
    const http = fakeHttp({ ...routes(), [`https://www.youtube.com/feeds/videos.xml?channel_id=${other}`]: new HttpError('status', 'HTTP 404', 'u', { status: 404 }) });
    const r = await youtubeAdapter.fetch(profile(other, CH), { now: NOW, http });
    expect(r.status.state).toBe('degraded');
    expect(r.items).toHaveLength(2);
    const dead = await youtubeAdapter.fetch(profile(other), { now: NOW, http });
    expect(dead.status.state).toBe('failed');
  });

  it('never sends credentials or API keys', async () => {
    const http = fakeHttp(routes());
    await youtubeAdapter.fetch(profile(CH), { now: NOW, http });
    for (const c of http.calls) {
      expect(c.url).not.toMatch(/[?&]key=/);
      expect(Object.keys(c.opts?.headers ?? {}).map((h) => h.toLowerCase())).not.toContain('authorization');
    }
  });
});
