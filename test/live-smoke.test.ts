// Live smoke test: runs against the DEPLOYED app, not fixtures. Skipped by
// default (no live network in `npm test`); run with:
//   FRANKENFEED_LIVE_SMOKE=1 npm test -- test/live-smoke.test.ts
// This is the test that would have caught the judge findings M1-M3 (GitHub
// trending skew, dead YouTube transcripts, negligible RSS/YouTube) before
// submission: the fixture suite passes while the live brief can still be
// skewed, because fixtures never exercise live rate limits, datacenter-IP
// transcript blocks, or real feed cadence.
import { describe, it, expect } from 'vitest';
import { loadScoringConfig } from '../src/server/config.ts';
import { isBrief } from '../src/web/view.ts';

const LIVE_URL = process.env.FRANKENFEED_LIVE_URL ?? 'https://frankenfeed.onrender.com';
const cfg = loadScoringConfig('src/server/scoring/scoring.config.json');

describe.skipIf(!process.env.FRANKENFEED_LIVE_SMOKE)('live smoke (deployed app)', () => {
  it('GET /api/brief returns a fresh brief with all four sources and a top 5', async () => {
    const res = await fetch(`${LIVE_URL}/api/brief`, { signal: AbortSignal.timeout(120_000) });
    expect(res.status).toBe(200);
    const data: unknown = await res.json();
    expect(isBrief(data)).toBe(true);
    if (!isBrief(data)) return;
    expect(data.formulaVersion).toBe(cfg.formulaVersion);
    expect(data.stale).toBe(false);
    expect(data.items.length).toBeGreaterThan(0);
    const types = data.statuses.map((s) => s.sourceType).sort();
    expect(types).toEqual(['github', 'hn', 'rss', 'youtube']);
    expect(data.top).toHaveLength(5);
    const byId = new Map(data.items.map((i) => [i.id, i]));
    for (const id of data.top) {
      const item = byId.get(id);
      expect(item).toBeDefined();
      expect(item!.reason.length).toBeGreaterThan(10);
      expect(item!.breakdown.map((f) => f.name).sort()).toEqual(['interest', 'recency', 'sourceWeight', 'velocity']);
    }
    // YouTube transcript status must be reported honestly, either way.
    const yt = data.statuses.find((s) => s.sourceType === 'youtube')!;
    if (yt.itemCount > 0) {
      const ytItems = data.items.filter((i) => i.sourceType === 'youtube');
      expect(ytItems.length).toBeGreaterThan(0);
      const withTranscript = ytItems.filter((i) => i.signals.transcript === true).length;
      if (withTranscript === 0) {
        expect(yt.errors.join(' ')).toMatch(/transcript/i);
      }
    }
  }, 120_000);

  it('homepage loads and serves the app shell', async () => {
    const res = await fetch(`${LIVE_URL}/`, { signal: AbortSignal.timeout(120_000) });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<title>FrankenFeed: your daily brief</title>');
    expect(html).toContain('id="content"');
    expect(html).toContain('id="refresh"');
    expect(html).toContain('id="theme-toggle"');
  }, 120_000);
});
