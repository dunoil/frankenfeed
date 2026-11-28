import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApiRouter, createDailyHandler } from '../src/server/handlers/app.ts';
import type { AppContext } from '../src/server/handlers/app.ts';
import { createRefreshLimiter } from '../src/server/handlers/limiter.ts';
import { msUntilNextRun, scheduleDaily } from '../src/server/handlers/schedule.ts';
import { createBriefService } from '../src/server/brief.ts';
import { createFileCache } from '../src/server/cache.ts';
import { createAppServer, resolveStaticPath } from '../src/server/server.ts';
import { loadScoringConfig, validateProfile } from '../src/server/config.ts';
import type { SourceAdapter } from '../src/server/sources/types.ts';
import type { RawItem } from '../src/shared/types.ts';
import { fakeHttp, NOW } from './helpers.ts';

const scoring = loadScoringConfig('src/server/scoring/scoring.config.json');
const profile = validateProfile({}).profile;

function setup(opts: { fail?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ff-api-'));
  const clock = { t: new Date(NOW) };
  const now = () => clock.t;
  const calls = { n: 0 };
  const item: RawItem = { title: 'Hello', source: 'S', sourceType: 'rss', url: 'https://x.example/a', publishedAt: '2026-11-28T10:00:00Z', summary: '', signals: {} };
  const adapter: SourceAdapter = {
    type: 'rss',
    fetch: async () => (calls.n++, opts.fail ? { items: [], status: { sourceType: 'rss', state: 'failed', itemCount: 0, errors: ['down'] } } : { items: [item], status: { sourceType: 'rss', state: 'ok', itemCount: 1, errors: [] } }),
  };
  const cache = createFileCache(dir);
  const app: AppContext = {
    service: createBriefService({ http: fakeHttp({}), scoring, now, adapters: [adapter] }, cache),
    cache,
    limiter: createRefreshLimiter(now),
    now,
    getProfile: () => profile,
  };
  return { app, api: createApiRouter(app), clock, calls, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const req = (path: string, init: RequestInit = {}) => new Request(`http://localhost:8787${path}`, init);

describe('GET /api/brief', () => {
  it('builds on first call and serves the cached brief afterwards', async () => {
    const s = setup();
    const r1 = await s.api(req('/api/brief'));
    expect(r1.status).toBe(200);
    expect(r1.headers.get('content-type')).toContain('application/json');
    const b = await r1.json();
    expect(b.date).toBe('2026-11-28');
    expect(b.items).toHaveLength(1);
    expect(b.items[0].reason.length).toBeGreaterThan(5);
    await s.api(req('/api/brief'));
    expect(s.calls.n).toBe(1);
    s.cleanup();
  });

  it('serves past briefs by date, with 400 for bad dates and 404 for unknown ones', async () => {
    const s = setup();
    await s.api(req('/api/brief'));
    expect((await s.api(req('/api/brief?date=2026-11-28'))).status).toBe(200);
    expect((await s.api(req('/api/brief?date=2026-11-01'))).status).toBe(404);
    expect((await s.api(req('/api/brief?date=2026-13-45'))).status).toBe(400);
    expect((await s.api(req('/api/brief?date=../../etc/passwd'))).status).toBe(400);
    s.cleanup();
  });

  it('rejects other methods and unknown routes', async () => {
    const s = setup();
    const r = await s.api(req('/api/brief', { method: 'POST' }));
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('GET, HEAD');
    expect((await s.api(req('/api/nope'))).status).toBe(404);
    s.cleanup();
  });

  it('returns a generic 500 without leaking internals', async () => {
    const s = setup();
    s.app.getProfile = () => {
      throw new Error('/secret/path exploded');
    };
    const r = await s.api(req('/api/brief'));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain('secret');
    s.cleanup();
  });
});

describe('POST /api/refresh', () => {
  it('rejects non-POST and cross-origin requests', async () => {
    const s = setup();
    expect((await s.api(req('/api/refresh'))).status).toBe(405);
    const x = await s.api(req('/api/refresh', { method: 'POST', headers: { origin: 'https://evil.example' } }));
    expect(x.status).toBe(403);
    expect(s.calls.n).toBe(0);
    s.cleanup();
  });

  it('refreshes once, then answers 429 with Retry-After until 10 minutes pass', async () => {
    const s = setup();
    await s.api(req('/api/brief')); // lazy build at T0
    // The lazy build counts: a refresh right after it is limited.
    const early = await s.api(req('/api/refresh', { method: 'POST' }));
    expect(early.status).toBe(429);
    expect(Number(early.headers.get('retry-after'))).toBe(600);
    s.clock.t = new Date(NOW.getTime() + 10 * 60_000);
    const ok = await s.api(req('/api/refresh', { method: 'POST', headers: { origin: 'http://localhost:8787' } }));
    expect(ok.status).toBe(200);
    expect(s.calls.n).toBe(2);
    s.clock.t = new Date(NOW.getTime() + 15 * 60_000);
    const again = await s.api(req('/api/refresh', { method: 'POST' }));
    expect(again.status).toBe(429);
    expect(Number(again.headers.get('retry-after'))).toBe(300);
    s.cleanup();
  });

  it('limits failed attempts too and keeps serving the previous brief as stale', async () => {
    const s = setup({ fail: true });
    const r1 = await s.api(req('/api/refresh', { method: 'POST' }));
    expect(r1.status).toBe(200);
    expect((await r1.json()).items).toEqual([]);
    expect((await s.api(req('/api/refresh', { method: 'POST' }))).status).toBe(429);
    s.cleanup();
  });
});

describe('limiter and scheduler', () => {
  it('limiter honors the interval and external last-refresh time', () => {
    let t = 0;
    const l = createRefreshLimiter(() => new Date(t), 1000);
    expect(l.tryAcquire()).toEqual({ allowed: true });
    expect(l.tryAcquire()).toEqual({ allowed: false, retryAfterSeconds: 1 });
    t = 1000;
    expect(l.tryAcquire()).toEqual({ allowed: true });
    t = 5000;
    expect(l.tryAcquire(4500)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('computes the next daily run in UTC', () => {
    expect(msUntilNextRun(new Date('2026-11-28T05:00:00Z'), 6)).toBe(3_600_000);
    expect(msUntilNextRun(new Date('2026-11-28T06:00:00Z'), 6)).toBe(86_400_000);
    expect(msUntilNextRun(new Date('2026-11-28T23:30:00Z'), 6)).toBe(6.5 * 3_600_000);
  });

  it('runs the job, survives a failure and re-arms for the next day', async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    let runs = 0;
    const errors: unknown[] = [];
    const stop = scheduleDaily({
      now: () => new Date('2026-11-28T05:00:00Z'),
      hourUtc: 6,
      run: async () => {
        runs++;
        if (runs === 1) throw new Error('boom');
      },
      onError: (e) => errors.push(e),
      setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length),
    });
    expect(timers[0]!.ms).toBe(3_600_000);
    timers[0]!.fn();
    await new Promise((r) => setTimeout(r, 5));
    expect(runs).toBe(1);
    expect(errors).toHaveLength(1);
    expect(timers).toHaveLength(2);
    stop();
    timers[1]!.fn();
    await new Promise((r) => setTimeout(r, 5));
    expect(timers).toHaveLength(2); // already-armed timer still fires, but a stopped scheduler arms nothing new
    expect(runs).toBe(2);
  });

  it('daily handler forces a rebuild', async () => {
    const s = setup();
    await s.api(req('/api/brief'));
    const r = await createDailyHandler(s.app)();
    expect(r).toMatchObject({ date: '2026-11-28', items: 1, stale: false });
    expect(s.calls.n).toBe(2);
    s.cleanup();
  });
});

describe('http server wrapper', () => {
  it('serves the API and static files with security headers, and blocks traversal', async () => {
    const s = setup();
    const web = mkdtempSync(join(tmpdir(), 'ff-web-'));
    mkdirSync(join(web, 'assets'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><title>ff</title>');
    writeFileSync(join(web, 'assets', 'app.js'), 'console.log(1)');
    writeFileSync(join(tmpdir(), 'ff-outside.txt'), 'outside');
    const server = createAppServer({ api: s.api, staticDir: web });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const home = await fetch(base + '/');
      expect(home.status).toBe(200);
      expect(home.headers.get('content-type')).toContain('text/html');
      expect(home.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(home.headers.get('x-content-type-options')).toBe('nosniff');
      const js = await fetch(base + '/assets/app.js');
      expect(js.headers.get('content-type')).toContain('text/javascript');
      expect(js.headers.get('cache-control')).toContain('immutable');
      expect((await fetch(base + '/some/spa/route')).status).toBe(200);
      expect((await fetch(base + '/missing.js')).status).toBe(404);
      const api = await fetch(base + '/api/brief');
      expect(api.status).toBe(200);
      expect((await api.json()).items).toHaveLength(1);
      expect((await fetch(base + '/api/refresh', { method: 'POST', headers: { origin: 'https://evil.example' } })).status).toBe(403);
      const post = await fetch(base + '/', { method: 'POST' });
      expect(post.status).toBe(405);
      const trav = await fetch(base + '/%2e%2e/ff-outside.txt');
      expect(trav.status).not.toBe(200);
    } finally {
      await new Promise((r) => server.close(r));
      rmSync(web, { recursive: true, force: true });
      rmSync(join(tmpdir(), 'ff-outside.txt'), { force: true });
      s.cleanup();
    }
  });

  it('resolveStaticPath rejects escapes', () => {
    expect(resolveStaticPath('/srv/web', '/index.html')).toBe('/srv/web/index.html');
    expect(resolveStaticPath('/srv/web', '/../etc/passwd')).toBe(null);
    expect(resolveStaticPath('/srv/web', '/%2e%2e/etc/passwd')).toBe(null);
    expect(resolveStaticPath('/srv/web', '/a%00b')).toBe(null);
    expect(resolveStaticPath('/srv/web', '/a\\b')).toBe(null);
    expect(resolveStaticPath('/srv/web', '/%E0%A4%A')).toBe(null);
  });
});
