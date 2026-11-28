import type { Brief, Profile } from '../../shared/types.ts';
import type { BriefCache } from '../cache.ts';
import type { BriefService } from '../brief.ts';
import { utcDate } from '../brief.ts';
import { errorJson, json, methodNotAllowed } from './respond.ts';
import type { RefreshLimiter } from './limiter.ts';

export interface AppContext {
  service: BriefService;
  cache: BriefCache;
  limiter: RefreshLimiter;
  now: () => Date;
  /** Called for every build so edits to the subscriptions file apply without a restart. */
  getProfile: () => Profile;
  log?: (message: string) => void;
}

export type Handler = (req: Request) => Promise<Response>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && utcDate(new Date(t)) === s;
}

/** GET /api/brief[?date=YYYY-MM-DD] */
export function createBriefHandler(app: AppContext): Handler {
  return async (req) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
    try {
      const date = new URL(req.url).searchParams.get('date');
      if (date !== null) {
        if (!isValidDate(date)) return errorJson(400, 'date must be a valid YYYY-MM-DD');
        const past = app.cache.read(date);
        return past ? json(past, 200, { 'cache-control': 'public, max-age=300' }) : errorJson(404, `No brief cached for ${date}`);
      }
      const brief = await app.service.getBrief(app.getProfile());
      return json(brief, 200, { 'cache-control': 'no-cache' });
    } catch (e) {
      app.log?.(`GET /api/brief failed: ${(e as Error).message}`);
      return errorJson(500, 'Could not build the brief');
    }
  };
}

/** POST /api/refresh: rebuilds the brief, at most once per 10 minutes. Same-origin only. */
export function createRefreshHandler(app: AppContext): Handler {
  return async (req) => {
    if (req.method !== 'POST') return methodNotAllowed('POST');
    const origin = req.headers.get('origin');
    if (origin) {
      let sameOrigin = false;
      try {
        sameOrigin = new URL(origin).host === new URL(req.url).host;
      } catch {
        sameOrigin = false;
      }
      if (!sameOrigin) return errorJson(403, 'Cross-origin refresh is not allowed');
    }
    try {
      const today = app.cache.read(utcDate(app.now()));
      const lastBuilt = today && !today.stale ? Date.parse(today.generatedAt) : undefined;
      const gate = app.limiter.tryAcquire(lastBuilt);
      if (!gate.allowed) {
        return errorJson(429, 'Refreshed recently. Try again later.', { 'retry-after': String(gate.retryAfterSeconds) });
      }
      const brief = await app.service.getBrief(app.getProfile(), { force: true });
      return json(brief, 200, { 'cache-control': 'no-store' });
    } catch (e) {
      app.log?.(`POST /api/refresh failed: ${(e as Error).message}`);
      return errorJson(500, 'Could not refresh the brief');
    }
  };
}

/** Scheduled daily handler: forces a rebuild (no rate limit, but it counts as an attempt). */
export function createDailyHandler(app: AppContext): () => Promise<{ date: string; items: number; stale: boolean; statuses: Brief['statuses'] }> {
  return async () => {
    app.limiter.tryAcquire();
    const b = await app.service.getBrief(app.getProfile(), { force: true });
    return { date: b.date, items: b.items.length, stale: b.stale, statuses: b.statuses };
  };
}

/** Routes /api/* to the handlers. Everything else is the static server's job. */
export function createApiRouter(app: AppContext): Handler {
  const brief = createBriefHandler(app);
  const refresh = createRefreshHandler(app);
  return async (req) => {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/brief') return brief(req);
    if (pathname === '/api/refresh') return refresh(req);
    return errorJson(404, 'Not found');
  };
}
